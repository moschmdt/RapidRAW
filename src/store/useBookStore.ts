import { invoke } from '@tauri-apps/api/core';
import { v4 as uuidv4 } from 'uuid';
import { create } from 'zustand';
import {
  BookCover,
  BookIssue,
  BookItem,
  BookLayout,
  BookPage,
  BookSection,
  BookTextLook,
  BookTextStyle,
  PhotoBook,
} from '../types/book';
import { Invokes } from '../types/invokes';
import { Album } from '../types/library';
import { loadAlbums } from './useNavigatorStore';

const MAX_UNDO = 100;
const SAVE_DELAY = 500;

const defaultBook = (): PhotoBook => ({
  widthMm: 210,
  heightMm: 210,
  bleedMm: 3,
  marginMm: 10,
  gapMm: 4,
  dpi: 300,
  colorSpace: 'srgb',
  jpegQuality: 95,
  background: '#ffffff',
  sections: [{ id: uuidv4(), name: '', pages: [{ id: uuidv4(), items: [] }] }],
});

export interface TemplateCell {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type AlignEdge = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';
export type StackMove = 'front' | 'forward' | 'backward' | 'back';

export type ShapeKind = 'rectangle' | 'ellipse' | 'line';

interface BookState {
  issues: BookIssue[] | 'failed' | null;
  zoom: number;
  clipboard: BookItem[];
  albumId: string | null;
  book: PhotoBook | null;
  pageId: string | null;
  selection: string[];
  past: PhotoBook[];
  future: PhotoBook[];
  gestureBase: PhotoBook | null;
  open: (album: Album) => void;
  setPage: (pageId: string) => void;
  addCover: () => void;
  deleteCover: () => void;
  addSection: (afterSectionId?: string) => void;
  renameSection: (id: string, name: string) => void;
  moveSection: (id: string, direction: -1 | 1) => void;
  deleteSection: (id: string) => void;
  movePageToSection: (pageId: string, sectionId: string) => void;
  groupItems: (ids: string[]) => void;
  ungroupItems: (ids: string[]) => void;
  addTextBox: (styleId?: string) => void;
  setTextStyle: (styleId: string | undefined) => void;
  addTextStyle: (name: string, look: BookTextLook) => string | undefined;
  renameTextStyle: (id: string, name: string) => void;
  deleteTextStyle: (id: string) => void;
  select: (ids: string[]) => void;
  edit: (change: (book: PhotoBook) => PhotoBook) => void;
  preview: (change: (book: PhotoBook) => PhotoBook) => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;
  addPage: (afterPageId?: string) => void;
  duplicatePage: (pageId: string) => void;
  deletePage: (pageId: string) => void;
  movePage: (pageId: string, direction: -1 | 1) => void;
  movePageTo: (pageId: string, targetId: string) => void;
  toggleNumber: (pageId: string) => void;
  applyTemplate: (cells: TemplateCell[]) => void;
  saveLayout: (name: string) => void;
  applyLayout: (id: string) => void;
  updateLayout: (id: string) => void;
  renameLayout: (id: string, name: string) => void;
  deleteLayout: (id: string) => void;
  detachLayout: () => void;
  setPhoto: (itemId: string, photo: string | null) => void;
  addPhotoFrame: (photo: string, x: number, y: number) => void;
  deleteItems: (ids: string[]) => void;
  alignItems: (edge: AlignEdge) => void;
  distributeItems: (axis: 'x' | 'y') => void;
  matchSize: (side: 'w' | 'h') => void;
  stackItems: (move: StackMove) => void;
  toggleLock: () => void;
  swapPhotos: () => void;
  selectAll: () => void;
  copyItems: () => void;
  pasteItems: () => void;
  duplicateItems: () => void;
  addShape: (kind: ShapeKind) => void;
  addCaption: (itemId: string, text: string) => void;
  toggleSpread: (itemId: string) => void;
  setBackgroundPhoto: (photo: string, itemId?: string) => void;
  autoFill: (photos: string[], layouts: TemplateCell[][][], aspects: Record<string, number>) => void;
  importDesign: (source: PhotoBook) => void;
  check: () => Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

const flushSave = () => {
  if (saveTimer === null) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  const { albumId, book } = useBookStore.getState();
  if (albumId && book) invoke(Invokes.AlbumUpdate, { id: albumId, patch: { book } }).then(() => loadAlbums());
};

const scheduleSave = () => {
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, SAVE_DELAY);
};

export const mapPages = (book: PhotoBook, change: (page: BookPage) => BookPage): PhotoBook => ({
  ...book,
  cover: book.cover && { ...book.cover, page: change(book.cover.page) },
  sections: book.sections.map((section) => ({ ...section, pages: section.pages.map(change) })),
});

export const patchItems = (book: PhotoBook, patches: Record<string, Partial<BookItem>>): PhotoBook =>
  mapPages(book, (page) => ({
    ...page,
    items: page.items.map((item) => (patches[item.id] ? { ...item, ...patches[item.id] } : item)),
  }));

const boundsOf = (book: PhotoBook, { x, y, w, h, rotation }: BookItem) => {
  if (!rotation) return { x0: x, y0: y, x1: x + w, y1: y + h };
  const cos = Math.abs(Math.cos((rotation * Math.PI) / 180));
  const sin = Math.abs(Math.sin((rotation * Math.PI) / 180));
  const halfW = (w * cos + (h * book.heightMm * sin) / book.widthMm) / 2;
  const halfH = (h * cos + (w * book.widthMm * sin) / book.heightMm) / 2;
  return { x0: x + w / 2 - halfW, y0: y + h / 2 - halfH, x1: x + w / 2 + halfW, y1: y + h / 2 + halfH };
};

const unionOf = (bounds: Array<ReturnType<typeof boundsOf>>) => ({
  x0: Math.min(...bounds.map((b) => b.x0)),
  y0: Math.min(...bounds.map((b) => b.y0)),
  x1: Math.max(...bounds.map((b) => b.x1)),
  y1: Math.max(...bounds.map((b) => b.y1)),
});

export const boxOf = (book: PhotoBook, items: BookItem[]) => unionOf(items.map((item) => boundsOf(book, item)));

export const outerBoxOf = (book: PhotoBook, items: BookItem[]) => {
  const bounds = items.map((item) => {
    const { x0, y0, x1, y1 } = boundsOf(book, item);
    const [top, right, bottom, left] = item.margin ?? [0, 0, 0, 0];
    return {
      x0: x0 - left / book.widthMm,
      y0: y0 - top / book.heightMm,
      x1: x1 + right / book.widthMm,
      y1: y1 + bottom / book.heightMm,
    };
  });
  return unionOf(bounds);
};

const unitsOf = (book: PhotoBook, items: BookItem[]) => {
  const units = new Map<string, BookItem[]>();
  for (const item of items) {
    const key = item.groupId ?? item.id;
    units.set(key, [...(units.get(key) ?? []), item]);
  }
  return [...units.values()].map((unit) => ({ unit, box: outerBoxOf(book, unit) }));
};

export const insidePages = (book: PhotoBook): BookPage[] => book.sections.flatMap((section) => section.pages);

export const allPages = (book: PhotoBook): BookPage[] => [
  ...(book.cover ? [book.cover.page] : []),
  ...insidePages(book),
];

type Spread = Array<BookPage | null>;

export const spreadsOf = (book: PhotoBook): Spread[] => {
  const pages = insidePages(book);
  const middle = pages.slice(1, -1);
  return [
    ...(book.cover ? [[book.cover.page]] : []),
    [null, pages[0]],
    ...Array.from({ length: Math.ceil(middle.length / 2) }, (_, i) => [middle[2 * i], middle[2 * i + 1] ?? null]),
    ...(pages.length > 1 ? [[pages[pages.length - 1], null]] : []),
  ];
};

export const sideOf = (spread: Spread, slot: number): 'left' | 'right' | undefined => {
  if (spread.length === 1) return undefined;
  return slot === 0 ? 'left' : 'right';
};

export const placeOf = (book: PhotoBook, pageId: string) => {
  const spread = spreadsOf(book).find((slots) => slots.some((page) => page?.id === pageId)) ?? [];
  const slot = spread.findIndex((page) => page?.id === pageId);
  return { side: sideOf(spread, slot), facing: spread[1 - slot] ?? null };
};

const numberItem = (book: PhotoBook, page: BookPage, side: 'left' | 'right'): BookItem => {
  const { position, styleId } = book.pageNumbers!;
  const x = Math.max(book.marginMm, 5) / book.widthMm;
  const h = Math.max(book.marginMm, 8) / book.heightMm;
  return {
    ...lookOf(textStylesOf(book).find((style) => style.id === styleId) ?? {}),
    id: `number-${page.id}`,
    type: 'text',
    x,
    y: 1 - h,
    w: 1 - 2 * x,
    h,
    text: String(insidePages(book).findIndex((other) => other.id === page.id) + 1),
    align: position === 'center' ? 'center' : side,
    verticalAlign: 'center',
  };
};

export const printItems = (book: PhotoBook, page: BookPage): BookItem[] => {
  const { side, facing } = placeOf(book, page.id);
  if (!side) return page.items;
  const reaching = (facing?.items ?? [])
    .filter((item) => item.spread)
    .map((item) => ({ ...item, x: item.x + (side === 'left' ? 1 : -1) }));
  const number = book.pageNumbers && !page.hidesNumber ? [numberItem(book, page, side)] : [];
  return [...reaching, ...page.items, ...number];
};

export const printable = (book: PhotoBook): PhotoBook =>
  mapPages(book, (page) => ({ ...page, items: printItems(book, page) }));

const coverWidth = ({ widthMm, spineMm }: BookCover) => 2 * widthMm + spineMm;

export const resizeCover = (book: PhotoBook, patch: Partial<Omit<BookCover, 'page'>>): PhotoBook => {
  if (!book.cover) return book;
  const from = book.cover;
  const to = { ...from, ...patch };
  const move = (x: number) => {
    const mm = x * coverWidth(from);
    const spineEnd = from.widthMm + from.spineMm;
    if (mm <= from.widthMm) return ((mm / from.widthMm) * to.widthMm) / coverWidth(to);
    if (mm < spineEnd) return (to.widthMm + ((mm - from.widthMm) / from.spineMm) * to.spineMm) / coverWidth(to);
    return (to.widthMm + to.spineMm + ((mm - spineEnd) / from.widthMm) * to.widthMm) / coverWidth(to);
  };
  const items = from.page.items.map((item) => {
    const x = move(item.x);
    return { ...item, x, w: move(item.x + item.w) - x };
  });
  return { ...book, cover: { ...to, page: { ...from.page, items } } };
};

export const sizedFor = (book: PhotoBook, pageId: string | undefined): PhotoBook =>
  book.cover && book.cover.page.id === pageId
    ? { ...book, widthMm: coverWidth(book.cover), heightMm: book.cover.heightMm, bleedMm: book.cover.bleedMm }
    : book;

const panelAt = ({ cover }: PhotoBook, pageId: string, x: number) => {
  if (cover?.page.id !== pageId) return { x: 0, w: 1 };
  const w = cover.widthMm / coverWidth(cover);
  return { x: x < 0.5 ? 0 : 1 - w, w };
};

export const pageOf = (book: PhotoBook, pageId: string | null): BookPage | undefined =>
  allPages(book).find((page) => page.id === pageId) ?? allPages(book)[0];

export const usedPhotos = (book: PhotoBook): Set<string> =>
  new Set(
    allPages(book)
      .flatMap((page) => page.items)
      .map((item) => item.photo)
      .filter((photo): photo is string => !!photo),
  );

const locate = (book: PhotoBook, pageId: string) => {
  for (let s = 0; s < book.sections.length; s++) {
    const p = book.sections[s].pages.findIndex((page) => page.id === pageId);
    if (p >= 0) return { s, p };
  }
  return null;
};

const withSection = (book: PhotoBook, s: number, change: (section: BookSection) => BookSection): PhotoBook => ({
  ...book,
  sections: book.sections.map((section, i) => (i === s ? change(section) : section)),
});

const cellFrames = (book: PhotoBook, cells: TemplateCell[]): Array<Pick<BookItem, 'x' | 'y' | 'w' | 'h'>> => {
  const mx = book.marginMm / book.widthMm;
  const my = book.marginMm / book.heightMm;
  const gx = book.gapMm / 2 / book.widthMm;
  const gy = book.gapMm / 2 / book.heightMm;
  const bx = book.marginMm === 0 ? book.bleedMm / book.widthMm : 0;
  const by = book.marginMm === 0 ? book.bleedMm / book.heightMm : 0;
  const eps = 1e-6;
  return cells.map((cell) => {
    const left = cell.x < eps ? -bx : gx;
    const right = cell.x + cell.width > 1 - eps ? bx : -gx;
    const top = cell.y < eps ? -by : gy;
    const bottom = cell.y + cell.height > 1 - eps ? by : -gy;
    const x0 = mx + cell.x * (1 - 2 * mx) + left;
    const x1 = mx + (cell.x + cell.width) * (1 - 2 * mx) + right;
    const y0 = my + cell.y * (1 - 2 * my) + top;
    const y1 = my + (cell.y + cell.height) * (1 - 2 * my) + bottom;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  });
};

const dropLoneGroups = (page: BookPage): BookPage => ({
  ...page,
  items: page.items.map((item) =>
    item.groupId && page.items.filter((other) => other.groupId === item.groupId).length < 2
      ? { ...item, groupId: undefined }
      : item,
  ),
});

const DEFAULT_TEXT_STYLES: BookTextStyle[] = [
  { id: 'title', name: '', fontWeight: 700, fontSize: 36, lineHeight: 1.2, color: '#000000', align: 'left' },
  { id: 'subtitle', name: '', fontWeight: 400, fontSize: 24, lineHeight: 1.2, color: '#000000', align: 'left' },
  { id: 'body', name: '', fontWeight: 400, fontSize: 12, lineHeight: 1.4, color: '#000000', align: 'left' },
  { id: 'caption', name: '', fontWeight: 400, fontSize: 9, lineHeight: 1.2, color: '#000000', align: 'left' },
];

export const textStylesOf = (book: PhotoBook) => book.textStyles ?? DEFAULT_TEXT_STYLES;

const lookOf = ({
  fontFamily,
  fontWeight,
  fontSize,
  lineHeight,
  color,
  align,
  verticalAlign,
}: BookTextLook): BookTextLook => ({
  fontFamily,
  fontWeight,
  fontSize,
  lineHeight,
  color,
  align,
  verticalAlign,
});

const mapTexts = (book: PhotoBook, change: (item: BookItem) => BookItem): PhotoBook => {
  const mapItems = <T extends { items: BookItem[] }>(owner: T): T => ({
    ...owner,
    items: owner.items.map((item) => (item.type === 'text' ? change(item) : item)),
  });
  return { ...mapPages(book, mapItems), layouts: book.layouts?.map(mapItems) };
};

export const patchTexts = (book: PhotoBook, items: BookItem[], look: BookTextLook, styleId?: string): PhotoBook => {
  const styleIds = new Set([styleId, ...items.map((item) => item.styleId)].filter((id) => id !== undefined));
  const itemIds = new Set(items.map((item) => item.id));
  const styles = textStylesOf(book);
  return {
    ...mapTexts(book, (item) =>
      itemIds.has(item.id) || (item.styleId && styleIds.has(item.styleId)) ? { ...item, ...look } : item,
    ),
    textStyles: styles.map((style) => (styleIds.has(style.id) ? { ...style, ...look } : style)),
  };
};

const frameLook = ({ shape, fill, borderMm, borderColor, radiusMm, shadowMm }: BookItem) => ({
  shape,
  fill,
  borderMm,
  borderColor,
  radiusMm,
  shadowMm,
});

const layoutSlot = (item: BookItem) => ({
  type: item.type,
  x: item.x,
  y: item.y,
  w: item.w,
  h: item.h,
  groupId: item.groupId,
  rotation: item.rotation,
  padding: item.padding,
  margin: item.margin,
  spread: item.spread,
  styleId: item.styleId,
  ...lookOf(item),
  ...frameLook(item),
});

const captureLayout = (page: BookPage, id: string, name: string): { layout: BookLayout; page: BookPage } => {
  const items = page.items.map((item) => ({ ...item, slot: item.slot ?? uuidv4() }));
  return {
    layout: { id, name, items: items.map((item) => ({ ...layoutSlot(item), id: item.slot })) },
    page: { ...page, layoutId: id, items },
  };
};

const placeLayout = (page: BookPage, layout: BookLayout): BookPage => {
  const free = new Set(page.items);
  const matched = layout.items.map((slot) => {
    const item = page.items.find((other) => other.slot === slot.id && other.type === slot.type);
    if (item) free.delete(item);
    return item;
  });
  const items = layout.items.map((slot, i): BookItem => {
    const item = matched[i] ?? [...free].find((other) => other.type === slot.type);
    if (item) free.delete(item);
    return {
      ...(item ?? { photo: slot.type === 'photo' ? null : undefined, text: slot.type === 'text' ? '' : undefined }),
      ...layoutSlot(slot),
      id: item?.id ?? uuidv4(),
      slot: slot.id,
    };
  });
  const extra = [...free]
    .filter((item) => item.photo || item.text || (item.type === 'shape' && !item.slot))
    .map((item) => ({ ...item, slot: undefined }));
  return dropLoneGroups({ ...page, layoutId: layout.id, items: [...items, ...extra] });
};

const unlink = (page: BookPage): BookPage => ({
  ...page,
  layoutId: undefined,
  items: page.items.map((item) => ({ ...item, slot: undefined })),
});

const withSections = (book: PhotoBook, sections: BookSection[]): PhotoBook => ({
  ...book,
  sections: sections.filter((section) => section.pages.length > 0),
});

const settleSpreads = (book: PhotoBook): PhotoBook => {
  if (!allPages(book).some((page) => page.items.some((item) => item.spread))) return book;
  const sides = new Map(
    spreadsOf(book).flatMap((spread) => spread.map((page, slot) => [page?.id, sideOf(spread, slot)] as const)),
  );
  return mapPages(book, (page) => {
    const side = sides.get(page.id);
    return {
      ...page,
      items: page.items.map((item) => {
        if (!item.spread || item.spread === side) return item;
        return { ...item, spread: side, x: side ? item.x + (side === 'left' ? 1 : -1) : item.x };
      }),
    };
  });
};

const settleSpine = (book: PhotoBook): PhotoBook => {
  if (!book.cover?.paperMm) return book;
  const { paperMm, boardMm = 0 } = book.cover;
  const thickness = Math.ceil(insidePages(book).length / 2) * paperMm + boardMm;
  const spineMm = Math.max(Math.round(thickness * 10) / 10, 1);
  return spineMm === book.cover.spineMm ? book : resizeCover(book, { spineMm });
};

const settle = (book: PhotoBook) => settleSpine(settleSpreads(book));

const fitScore = (book: PhotoBook, cells: TemplateCell[], photos: string[], aspects: Record<string, number>) =>
  cellFrames(book, cells).reduce((sum, { w, h }, i) => {
    const frame = (w * book.widthMm) / (h * book.heightMm);
    return sum + Math.abs(Math.log((aspects[photos[i]] ?? frame) / frame));
  }, 0);

export const useBookStore = create<BookState>((set, get) => {
  const commit = (next: PhotoBook) => {
    const { book, past, gestureBase } = get();
    if (!book) return;
    set({ book: settle(next), past: [...past, gestureBase ?? book].slice(-MAX_UNDO), future: [], gestureBase: null });
    scheduleSave();
  };

  const selectedItems = () => {
    const { book, pageId, selection } = get();
    return ((book && pageOf(book, pageId)?.items) ?? []).filter((item) => selection.includes(item.id));
  };

  const movableItems = () => selectedItems().filter((item) => !item.locked);

  const editPage = (change: (page: BookPage) => BookPage) => {
    const { book, pageId } = get();
    const page = book && pageOf(book, pageId);
    if (book && page) commit(mapPages(book, (other) => (other.id === page.id ? change(other) : other)));
  };

  const insertCopies = (sources: BookItem[]) => {
    const { book, pageId } = get();
    const page = book && pageOf(book, pageId);
    if (!book || !page || sources.length === 0) return;
    const taken = (offset: number) =>
      page.items.some((item) => item.x === sources[0].x + offset && item.y === sources[0].y + offset);
    let offset = 0;
    while (taken(offset)) offset += 0.02;
    const groups = new Map(sources.map((item) => [item.groupId, uuidv4()]));
    const styles = textStylesOf(book);
    const copies = sources.map((item) => {
      const style = styles.find((other) => other.id === item.styleId);
      return {
        ...item,
        ...(style && lookOf(style)),
        styleId: style?.id,
        id: uuidv4(),
        slot: undefined,
        locked: undefined,
        groupId: item.groupId && groups.get(item.groupId),
        x: item.x + offset,
        y: item.y + offset,
      };
    });
    editPage((other) => dropLoneGroups({ ...other, items: [...other.items, ...copies] }));
    set({ selection: copies.map((item) => item.id) });
  };

  return {
    issues: null,
    zoom: 1,
    clipboard: [],
    albumId: null,
    book: null,
    pageId: null,
    selection: [],
    past: [],
    future: [],
    gestureBase: null,

    open: (album) => {
      if (get().albumId === album.id) return;
      flushSave();
      const book = album.book ?? defaultBook();
      set({
        albumId: album.id,
        book,
        issues: null,
        zoom: 1,
        pageId: allPages(book)[0]?.id ?? null,
        selection: [],
        past: [],
        future: [],
        gestureBase: null,
      });
    },

    setPage: (pageId) => set({ pageId, selection: [] }),
    select: (selection) => set({ selection }),

    addCover: () => {
      const { book } = get();
      if (!book || book.cover) return;
      const page: BookPage = { id: uuidv4(), items: [] };
      commit({
        ...book,
        cover: { page, widthMm: book.widthMm + 5, heightMm: book.heightMm + 5, spineMm: 8, bleedMm: 10 },
      });
      set({ pageId: page.id, selection: [] });
    },

    deleteCover: () => {
      const { book, pageId } = get();
      if (!book?.cover) return;
      const next = { ...book, cover: undefined };
      commit(next);
      set({ pageId: pageOf(next, pageId)?.id ?? null, selection: [] });
    },

    addSection: (afterSectionId) => {
      const { book } = get();
      if (!book) return;
      const page: BookPage = { id: uuidv4(), items: [] };
      const sections = [...book.sections];
      const at = sections.findIndex((section) => section.id === afterSectionId);
      sections.splice(at < 0 ? sections.length : at + 1, 0, { id: uuidv4(), name: '', pages: [page] });
      commit({ ...book, sections });
      set({ pageId: page.id, selection: [] });
    },

    renameSection: (id, name) => {
      const { book } = get();
      const s = book?.sections.findIndex((section) => section.id === id) ?? -1;
      if (!book || s < 0 || book.sections[s].name === name) return;
      commit(withSection(book, s, (section) => ({ ...section, name })));
    },

    moveSection: (id, direction) => {
      const { book } = get();
      if (!book) return;
      const at = book.sections.findIndex((section) => section.id === id);
      const target = at + direction;
      if (at < 0 || target < 0 || target >= book.sections.length) return;
      const sections = [...book.sections];
      [sections[at], sections[target]] = [sections[target], sections[at]];
      commit({ ...book, sections });
    },

    deleteSection: (id) => {
      const { book, pageId } = get();
      if (!book || book.sections.length < 2) return;
      const next = withSections(
        book,
        book.sections.filter((section) => section.id !== id),
      );
      commit(next);
      set({ pageId: pageOf(next, pageId)?.id ?? null, selection: [] });
    },

    movePageToSection: (pageId, sectionId) => {
      const { book } = get();
      const at = book && locate(book, pageId);
      if (!book || !at || book.sections[at.s].id === sectionId) return;
      const page = book.sections[at.s].pages[at.p];
      commit(
        withSections(
          book,
          book.sections.map((section) => ({
            ...section,
            pages:
              section.id === sectionId
                ? [...section.pages, page]
                : section.pages.filter((other) => other.id !== pageId),
          })),
        ),
      );
    },

    groupItems: (ids) => {
      if (ids.length < 2) return;
      const groupId = uuidv4();
      get().edit((book) =>
        mapPages(patchItems(book, Object.fromEntries(ids.map((id) => [id, { groupId }]))), dropLoneGroups),
      );
    },

    ungroupItems: (ids) =>
      get().edit((book) =>
        mapPages(book, (page) => {
          const groups = new Set(page.items.filter((item) => ids.includes(item.id)).map((item) => item.groupId));
          return {
            ...page,
            items: page.items.map((item) =>
              item.groupId && groups.has(item.groupId) ? { ...item, groupId: undefined } : item,
            ),
          };
        }),
      ),

    addTextBox: (styleId = 'body') => {
      const { book, pageId } = get();
      const page = book && pageOf(book, pageId);
      if (!book || !page) return;
      const style = textStylesOf(book).find((other) => other.id === styleId);
      const panel = panelAt(book, page.id, 1);
      const box: BookItem = {
        id: uuidv4(),
        type: 'text',
        x: panel.x + 0.25 * panel.w,
        y: 0.45,
        w: 0.5 * panel.w,
        h: 0.1,
        text: '',
        styleId: style?.id,
        ...lookOf(style ?? { fontWeight: 400, fontSize: 18, color: '#000000', align: 'left' }),
      };
      commit(mapPages(book, (p) => (p.id === page.id ? { ...p, items: [...p.items, box] } : p)));
      set({ pageId: page.id, selection: [box.id] });
    },

    setTextStyle: (styleId) => {
      const { book } = get();
      const texts = selectedItems().filter((item) => item.type === 'text');
      const style = book && textStylesOf(book).find((other) => other.id === styleId);
      if (!book || texts.length === 0) return;
      const patch = { styleId: style?.id, ...(style && lookOf(style)) };
      commit(patchItems(book, Object.fromEntries(texts.map((item) => [item.id, patch]))));
    },

    addTextStyle: (name, look) => {
      const { book } = get();
      if (!book) return;
      const style = { ...lookOf(look), id: uuidv4(), name };
      const texts = selectedItems().filter((item) => item.type === 'text');
      commit({
        ...patchItems(book, Object.fromEntries(texts.map((item) => [item.id, { styleId: style.id, ...lookOf(look) }]))),
        textStyles: [...textStylesOf(book), style],
      });
      return style.id;
    },

    renameTextStyle: (id, name) =>
      get().edit((book) => ({
        ...book,
        textStyles: textStylesOf(book).map((style) => (style.id === id ? { ...style, name } : style)),
      })),

    deleteTextStyle: (id) =>
      get().edit((book) => ({
        ...mapTexts(book, (item) => (item.styleId === id ? { ...item, styleId: undefined } : item)),
        textStyles: textStylesOf(book).filter((style) => style.id !== id),
      })),

    edit: (change) => {
      const { book } = get();
      if (book) commit(change(book));
    },

    preview: (change) => {
      const { book, gestureBase } = get();
      if (!book) return;
      set({ book: settle(change(book)), gestureBase: gestureBase ?? book });
    },

    endGesture: () => {
      const { book, gestureBase, past } = get();
      if (!book || !gestureBase) return;
      set({ past: [...past, gestureBase].slice(-MAX_UNDO), future: [], gestureBase: null });
      scheduleSave();
    },

    undo: () => {
      get().endGesture();
      const { book, past, future } = get();
      const previous = past[past.length - 1];
      if (!book || !previous) return;
      set({ book: previous, past: past.slice(0, -1), future: [book, ...future], selection: [] });
      scheduleSave();
    },

    redo: () => {
      get().endGesture();
      const { book, past, future } = get();
      const next = future[0];
      if (!book || !next) return;
      set({ book: next, past: [...past, book], future: future.slice(1), selection: [] });
      scheduleSave();
    },

    addPage: (afterPageId) => {
      const { book, pageId } = get();
      if (!book) return;
      const at = locate(book, afterPageId ?? pageId ?? '') ?? {
        s: book.sections.length - 1,
        p: book.sections[book.sections.length - 1].pages.length - 1,
      };
      const page: BookPage = { id: uuidv4(), items: [] };
      commit(
        withSection(book, at.s, (section) => ({
          ...section,
          pages: [...section.pages.slice(0, at.p + 1), page, ...section.pages.slice(at.p + 1)],
        })),
      );
      set({ pageId: page.id, selection: [] });
    },

    duplicatePage: (id) => {
      const { book } = get();
      const at = book && locate(book, id);
      if (!book || !at) return;
      const source = book.sections[at.s].pages[at.p];
      const groups = new Map(source.items.map((item) => [item.groupId, uuidv4()]));
      const copy: BookPage = {
        ...source,
        id: uuidv4(),
        items: source.items.map((item) => ({
          ...item,
          id: uuidv4(),
          groupId: item.groupId && groups.get(item.groupId),
        })),
      };
      commit(
        withSection(book, at.s, (section) => ({
          ...section,
          pages: [...section.pages.slice(0, at.p + 1), copy, ...section.pages.slice(at.p + 1)],
        })),
      );
      set({ pageId: copy.id, selection: [] });
    },

    deletePage: (id) => {
      const { book, pageId } = get();
      const at = book && locate(book, id);
      if (!book || !at || insidePages(book).length < 2) return;
      const next = withSections(
        book,
        book.sections.map((section) => ({ ...section, pages: section.pages.filter((page) => page.id !== id) })),
      );
      commit(next);
      if (pageId === id)
        set({ pageId: insidePages(next)[Math.max(0, insidePages(book).findIndex((p) => p.id === id) - 1)].id });
      set({ selection: [] });
    },

    movePage: (id, direction) => {
      const { book } = get();
      const at = book && locate(book, id);
      if (!book || !at) return;
      const target = at.p + direction;
      const pages = [...book.sections[at.s].pages];
      if (target < 0 || target >= pages.length) return;
      [pages[at.p], pages[target]] = [pages[target], pages[at.p]];
      commit(withSection(book, at.s, (section) => ({ ...section, pages })));
    },

    movePageTo: (id, targetId) => {
      const { book } = get();
      const pages = book ? insidePages(book) : [];
      const from = pages.findIndex((page) => page.id === id);
      const to = pages.findIndex((page) => page.id === targetId);
      if (!book || from < 0 || to < 0 || from === to) return;
      const place = (page: BookPage) => {
        if (page.id === id) return [];
        if (page.id !== targetId) return [page];
        return from < to ? [page, pages[from]] : [pages[from], page];
      };
      commit(
        withSections(
          book,
          book.sections.map((section) => ({ ...section, pages: section.pages.flatMap(place) })),
        ),
      );
    },

    toggleNumber: (id) =>
      get().edit((book) =>
        mapPages(book, (page) => (page.id === id ? { ...page, hidesNumber: !page.hidesNumber || undefined } : page)),
      ),

    applyTemplate: (cells) => {
      const { book, pageId } = get();
      const current = book && pageOf(book, pageId);
      if (!book || !current) return;
      const isCover = current.id === book.cover?.page.id;
      const sized = sizedFor(book, current.id);
      const front = panelAt(book, current.id, 1);
      const frames = cellFrames({ ...sized, widthMm: sized.widthMm * front.w }, cells).map((frame) => {
        const x = isCover ? Math.max(frame.x, 0) : frame.x;
        return { ...frame, x: front.x + x * front.w, w: (frame.x + frame.w - x) * front.w };
      });
      commit(
        mapPages(book, (page) => {
          if (page.id !== current.id) return page;
          const isReplaced = (item: BookItem) =>
            item.type === 'photo' && !item.locked && (!isCover || item.x + item.w / 2 > front.x);
          const photos = page.items.filter(isReplaced);
          const others = page.items.filter((item) => !isReplaced(item));
          const items: BookItem[] = frames.map((frame, i) => ({
            ...frame,
            id: photos[i]?.id ?? uuidv4(),
            type: 'photo',
            photo: photos[i]?.photo ?? null,
          }));
          const backdrop = others.filter((item) => item.locked);
          const inFront = others.filter((item) => !item.locked);
          return dropLoneGroups(unlink({ ...page, items: [...backdrop, ...items, ...inFront] }));
        }),
      );
      set({ selection: [] });
    },

    saveLayout: (name) => {
      const { book, pageId } = get();
      const page = book && pageOf(book, pageId);
      if (!book || !page || page.items.length === 0) return;
      const captured = captureLayout(unlink(page), uuidv4(), name);
      commit({
        ...mapPages(book, (other) => (other.id === page.id ? captured.page : other)),
        layouts: [...(book.layouts ?? []), captured.layout],
      });
    },

    applyLayout: (id) => {
      const { book, pageId } = get();
      const layout = book?.layouts?.find((other) => other.id === id);
      const page = book && pageOf(book, pageId);
      if (!book || !layout || !page) return;
      commit(mapPages(book, (other) => (other.id === page.id ? placeLayout(other, layout) : other)));
      set({ selection: [] });
    },

    updateLayout: (id) => {
      const { book, pageId } = get();
      const current = book?.layouts?.find((other) => other.id === id);
      const page = book && pageOf(book, pageId);
      if (!book || !current || page?.layoutId !== id) return;
      const captured = captureLayout(page, id, current.name);
      commit({
        ...mapPages(book, (other) => {
          if (other.id === page.id) return captured.page;
          return other.layoutId === id ? placeLayout(other, captured.layout) : other;
        }),
        layouts: book.layouts!.map((other) => (other.id === id ? captured.layout : other)),
      });
      set({ selection: [] });
    },

    renameLayout: (id, name) =>
      get().edit((book) => ({
        ...book,
        layouts: book.layouts?.map((layout) => (layout.id === id ? { ...layout, name } : layout)),
      })),

    deleteLayout: (id) =>
      get().edit((book) => ({
        ...mapPages(book, (page) => (page.layoutId === id ? unlink(page) : page)),
        layouts: book.layouts?.filter((layout) => layout.id !== id),
      })),

    detachLayout: () => {
      const { book, pageId } = get();
      const page = book && pageOf(book, pageId);
      if (!book || !page?.layoutId) return;
      commit(mapPages(book, (other) => (other.id === page.id ? unlink(other) : other)));
    },

    setPhoto: (itemId, photo) =>
      get().edit((book) =>
        mapPages(book, (page) => ({
          ...page,
          items: page.items.map((item) =>
            item.id === itemId ? { ...item, photo, zoom: 1, panX: 0.5, panY: 0.5 } : item,
          ),
        })),
      ),

    addPhotoFrame: (photo, x, y) => {
      const { book, pageId } = get();
      if (!book || !pageId) return;
      const panel = panelAt(book, pageId, x);
      const w = 0.4 * panel.w;
      const h = 0.4;
      const frame: BookItem = {
        id: uuidv4(),
        type: 'photo',
        x: Math.min(Math.max(x - w / 2, panel.x), panel.x + panel.w - w),
        y: Math.min(Math.max(y - h / 2, 0), 1 - h),
        w,
        h,
        photo,
      };
      commit(mapPages(book, (page) => (page.id === pageId ? { ...page, items: [...page.items, frame] } : page)));
      set({ selection: [frame.id] });
    },

    deleteItems: (ids) => {
      const { book } = get();
      if (!book || ids.length === 0) return;
      commit(
        mapPages(book, (page) =>
          dropLoneGroups({ ...page, items: page.items.filter((item) => item.locked || !ids.includes(item.id)) }),
        ),
      );
      set({ selection: [] });
    },

    alignItems: (edge) => {
      const { book: current, pageId } = get();
      const book = current && sizedFor(current, pageOf(current, pageId)?.id);
      const units = book ? unitsOf(book, movableItems()) : [];
      if (!current || !book || units.length === 0) return;
      const spread = units[0].unit[0].spread;
      const target =
        units.length > 1
          ? outerBoxOf(book, movableItems())
          : { x0: spread === 'right' ? -1 : 0, y0: 0, x1: spread === 'left' ? 2 : 1, y1: 1 };
      const patches: Record<string, Partial<BookItem>> = {};
      for (const { unit, box } of units) {
        const dx = {
          left: target.x0 - box.x0,
          centerX: (target.x0 + target.x1 - box.x0 - box.x1) / 2,
          right: target.x1 - box.x1,
          top: 0,
          centerY: 0,
          bottom: 0,
        }[edge];
        const dy = {
          left: 0,
          centerX: 0,
          right: 0,
          top: target.y0 - box.y0,
          centerY: (target.y0 + target.y1 - box.y0 - box.y1) / 2,
          bottom: target.y1 - box.y1,
        }[edge];
        for (const item of unit) patches[item.id] = { x: item.x + dx, y: item.y + dy };
      }
      commit(patchItems(current, patches));
    },

    distributeItems: (axis) => {
      const { book: current, pageId } = get();
      const book = current && sizedFor(current, pageOf(current, pageId)?.id);
      const start = axis === 'x' ? 'x0' : 'y0';
      const end = axis === 'x' ? 'x1' : 'y1';
      const units = book ? unitsOf(book, movableItems()).sort((a, b) => a.box[start] - b.box[start]) : [];
      if (!current || !book || units.length < 3) return;
      const whole = outerBoxOf(book, movableItems());
      const filled = units.reduce((sum, { box }) => sum + box[end] - box[start], 0);
      const gap = (whole[end] - whole[start] - filled) / (units.length - 1);
      const patches: Record<string, Partial<BookItem>> = {};
      let at = whole[start];
      for (const { unit, box } of units) {
        for (const item of unit) patches[item.id] = { [axis]: item[axis] + at - box[start] };
        at += box[end] - box[start] + gap;
      }
      commit(patchItems(current, patches));
    },

    matchSize: (side) => {
      const { book, selection } = get();
      const items = movableItems();
      const reference = selectedItems().find((item) => item.id === selection[0]);
      if (!book || !reference || items.length === 0) return;
      commit(patchItems(book, Object.fromEntries(items.map((item) => [item.id, { [side]: reference[side] }]))));
    },

    stackItems: (move) => {
      const { selection } = get();
      if (selection.length === 0) return;
      editPage((page) => {
        const isSelected = (item: BookItem) => selection.includes(item.id);
        const chosen = page.items.filter(isSelected);
        const rest = page.items.filter((item) => !isSelected(item));
        if (move === 'front') return { ...page, items: [...rest, ...chosen] };
        if (move === 'back') return { ...page, items: [...chosen, ...rest] };
        const items = move === 'forward' ? [...page.items].reverse() : [...page.items];
        for (let i = 1; i < items.length; i++) {
          if (isSelected(items[i]) && !isSelected(items[i - 1])) [items[i - 1], items[i]] = [items[i], items[i - 1]];
        }
        return { ...page, items: move === 'forward' ? items.reverse() : items };
      });
    },

    toggleLock: () => {
      const { book } = get();
      const items = selectedItems();
      if (!book || items.length === 0) return;
      const locked = items.some((item) => !item.locked) || undefined;
      commit(patchItems(book, Object.fromEntries(items.map((item) => [item.id, { locked }]))));
    },

    swapPhotos: () => {
      const { book } = get();
      const [a, b, ...others] = selectedItems().filter((item) => item.type === 'photo');
      if (!book || !b || others.length > 0) return;
      const framing = { zoom: 1, panX: 0.5, panY: 0.5 };
      commit(patchItems(book, { [a.id]: { ...framing, photo: b.photo }, [b.id]: { ...framing, photo: a.photo } }));
    },

    selectAll: () => {
      const { book, pageId } = get();
      const items = (book && pageOf(book, pageId)?.items) ?? [];
      set({ selection: items.filter((item) => !item.locked).map((item) => item.id) });
    },

    copyItems: () => {
      const items = selectedItems();
      if (items.length > 0) set({ clipboard: items });
    },

    pasteItems: () => insertCopies(get().clipboard),

    duplicateItems: () => insertCopies(selectedItems()),

    addShape: (kind) => {
      const { book, pageId } = get();
      const page = book && pageOf(book, pageId);
      if (!book || !page) return;
      const panel = panelAt(book, page.id, 1);
      const shape: BookItem = {
        id: uuidv4(),
        type: 'shape',
        shape: kind === 'ellipse' ? 'ellipse' : undefined,
        fill: kind === 'line' ? '#000000' : '#cccccc',
        x: panel.x + 0.3 * panel.w,
        y: 0.4,
        w: 0.4 * panel.w,
        h: kind === 'line' ? 0.5 / sizedFor(book, page.id).heightMm : 0.2,
      };
      editPage((other) => ({ ...other, items: [...other.items, shape] }));
      set({ pageId: page.id, selection: [shape.id] });
    },

    addCaption: (itemId, text) => {
      const { book: current } = get();
      const page = current && allPages(current).find((other) => other.items.some((item) => item.id === itemId));
      if (!current || !page) return;
      const book = sizedFor(current, page.id);
      const frame = page.items.find((item) => item.id === itemId)!;
      const styles = textStylesOf(book);
      const style = styles.find((other) => other.id === 'caption') ?? styles[0];
      const lineMm = ((style?.fontSize ?? 9) * (style?.lineHeight ?? 1.2) * 25.4) / 72;
      const h = (2 * lineMm + 0.5) / book.heightMm;
      const x = frame.spread ? book.marginMm / book.widthMm : frame.x;
      const caption: BookItem = {
        ...lookOf(style ?? {}),
        styleId: style?.id,
        id: uuidv4(),
        type: 'text',
        x,
        y: Math.min(boxOf(book, [frame]).y1 + 1 / book.heightMm, 1 - h),
        w: frame.spread ? 1 - 2 * x : frame.w,
        h,
        text,
      };
      commit(mapPages(current, (p) => (p.id === page.id ? { ...p, items: [...p.items, caption] } : p)));
      set({ pageId: page.id, selection: [caption.id] });
    },

    toggleSpread: (itemId) => {
      const { book, pageId } = get();
      const page = book && pageOf(book, pageId);
      const item = page?.items.find((other) => other.id === itemId);
      const side = book && page && placeOf(book, page.id).side;
      if (!book || !item || !side) return;
      const bleed = book.bleedMm / book.widthMm;
      const across = { spread: side, x: (side === 'left' ? 0 : -1) - bleed, w: 2 + 2 * bleed };
      commit(patchItems(book, { [itemId]: item.spread ? { spread: undefined, x: 0, w: 1 } : across }));
    },

    setBackgroundPhoto: (photo, itemId) => {
      const { book: current, pageId } = get();
      const page = current && pageOf(current, pageId);
      if (!current || !page) return;
      const book = sizedFor(current, page.id);
      const spread = page.items.find((item) => item.id === itemId)?.spread;
      const bx = book.bleedMm / book.widthMm;
      const by = book.bleedMm / book.heightMm;
      const background: BookItem = {
        id: itemId ?? uuidv4(),
        type: 'photo',
        photo,
        spread,
        locked: true,
        x: (spread === 'right' ? -1 : 0) - bx,
        y: -by,
        w: (spread ? 2 : 1) + 2 * bx,
        h: 1 + 2 * by,
      };
      const isBackground = (item: BookItem) =>
        item.type === 'photo' && item.locked && item.x <= 0 && item.y <= 0 && item.w >= 1 && item.h >= 1;
      editPage((other) =>
        dropLoneGroups({
          ...other,
          items: [background, ...other.items.filter((item) => item.id !== itemId && !isBackground(item))],
        }),
      );
      set({ selection: [] });
    },

    autoFill: (photos, layouts, aspects) => {
      const { book } = get();
      if (!book || photos.length === 0) return;
      const rest = [...photos];
      const perPage = layouts.length;
      const pageFor = (page: BookPage): BookPage => {
        const batch = rest.splice(0, perPage);
        const [cells] = [...layouts[batch.length - 1]].sort(
          (a, b) => fitScore(book, a, batch, aspects) - fitScore(book, b, batch, aspects),
        );
        const frames = cellFrames(book, cells).map((frame, i): BookItem => ({
          ...frame,
          id: uuidv4(),
          type: 'photo',
          photo: batch[i],
        }));
        return { ...page, items: [...page.items, ...frames] };
      };
      const filled = book.sections.map((section) => ({
        ...section,
        pages: section.pages.map((page) => ({
          ...page,
          items: page.items.map((item) =>
            item.type === 'photo' && !item.photo && !item.locked && rest.length > 0
              ? { ...item, photo: rest.shift()!, zoom: 1, panX: 0.5, panY: 0.5 }
              : item,
          ),
        })),
      }));
      const sections = filled.map((section) => ({
        ...section,
        pages: section.pages.map((page) =>
          rest.length > 0 && page.items.every((item) => item.locked) ? pageFor(page) : page,
        ),
      }));
      const last = sections[sections.length - 1];
      while (rest.length > 0) last.pages.push(pageFor({ id: uuidv4(), items: [] }));
      commit({ ...book, sections });
      set({ selection: [] });
    },

    importDesign: (source) =>
      get().edit((book) => {
        const imported = textStylesOf(source);
        const isNew = <T extends { id: string }>(known: T[]) => {
          const ids = new Set(known.map((entry) => entry.id));
          return (entry: T) => !ids.has(entry.id);
        };
        const restyled = imported.reduce((next, style) => patchTexts(next, [], lookOf(style), style.id), book);
        const styles = textStylesOf(restyled);
        const layouts = book.layouts ?? [];
        return {
          ...restyled,
          textStyles: [...styles, ...imported.filter(isNew(styles))],
          layouts: [...(restyled.layouts ?? []), ...(source.layouts ?? []).filter(isNew(layouts))],
        };
      }),

    check: async () => {
      const { book } = get();
      if (!book) return;
      const found = await invoke<BookIssue[]>(Invokes.CheckPhotoBook, { book: printable(book) }).catch((err) => {
        console.error('Failed to check the photo book:', err);
        return null;
      });
      if (get().book !== book) return;
      if (!found) {
        set({ issues: 'failed' });
        return;
      }
      const issues = [
        ...found,
        ...insidePages(book)
          .filter((page) => !placeOf(book, page.id).facing)
          .flatMap((page) =>
            page.items
              .filter((item) => item.spread)
              .map((item): BookIssue => ({ kind: 'noFacingPage', pageId: page.id, itemId: item.id })),
          ),
      ];
      set({ issues });
    },
  };
});
