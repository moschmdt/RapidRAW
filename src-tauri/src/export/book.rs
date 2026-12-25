use super::geometry::upscale_factor;
use super::process_image_for_export;
use super::settings::ExportSettings;
use super::tasks::{
    ExportTaskGuard, ensure_export_not_cancelled, estimate_export_memory, finish_export_task,
    register_export_task,
};
use crate::adjustments::develop_defaults;
use crate::app::settings::{AppSettings, load_settings};
use crate::app::state::AppState;
use crate::decode::formats::is_raw_file;
use crate::decode::image_loader::{prepare_base_image, still_frame};
use crate::export::original::load_export_source_image;
use crate::integrations::immich;
use crate::library::sidecars::parse_virtual_path;
use crate::render::adjustment_utils::{hydrate_adjustments, transformed_dimensions};
use crate::render::color_space::OutputColorSpace;
use crate::render::gpu::context::{GpuContext, get_or_init_gpu_context};
use crate::render::text::TextBlock;
use chrono::{DateTime, Utc};
use flate2::Compression;
use flate2::write::ZlibEncoder;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GrayImage, Luma, RgbImage};
use moxcms::{ColorProfile, Layout, TransformOptions};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};
use std::time::SystemTime;
use tauri::{Emitter, Manager};
use uuid::Uuid;

const PT_PER_MM: f64 = 72.0 / 25.4;
const CATALOG: usize = 1;
const PAGES: usize = 2;
const ICC: usize = 3;
const FIRST_IMAGE: usize = 4;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookSpec {
    #[serde(flatten)]
    size: PageSize,
    dpi: f64,
    color_space: OutputColorSpace,
    jpeg_quality: u8,
    background: String,
    output_profile: Option<String>,
    cover: Option<CoverSpec>,
    sections: Vec<SectionSpec>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PageSize {
    width_mm: f64,
    height_mm: f64,
    bleed_mm: f64,
}

#[derive(Deserialize)]
struct CoverSpec {
    #[serde(flatten)]
    size: PageSize,
    page: PageSpec,
}

#[derive(Deserialize)]
struct SectionSpec {
    pages: Vec<PageSpec>,
}

#[derive(Deserialize)]
struct PageSpec {
    id: String,
    background: Option<String>,
    items: Vec<ItemSpec>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ItemSpec {
    id: String,
    #[serde(rename = "type")]
    kind: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    photo: Option<String>,
    #[serde(default = "one")]
    zoom: f64,
    #[serde(default = "half")]
    pan_x: f64,
    #[serde(default = "half")]
    pan_y: f64,
    text: Option<String>,
    font_family: Option<String>,
    font_weight: Option<u16>,
    font_size: Option<f64>,
    line_height: Option<f64>,
    #[serde(default)]
    rotation: f64,
    #[serde(default)]
    padding: [f64; 4],
    shape: Option<String>,
    fill: Option<String>,
    #[serde(default)]
    border_mm: f64,
    border_color: Option<String>,
    #[serde(default)]
    radius_mm: f64,
    #[serde(default)]
    shadow_mm: f64,
    color: Option<String>,
    align: Option<String>,
    vertical_align: Option<String>,
}

fn one() -> f64 {
    1.0
}

fn half() -> f64 {
    0.5
}

struct Placement {
    page: usize,
    item: usize,
    path: String,
    frame_w: f64,
    frame_h: f64,
    rect: [f64; 4],
    zoom: f64,
    pan_x: f64,
    pan_y: f64,
}

#[derive(Deserialize, Clone, Copy, PartialEq)]
pub enum PdfFormat {
    #[serde(rename = "pdf")]
    Pdf,
    #[serde(rename = "pdfX4")]
    X4,
    #[serde(rename = "pdfX1a")]
    X1a,
}

struct Shadow {
    page: usize,
    item: usize,
    rect: [f64; 4],
    mask: GrayImage,
}

struct CmykConverter(Arc<moxcms::Transform8BitExecutor>);

impl CmykConverter {
    fn new(source: OutputColorSpace, profile: &PrintProfile) -> Result<Self, String> {
        if profile.channels != 4 {
            return Err("PDF/X-1a needs a CMYK print profile".to_string());
        }
        if profile.data[8] > 2 {
            return Err("PDF/X-1a needs an ICC version 2 print profile".to_string());
        }
        let parse = |data: &[u8]| {
            ColorProfile::new_from_slice(data)
                .map_err(|e| format!("Failed to read the colour profile: {e}"))
        };
        parse(source.icc_profile())?
            .create_transform_8bit(
                Layout::Rgb,
                &parse(&profile.data)?,
                Layout::Rgba,
                TransformOptions::default(),
            )
            .map(Self)
            .map_err(|e| format!("Failed to use the print profile: {e}"))
    }

    fn convert(&self, rgb: &[u8]) -> Result<Vec<u8>, String> {
        let mut cmyk = vec![0; rgb.len() / 3 * 4];
        self.0
            .transform(rgb, &mut cmyk)
            .map_err(|e| format!("Failed to convert to CMYK: {e}"))?;
        Ok(cmyk)
    }
}

fn fill_color(hex: &str, cmyk: Option<&CmykConverter>) -> Result<String, String> {
    let rgb = parse_color(hex)?;
    let Some(converter) = cmyk else {
        let [r, g, b] = rgb;
        return Ok(format!("/CS0 cs {r:.4} {g:.4} {b:.4} sc"));
    };
    if rgb == [0.0; 3] {
        return Ok("0 0 0 1 k".to_string());
    }
    let inks = converter.convert(&rgb.map(|value| (value * 255.0).round() as u8))?;
    let inks: Vec<String> = inks
        .iter()
        .map(|&ink| format!("{:.4}", f64::from(ink) / 255.0))
        .collect();
    Ok(format!("{} k", inks.join(" ")))
}

fn encode_cmyk(rgb: &RgbImage, converter: &CmykConverter) -> Result<Vec<u8>, String> {
    let mut inks = converter.convert(rgb.as_raw())?;
    for row in inks.chunks_exact_mut(rgb.width() as usize * 4) {
        for at in (4..row.len()).rev() {
            row[at] = row[at].wrapping_sub(row[at - 4]);
        }
    }
    deflate(&inks)
}

fn deflate(data: &[u8]) -> Result<Vec<u8>, String> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(data).map_err(|e| e.to_string())?;
    encoder.finish().map_err(|e| e.to_string())
}

fn frame_path([x, y, w, h]: [f64; 4], rx: f64, ry: f64) -> String {
    if rx <= 0.0 || ry <= 0.0 {
        return format!("{x:.3} {y:.3} {w:.3} {h:.3} re ");
    }
    const CURVE: f64 = 0.447_715_25;
    let (right, top) = (x + w, y + h);
    let (cx, cy) = (rx * CURVE, ry * CURVE);
    let curve = |points: [f64; 6]| {
        let points = points.map(|value| format!("{value:.3}"));
        format!("{} c ", points.join(" "))
    };
    [
        format!("{:.3} {y:.3} m {:.3} {y:.3} l ", x + rx, right - rx),
        curve([right - cx, y, right, y + cy, right, y + ry]),
        format!("{right:.3} {:.3} l ", top - ry),
        curve([right, top - cy, right - cx, top, right - rx, top]),
        format!("{:.3} {top:.3} l ", x + rx),
        curve([x + cx, top, x, top - cy, x, top - ry]),
        format!("{x:.3} {:.3} l ", y + ry),
        curve([x, y + cy, x + cx, y, x + rx, y]),
        "h ".to_string(),
    ]
    .concat()
}

struct PrintSetup {
    profile: PrintProfile,
    title: String,
    cmyk: Option<CmykConverter>,
}

struct PrintProfile {
    name: String,
    channels: u8,
    data: Vec<u8>,
}

impl PrintProfile {
    fn load(path: &str) -> Result<Self, String> {
        let data = fs::read(path).map_err(|e| format!("Failed to read the print profile: {e}"))?;
        if data.get(36..40) != Some(b"acsp") || data.get(12..16) != Some(b"prtr") {
            return Err("The selected file is not a printer ICC profile".to_string());
        }
        let channels = match &data[16..20] {
            b"CMYK" => 4,
            b"RGB " => 3,
            b"GRAY" => 1,
            _ => return Err("The print profile must be CMYK, RGB or grayscale".to_string()),
        };
        Ok(Self {
            name: file_stem(path),
            channels,
            data,
        })
    }
}

fn file_stem(path: &str) -> String {
    Path::new(path)
        .file_stem()
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn pdf_string(text: &str) -> String {
    let hex: String = text
        .encode_utf16()
        .map(|unit| format!("{unit:04X}"))
        .collect();
    format!("<FEFF{hex}>")
}

fn xmp_packet(title: &str, date: &DateTime<Utc>, id: &Uuid) -> String {
    let title = quick_xml::escape::escape(title);
    let date = date.format("%Y-%m-%dT%H:%M:%SZ");
    format!(
        "<?xpacket begin=\"\u{feff}\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>\n\
         <x:xmpmeta xmlns:x=\"adobe:ns:meta/\">\
         <rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\">\
         <rdf:Description rdf:about=\"\" \
         xmlns:dc=\"http://purl.org/dc/elements/1.1/\" \
         xmlns:xmp=\"http://ns.adobe.com/xap/1.0/\" \
         xmlns:xmpMM=\"http://ns.adobe.com/xap/1.0/mm/\" \
         xmlns:pdf=\"http://ns.adobe.com/pdf/1.3/\" \
         xmlns:pdfxid=\"http://www.npes.org/pdfx/ns/id/\">\
         <dc:format>application/pdf</dc:format>\
         <dc:title><rdf:Alt><rdf:li xml:lang=\"x-default\">{title}</rdf:li></rdf:Alt></dc:title>\
         <xmp:CreatorTool>RapidRAW</xmp:CreatorTool>\
         <xmp:CreateDate>{date}</xmp:CreateDate>\
         <xmp:ModifyDate>{date}</xmp:ModifyDate>\
         <xmp:MetadataDate>{date}</xmp:MetadataDate>\
         <xmpMM:DocumentID>uuid:{id}</xmpMM:DocumentID>\
         <xmpMM:VersionID>1</xmpMM:VersionID>\
         <xmpMM:RenditionClass>default</xmpMM:RenditionClass>\
         <pdf:Producer>RapidRAW</pdf:Producer>\
         <pdf:Trapped>False</pdf:Trapped>\
         <pdfxid:GTS_PDFXVersion>PDF/X-4</pdfxid:GTS_PDFXVersion>\
         </rdf:Description></rdf:RDF></x:xmpmeta>\n<?xpacket end=\"r\"?>"
    )
}

struct Pdf {
    out: BufWriter<File>,
    position: u64,
    offsets: Vec<u64>,
}

impl Pdf {
    fn put(&mut self, bytes: &[u8]) -> Result<(), String> {
        self.out.write_all(bytes).map_err(|e| e.to_string())?;
        self.position += bytes.len() as u64;
        Ok(())
    }

    fn object(&mut self, id: usize, dict: &str, stream: Option<&[u8]>) -> Result<(), String> {
        self.offsets[id - 1] = self.position;
        match stream {
            Some(data) => {
                self.put(
                    format!("{id} 0 obj\n<< {dict} /Length {} >>\nstream\n", data.len()).as_bytes(),
                )?;
                self.put(data)?;
                self.put(b"\nendstream\nendobj\n")
            }
            None => self.put(format!("{id} 0 obj\n<< {dict} >>\nendobj\n").as_bytes()),
        }
    }

    fn print_objects(&mut self, first: usize, print: &PrintSetup) -> Result<String, String> {
        let date = Utc::now();
        let id = Uuid::new_v4();
        let pdf_date = date.format("D:%Y%m%d%H%M%SZ");
        let conformance = if print.cmyk.is_some() {
            " /GTS_PDFXVersion (PDF/X-1:2001) /GTS_PDFXConformance (PDF/X-1a:2001)"
        } else {
            ""
        };
        self.object(
            first,
            &format!(
                "/Title {} /Creator (RapidRAW) /Producer (RapidRAW) /CreationDate ({pdf_date}) \
                 /ModDate ({pdf_date}) /Trapped /False{conformance}",
                pdf_string(&print.title)
            ),
            None,
        )?;
        if print.cmyk.is_none() {
            self.object(
                first + 1,
                &format!("/N {}", print.profile.channels),
                Some(&print.profile.data),
            )?;
            self.object(
                first + 2,
                "/Type /Metadata /Subtype /XML",
                Some(xmp_packet(&print.title, &date, &id).as_bytes()),
            )?;
        }
        let id = id.simple();
        Ok(format!(" /Info {first} 0 R /ID [<{id}> <{id}>]"))
    }

    fn finish(mut self, trailer: &str) -> Result<(), String> {
        let start = self.position;
        let count = self.offsets.len() + 1;
        let mut table = format!("xref\n0 {count}\n0000000000 65535 f \n");
        for offset in &self.offsets {
            table.push_str(&format!("{offset:010} 00000 n \n"));
        }
        table.push_str(&format!(
            "trailer\n<< /Size {count} /Root {CATALOG} 0 R{trailer} >>\nstartxref\n{start}\n%%EOF\n"
        ));
        self.put(table.as_bytes())?;
        self.out.flush().map_err(|e| e.to_string())
    }
}

fn parse_color(hex: &str) -> Result<[f64; 3], String> {
    let digits = hex.strip_prefix('#').unwrap_or(hex);
    if digits.len() != 6 {
        return Err(format!("Invalid colour: {hex}"));
    }
    let channel = |at: usize| {
        u8::from_str_radix(&digits[at..at + 2], 16)
            .map(|value| f64::from(value) / 255.0)
            .map_err(|_| format!("Invalid colour: {hex}"))
    };
    Ok([channel(0)?, channel(2)?, channel(4)?])
}

impl BookSpec {
    fn pages(&self) -> Vec<(&PageSize, &PageSpec)> {
        let cover = self.cover.iter().map(|cover| (&cover.size, &cover.page));
        let inside = self.sections.iter().flat_map(|section| &section.pages);
        cover.chain(inside.map(|page| (&self.size, page))).collect()
    }

    fn validate(&self) -> Result<(), String> {
        let pages = self.pages();
        if pages.is_empty() {
            return Err("The book has no pages".to_string());
        }
        let is_length = |value: f64| value.is_finite() && value > 0.0;
        if !is_length(self.dpi)
            || pages.iter().any(|(size, _)| {
                !is_length(size.width_mm)
                    || !is_length(size.height_mm)
                    || !size.bleed_mm.is_finite()
                    || size.bleed_mm < 0.0
            })
        {
            return Err("The book size is invalid".to_string());
        }
        parse_color(&self.background)?;
        pages
            .iter()
            .filter_map(|(_, page)| page.background.as_deref())
            .try_for_each(|background| parse_color(background).map(|_| ()))
    }

    fn placements(&self) -> Vec<Placement> {
        let mm_to_px = self.dpi / 25.4;
        self.pages()
            .into_iter()
            .enumerate()
            .flat_map(|(page, (size, spec))| {
                spec.items
                    .iter()
                    .enumerate()
                    .filter_map(move |(index, item)| {
                        let path = item.photo.clone().filter(|_| item.kind == "photo")?;
                        let rect = size.content_rect(item);
                        let frame_w = rect[2] / PT_PER_MM * mm_to_px;
                        let frame_h = rect[3] / PT_PER_MM * mm_to_px;
                        (frame_w >= 1.0 && frame_h >= 1.0).then(|| Placement {
                            page,
                            item: index,
                            path,
                            frame_w,
                            frame_h,
                            rect,
                            zoom: item.zoom.clamp(1.0, 10.0),
                            pan_x: item.pan_x.clamp(0.0, 1.0),
                            pan_y: item.pan_y.clamp(0.0, 1.0),
                        })
                    })
            })
            .collect()
    }
}

impl ItemSpec {
    fn is_visible(&self) -> bool {
        match self.kind.as_str() {
            "photo" => self.photo.is_some(),
            "shape" => self.fill.is_some() || self.border_mm > 0.0,
            _ => false,
        }
    }

    fn font_size(&self) -> f64 {
        self.font_size.unwrap_or(18.0)
    }

    fn line_height(&self) -> f64 {
        self.line_height.unwrap_or(1.2) * self.font_size()
    }

    fn layout(&self, line: &str) -> Result<TextBlock, String> {
        TextBlock::layout(
            line,
            self.font_family.as_deref(),
            self.font_weight.unwrap_or(400),
        )
    }

    fn radii(&self, [_, _, w, h]: [f64; 4]) -> (f64, f64) {
        if self.shape.as_deref() == Some("ellipse") {
            return (w / 2.0, h / 2.0);
        }
        let radius = (self.radius_mm * PT_PER_MM).clamp(0.0, w.min(h) / 2.0);
        (radius, radius)
    }
}

impl PageSize {
    fn content_rect(&self, item: &ItemSpec) -> [f64; 4] {
        self.inner_rect(item, item.padding)
    }

    fn frame_rect(&self, item: &ItemSpec) -> [f64; 4] {
        self.inner_rect(item, [0.0; 4])
    }

    fn frame_path(&self, item: &ItemSpec) -> String {
        let rect = self.frame_rect(item);
        let (rx, ry) = item.radii(rect);
        frame_path(rect, rx, ry)
    }

    fn border_content(
        &self,
        item: &ItemSpec,
        cmyk: Option<&CmykConverter>,
    ) -> Result<String, String> {
        if item.border_mm <= 0.0 || !item.is_visible() {
            return Ok(String::new());
        }
        let rect @ [x, y, w, h] = self.frame_rect(item);
        let (rx, ry) = item.radii(rect);
        let border = item.border_mm * PT_PER_MM;
        let inner = if w > 2.0 * border && h > 2.0 * border {
            frame_path(
                [x + border, y + border, w - 2.0 * border, h - 2.0 * border],
                rx - border,
                ry - border,
            )
        } else {
            String::new()
        };
        Ok(format!(
            "{} {}{inner}f*\n",
            fill_color(item.border_color.as_deref().unwrap_or("#000000"), cmyk)?,
            frame_path(rect, rx, ry)
        ))
    }

    fn shadow(&self, page: usize, index: usize, item: &ItemSpec) -> Option<Shadow> {
        if item.shadow_mm <= 0.0 || !item.is_visible() {
            return None;
        }
        let frame @ [x, y, w, h] = self.frame_rect(item);
        let (rx, ry) = item.radii(frame);
        let blur = item.shadow_mm * PT_PER_MM;
        let pad = 1.5 * blur;
        let rect = [x - pad, y - pad - blur / 3.0, w + 2.0 * pad, h + 2.0 * pad];
        let scale = (8.0 / blur).min(2000.0 / rect[2].max(rect[3]));
        let pixels = |length: f64| ((length * scale).ceil() as u32).max(1);
        let (columns, rows) = (pixels(rect[2]), pixels(rect[3]));
        let excess = |at: u32, count: u32, length: f64, size: f64, radius: f64| {
            let from_center = ((f64::from(at) + 0.5) / f64::from(count) - 0.5).abs() * length;
            let beyond = from_center - (size / 2.0 - radius);
            if radius > 0.0 {
                beyond.max(0.0) / radius
            } else if beyond > 0.0 {
                2.0
            } else {
                0.0
            }
        };
        let mask = GrayImage::from_fn(columns, rows, |column, row| {
            let dx = excess(column, columns, rect[2], w, rx);
            let dy = excess(row, rows, rect[3], h, ry);
            Luma([if dx.hypot(dy) <= 1.0 { 128 } else { 0 }])
        });
        Some(Shadow {
            page,
            item: index,
            rect,
            mask: image::imageops::blur(&mask, (blur / 2.0 * scale) as f32),
        })
    }

    fn inner_rect(&self, item: &ItemSpec, [top, right, bottom, left]: [f64; 4]) -> [f64; 4] {
        let width = (item.w * self.width_mm - left - right).max(0.0);
        let height = (item.h * self.height_mm - top - bottom).max(0.0);
        [
            self.bleed_mm + item.x * self.width_mm + left,
            self.bleed_mm + (1.0 - item.y) * self.height_mm - top - height,
            width,
            height,
        ]
        .map(|mm| mm * PT_PER_MM)
    }

    fn rotation_matrix(&self, item: &ItemSpec) -> String {
        let (sin, cos) = (-item.rotation).to_radians().sin_cos();
        let x = (self.bleed_mm + (item.x + item.w / 2.0) * self.width_mm) * PT_PER_MM;
        let y = (self.bleed_mm + (1.0 - item.y - item.h / 2.0) * self.height_mm) * PT_PER_MM;
        format!(
            "q {cos:.6} {sin:.6} {:.6} {cos:.6} {:.3} {:.3} cm\n",
            -sin,
            x - cos * x + sin * y,
            y - sin * x - cos * y
        )
    }

    fn text_lines<'a>(&self, item: &'a ItemSpec) -> Result<Vec<&'a str>, String> {
        let [_, _, width, _] = self.content_rect(item);
        let mut lines = Vec::new();
        for paragraph in item.text.as_deref().unwrap_or_default().split('\n') {
            let block = item.layout(paragraph)?;
            let max_advance = width / item.font_size() * f64::from(block.units);
            lines.extend(block.wrap(paragraph, max_advance as f32));
        }
        Ok(lines)
    }

    fn text_content(
        &self,
        item: &ItemSpec,
        cmyk: Option<&CmykConverter>,
    ) -> Result<String, String> {
        if item.kind != "text" || item.text.is_none() {
            return Ok(String::new());
        }
        let size = item.font_size();
        let line_height = item.line_height();
        let fill = fill_color(item.color.as_deref().unwrap_or("#000000"), cmyk)?;
        let [left, bottom, width, height] = self.content_rect(item);
        let top = bottom + height;
        let mut content = format!("q {left:.3} {bottom:.3} {width:.3} {height:.3} re W n {fill}\n");
        let lines = self.text_lines(item)?;
        let free_height = (height - lines.len() as f64 * line_height).max(0.0);
        let top = top
            - match item.vertical_align.as_deref() {
                Some("center") => free_height / 2.0,
                Some("bottom") => free_height,
                _ => 0.0,
            };
        for (index, line) in lines.into_iter().enumerate() {
            let block = item.layout(line)?;
            let scale = size / f64::from(block.units);
            let ascent = f64::from(block.ascender) * scale;
            let descent = -f64::from(block.descender) * scale;
            let baseline =
                top - index as f64 * line_height - (line_height - ascent - descent) / 2.0 - ascent;
            let free = width - f64::from(block.advance) * scale;
            let x = left
                + match item.align.as_deref() {
                    Some("center") => free / 2.0,
                    Some("right") => free,
                    _ => 0.0,
                };
            content.push_str(&block.pdf_path(x, baseline, scale));
        }
        content.push_str("Q\n");
        Ok(content)
    }
}

fn crop_to_frame(image: &DynamicImage, placement: &Placement) -> RgbImage {
    let (iw, ih) = (f64::from(image.width()), f64::from(image.height()));
    let cover = (placement.frame_w / iw).max(placement.frame_h / ih);
    let view_w = (placement.frame_w / (cover * placement.zoom)).min(iw);
    let view_h = (placement.frame_h / (cover * placement.zoom)).min(ih);
    let left = placement.pan_x * (iw - view_w);
    let top = placement.pan_y * (ih - view_h);
    let shrink = (placement.frame_w / view_w).min(1.0);
    let target = |view: f64| ((view * shrink).round() as u32).max(1);
    image
        .crop_imm(
            left.round() as u32,
            top.round() as u32,
            (view_w.round() as u32).max(1),
            (view_h.round() as u32).max(1),
        )
        .resize_exact(target(view_w), target(view_h), FilterType::Lanczos3)
        .to_rgb8()
}

fn encode_jpeg(rgb: &RgbImage, quality: u8) -> Result<Vec<u8>, String> {
    let mut jpeg = Vec::new();
    JpegEncoder::new_with_quality(&mut jpeg, quality)
        .encode_image(rgb)
        .map_err(|e| e.to_string())?;
    Ok(jpeg)
}

fn render_photo(
    path: &str,
    settings: &ExportSettings,
    context: &GpuContext,
    app_handle: &tauri::AppHandle,
    cancellation_token: &AtomicBool,
) -> Result<DynamicImage, String> {
    let state = app_handle.state::<AppState>();
    let (source_path, sidecar_path) = parse_virtual_path(path);
    let source_path_str = source_path.to_string_lossy().to_string();
    tauri::async_runtime::block_on(immich::ensure_local(app_handle, &source_path))?;
    crate::ai::jobs::ensure_ready(app_handle, path, cancellation_token)
        .map_err(|e| format!("Failed to generate AI results for export: {}", e))?;

    let is_raw = is_raw_file(&source_path_str);
    let app_settings = load_settings(app_handle.clone()).unwrap_or_default();
    let sidecar = crate::metadata::sidecar::load_sidecar(&sidecar_path);
    let mut adjustments =
        develop_defaults::resolve(&sidecar.adjustments, &source_path).into_owned();
    hydrate_adjustments(&state, &mut adjustments);

    let estimated_memory = estimate_export_memory(
        &source_path_str,
        is_raw,
        None,
        upscale_factor(&adjustments),
        adjustments["masks"]
            .as_array()
            .map_or(0, |masks| masks.len()),
        "jpg",
        settings.jpeg_quality,
    );
    let Some(_reservation) = state
        .memory_budget
        .reserve(estimated_memory, Some(cancellation_token))
    else {
        return Err("Export cancelled".to_string());
    };

    let source = Arc::new(load_export_source_image(&source_path_str, &app_settings)?);
    let base = match prepare_base_image(&source, &source_path_str, &adjustments) {
        Cow::Owned(prepared) => Arc::new(prepared),
        Cow::Borrowed(_) => Arc::clone(&source),
    };
    let base_scale = crate::ai::upscale::scale_between(&source, &base);
    drop(source);
    ensure_export_not_cancelled(cancellation_token)?;

    process_image_for_export(
        &source_path_str,
        &base,
        base_scale,
        &adjustments,
        settings,
        context,
        &state,
        is_raw,
        app_handle,
        "jpg",
    )
    .map(|exported| exported.image)
}

fn write_book(
    book: &BookSpec,
    placements: &[Placement],
    output: &str,
    print: Option<&PrintSetup>,
    context: &GpuContext,
    app_handle: &tauri::AppHandle,
    cancellation_token: &AtomicBool,
) -> Result<(), String> {
    let pages = book.pages();
    let page_count = pages.len();
    let first_inside = usize::from(book.cover.is_some());
    let content_id = |page: usize| FIRST_IMAGE + placements.len() + 2 * page;
    let cmyk = print.and_then(|print| print.cmyk.as_ref());
    let shadows: Vec<Shadow> = if cmyk.is_some() {
        Vec::new()
    } else {
        pages
            .iter()
            .enumerate()
            .flat_map(|(page, (size, spec))| {
                spec.items
                    .iter()
                    .enumerate()
                    .filter_map(move |(index, item)| size.shadow(page, index, item))
            })
            .collect()
    };
    let shadow_id = |shadow: usize| FIRST_IMAGE + placements.len() + 2 * page_count + 2 * shadow;
    let print_id = shadow_id(shadows.len());
    let objects = print_id - 1
        + match print {
            None => 0,
            Some(_) if cmyk.is_some() => 1,
            Some(_) => 3,
        };

    let mut pdf = Pdf {
        out: BufWriter::new(File::create(output).map_err(|e| e.to_string())?),
        position: 0,
        offsets: vec![0; objects],
    };
    let version = match print {
        None => "1.4",
        Some(_) if cmyk.is_some() => "1.3",
        Some(_) => "1.6",
    };
    pdf.put(format!("%PDF-{version}\n").as_bytes())?;
    pdf.put(b"%\xE2\xE3\xCF\xD3\n")?;
    let intent = print.map_or_else(String::new, |print| {
        let (metadata, profile) = if cmyk.is_some() {
            (String::new(), ICC)
        } else {
            (format!(" /Metadata {} 0 R", print_id + 2), print_id + 1)
        };
        format!(
            "{metadata} /OutputIntents [<< /Type /OutputIntent /S /GTS_PDFX \
             /OutputConditionIdentifier (Custom) /Info {} /DestOutputProfile {profile} 0 R >>]",
            pdf_string(&print.profile.name)
        )
    });
    pdf.object(
        CATALOG,
        &format!("/Type /Catalog /Pages {PAGES} 0 R{intent}"),
        None,
    )?;
    let kids = (0..page_count)
        .map(|page| format!("{} 0 R", content_id(page) + 1))
        .collect::<Vec<_>>()
        .join(" ");
    pdf.object(
        PAGES,
        &format!("/Type /Pages /Kids [{kids}] /Count {page_count}"),
        None,
    )?;
    match print {
        Some(print) if cmyk.is_some() => pdf.object(ICC, "/N 4", Some(&print.profile.data))?,
        _ => pdf.object(ICC, "/N 3", Some(book.color_space.icc_profile()))?,
    }

    let mut by_photo: Vec<(&str, Vec<usize>)> = Vec::new();
    for (index, placement) in placements.iter().enumerate() {
        match by_photo
            .iter_mut()
            .find(|(path, _)| *path == placement.path)
        {
            Some((_, indices)) => indices.push(index),
            None => by_photo.push((&placement.path, vec![index])),
        }
    }

    let settings: ExportSettings = serde_json::from_value(serde_json::json!({
        "jpegQuality": book.jpeg_quality,
        "colorSpace": book.color_space,
        "keepMetadata": false,
        "stripGps": true,
    }))
    .map_err(|e| e.to_string())?;
    let total = by_photo.len();
    for (done, (path, indices)) in by_photo.iter().enumerate() {
        ensure_export_not_cancelled(cancellation_token)?;
        let image = render_photo(path, &settings, context, app_handle, cancellation_token)?;
        for &index in indices {
            ensure_export_not_cancelled(cancellation_token)?;
            let rgb = crop_to_frame(&image, &placements[index]);
            let (width, height) = rgb.dimensions();
            let (encoding, data) = match cmyk {
                Some(converter) => (
                    format!(
                        "/ColorSpace /DeviceCMYK /Filter /FlateDecode \
                         /DecodeParms << /Predictor 2 /Colors 4 /Columns {width} >>"
                    ),
                    encode_cmyk(&rgb, converter)?,
                ),
                None => (
                    format!("/ColorSpace [/ICCBased {ICC} 0 R] /Filter /DCTDecode"),
                    encode_jpeg(&rgb, book.jpeg_quality)?,
                ),
            };
            pdf.object(
                FIRST_IMAGE + index,
                &format!(
                    "/Type /XObject /Subtype /Image /Width {width} /Height {height} \
                     /BitsPerComponent 8 {encoding}"
                ),
                Some(&data),
            )?;
        }
        let _ = app_handle.emit(
            "batch-export-progress",
            serde_json::json!({ "current": done + 1, "total": total, "path": path }),
        );
    }

    for (index, shadow) in shadows.iter().enumerate() {
        let id = shadow_id(index);
        pdf.object(
            id,
            &format!(
                "/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8 \
                 /ColorSpace [/ICCBased {ICC} 0 R] /SMask {} 0 R",
                id + 1
            ),
            Some(&[0; 3]),
        )?;
        let (width, height) = shadow.mask.dimensions();
        pdf.object(
            id + 1,
            &format!(
                "/Type /XObject /Subtype /Image /Width {width} /Height {height} \
                 /BitsPerComponent 8 /ColorSpace /DeviceGray /Filter /FlateDecode"
            ),
            Some(&deflate(shadow.mask.as_raw())?),
        )?;
    }

    let color_spaces = if cmyk.is_some() {
        String::new()
    } else {
        format!("/ColorSpace << /CS0 [/ICCBased {ICC} 0 R] >> ")
    };
    for (page, (size, spec)) in pages.into_iter().enumerate() {
        let bleed = size.bleed_mm;
        let is_cover = page < first_inside;
        let media_w = (size.width_mm + if is_cover { 2.0 * bleed } else { bleed }) * PT_PER_MM;
        let media_h = (size.height_mm + 2.0 * bleed) * PT_PER_MM;
        let fill = fill_color(spec.background.as_deref().unwrap_or(&book.background), cmyk)?;
        let is_right = !is_cover
            && (page - first_inside) % 2 == 0
            && (page == first_inside || page + 1 < page_count);
        let (shift, trim_x) = if is_right {
            (-bleed, 0.0)
        } else {
            (0.0, bleed)
        };
        let trim = format!(
            "{:.3} {:.3} {:.3} {:.3}",
            trim_x * PT_PER_MM,
            bleed * PT_PER_MM,
            (trim_x + size.width_mm) * PT_PER_MM,
            (bleed + size.height_mm) * PT_PER_MM
        );
        let mut content = format!(
            "{fill} 0 0 {media_w:.3} {media_h:.3} re f 1 0 0 1 {:.3} 0 cm\n",
            shift * PT_PER_MM
        );
        let mut xobjects = String::new();
        for (position, item) in spec.items.iter().enumerate() {
            content.push_str(&size.rotation_matrix(item));
            let path = size.frame_path(item);
            if let Some(index) = shadows
                .iter()
                .position(|shadow| shadow.page == page && shadow.item == position)
            {
                let [x, y, w, h] = shadows[index].rect;
                content.push_str(&format!(
                    "q {x:.3} {y:.3} {w:.3} {h:.3} re {path}W* n \
                     {w:.3} 0 0 {h:.3} {x:.3} {y:.3} cm /Sh{index} Do Q\n"
                ));
                xobjects.push_str(&format!("/Sh{index} {} 0 R ", shadow_id(index)));
            }
            if let Some(fill) = item.fill.as_deref().filter(|_| item.kind == "shape") {
                content.push_str(&format!("{} {path}f\n", fill_color(fill, cmyk)?));
            }
            if let Some(index) = placements
                .iter()
                .position(|placement| placement.page == page && placement.item == position)
            {
                let [x, y, w, h] = placements[index].rect;
                content.push_str(&format!(
                    "q {path}W n {w:.3} 0 0 {h:.3} {x:.3} {y:.3} cm /Im{index} Do Q\n"
                ));
                xobjects.push_str(&format!("/Im{index} {} 0 R ", FIRST_IMAGE + index));
            }
            content.push_str(&size.border_content(item, cmyk)?);
            content.push_str(&size.text_content(item, cmyk)?);
            content.push_str("Q\n");
        }
        pdf.object(content_id(page), "", Some(content.as_bytes()))?;
        pdf.object(
            content_id(page) + 1,
            &format!(
                "/Type /Page /Parent {PAGES} 0 R /MediaBox [0 0 {media_w:.3} {media_h:.3}] \
                 /BleedBox [0 0 {media_w:.3} {media_h:.3}] /TrimBox [{trim}] \
                 /Resources << {color_spaces}/XObject << {xobjects}>> >> /Contents {} 0 R",
                content_id(page)
            ),
            None,
        )?;
    }
    let trailer = match print {
        Some(print) => pdf.print_objects(print_id, print)?,
        None => String::new(),
    };
    pdf.finish(&trailer)
}

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
enum IssueKind {
    EmptyFrame,
    MissingPhoto,
    LowResolution,
    TextOverflow,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BookIssue {
    kind: IssueKind,
    page_id: String,
    item_id: String,
    dpi: Option<u32>,
}

type SourceSize = Option<(u32, u32)>;

static SOURCE_SIZES: LazyLock<Mutex<HashMap<PathBuf, (SystemTime, SourceSize)>>> =
    LazyLock::new(Default::default);

fn source_size(path: &Path, modified: SystemTime, settings: &AppSettings) -> SourceSize {
    let sizes = || SOURCE_SIZES.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some((known, size)) = sizes().get(path)
        && *known == modified
    {
        return *size;
    }
    let size = still_frame(path, settings).map(|(size, _)| size);
    sizes().insert(path.to_path_buf(), (modified, size));
    size
}

fn edited_size(path: &str, (width, height): (u32, u32)) -> (f64, f64) {
    let (source_path, sidecar_path) = parse_virtual_path(path);
    let sidecar = crate::metadata::sidecar::load_sidecar(&sidecar_path);
    let adjustments = develop_defaults::resolve(&sidecar.adjustments, &source_path);
    let (width, height) = transformed_dimensions(width, height, &adjustments);
    let factor = f64::from(upscale_factor(&adjustments));
    (f64::from(width) * factor, f64::from(height) * factor)
}

fn find_issue(
    book: &BookSpec,
    size: &PageSize,
    item: &ItemSpec,
    photos: &HashMap<&str, Option<Option<(f64, f64)>>>,
) -> Result<Option<(IssueKind, Option<u32>)>, String> {
    let [_, _, width, height] = size.content_rect(item);
    if item.kind == "text" {
        let needed = size.text_lines(item)?.len() as f64 * item.line_height();
        let is_cut =
            item.text.as_deref().is_some_and(|text| !text.is_empty()) && needed > height + 0.01;
        return Ok(is_cut.then_some((IssueKind::TextOverflow, None)));
    }
    if item.kind != "photo" {
        return Ok(None);
    }
    let Some(path) = item.photo.as_deref() else {
        return Ok(Some((IssueKind::EmptyFrame, None)));
    };
    Ok(match photos.get(path).copied().flatten() {
        None => Some((IssueKind::MissingPhoto, None)),
        Some(None) => None,
        Some(Some((photo_w, photo_h))) => {
            let pt_per_px = (width / photo_w).max(height / photo_h) * item.zoom;
            let dpi = 72.0 / pt_per_px;
            (dpi < book.dpi / 2.0).then_some((IssueKind::LowResolution, Some(dpi.round() as u32)))
        }
    })
}

#[tauri::command]
pub async fn check_photo_book(
    book: BookSpec,
    app_handle: tauri::AppHandle,
) -> Result<Vec<BookIssue>, String> {
    let paths: HashSet<String> = book
        .pages()
        .iter()
        .flat_map(|(_, page)| &page.items)
        .filter_map(|item| item.photo.clone())
        .collect();
    let remote = immich::remote_sizes(
        &app_handle,
        paths
            .iter()
            .map(|path| parse_virtual_path(path).0)
            .filter(|path| immich::is_placeholder(path))
            .collect(),
    )
    .await;
    tauri::async_runtime::spawn_blocking(move || {
        let settings = load_settings(app_handle).unwrap_or_default();
        let photos: HashMap<&str, _> = paths
            .par_iter()
            .map(|path| {
                let source = parse_virtual_path(path).0;
                let size = match fs::metadata(&source).and_then(|file| file.modified()) {
                    Ok(modified) => Some(source_size(&source, modified, &settings)),
                    Err(_) => remote.get(&source).copied(),
                };
                let edited = size.map(|size| size.map(|size| edited_size(path, size)));
                (path.as_str(), edited)
            })
            .collect();
        let mut seen = HashSet::new();
        let mut issues = Vec::new();
        for (size, page) in book.pages() {
            for item in &page.items {
                if let Some((kind, dpi)) = find_issue(&book, size, item, &photos)?
                    && seen.insert(&item.id)
                {
                    issues.push(BookIssue {
                        kind,
                        page_id: page.id.clone(),
                        item_id: item.id.clone(),
                        dpi,
                    });
                }
            }
        }
        Ok(issues)
    })
    .await
    .map_err(|e| format!("Task failed: {e}"))?
}

#[tauri::command]
pub async fn export_photo_book(
    book: BookSpec,
    output_path: String,
    format: PdfFormat,
    state: tauri::State<'_, AppState>,
    app_handle: tauri::AppHandle,
) -> Result<(), String> {
    book.validate()?;
    let print = match (&book.output_profile, format) {
        (_, PdfFormat::Pdf) => None,
        (None, _) => return Err("PDF/X needs a print profile".to_string()),
        (Some(path), _) => {
            let profile = PrintProfile::load(path)?;
            let cmyk = (format == PdfFormat::X1a)
                .then(|| CmykConverter::new(book.color_space, &profile))
                .transpose()?;
            Some(PrintSetup {
                profile,
                title: file_stem(&output_path),
                cmyk,
            })
        }
    };
    let placements = book.placements();
    let cancellation_token = register_export_task(&state.export_task_token)?;
    let task_guard = ExportTaskGuard::with_app_handle(
        Arc::clone(&state.export_task_token),
        Arc::clone(&cancellation_token),
        app_handle.clone(),
    );
    let context = match get_or_init_gpu_context(&state, &app_handle) {
        Ok(context) => context,
        Err(_) if cancellation_token.load(Ordering::SeqCst) => return Ok(()),
        Err(error) => return Err(error),
    };

    tokio::spawn(async move {
        let _task_guard = task_guard;
        let part = format!("{output_path}.part");
        let worker_handle = app_handle.clone();
        let worker_token = Arc::clone(&cancellation_token);
        let worker_part = part.clone();
        let result = tokio::task::spawn_blocking(move || {
            write_book(
                &book,
                &placements,
                &worker_part,
                print.as_ref(),
                &context,
                &worker_handle,
                &worker_token,
            )
        })
        .await
        .unwrap_or_else(|e| Err(format!("Thread crashed: {e}")));

        let state = app_handle.state::<AppState>();
        finish_export_task(&state.export_task_token, &cancellation_token, |cancelled| {
            let result = match &result {
                Ok(()) if !cancelled => fs::rename(&part, &output_path).map_err(|e| e.to_string()),
                other => other.clone(),
            };
            if cancelled || result.is_err() {
                let _ = fs::remove_file(&part);
            }
            match (cancelled, result) {
                (true, _) => {
                    let _ = app_handle.emit("export-cancelled", ());
                }
                (false, Err(error)) => {
                    log::error!("Photo book export failed: {error}");
                    let _ = app_handle.emit("export-error", error);
                }
                (false, Ok(())) => {
                    let _ = app_handle.emit(
                        "export-complete",
                        serde_json::json!({ "exported": 1, "skipped": 0 }),
                    );
                }
            }
        });
    });
    Ok(())
}
