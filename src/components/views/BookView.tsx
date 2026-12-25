import { type PointerEvent as ReactPointerEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { toast } from 'react-toastify';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { invoke } from '@tauri-apps/api/core';
import i18n, { type ParseKeys } from 'i18next';
import { open, save } from '@tauri-apps/plugin-dialog';
import clsx from 'clsx';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import {
  ALargeSmall,
  BookOpen,
  Captions,
  Circle,
  Eye,
  EyeOff,
  Hash,
  Images,
  Minus,
  Square,
  TriangleAlert,
  Wallpaper,
  ZoomIn,
  ZoomOut,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  BoxSelect,
  BringToFront,
  ClipboardPaste,
  CopyPlus,
  Layers,
  Lock,
  LockOpen,
  Move,
  MoveHorizontal,
  MoveVertical,
  RotateCw,
  Scissors,
  SendToBack,
  SquareDashed,
  SquarePadding,
  SquarePaddingBottom,
  SquarePaddingLeft,
  SquarePaddingRight,
  SquarePaddingTop,
  SquareSquare,
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  UnfoldVertical,
  type LucideIcon,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Copy,
  FileDown,
  FolderInput,
  FolderPlus,
  Group,
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
  ImageOff,
  Maximize2,
  MoveDown,
  MoveUp,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Unlink,
} from 'lucide-react';

import Button from '../ui/Button';
import CollapsibleSection from '../ui/CollapsibleSection';
import Dropdown from '../ui/Dropdown';
import Input from '../ui/Input';
import ColorField from '../ui/ColorField';
import FontPicker, { useFontWeights } from '../ui/FontPicker';
import Slider from '../ui/Slider';
import Switch from '../ui/Switch';
import NameInput from '../ui/NameInput';
import PanelHeader from '../ui/PanelHeader';
import SegmentedControl from '../ui/SegmentedControl';
import { cssFontFamily } from '../../utils/fonts';
import Text from '../ui/Text';
import { LAYOUTS } from '../modals/CollageVariants';
import { useElementSize } from '../../hooks/useElementSize';
import { RowIcon, rowClassName } from '../panel/right/NavigatorParts';
import { useContextMenu } from '../../context/ContextMenuContext';
import {
  type AlignEdge,
  allPages,
  boxOf,
  placeOf,
  printable,
  printItems,
  type ShapeKind,
  sideOf,
  spreadsOf,
  insidePages,
  mapPages,
  outerBoxOf,
  pageOf,
  patchItems,
  patchTexts,
  resizeCover,
  sizedFor,
  type StackMove,
  textStylesOf,
  useBookStore,
  usedPhotos,
} from '../../store/useBookStore';
import { findAlbum, useLibraryStore } from '../../store/useLibraryStore';
import { showPanel, useModalGate, useUIStore } from '../../store/useUIStore';
import { OPTION_SEPARATOR, Panel } from '../../types/ui';
import { useProcessStore } from '../../store/useProcessStore';
import {
  BookCover,
  BookIssue,
  BookItem,
  BookPage as BookPageModel,
  BookSection,
  BookSides,
  BookTextLook,
  BookTextStyle,
  PhotoBook,
} from '../../types/book';
import { EXPORT_COLOR_SPACES, Status } from '../../types/export';
import { Invokes } from '../../types/invokes';
import { AlbumItem, ImageFile, SortDirection } from '../../types/library';
import { TextColors, TextVariants } from '../../types/typography';
import LibraryModalFrame from '../modals/LibraryModalFrame';
import { removeFromAlbum, reportLibraryError } from '../../utils/libraryOps';
import { readSortValues } from '../../utils/thumbnails';

const ALIGN_EDGES: Array<{ edge: AlignEdge; label: ParseKeys; icon: LucideIcon }> = [
  { edge: 'left', label: 'book.alignLeft', icon: AlignStartVertical },
  { edge: 'centerX', label: 'book.alignCenter', icon: AlignCenterVertical },
  { edge: 'right', label: 'book.alignRight', icon: AlignEndVertical },
  { edge: 'top', label: 'book.alignTop', icon: AlignStartHorizontal },
  { edge: 'centerY', label: 'book.alignMiddle', icon: AlignCenterHorizontal },
  { edge: 'bottom', label: 'book.alignBottom', icon: AlignEndHorizontal },
];
const STACK_MOVES: Array<{ move: StackMove; label: ParseKeys; icon: LucideIcon }> = [
  { move: 'front', label: 'book.bringToFront', icon: BringToFront },
  { move: 'forward', label: 'book.bringForward', icon: ArrowUp },
  { move: 'backward', label: 'book.sendBackward', icon: ArrowDown },
  { move: 'back', label: 'book.sendToBack', icon: SendToBack },
];
type PdfFormat = 'pdf' | 'pdfX4' | 'pdfX1a';
const PDF_FORMATS: Array<{ id: PdfFormat; label: string }> = [
  { id: 'pdf', label: 'PDF' },
  { id: 'pdfX4', label: 'PDF/X-4' },
  { id: 'pdfX1a', label: 'PDF/X-1a' },
];
const DEFAULT_STYLE_IDS = ['title', 'subtitle', 'body', 'caption'] as const;
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const SPACING_ICONS = {
  padding: {
    all: SquarePadding,
    top: SquarePaddingTop,
    right: SquarePaddingRight,
    bottom: SquarePaddingBottom,
    left: SquarePaddingLeft,
  },
  margin: {
    all: SquareSquare,
    top: ArrowUpToLine,
    right: ArrowRightToLine,
    bottom: ArrowDownToLine,
    left: ArrowLeftToLine,
  },
};
const isDefaultStyle = (id: string): id is (typeof DEFAULT_STYLE_IDS)[number] =>
  (DEFAULT_STYLE_IDS as readonly string[]).includes(id);
const MIN_FRAME = 0.02;
const DEFAULT_FONT_STACK = '"Segoe UI", "Helvetica Neue", "Noto Sans", "DejaVu Sans", "Liberation Sans", Arial';
const HANDLES: Array<[number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];
const SIZE_PRESETS = [
  { id: 'whitewall', label: 'WhiteWall · 270 × 205 mm', width: 270, height: 205 },
  { id: 'square', label: '210 × 210 mm', width: 210, height: 210 },
  { id: 'square30', label: '300 × 300 mm', width: 300, height: 300 },
  { id: 'a4p', label: 'A4 · 210 × 297 mm', width: 210, height: 297 },
  { id: 'a4l', label: 'A4 · 297 × 210 mm', width: 297, height: 210 },
  { id: 'a5p', label: 'A5 · 148 × 210 mm', width: 148, height: 210 },
];

const NUDGES: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const PAGE_NUMBER_PX = 24;
const SNAP_PX = 6;
const DRAG_START_PX = 3;
const PAGE_TURN_MS = 300;
const CANVAS_PADDING_PX = 48;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;
const CHECK_DELAY_MS = 800;
const SHAPES: Array<{ kind: ShapeKind; label: ParseKeys; icon: LucideIcon }> = [
  { kind: 'rectangle', label: 'book.shapes.rectangle', icon: Square },
  { kind: 'ellipse', label: 'book.shapes.ellipse', icon: Circle },
  { kind: 'line', label: 'book.shapes.line', icon: Minus },
];
const CAPTION_FIELDS = ['date', 'place', 'title', 'description'] as const;

let editTimer: ReturnType<typeof setTimeout> | null = null;

const stepEdit = (change: (book: PhotoBook) => PhotoBook) => {
  useBookStore.getState().preview(change);
  if (editTimer) clearTimeout(editTimer);
  editTimer = setTimeout(() => useBookStore.getState().endGesture(), 300);
};

const rotated = (x: number, y: number, degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
};

const snapTo = (edges: number[], lines: number[], reach: number) => {
  let best: { shift: number; line: number } | null = null;
  for (const line of lines) {
    for (const edge of edges) {
      const shift = line - edge;
      if (Math.abs(shift) <= reach && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, line };
    }
  }
  return best;
};

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const pageSize = (book: PhotoBook) => ({ w: book.widthMm + 2 * book.bleedMm, h: book.heightMm + 2 * book.bleedMm });

const spineEdges = ({ cover }: PhotoBook, page: BookPageModel) => {
  if (cover?.page.id !== page.id) return [];
  const total = 2 * cover.widthMm + cover.spineMm;
  return [cover.widthMm / total, (cover.widthMm + cover.spineMm) / total];
};

const itemOf = (book: PhotoBook, id: string): BookItem | undefined =>
  allPages(book)
    .flatMap((page) => page.items)
    .find((item) => item.id === id);

const rectStyle = (book: PhotoBook, item: Pick<BookItem, 'x' | 'y' | 'w' | 'h'>) => {
  const { w, h } = pageSize(book);
  return {
    left: `${((book.bleedMm + item.x * book.widthMm) / w) * 100}%`,
    top: `${((book.bleedMm + item.y * book.heightMm) / h) * 100}%`,
    width: `${((item.w * book.widthMm) / w) * 100}%`,
    height: `${((item.h * book.heightMm) / h) * 100}%`,
  };
};

const itemStyle = (book: PhotoBook, item: BookItem): React.CSSProperties => ({
  ...rectStyle(book, item),
  transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
});

const contentStyle = (book: PhotoBook, { padding = [0, 0, 0, 0] }: BookItem): React.CSSProperties => {
  const [top, right, bottom, left] = padding.map((mm) => `${(mm / pageSize(book).w) * 100}cqw`);
  return { top, right, bottom, left };
};

const frameStyle = (book: PhotoBook, item: BookItem): React.CSSProperties => {
  const size = (mm: number) => `${(mm / pageSize(book).w) * 100}cqw`;
  const { shape, radiusMm, shadowMm } = item;
  return {
    borderRadius: shape === 'ellipse' ? '50%' : radiusMm && size(radiusMm),
    boxShadow:
      shadowMm && (item.photo || item.fill || item.borderMm)
        ? `0 ${size(shadowMm / 3)} ${size(shadowMm)} rgb(0 0 0 / 0.5)`
        : undefined,
  };
};

const FrameBorder = ({ book, item }: { book: PhotoBook; item: BookItem }) =>
  item.borderMm && (item.photo || item.type === 'shape') ? (
    <div
      className="absolute inset-0 pointer-events-none"
      style={{
        borderStyle: 'solid',
        borderWidth: `${(item.borderMm / pageSize(book).w) * 100}cqw`,
        borderColor: item.borderColor ?? '#000000',
        borderRadius: 'inherit',
      }}
    />
  ) : null;

const addCaption = async (item: BookItem, field: (typeof CAPTION_FIELDS)[number]) => {
  const path = item.photo!;
  try {
    let text: string | undefined;
    if (field === 'date') {
      const day = (await readSortValues([path]))[path]?.[0]?.slice(0, 10).replaceAll(':', '-');
      const date = new Date(`${day}T00:00:00`);
      text = isNaN(date.getTime()) ? '' : date.toLocaleDateString(i18n.language, { dateStyle: 'long' });
    } else {
      const { [path]: meta } = await invoke<
        Record<string, { title?: string; caption?: string; location?: { city?: string; country?: string } }>
      >(Invokes.LoadMetaForPaths, { paths: [path] });
      if (field === 'place') text = [meta?.location?.city, meta?.location?.country].filter(Boolean).join(', ');
      else text = field === 'title' ? meta?.title : meta?.caption;
    }
    if (text) useBookStore.getState().addCaption(item.id, text);
    else toast.info(i18n.t('book.noMetadata'));
  } catch (err) {
    reportLibraryError(err);
  }
};

export const dropOnBookPage = (path: string, point: { x: number; y: number }) => {
  const { book, setPhoto, addPhotoFrame } = useBookStore.getState();
  if (!book) return;
  const elements = document.elementsFromPoint(point.x, point.y);
  const frame = elements.find((element) => element.matches('[data-item-id], [data-book-page]'));
  if (frame instanceof HTMLElement && frame.dataset.itemId) {
    setPhoto(frame.dataset.itemId, path);
    return;
  }
  const page = elements.find((element): element is HTMLElement => element.hasAttribute('data-book-page'));
  if (!page) return;
  useBookStore.getState().setPage(page.dataset.bookPage!);
  const rect = page.getBoundingClientRect();
  const sized = sizedFor(book, page.dataset.bookPage);
  const { w, h } = pageSize(sized);
  addPhotoFrame(
    path,
    (((point.x - rect.left) / rect.width) * w - sized.bleedMm) / sized.widthMm,
    (((point.y - rect.top) / rect.height) * h - sized.bleedMm) / sized.heightMm,
  );
};

const PhotoImage = ({ path, item }: { path: string; item: BookItem }) => {
  const src = useProcessStore((state) => state.mediumThumbnails[path] || state.thumbnails[path]);
  if (!src) return null;
  const origin = `${(item.panX ?? 0.5) * 100}% ${(item.panY ?? 0.5) * 100}%`;
  return (
    <img
      src={src}
      draggable={false}
      className="w-full h-full object-cover pointer-events-none select-none"
      style={{ objectPosition: origin, transformOrigin: origin, transform: `scale(${item.zoom ?? 1})` }}
    />
  );
};

interface BookPageProps {
  book: PhotoBook;
  page: BookPageModel;
  selection?: string[];
  pageRef?: RefObject<HTMLDivElement | null>;
  width?: number;
  onPagePointerDown?: (event: ReactPointerEvent) => void;
  onItemPointerDown?: (event: ReactPointerEvent, item: BookItem) => void;
  onItemDoubleClick?: (item: BookItem) => void;
  onItemContextMenu?: (event: React.MouseEvent, item: BookItem) => void;
  onItemWheel?: (event: React.WheelEvent, item: BookItem) => void;
  side?: 'left' | 'right';
  editingId?: string | null;
  framingId?: string | null;
  onTextDone?: (item: BookItem, text: string) => void;
  issues?: BookIssue[];
  isPreview?: boolean;
  children?: React.ReactNode;
}

const placeText = (element: HTMLTextAreaElement, align: BookTextLook['verticalAlign']) => {
  const { height } = element.style;
  element.style.paddingTop = '0px';
  element.style.height = '0px';
  const textHeight = element.scrollHeight;
  element.style.height = height;
  const free = Math.max(element.clientHeight - textHeight, 0);
  element.style.paddingTop = `${align === 'bottom' ? free : align === 'center' ? free / 2 : 0}px`;
};

const BookPage = ({
  book: source,
  page,
  selection = [],
  pageRef,
  width,
  onPagePointerDown,
  onItemPointerDown,
  onItemDoubleClick,
  onItemContextMenu,
  onItemWheel,
  side,
  editingId,
  framingId,
  onTextDone,
  issues = [],
  isPreview,
  children,
}: BookPageProps) => {
  const { t } = useTranslation();
  const book = sizedFor(source, page.id);
  const { w, h } = pageSize(book);
  const ratio = w / h;
  const bleed = (book.bleedMm / w) * 100;
  const bleedY = (book.bleedMm / h) * 100;
  const spineClip = side && (side === 'left' ? `inset(0 ${bleed}% 0 0)` : `inset(0 0 0 ${bleed}%)`);
  const textStyle = (item: BookItem): React.CSSProperties => ({
    fontFamily: item.fontFamily ? cssFontFamily(item.fontFamily) : DEFAULT_FONT_STACK,
    fontWeight: item.fontWeight,
    fontSize: `${(((item.fontSize ?? 18) * 25.4) / 72 / w) * 100}cqw`,
    fontVariantLigatures: 'none',
    lineHeight: item.lineHeight ?? 1.2,
    color: item.color,
    textAlign: item.align,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
  });
  const editing = page.items.find((item) => item.id === editingId);
  const items = printItems(source, page).map((item) => {
    if (isPreview && !isPrinted(item)) return null;
    if (item.type === 'shape') {
      return (
        <div
          key={item.id}
          className="absolute overflow-hidden"
          style={{ ...itemStyle(book, item), ...frameStyle(book, item), background: item.fill }}
          onPointerDown={onItemPointerDown && ((event) => onItemPointerDown(event, item))}
          onContextMenu={onItemContextMenu && ((event) => onItemContextMenu(event, item))}
        >
          <FrameBorder book={book} item={item} />
        </div>
      );
    }
    if (item.type === 'photo') {
      return (
        <div
          key={item.id}
          data-item-id={item.id}
          className={clsx(
            'absolute overflow-hidden',
            !item.photo && 'bg-surface/60 border border-dashed border-text-secondary/40',
            item.id === framingId && 'cursor-move',
          )}
          style={{ ...itemStyle(book, item), ...frameStyle(book, item) }}
          onPointerDown={onItemPointerDown && ((event) => onItemPointerDown(event, item))}
          onDoubleClick={onItemDoubleClick && (() => onItemDoubleClick(item))}
          onContextMenu={onItemContextMenu && ((event) => onItemContextMenu(event, item))}
          onWheel={onItemWheel && ((event) => onItemWheel(event, item))}
        >
          {item.photo && (
            <div className="absolute overflow-hidden" style={contentStyle(book, item)}>
              <PhotoImage path={item.photo} item={item} />
            </div>
          )}
          <FrameBorder book={book} item={item} />
        </div>
      );
    }
    if (item.id === editingId) return null;
    return (
      <div
        key={item.id}
        className={clsx(
          'absolute overflow-hidden select-none',
          item.id === `number-${page.id}` && 'pointer-events-none',
          onItemPointerDown && !item.text && 'border border-dashed border-text-secondary/60',
        )}
        style={itemStyle(book, item)}
        onPointerDown={onItemPointerDown && ((event) => onItemPointerDown(event, item))}
        onDoubleClick={onItemDoubleClick && (() => onItemDoubleClick(item))}
        onContextMenu={onItemContextMenu && ((event) => onItemContextMenu(event, item))}
      >
        <div
          className="absolute flex flex-col overflow-hidden"
          style={{ ...contentStyle(book, item), ...textStyle(item) }}
        >
          <div
            className={clsx(item.verticalAlign === 'center' && 'my-auto', item.verticalAlign === 'bottom' && 'mt-auto')}
          >
            {item.text}
            {'\n'}
          </div>
        </div>
      </div>
    );
  });
  const layer: React.CSSProperties = {
    containerType: 'inline-size',
    transform: side && `translateX(${side === 'left' ? bleed : -bleed}%)`,
  };

  return (
    <div
      className="relative shrink-0"
      style={{
        width: width ?? '100%',
        aspectRatio: String(ratio),
      }}
    >
      {pageRef && (
        <div
          data-book-overflow
          className="absolute inset-0 z-0 opacity-40 pointer-events-none *:pointer-events-auto"
          style={layer}
        >
          {items}
        </div>
      )}
      <div
        ref={pageRef}
        data-book-page={page.id}
        className="absolute inset-0 z-10 overflow-hidden shadow-lg"
        style={{
          ...layer,
          clipPath: isPreview ? `inset(${bleedY}% ${bleed}%)` : spineClip,
          background: page.background ?? book.background,
        }}
        onPointerDown={onPagePointerDown}
      >
        {items}
        {side && (
          <div
            className="absolute inset-y-0 w-px bg-black/25 pointer-events-none"
            style={side === 'left' ? { right: `${bleed}%` } : { left: `${bleed}%` }}
          />
        )}
        {(isPreview ? [] : spineEdges(source, page)).map((x) => (
          <div
            key={x}
            className="absolute pointer-events-none border-l border-dashed border-red-500/60"
            style={rectStyle(book, { x, y: 0, w: 0, h: 1 })}
          />
        ))}
        {!isPreview && (
          <div
            className="absolute pointer-events-none border border-dashed border-red-500/60"
            style={rectStyle(book, { x: 0, y: 0, w: 1, h: 1 })}
          />
        )}
      </div>
      {pageRef && (
        <div className="absolute inset-0 z-20 pointer-events-none" style={layer}>
          {page.items.map((item) => {
            const issue = issues.find((other) => other.itemId === item.id && other.kind !== 'emptyFrame');
            return (
              issue && (
                <div key={`issue-${item.id}`} className="absolute" style={itemStyle(book, item)}>
                  <div
                    className="absolute top-1 left-1 p-1 rounded-md bg-bg-secondary text-yellow-500 pointer-events-auto"
                    data-tooltip={t(`book.issues.${issue.kind}`, { dpi: issue.dpi })}
                  >
                    <TriangleAlert size={14} />
                  </div>
                </div>
              )
            );
          })}
          {page.items
            .filter((item) => selection.includes(item.id) && item.id !== editingId)
            .map((item) => (
              <div
                key={item.id}
                className={clsx(
                  'absolute outline outline-blue-500/60',
                  item.id === framingId ? 'outline-4' : 'outline-2',
                )}
                style={itemStyle(book, item)}
              >
                {item.padding?.some((side) => side > 0) && (
                  <div className="absolute border border-dashed border-blue-500/60" style={contentStyle(book, item)} />
                )}
              </div>
            ))}
          {page.items
            .filter((item) => selection.includes(item.id) && item.margin?.some((side) => side > 0))
            .map((item) => {
              const { x0, y0, x1, y1 } = outerBoxOf(book, [item]);
              return (
                <div
                  key={`margin-${item.id}`}
                  className="absolute border border-dashed border-blue-500/60"
                  style={rectStyle(book, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 })}
                />
              );
            })}
          {editing && (
            <div className="absolute outline outline-2 outline-blue-500/60" style={itemStyle(book, editing)}>
              <div className="absolute" style={contentStyle(book, editing)}>
                <textarea
                  ref={(element) => {
                    if (element) placeText(element, editing.verticalAlign);
                  }}
                  autoFocus
                  className="block w-full h-full pointer-events-auto m-0 p-0 border-0 resize-none overflow-hidden bg-transparent outline-hidden"
                  style={textStyle(editing)}
                  spellCheck={false}
                  defaultValue={editing.text}
                  onInput={(event) => placeText(event.currentTarget, editing.verticalAlign)}
                  onBlur={(event) => onTextDone?.(editing, event.target.value)}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === 'Escape') event.currentTarget.blur();
                  }}
                  onPointerDown={(event) => event.stopPropagation()}
                />
              </div>
            </div>
          )}
          {children}
        </div>
      )}
    </div>
  );
};

const PageEditor = ({
  book: source,
  page,
  side,
  width,
  onEditPhoto,
}: {
  book: PhotoBook;
  page: BookPageModel;
  side?: 'left' | 'right';
  width: number;
  onEditPhoto: (path: string) => void;
}) => {
  const book = sizedFor(source, page.id);
  const { t } = useTranslation();
  const { showContextMenu } = useContextMenu();
  const selection = useBookStore((state) => state.selection);
  const issues = useBookStore((state) => state.issues);
  const { facing } = placeOf(source, page.id);
  const isOwn = (item: BookItem) => page.items.some((other) => other.id === item.id);
  const pageRef = useRef<HTMLDivElement>(null);
  const { setNodeRef } = useDroppable({ id: `book-page-${page.id}`, data: { type: 'book-page' } });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [framingId, setFramingId] = useState<string | null>(null);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});
  const [marquee, setMarquee] = useState<Pick<BookItem, 'x' | 'y' | 'w' | 'h'> | null>(null);

  const activate = () => {
    const store = useBookStore.getState();
    if (pageOf(store.book!, store.pageId)?.id !== page.id) store.setPage(page.id);
  };

  const withGroups = (ids: string[]) => {
    const groups = new Set(page.items.filter((item) => ids.includes(item.id)).map((item) => item.groupId));
    return page.items
      .filter((item) => ids.includes(item.id) || (item.groupId && groups.has(item.groupId)))
      .map((item) => item.id);
  };
  const { w } = pageSize(book);
  const isFraming = framingId !== null && selection.length === 1 && selection[0] === framingId;

  const lines = (moving: Set<string>) => {
    const others = page.items.filter((item) => !moving.has(item.id)).map((item) => outerBoxOf(book, [item]));
    const mx = book.marginMm / book.widthMm;
    const my = book.marginMm / book.heightMm;
    const spine = spineEdges(source, page);
    const farEdge = side && (side === 'left' ? [2] : [-1]);
    const panels = spine.length > 0 ? [...spine, spine[0] / 2, (1 + spine[1]) / 2] : (farEdge ?? []);
    return {
      x: [0, mx, 0.5, 1 - mx, 1, ...panels, ...others.flatMap((b) => [b.x0, (b.x0 + b.x1) / 2, b.x1])],
      y: [0, my, 0.5, 1 - my, 1, ...others.flatMap((b) => [b.y0, (b.y0 + b.y1) / 2, b.y1])],
    };
  };

  const trackPointer = (
    event: ReactPointerEvent,
    onMove: (dxMm: number, dyMm: number, e: PointerEvent, mmPerPx: number) => void,
    onEnd: () => void,
  ) => {
    event.stopPropagation();
    const rect = pageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mmPerPx = w / rect.width;
    const { clientX, clientY } = event;
    let isMoving = false;
    const move = (e: PointerEvent) => {
      const dx = e.clientX - clientX;
      const dy = e.clientY - clientY;
      isMoving = isMoving || Math.hypot(dx, dy) >= DRAG_START_PX;
      if (isMoving) onMove(dx * mmPerPx, dy * mmPerPx, e, mmPerPx);
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      onEnd();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const startGesture = (
    event: ReactPointerEvent,
    compute: (base: PhotoBook, dxMm: number, dyMm: number, e: PointerEvent, mmPerPx: number) => PhotoBook,
  ) => {
    const base = useBookStore.getState().book;
    if (!base) return;
    trackPointer(
      event,
      (dx, dy, e, mmPerPx) => {
        const next = compute(base, dx, dy, e, mmPerPx);
        useBookStore.getState().preview(() => next);
      },
      () => {
        setGuides({});
        useBookStore.getState().endGesture();
      },
    );
  };

  const onItemPointerDown = (event: ReactPointerEvent, item: BookItem) => {
    if (event.button !== 0) return;
    if (!isOwn(item)) {
      event.stopPropagation();
      if (facing) goToItem(facing.id, item.id);
      return;
    }
    activate();
    const store = useBookStore.getState();
    const isDirect = isFraming && item.id === framingId;
    const hit = isDirect ? [item.id] : withGroups([item.id]);
    let next = store.selection;
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      next = next.includes(item.id) ? next.filter((id) => !hit.includes(id)) : [...new Set([...next, ...hit])];
    } else if (isDirect || !next.includes(item.id)) next = hit;
    store.select(next);
    if (!next.includes(item.id)) return;

    const image = pageRef.current?.querySelector<HTMLImageElement>(`[data-item-id="${item.id}"] img`);
    if ((event.altKey || (isFraming && item.id === framingId)) && item.photo && image?.naturalHeight) {
      const aspect = image.naturalWidth / image.naturalHeight;
      const [top, right, bottom, left] = item.padding ?? [0, 0, 0, 0];
      const frameW = item.w * book.widthMm - left - right;
      const frameH = item.h * book.heightMm - top - bottom;
      const zoom = item.zoom ?? 1;
      const excessX = Math.max(frameW, frameH * aspect) * zoom - frameW;
      const excessY = Math.max(frameH, frameW / aspect) * zoom - frameH;
      startGesture(event, (base, dx, dy) => {
        const local = rotated(dx, dy, -(item.rotation ?? 0));
        return patchItems(base, {
          [item.id]: {
            panX: excessX > 0.01 ? clamp((item.panX ?? 0.5) - local.x / excessX, 0, 1) : item.panX,
            panY: excessY > 0.01 ? clamp((item.panY ?? 0.5) - local.y / excessY, 0, 1) : item.panY,
          },
        });
      });
      return;
    }
    const items = page.items.filter((other) => next.includes(other.id) && !other.locked);
    if (items.length === 0) {
      event.stopPropagation();
      return;
    }
    const moving = new Set(items.map((other) => other.id));
    const start = outerBoxOf(book, items);
    const targets = lines(moving);
    startGesture(event, (base, dxMm, dyMm, e, mmPerPx) => {
      let dx = dxMm / book.widthMm;
      let dy = dyMm / book.heightMm;
      if (e.shiftKey) {
        if (Math.abs(dxMm) > Math.abs(dyMm)) dy = 0;
        else dx = 0;
      }
      const reach = e.ctrlKey || e.metaKey ? 0 : SNAP_PX * mmPerPx;
      const snapX = snapTo(
        [start.x0 + dx, (start.x0 + start.x1) / 2 + dx, start.x1 + dx],
        targets.x,
        reach / book.widthMm,
      );
      const snapY = snapTo(
        [start.y0 + dy, (start.y0 + start.y1) / 2 + dy, start.y1 + dy],
        targets.y,
        reach / book.heightMm,
      );
      dx += snapX?.shift ?? 0;
      dy += snapY?.shift ?? 0;
      setGuides({ x: snapX?.line, y: snapY?.line });
      return patchItems(base, Object.fromEntries(items.map((i) => [i.id, { x: i.x + dx, y: i.y + dy }])));
    });
  };

  const movable = page.items.filter((item) => selection.includes(item.id) && !item.locked);
  const single = movable.length === 1 ? movable[0] : null;
  const box = single
    ? { x0: single.x, y0: single.y, x1: single.x + single.w, y1: single.y + single.h }
    : movable.length > 0
      ? boxOf(book, movable)
      : null;

  const onHandlePointerDown = (event: ReactPointerEvent, hx: number, hy: number) => {
    if (!box || event.button !== 0) return;
    const angle = single?.rotation ?? 0;
    const targets = lines(new Set(movable.map((item) => item.id)));
    const outer = outerBoxOf(book, movable);
    const width = box.x1 - box.x0;
    const height = box.y1 - box.y0;
    startGesture(event, (base, dxMm, dyMm, e, mmPerPx) => {
      const local = rotated(dxMm, dyMm, -angle);
      const dx = local.x / book.widthMm;
      const dy = local.y / book.heightMm;
      const reach = angle || e.ctrlKey || e.metaKey ? 0 : SNAP_PX * mmPerPx;
      const snapX = hx ? snapTo([(hx < 0 ? outer.x0 : outer.x1) + dx], targets.x, reach / book.widthMm) : null;
      const snapY = hy ? snapTo([(hy < 0 ? outer.y0 : outer.y1) + dy], targets.y, reach / book.heightMm) : null;
      let newW = Math.max(width + hx * (dx + (snapX?.shift ?? 0)), Math.min(width, MIN_FRAME));
      let newH = Math.max(height + hy * (dy + (snapY?.shift ?? 0)), Math.min(height, MIN_FRAME));
      if (e.shiftKey && hx && hy) {
        const scale = Math.max(newW / width, newH / height);
        newW = width * scale;
        newH = height * scale;
        setGuides({});
      } else setGuides({ x: snapX?.line, y: snapY?.line });
      const shift = rotated(
        ((hx * (newW - width)) / 2) * book.widthMm,
        ((hy * (newH - height)) / 2) * book.heightMm,
        angle,
      );
      const x0 = (box.x0 + box.x1 - newW) / 2 + shift.x / book.widthMm;
      const y0 = (box.y0 + box.y1 - newH) / 2 + shift.y / book.heightMm;
      const sx = newW / width;
      const sy = newH / height;
      return patchItems(
        base,
        Object.fromEntries(
          movable.map((i) => [
            i.id,
            { x: x0 + (i.x - box.x0) * sx, y: y0 + (i.y - box.y0) * sy, w: i.w * sx, h: i.h * sy },
          ]),
        ),
      );
    });
  };

  const onRotatePointerDown = (event: ReactPointerEvent) => {
    const rect = pageRef.current?.getBoundingClientRect();
    if (!single || !rect || event.button !== 0) return;
    const pxPerMm = rect.width / w;
    const centerX = rect.left + (book.bleedMm + (single.x + single.w / 2) * book.widthMm) * pxPerMm;
    const centerY = rect.top + (book.bleedMm + (single.y + single.h / 2) * book.heightMm) * pxPerMm;
    startGesture(event, (base, _dx, _dy, e) => {
      let angle = (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI + 90;
      const quarter = Math.round(angle / 90) * 90;
      if (e.shiftKey) angle = Math.round(angle / 15) * 15;
      else if (Math.abs(angle - quarter) < 2) angle = quarter;
      if (angle > 180) angle -= 360;
      return patchItems(base, { [single.id]: { rotation: Math.round(angle * 10) / 10 } });
    });
  };

  const onPagePointerDown = (event: ReactPointerEvent) => {
    if (event.target !== event.currentTarget || event.button !== 0) return;
    activate();
    const kept = event.shiftKey || event.ctrlKey || event.metaKey ? useBookStore.getState().selection : [];
    useBookStore.getState().select(kept);
    const rect = event.currentTarget.getBoundingClientRect();
    const startX = (((event.clientX - rect.left) / rect.width) * w - book.bleedMm) / book.widthMm;
    const startY = (((event.clientY - rect.top) / rect.width) * w - book.bleedMm) / book.heightMm;
    trackPointer(
      event,
      (dxMm, dyMm) => {
        const dx = dxMm / book.widthMm;
        const dy = dyMm / book.heightMm;
        const area = {
          x: Math.min(startX, startX + dx),
          y: Math.min(startY, startY + dy),
          w: Math.abs(dx),
          h: Math.abs(dy),
        };
        setMarquee(area);
        const touched = page.items.filter((item) => {
          const b = boxOf(book, [item]);
          return !item.locked && b.x0 < area.x + area.w && b.x1 > area.x && b.y0 < area.y + area.h && b.y1 > area.y;
        });
        useBookStore.getState().select([...new Set([...kept, ...withGroups(touched.map((item) => item.id))])]);
      },
      () => setMarquee(null),
    );
  };

  const onItemWheel = (event: React.WheelEvent, item: BookItem) => {
    if (!item.photo || !(event.ctrlKey || event.metaKey || (isFraming && item.id === framingId))) return;
    event.stopPropagation();
    const factor = Math.exp(-event.deltaY * 0.0015);
    stepEdit((current) =>
      patchItems(current, {
        [item.id]: { zoom: clamp((itemOf(current, item.id)?.zoom ?? 1) * factor, 1, 5) },
      }),
    );
  };

  const onItemContextMenu = (event: React.MouseEvent, item: BookItem) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isOwn(item)) {
      if (facing) goToItem(facing.id, item.id);
      return;
    }
    activate();
    const store = useBookStore.getState();
    const ids = store.selection.includes(item.id) ? store.selection : withGroups([item.id]);
    store.select(ids);
    const photo = item.photo;
    const isLocked = page.items.every((i) => !ids.includes(i.id) || i.locked);
    showContextMenu(event.clientX, event.clientY, [
      ...(photo
        ? [
            { label: t('book.editInEditor'), icon: Pencil, onClick: () => onEditPhoto(photo) },
            {
              label: t('book.adjustPhoto'),
              icon: Move,
              onClick: () => {
                store.select([item.id]);
                setFramingId(item.id);
              },
            },
            {
              label: t('book.resetFraming'),
              icon: Maximize2,
              onClick: () => store.edit((b) => patchItems(b, { [item.id]: { zoom: 1, panX: 0.5, panY: 0.5 } })),
            },
            { label: t('book.removePhoto'), icon: ImageOff, onClick: () => store.setPhoto(item.id, null) },
            {
              label: t('book.useAsBackground'),
              icon: Wallpaper,
              onClick: () => store.setBackgroundPhoto(photo, item.id),
            },
            {
              label: t('book.addCaption'),
              icon: Captions,
              submenu: CAPTION_FIELDS.map((field) => ({
                label: t(`book.captions.${field}`),
                onClick: () => void addCaption(item, field),
              })),
            },
          ]
        : []),
      ...(ids.length === 2 && page.items.every((i) => !ids.includes(i.id) || i.type === 'photo')
        ? [{ label: t('book.swapPhotos'), icon: ArrowLeftRight, onClick: () => store.swapPhotos() }]
        : []),
      ...(item.type !== 'text' && side && (item.spread || facing)
        ? [
            {
              label: t(item.spread ? 'book.onePage' : 'book.acrossPages'),
              icon: BookOpen,
              onClick: () => store.toggleSpread(item.id),
            },
          ]
        : []),
      ...(photo ? [{ type: OPTION_SEPARATOR }] : []),
      {
        label: t('book.cut'),
        icon: Scissors,
        disabled: isLocked,
        onClick: () => {
          store.copyItems();
          store.deleteItems(ids);
        },
      },
      { label: t('video.timeline.copy'), icon: Copy, onClick: () => store.copyItems() },
      {
        label: t('video.timeline.paste'),
        icon: ClipboardPaste,
        disabled: store.clipboard.length === 0,
        onClick: () => store.pasteItems(),
      },
      { label: t('video.timeline.duplicate'), icon: CopyPlus, onClick: () => store.duplicateItems() },
      { type: OPTION_SEPARATOR },
      {
        label: t('book.order'),
        icon: Layers,
        submenu: STACK_MOVES.map(({ move, label, icon }) => ({
          label: t(label),
          icon,
          onClick: () => store.stackItems(move),
        })),
      },
      {
        label: t(isLocked ? 'book.unlock' : 'book.lock'),
        icon: isLocked ? LockOpen : Lock,
        onClick: () => store.toggleLock(),
      },
      ...(ids.length > 1 ? [{ label: t('book.group'), icon: Group, onClick: () => store.groupItems(ids) }] : []),
      ...(page.items.some((i) => ids.includes(i.id) && i.groupId)
        ? [{ label: t('book.ungroup'), icon: Ungroup, onClick: () => store.ungroupItems(ids) }]
        : []),
      { type: OPTION_SEPARATOR },
      {
        label: t('book.deleteFrame'),
        icon: Trash2,
        isDestructive: true,
        disabled: isLocked,
        onClick: () => store.deleteItems(ids),
      },
    ]);
  };

  const onPageContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    activate();
    const store = useBookStore.getState();
    showContextMenu(event.clientX, event.clientY, [
      {
        label: t('video.timeline.paste'),
        icon: ClipboardPaste,
        disabled: store.clipboard.length === 0,
        onClick: () => store.pasteItems(),
      },
      { label: t('library.header.selectAll'), icon: BoxSelect, onClick: () => store.selectAll() },
      { label: t('book.addText'), icon: Type, onClick: () => store.addTextBox() },
      {
        label: t('book.addShape'),
        icon: Square,
        submenu: SHAPES.map(({ kind, label, icon }) => ({
          label: t(label),
          icon,
          onClick: () => store.addShape(kind),
        })),
      },
    ]);
  };

  return (
    <div ref={setNodeRef} onContextMenu={onPageContextMenu}>
      <BookPage
        book={book}
        page={page}
        selection={selection}
        pageRef={pageRef}
        width={width}
        side={side}
        editingId={editingId}
        issues={Array.isArray(issues) ? issues : []}
        onTextDone={(item, text) => {
          setEditingId(null);
          if (text !== item.text) useBookStore.getState().edit((b) => patchItems(b, { [item.id]: { text } }));
        }}
        framingId={isFraming ? framingId : null}
        onPagePointerDown={onPagePointerDown}
        onItemPointerDown={onItemPointerDown}
        onItemDoubleClick={(item) => {
          if (!isOwn(item)) return;
          if (item.type === 'photo') {
            if (item.photo) setFramingId(isFraming ? null : item.id);
            return;
          }
          useBookStore.getState().select([item.id]);
          setEditingId(item.id);
          showPanel(Panel.BookDesign);
        }}
        onItemContextMenu={onItemContextMenu}
        onItemWheel={onItemWheel}
      >
        {guides.x !== undefined && (
          <div
            className="absolute border-l border-accent pointer-events-none"
            style={rectStyle(book, { x: guides.x, y: 0, w: 0, h: 1 })}
          />
        )}
        {guides.y !== undefined && (
          <div
            className="absolute border-t border-accent pointer-events-none"
            style={rectStyle(book, { x: 0, y: guides.y, w: 1, h: 0 })}
          />
        )}
        {marquee && (
          <div
            className="absolute border border-blue-500/60 bg-blue-500/15 pointer-events-none"
            style={rectStyle(book, marquee)}
          />
        )}
        {box && !isFraming && (
          <div
            className="absolute pointer-events-none border border-blue-500/60"
            style={{
              ...rectStyle(book, { x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 }),
              transform: single?.rotation ? `rotate(${single.rotation}deg)` : undefined,
            }}
          >
            {single && (
              <div
                className="absolute left-1/2 top-4 w-3 h-3 -translate-x-1/2 rounded-full bg-blue-500/60 ring-2 ring-white pointer-events-auto cursor-grab"
                data-tooltip={t('book.rotation')}
                onPointerDown={onRotatePointerDown}
              />
            )}
            {HANDLES.map(([hx, hy]) => (
              <div
                key={`${hx}${hy}`}
                className="absolute w-2.5 h-2.5 bg-blue-500/60 rounded-sm pointer-events-auto"
                style={{
                  left: `${(hx + 1) * 50}%`,
                  top: `${(hy + 1) * 50}%`,
                  transform: 'translate(-50%, -50%)',
                  cursor: hx === 0 ? 'ns-resize' : hy === 0 ? 'ew-resize' : hx * hy > 0 ? 'nwse-resize' : 'nesw-resize',
                }}
                onPointerDown={(event) => onHandlePointerDown(event, hx, hy)}
              />
            ))}
          </div>
        )}
      </BookPage>
    </div>
  );
};

const zoomCanvas = (zoom: number, point?: { x: number; y: number }) => {
  const canvas = document.querySelector('[data-book-canvas]');
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const x = point ? point.x - rect.left : rect.width / 2;
  const y = point ? point.y - rect.top : rect.height / 2;
  const atX = (canvas.scrollLeft + x) / canvas.scrollWidth;
  const atY = (canvas.scrollTop + y) / canvas.scrollHeight;
  flushSync(() => useBookStore.setState({ zoom: clamp(zoom, 1, MAX_ZOOM) }));
  canvas.scrollLeft = atX * canvas.scrollWidth - x;
  canvas.scrollTop = atY * canvas.scrollHeight - y;
};

const goToItem = (pageId: string, itemId: string) => {
  const store = useBookStore.getState();
  store.setPage(pageId);
  store.select([itemId]);
};

const isPrinted = (item: BookItem) => !!(item.photo || item.text || item.type === 'shape');

const turnPage = (direction: number) => {
  const { book, pageId, setPage } = useBookStore.getState();
  if (!book) return;
  const spreads = spreadsOf(book);
  const current = pageOf(book, pageId);
  const at = spreads.findIndex((slots) => slots.some((page) => page?.id === current?.id));
  const target = spreads[at + direction]?.find((page) => page);
  if (target) setPage(target.id);
};

const SpreadEditor = ({ book, onEditPhoto }: { book: PhotoBook; onEditPhoto: (path: string) => void }) => {
  const pageId = useBookStore((state) => state.pageId);
  const lastTurn = useRef(0);
  const [areaRef, area] = useElementSize<HTMLDivElement>();
  const { t } = useTranslation();
  const pages = insidePages(book);
  const current = pageOf(book, pageId);
  const spread = spreadsOf(book).find((slots) => slots.some((page) => page?.id === current?.id)) ?? [];
  const { w, h } = pageSize(sizedFor(book, current?.id));
  const zoom = useBookStore((state) => state.zoom);
  const fitWidth = (area.width - 2 * CANVAS_PADDING_PX) / spread.length;
  const fitHeight = area.height - 2 * CANVAS_PADDING_PX - PAGE_NUMBER_PX;
  const width = Math.min(fitWidth, fitHeight * (w / h)) * zoom;

  return (
    <div ref={areaRef} className="relative flex-1 min-w-0 min-h-0">
      <div
        data-book-canvas
        className={clsx(
          'absolute inset-0 select-none custom-scrollbar',
          zoom > 1 ? 'overflow-auto' : 'overflow-hidden',
        )}
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest('[data-book-page], [data-book-overflow]')) return;
          const distance = (page: Element) => {
            const { left, right } = page.getBoundingClientRect();
            return Math.max(left - event.clientX, event.clientX - right);
          };
          const [nearest] = [...event.currentTarget.querySelectorAll('[data-book-page]')].sort(
            (a, b) => distance(a) - distance(b),
          );
          nearest?.dispatchEvent(new PointerEvent('pointerdown', event.nativeEvent));
        }}
        onWheel={(event) => {
          if (event.ctrlKey || event.metaKey) {
            zoomCanvas(zoom * Math.exp(-event.deltaY * 0.0015), { x: event.clientX, y: event.clientY });
            return;
          }
          if (zoom > 1 || event.deltaY === 0 || event.timeStamp - lastTurn.current < PAGE_TURN_MS) return;
          lastTurn.current = event.timeStamp;
          turnPage(Math.sign(event.deltaY));
        }}
      >
        <div
          className="w-max min-w-full min-h-full flex items-center justify-center"
          style={{ padding: CANVAS_PADDING_PX }}
        >
          {spread.map((page, slot) => (
            <div key={page?.id ?? slot} className="shrink-0" style={{ width: Math.max(width, 0) }}>
              {page && width > 0 && (
                <div className="flex flex-col items-center gap-1">
                  <PageEditor
                    book={book}
                    page={page}
                    side={sideOf(spread, slot)}
                    width={width}
                    onEditPhoto={onEditPhoto}
                  />
                  <Text variant={TextVariants.small} className={clsx(page.id === current?.id && 'text-accent')}>
                    {spread.length === 1 ? t('book.cover') : pages.indexOf(page) + 1}
                  </Text>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const Preview = ({ book, onClose }: { book: PhotoBook; onClose: () => void }) => {
  const { t } = useTranslation();
  const pageId = useBookStore((state) => state.pageId);
  const [areaRef, area] = useElementSize<HTMLDivElement>();
  const lastTurn = useRef(0);
  useModalGate(true, onClose);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (['ArrowRight', 'PageDown', ' '].includes(event.key)) turnPage(1);
      else if (['ArrowLeft', 'PageUp'].includes(event.key)) turnPage(-1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
  const current = pageOf(book, pageId);
  const spread = spreadsOf(book).find((slots) => slots.some((page) => page?.id === current?.id)) ?? [];
  const { w, h } = pageSize(sizedFor(book, current?.id));
  const width = Math.min(area.width / spread.length, area.height * (w / h));

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('book.preview')}
      className="fixed inset-0 z-50 bg-black p-6"
      onClick={onClose}
      onWheel={(event) => {
        if (event.deltaY === 0 || event.timeStamp - lastTurn.current < PAGE_TURN_MS) return;
        lastTurn.current = event.timeStamp;
        turnPage(Math.sign(event.deltaY));
      }}
    >
      <div ref={areaRef} className="w-full h-full flex items-center justify-center">
        {width > 0 &&
          spread.map((page, slot) => (
            <div key={page?.id ?? slot} className="shrink-0" style={{ width }}>
              {page && <BookPage book={book} page={page} side={sideOf(spread, slot)} isPreview />}
            </div>
          ))}
      </div>
    </div>,
    document.body,
  );
};

const StripPage = ({
  pageId,
  label,
  isCover,
  className,
  children,
  ...handlers
}: {
  pageId: string;
  label: string;
  isCover: boolean;
  className: string;
  children: React.ReactNode;
  onClick: () => void;
  onContextMenu: (event: React.MouseEvent) => void;
}) => {
  const data = { type: 'book-strip-page', pageId, label, icon: BookOpen };
  const drag = useDraggable({ id: `book-strip-${pageId}`, data, disabled: isCover });
  const drop = useDroppable({ id: `book-strip-${pageId}`, data, disabled: isCover });
  const isTarget = drop.isOver && drop.active?.data.current?.type === data.type;
  return (
    <button
      {...drag.attributes}
      {...drag.listeners}
      {...handlers}
      ref={(node) => {
        drag.setNodeRef(node);
        drop.setNodeRef(node);
      }}
      data-strip-page={pageId}
      className={clsx(className, isTarget && !drag.isDragging && 'ring-2 ring-accent rounded-md')}
    >
      {children}
    </button>
  );
};

const PageStrip = ({ book }: { book: PhotoBook }) => {
  const { t } = useTranslation();
  const { showContextMenu } = useContextMenu();
  const pageId = useBookStore((state) => state.pageId);
  const pages = insidePages(book);
  const current = pageOf(book, pageId);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const currentId = current?.id;

  useEffect(() => {
    stripRef.current
      ?.querySelector(`[data-strip-page="${currentId}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [currentId]);

  const showSections = book.sections.length > 1 || book.sections[0].name !== '';

  const openMenu = (event: React.MouseEvent, id: string) => {
    event.preventDefault();
    const store = useBookStore.getState();
    if (id === book.cover?.page.id) {
      showContextMenu(event.clientX, event.clientY, [
        { label: t('book.deleteCover'), icon: Trash2, isDestructive: true, onClick: () => store.deleteCover() },
      ]);
      return;
    }
    const section = book.sections.find((s) => s.pages.some((page) => page.id === id))!;
    showContextMenu(event.clientX, event.clientY, [
      { label: t('book.addPage'), icon: Plus, onClick: () => store.addPage(id) },
      { label: t('book.duplicatePage'), icon: Copy, onClick: () => store.duplicatePage(id) },
      { label: t('book.movePageUp'), icon: MoveUp, onClick: () => store.movePage(id, -1) },
      { label: t('book.movePageDown'), icon: MoveDown, onClick: () => store.movePage(id, 1) },
      ...(book.pageNumbers
        ? [
            {
              label: t(pageOf(book, id)?.hidesNumber ? 'book.showNumber' : 'book.hideNumber'),
              icon: pageOf(book, id)?.hidesNumber ? Hash : EyeOff,
              onClick: () => store.toggleNumber(id),
            },
          ]
        : []),
      { label: t('book.addSection'), icon: FolderPlus, onClick: () => store.addSection(section.id) },
      {
        label: t('book.moveToSection'),
        icon: FolderInput,
        disabled: book.sections.length < 2,
        submenu: book.sections
          .filter((other) => other !== section)
          .map((other) => ({
            label: other.name || t('book.untitledSection'),
            onClick: () => store.movePageToSection(id, other.id),
          })),
      },
      {
        label: t('book.deletePage'),
        icon: Trash2,
        isDestructive: true,
        disabled: pages.length < 2,
        onClick: () => store.deletePage(id),
      },
    ]);
  };

  const openSectionMenu = (event: React.MouseEvent, id: string) => {
    event.preventDefault();
    const store = useBookStore.getState();
    const last = book.sections.find((section) => section.id === id)!.pages.at(-1)!;
    showContextMenu(event.clientX, event.clientY, [
      { label: t('book.renameSection'), icon: Pencil, onClick: () => setRenamingId(id) },
      { label: t('book.addPage'), icon: Plus, onClick: () => store.addPage(last.id) },
      { label: t('book.addSection'), icon: FolderPlus, onClick: () => store.addSection(id) },
      { label: t('book.moveSectionUp'), icon: MoveUp, onClick: () => store.moveSection(id, -1) },
      { label: t('book.moveSectionDown'), icon: MoveDown, onClick: () => store.moveSection(id, 1) },
      {
        label: t('book.deleteSection'),
        icon: Trash2,
        isDestructive: true,
        disabled: book.sections.length < 2,
        onClick: () => store.deleteSection(id),
      },
    ]);
  };

  const sectionHeader = (section: BookSection) => (
    <div key={section.id} onContextMenu={(event) => openSectionMenu(event, section.id)}>
      {renamingId === section.id ? (
        <NameInput
          className="w-full bg-surface rounded-md px-1 text-sm"
          initial={section.name}
          placeholder={t('book.untitledSection')}
          onDone={(name) => {
            setRenamingId(null);
            if (name !== null) useBookStore.getState().renameSection(section.id, name);
          }}
        />
      ) : (
        <Text variant={TextVariants.label} className="truncate">
          {section.name || t('book.untitledSection')}
        </Text>
      )}
    </div>
  );

  return (
    <div
      ref={stripRef}
      className="shrink-0 overflow-x-auto custom-scrollbar flex gap-4 px-3 pb-2"
      onWheel={(event) => {
        if (Math.abs(event.deltaX) < Math.abs(event.deltaY)) event.currentTarget.scrollLeft += event.deltaY;
      }}
    >
      {spreadsOf(book).map((spread, row) => (
        <div key={row} className="w-32 shrink-0 flex flex-col gap-1">
          {showSections && (
            <div className="min-h-5">
              {book.sections
                .filter((section) => spread.some((page) => page?.id === section.pages[0].id))
                .map(sectionHeader)}
            </div>
          )}
          <div className="grid grid-cols-2">
            {spread.map((page, slot) =>
              page ? (
                <StripPage
                  key={page.id}
                  pageId={page.id}
                  isCover={spread.length === 1}
                  label={t('book.pageNumber', { number: pages.indexOf(page) + 1 })}
                  className={clsx(
                    'flex flex-col items-center gap-1',
                    spread.length === 1 && 'col-span-2',
                    page.id === current?.id ? 'opacity-100' : 'opacity-70',
                  )}
                  onClick={() => useBookStore.getState().setPage(page.id)}
                  onContextMenu={(event) => openMenu(event, page.id)}
                >
                  <div className="w-full">
                    <BookPage book={book} page={page} side={sideOf(spread, slot)} />
                  </div>
                  <Text variant={TextVariants.small} className={clsx(page.id === current?.id && 'text-accent')}>
                    {spread.length === 1 ? t('book.cover') : pages.indexOf(page) + 1}
                  </Text>
                </StripPage>
              ) : (
                <div key={`empty-${slot}`} />
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
};

const TextControls = ({
  id,
  look,
  onChange: change,
}: {
  id: string;
  look: BookTextLook;
  onChange: (look: BookTextLook) => void;
}) => {
  const { t } = useTranslation();
  const weights = useFontWeights(look.fontFamily ?? null);
  const current = look.fontWeight ?? 400;
  const weight = weights?.length
    ? weights.reduce((best, option) => (Math.abs(option - current) < Math.abs(best - current) ? option : best))
    : current;

  return (
    <div className="flex flex-col gap-3">
      <FontPicker
        className="w-full"
        systemOption={false}
        value={look.fontFamily ?? null}
        onChange={(font) => change({ fontFamily: font ?? undefined })}
      />
      {weights && weights.length > 1 && (
        <div data-tooltip={t('export.watermark.weight')}>
          <Dropdown<number>
            className="w-full"
            options={weights.map((value) => ({ value, label: t(`ui.fontPicker.weights.${value}`) }))}
            value={weight}
            onChange={(fontWeight) => change({ fontWeight })}
          />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <NumberField
          key={`size-${id}`}
          icon={ALargeSmall}
          label={t('book.fontSize')}
          value={look.fontSize ?? 18}
          min={1}
          onChange={(fontSize) => change({ fontSize })}
        />
        <NumberField
          key={`line-${id}`}
          icon={UnfoldVertical}
          label={t('video.inspector.lineHeight')}
          value={look.lineHeight ?? 1.2}
          min={0.5}
          onChange={(lineHeight) => change({ lineHeight })}
        />
      </div>
      <ColorField className="w-full" value={look.color ?? '#000000'} onChange={(color) => change({ color })} />
      <SegmentedControl
        iconOnly
        className="w-full"
        value={look.align ?? 'left'}
        options={[
          { id: 'left', label: t('book.alignLeft'), icon: AlignLeft },
          { id: 'center', label: t('book.alignCenter'), icon: AlignCenter },
          { id: 'right', label: t('book.alignRight'), icon: AlignRight },
        ]}
        onChange={(align) => change({ align })}
      />
      <SegmentedControl
        iconOnly
        className="w-full"
        value={look.verticalAlign ?? 'top'}
        options={[
          { id: 'top', label: t('book.alignTop'), icon: AlignVerticalJustifyStart },
          { id: 'center', label: t('book.alignMiddle'), icon: AlignVerticalJustifyCenter },
          { id: 'bottom', label: t('book.alignBottom'), icon: AlignVerticalJustifyEnd },
        ]}
        onChange={(verticalAlign) => change({ verticalAlign })}
      />
    </div>
  );
};

const TrayItem = ({
  path,
  isUsed,
  isPicked,
  onPick,
  onEditPhoto,
}: {
  path: string;
  isUsed: boolean;
  isPicked: boolean;
  onPick: (path: string, isRange: boolean) => void;
  onEditPhoto: (path: string) => void;
}) => {
  const { t } = useTranslation();
  const { showContextMenu } = useContextMenu();
  const src = useProcessStore((state) => state.mediumThumbnails[path] || state.thumbnails[path]);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `image-${path}`,
    data: { type: 'library-image', path },
  });

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={clsx(
        'relative w-full aspect-square rounded-md overflow-hidden bg-surface',
        isDragging && 'opacity-40',
        isPicked && 'ring-2 ring-accent',
      )}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) {
          onPick(path, event.shiftKey);
          return;
        }
        const { book, pageId, selection, setPhoto } = useBookStore.getState();
        const page = book && pageOf(book, pageId);
        const targets = page?.items.filter((item) => item.type === 'photo' && selection.includes(item.id)) ?? [];
        if (targets.length === 1) setPhoto(targets[0].id, path);
      }}
      onDoubleClick={() => onEditPhoto(path)}
      onContextMenu={(event) => {
        event.preventDefault();
        const albumId = useBookStore.getState().albumId;
        showContextMenu(event.clientX, event.clientY, [
          { label: t('book.editInEditor'), icon: Pencil, onClick: () => onEditPhoto(path) },
          {
            label: t('book.useAsBackground'),
            icon: Wallpaper,
            onClick: () => useBookStore.getState().setBackgroundPhoto(path),
          },
          {
            label: t('book.removeFromBook'),
            icon: Trash2,
            isDestructive: true,
            onClick: () => albumId && removeFromAlbum(albumId, [path]),
          },
        ]);
      }}
    >
      {src && <img src={src} draggable={false} className="w-full h-full object-cover pointer-events-none" />}
      {isUsed && <div className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-accent" />}
    </div>
  );
};

const NumberField = ({
  icon: Icon,
  label,
  value,
  min,
  onChange,
}: {
  icon?: React.ElementType;
  label: string;
  value: number | null;
  min: number;
  onChange: (value: number) => void;
}) => {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label
      className={clsx('flex items-center', Icon ? 'relative min-w-0' : 'justify-between gap-4')}
      data-tooltip={Icon && label}
    >
      {Icon ? (
        <Icon size={16} className="absolute left-2.5 text-text-secondary pointer-events-none" />
      ) : (
        <Text variant={TextVariants.label}>{label}</Text>
      )}
      <Input
        type="number"
        aria-label={label}
        className={clsx(
          '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none',
          Icon ? 'pl-9 tabular-nums' : 'w-28',
        )}
        placeholder={value === null ? t('video.inspector.mixed') : undefined}
        value={draft ?? String(value ?? '')}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
          const text = event.target.value;
          setDraft(text);
          if (text && Number(text) >= min && Number(text) !== value) onChange(Number(text));
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) =>
          event.key === 'Enter' && event.currentTarget.blur()
        }
      />
    </label>
  );
};

const CoverSettings = ({ cover }: { cover?: BookCover }) => {
  const { t } = useTranslation();
  const store = useBookStore.getState();
  if (!cover) {
    return (
      <Button onClick={() => store.addCover()}>
        <Plus size={16} />
        {t('book.addCover')}
      </Button>
    );
  }
  const fields = [
    { key: 'widthMm', label: t('book.coverSettings.width'), min: 20 },
    { key: 'heightMm', label: t('book.settings.height'), min: 20 },
    ...(cover.paperMm ? [] : [{ key: 'spineMm', label: t('book.coverSettings.spine'), min: 1 } as const]),
    { key: 'paperMm', label: t('book.coverSettings.paper'), min: 0 },
    ...(cover.paperMm ? [{ key: 'boardMm', label: t('book.coverSettings.boards'), min: 0 } as const] : []),
    { key: 'bleedMm', label: t('book.settings.bleed'), min: 0 },
  ] as const;

  return (
    <div className="flex flex-col gap-3">
      <Text variant={TextVariants.heading}>{t('book.cover')}</Text>
      {fields.map(({ key, label, min }) => (
        <NumberField
          key={key}
          label={label}
          value={cover[key] ?? 0}
          min={min}
          onChange={(value) => stepEdit((current) => resizeCover(current, { [key]: value }))}
        />
      ))}
      {!!cover.paperMm && (
        <div className="flex items-center justify-between gap-4">
          <Text variant={TextVariants.label}>{t('book.coverSettings.spine')}</Text>
          <Text>{cover.spineMm}</Text>
        </div>
      )}
      <Button onClick={() => store.deleteCover()}>
        <Trash2 size={16} />
        {t('book.deleteCover')}
      </Button>
    </div>
  );
};

const textStyleName = (style: BookTextStyle) =>
  style.name || (isDefaultStyle(style.id) ? i18n.t(`book.textStyles.${style.id}`) : i18n.t('book.textStyle'));

const PageRuleWarnings = ({ book }: { book: PhotoBook }) => {
  const { t } = useTranslation();
  const { minPages, maxPages, pageMultiple } = book;
  const pages = insidePages(book).length;
  const warnings = [
    minPages && pages < minPages && t('book.pageRules.tooFew', { pages, limit: minPages }),
    maxPages && pages > maxPages && t('book.pageRules.tooMany', { pages, limit: maxPages }),
    pageMultiple && pages % pageMultiple !== 0 && t('book.pageRules.notMultiple', { pages, multiple: pageMultiple }),
  ].filter((warning) => !!warning);
  return warnings.map((warning) => (
    <Text key={String(warning)} variant={TextVariants.small} color={TextColors.error}>
      {warning}
    </Text>
  ));
};

const BookSettings = ({ book }: { book: PhotoBook }) => {
  const { t } = useTranslation();
  const edit = useBookStore((state) => state.edit);
  const set = (patch: Partial<PhotoBook>) => edit((current) => ({ ...current, ...patch }));
  const step = (patch: Partial<PhotoBook>) => stepEdit((current) => ({ ...current, ...patch }));
  const preset = SIZE_PRESETS.find((p) => p.width === book.widthMm && p.height === book.heightMm)?.id ?? 'custom';

  return (
    <div className="flex flex-col gap-3">
      <label className="flex items-center justify-between gap-4">
        <Text variant={TextVariants.label}>{t('book.settings.size')}</Text>
        <Dropdown
          className="w-40"
          value={preset}
          options={[
            ...SIZE_PRESETS.map((p) => ({ label: p.label, value: p.id })),
            { label: t('book.settings.custom'), value: 'custom' },
          ]}
          onChange={(id) => {
            const next = SIZE_PRESETS.find((p) => p.id === id);
            if (next) set({ widthMm: next.width, heightMm: next.height });
          }}
        />
      </label>
      <NumberField
        label={t('book.settings.width')}
        value={book.widthMm}
        min={20}
        onChange={(v) => step({ widthMm: v })}
      />
      <NumberField
        label={t('book.settings.height')}
        value={book.heightMm}
        min={20}
        onChange={(v) => step({ heightMm: v })}
      />
      <NumberField
        label={t('book.settings.bleed')}
        value={book.bleedMm}
        min={0}
        onChange={(v) => step({ bleedMm: v })}
      />
      <NumberField
        label={t('book.settings.margin')}
        value={book.marginMm}
        min={0}
        onChange={(v) => step({ marginMm: v })}
      />
      <NumberField label={t('book.settings.gap')} value={book.gapMm} min={0} onChange={(v) => step({ gapMm: v })} />
      <NumberField
        label={t('book.settings.dpi')}
        value={book.dpi}
        min={72}
        onChange={(v) => step({ dpi: clamp(v, 72, 1200) })}
      />
      <NumberField
        label={t('book.settings.quality')}
        value={book.jpegQuality}
        min={1}
        onChange={(v) => step({ jpegQuality: clamp(Math.round(v), 1, 100) })}
      />
      <label className="flex items-center justify-between gap-4">
        <Text variant={TextVariants.label}>{t('book.settings.colorSpace')}</Text>
        <Dropdown
          className="w-40"
          value={book.colorSpace}
          options={EXPORT_COLOR_SPACES.map((space) => ({ label: space.label, value: space.value as string }))}
          onChange={(value) => set({ colorSpace: value })}
        />
      </label>
      <label className="flex items-center justify-between gap-4">
        <Text variant={TextVariants.label}>{t('book.settings.background')}</Text>
        <input type="color" value={book.background} onChange={(event) => set({ background: event.target.value })} />
      </label>
      <label className="flex items-center justify-between gap-4">
        <Text variant={TextVariants.label}>{t('book.pageNumbers.title')}</Text>
        <Dropdown<string>
          className="w-40"
          value={book.pageNumbers?.position ?? 'off'}
          options={[
            { value: 'off', label: t('book.pageNumbers.off') },
            { value: 'outer', label: t('book.pageNumbers.outer') },
            { value: 'center', label: t('book.pageNumbers.center') },
          ]}
          onChange={(position) =>
            set({
              pageNumbers:
                position === 'outer' || position === 'center'
                  ? { styleId: 'caption', ...book.pageNumbers, position }
                  : undefined,
            })
          }
        />
      </label>
      {book.pageNumbers && (
        <label className="flex items-center justify-between gap-4">
          <Text variant={TextVariants.label}>{t('book.pageNumbers.style')}</Text>
          <Dropdown<string>
            className="w-40"
            value={book.pageNumbers.styleId}
            options={textStylesOf(book).map((style) => ({ value: style.id, label: textStyleName(style) }))}
            onChange={(styleId) => set({ pageNumbers: { ...book.pageNumbers!, styleId } })}
          />
        </label>
      )}
      {(
        [
          ['minPages', 'book.pageRules.min'],
          ['maxPages', 'book.pageRules.max'],
          ['pageMultiple', 'book.pageRules.multiple'],
        ] as const
      ).map(([key, label]) => (
        <NumberField
          key={key}
          label={t(label)}
          value={book[key] ?? 0}
          min={0}
          onChange={(value) => step({ [key]: Math.round(value) || undefined })}
        />
      ))}
      <PageRuleWarnings book={book} />
    </div>
  );
};

const ToolButton = ({
  icon: Icon,
  label,
  onClick,
  disabled,
}: {
  icon: React.ElementType;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) => (
  <button
    className="p-2 rounded-md hover:bg-surface disabled:opacity-40 disabled:hover:bg-transparent"
    data-tooltip={label}
    disabled={disabled}
    onClick={onClick}
  >
    <Icon size={18} />
  </button>
);

const Templates = () => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  return (
    <CollapsibleSection
      title={t('book.defaultLayouts')}
      canToggleVisibility={false}
      isContentVisible
      isOpen={isOpen}
      onToggle={() => setIsOpen(!isOpen)}
    >
      <div className="flex flex-col gap-4">
        {Object.entries(LAYOUTS)
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([count, layouts]) => (
            <div key={count} className="flex flex-col gap-1">
              <Text variant={TextVariants.small}>{t('book.photoCount', { count: Number(count) })}</Text>
              <div className="flex flex-wrap gap-2">
                {layouts.map((definition, index) => (
                  <button
                    key={index}
                    className="w-12 h-12 rounded-md bg-bg-primary hover:ring-2 hover:ring-accent p-1"
                    onClick={() => useBookStore.getState().applyTemplate(definition.layout)}
                  >
                    {definition.icon}
                  </button>
                ))}
              </div>
            </div>
          ))}
      </div>
    </CollapsibleSection>
  );
};

const SavedLayouts = ({ book }: { book: PhotoBook }) => {
  const { t } = useTranslation();
  const { showContextMenu } = useContextMenu();
  const pageId = useBookStore((state) => state.pageId);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const layouts = book.layouts ?? [];
  const pages = allPages(book);
  const page = pageOf(book, pageId);
  const linked = layouts.find((layout) => layout.id === page?.layoutId);
  const isCover = !!page && page.id === book.cover?.page.id;
  const { w, h } = pageSize(book);

  const openMenu = (event: React.MouseEvent, id: string) => {
    event.preventDefault();
    const store = useBookStore.getState();
    showContextMenu(event.clientX, event.clientY, [
      { label: t('book.renameLayout'), icon: Pencil, onClick: () => setRenamingId(id) },
      { label: t('book.deleteLayout'), icon: Trash2, isDestructive: true, onClick: () => store.deleteLayout(id) },
    ]);
  };

  return (
    <>
      <Button
        disabled={isCover || !page?.items.length}
        onClick={() => useBookStore.getState().saveLayout(t('book.layoutName', { number: layouts.length + 1 }))}
      >
        <Plus size={16} />
        {t('book.saveLayout')}
      </Button>
      {linked && (
        <div className="flex flex-col gap-2">
          <Button onClick={() => useBookStore.getState().updateLayout(linked.id)}>
            <RefreshCw size={16} />
            {t('book.updateLayout')}
          </Button>
          <Button onClick={() => useBookStore.getState().detachLayout()}>
            <Unlink size={16} />
            {t('book.detachLayout')}
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {layouts.map((layout) => (
          <div key={layout.id} className="flex flex-col gap-1" onContextMenu={(event) => openMenu(event, layout.id)}>
            <button
              className={clsx(
                'relative w-full rounded-md overflow-hidden bg-surface hover:ring-2 hover:ring-accent disabled:opacity-40 disabled:hover:ring-0',
                layout === linked && 'ring-2 ring-accent',
              )}
              style={{ aspectRatio: `${w} / ${h}` }}
              disabled={isCover}
              onClick={() => useBookStore.getState().applyLayout(layout.id)}
            >
              {layout.items.map((item) => (
                <div
                  key={item.id}
                  className={clsx(
                    'absolute border border-bg-secondary',
                    item.type === 'photo' ? 'bg-text-secondary/60' : 'bg-text-secondary/25',
                  )}
                  style={rectStyle(book, item)}
                />
              ))}
            </button>
            {renamingId === layout.id ? (
              <NameInput
                className="w-full bg-surface rounded-md px-1 text-sm"
                initial={layout.name}
                onDone={(name) => {
                  setRenamingId(null);
                  if (name) useBookStore.getState().renameLayout(layout.id, name);
                }}
              />
            ) : (
              <Text variant={TextVariants.small} className="truncate">
                {layout.name} · {t('book.linkedPages', { pages: pages.filter((p) => p.layoutId === layout.id).length })}
              </Text>
            )}
          </div>
        ))}
      </div>
    </>
  );
};

const PanelFrame = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="flex flex-col h-full select-none overflow-hidden">
    <PanelHeader title={title} />
    <div className="grow min-h-0 overflow-y-auto custom-scrollbar flex flex-col gap-4 p-3">{children}</div>
  </div>
);

const aspectOf = async (path: string): Promise<[string, number] | null> => {
  const { mediumThumbnails, thumbnails } = useProcessStore.getState();
  const image = new Image();
  image.src = mediumThumbnails[path] || thumbnails[path] || '';
  await image.decode().catch(() => null);
  return image.naturalHeight > 0 ? [path, image.naturalWidth / image.naturalHeight] : null;
};

export const BookPhotosPanel = ({
  imageList,
  onEditPhoto,
}: {
  imageList: ImageFile[];
  onEditPhoto: (path: string) => void;
}) => {
  const { t } = useTranslation();
  const book = useBookStore((state) => state.book);
  const { sortCriteria, setSortCriteria } = useLibraryStore(
    useShallow((state) => ({ sortCriteria: state.sortCriteria, setSortCriteria: state.setSortCriteria })),
  );
  const [isUnusedOnly, setIsUnusedOnly] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [perPage, setPerPage] = useState(2);
  if (!book) return null;
  const used = usedPhotos(book);
  const shown = imageList.map((image) => image.path).filter((path) => !isUnusedOnly || !used.has(path));
  const chosen = shown.filter((path) => picked.includes(path));
  const toPlace = chosen.length > 0 ? chosen : shown.filter((path) => !used.has(path));
  const isAscending = sortCriteria.order === SortDirection.Ascending;

  const pick = (path: string, isRange: boolean) => {
    const from = shown.indexOf(picked.at(-1) ?? '');
    const to = shown.indexOf(path);
    if (isRange && from >= 0) {
      const range = shown.slice(Math.min(from, to), Math.max(from, to) + 1);
      setPicked([...new Set([...picked.filter((other) => other !== path), ...range.filter((p) => p !== path), path])]);
    } else setPicked(picked.includes(path) ? picked.filter((other) => other !== path) : [...picked, path]);
  };

  const placePhotos = async () => {
    const aspects = (await Promise.all(toPlace.map(aspectOf))).filter((entry) => entry !== null);
    const layouts = Array.from({ length: perPage }, (_, i) => LAYOUTS[i + 1].map(({ layout }) => layout));
    useBookStore.getState().autoFill(toPlace, layouts, Object.fromEntries(aspects));
    setPicked([]);
  };

  return (
    <PanelFrame title={t('book.photos')}>
      {imageList.length === 0 ? (
        <Text variant={TextVariants.small}>{t('book.noPhotos')}</Text>
      ) : (
        <>
          <div className="flex items-center gap-1">
            <Dropdown<string>
              className="grow min-w-0"
              value={sortCriteria.key}
              options={[
                { value: 'name', label: t('library.sort.fileName') },
                { value: 'date', label: t('library.sort.dateModified') },
                { value: 'date_taken', label: t('library.sort.dateTaken') },
                { value: 'rating', label: t('library.sort.rating') },
              ]}
              onChange={(key) => setSortCriteria({ key })}
            />
            <ToolButton
              icon={isAscending ? ArrowUp : ArrowDown}
              label={t(isAscending ? 'book.ascending' : 'book.descending')}
              onClick={() =>
                setSortCriteria({ order: isAscending ? SortDirection.Descending : SortDirection.Ascending })
              }
            />
          </div>
          <Switch label={t('book.unusedOnly')} checked={isUnusedOnly} onChange={setIsUnusedOnly} />
          <label className="flex items-center justify-between gap-4">
            <Text variant={TextVariants.label}>{t('book.photosPerPage')}</Text>
            <Dropdown<number>
              className="w-20"
              value={perPage}
              options={Object.keys(LAYOUTS).map((count) => ({ value: Number(count), label: count }))}
              onChange={setPerPage}
            />
          </label>
          <Button disabled={toPlace.length === 0} onClick={() => void placePhotos()}>
            <Images size={16} />
            {t('book.placePhotos', { number: toPlace.length })}
          </Button>
          <div className="grid grid-cols-3 gap-2">
            {shown.map((path) => (
              <TrayItem
                key={path}
                path={path}
                isUsed={used.has(path)}
                isPicked={picked.includes(path)}
                onPick={pick}
                onEditPhoto={onEditPhoto}
              />
            ))}
          </div>
        </>
      )}
    </PanelFrame>
  );
};

const useSelectedItems = () => {
  const book = useBookStore((state) => state.book);
  const selection = useBookStore((state) => state.selection);
  return book
    ? allPages(book)
        .flatMap((page) => page.items)
        .filter((item) => selection.includes(item.id))
    : [];
};

const ArrangeControls = ({ items }: { items: BookItem[] }) => {
  const { t } = useTranslation();
  const store = useBookStore.getState();
  const isLocked = items.every((item) => item.locked);
  const isGrouped = items.some((item) => item.groupId);
  const units = new Set(items.filter((item) => !item.locked).map((item) => item.groupId ?? item.id)).size;

  return (
    <div className="flex flex-wrap gap-1">
      {ALIGN_EDGES.map(({ edge, label, icon }) => (
        <ToolButton
          key={edge}
          icon={icon}
          label={t(label)}
          disabled={isLocked}
          onClick={() => store.alignItems(edge)}
        />
      ))}
      <ToolButton
        icon={AlignHorizontalDistributeCenter}
        label={t('book.distributeHorizontally')}
        disabled={units < 3}
        onClick={() => store.distributeItems('x')}
      />
      <ToolButton
        icon={AlignVerticalDistributeCenter}
        label={t('book.distributeVertically')}
        disabled={units < 3}
        onClick={() => store.distributeItems('y')}
      />
      <ToolButton
        icon={MoveHorizontal}
        label={t('book.sameWidth')}
        disabled={isLocked || items.length < 2}
        onClick={() => store.matchSize('w')}
      />
      <ToolButton
        icon={MoveVertical}
        label={t('book.sameHeight')}
        disabled={isLocked || items.length < 2}
        onClick={() => store.matchSize('h')}
      />
      {STACK_MOVES.map(({ move, label, icon }) => (
        <ToolButton key={move} icon={icon} label={t(label)} onClick={() => store.stackItems(move)} />
      ))}
      <ToolButton
        icon={Group}
        label={t('book.group')}
        disabled={items.length < 2}
        onClick={() => store.groupItems(items.map((item) => item.id))}
      />
      <ToolButton
        icon={Ungroup}
        label={t('book.ungroup')}
        disabled={!isGrouped}
        onClick={() => store.ungroupItems(items.map((item) => item.id))}
      />
      <ToolButton
        icon={isLocked ? LockOpen : Lock}
        label={t(isLocked ? 'book.unlock' : 'book.lock')}
        onClick={() => store.toggleLock()}
      />
      <ToolButton icon={CopyPlus} label={t('video.timeline.duplicate')} onClick={() => store.duplicateItems()} />
    </div>
  );
};

const XIcon = ({ className }: { className?: string }) => (
  <span className={clsx('w-4 text-center text-sm', className)}>X</span>
);

const YIcon = ({ className }: { className?: string }) => (
  <span className={clsx('w-4 text-center text-sm', className)}>Y</span>
);

const PositionFields = ({ book, item }: { book: PhotoBook; item: BookItem }) => {
  const { t } = useTranslation();
  const change = (patch: Partial<BookItem>) => stepEdit((current) => patchItems(current, { [item.id]: patch }));
  const fields = [
    { key: 'x', icon: XIcon, label: t('book.x'), size: book.widthMm, min: -book.widthMm },
    { key: 'y', icon: YIcon, label: t('book.y'), size: book.heightMm, min: -book.heightMm },
    { key: 'w', icon: MoveHorizontal, label: t('video.export.width'), size: book.widthMm, min: 1 },
    {
      key: 'h',
      icon: MoveVertical,
      label: t('video.export.height'),
      size: book.heightMm,
      min: item.type === 'shape' ? 0.1 : 1,
    },
  ] as const;

  return (
    <div className="grid grid-cols-2 gap-2">
      {fields.map(({ key, icon, label, size, min }) => {
        const value = Math.round(item[key] * size * 10) / 10;
        return (
          <NumberField
            key={`${item.id}-${key}`}
            icon={icon}
            label={label}
            value={value}
            min={min}
            onChange={(next) => change({ [key]: next / size })}
          />
        );
      })}
      <NumberField
        key={`${item.id}-rotation`}
        icon={RotateCw}
        label={t('book.rotation')}
        value={item.rotation ?? 0}
        min={-360}
        onChange={(rotation) => change({ rotation: rotation % 360 })}
      />
      {item.photo && (
        <div className="col-span-2">
          <Slider
            label={t('ui.bottomBar.zoomLabel')}
            min={1}
            max={5}
            step={0.01}
            defaultValue={1}
            value={item.zoom ?? 1}
            onChange={(event) => {
              const zoom = Number(event.target.value);
              stepEdit((current) => patchItems(current, { [item.id]: { zoom } }));
            }}
          />
        </div>
      )}
    </div>
  );
};

const SpacingFields = ({ kind, items }: { kind: 'padding' | 'margin'; items: BookItem[] }) => {
  const { t } = useTranslation();
  const icons = SPACING_ICONS[kind];
  const shared = (values: number[]) => (values.every((value) => value === values[0]) ? values[0] : null);
  const sidesOf = (item: BookItem): BookSides => item[kind] ?? [0, 0, 0, 0];
  const all = shared(items.flatMap(sidesOf));
  const [isSplit, setIsSplit] = useState(all === null);
  const change = (value: number, side?: number) =>
    stepEdit((current) =>
      patchItems(
        current,
        Object.fromEntries(
          items.map((item) => [
            item.id,
            { [kind]: sidesOf(item).map((old, index) => (side === undefined || side === index ? value : old)) },
          ]),
        ),
      ),
    );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <div className="grow">
          <NumberField
            icon={icons.all}
            label={t(`book.spacing.${kind}`)}
            value={all}
            min={0}
            onChange={(value) => change(value)}
          />
        </div>
        <ToolButton icon={SquareDashed} label={t('book.spacing.sides')} onClick={() => setIsSplit(!isSplit)} />
      </div>
      {isSplit && (
        <div className="grid grid-cols-2 gap-2">
          {SIDES.map((side, index) => (
            <NumberField
              key={side}
              icon={icons[side]}
              label={t(`book.spacing.${side}`)}
              value={shared(items.map((item) => sidesOf(item)[index]))}
              min={0}
              onChange={(value) => change(value, index)}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const ObjectTree = ({ page }: { page: BookPageModel }) => {
  const { t } = useTranslation();
  const { showContextMenu } = useContextMenu();
  const selection = useBookStore((state) => state.selection);
  const [closed, setClosed] = useState<string[]>([]);
  const items = [...page.items].reverse();
  const roots = items.filter(
    (item, index) => !item.groupId || items.findIndex((other) => other.groupId === item.groupId) === index,
  );
  const isSelected = (ids: string[]) => ids.every((id) => selection.includes(id));

  const activate = () => {
    const store = useBookStore.getState();
    if (pageOf(store.book!, store.pageId)?.id !== page.id) store.setPage(page.id);
  };

  const pick = (event: React.MouseEvent, ids: string[]) => {
    activate();
    const store = useBookStore.getState();
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) store.select(ids);
    else if (isSelected(ids)) store.select(store.selection.filter((id) => !ids.includes(id)));
    else store.select([...new Set([...store.selection, ...ids])]);
  };

  const openMenu = (event: React.MouseEvent, ids: string[]) => {
    event.preventDefault();
    activate();
    const store = useBookStore.getState();
    if (!isSelected(ids)) store.select(ids);
    const chosen = useBookStore.getState().selection;
    const targets = page.items.filter((item) => chosen.includes(item.id));
    const isLocked = targets.every((item) => item.locked);
    showContextMenu(event.clientX, event.clientY, [
      {
        label: t('book.group'),
        icon: Group,
        disabled: targets.length < 2,
        onClick: () => store.groupItems(chosen),
      },
      {
        label: t('book.ungroup'),
        icon: Ungroup,
        disabled: !targets.some((item) => item.groupId),
        onClick: () => store.ungroupItems(chosen),
      },
      { label: t('video.timeline.duplicate'), icon: CopyPlus, onClick: () => store.duplicateItems() },
      {
        label: t('book.order'),
        icon: Layers,
        submenu: STACK_MOVES.map(({ move, label, icon }) => ({
          label: t(label),
          icon,
          onClick: () => store.stackItems(move),
        })),
      },
      {
        label: t(isLocked ? 'book.unlock' : 'book.lock'),
        icon: isLocked ? LockOpen : Lock,
        onClick: () => store.toggleLock(),
      },
      { type: OPTION_SEPARATOR },
      {
        label: t('book.deleteFrame'),
        icon: Trash2,
        isDestructive: true,
        disabled: isLocked,
        onClick: () => store.deleteItems(chosen),
      },
    ]);
  };

  const nameOf = (item: BookItem) => {
    if (item.type === 'text') return item.text?.trim() || t('book.text');
    if (item.type === 'shape') return t('book.shape');
    return item.photo?.split(/[\\/]/).pop() ?? t('book.emptyFrame');
  };

  const row = (item: BookItem) => (
    <div
      key={item.id}
      data-tree-item={item.id}
      className={rowClassName(isSelected([item.id]), false)}
      onClick={(event) => pick(event, [item.id])}
      onContextMenu={(event) => openMenu(event, [item.id])}
    >
      <div className="relative w-5 h-5 flex items-center justify-center p-0.5 rounded-sm text-text-secondary shrink-0">
        <RowIcon icon={{ text: Type, photo: ImageIcon, shape: Square }[item.type]} iconKey={item.type} />
      </div>
      <Text as="span" color={TextColors.primary} className="min-w-0 flex-1 truncate">
        {nameOf(item)}
      </Text>
      {item.locked && <Lock size={14} className="shrink-0 text-text-secondary" />}
    </div>
  );

  return roots.map((root) => {
    const { groupId } = root;
    if (!groupId) return row(root);
    const members = items.filter((item) => item.groupId === groupId);
    const ids = members.map((item) => item.id);
    const isOpen = !closed.includes(groupId);
    return (
      <div key={groupId}>
        <div
          data-tree-group={groupId}
          className={rowClassName(isSelected(ids), false)}
          onClick={(event) => pick(event, ids)}
          onContextMenu={(event) => openMenu(event, ids)}
        >
          <div className="relative w-5 h-5 flex items-center justify-center p-0.5 rounded-sm text-text-secondary shrink-0">
            <RowIcon icon={Group} iconKey="group" />
          </div>
          <Text as="span" color={TextColors.primary} className="min-w-0 flex-1 truncate">
            {t('book.groupName')}
          </Text>
          <button
            className="p-0.5 rounded-sm text-text-secondary hover:bg-surface/50"
            aria-label={t(isOpen ? 'library.folders.tooltips.collapse' : 'library.folders.tooltips.expand')}
            onClick={(event) => {
              event.stopPropagation();
              setClosed(isOpen ? [...closed, groupId] : closed.filter((id) => id !== groupId));
            }}
          >
            {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
        {isOpen && <div className="pl-1 py-1 border-l-[1.5px] border-border-color/50 ml-3.75">{members.map(row)}</div>}
      </div>
    );
  });
};

export const BookObjectsPanel = () => {
  const { t } = useTranslation();
  const book = useBookStore((state) => state.book);
  const pageId = useBookStore((state) => state.pageId);
  if (!book) return null;
  const pages = insidePages(book);
  const current = pageOf(book, pageId);
  const spread = spreadsOf(book).find((slots) => slots.some((page) => page?.id === current?.id)) ?? [];

  return (
    <PanelFrame title={t('book.objects')}>
      {spread.map(
        (page) =>
          page && (
            <div key={page.id}>
              <Text variant={TextVariants.label} className={clsx('mb-1', page.id === current?.id && 'text-accent')}>
                {spread.length === 1 ? t('book.cover') : t('book.pageNumber', { number: pages.indexOf(page) + 1 })}
              </Text>
              <ObjectTree page={page} />
            </div>
          ),
      )}
    </PanelFrame>
  );
};

const TextStyling = ({
  book,
  texts,
  pickedId,
  setPickedId,
}: {
  book: PhotoBook;
  texts: BookItem[];
  pickedId: string;
  setPickedId: (id: string) => void;
}) => {
  const { t } = useTranslation();
  const [isRenaming, setIsRenaming] = useState(false);

  const styles = textStylesOf(book);
  const nameOf = textStyleName;
  const style = styles.find((other) => other.id === (texts.length > 0 ? texts[0].styleId : pickedId));
  const look = style ?? texts[0];
  const store = useBookStore.getState();

  const pick = (id: string) => {
    if (texts.length > 0) store.setTextStyle(id || undefined);
    if (id) setPickedId(id);
    setIsRenaming(false);
  };

  return (
    <>
      <div className="flex flex-col gap-2">
        <Text variant={TextVariants.label}>{t('book.textStyle')}</Text>
        {style && isRenaming ? (
          <NameInput
            className="w-full bg-surface rounded-md px-3 py-2 text-sm"
            initial={nameOf(style)}
            onDone={(name) => {
              setIsRenaming(false);
              if (name) store.renameTextStyle(style.id, name);
            }}
          />
        ) : (
          <Dropdown<string>
            className="w-full"
            options={[
              ...styles.map((other) => ({ value: other.id, label: nameOf(other) })),
              ...(texts.length > 0 ? [{ value: '', label: t('book.noTextStyle') }] : []),
            ]}
            placeholder={t('book.textStyle')}
            value={style?.id ?? (texts.length > 0 ? '' : null)}
            onChange={pick}
          />
        )}
        <div className="flex gap-1">
          <ToolButton
            icon={Plus}
            label={t('book.addTextStyle')}
            onClick={() => {
              const id = store.addTextStyle('', look ?? {});
              if (!id) return;
              setPickedId(id);
              setIsRenaming(true);
            }}
          />
          <ToolButton
            icon={Pencil}
            label={t('book.renameTextStyle')}
            disabled={!style}
            onClick={() => setIsRenaming(true)}
          />
          <ToolButton
            icon={Trash2}
            label={t('book.deleteTextStyle')}
            disabled={!style}
            onClick={() => {
              if (!style) return;
              store.deleteTextStyle(style.id);
              setPickedId(styles.find((other) => other.id !== style.id)?.id ?? '');
            }}
          />
        </div>
      </div>
      {look && (
        <TextControls
          id={style?.id ?? texts[0].id}
          look={look}
          onChange={(patch) => stepEdit((current) => patchTexts(current, texts, patch, style?.id))}
        />
      )}
    </>
  );
};

const FrameFields = ({ items }: { items: BookItem[] }) => {
  const { t } = useTranslation();
  const change = (patch: Partial<BookItem>) =>
    stepEdit((current) => patchItems(current, Object.fromEntries(items.map((item) => [item.id, patch]))));
  const shared = (key: 'borderMm' | 'radiusMm' | 'shadowMm') => {
    const value = items[0][key] ?? 0;
    return items.every((item) => (item[key] ?? 0) === value) ? value : null;
  };
  const isShapes = items.every((item) => item.type === 'shape');
  return (
    <div className="flex flex-col gap-3">
      {isShapes && (
        <Switch
          label={t('book.frame.fill')}
          checked={!!items[0].fill}
          onChange={(isFilled) => change({ fill: isFilled ? '#cccccc' : undefined })}
        />
      )}
      {isShapes && items[0].fill && (
        <ColorField className="w-full" value={items[0].fill} onChange={(fill) => change({ fill })} />
      )}
      <NumberField
        label={t('book.frame.border')}
        value={shared('borderMm')}
        min={0}
        onChange={(borderMm) => change({ borderMm })}
      />
      {items.some((item) => item.borderMm) && (
        <ColorField
          className="w-full"
          value={items[0].borderColor ?? '#000000'}
          onChange={(borderColor) => change({ borderColor })}
        />
      )}
      {items.every((item) => item.shape !== 'ellipse') && (
        <NumberField
          label={t('book.frame.radius')}
          value={shared('radiusMm')}
          min={0}
          onChange={(radiusMm) => change({ radiusMm })}
        />
      )}
      <NumberField
        label={t('book.frame.shadow')}
        value={shared('shadowMm')}
        min={0}
        onChange={(shadowMm) => change({ shadowMm })}
      />
    </div>
  );
};

export const BookDesignPanel = () => {
  const { t } = useTranslation();
  const book = useBookStore((state) => state.book);
  const pageId = useBookStore((state) => state.pageId);
  const items = useSelectedItems();
  const editable = items.filter((item) => !item.locked);
  const texts = items.filter((item) => item.type === 'text');
  const frames = editable.filter((item) => item.type !== 'text');
  const [pickedId, setPickedId] = useState('body');

  return (
    <PanelFrame title={t('book.design')}>
      <Button onClick={() => useBookStore.getState().addTextBox(texts.length > 0 ? texts[0].styleId : pickedId)}>
        <Type size={16} />
        {t('book.addText')}
      </Button>
      <div className="flex gap-1">
        {SHAPES.map(({ kind, label, icon }) => (
          <ToolButton key={kind} icon={icon} label={t(label)} onClick={() => useBookStore.getState().addShape(kind)} />
        ))}
      </div>
      {items.length > 0 && <ArrangeControls items={items} />}
      {book && items.length === 1 && !items[0].locked && (
        <PositionFields book={sizedFor(book, pageOf(book, pageId)?.id)} item={items[0]} />
      )}
      {frames.length > 0 && <FrameFields key={frames.map((item) => item.id).join()} items={frames} />}
      {editable.length > 0 &&
        (['padding', 'margin'] as const).map((kind) => (
          <SpacingFields key={`${kind}-${editable.map((item) => item.id).join()}`} kind={kind} items={editable} />
        ))}
      {book && (items.length === 0 || texts.length > 0) && (
        <TextStyling book={book} texts={texts} pickedId={pickedId} setPickedId={setPickedId} />
      )}
    </PanelFrame>
  );
};

const booksIn = (items: AlbumItem[]): Array<{ id: string; name: string; book: PhotoBook }> =>
  items.flatMap((item) => {
    if (item.type === 'group') return booksIn(item.children);
    return item.book ? [{ id: item.id, name: item.name, book: item.book }] : [];
  });

const DesignImport = () => {
  const { t } = useTranslation();
  const albumTree = useLibraryStore((state) => state.albumTree);
  const albumId = useBookStore((state) => state.albumId);
  const books = booksIn(albumTree).filter(({ id }) => id !== albumId);
  if (books.length === 0) return null;
  return (
    <Dropdown<string>
      className="w-full"
      placeholder={t('book.copyDesign')}
      value={null}
      options={books.map(({ id, name }) => ({ value: id, label: name }))}
      onChange={(id) => useBookStore.getState().importDesign(books.find((other) => other.id === id)!.book)}
    />
  );
};

export const BookLayoutsPanel = () => {
  const { t } = useTranslation();
  const book = useBookStore((state) => state.book);
  return (
    <PanelFrame title={t('book.layouts')}>
      {book && <SavedLayouts book={book} />}
      <DesignImport />
      <Templates />
    </PanelFrame>
  );
};

const ExportDialog = ({ book, isOpen, onClose }: { book: PhotoBook; isOpen: boolean; onClose: () => void }) => {
  const { t } = useTranslation();
  const albumName = useLibraryStore((state) => findAlbum(state.albumTree, state.activeAlbumId ?? '')?.name ?? 'book');
  const [format, setFormat] = useState<PdfFormat>('pdf');
  const [error, setError] = useState<string | null>(null);
  const [part, setPart] = useState<'book' | 'pages' | 'cover'>('book');
  const needsProfile = format !== 'pdf';
  const { cover } = book;
  const source: PhotoBook = {
    ...book,
    cover: part === 'pages' ? undefined : cover,
    sections: cover && part === 'cover' ? [] : book.sections,
  };
  const isEmpty = !allPages(source).some((page) => page.items.some(isPrinted));
  const found = useBookStore((state) => state.issues);
  const pageIds = new Set(allPages(source).map((page) => page.id));
  const issues = Array.isArray(found) ? found.filter((issue) => pageIds.has(issue.pageId)) : [];
  const insideIds = insidePages(book).map((page) => page.id);
  const losesShadows = format === 'pdfX1a' && allPages(source).some((page) => page.items.some((item) => item.shadowMm));

  const chooseProfile = async () => {
    const outputProfile = await open({ filters: [{ name: 'ICC', extensions: ['icc', 'icm'] }] });
    if (!outputProfile) return;
    setError(null);
    useBookStore.getState().edit((current) => ({ ...current, outputProfile }));
  };

  const exportPdf = async () => {
    const target = await save({
      defaultPath: `${albumName}${cover && part !== 'book' ? `-${part}` : ''}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (!target) return;
    setError(null);
    const { setExportState } = useProcessStore.getState();
    const progress = { current: 0, total: usedPhotos(source).size };
    setExportState({
      destination: target,
      isOriginalFolder: false,
      errorMessage: '',
      progress,
      status: Status.Exporting,
      exportedCount: undefined,
      skippedCount: undefined,
    });
    try {
      await invoke(Invokes.ExportPhotoBook, { book: printable(source), outputPath: target, format });
      onClose();
    } catch (reason) {
      const message = typeof reason === 'string' ? reason : t('export.status.failed');
      setError(message);
      setExportState({
        errorMessage: message,
        progress,
        status: Status.Error,
      });
    }
  };

  return (
    <LibraryModalFrame
      isOpen={isOpen}
      onClose={onClose}
      title={t('book.exportPdf')}
      footer={
        <>
          <Button className="bg-surface text-text-primary shadow-transparent hover:bg-bg-primary" onClick={onClose}>
            {t('library.smartAlbum.cancel')}
          </Button>
          <Button onClick={exportPdf} disabled={isEmpty || (needsProfile && !book.outputProfile)}>
            <FileDown size={16} />
            {t('book.exportPdf')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {cover && (
          <SegmentedControl
            className="w-full"
            value={part}
            options={[
              { id: 'book', label: t('book.wholeBook') },
              { id: 'pages', label: t('book.insidePages') },
              { id: 'cover', label: t('book.cover') },
            ]}
            onChange={(next) => {
              setPart(next);
              setError(null);
            }}
          />
        )}
        <SegmentedControl
          className="w-full"
          value={format}
          options={PDF_FORMATS}
          onChange={(next) => {
            setFormat(next);
            setError(null);
          }}
        />
        <Text variant={TextVariants.small}>{t(`book.formats.${format}`)}</Text>
        {needsProfile && (
          <label className="flex items-center justify-between gap-4">
            <Text variant={TextVariants.label}>{t('book.printProfile')}</Text>
            <Button className="w-56 min-w-0" onClick={chooseProfile}>
              <span className="truncate">{book.outputProfile?.split(/[\\/]/).pop() ?? t('book.chooseProfile')}</span>
            </Button>
          </label>
        )}
        {losesShadows && <Text variant={TextVariants.small}>{t('book.shadowsLeftOut')}</Text>}
        {part !== 'cover' && <PageRuleWarnings book={book} />}
        {found === null && <Text variant={TextVariants.small}>{t('book.checking')}</Text>}
        {found === 'failed' && (
          <Text variant={TextVariants.small} color={TextColors.error}>
            {t('book.checkFailed')}
          </Text>
        )}
        {issues.length > 0 && (
          <div className="flex flex-col max-h-48 overflow-y-auto custom-scrollbar">
            {issues.map((issue) => (
              <button
                key={issue.itemId}
                className="flex items-center gap-2 p-2 rounded-md text-left hover:bg-surface"
                onClick={() => {
                  goToItem(issue.pageId, issue.itemId);
                  onClose();
                }}
              >
                <TriangleAlert size={16} className="shrink-0 text-yellow-500" />
                <Text variant={TextVariants.small}>
                  {insideIds.includes(issue.pageId)
                    ? t('book.pageNumber', { number: insideIds.indexOf(issue.pageId) + 1 })
                    : t('book.cover')}
                  {': '}
                  {t(`book.issues.${issue.kind}`, { dpi: issue.dpi })}
                </Text>
              </button>
            ))}
          </div>
        )}
        {error && (
          <Text variant={TextVariants.small} color={TextColors.error}>
            {error}
          </Text>
        )}
      </div>
    </LibraryModalFrame>
  );
};

export const BookSettingsPanel = () => {
  const { t } = useTranslation();
  const book = useBookStore((state) => state.book);
  const [isExportOpen, setIsExportOpen] = useState(false);
  if (!book) return null;
  const isEmpty = !allPages(book).some((page) => page.items.some(isPrinted));

  return (
    <PanelFrame title={t('book.settings.title')}>
      <BookSettings book={book} />
      <CoverSettings cover={book.cover} />
      <Button
        onClick={() => {
          setIsExportOpen(true);
          void useBookStore.getState().check();
        }}
        disabled={isEmpty}
      >
        <FileDown size={16} />
        {t('book.exportPdf')}
      </Button>
      <ExportDialog book={book} isOpen={isExportOpen} onClose={() => setIsExportOpen(false)} />
    </PanelFrame>
  );
};

interface BookViewProps {
  imageList: ImageFile[];
  onEditPhoto: (path: string) => void;
  onRequestThumbnails: (paths: string[]) => void;
}

export default function BookView({ imageList, onEditPhoto, onRequestThumbnails }: BookViewProps) {
  const { t } = useTranslation();
  const book = useBookStore((state) => state.book);
  const canUndo = useBookStore((state) => state.past.length > 0);
  const canRedo = useBookStore((state) => state.future.length > 0);
  const isShown = useUIStore((state) => state.activeView !== 'editor');
  const zoom = useBookStore((state) => state.zoom);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  useEffect(() => {
    if (!isShown || !book) return;
    const timer = setTimeout(() => void useBookStore.getState().check(), CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [book, isShown]);

  useEffect(() => {
    onRequestThumbnails(imageList.map((image) => image.path));
  }, [imageList, onRequestThumbnails]);

  useEffect(() => {
    if (!isShown) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const ui = useUIStore.getState();
      if (ui.openModals > 0 || ui.isSettingsOpen) return;
      if (['INPUT', 'TEXTAREA'].includes((event.target as HTMLElement).tagName)) return;
      const store = useBookStore.getState();
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && (key === 'z' || key === 'y')) {
        if (key === 'y' || event.shiftKey) store.redo();
        else store.undo();
      } else if (mod && key === 'a') {
        store.selectAll();
      } else if (mod && (key === '+' || key === '=')) {
        zoomCanvas(store.zoom * ZOOM_STEP);
      } else if (mod && key === '-') {
        zoomCanvas(store.zoom / ZOOM_STEP);
      } else if (mod && key === '0') {
        zoomCanvas(1);
      } else if (mod && key === 'v' && store.clipboard.length > 0) {
        store.pasteItems();
      } else if (event.key === 'PageUp' || event.key === 'PageDown') {
        turnPage(event.key === 'PageUp' ? -1 : 1);
      } else if (store.selection.length === 0) {
        return;
      } else if (event.key === 'Escape') {
        store.select([]);
      } else if (mod && (key === 'c' || key === 'x')) {
        store.copyItems();
        if (key === 'x') store.deleteItems(store.selection);
      } else if (mod && key === 'd') {
        store.duplicateItems();
      } else if (mod && key === 'l') {
        store.toggleLock();
      } else if (NUDGES[event.key]) {
        const [dx, dy] = NUDGES[event.key];
        const step = event.shiftKey ? 10 : 1;
        stepEdit((current) =>
          mapPages(current, (page) => {
            const { widthMm, heightMm } = sizedFor(current, page.id);
            return {
              ...page,
              items: page.items.map((item) =>
                store.selection.includes(item.id) && !item.locked
                  ? {
                      ...item,
                      x: item.x + (dx * step) / widthMm,
                      y: item.y + (dy * step) / heightMm,
                    }
                  : item,
              ),
            };
          }),
        );
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        store.deleteItems(store.selection);
      } else if (mod && key === 'g') {
        if (event.shiftKey) store.ungroupItems(store.selection);
        else store.groupItems(store.selection);
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    useUIStore.getState().setBookOpen(true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      useUIStore.getState().setBookOpen(false);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isShown]);

  if (!book) return null;

  return (
    <div className="flex flex-col grow min-w-0 min-h-0 bg-bg-secondary rounded-lg">
      <SpreadEditor book={book} onEditPhoto={onEditPhoto} />
      <div className="flex items-center gap-1 px-2 shrink-0">
        <ToolButton icon={Plus} label={t('book.addPage')} onClick={() => useBookStore.getState().addPage()} />
        <ToolButton
          icon={Undo2}
          label={t('book.undo')}
          disabled={!canUndo}
          onClick={() => useBookStore.getState().undo()}
        />
        <ToolButton
          icon={Redo2}
          label={t('book.redo')}
          disabled={!canRedo}
          onClick={() => useBookStore.getState().redo()}
        />
        <div className="grow" />
        <ToolButton
          icon={ZoomOut}
          label={t('book.zoomOut')}
          disabled={zoom <= 1}
          onClick={() => zoomCanvas(zoom / ZOOM_STEP)}
        />
        <ToolButton
          icon={ZoomIn}
          label={t('book.zoomIn')}
          disabled={zoom >= MAX_ZOOM}
          onClick={() => zoomCanvas(zoom * ZOOM_STEP)}
        />
        <ToolButton icon={Eye} label={t('book.preview')} onClick={() => setIsPreviewOpen(true)} />
      </div>
      <PageStrip book={book} />
      {isPreviewOpen && <Preview book={book} onClose={() => setIsPreviewOpen(false)} />}
    </div>
  );
}
