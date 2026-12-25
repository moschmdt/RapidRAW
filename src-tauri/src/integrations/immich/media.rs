use futures::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};
use tauri::AppHandle;

use super::client::is_asset_id;
use super::registry::{self, AssetDetails, RemoteImage};
use super::{Session, files, session};

const PARALLEL_LOOKUPS: usize = 8;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct MediaRef {
    server: String,
    asset: String,
}

#[derive(Deserialize)]
pub struct LinkedMedia {
    path: String,
    immich: MediaRef,
}

#[derive(Serialize)]
pub struct Original {
    path: String,
    missing: bool,
}

pub fn refs(app_handle: &AppHandle, paths: &[String]) -> Vec<Option<MediaRef>> {
    let server = session(app_handle)
        .ok()
        .map(|session| session.server.clone());
    paths
        .iter()
        .map(|path| {
            let entry = registry::get(&crate::library::sidecars::parse_virtual_path(path).0)?;
            Some(MediaRef {
                server: server.clone()?,
                asset: entry.asset_id,
            })
        })
        .collect()
}

fn register(session: &Session, path: &str, media: &MediaRef) -> Option<PathBuf> {
    let MediaRef { server, asset } = media;
    if session.server != *server || !is_asset_id(asset) {
        return None;
    }
    let path = session
        .cache_dir
        .join(asset)
        .join(Path::new(path).file_name()?);
    if registry::get(&path).is_none() {
        registry::insert(
            path.clone(),
            RemoteImage {
                asset_id: asset.clone(),
                listed_asset_id: asset.clone(),
                album_id: None,
            },
        );
    }
    Some(path)
}

pub fn relink(
    app_handle: &AppHandle,
    media: &BTreeMap<String, MediaRef>,
) -> HashMap<String, String> {
    let Ok(session) = session(app_handle) else {
        return HashMap::new();
    };
    media
        .iter()
        .filter_map(|(path, media)| {
            let linked = register(&session, path, media)?
                .to_string_lossy()
                .into_owned();
            (linked != *path).then(|| (path.clone(), linked))
        })
        .collect()
}

pub async fn remote_sizes(
    app_handle: &AppHandle,
    paths: HashSet<PathBuf>,
) -> HashMap<PathBuf, Option<(u32, u32)>> {
    if paths.is_empty() {
        return HashMap::new();
    }
    let Ok(session) = session(app_handle) else {
        return HashMap::new();
    };
    if session.client.version_numbers().await.is_err() {
        return HashMap::new();
    }
    let client = &session.client;
    futures::stream::iter(paths)
        .map(|path| async move {
            let asset_id = registry::get(&path)?.asset_id;
            if let Some(details) = registry::details(&asset_id) {
                return Some((path, details.size));
            }
            let details = AssetDetails::from(&client.asset(&asset_id).await.ok()?);
            let size = details.size;
            registry::set_details(&asset_id, details);
            Some((path, size))
        })
        .buffer_unordered(PARALLEL_LOOKUPS)
        .filter_map(|found| async move { found })
        .collect()
        .await
}

pub fn link(app_handle: &AppHandle, media: &[LinkedMedia]) -> Vec<Option<Original>> {
    let session = session(app_handle).ok();
    let originals: Vec<Option<PathBuf>> = media
        .iter()
        .map(|entry| register(session.as_ref()?, &entry.path, &entry.immich))
        .collect();
    files::pin(originals.iter().flatten().cloned().collect());
    originals
        .into_iter()
        .map(|path| {
            path.map(|path| Original {
                missing: !path.exists(),
                path: path.to_string_lossy().into_owned(),
            })
        })
        .collect()
}
