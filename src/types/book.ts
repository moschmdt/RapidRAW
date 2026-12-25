export interface BookTextLook {
  fontFamily?: string;
  fontWeight?: number;
  fontSize?: number;
  lineHeight?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'center' | 'bottom';
}

export interface BookTextStyle extends BookTextLook {
  id: string;
  name: string;
}

export type BookSides = [top: number, right: number, bottom: number, left: number];

export interface BookItem extends BookTextLook {
  id: string;
  type: 'photo' | 'text' | 'shape';
  x: number;
  y: number;
  w: number;
  h: number;
  groupId?: string;
  slot?: string;
  locked?: boolean;
  spread?: 'left' | 'right';
  shape?: 'ellipse';
  fill?: string;
  borderMm?: number;
  borderColor?: string;
  radiusMm?: number;
  shadowMm?: number;
  rotation?: number;
  padding?: BookSides;
  margin?: BookSides;
  photo?: string | null;
  zoom?: number;
  panX?: number;
  panY?: number;
  text?: string;
  styleId?: string;
}

export interface BookPage {
  id: string;
  background?: string;
  hidesNumber?: boolean;
  layoutId?: string;
  items: BookItem[];
}

export interface BookSection {
  id: string;
  name: string;
  pages: BookPage[];
}

export interface BookLayout {
  id: string;
  name: string;
  items: BookItem[];
}

export interface BookCover {
  page: BookPage;
  widthMm: number;
  heightMm: number;
  spineMm: number;
  paperMm?: number;
  boardMm?: number;
  bleedMm: number;
}

export interface PhotoBook {
  cover?: BookCover;
  layouts?: BookLayout[];
  textStyles?: BookTextStyle[];
  widthMm: number;
  heightMm: number;
  bleedMm: number;
  marginMm: number;
  gapMm: number;
  dpi: number;
  colorSpace: string;
  jpegQuality: number;
  background: string;
  outputProfile?: string;
  pageNumbers?: { position: 'outer' | 'center'; styleId: string };
  minPages?: number;
  maxPages?: number;
  pageMultiple?: number;
  sections: BookSection[];
}

export interface BookIssue {
  kind: 'emptyFrame' | 'missingPhoto' | 'lowResolution' | 'textOverflow' | 'noFacingPage';
  pageId: string;
  itemId: string;
  dpi?: number | null;
}
