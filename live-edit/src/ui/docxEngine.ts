import JSZip from 'jszip';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const A_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const WP_NS = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const M_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

export interface DocxBorderStyle {
  top?: string;
  right?: string;
  bottom?: string;
  left?: string;
  spaceTopPt?: number;
  spaceRightPt?: number;
  spaceBottomPt?: number;
  spaceLeftPt?: number;
}

export interface DocxPageLayout {
  widthPt: number;
  heightPt: number;
  marginTopPt: number;
  marginRightPt: number;
  marginBottomPt: number;
  marginLeftPt: number;
  headerPt: number;
  footerPt: number;
  docGridType: string;
  linePitchPt: number | null;
  titlePg: boolean;
  headerDefaultPath: string | null;
  headerFirstPath: string | null;
  headerEvenPath: string | null;
  footerDefaultPath: string | null;
  footerFirstPath: string | null;
  footerEvenPath: string | null;
  defaultFontFamily: string;
  defaultFontSizePt: number;
  defaultLineHeight: string;
}

export interface DocxImageInfo {
  src: string;
  widthPt: number | null;
  heightPt: number | null;
  floating: boolean;
  behindDoc: boolean;
  posXPt: number | null;
  posYPt: number | null;
  alignH: 'left' | 'center' | 'right' | null;
  grayscale: boolean;
  brightness: number | null;
}

export interface DocxRunInfo {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  vertAlign: 'superscript' | 'subscript' | null;
  color: string | null;
  bgColor: string | null;
  fontSizePt: number | null;
  letterSpacingPt: number | null;
  asciiFontFamily: string | null;
  eastAsiaFontFamily: string | null;
  preferEastAsiaForSpace: boolean;
  fieldType: 'PAGE' | 'NUMPAGES' | null;
  mathLatex: string | null;
}

export interface DocxParagraphSpacing {
  beforePt: number | null;
  afterPt: number | null;
  lineVal: number | null;
  lineRule: 'auto' | 'exact' | 'atleast' | null;
  lineHeightCss: string | null;
  firstLineIndent: string | null;
  leftIndentPt: number | null;
  rightIndentPt: number | null;
  snapToGrid: boolean | null;
}

export interface DocxParagraphModel {
  pid: string;
  partPath: string;
  inTable: boolean;
  text: string;
  styleId: string | null;
  headingLevel: number; // 0 = body, 1..6 = heading, -1 = title
  align: 'left' | 'center' | 'right' | 'justify';
  isList: boolean;
  listMarker: string | null;
  spacing: DocxParagraphSpacing;
  borders: DocxBorderStyle | null;
  shadingFill: string | null;
  emptyFontSizePt: number;
  effectiveLineHeightCss: string;
  runs: DocxRunInfo[];
  images: DocxImageInfo[];
  hasPageBreakBefore: boolean;
  hasPageBreakAfter: boolean;
  hasLastRenderedPageBreak: boolean;
  hasFieldOnly: boolean;
  modified: boolean;
}

export interface DocxTableCellModel {
  colspan: number;
  rowspan: number;
  widthPt: number | null;
  fill: string | null;
  vAlign: 'top' | 'middle' | 'bottom';
  textDirection: 'lrTb' | 'tbRl' | 'btLr';
  borders: DocxBorderStyle;
  paddingCss: string | null;
  paragraphs: DocxParagraphModel[];
  nestedTables: DocxTableModel[];
}

export interface DocxTableRowModel {
  origRowIdx: number;
  heightPt: number | null;
  heightExact: boolean;
  hasPageBreakBefore: boolean;
  cells: DocxTableCellModel[];
}

export interface DocxTableModel {
  kind: 'table';
  tid: string;
  rowCount: number;
  widthCss: string | null;
  indentPt: number;
  align: 'left' | 'center' | 'right';
  colWidthsPt: number[];
  hasGridBorders: boolean;
  rows: DocxTableRowModel[];
}

export interface DocxBodyParagraphBlock {
  kind: 'paragraph';
  paragraph: DocxParagraphModel;
}

export type DocxBlock = DocxBodyParagraphBlock | DocxTableModel;

export interface DocxPageModel {
  pageNumber: number;
  totalPages: number;
  sectionIndex: number;
  layout: DocxPageLayout;
  header: DocxHeaderFooterPart | null;
  footer: DocxHeaderFooterPart | null;
  blocks: DocxBlock[];
}

export interface DocxHeaderFooterPart {
  partPath: string;
  kind: 'header' | 'footer';
  label: string;
  paragraphs: DocxParagraphModel[];
  hasVisibleContent: boolean;
}

export interface DocxHeadingItem {
  pid: string;
  level: number;
  text: string;
}

export interface DocxDiffItem {
  pid: string;
  location: string;
  status: 'modified' | 'added' | 'removed';
  before: string;
  after: string;
}

export interface DocxFormField {
  id: string;
  kind: 'placeholder' | 'underline' | 'table_kv';
  label: string;
  token?: string;
  pid: string;
  pids: string[];
  location: string;
  currentValue: string;
  isEmpty: boolean;
}

export interface DocxParagraphFormat {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string | null;
  align?: 'left' | 'center' | 'right' | 'justify';
}

interface RawStyleDef {
  styleId: string;
  name: string;
  basedOn: string | null;
  outlineLvl: number | null;
  align: 'left' | 'center' | 'right' | 'justify' | null;
  bold: boolean | null;
  italic: boolean | null;
  underline: boolean | null;
  strike: boolean | null;
  color: string | null;
  fontSizePt: number | null;
  asciiFont: string | null;
  eastAsiaFont: string | null;
  spacing: DocxParagraphSpacing;
  borders: DocxBorderStyle | null;
  shadingFill: string | null;
  numId: string | null;
  ilvl: number | null;
}

interface ResolvedStyle {
  name: string;
  headingLevel: number;
  align: 'left' | 'center' | 'right' | 'justify' | null;
  bold: boolean | null;
  italic: boolean | null;
  underline: boolean | null;
  strike: boolean | null;
  color: string | null;
  fontSizePt: number | null;
  asciiFont: string | null;
  eastAsiaFont: string | null;
  spacing: DocxParagraphSpacing;
  borders: DocxBorderStyle | null;
  shadingFill: string | null;
  numId: string | null;
  ilvl: number | null;
}

interface ResolvedTableStyle {
  styleId: string;
  basedOn: string | null;
  borders: {
    top?: string;
    right?: string;
    bottom?: string;
    left?: string;
    insideH?: string;
    insideV?: string;
  };
  hasAnyBorder: boolean;
  cellMar: { top?: number; right?: number; bottom?: number; left?: number };
  pSpacing: DocxParagraphSpacing;
  pAlign: 'left' | 'center' | 'right' | 'justify' | null;
  rBold: boolean | null;
  rColor: string | null;
  rFontSizePt: number | null;
  rAsciiFont: string | null;
  rEastAsiaFont: string | null;
  firstRowFill: string | null;
  firstRowBold: boolean | null;
  firstRowColor: string | null;
}

interface NumberingLevelDef {
  numFmt: string;
  lvlText: string;
  start: number;
  leftIndentPt: number | null;
  hangingPt: number | null;
}

interface ThemeFonts {
  majorLatin: string;
  minorLatin: string;
  majorEA: string;
  minorEA: string;
}

export interface DocxStats {
  paragraphs: number;
  tables: number;
  images: number;
  pages: number;
  modifiedCount: number;
  headerCount: number;
  footerCount: number;
}

interface XmlSnapshot {
  parts: Record<string, string>;
}

const FONT_ALIAS_MAP: Record<string, string[]> = {
  '宋体': ['SimSun', 'STSong'],
  '新宋体': ['NSimSun', 'SimSun', 'STSong'],
  '黑体': ['SimHei', 'Microsoft YaHei'],
  '仿宋': ['FangSong', 'STFangsong', 'FangSong_GB2312'],
  '仿宋_GB2312': ['FangSong_GB2312', 'FangSong', 'STFangsong'],
  '楷体': ['KaiTi', 'STKaiti', 'KaiTi_GB2312'],
  '楷体_GB2312': ['KaiTi_GB2312', 'KaiTi', 'STKaiti'],
  '微软雅黑': ['Microsoft YaHei'],
  '微软雅黑 Light': ['Microsoft YaHei Light', 'Microsoft YaHei'],
  '等线': ['DengXian', 'Microsoft YaHei'],
  '等线 Light': ['DengXian Light', 'DengXian', 'Microsoft YaHei'],
  '华文中宋': ['STZhongsong', 'SimSun'],
  '华文宋体': ['STSong', 'SimSun'],
  '华文仿宋': ['STFangsong', 'FangSong'],
  '华文楷体': ['STKaiti', 'KaiTi'],
  '华文细黑': ['STXihei', 'Microsoft YaHei'],
  'SimSun': ['SimSun', 'STSong'],
  'NSimSun': ['NSimSun', 'SimSun'],
  'SimHei': ['SimHei', 'Microsoft YaHei'],
  'FangSong': ['FangSong', 'STFangsong'],
  'KaiTi': ['KaiTi', 'STKaiti'],
  'DengXian': ['DengXian', 'Microsoft YaHei'],
  'DengXian Light': ['DengXian Light', 'DengXian', 'Microsoft YaHei'],
  'Calibri': ['Calibri', 'Segoe UI', 'Arial'],
  'Calibri Light': ['Calibri Light', 'Calibri', 'Segoe UI'],
  'Times New Roman': ['Times New Roman', 'Georgia'],
  'Arial': ['Arial', 'Helvetica'],
};

const SANS_HINT_RE = /黑|雅黑|等线|calibri|arial|segoe|helvetica|dengxian|simhei|yahei|gothic/i;

const HIGHLIGHT_COLOR_MAP: Record<string, string> = {
  yellow: '#fef08a',
  green: '#bbf7d0',
  cyan: '#a5f3fc',
  magenta: '#f5d0fe',
  blue: '#bfdbfe',
  red: '#fecaca',
  darkBlue: '#1e3a8a',
  darkCyan: '#155e75',
  darkGreen: '#166534',
  darkMagenta: '#6b21a8',
  darkRed: '#991b1b',
  darkYellow: '#854d0e',
  darkGray: '#64748b',
  lightGray: '#e2e8f0',
  black: '#000000',
};

function quoteFont(name: string): string {
  const clean = name.trim().replace(/^["']|["']$/g, '');
  if (!clean) return '';
  if (/^(serif|sans-serif|monospace)$/i.test(clean)) return clean.toLowerCase();
  return `"${clean}"`;
}

function emptySpacing(): DocxParagraphSpacing {
  return {
    beforePt: null,
    afterPt: null,
    lineVal: null,
    lineRule: null,
    lineHeightCss: null,
    firstLineIndent: null,
    leftIndentPt: null,
    rightIndentPt: null,
    snapToGrid: null,
  };
}

function mergeSpacing(base: DocxParagraphSpacing, override: DocxParagraphSpacing): DocxParagraphSpacing {
  return {
    beforePt: override.beforePt ?? base.beforePt,
    afterPt: override.afterPt ?? base.afterPt,
    lineVal: override.lineVal ?? base.lineVal,
    lineRule: override.lineRule ?? base.lineRule,
    lineHeightCss: override.lineHeightCss ?? base.lineHeightCss,
    firstLineIndent: override.firstLineIndent ?? base.firstLineIndent,
    leftIndentPt: override.leftIndentPt ?? base.leftIndentPt,
    rightIndentPt: override.rightIndentPt ?? base.rightIndentPt,
    snapToGrid: override.snapToGrid ?? base.snapToGrid,
  };
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function getDirectChildrenByLocalName(el: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < el.childNodes.length; i++) {
    const node = el.childNodes[i];
    if (node.nodeType === 1 && (node as Element).localName === localName) {
      out.push(node as Element);
    }
  }
  return out;
}

function getFirstDirectChild(el: Element, localName: string): Element | null {
  for (let i = 0; i < el.childNodes.length; i++) {
    const node = el.childNodes[i];
    if (node.nodeType === 1 && (node as Element).localName === localName) {
      return node as Element;
    }
  }
  return null;
}

function getWAttr(el: Element | null, attr: string): string | null {
  if (!el) return null;
  const nsVal = el.getAttributeNS(W_NS, attr);
  if (nsVal !== null && nsVal !== '') return nsVal;
  const pref = el.getAttribute(`w:${attr}`);
  if (pref !== null && pref !== '') return pref;
  const plain = el.getAttribute(attr);
  if (plain !== null && plain !== '') return plain;
  return null;
}

function getRAttr(el: Element | null, attr: string): string | null {
  if (!el) return null;
  const nsVal = el.getAttributeNS(R_NS, attr);
  if (nsVal !== null && nsVal !== '') return nsVal;
  const pref = el.getAttribute(`r:${attr}`);
  if (pref !== null && pref !== '') return pref;
  const plain = el.getAttribute(attr);
  if (plain !== null && plain !== '') return plain;
  return null;
}

function parseIntAttr(el: Element | null, attr: string): number | null {
  const s = getWAttr(el, attr);
  if (s === null || !/^-?\d+$/.test(s.trim())) return null;
  return Number(s.trim());
}

function isToggleOn(el: Element | null): boolean {
  if (!el) return false;
  const val = getWAttr(el, 'val');
  if (val === null) return true;
  return val !== '0' && val.toLowerCase() !== 'false' && val.toLowerCase() !== 'none';
}

function normalizeHexColor(val: string | null): string | null {
  if (!val) return null;
  const v = val.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(v) && v.toLowerCase() !== 'auto') {
    return `#${v}`;
  }
  return null;
}

function parseBorderEl(el: Element | null): string | undefined {
  if (!el) return undefined;
  const val = (getWAttr(el, 'val') ?? '').toLowerCase();
  if (!val || val === 'none' || val === 'nil') return 'none';
  const sz = parseIntAttr(el, 'sz') ?? 4;
  const widthPt = Math.max(0.5, Math.min(6, sz / 8));
  const color = normalizeHexColor(getWAttr(el, 'color')) ?? '#000000';
  const cssStyle =
    val === 'dashed' || val === 'dashsmallgap'
      ? 'dashed'
      : val === 'dotted'
        ? 'dotted'
        : val === 'double'
          ? 'double'
          : 'solid';
  return `${widthPt}pt ${cssStyle} ${color}`;
}

function parseParagraphBorders(pPr: Element | null): DocxBorderStyle | null {
  if (!pPr) return null;
  const pBdr = getFirstDirectChild(pPr, 'pBdr');
  if (!pBdr) return null;
  const out: DocxBorderStyle = {};
  let hasAny = false;
  const sides: Array<{ xml: string; prop: 'top' | 'right' | 'bottom' | 'left'; spaceProp: 'spaceTopPt' | 'spaceRightPt' | 'spaceBottomPt' | 'spaceLeftPt' }> = [
    { xml: 'top', prop: 'top', spaceProp: 'spaceTopPt' },
    { xml: 'right', prop: 'right', spaceProp: 'spaceRightPt' },
    { xml: 'bottom', prop: 'bottom', spaceProp: 'spaceBottomPt' },
    { xml: 'left', prop: 'left', spaceProp: 'spaceLeftPt' },
  ];
  for (const s of sides) {
    const child = getFirstDirectChild(pBdr, s.xml);
    const css = parseBorderEl(child);
    if (css) {
      out[s.prop] = css;
      if (css !== 'none') hasAny = true;
      const space = parseIntAttr(child, 'space');
      if (space !== null && space > 0) out[s.spaceProp] = space;
    }
  }
  return hasAny ? out : null;
}

function mergeBorders(base: DocxBorderStyle | null, override: DocxBorderStyle | null): DocxBorderStyle | null {
  if (!base) return override;
  if (!override) return base;
  return {
    top: override.top ?? base.top,
    right: override.right ?? base.right,
    bottom: override.bottom ?? base.bottom,
    left: override.left ?? base.left,
    spaceTopPt: override.spaceTopPt ?? base.spaceTopPt,
    spaceRightPt: override.spaceRightPt ?? base.spaceRightPt,
    spaceBottomPt: override.spaceBottomPt ?? base.spaceBottomPt,
    spaceLeftPt: override.spaceLeftPt ?? base.spaceLeftPt,
  };
}

function parseAlign(pPr: Element | null): 'left' | 'center' | 'right' | 'justify' | null {
  if (!pPr) return null;
  const jcVal = (getWAttr(getFirstDirectChild(pPr, 'jc'), 'val') ?? '').toLowerCase();
  if (jcVal) {
    if (jcVal === 'center') return 'center';
    if (jcVal === 'right' || jcVal === 'end') return 'right';
    if (jcVal === 'both' || jcVal === 'distribute') return 'justify';
    return 'left';
  }
  // Word frames (e.g. centered page number footer frames) carry alignment on framePr/@xAlign
  const framePr = getFirstDirectChild(pPr, 'framePr');
  if (framePr) {
    const xAlign = (getWAttr(framePr, 'xAlign') ?? '').toLowerCase();
    if (xAlign === 'center') return 'center';
    if (xAlign === 'right') return 'right';
    if (xAlign === 'left') return 'left';
  }
  return null;
}

function parseSpacingAndIndent(pPr: Element | null): DocxParagraphSpacing {
  const out = emptySpacing();
  if (!pPr) return out;

  const snap = getFirstDirectChild(pPr, 'snapToGrid');
  if (snap) out.snapToGrid = isToggleOn(snap);

  const sp = getFirstDirectChild(pPr, 'spacing');
  if (sp) {
    const before = parseIntAttr(sp, 'before');
    const beforeLines = parseIntAttr(sp, 'beforeLines');
    const after = parseIntAttr(sp, 'after');
    const afterLines = parseIntAttr(sp, 'afterLines');

    if (before !== null) out.beforePt = Math.round((before / 20) * 10) / 10;
    else if (beforeLines !== null) out.beforePt = Math.round((beforeLines / 100) * 12 * 10) / 10;

    if (after !== null) out.afterPt = Math.round((after / 20) * 10) / 10;
    else if (afterLines !== null) out.afterPt = Math.round((afterLines / 100) * 12 * 10) / 10;

    const line = parseIntAttr(sp, 'line');
    const lineRuleRaw = (getWAttr(sp, 'lineRule') ?? 'auto').toLowerCase();
    if (line !== null && line > 0) {
      out.lineVal = line;
      if (lineRuleRaw === 'exact') {
        out.lineRule = 'exact';
        out.lineHeightCss = `${Math.max(1, Math.round((line / 20) * 10) / 10)}pt`;
      } else if (lineRuleRaw === 'atleast') {
        out.lineRule = 'atleast';
        out.lineHeightCss = `${Math.max(1, Math.round((line / 20) * 10) / 10)}pt`;
      } else {
        out.lineRule = 'auto';
        const mult = Math.max(0.8, Math.min(4.0, Math.round((line / 240) * 1000) / 1000));
        out.lineHeightCss = String(mult);
      }
    }
  }

  const ind = getFirstDirectChild(pPr, 'ind');
  if (ind) {
    const flChars = parseIntAttr(ind, 'firstLineChars');
    const fl = parseIntAttr(ind, 'firstLine');
    const hangingChars = parseIntAttr(ind, 'hangingChars');
    const hanging = parseIntAttr(ind, 'hanging');

    if (flChars !== null && flChars > 0) {
      out.firstLineIndent = `${(flChars / 100).toFixed(2)}em`;
    } else if (fl !== null && fl > 0) {
      out.firstLineIndent = `${(fl / 20).toFixed(1)}pt`;
    } else if (hanging !== null && hanging > 0) {
      out.firstLineIndent = `-${(hanging / 20).toFixed(1)}pt`;
    } else if (hangingChars !== null && hangingChars > 0) {
      out.firstLineIndent = `-${(hangingChars / 100).toFixed(2)}em`;
    }

    const left = parseIntAttr(ind, 'left') ?? parseIntAttr(ind, 'start');
    const right = parseIntAttr(ind, 'right') ?? parseIntAttr(ind, 'end');
    if (left !== null && left !== 0) out.leftIndentPt = Math.round((left / 20) * 10) / 10;
    if (right !== null && right !== 0) out.rightIndentPt = Math.round((right / 20) * 10) / 10;
  }

  return out;
}

function guessMimeFromPath(target: string): string {
  const ext = target.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'png': return 'image/png';
    case 'jpg':
    case 'jpeg': return 'image/jpeg';
    case 'gif': return 'image/gif';
    case 'webp': return 'image/webp';
    case 'svg': return 'image/svg+xml';
    case 'bmp': return 'image/bmp';
    default: return 'application/octet-stream';
  }
}

function inferHeadingLevel(styleId: string | null, styleName: string | null, outlineLvl: number | null): number {
  const joined = `${styleId ?? ''} ${styleName ?? ''}`.toLowerCase();
  if (/\btitle\b|标题$/.test(joined) && !/[1-9]/.test(joined)) return -1;
  if (outlineLvl !== null && outlineLvl >= 0 && outlineLvl <= 5) return outlineLvl + 1;
  const m = joined.match(/(?:heading|标题|toc)\s*([1-6])/);
  if (m) return Number(m[1]);
  if (styleId && /^[1-6]$/.test(styleId)) return Number(styleId);
  return 0;
}

function isProtectedRun(runEl: Element): boolean {
  const protectedNames = new Set([
    'drawing', 'pict', 'object', 'fldChar', 'instrText',
    'footnoteReference', 'endnoteReference', 'commentReference', 'sym',
    'oMath', 'oMathPara',
  ]);
  for (let i = 0; i < runEl.childNodes.length; i++) {
    const child = runEl.childNodes[i];
    if (child.nodeType === 1 && protectedNames.has((child as Element).localName)) {
      return true;
    }
  }
  return false;
}

function extractRunText(runEl: Element): string {
  let out = '';
  for (let i = 0; i < runEl.childNodes.length; i++) {
    const child = runEl.childNodes[i];
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    if (el.localName === 't') out += el.textContent ?? '';
    else if (el.localName === 'tab') out += '\t';
    else if (el.localName === 'br') {
      const brType = (getWAttr(el, 'type') ?? '').toLowerCase();
      if (brType !== 'page' && brType !== 'column') out += '\n';
    } else if (el.localName === 'cr') out += '\n';
  }
  return out;
}

function setRunText(xmlDoc: Document, runEl: Element, text: string): void {
  const toRemove: ChildNode[] = [];
  for (let i = 0; i < runEl.childNodes.length; i++) {
    const child = runEl.childNodes[i];
    if (child.nodeType === 1) {
      const el = child as Element;
      const name = el.localName;
      if (name === 't' || name === 'tab' || name === 'cr') {
        toRemove.push(child);
      } else if (name === 'br') {
        const brType = (getWAttr(el, 'type') ?? '').toLowerCase();
        if (brType !== 'page' && brType !== 'column') toRemove.push(child);
      }
    }
  }
  for (const n of toRemove) runEl.removeChild(n);

  const lines = text.split('\n');
  lines.forEach((line, lineIdx) => {
    if (lineIdx > 0) runEl.appendChild(xmlDoc.createElementNS(W_NS, 'w:br'));
    const tabParts = line.split('\t');
    tabParts.forEach((part, tabIdx) => {
      if (tabIdx > 0) runEl.appendChild(xmlDoc.createElementNS(W_NS, 'w:tab'));
      if (part.length > 0 || (lines.length === 1 && tabParts.length === 1)) {
        const tEl = xmlDoc.createElementNS(W_NS, 'w:t');
        tEl.setAttributeNS(XML_NS, 'xml:space', 'preserve');
        tEl.textContent = part;
        runEl.appendChild(tEl);
      }
    });
  });
}

function setOrRemoveToggle(xmlDoc: Document, rPr: Element, tagName: string, on: boolean): void {
  const existing = getFirstDirectChild(rPr, tagName);
  if (existing) rPr.removeChild(existing);
  const el = xmlDoc.createElementNS(W_NS, `w:${tagName}`);
  if (tagName === 'u') {
    el.setAttributeNS(W_NS, 'w:val', on ? 'single' : 'none');
  } else if (!on) {
    el.setAttributeNS(W_NS, 'w:val', '0');
  }
  rPr.appendChild(el);
}

function toChineseNumeral(n: number): string {
  const digits = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (n <= 0) return String(n);
  if (n < 10) return digits[n];
  if (n === 10) return '十';
  if (n < 20) return `十${digits[n % 10]}`;
  if (n < 100) return `${digits[Math.floor(n / 10)]}十${n % 10 === 0 ? '' : digits[n % 10]}`;
  return String(n);
}

function toRoman(n: number, upper: boolean): string {
  const vals = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1];
  const syms = ['M', 'CM', 'D', 'CD', 'C', 'XC', 'L', 'XL', 'X', 'IX', 'V', 'IV', 'I'];
  let v = Math.max(1, Math.min(3999, n));
  let out = '';
  for (let i = 0; i < vals.length; i++) {
    while (v >= vals[i]) {
      out += syms[i];
      v -= vals[i];
    }
  }
  return upper ? out : out.toLowerCase();
}

function formatCounter(numFmt: string, count: number): string {
  switch (numFmt) {
    case 'decimal': return String(count);
    case 'decimalZero': return count < 10 ? `0${count}` : String(count);
    case 'lowerLetter': return String.fromCharCode(96 + ((count - 1) % 26) + 1);
    case 'upperLetter': return String.fromCharCode(64 + ((count - 1) % 26) + 1);
    case 'lowerRoman': return toRoman(count, false);
    case 'upperRoman': return toRoman(count, true);
    case 'chineseCounting':
    case 'chineseCountingThousand':
    case 'ideographTraditional': return toChineseNumeral(count);
    case 'bullet': return '•';
    default: return String(count);
  }
}

/** Lightweight OMML (<m:oMath>) -> LaTeX converter for offline KaTeX rendering */
function ommlToLatex(node: Element): string {
  const local = node.localName;
  const childrenLatex = (el: Element): string => {
    let out = '';
    for (let i = 0; i < el.childNodes.length; i++) {
      const ch = el.childNodes[i];
      if (ch.nodeType === 1) out += ommlToLatex(ch as Element);
    }
    return out;
  };
  const firstChild = (el: Element, name: string): Element | null => getFirstDirectChild(el, name);

  switch (local) {
    case 'oMathPara':
    case 'oMath':
    case 'e':
    case 'num':
    case 'den':
    case 'sub':
    case 'sup':
    case 'deg':
    case 'fName':
    case 'lim':
      return childrenLatex(node);
    case 'r': {
      let txt = '';
      for (let i = 0; i < node.childNodes.length; i++) {
        const ch = node.childNodes[i];
        if (ch.nodeType === 1 && (ch as Element).localName === 't') {
          txt += ch.textContent ?? '';
        }
      }
      return txt
        .replace(/×/g, '\\times ')
        .replace(/÷/g, '\\div ')
        .replace(/±/g, '\\pm ')
        .replace(/≤/g, '\\le ')
        .replace(/≥/g, '\\ge ')
        .replace(/≠/g, '\\ne ')
        .replace(/≈/g, '\\approx ')
        .replace(/∞/g, '\\infty ')
        .replace(/·/g, '\\cdot ');
    }
    case 'f': {
      const num = firstChild(node, 'num');
      const den = firstChild(node, 'den');
      return `\\frac{${num ? childrenLatex(num) : ''}}{${den ? childrenLatex(den) : ''}}`;
    }
    case 'sSup': {
      const e = firstChild(node, 'e');
      const sup = firstChild(node, 'sup');
      return `{${e ? childrenLatex(e) : ''}}^{${sup ? childrenLatex(sup) : ''}}`;
    }
    case 'sSub': {
      const e = firstChild(node, 'e');
      const sub = firstChild(node, 'sub');
      return `{${e ? childrenLatex(e) : ''}}_{${sub ? childrenLatex(sub) : ''}}`;
    }
    case 'sSubSup': {
      const e = firstChild(node, 'e');
      const sub = firstChild(node, 'sub');
      const sup = firstChild(node, 'sup');
      return `{${e ? childrenLatex(e) : ''}}_{${sub ? childrenLatex(sub) : ''}}^{${sup ? childrenLatex(sup) : ''}}`;
    }
    case 'rad': {
      const deg = firstChild(node, 'deg');
      const e = firstChild(node, 'e');
      const degStr = deg ? childrenLatex(deg).trim() : '';
      return degStr ? `\\sqrt[${degStr}]{${e ? childrenLatex(e) : ''}}` : `\\sqrt{${e ? childrenLatex(e) : ''}}`;
    }
    case 'd': {
      const dPr = firstChild(node, 'dPr');
      const begChr = dPr ? (getFirstDirectChild(dPr, 'begChr')?.getAttributeNS(M_NS, 'val') ?? getFirstDirectChild(dPr, 'begChr')?.getAttribute('m:val') ?? '(') : '(';
      const endChr = dPr ? (getFirstDirectChild(dPr, 'endChr')?.getAttributeNS(M_NS, 'val') ?? getFirstDirectChild(dPr, 'endChr')?.getAttribute('m:val') ?? ')') : ')';
      const es = getDirectChildrenByLocalName(node, 'e').map((el) => childrenLatex(el));
      const l = begChr === '{' ? '\\{' : begChr || '.';
      const r = endChr === '}' ? '\\}' : endChr || '.';
      return `\\left${l}${es.join(', ')}\\right${r}`;
    }
    case 'nary': {
      const nPr = firstChild(node, 'naryPr');
      const chrEl = nPr ? firstChild(nPr, 'chr') : null;
      const ch = chrEl?.getAttributeNS(M_NS, 'val') ?? chrEl?.getAttribute('m:val') ?? '∫';
      const op = ch === '∑' ? '\\sum' : ch === '∏' ? '\\prod' : ch === '⋃' ? '\\bigcup' : ch === '⋂' ? '\\bigcap' : '\\int';
      const sub = firstChild(node, 'sub');
      const sup = firstChild(node, 'sup');
      const e = firstChild(node, 'e');
      const sSub = sub ? childrenLatex(sub).trim() : '';
      const sSup = sup ? childrenLatex(sup).trim() : '';
      return `${op}${sSub ? `_{${sSub}}` : ''}${sSup ? `^{${sSup}}` : ''}{${e ? childrenLatex(e) : ''}}`;
    }
    case 'm': {
      const rows = getDirectChildrenByLocalName(node, 'mr').map((mr) =>
        getDirectChildrenByLocalName(mr, 'e').map((e) => childrenLatex(e)).join(' & ')
      );
      return `\\begin{matrix}${rows.join(' \\\\ ')}\\end{matrix}`;
    }
    case 'acc': {
      const accPr = firstChild(node, 'accPr');
      const chrEl = accPr ? firstChild(accPr, 'chr') : null;
      const ch = chrEl?.getAttributeNS(M_NS, 'val') ?? chrEl?.getAttribute('m:val') ?? '^';
      const e = firstChild(node, 'e');
      const cmd = ch === '¯' || ch === '\u0304' ? '\\bar' : ch === '→' || ch === '\u20D7' ? '\\vec' : ch === '~' || ch === '\u0303' ? '\\tilde' : '\\hat';
      return `${cmd}{${e ? childrenLatex(e) : ''}}`;
    }
    case 'func': {
      const fName = firstChild(node, 'fName');
      const e = firstChild(node, 'e');
      return `\\operatorname{${fName ? childrenLatex(fName).trim() : ''}}{${e ? childrenLatex(e) : ''}}`;
    }
    case 'bar': {
      const e = firstChild(node, 'e');
      return `\\overline{${e ? childrenLatex(e) : ''}}`;
    }
    case 'limLow': {
      const e = firstChild(node, 'e');
      const lim = firstChild(node, 'lim');
      return `\\underset{${lim ? childrenLatex(lim) : ''}}{${e ? childrenLatex(e) : ''}}`;
    }
    case 'limUpp': {
      const e = firstChild(node, 'e');
      const lim = firstChild(node, 'lim');
      return `\\overset{${lim ? childrenLatex(lim) : ''}}{${e ? childrenLatex(e) : ''}}`;
    }
    default:
      return childrenLatex(node);
  }
}

export class DocxDocumentEngine {
  private zip!: JSZip;
  private partDocs = new Map<string, Document>();
  private partDecls = new Map<string, string>();
  private fontAltMap = new Map<string, string>();
  private evenAndOddHeaders = false;

  private themeFonts: ThemeFonts = {
    majorLatin: 'Calibri Light',
    minorLatin: 'Calibri',
    majorEA: '等线 Light',
    minorEA: '宋体',
  };

  private docDefaults: {
    asciiFont: string | null;
    eastAsiaFont: string | null;
    fontSizePt: number;
    spacing: DocxParagraphSpacing;
  } = {
    asciiFont: 'Calibri',
    eastAsiaFont: '宋体',
    fontSizePt: 10.5,
    spacing: emptySpacing(),
  };

  private defaultParaStyleId: string | null = null;
  private defaultTableStyleId: string | null = null;
  private styles = new Map<string, ResolvedStyle>();
  private charStyles = new Map<string, ResolvedStyle>();
  private tableStyles = new Map<string, ResolvedTableStyle>();
  private numberingMap = new Map<string, Map<number, NumberingLevelDef>>(); // numId -> (ilvl -> def)

  private mediaMap = new Map<string, string>(); // key: `${partPath}::${rId}` or `rId`
  private docRelTargets = new Map<string, string>(); // rId -> normalized zip path

  private sections: DocxPageLayout[] = [];
  private pageLayout: DocxPageLayout = this.createDefaultLayout();
  private pages: DocxPageModel[] = [];

  private paragraphNodes = new Map<string, { el: Element; partPath: string }>();
  private tableNodes = new Map<string, Element>();
  private modifiedNodes = new Set<Element>();
  private baselineItems: Array<{ location: string; text: string }> = [];
  private undoStack: XmlSnapshot[] = [];
  private redoStack: XmlSnapshot[] = [];
  private blocks: DocxBlock[] = [];
  private headerFooters: DocxHeaderFooterPart[] = [];
  private headerFooterByPath = new Map<string, DocxHeaderFooterPart>();

  private createDefaultLayout(): DocxPageLayout {
    return {
      widthPt: 595.3,
      heightPt: 841.9,
      marginTopPt: 72,
      marginRightPt: 90,
      marginBottomPt: 72,
      marginLeftPt: 90,
      headerPt: 42.5,
      footerPt: 49.6,
      docGridType: 'default',
      linePitchPt: null,
      titlePg: false,
      headerDefaultPath: null,
      headerFirstPath: null,
      headerEvenPath: null,
      footerDefaultPath: null,
      footerFirstPath: null,
      footerEvenPath: null,
      defaultFontFamily: '"SimSun", "STSong", serif',
      defaultFontSizePt: 10.5,
      defaultLineHeight: '1.16',
    };
  }

  async loadFromBase64(base64: string): Promise<void> {
    const bytes = base64ToUint8Array(base64);
    this.zip = await JSZip.loadAsync(bytes);
    const docEntry = this.zip.file('word/document.xml');
    if (!docEntry) {
      throw new Error('无效的 .docx 文件：缺少 word/document.xml');
    }

    this.partDocs.clear();
    this.partDecls.clear();
    this.fontAltMap.clear();
    this.evenAndOddHeaders = false;

    await this.loadSettings();
    await this.loadFontTable();
    await this.loadTheme();
    await this.loadStyles();
    await this.loadNumbering();
    await this.loadRelsAndMedia();

    const editablePartPaths = ['word/document.xml'];
    const hfPaths = Object.keys(this.zip.files)
      .filter((k) => /^word\/(header|footer)\d*\.xml$/i.test(k))
      .sort();
    editablePartPaths.push(...hfPaths);

    for (const partPath of editablePartPaths) {
      const entry = this.zip.file(partPath);
      if (!entry) continue;
      const xmlText = await entry.async('string');
      const declMatch = xmlText.match(/^<\?xml[^?]*\?>/);
      this.partDecls.set(
        partPath,
        declMatch ? declMatch[0] : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      );
      this.parsePartXml(partPath, xmlText);
    }

    this.modifiedNodes.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.rebuildModel();
    this.captureBaseline();
  }

  private buildFontStack(primary: string | null, fallbackName: string | null, isEastAsia: boolean): string {
    const ordered: string[] = [];
    const seen = new Set<string>();
    const pushName = (raw: string | null | undefined) => {
      if (!raw || !raw.trim()) return;
      const n = raw.trim();
      const key = n.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(n);
      }
      const aliases = FONT_ALIAS_MAP[n];
      if (aliases) {
        for (const al of aliases) {
          const alKey = al.toLowerCase();
          if (!seen.has(alKey)) {
            seen.add(alKey);
            ordered.push(al);
          }
        }
      }
      // Honor Word's fontTable.xml <w:altName> ONLY after local Windows aliases (so FangSong beats YaHei, while missing FZ fonts fall back to YaHei just like Word!)
      const alt = this.fontAltMap.get(n);
      if (alt) {
        const altKey = alt.toLowerCase();
        if (!seen.has(altKey)) {
          seen.add(altKey);
          ordered.push(alt);
          const altAliases = FONT_ALIAS_MAP[alt];
          if (altAliases) {
            for (const aa of altAliases) {
              const aaKey = aa.toLowerCase();
              if (!seen.has(aaKey)) {
                seen.add(aaKey);
                ordered.push(aa);
              }
            }
          }
        }
      }
    };

    pushName(primary);
    pushName(fallbackName);

    const generic = SANS_HINT_RE.test(primary ?? fallbackName ?? '') ? 'sans-serif' : 'serif';
    if (isEastAsia && !seen.has('simsun') && generic === 'serif') {
      ordered.push('SimSun', 'STSong');
    } else if (isEastAsia && !seen.has('microsoft yahei') && generic === 'sans-serif') {
      ordered.push('Microsoft YaHei');
    }

    return [...ordered.map(quoteFont).filter(Boolean), generic].join(', ');
  }

  private async loadSettings(): Promise<void> {
    const entry = this.zip.file('word/settings.xml');
    if (!entry) return;
    try {
      const xml = await entry.async('string');
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const eo = doc.getElementsByTagNameNS(W_NS, 'evenAndOddHeaders')[0];
      this.evenAndOddHeaders = Boolean(eo && isToggleOn(eo));
    } catch {
      // Non-fatal
    }
  }

  private async loadFontTable(): Promise<void> {
    const entry = this.zip.file('word/fontTable.xml');
    if (!entry) return;
    try {
      const xml = await entry.async('string');
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const fonts = doc.getElementsByTagNameNS(W_NS, 'font');
      for (let i = 0; i < fonts.length; i++) {
        const f = fonts[i];
        const name = getWAttr(f, 'name');
        const alt = getWAttr(getFirstDirectChild(f, 'altName'), 'val');
        if (name && alt) this.fontAltMap.set(name.trim(), alt.trim());
      }
    } catch {
      // Non-fatal
    }
  }

  private resolveFontFromRFonts(rFonts: Element | null): { ascii: string | null; eastAsia: string | null; hint: string | null } {
    if (!rFonts) return { ascii: null, eastAsia: null, hint: null };
    let ascii = getWAttr(rFonts, 'ascii') ?? getWAttr(rFonts, 'hAnsi');
    let ea = getWAttr(rFonts, 'eastAsia');
    const asciiTheme = getWAttr(rFonts, 'asciiTheme') ?? getWAttr(rFonts, 'hAnsiTheme');
    const eaTheme = getWAttr(rFonts, 'eastAsiaTheme');
    const hint = getWAttr(rFonts, 'hint');

    if (!ascii && asciiTheme) {
      ascii = asciiTheme.startsWith('major') ? this.themeFonts.majorLatin : this.themeFonts.minorLatin;
    }
    if (!ea && eaTheme) {
      ea = eaTheme.startsWith('major') ? this.themeFonts.majorEA : this.themeFonts.minorEA;
    }
    return { ascii, eastAsia: ea, hint };
  }

  private async loadTheme(): Promise<void> {
    const themeEntry = this.zip.file('word/theme/theme1.xml');
    if (!themeEntry) return;
    try {
      const xml = await themeEntry.async('string');
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const major = doc.getElementsByTagNameNS(A_NS, 'majorFont')[0];
      const minor = doc.getElementsByTagNameNS(A_NS, 'minorFont')[0];
      const readScript = (parent: Element | undefined, script: string) => {
        if (!parent) return null;
        const fonts = parent.getElementsByTagNameNS(A_NS, 'font');
        for (let i = 0; i < fonts.length; i++) {
          if (fonts[i].getAttribute('script') === script) {
            const tf = fonts[i].getAttribute('typeface');
            return tf && tf.trim() ? tf.trim() : null;
          }
        }
        return null;
      };
      const majLat = major?.getElementsByTagNameNS(A_NS, 'latin')[0]?.getAttribute('typeface')?.trim() || null;
      const minLat = minor?.getElementsByTagNameNS(A_NS, 'latin')[0]?.getAttribute('typeface')?.trim() || null;
      const majEaRaw = major?.getElementsByTagNameNS(A_NS, 'ea')[0]?.getAttribute('typeface')?.trim() || null;
      const minEaRaw = minor?.getElementsByTagNameNS(A_NS, 'ea')[0]?.getAttribute('typeface')?.trim() || null;
      const majEa = readScript(major, 'Hans') ?? majEaRaw;
      const minEa = readScript(minor, 'Hans') ?? minEaRaw;

      if (majLat) this.themeFonts.majorLatin = majLat;
      if (minLat) this.themeFonts.minorLatin = minLat;
      if (majEa) this.themeFonts.majorEA = majEa;
      if (minEa) this.themeFonts.minorEA = minEa;
    } catch {
      // Non-fatal
    }
  }

  private async loadStyles(): Promise<void> {
    this.styles.clear();
    this.charStyles.clear();
    this.tableStyles.clear();
    this.defaultParaStyleId = null;
    this.defaultTableStyleId = null;
    this.docDefaults = {
      asciiFont: 'Calibri',
      eastAsiaFont: '宋体',
      fontSizePt: 10.5,
      spacing: emptySpacing(),
    };

    const stylesEntry = this.zip.file('word/styles.xml');
    if (!stylesEntry) return;

    try {
      const stylesXml = await stylesEntry.async('string');
      const doc = new DOMParser().parseFromString(stylesXml, 'application/xml');

      // 1. Parse docDefaults
      const docDef = doc.getElementsByTagNameNS(W_NS, 'docDefaults')[0];
      if (docDef) {
        const rPrDef = docDef.getElementsByTagNameNS(W_NS, 'rPrDefault')[0];
        const rPr = rPrDef ? getFirstDirectChild(rPrDef, 'rPr') : null;
        if (rPr) {
          const fonts = this.resolveFontFromRFonts(getFirstDirectChild(rPr, 'rFonts'));
          if (fonts.ascii) this.docDefaults.asciiFont = fonts.ascii;
          if (fonts.eastAsia) this.docDefaults.eastAsiaFont = fonts.eastAsia;
          const sz = parseIntAttr(getFirstDirectChild(rPr, 'sz'), 'val');
          if (sz && sz > 0) this.docDefaults.fontSizePt = sz / 2;
        }
        const pPrDef = docDef.getElementsByTagNameNS(W_NS, 'pPrDefault')[0];
        const pPr = pPrDef ? getFirstDirectChild(pPrDef, 'pPr') : null;
        if (pPr) {
          this.docDefaults.spacing = mergeSpacing(this.docDefaults.spacing, parseSpacingAndIndent(pPr));
        }
      }

      // 2. Collect raw paragraph/character/table styles
      const rawParaMap = new Map<string, RawStyleDef>();
      const rawCharMap = new Map<string, RawStyleDef>();
      const rawTblMap = new Map<string, ResolvedTableStyle>();

      const styleEls = doc.getElementsByTagNameNS(W_NS, 'style');
      for (let i = 0; i < styleEls.length; i++) {
        const st = styleEls[i];
        const styleId = getWAttr(st, 'styleId');
        const styleType = getWAttr(st, 'type');
        const isDefault = getWAttr(st, 'default') === '1';
        if (!styleId) continue;

        if (styleType === 'table') {
          if (isDefault) this.defaultTableStyleId = styleId;
          const basedOn = getWAttr(getFirstDirectChild(st, 'basedOn'), 'val');
          const tblPr = getFirstDirectChild(st, 'tblPr');
          const tblBorders = tblPr ? getFirstDirectChild(tblPr, 'tblBorders') : null;
          const borders: ResolvedTableStyle['borders'] = {};
          let hasAnyBorder = false;
          if (tblBorders) {
            for (const side of ['top', 'right', 'bottom', 'left', 'insideH', 'insideV'] as const) {
              const b = parseBorderEl(getFirstDirectChild(tblBorders, side));
              if (b !== undefined) {
                borders[side] = b;
                if (b !== 'none') hasAnyBorder = true;
              }
            }
          }
          const tblCellMar = tblPr ? getFirstDirectChild(tblPr, 'tblCellMar') : null;
          const cellMar: ResolvedTableStyle['cellMar'] = {};
          if (tblCellMar) {
            const mt = parseIntAttr(getFirstDirectChild(tblCellMar, 'top'), 'w');
            const mr = parseIntAttr(getFirstDirectChild(tblCellMar, 'right'), 'w');
            const mb = parseIntAttr(getFirstDirectChild(tblCellMar, 'bottom'), 'w');
            const ml = parseIntAttr(getFirstDirectChild(tblCellMar, 'left'), 'w');
            if (mt !== null) cellMar.top = mt / 20;
            if (mr !== null) cellMar.right = mr / 20;
            if (mb !== null) cellMar.bottom = mb / 20;
            if (ml !== null) cellMar.left = ml / 20;
          }

          const pPr = getFirstDirectChild(st, 'pPr');
          const rPr = getFirstDirectChild(st, 'rPr');
          const rFonts = this.resolveFontFromRFonts(rPr ? getFirstDirectChild(rPr, 'rFonts') : null);
          const szVal = parseIntAttr(rPr ? getFirstDirectChild(rPr, 'sz') : null, 'val');
          const bEl = rPr ? getFirstDirectChild(rPr, 'b') : null;
          const cEl = rPr ? getFirstDirectChild(rPr, 'color') : null;

          let firstRowFill: string | null = null;
          let firstRowBold: boolean | null = null;
          let firstRowColor: string | null = null;
          for (const tsp of getDirectChildrenByLocalName(st, 'tblStylePr')) {
            if (getWAttr(tsp, 'type') === 'firstRow') {
              const tcPr = getFirstDirectChild(tsp, 'tcPr');
              firstRowFill = normalizeHexColor(getWAttr(tcPr ? getFirstDirectChild(tcPr, 'shd') : null, 'fill'));
              const frRPr = getFirstDirectChild(tsp, 'rPr');
              if (frRPr) {
                const frB = getFirstDirectChild(frRPr, 'b');
                if (frB) firstRowBold = isToggleOn(frB);
                firstRowColor = normalizeHexColor(getWAttr(getFirstDirectChild(frRPr, 'color'), 'val'));
              }
            }
          }

          rawTblMap.set(styleId, {
            styleId,
            basedOn,
            borders,
            hasAnyBorder,
            cellMar,
            pSpacing: parseSpacingAndIndent(pPr),
            pAlign: parseAlign(pPr),
            rBold: bEl ? isToggleOn(bEl) : null,
            rColor: normalizeHexColor(getWAttr(cEl, 'val')),
            rFontSizePt: szVal && szVal > 0 ? szVal / 2 : null,
            rAsciiFont: rFonts.ascii,
            rEastAsiaFont: rFonts.eastAsia,
            firstRowFill,
            firstRowBold,
            firstRowColor,
          });
          continue;
        }

        if (styleType !== 'paragraph' && styleType !== 'character') continue;
        if (styleType === 'paragraph' && isDefault) this.defaultParaStyleId = styleId;

        const name = getWAttr(getFirstDirectChild(st, 'name'), 'val') ?? styleId;
        const basedOn = getWAttr(getFirstDirectChild(st, 'basedOn'), 'val');
        const pPr = getFirstDirectChild(st, 'pPr');
        const rPr = getFirstDirectChild(st, 'rPr');

        const outlineLvl = parseIntAttr(pPr ? getFirstDirectChild(pPr, 'outlineLvl') : null, 'val');
        const szVal = parseIntAttr(rPr ? getFirstDirectChild(rPr, 'sz') : null, 'val');
        const bEl = rPr ? getFirstDirectChild(rPr, 'b') : null;
        const iEl = rPr ? getFirstDirectChild(rPr, 'i') : null;
        const uEl = rPr ? getFirstDirectChild(rPr, 'u') : null;
        const strikeEl = rPr ? getFirstDirectChild(rPr, 'strike') : null;
        const cEl = rPr ? getFirstDirectChild(rPr, 'color') : null;
        const fonts = this.resolveFontFromRFonts(rPr ? getFirstDirectChild(rPr, 'rFonts') : null);
        const numPr = pPr ? getFirstDirectChild(pPr, 'numPr') : null;
        const numId = getWAttr(numPr ? getFirstDirectChild(numPr, 'numId') : null, 'val');
        const ilvl = parseIntAttr(numPr ? getFirstDirectChild(numPr, 'ilvl') : null, 'val');
        const pShd = normalizeHexColor(getWAttr(pPr ? getFirstDirectChild(pPr, 'shd') : null, 'fill'));

        const def: RawStyleDef = {
          styleId,
          name,
          basedOn,
          outlineLvl,
          align: parseAlign(pPr),
          bold: bEl ? isToggleOn(bEl) : null,
          italic: iEl ? isToggleOn(iEl) : null,
          underline: uEl ? isToggleOn(uEl) : null,
          strike: strikeEl ? isToggleOn(strikeEl) : null,
          color: normalizeHexColor(getWAttr(cEl, 'val')),
          fontSizePt: szVal && szVal > 0 ? szVal / 2 : null,
          asciiFont: fonts.ascii,
          eastAsiaFont: fonts.eastAsia,
          spacing: parseSpacingAndIndent(pPr),
          borders: parseParagraphBorders(pPr),
          shadingFill: pShd,
          numId,
          ilvl,
        };

        if (styleType === 'character') rawCharMap.set(styleId, def);
        else rawParaMap.set(styleId, def);
      }

      const resolveChain = (
        rawMap: Map<string, RawStyleDef>,
        outMap: Map<string, ResolvedStyle>,
        id: string,
        depth = 0
      ): ResolvedStyle | null => {
        if (outMap.has(id)) return outMap.get(id)!;
        const raw = rawMap.get(id);
        if (!raw || depth > 12) return null;
        const parent = raw.basedOn ? resolveChain(rawMap, outMap, raw.basedOn, depth + 1) : null;
        const resolved: ResolvedStyle = {
          name: raw.name,
          headingLevel: inferHeadingLevel(raw.styleId, raw.name, raw.outlineLvl) || (parent?.headingLevel ?? 0),
          align: raw.align ?? parent?.align ?? null,
          bold: raw.bold ?? parent?.bold ?? null,
          italic: raw.italic ?? parent?.italic ?? null,
          underline: raw.underline ?? parent?.underline ?? null,
          strike: raw.strike ?? parent?.strike ?? null,
          color: raw.color ?? parent?.color ?? null,
          fontSizePt: raw.fontSizePt ?? parent?.fontSizePt ?? null,
          asciiFont: raw.asciiFont ?? parent?.asciiFont ?? null,
          eastAsiaFont: raw.eastAsiaFont ?? parent?.eastAsiaFont ?? null,
          spacing: mergeSpacing(parent?.spacing ?? emptySpacing(), raw.spacing),
          borders: mergeBorders(parent?.borders ?? null, raw.borders),
          shadingFill: raw.shadingFill ?? parent?.shadingFill ?? null,
          numId: raw.numId ?? parent?.numId ?? null,
          ilvl: raw.ilvl ?? parent?.ilvl ?? null,
        };
        outMap.set(id, resolved);
        return resolved;
      };

      for (const id of rawParaMap.keys()) resolveChain(rawParaMap, this.styles, id);
      for (const id of rawCharMap.keys()) resolveChain(rawCharMap, this.charStyles, id);

      const resolveTableStyle = (id: string, depth = 0): ResolvedTableStyle | null => {
        if (this.tableStyles.has(id)) return this.tableStyles.get(id)!;
        const raw = rawTblMap.get(id);
        if (!raw || depth > 10) return null;
        const parent = raw.basedOn ? resolveTableStyle(raw.basedOn, depth + 1) : null;
        const mergedBorders = { ...(parent?.borders ?? {}), ...raw.borders };
        const hasAnyBorder = Object.values(mergedBorders).some((v) => v && v !== 'none');
        const resolved: ResolvedTableStyle = {
          styleId: raw.styleId,
          basedOn: raw.basedOn,
          borders: mergedBorders,
          hasAnyBorder,
          cellMar: { ...(parent?.cellMar ?? {}), ...raw.cellMar },
          pSpacing: mergeSpacing(parent?.pSpacing ?? emptySpacing(), raw.pSpacing),
          pAlign: raw.pAlign ?? parent?.pAlign ?? null,
          rBold: raw.rBold ?? parent?.rBold ?? null,
          rColor: raw.rColor ?? parent?.rColor ?? null,
          rFontSizePt: raw.rFontSizePt ?? parent?.rFontSizePt ?? null,
          rAsciiFont: raw.rAsciiFont ?? parent?.rAsciiFont ?? null,
          rEastAsiaFont: raw.rEastAsiaFont ?? parent?.rEastAsiaFont ?? null,
          firstRowFill: raw.firstRowFill ?? parent?.firstRowFill ?? null,
          firstRowBold: raw.firstRowBold ?? parent?.firstRowBold ?? null,
          firstRowColor: raw.firstRowColor ?? parent?.firstRowColor ?? null,
        };
        this.tableStyles.set(id, resolved);
        return resolved;
      };
      for (const id of rawTblMap.keys()) resolveTableStyle(id);

      // Promote default paragraph style (w:default="1", fallback Normal / a) into docDefaults!
      const defStyle =
        (this.defaultParaStyleId ? this.styles.get(this.defaultParaStyleId) : undefined) ??
        this.styles.get('Normal') ??
        this.styles.get('a');
      if (defStyle) {
        if (defStyle.asciiFont) this.docDefaults.asciiFont = defStyle.asciiFont;
        if (defStyle.eastAsiaFont) this.docDefaults.eastAsiaFont = defStyle.eastAsiaFont;
        if (defStyle.fontSizePt) this.docDefaults.fontSizePt = defStyle.fontSizePt;
        this.docDefaults.spacing = mergeSpacing(this.docDefaults.spacing, defStyle.spacing);
      }
    } catch {
      // Non-fatal
    }
  }

  private async loadNumbering(): Promise<void> {
    this.numberingMap.clear();
    const entry = this.zip.file('word/numbering.xml');
    if (!entry) return;
    try {
      const xml = await entry.async('string');
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const abstractMap = new Map<string, Map<number, NumberingLevelDef>>();

      const absEls = doc.getElementsByTagNameNS(W_NS, 'abstractNum');
      for (let i = 0; i < absEls.length; i++) {
        const abs = absEls[i];
        const absId = getWAttr(abs, 'abstractNumId');
        if (!absId) continue;
        const lvls = new Map<number, NumberingLevelDef>();
        for (const lvl of getDirectChildrenByLocalName(abs, 'lvl')) {
          const ilvl = parseIntAttr(lvl, 'ilvl') ?? 0;
          const numFmt = getWAttr(getFirstDirectChild(lvl, 'numFmt'), 'val') ?? 'decimal';
          const lvlText = getWAttr(getFirstDirectChild(lvl, 'lvlText'), 'val') ?? '%1.';
          const start = parseIntAttr(getFirstDirectChild(lvl, 'start'), 'val') ?? 1;
          const pPr = getFirstDirectChild(lvl, 'pPr');
          const ind = pPr ? getFirstDirectChild(pPr, 'ind') : null;
          const left = parseIntAttr(ind, 'left');
          const hanging = parseIntAttr(ind, 'hanging');
          lvls.set(ilvl, {
            numFmt,
            lvlText,
            start,
            leftIndentPt: left !== null ? Math.round((left / 20) * 10) / 10 : null,
            hangingPt: hanging !== null ? Math.round((hanging / 20) * 10) / 10 : null,
          });
        }
        abstractMap.set(absId, lvls);
      }

      const numEls = doc.getElementsByTagNameNS(W_NS, 'num');
      for (let i = 0; i < numEls.length; i++) {
        const num = numEls[i];
        const numId = getWAttr(num, 'numId');
        const absId = getWAttr(getFirstDirectChild(num, 'abstractNumId'), 'val');
        if (numId && absId && abstractMap.has(absId)) {
          this.numberingMap.set(numId, abstractMap.get(absId)!);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  private async loadRelsAndMedia(): Promise<void> {
    this.mediaMap.clear();
    this.docRelTargets.clear();

    const relFiles = Object.keys(this.zip.files).filter((k) => /^word\/_rels\/.+\.xml\.rels$/i.test(k));
    for (const relPath of relFiles) {
      const partName = relPath.replace(/^word\/_rels\//i, 'word/').replace(/\.rels$/i, '');
      const relsEntry = this.zip.file(relPath);
      if (!relsEntry) continue;
      try {
        const relsXml = await relsEntry.async('string');
        const doc = new DOMParser().parseFromString(relsXml, 'application/xml');
        const rels = doc.getElementsByTagName('Relationship');
        for (let i = 0; i < rels.length; i++) {
          const rel = rels[i];
          const id = rel.getAttribute('Id');
          const target = rel.getAttribute('Target');
          const type = rel.getAttribute('Type') ?? '';
          if (!id || !target) continue;
          const normalizedTarget = target.startsWith('/')
            ? target.slice(1)
            : `word/${target.replace(/^\.\//, '')}`;

          if (partName === 'word/document.xml') {
            this.docRelTargets.set(id, normalizedTarget);
          }

          if (type.includes('/image')) {
            const file = this.zip.file(normalizedTarget);
            if (!file) continue;
            const raw = await file.async('uint8array');
            if (raw.byteLength > 12 * 1024 * 1024) continue;
            const mime = guessMimeFromPath(normalizedTarget);
            const dataUrl = `data:${mime};base64,${uint8ArrayToBase64(raw)}`;
            this.mediaMap.set(`${partName}::${id}`, dataUrl);
            if (partName === 'word/document.xml') this.mediaMap.set(id, dataUrl);
          }
        }
      } catch {
        // Non-fatal
      }
    }
  }

  private parseSectPrToLayout(sectPr: Element | null): DocxPageLayout {
    const layout = this.createDefaultLayout();
    layout.defaultFontFamily = this.buildFontStack(this.docDefaults.eastAsiaFont, this.docDefaults.asciiFont, true);
    layout.defaultFontSizePt = this.docDefaults.fontSizePt;
    layout.defaultLineHeight = this.computeEffectiveLineHeight(
      this.docDefaults.spacing,
      this.docDefaults.fontSizePt,
      false,
      layout
    );

    if (!sectPr) return layout;

    const pgSz = getFirstDirectChild(sectPr, 'pgSz');
    const w = parseIntAttr(pgSz, 'w');
    const h = parseIntAttr(pgSz, 'h');
    if (w && w > 2000) layout.widthPt = Math.round((w / 20) * 10) / 10;
    if (h && h > 2000) layout.heightPt = Math.round((h / 20) * 10) / 10;

    const pgMar = getFirstDirectChild(sectPr, 'pgMar');
    if (pgMar) {
      const mt = parseIntAttr(pgMar, 'top');
      const mr = parseIntAttr(pgMar, 'right');
      const mb = parseIntAttr(pgMar, 'bottom');
      const ml = parseIntAttr(pgMar, 'left');
      const hd = parseIntAttr(pgMar, 'header');
      const ft = parseIntAttr(pgMar, 'footer');
      if (mt !== null && mt >= 0) layout.marginTopPt = Math.round((mt / 20) * 10) / 10;
      if (mr !== null && mr >= 0) layout.marginRightPt = Math.round((mr / 20) * 10) / 10;
      if (mb !== null && mb >= 0) layout.marginBottomPt = Math.round((mb / 20) * 10) / 10;
      if (ml !== null && ml >= 0) layout.marginLeftPt = Math.round((ml / 20) * 10) / 10;
      if (hd !== null && hd >= 0) layout.headerPt = Math.round((hd / 20) * 10) / 10;
      if (ft !== null && ft >= 0) layout.footerPt = Math.round((ft / 20) * 10) / 10;
    }

    const docGrid = getFirstDirectChild(sectPr, 'docGrid');
    if (docGrid) {
      layout.docGridType = (getWAttr(docGrid, 'type') ?? 'default').toLowerCase();
      const lp = parseIntAttr(docGrid, 'linePitch');
      if (lp && lp > 0) layout.linePitchPt = Math.round((lp / 20) * 10) / 10;
    }

    const titlePg = getFirstDirectChild(sectPr, 'titlePg');
    layout.titlePg = Boolean(titlePg && isToggleOn(titlePg));

    for (const hr of getDirectChildrenByLocalName(sectPr, 'headerReference')) {
      const type = (getWAttr(hr, 'type') ?? 'default').toLowerCase();
      const rId = getRAttr(hr, 'id');
      const target = rId ? this.docRelTargets.get(rId) ?? null : null;
      if (type === 'first') layout.headerFirstPath = target;
      else if (type === 'even') layout.headerEvenPath = target;
      else layout.headerDefaultPath = target;
    }
    for (const fr of getDirectChildrenByLocalName(sectPr, 'footerReference')) {
      const type = (getWAttr(fr, 'type') ?? 'default').toLowerCase();
      const rId = getRAttr(fr, 'id');
      const target = rId ? this.docRelTargets.get(rId) ?? null : null;
      if (type === 'first') layout.footerFirstPath = target;
      else if (type === 'even') layout.footerEvenPath = target;
      else layout.footerDefaultPath = target;
    }

    layout.defaultLineHeight = this.computeEffectiveLineHeight(
      this.docDefaults.spacing,
      this.docDefaults.fontSizePt,
      false,
      layout
    );
    return layout;
  }

  /**
   * Computes Word-faithful CSS line-height incorporating Microsoft Word's TrueType line metrics
   * (~1.29x for mixed Latin/CJK single spacing) and Word's document grid (<w:docGrid w:type="lines" w:linePitch="..."/>).
   */
  private computeEffectiveLineHeight(
    spacing: DocxParagraphSpacing,
    fontSizePt: number,
    inTable: boolean,
    sectionLayout: DocxPageLayout
  ): string {
    if (spacing.lineRule === 'exact' && spacing.lineVal && spacing.lineVal > 0) {
      return `${Math.max(1, Math.round((spacing.lineVal / 20) * 10) / 10)}pt`;
    }
    if (spacing.lineRule === 'atleast' && spacing.lineVal && spacing.lineVal > 0) {
      const minPt = Math.round((spacing.lineVal / 20) * 10) / 10;
      const natPt = Math.round(fontSizePt * 1.29 * 10) / 10;
      return `${Math.max(minPt, natPt)}pt`;
    }

    const mult = spacing.lineVal && spacing.lineVal > 0 ? spacing.lineVal / 240 : 1.0;
    const baseFactor = inTable ? 1.22 : 1.29;
    const naturalPt = fontSizePt * baseFactor * mult;

    const gridActive =
      spacing.snapToGrid !== false &&
      sectionLayout.linePitchPt !== null &&
      sectionLayout.linePitchPt > 0 &&
      (sectionLayout.docGridType === 'lines' || sectionLayout.docGridType === 'linesandchars');

    if (gridActive && sectionLayout.linePitchPt) {
      const pitch = sectionLayout.linePitchPt;
      if (mult <= 1.05) {
        const lines = Math.max(1, Math.ceil((naturalPt - 1.2) / pitch));
        return `${Math.round(lines * pitch * 10) / 10}pt`;
      }
      const gridMultiPt = Math.max(naturalPt, pitch * mult);
      return `${Math.round(gridMultiPt * 10) / 10}pt`;
    }

    const cssMult = Math.max(1.0, Math.min(4.5, Math.round(mult * baseFactor * 100) / 100));
    return String(cssMult);
  }

  getPageLayout(): DocxPageLayout {
    return this.pageLayout;
  }

  getPages(): DocxPageModel[] {
    return this.pages;
  }

  private parsePartXml(partPath: string, xmlText: string): void {
    const parsed = new DOMParser().parseFromString(xmlText, 'application/xml');
    if (parsed.getElementsByTagName('parsererror').length > 0) {
      throw new Error(`解析 ${partPath} 失败，XML 结构异常`);
    }
    this.partDocs.set(partPath, parsed);
  }

  private serializePartXml(partPath: string): string {
    const doc = this.partDocs.get(partPath);
    if (!doc) return '';
    const raw = new XMLSerializer().serializeToString(doc);
    if (raw.startsWith('<?xml')) return raw;
    const decl = this.partDecls.get(partPath) ?? '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    return `${decl}\n${raw}`;
  }

  private captureSnapshot(): XmlSnapshot {
    const parts: Record<string, string> = {};
    for (const partPath of this.partDocs.keys()) {
      parts[partPath] = this.serializePartXml(partPath);
    }
    return { parts };
  }

  private restoreSnapshot(snap: XmlSnapshot): void {
    for (const [partPath, xmlText] of Object.entries(snap.parts)) {
      this.parsePartXml(partPath, xmlText);
    }
    this.modifiedNodes.clear();
    this.rebuildModel();
  }

  private pushUndoSnapshot(): void {
    this.undoStack.push(this.captureSnapshot());
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = [];
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(this.captureSnapshot());
    this.restoreSnapshot(prev);
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.captureSnapshot());
    this.restoreSnapshot(next);
    return true;
  }

  private captureBaseline(): void {
    this.baselineItems = this.flattenAllParagraphsWithLocation().map((item) => ({
      location: item.location,
      text: item.text,
    }));
  }

  private flattenTableParagraphs(
    tbl: DocxTableModel,
    prefix: string,
    out: Array<{ pid: string; location: string; text: string }>
  ): void {
    tbl.rows.forEach((row, rIdx) => {
      row.cells.forEach((cell, cIdx) => {
        cell.paragraphs.forEach((p) => {
          out.push({
            pid: p.pid,
            location: `${prefix}（第 ${rIdx + 1} 行, 第 ${cIdx + 1} 列）`,
            text: p.text,
          });
        });
        cell.nestedTables.forEach((nt, nIdx) => {
          this.flattenTableParagraphs(nt, `${prefix}内嵌表 ${nIdx + 1}`, out);
        });
      });
    });
  }

  private flattenAllParagraphsWithLocation(): Array<{ pid: string; location: string; text: string }> {
    const out: Array<{ pid: string; location: string; text: string }> = [];
    for (const hf of this.headerFooters) {
      hf.paragraphs.forEach((p, idx) => {
        out.push({ pid: p.pid, location: `${hf.label} 第 ${idx + 1} 段`, text: p.text });
      });
    }
    let bodyParaIdx = 0;
    let tableIdx = 0;
    for (const blk of this.blocks) {
      if (blk.kind === 'paragraph') {
        bodyParaIdx++;
        out.push({ pid: blk.paragraph.pid, location: `正文第 ${bodyParaIdx} 段`, text: blk.paragraph.text });
      } else {
        tableIdx++;
        this.flattenTableParagraphs(blk, `表格 ${tableIdx}`, out);
      }
    }
    return out;
  }

  private parseDrawingImages(dr: Element, partPath: string): DocxImageInfo[] {
    const out: DocxImageInfo[] = [];
    const anchor = getFirstDirectChild(dr, 'anchor');
    const inline = getFirstDirectChild(dr, 'inline');
    const host = anchor ?? inline;
    if (!host) return out;

    const extent = getFirstDirectChild(host, 'extent') ?? host.getElementsByTagNameNS(WP_NS, 'extent')[0];
    const cx = extent ? Number(extent.getAttribute('cx')) : NaN;
    const cy = extent ? Number(extent.getAttribute('cy')) : NaN;
    const widthPt = !Number.isNaN(cx) && cx > 0 ? Math.round((cx / 12700) * 10) / 10 : null;
    const heightPt = !Number.isNaN(cy) && cy > 0 ? Math.round((cy / 12700) * 10) / 10 : null;

    let floating = false;
    let behindDoc = false;
    let posXPt: number | null = null;
    let posYPt: number | null = null;
    let alignH: 'left' | 'center' | 'right' | null = null;

    if (anchor) {
      behindDoc = anchor.getAttribute('behindDoc') === '1';
      const hasWrapNone = Boolean(getFirstDirectChild(anchor, 'wrapNone'));
      floating = hasWrapNone || behindDoc;

      const posH = getFirstDirectChild(anchor, 'positionH');
      if (posH) {
        const offH = getFirstDirectChild(posH, 'posOffset');
        const alH = getFirstDirectChild(posH, 'align');
        if (offH && offH.textContent && /^-?\d+$/.test(offH.textContent.trim())) {
          posXPt = Math.round((Number(offH.textContent.trim()) / 12700) * 10) / 10;
        } else if (alH && alH.textContent) {
          const v = alH.textContent.trim().toLowerCase();
          if (v === 'center' || v === 'right' || v === 'left') alignH = v;
        }
      }
      const posV = getFirstDirectChild(anchor, 'positionV');
      if (posV) {
        const offV = getFirstDirectChild(posV, 'posOffset');
        if (offV && offV.textContent && /^-?\d+$/.test(offV.textContent.trim())) {
          posYPt = Math.round((Number(offV.textContent.trim()) / 12700) * 10) / 10;
        }
      }
    }

    const blips = host.getElementsByTagNameNS(A_NS, 'blip');
    for (let b = 0; b < blips.length; b++) {
      const blip = blips[b];
      const rId = getRAttr(blip, 'embed');
      const src = rId ? this.mediaMap.get(`${partPath}::${rId}`) ?? this.mediaMap.get(rId) : undefined;
      if (!src) continue;
      const grayscale = blip.getElementsByTagNameNS(A_NS, 'grayscl').length > 0;
      const lumEl = blip.getElementsByTagNameNS(A_NS, 'lum')[0];
      let brightness: number | null = null;
      if (lumEl) {
        const brightRaw = lumEl.getAttribute('bright');
        if (brightRaw && /^-?\d+$/.test(brightRaw)) {
          brightness = Math.max(0.2, Math.min(2.2, Math.round((1 + Number(brightRaw) / 100000) * 100) / 100));
        }
      }
      out.push({
        src,
        widthPt,
        heightPt,
        floating,
        behindDoc,
        posXPt,
        posYPt,
        alignH,
        grayscale,
        brightness,
      });
    }
    return out;
  }

  private rebuildModel(): void {
    this.paragraphNodes.clear();
    this.tableNodes.clear();
    this.blocks = [];
    this.headerFooters = [];
    this.headerFooterByPath.clear();
    this.sections = [];
    this.pages = [];

    const mainDoc = this.partDocs.get('word/document.xml');
    const body = mainDoc?.getElementsByTagNameNS(W_NS, 'body')[0];

    // 1. Collect all section layouts in document order (paragraph sectPrs + final body sectPr)
    const bodyChildren = body ? Array.from(body.childNodes).filter((n) => n.nodeType === 1) as Element[] : [];
    const sectPrList: Element[] = [];
    for (const el of bodyChildren) {
      if (el.localName === 'p') {
        const pPr = getFirstDirectChild(el, 'pPr');
        const sp = pPr ? getFirstDirectChild(pPr, 'sectPr') : null;
        if (sp) sectPrList.push(sp);
      }
    }
    const finalSectPr = body ? getFirstDirectChild(body, 'sectPr') : null;
    if (finalSectPr) sectPrList.push(finalSectPr);

    this.sections = sectPrList.length > 0
      ? sectPrList.map((sp) => this.parseSectPrToLayout(sp))
      : [this.createDefaultLayout()];
    this.pageLayout = this.sections[0];

    let pCounter = 0;
    let tCounter = 0;
    const listCounters = new Map<string, number[]>(); // numId -> counter per ilvl

    const defaultParaStyle =
      (this.defaultParaStyleId ? this.styles.get(this.defaultParaStyleId) : undefined) ??
      this.styles.get('Normal') ??
      this.styles.get('a');

    const parseParagraph = (
      pEl: Element,
      partPath: string,
      inTable: boolean,
      sectionLayout: DocxPageLayout,
      tableStyle?: ResolvedTableStyle | null,
      rowStyleOverride?: { bold?: boolean | null; color?: string | null }
    ): DocxParagraphModel => {
      const pid = `p-${pCounter++}`;
      this.paragraphNodes.set(pid, { el: pEl, partPath });

      const pPr = getFirstDirectChild(pEl, 'pPr');
      const styleId = getWAttr(pPr ? getFirstDirectChild(pPr, 'pStyle') : null, 'val');
      const styleInfo = styleId ? this.styles.get(styleId) : defaultParaStyle;

      const directAlign = parseAlign(pPr);
      let align = directAlign ?? styleInfo?.align ?? (inTable ? tableStyle?.pAlign : null) ?? defaultParaStyle?.align ?? 'left';

      const pPrNum = pPr ? getFirstDirectChild(pPr, 'numPr') : null;
      const directNumId = getWAttr(pPrNum ? getFirstDirectChild(pPrNum, 'numId') : null, 'val');
      const directIlvl = parseIntAttr(pPrNum ? getFirstDirectChild(pPrNum, 'ilvl') : null, 'val');
      const effectiveNumId = directNumId ?? styleInfo?.numId ?? null;
      const effectiveIlvl = directIlvl ?? styleInfo?.ilvl ?? 0;

      let isList = false;
      let listMarker: string | null = null;
      let numIndentSpacing: DocxParagraphSpacing = emptySpacing();

      if (effectiveNumId && effectiveNumId !== '0') {
        isList = true;
        const numDef = this.numberingMap.get(effectiveNumId)?.get(effectiveIlvl);
        if (numDef) {
          if (numDef.leftIndentPt !== null) numIndentSpacing.leftIndentPt = numDef.leftIndentPt;
          if (numDef.hangingPt !== null && numDef.hangingPt > 0) {
            numIndentSpacing.firstLineIndent = `-${numDef.hangingPt}pt`;
          }
          if (numDef.numFmt === 'bullet') {
            const rawBullet = numDef.lvlText.trim();
            listMarker = rawBullet && rawBullet.charCodeAt(0) < 0xf000 ? `${rawBullet} ` : '• ';
          } else {
            let counters = listCounters.get(effectiveNumId);
            if (!counters) {
              counters = new Array(9).fill(0);
              listCounters.set(effectiveNumId, counters);
            }
            counters[effectiveIlvl] = counters[effectiveIlvl] === 0 ? numDef.start : counters[effectiveIlvl] + 1;
            for (let k = effectiveIlvl + 1; k < counters.length; k++) counters[k] = 0;
            let rendered = numDef.lvlText;
            for (let k = 0; k <= effectiveIlvl; k++) {
              const lvlDefK = this.numberingMap.get(effectiveNumId)?.get(k);
              const valStr = formatCounter(lvlDefK?.numFmt ?? numDef.numFmt, Math.max(1, counters[k] || lvlDefK?.start || 1));
              rendered = rendered.replace(new RegExp(`%${k + 1}`, 'g'), valStr);
            }
            listMarker = `${rendered} `;
          }
        } else {
          listMarker = '• ';
        }
      }

      const headingLevel = styleInfo
        ? styleInfo.headingLevel
        : inferHeadingLevel(styleId, null, null);

      // Spacing cascade: docDefaults -> defaultParaStyle -> tableStyle (inTable) -> pStyle -> numbering -> direct pPr
      let spacing = mergeSpacing(this.docDefaults.spacing, defaultParaStyle?.spacing ?? emptySpacing());
      if (inTable && tableStyle) {
        spacing = mergeSpacing(spacing, tableStyle.pSpacing);
      }
      if (styleInfo && styleInfo !== defaultParaStyle) {
        spacing = mergeSpacing(spacing, styleInfo.spacing);
      }
      spacing = mergeSpacing(spacing, numIndentSpacing);
      spacing = mergeSpacing(spacing, parseSpacingAndIndent(pPr));

      const directBorders = parseParagraphBorders(pPr);
      const borders = mergeBorders(styleInfo?.borders ?? null, directBorders);
      const directShd = normalizeHexColor(getWAttr(pPr ? getFirstDirectChild(pPr, 'shd') : null, 'fill'));
      const shadingFill = directShd ?? styleInfo?.shadingFill ?? null;

      const pPrRPr = pPr ? getFirstDirectChild(pPr, 'rPr') : null;
      const pPrSzVal = parseIntAttr(pPrRPr ? getFirstDirectChild(pPrRPr, 'sz') : null, 'val');
      const pPrFonts = this.resolveFontFromRFonts(pPrRPr ? getFirstDirectChild(pPrRPr, 'rFonts') : null);
      const emptyFontSizePt =
        (pPrSzVal && pPrSzVal > 0 ? pPrSzVal / 2 : null) ??
        styleInfo?.fontSizePt ??
        (inTable ? tableStyle?.rFontSizePt : null) ??
        this.docDefaults.fontSizePt;

      const pageBreakBeforeEl = pPr ? getFirstDirectChild(pPr, 'pageBreakBefore') : null;
      let hasPageBreakBefore = Boolean(pageBreakBeforeEl && isToggleOn(pageBreakBeforeEl));
      let hasPageBreakAfter = false;
      let hasLastRenderedPageBreak = false;

      const runs: DocxRunInfo[] = [];
      const images: DocxImageInfo[] = [];
      let fullText = '';
      let maxRunFontSizePt = emptyFontSizePt;

      // Track Word complex fields (<w:fldChar begin/separate/end>) for PAGE / NUMPAGES rendering
      let fieldState: 'none' | 'instr' | 'result' = 'none';
      let currentFieldType: 'PAGE' | 'NUMPAGES' | null = null;
      let fieldHasResultText = false;
      let lastFieldRunStyle: {
        bold: boolean;
        italic: boolean;
        underline: boolean;
        color: string | null;
        fontSizePt: number;
        asciiFontFamily: string;
        eastAsiaFontFamily: string;
      } | null = null;

      const resolveRunFormatting = (rPr: Element | null) => {
        const rStyleId = getWAttr(rPr ? getFirstDirectChild(rPr, 'rStyle') : null, 'val');
        const cStyle = rStyleId ? this.charStyles.get(rStyleId) : undefined;

        const bEl = rPr ? getFirstDirectChild(rPr, 'b') : null;
        const iEl = rPr ? getFirstDirectChild(rPr, 'i') : null;
        const uEl = rPr ? getFirstDirectChild(rPr, 'u') : null;
        const strikeEl = rPr ? (getFirstDirectChild(rPr, 'strike') ?? getFirstDirectChild(rPr, 'dstrike')) : null;
        const cEl = rPr ? getFirstDirectChild(rPr, 'color') : null;
        const szEl = rPr ? getFirstDirectChild(rPr, 'sz') : null;
        const spEl = rPr ? getFirstDirectChild(rPr, 'spacing') : null;
        const vaEl = rPr ? getFirstDirectChild(rPr, 'vertAlign') : null;
        const hlEl = rPr ? getFirstDirectChild(rPr, 'highlight') : null;
        const rShdEl = rPr ? getFirstDirectChild(rPr, 'shd') : null;

        const fonts = this.resolveFontFromRFonts(rPr ? getFirstDirectChild(rPr, 'rFonts') : null);
        const szVal = parseIntAttr(szEl, 'val');
        const spVal = parseIntAttr(spEl, 'val');
        const vaRaw = (getWAttr(vaEl, 'val') ?? '').toLowerCase();
        const hlRaw = getWAttr(hlEl, 'val');
        const bgColor =
          (hlRaw && HIGHLIGHT_COLOR_MAP[hlRaw]) ||
          normalizeHexColor(getWAttr(rShdEl, 'fill')) ||
          null;

        const resolvedAscii =
          fonts.ascii ??
          cStyle?.asciiFont ??
          styleInfo?.asciiFont ??
          (inTable ? tableStyle?.rAsciiFont : null) ??
          this.docDefaults.asciiFont;
        const resolvedEA =
          fonts.eastAsia ??
          cStyle?.eastAsiaFont ??
          styleInfo?.eastAsiaFont ??
          (inTable ? tableStyle?.rEastAsiaFont : null) ??
          this.docDefaults.eastAsiaFont;

        const fontSizePt =
          (szVal && szVal > 0 ? szVal / 2 : null) ??
          cStyle?.fontSizePt ??
          styleInfo?.fontSizePt ??
          (inTable ? tableStyle?.rFontSizePt : null) ??
          this.docDefaults.fontSizePt;

        const bold = bEl
          ? isToggleOn(bEl)
          : (cStyle?.bold ?? styleInfo?.bold ?? rowStyleOverride?.bold ?? (inTable ? tableStyle?.rBold : null) ?? false);
        const italic = iEl ? isToggleOn(iEl) : (cStyle?.italic ?? styleInfo?.italic ?? false);
        const underline = uEl ? isToggleOn(uEl) : (cStyle?.underline ?? styleInfo?.underline ?? false);
        const strike = strikeEl ? isToggleOn(strikeEl) : (cStyle?.strike ?? styleInfo?.strike ?? false);
        const color =
          normalizeHexColor(getWAttr(cEl, 'val')) ??
          cStyle?.color ??
          styleInfo?.color ??
          rowStyleOverride?.color ??
          (inTable ? tableStyle?.rColor : null) ??
          null;

        const asciiFontFamily = this.buildFontStack(resolvedAscii, resolvedEA, false);
        const eastAsiaFontFamily = this.buildFontStack(resolvedEA, resolvedAscii, true);
        const preferEastAsiaForSpace =
          fonts.hint === 'eastAsia' || pPrFonts.hint === 'eastAsia' || (resolvedAscii === resolvedEA);

        return {
          bold,
          italic,
          underline,
          strike,
          vertAlign: (vaRaw === 'superscript' || vaRaw === 'subscript' ? vaRaw : null) as 'superscript' | 'subscript' | null,
          color,
          bgColor,
          fontSizePt,
          letterSpacingPt: spVal !== null && spVal !== 0 ? Math.round((spVal / 20) * 10) / 10 : null,
          asciiFontFamily,
          eastAsiaFontFamily,
          preferEastAsiaForSpace,
        };
      };

      const walk = (container: Element) => {
        for (let i = 0; i < container.childNodes.length; i++) {
          const child = container.childNodes[i];
          if (child.nodeType !== 1) continue;
          const el = child as Element;

          if (el.localName === 'AlternateContent' && el.namespaceURI === MC_NS) {
            // Only traverse mc:Choice (never duplicate with mc:Fallback)
            const choice = getFirstDirectChild(el, 'Choice');
            if (choice) walk(choice);
            continue;
          }

          if (el.localName === 'oMath' || el.localName === 'oMathPara') {
            const latex = ommlToLatex(el).trim();
            if (latex) {
              runs.push({
                text: '',
                bold: false,
                italic: false,
                underline: false,
                strike: false,
                vertAlign: null,
                color: null,
                bgColor: null,
                fontSizePt: emptyFontSizePt,
                letterSpacingPt: null,
                asciiFontFamily: null,
                eastAsiaFontFamily: null,
                preferEastAsiaForSpace: false,
                fieldType: null,
                mathLatex: latex,
              });
            }
            continue;
          }

          if (el.localName === 'fldSimple') {
            const instr = (getWAttr(el, 'instr') ?? '').trim().toUpperCase();
            const fType = /^PAGE\b/.test(instr) ? 'PAGE' : /^NUMPAGES\b/.test(instr) ? 'NUMPAGES' : null;
            const prevState = fieldState;
            const prevType = currentFieldType;
            fieldState = 'result';
            currentFieldType = fType;
            walk(el);
            fieldState = prevState;
            currentFieldType = prevType;
            continue;
          }

          if (el.localName === 'r') {
            const rPr = getFirstDirectChild(el, 'rPr');

            // Detect page breaks and lastRenderedPageBreak inside runs
            for (let k = 0; k < el.childNodes.length; k++) {
              const rc = el.childNodes[k];
              if (rc.nodeType !== 1) continue;
              const rce = rc as Element;
              if (rce.localName === 'lastRenderedPageBreak') {
                hasLastRenderedPageBreak = true;
              } else if (rce.localName === 'br' && (getWAttr(rce, 'type') ?? '').toLowerCase() === 'page') {
                if (fullText.length === 0 && images.length === 0) hasPageBreakBefore = true;
                else hasPageBreakAfter = true;
              } else if (rce.localName === 'AlternateContent') {
                const choice = getFirstDirectChild(rce, 'Choice');
                if (choice) walk(choice);
              } else if (rce.localName === 'drawing') {
                // Extract images AND check header/footer textbox content (e.g. PAGE number frames!)
                const imgs = this.parseDrawingImages(rce, partPath);
                images.push(...imgs);
                if (partPath !== 'word/document.xml') {
                  const posH = rce.getElementsByTagNameNS(WP_NS, 'positionH')[0];
                  const alH = posH ? getFirstDirectChild(posH, 'align')?.textContent?.trim().toLowerCase() : null;
                  if (!directAlign && (alH === 'center' || alH === 'right')) {
                    align = alH;
                  }
                  const txbxs = rce.getElementsByTagNameNS(W_NS, 'txbxContent');
                  for (let ti = 0; ti < txbxs.length; ti++) {
                    const tPs = getDirectChildrenByLocalName(txbxs[ti], 'p');
                    for (const tp of tPs) walk(tp);
                  }
                }
              } else if (rce.localName === 'fldChar') {
                const ft = (getWAttr(rce, 'fldCharType') ?? '').toLowerCase();
                if (ft === 'begin') {
                  fieldState = 'instr';
                  currentFieldType = null;
                  fieldHasResultText = false;
                  const fmt = resolveRunFormatting(rPr);
                  lastFieldRunStyle = fmt;
                } else if (ft === 'separate') {
                  fieldState = 'result';
                } else if (ft === 'end') {
                  if (currentFieldType && !fieldHasResultText && lastFieldRunStyle) {
                    runs.push({
                      text: currentFieldType === 'PAGE' ? '1' : '1',
                      bold: lastFieldRunStyle.bold,
                      italic: lastFieldRunStyle.italic,
                      underline: lastFieldRunStyle.underline,
                      strike: false,
                      vertAlign: null,
                      color: lastFieldRunStyle.color,
                      bgColor: null,
                      fontSizePt: lastFieldRunStyle.fontSizePt,
                      letterSpacingPt: null,
                      asciiFontFamily: lastFieldRunStyle.asciiFontFamily,
                      eastAsiaFontFamily: lastFieldRunStyle.eastAsiaFontFamily,
                      preferEastAsiaForSpace: false,
                      fieldType: currentFieldType,
                      mathLatex: null,
                    });
                  }
                  fieldState = 'none';
                  currentFieldType = null;
                  fieldHasResultText = false;
                }
              } else if (rce.localName === 'instrText' && fieldState === 'instr') {
                const instr = (rce.textContent ?? '').trim().toUpperCase();
                if (/^PAGE\b/.test(instr)) currentFieldType = 'PAGE';
                else if (/^NUMPAGES\b/.test(instr)) currentFieldType = 'NUMPAGES';
              }
            }

            if (fieldState === 'instr') continue;

            const txt = extractRunText(el);
            if (txt.length > 0) {
              const fmt = resolveRunFormatting(rPr);
              if (fmt.fontSizePt > maxRunFontSizePt) maxRunFontSizePt = fmt.fontSizePt;
              const ft = fieldState === 'result' ? currentFieldType : null;
              if (ft) fieldHasResultText = true;
              runs.push({
                text: txt,
                ...fmt,
                fieldType: ft,
                mathLatex: null,
              });
              fullText += txt;
            }
          } else if (
            el.localName === 'hyperlink' ||
            el.localName === 'ins' ||
            el.localName === 'sdt' ||
            el.localName === 'sdtContent' ||
            el.localName === 'smartTag' ||
            el.localName === 'drawing'
          ) {
            if (el.localName === 'drawing') {
              images.push(...this.parseDrawingImages(el, partPath));
              if (partPath !== 'word/document.xml') {
                const posH = el.getElementsByTagNameNS(WP_NS, 'positionH')[0];
                const alH = posH ? getFirstDirectChild(posH, 'align')?.textContent?.trim().toLowerCase() : null;
                if (!directAlign && (alH === 'center' || alH === 'right')) {
                  align = alH;
                }
                const txbxs = el.getElementsByTagNameNS(W_NS, 'txbxContent');
                for (let ti = 0; ti < txbxs.length; ti++) {
                  for (const tp of getDirectChildrenByLocalName(txbxs[ti], 'p')) walk(tp);
                }
              }
            } else {
              walk(el);
            }
          }
        }
      };

      walk(pEl);

      const effectiveLineHeightCss = this.computeEffectiveLineHeight(
        spacing,
        maxRunFontSizePt,
        inTable,
        sectionLayout
      );

      const hasFieldOnly =
        runs.length > 0 &&
        runs.every((r) => r.fieldType !== null || !r.text.trim()) &&
        runs.some((r) => r.fieldType !== null);

      return {
        pid,
        partPath,
        inTable,
        text: fullText,
        styleId,
        headingLevel,
        align,
        isList,
        listMarker,
        spacing,
        borders,
        shadingFill,
        emptyFontSizePt,
        effectiveLineHeightCss,
        runs,
        images,
        hasPageBreakBefore,
        hasPageBreakAfter,
        hasLastRenderedPageBreak,
        hasFieldOnly,
        modified: this.modifiedNodes.has(pEl),
      };
    };

    // 2. Parse headers & footers (preserving empty vs visible detection!)
    let hdrIdx = 0;
    let ftrIdx = 0;
    for (const [partPath, doc] of this.partDocs.entries()) {
      if (partPath === 'word/document.xml') continue;
      const isHeader = /header/i.test(partPath);
      const rootEl = doc.documentElement;
      const pEls = getDirectChildrenByLocalName(rootEl, 'p');
      if (pEls.length === 0) continue;
      const idx = isHeader ? ++hdrIdx : ++ftrIdx;
      const paragraphs = pEls.map((p) => parseParagraph(p, partPath, false, this.pageLayout));
      const hasVisibleContent = paragraphs.some(
        (p) => p.text.trim().length > 0 || p.images.length > 0 || p.runs.some((r) => r.fieldType !== null)
      );
      const part: DocxHeaderFooterPart = {
        partPath,
        kind: isHeader ? 'header' : 'footer',
        label: isHeader ? `页眉 ${idx}` : `页脚 ${idx}`,
        paragraphs,
        hasVisibleContent,
      };
      this.headerFooters.push(part);
      this.headerFooterByPath.set(partPath, part);
    }

    if (!body) return;

    const parseTable = (tblEl: Element, sectionLayout: DocxPageLayout): DocxTableModel => {
      const tid = `t-${tCounter++}`;
      this.tableNodes.set(tid, tblEl);

      const tblPr = getFirstDirectChild(tblEl, 'tblPr');
      const tblStyleId = getWAttr(tblPr ? getFirstDirectChild(tblPr, 'tblStyle') : null, 'val');
      const tblStyle =
        (tblStyleId ? this.tableStyles.get(tblStyleId) : undefined) ??
        (this.defaultTableStyleId ? this.tableStyles.get(this.defaultTableStyleId) : undefined) ??
        null;

      const tblW = tblPr ? getFirstDirectChild(tblPr, 'tblW') : null;
      const tblWVal = parseIntAttr(tblW, 'w');
      const tblWType = (getWAttr(tblW, 'type') ?? '').toLowerCase();
      let widthCss: string | null = null;
      if (tblWVal && tblWVal > 0) {
        if (tblWType === 'pct') widthCss = `${Math.min(100, tblWVal / 50)}%`;
        else if (tblWType === 'dxa' || tblWType === '') widthCss = `${Math.round((tblWVal / 20) * 10) / 10}pt`;
      }

      const tblIndEl = tblPr ? getFirstDirectChild(tblPr, 'tblInd') : null;
      const tblIndVal = parseIntAttr(tblIndEl, 'w');
      const indentPt = tblIndVal !== null ? Math.round((tblIndVal / 20) * 10) / 10 : 0;

      const tblAlignRaw = (getWAttr(tblPr ? getFirstDirectChild(tblPr, 'jc') : null, 'val') ?? '').toLowerCase();
      const align: 'left' | 'center' | 'right' =
        tblAlignRaw === 'center' ? 'center' : tblAlignRaw === 'right' || tblAlignRaw === 'end' ? 'right' : 'left';

      const tblLookEl = tblPr ? getFirstDirectChild(tblPr, 'tblLook') : null;
      const firstRowLookOn = tblLookEl ? getWAttr(tblLookEl, 'firstRow') === '1' : false;

      // Table-level default borders (direct tblBorders > table style tblBorders > grid heuristic)
      const tblBordersEl = tblPr ? getFirstDirectChild(tblPr, 'tblBorders') : null;
      const styleBorders = tblStyle?.borders ?? {};
      const hasExplicitNoBorders =
        Boolean(tblBordersEl) &&
        ['top', 'bottom', 'left', 'right', 'insideH', 'insideV'].every((side) => {
          const b = parseBorderEl(getFirstDirectChild(tblBordersEl!, side));
          return b === undefined || b === 'none';
        });

      const styleImpliesGrid = Boolean(
        tblStyle?.hasAnyBorder || (tblStyleId && /grid|网格/i.test(tblStyleId))
      );
      const hasGridBorders = !hasExplicitNoBorders && (Boolean(tblBordersEl) || styleImpliesGrid);
      const fallbackBorder = hasGridBorders ? '0.5pt solid #000000' : 'none';

      const tblInsideH = parseBorderEl(tblBordersEl ? getFirstDirectChild(tblBordersEl, 'insideH') : null) ?? styleBorders.insideH ?? fallbackBorder;
      const tblInsideV = parseBorderEl(tblBordersEl ? getFirstDirectChild(tblBordersEl, 'insideV') : null) ?? styleBorders.insideV ?? fallbackBorder;
      const tblTop = parseBorderEl(tblBordersEl ? getFirstDirectChild(tblBordersEl, 'top') : null) ?? styleBorders.top ?? fallbackBorder;
      const tblBottom = parseBorderEl(tblBordersEl ? getFirstDirectChild(tblBordersEl, 'bottom') : null) ?? styleBorders.bottom ?? fallbackBorder;
      const tblLeft = parseBorderEl(tblBordersEl ? getFirstDirectChild(tblBordersEl, 'left') : null) ?? styleBorders.left ?? fallbackBorder;
      const tblRight = parseBorderEl(tblBordersEl ? getFirstDirectChild(tblBordersEl, 'right') : null) ?? styleBorders.right ?? fallbackBorder;

      // Table default cell margins (direct tblCellMar > table style tblCellMar > Word default 0pt 5.4pt)
      const tblCellMar = tblPr ? getFirstDirectChild(tblPr, 'tblCellMar') : null;
      const styleMar = tblStyle?.cellMar ?? {};
      const defPadTop = (parseIntAttr(tblCellMar ? getFirstDirectChild(tblCellMar, 'top') : null, 'w') ?? (styleMar.top !== undefined ? styleMar.top * 20 : 0)) / 20;
      const defPadRight = (parseIntAttr(tblCellMar ? getFirstDirectChild(tblCellMar, 'right') : null, 'w') ?? (styleMar.right !== undefined ? styleMar.right * 20 : 108)) / 20;
      const defPadBottom = (parseIntAttr(tblCellMar ? getFirstDirectChild(tblCellMar, 'bottom') : null, 'w') ?? (styleMar.bottom !== undefined ? styleMar.bottom * 20 : 0)) / 20;
      const defPadLeft = (parseIntAttr(tblCellMar ? getFirstDirectChild(tblCellMar, 'left') : null, 'w') ?? (styleMar.left !== undefined ? styleMar.left * 20 : 108)) / 20;

      // Exact column widths from <w:tblGrid><w:gridCol w:w="..."/>
      const tblGrid = getFirstDirectChild(tblEl, 'tblGrid');
      const colWidthsPt: number[] = [];
      if (tblGrid) {
        for (const gc of getDirectChildrenByLocalName(tblGrid, 'gridCol')) {
          const cw = parseIntAttr(gc, 'w');
          if (cw && cw > 0) colWidthsPt.push(Math.round((cw / 20) * 10) / 10);
        }
      }

      const trEls = getDirectChildrenByLocalName(tblEl, 'tr');

      interface RawCell {
        colspan: number;
        widthPt: number | null;
        vMerge: 'none' | 'restart' | 'continue';
        fill: string | null;
        vAlign: 'top' | 'middle' | 'bottom';
        textDirection: 'lrTb' | 'tbRl' | 'btLr';
        borders: DocxBorderStyle;
        paddingCss: string | null;
        paragraphs: DocxParagraphModel[];
        nestedTables: DocxTableModel[];
        colStart: number;
      }

      const rawRows = trEls.map((tr, rIdx) => {
        const trPr = getFirstDirectChild(tr, 'trPr');
        const trH = trPr ? getFirstDirectChild(trPr, 'trHeight') : null;
        const hVal = parseIntAttr(trH, 'val');
        const hRule = (getWAttr(trH, 'hRule') ?? '').toLowerCase();
        const heightPt = hVal && hVal > 0 ? Math.round((hVal / 20) * 10) / 10 : null;
        const heightExact = hRule === 'exact';

        const isFirstRowStyled = rIdx === 0 && firstRowLookOn && Boolean(tblStyle);
        const rowOverride = isFirstRowStyled
          ? { bold: tblStyle?.firstRowBold, color: tblStyle?.firstRowColor }
          : undefined;

        const tcEls = getDirectChildrenByLocalName(tr, 'tc');
        let colCursor = 0;
        let rowHasPageBreak = false;

        const cells: RawCell[] = tcEls.map((tc, cIdx) => {
          const tcPr = getFirstDirectChild(tc, 'tcPr');
          const spanVal = parseIntAttr(tcPr ? getFirstDirectChild(tcPr, 'gridSpan') : null, 'val');
          const colspan = spanVal && spanVal > 1 ? spanVal : 1;

          const tcW = tcPr ? getFirstDirectChild(tcPr, 'tcW') : null;
          const tcWVal = parseIntAttr(tcW, 'w');
          const tcWType = (getWAttr(tcW, 'type') ?? '').toLowerCase();
          const widthPt = tcWVal && tcWVal > 0 && (tcWType === 'dxa' || tcWType === '')
            ? Math.round((tcWVal / 20) * 10) / 10
            : null;

          const vMergeEl = tcPr ? getFirstDirectChild(tcPr, 'vMerge') : null;
          let vMerge: 'none' | 'restart' | 'continue' = 'none';
          if (vMergeEl) {
            const vmVal = (getWAttr(vMergeEl, 'val') ?? '').toLowerCase();
            vMerge = vmVal === 'restart' ? 'restart' : 'continue';
          }

          const directFill = normalizeHexColor(getWAttr(tcPr ? getFirstDirectChild(tcPr, 'shd') : null, 'fill'));
          const fill = directFill ?? (isFirstRowStyled ? tblStyle?.firstRowFill ?? null : null);

          const vaRaw = (getWAttr(tcPr ? getFirstDirectChild(tcPr, 'vAlign') : null, 'val') ?? '').toLowerCase();
          const vAlign: 'top' | 'middle' | 'bottom' =
            vaRaw === 'center' ? 'middle' : vaRaw === 'bottom' ? 'bottom' : 'top';

          const tdRaw = (getWAttr(tcPr ? getFirstDirectChild(tcPr, 'textDirection') : null, 'val') ?? '').toLowerCase();
          const textDirection: 'lrTb' | 'tbRl' | 'btLr' =
            tdRaw.startsWith('tbrl') ? 'tbRl' : tdRaw.startsWith('btlr') ? 'btLr' : 'lrTb';

          const tcBorders = tcPr ? getFirstDirectChild(tcPr, 'tcBorders') : null;
          const isFirstRow = rIdx === 0;
          const isLastRow = rIdx === trEls.length - 1;
          const isFirstCol = cIdx === 0;
          const isLastCol = cIdx === tcEls.length - 1;

          const borders: DocxBorderStyle = {
            top: parseBorderEl(tcBorders ? getFirstDirectChild(tcBorders, 'top') : null) ?? (isFirstRow ? tblTop : tblInsideH),
            bottom: parseBorderEl(tcBorders ? getFirstDirectChild(tcBorders, 'bottom') : null) ?? (isLastRow ? tblBottom : tblInsideH),
            left: parseBorderEl(tcBorders ? getFirstDirectChild(tcBorders, 'left') : null) ?? (isFirstCol ? tblLeft : tblInsideV),
            right: parseBorderEl(tcBorders ? getFirstDirectChild(tcBorders, 'right') : null) ?? (isLastCol ? tblRight : tblInsideV),
          };

          const tcMar = tcPr ? getFirstDirectChild(tcPr, 'tcMar') : null;
          const ptTop = tcMar ? (parseIntAttr(getFirstDirectChild(tcMar, 'top'), 'w') ?? defPadTop * 20) / 20 : defPadTop;
          const ptRightRaw = tcMar ? (parseIntAttr(getFirstDirectChild(tcMar, 'right'), 'w') ?? defPadRight * 20) / 20 : defPadRight;
          const ptBottom = tcMar ? (parseIntAttr(getFirstDirectChild(tcMar, 'bottom'), 'w') ?? defPadBottom * 20) / 20 : defPadBottom;
          const ptLeftRaw = tcMar ? (parseIntAttr(getFirstDirectChild(tcMar, 'left'), 'w') ?? defPadLeft * 20) / 20 : defPadLeft;
          // Compensate CSS border-box border width (~0.5pt) so exact-fit Word cells (e.g. 4-char CJK labels) never wrap early
          const ptRight = Math.max(0, ptRightRaw - 0.5);
          const ptLeft = Math.max(0, ptLeftRaw - 0.5);
          const paddingCss = `${ptTop.toFixed(1)}pt ${ptRight.toFixed(1)}pt ${ptBottom.toFixed(1)}pt ${ptLeft.toFixed(1)}pt`;

          const paragraphs: DocxParagraphModel[] = [];
          const nestedTables: DocxTableModel[] = [];
          for (let ci = 0; ci < tc.childNodes.length; ci++) {
            const cn = tc.childNodes[ci];
            if (cn.nodeType !== 1) continue;
            const cel = cn as Element;
            if (cel.localName === 'p') {
              const pm = parseParagraph(cel, 'word/document.xml', true, sectionLayout, tblStyle, rowOverride);
              if (pm.hasLastRenderedPageBreak || pm.hasPageBreakBefore) rowHasPageBreak = true;
              paragraphs.push(pm);
            } else if (cel.localName === 'tbl') {
              nestedTables.push(parseTable(cel, sectionLayout));
            }
          }

          const cell: RawCell = {
            colspan,
            widthPt,
            vMerge,
            fill,
            vAlign,
            textDirection,
            borders,
            paddingCss,
            paragraphs,
            nestedTables,
            colStart: colCursor,
          };
          colCursor += colspan;
          return cell;
        });

        return { origRowIdx: rIdx, heightPt, heightExact, hasPageBreakBefore: rowHasPageBreak, cells };
      });

      const rows: DocxTableRowModel[] = rawRows.map((rr) => ({
        origRowIdx: rr.origRowIdx,
        heightPt: rr.heightPt,
        heightExact: rr.heightExact,
        hasPageBreakBefore: rr.hasPageBreakBefore,
        cells: [],
      }));
      const activeVert = new Map<number, DocxTableCellModel>();

      for (let r = 0; r < rawRows.length; r++) {
        for (const raw of rawRows[r].cells) {
          if (raw.vMerge === 'continue') {
            const owner = activeVert.get(raw.colStart);
            if (owner) {
              owner.rowspan += 1;
              // Inherit bottom border from the bottom-most merged cell!
              if (raw.borders.bottom) owner.borders.bottom = raw.borders.bottom;
              continue;
            }
          }
          const model: DocxTableCellModel = {
            colspan: raw.colspan,
            rowspan: 1,
            widthPt: raw.widthPt,
            fill: raw.fill,
            vAlign: raw.vAlign,
            textDirection: raw.textDirection,
            borders: raw.borders,
            paddingCss: raw.paddingCss,
            paragraphs: raw.paragraphs,
            nestedTables: raw.nestedTables,
          };
          rows[r].cells.push(model);
          if (raw.vMerge === 'restart') activeVert.set(raw.colStart, model);
          else activeVert.delete(raw.colStart);
        }
      }

      return { kind: 'table', tid, rowCount: trEls.length, widthCss, indentPt, align, colWidthsPt, hasGridBorders, rows };
    };

    // 3. Parse body blocks + build multi-page models respecting section breaks, explicit page breaks & lastRenderedPageBreak!
    let curSectionIdx = 0;
    const rawPages: Array<{ sectionIndex: number; blocks: DocxBlock[] }> = [{ sectionIndex: 0, blocks: [] }];
    const pushPage = (secIdx: number) => {
      rawPages.push({ sectionIndex: secIdx, blocks: [] });
    };
    const currentPage = () => rawPages[rawPages.length - 1];

    for (const el of bodyChildren) {
      const secLayout = this.sections[Math.min(curSectionIdx, this.sections.length - 1)];

      if (el.localName === 'p') {
        const pPr = getFirstDirectChild(el, 'pPr');
        const pSectPr = pPr ? getFirstDirectChild(pPr, 'sectPr') : null;
        const pModel = parseParagraph(el, 'word/document.xml', false, secLayout);
        const blk: DocxBodyParagraphBlock = { kind: 'paragraph', paragraph: pModel };
        this.blocks.push(blk);

        if (pModel.hasPageBreakBefore && currentPage().blocks.length > 0) {
          pushPage(curSectionIdx);
        }
        currentPage().blocks.push(blk);

        if (pModel.hasPageBreakAfter || pModel.hasLastRenderedPageBreak) {
          pushPage(curSectionIdx);
        }

        if (pSectPr) {
          const sectType = (getWAttr(getFirstDirectChild(pSectPr, 'type'), 'val') ?? 'nextPage').toLowerCase();
          curSectionIdx = Math.min(curSectionIdx + 1, this.sections.length - 1);
          if (sectType !== 'continuous') {
            pushPage(curSectionIdx);
          }
        }
      } else if (el.localName === 'tbl') {
        const tblModel = parseTable(el, secLayout);
        this.blocks.push(tblModel);

        // Split multi-page tables cleanly at rows containing <w:lastRenderedPageBreak/> when no rowspan crosses the boundary!
        const splitIndices: number[] = [0];
        let activeSpanUntil = -1;
        for (let r = 0; r < tblModel.rows.length; r++) {
          const row = tblModel.rows[r];
          if (r > 0 && row.hasPageBreakBefore && r > activeSpanUntil) {
            splitIndices.push(r);
          }
          for (const c of row.cells) {
            if (c.rowspan > 1) {
              activeSpanUntil = Math.max(activeSpanUntil, r + c.rowspan - 1);
            }
          }
        }

        if (splitIndices.length <= 1) {
          currentPage().blocks.push(tblModel);
        } else {
          for (let si = 0; si < splitIndices.length; si++) {
            const start = splitIndices[si];
            const end = si + 1 < splitIndices.length ? splitIndices[si + 1] : tblModel.rows.length;
            if (si > 0) pushPage(curSectionIdx);
            const slice: DocxTableModel = {
              ...tblModel,
              rows: tblModel.rows.slice(start, end),
            };
            currentPage().blocks.push(slice);
          }
        }
      }
    }

    // Drop trailing empty page if a trailing section/page break left nothing after it
    while (rawPages.length > 1 && rawPages[rawPages.length - 1].blocks.length === 0) {
      rawPages.pop();
    }

    // 4. Resolve per-page header/footer (respecting section, titlePg, evenAndOddHeaders)
    const totalPages = rawPages.length;
    const sectionFirstPageSeen = new Set<number>();

    this.pages = rawPages.map((rp, idx) => {
      const pageNumber = idx + 1;
      const layout = this.sections[Math.min(rp.sectionIndex, this.sections.length - 1)];
      const isFirstInSection = !sectionFirstPageSeen.has(rp.sectionIndex);
      sectionFirstPageSeen.add(rp.sectionIndex);

      const pickPart = (firstPath: string | null, evenPath: string | null, defPath: string | null): DocxHeaderFooterPart | null => {
        let chosenPath: string | null = null;
        if (layout.titlePg && isFirstInSection) {
          chosenPath = firstPath;
        } else if (this.evenAndOddHeaders && pageNumber % 2 === 0 && evenPath) {
          chosenPath = evenPath;
        } else {
          chosenPath = defPath;
        }
        if (!chosenPath) return null;
        const part = this.headerFooterByPath.get(chosenPath) ?? null;
        return part && part.hasVisibleContent ? part : null;
      };

      return {
        pageNumber,
        totalPages,
        sectionIndex: rp.sectionIndex,
        layout,
        header: pickPart(layout.headerFirstPath, layout.headerEvenPath, layout.headerDefaultPath),
        footer: pickPart(layout.footerFirstPath, layout.footerEvenPath, layout.footerDefaultPath),
        blocks: rp.blocks,
      };
    });
  }

  getBlocks(): DocxBlock[] {
    return this.blocks;
  }

  getHeaderFooters(): DocxHeaderFooterPart[] {
    return this.headerFooters;
  }

  getHeadings(): DocxHeadingItem[] {
    const out: DocxHeadingItem[] = [];
    for (const blk of this.blocks) {
      if (blk.kind === 'paragraph') {
        const p = blk.paragraph;
        if (p.headingLevel !== 0 && p.text.trim()) {
          out.push({ pid: p.pid, level: p.headingLevel === -1 ? 0 : p.headingLevel, text: p.text.trim() });
        }
      }
    }
    return out;
  }

  getStats(): DocxStats {
    let paragraphs = 0;
    let tables = 0;
    let images = 0;
    const countTable = (tbl: DocxTableModel) => {
      tables++;
      for (const row of tbl.rows) {
        for (const cell of row.cells) {
          paragraphs += cell.paragraphs.length;
          for (const p of cell.paragraphs) images += p.images.length;
          for (const nt of cell.nestedTables) countTable(nt);
        }
      }
    };
    for (const blk of this.blocks) {
      if (blk.kind === 'paragraph') {
        paragraphs++;
        images += blk.paragraph.images.length;
      } else {
        countTable(blk);
      }
    }
    const headerCount = this.headerFooters.filter((h) => h.kind === 'header' && h.hasVisibleContent).length;
    const footerCount = this.headerFooters.filter((h) => h.kind === 'footer' && h.hasVisibleContent).length;
    return {
      paragraphs,
      tables,
      images,
      pages: this.pages.length,
      modifiedCount: this.modifiedNodes.size,
      headerCount,
      footerCount,
    };
  }

  getDiffItems(): DocxDiffItem[] {
    return DocxDocumentEngine.computeParagraphListDiff(
      this.baselineItems,
      this.flattenAllParagraphsWithLocation()
    );
  }

  static diffEngines(baseEngine: DocxDocumentEngine, currentEngine: DocxDocumentEngine): DocxDiffItem[] {
    const base = baseEngine.flattenAllParagraphsWithLocation().map((item) => ({
      location: item.location,
      text: item.text,
    }));
    const curr = currentEngine.flattenAllParagraphsWithLocation();
    return DocxDocumentEngine.computeParagraphListDiff(base, curr);
  }

  private static computeParagraphListDiff(
    base: Array<{ location: string; text: string }>,
    curr: Array<{ pid: string; location: string; text: string }>
  ): DocxDiffItem[] {
    const n = base.length;
    const m = curr.length;

    if (n === m && base.every((b, idx) => b.text === curr[idx].text)) {
      return [];
    }

    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = base[i].text === curr[j].text
          ? dp[i + 1][j + 1] + 1
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }

    const diffs: DocxDiffItem[] = [];
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && base[i].text === curr[j].text) {
        i++;
        j++;
      } else if (i < n && j < m && dp[i + 1][j] === dp[i][j + 1] && dp[i][j] === dp[i + 1][j + 1]) {
        if (base[i].text.trim() || curr[j].text.trim()) {
          diffs.push({
            pid: curr[j].pid,
            location: curr[j].location,
            status: 'modified',
            before: base[i].text,
            after: curr[j].text,
          });
        }
        i++;
        j++;
      } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) {
        if (curr[j].text.trim()) {
          diffs.push({
            pid: curr[j].pid,
            location: curr[j].location,
            status: 'added',
            before: '',
            after: curr[j].text,
          });
        }
        j++;
      } else {
        if (base[i].text.trim()) {
          diffs.push({
            pid: `removed-${i}`,
            location: base[i].location,
            status: 'removed',
            before: base[i].text,
            after: '',
          });
        }
        i++;
      }
    }
    return diffs;
  }

  /**
   * Auto-detects template placeholders ({{key}}, ${key}, 【请填写...】),
   * label + underline blank lines (e.g. 专业：________ or underlined whitespace runs),
   * and structured key-value table cells (e.g. 项目名称 | ..., 指导教师 | ...) for batch form-fill.
   */
  extractFormFields(): DocxFormField[] {
    const fields: DocxFormField[] = [];
    const seenPlaceholder = new Map<string, DocxFormField>();
    const usedPids = new Set<string>();
    const allFlat = this.flattenAllParagraphsWithLocation();

    // 1. Explicit placeholders ({{...}}, ${...}, 【请填写...】, [待填写...])
    const phRe = /\{\{([^{}\n]{1,40})\}\}|\$\{([^{}\n]{1,40})\}|【((?:请填写|待填|填写|输入|此处)[^】\n]{0,30})】|\[((?:请填写|待填|TODO)[^\]\n]{0,30})\]/g;
    for (const item of allFlat) {
      if (!item.text) continue;
      phRe.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = phRe.exec(item.text)) !== null) {
        const token = m[0];
        const label = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? token).trim();
        const existing = seenPlaceholder.get(token);
        if (existing) {
          if (!existing.pids.includes(item.pid)) existing.pids.push(item.pid);
        } else {
          const f: DocxFormField = {
            id: `ph:${token}`,
            kind: 'placeholder',
            label,
            token,
            pid: item.pid,
            pids: [item.pid],
            location: item.location,
            currentValue: '',
            isEmpty: true,
          };
          seenPlaceholder.set(token, f);
          fields.push(f);
        }
      }
    }

    // 2. Underline blank lines (both underlined-space runs like `专业：[u]   [/u]` and `专业：____`)
    for (const item of allFlat) {
      const pModel = this.getParagraphModel(item.pid);
      if (!pModel || pModel.inTable || !pModel.text) continue;

      // Case A: Non-underlined label(s) ending in `：` / `:` followed by underlined run group(s) (supports 1 or multiple slots per paragraph!)
      const uGroups: Array<{ start: number; end: number }> = [];
      let ri = 0;
      while (ri < pModel.runs.length) {
        if (pModel.runs[ri].underline && pModel.runs[ri].text.length > 0) {
          const st = ri;
          while (ri < pModel.runs.length && pModel.runs[ri].underline && pModel.runs[ri].text.length > 0) ri++;
          uGroups.push({ start: st, end: ri });
        } else {
          ri++;
        }
      }
      if (uGroups.length > 0) {
        let matchedAnyGroup = false;
        let prevEnd = 0;
        uGroups.forEach((grp, gIdx) => {
          const prefixText = pModel.runs.slice(prevEnd, grp.start).map((r) => r.text).join('').trim();
          const uText = pModel.runs.slice(grp.start, grp.end).map((r) => r.text).join('');
          prevEnd = grp.end;
          const lblMatch = prefixText.match(/([^：:\n\s]{1,18})[：:]\s*$/);
          if (lblMatch && uText.length >= 2) {
            const cleanVal = uText.replace(/[_＿\s]+/g, ' ').trim();
            fields.push({
              id: `ul:${pModel.pid}:${gIdx}`,
              kind: 'underline',
              label: lblMatch[1].trim(),
              pid: pModel.pid,
              pids: [pModel.pid],
              location: item.location,
              currentValue: cleanVal,
              isEmpty: cleanVal.length === 0,
            });
            matchedAnyGroup = true;
          }
        });
        if (matchedAnyGroup) {
          usedPids.add(pModel.pid);
          continue;
        }
      }

      // Case B: Literal underscore/dash blanks like `姓名：________`
      const litMatch = pModel.text.match(/^\s*([^：:\n]{1,18})[：:]\s*([_＿—\-]{3,})\s*$/);
      if (litMatch) {
        fields.push({
          id: `ul:${pModel.pid}:0`,
          kind: 'underline',
          label: litMatch[1].trim(),
          pid: pModel.pid,
          pids: [pModel.pid],
          location: item.location,
          currentValue: '',
          isEmpty: true,
        });
        usedPids.add(pModel.pid);
      }
    }

    // 3. Structured Key-Value table cells (e.g. `项目名称 | 声伴银龄...`, `指导教师 | 陈曦 | 工作部门 | ...`)
    const looksLikeShortLabel = (txt: string): boolean => {
      const clean = txt.replace(/\s+/g, '').replace(/[：:*＊]+$/g, '');
      if (!clean || clean.length < 2 || clean.length > 14) return false;
      if (/^[\d.\-—/%()+]+$/.test(clean)) return false;
      if (/[。！？；,，]/.test(clean)) return false;
      return true;
    };

    let tblCounter = 0;
    const scanTable = (tbl: DocxTableModel) => {
      tblCounter++;
      const tNo = tblCounter;
      tbl.rows.forEach((row, rIdx) => {
        // Skip standard data-table header rows (3+ columns of short headers) and odd-column non-KV tables
        if (
          row.cells.length >= 3 &&
          row.cells.every((c) => {
            const t = c.paragraphs.map((p) => p.text).join('').trim();
            return t.length > 0 && t.length <= 12 && looksLikeShortLabel(t);
          })
        ) {
          return;
        }
        const isOddDataTable = row.cells.length >= 3 && row.cells.length % 2 === 1;

        let cIdx = 0;
        while (cIdx + 1 < row.cells.length) {
          const labelCell = row.cells[cIdx];
          const valCell = row.cells[cIdx + 1];
          const labelText = labelCell.paragraphs.map((p) => p.text).join('').trim();
          const valPara = valCell.paragraphs[0];
          const valText = valCell.paragraphs.map((p) => p.text).join('\n').trim();

          if (
            (!isOddDataTable || /[：:]$/.test(labelText)) &&
            labelCell.rowspan === 1 &&
            valPara &&
            !usedPids.has(valPara.pid) &&
            looksLikeShortLabel(labelText) &&
            valCell.paragraphs.length <= 3 &&
            valText.length <= 180
          ) {
            const cleanLabel = labelText.replace(/[：:*＊]+$/g, '').trim();
            fields.push({
              id: `kv:${valPara.pid}`,
              kind: 'table_kv',
              label: cleanLabel,
              pid: valPara.pid,
              pids: [valPara.pid],
              location: `表格 ${tNo} · 第 ${rIdx + 1} 行`,
              currentValue: valText,
              isEmpty: valText.length === 0,
            });
            usedPids.add(valPara.pid);
            cIdx += 2;
          } else {
            cIdx += 1;
          }
        }

        for (const cell of row.cells) {
          for (const nt of cell.nestedTables) scanTable(nt);
        }
      });
    };

    for (const blk of this.blocks) {
      if (blk.kind === 'table') scanTable(blk);
    }

    return fields;
  }

  /**
   * Batch-applies multiple form field edits inside ONE single Undo snapshot,
   * preserving underline runs on cover blanks and exact styles on table cells/placeholders.
   */
  applyFormFieldBatch(updates: Array<{ id: string; value: string }>): number {
    if (updates.length === 0) return 0;
    const currentFields = this.extractFormFields();
    const byId = new Map(currentFields.map((f) => [f.id, f]));

    const validUpdates = updates
      .map((u) => ({ field: byId.get(u.id), value: u.value }))
      .filter((x): x is { field: DocxFormField; value: string } => {
        if (!x.field) return false;
        if (x.field.kind === 'placeholder') return x.value.trim().length > 0;
        return x.value !== x.field.currentValue;
      });

    if (validUpdates.length === 0) return 0;

    this.pushUndoSnapshot();
    let changedCount = 0;

    const readLiveParaText = (pEl: Element): string =>
      getDirectChildrenByLocalName(pEl, 'r').map((r) => extractRunText(r)).join('');

    for (const { field, value } of validUpdates) {
      if (field.kind === 'placeholder' && field.token) {
        for (const pid of field.pids) {
          const entry = this.paragraphNodes.get(pid);
          const xmlDoc = entry ? this.partDocs.get(entry.partPath) : undefined;
          if (!entry || !xmlDoc) continue;
          const oldText = readLiveParaText(entry.el);
          if (!oldText.includes(field.token)) continue;
          const nextText = oldText.split(field.token).join(value);
          this.patchParagraphElement(xmlDoc, entry.el, nextText);
          this.modifiedNodes.add(entry.el);
          changedCount++;
        }
      } else if (field.kind === 'underline') {
        const entry = this.paragraphNodes.get(field.pid);
        const xmlDoc = entry ? this.partDocs.get(entry.partPath) : undefined;
        if (!entry || !xmlDoc) continue;

        const directRuns = getDirectChildrenByLocalName(entry.el, 'r').filter((r) => !isProtectedRun(r));
        const isRunUnderlined = (r: Element): boolean => {
          const rPr = getFirstDirectChild(r, 'rPr');
          const uEl = rPr ? getFirstDirectChild(rPr, 'u') : null;
          return Boolean(uEl && isToggleOn(uEl) && extractRunText(r).length > 0);
        };
        const groups: Array<{ start: number; end: number }> = [];
        let gi = 0;
        while (gi < directRuns.length) {
          if (isRunUnderlined(directRuns[gi])) {
            const st = gi;
            while (gi < directRuns.length && isRunUnderlined(directRuns[gi])) gi++;
            groups.push({ start: st, end: gi });
          } else {
            gi++;
          }
        }
        const idParts = field.id.split(':');
        const slotIdx = idParts.length >= 3 ? Number(idParts[idParts.length - 1]) || 0 : 0;
        const targetGrp = groups[slotIdx];

        if (targetGrp) {
          // Preserve the exact underlined <w:r> element for THIS slot without touching sibling slots!
          const uRun = directRuns[targetGrp.start];
          const oldLen = directRuns.slice(targetGrp.start, targetGrp.end).map((r) => extractRunText(r)).join('').length;
          const clean = value.trim();
          let padded: string;
          if (!clean) {
            padded = ' '.repeat(Math.max(10, oldLen));
          } else {
            const visualChars = clean.split('').reduce((s, ch) => s + (ch.charCodeAt(0) > 127 ? 2 : 1), 0);
            const targetWidth = Math.max(visualChars + 4, Math.min(24, oldLen));
            const padTotal = Math.max(2, targetWidth - visualChars);
            const padLeft = Math.floor(padTotal / 2);
            const padRight = padTotal - padLeft;
            padded = `${' '.repeat(padLeft)}${clean}${' '.repeat(padRight)}`;
          }
          setRunText(xmlDoc, uRun, padded);
          for (let k = targetGrp.start + 1; k < targetGrp.end; k++) {
            entry.el.removeChild(directRuns[k]);
          }
          this.modifiedNodes.add(entry.el);
          changedCount++;
        } else {
          const oldText = readLiveParaText(entry.el);
          const nextText = oldText.replace(/([_＿—\-]{3,})/, value || '________');
          this.patchParagraphElement(xmlDoc, entry.el, nextText);
          this.modifiedNodes.add(entry.el);
          changedCount++;
        }
      } else if (field.kind === 'table_kv') {
        const entry = this.paragraphNodes.get(field.pid);
        const xmlDoc = entry ? this.partDocs.get(entry.partPath) : undefined;
        if (!entry || !xmlDoc) continue;
        this.patchParagraphElement(xmlDoc, entry.el, value);
        this.modifiedNodes.add(entry.el);
        changedCount++;
      }
    }

    if (changedCount > 0) this.rebuildModel();
    return changedCount;
  }

  private findParagraphInTable(tbl: DocxTableModel, pid: string): DocxParagraphModel | null {
    for (const row of tbl.rows) {
      for (const cell of row.cells) {
        for (const p of cell.paragraphs) if (p.pid === pid) return p;
        for (const nt of cell.nestedTables) {
          const found = this.findParagraphInTable(nt, pid);
          if (found) return found;
        }
      }
    }
    return null;
  }

  getParagraphModel(pid: string): DocxParagraphModel | null {
    for (const hf of this.headerFooters) {
      for (const p of hf.paragraphs) if (p.pid === pid) return p;
    }
    for (const blk of this.blocks) {
      if (blk.kind === 'paragraph' && blk.paragraph.pid === pid) return blk.paragraph;
      if (blk.kind === 'table') {
        const found = this.findParagraphInTable(blk, pid);
        if (found) return found;
      }
    }
    return null;
  }

  getParagraphText(pid: string): string {
    return this.getParagraphModel(pid)?.text ?? '';
  }

  updateParagraph(pid: string, newText: string, recordUndo = true): boolean {
    const entry = this.paragraphNodes.get(pid);
    if (!entry) return false;
    const oldText = this.getParagraphText(pid);
    if (oldText === newText) return false;
    const xmlDoc = this.partDocs.get(entry.partPath);
    if (!xmlDoc) return false;

    if (recordUndo) this.pushUndoSnapshot();
    this.patchParagraphElement(xmlDoc, entry.el, newText);
    this.modifiedNodes.add(entry.el);
    this.rebuildModel();
    return true;
  }

  formatParagraph(pid: string, fmt: DocxParagraphFormat): boolean {
    const entry = this.paragraphNodes.get(pid);
    if (!entry) return false;
    const xmlDoc = this.partDocs.get(entry.partPath);
    if (!xmlDoc) return false;

    this.pushUndoSnapshot();
    const pEl = entry.el;

    if (fmt.align) {
      let pPr = getFirstDirectChild(pEl, 'pPr');
      if (!pPr) {
        pPr = xmlDoc.createElementNS(W_NS, 'w:pPr');
        pEl.insertBefore(pPr, pEl.firstChild);
      }
      const existingJc = getFirstDirectChild(pPr, 'jc');
      if (existingJc) pPr.removeChild(existingJc);
      const jc = xmlDoc.createElementNS(W_NS, 'w:jc');
      jc.setAttributeNS(W_NS, 'w:val', fmt.align === 'justify' ? 'both' : fmt.align);
      pPr.appendChild(jc);
    }

    const hasRunFmt =
      fmt.bold !== undefined ||
      fmt.italic !== undefined ||
      fmt.underline !== undefined ||
      fmt.color !== undefined;

    if (hasRunFmt) {
      const runs = getDirectChildrenByLocalName(pEl, 'r').filter((r) => !isProtectedRun(r));
      for (const r of runs) {
        let rPr = getFirstDirectChild(r, 'rPr');
        if (!rPr) {
          rPr = xmlDoc.createElementNS(W_NS, 'w:rPr');
          r.insertBefore(rPr, r.firstChild);
        }
        if (fmt.bold !== undefined) setOrRemoveToggle(xmlDoc, rPr, 'b', fmt.bold);
        if (fmt.italic !== undefined) setOrRemoveToggle(xmlDoc, rPr, 'i', fmt.italic);
        if (fmt.underline !== undefined) setOrRemoveToggle(xmlDoc, rPr, 'u', fmt.underline);
        if (fmt.color !== undefined) {
          const oldColor = getFirstDirectChild(rPr, 'color');
          if (oldColor) rPr.removeChild(oldColor);
          if (fmt.color) {
            const cEl = xmlDoc.createElementNS(W_NS, 'w:color');
            cEl.setAttributeNS(W_NS, 'w:val', fmt.color.replace(/^#/, '').toUpperCase());
            rPr.appendChild(cEl);
          }
        }
      }
    }

    this.modifiedNodes.add(pEl);
    this.rebuildModel();
    return true;
  }

  private patchParagraphElement(xmlDoc: Document, pEl: Element, newText: string): void {
    const directRuns = getDirectChildrenByLocalName(pEl, 'r');
    const editableRuns = directRuns.filter((r) => !isProtectedRun(r));

    if (editableRuns.length >= 2) {
      const firstRunText = extractRunText(editableRuns[0]);
      if (firstRunText.length > 0 && newText.startsWith(firstRunText)) {
        const remainder = newText.slice(firstRunText.length);
        setRunText(xmlDoc, editableRuns[1], remainder);
        for (let i = 2; i < editableRuns.length; i++) pEl.removeChild(editableRuns[i]);
        return;
      }
    }

    let templateRPr: Element | null = null;
    if (editableRuns.length > 0) {
      const existingRPr = getFirstDirectChild(editableRuns[0], 'rPr');
      if (existingRPr) templateRPr = existingRPr.cloneNode(true) as Element;
    } else {
      const pPr = getFirstDirectChild(pEl, 'pPr');
      const pRPr = pPr ? getFirstDirectChild(pPr, 'rPr') : null;
      if (pRPr) templateRPr = pRPr.cloneNode(true) as Element;
    }

    const insertAnchor = editableRuns.length > 0 ? editableRuns[0] : null;
    const newRun = xmlDoc.createElementNS(W_NS, 'w:r');
    if (templateRPr) newRun.appendChild(templateRPr);
    setRunText(xmlDoc, newRun, newText);

    if (insertAnchor) {
      pEl.insertBefore(newRun, insertAnchor);
      for (const r of editableRuns) pEl.removeChild(r);
    } else {
      pEl.appendChild(newRun);
    }

    const wrapperNodes = [
      ...getDirectChildrenByLocalName(pEl, 'hyperlink'),
      ...getDirectChildrenByLocalName(pEl, 'ins'),
    ];
    for (const w of wrapperNodes) pEl.removeChild(w);
  }

  insertParagraphAfter(pid: string, initialText = ''): string | null {
    const entry = this.paragraphNodes.get(pid);
    if (!entry) return null;
    const refEl = entry.el;
    const parentNode = refEl.parentNode;
    if (!parentNode) return null;
    const xmlDoc = this.partDocs.get(entry.partPath);
    if (!xmlDoc) return null;

    this.pushUndoSnapshot();
    const newP = xmlDoc.createElementNS(W_NS, 'w:p');

    const refPPr = getFirstDirectChild(refEl, 'pPr');
    if (refPPr) {
      const clonedPPr = refPPr.cloneNode(true) as Element;
      const pStyle = getFirstDirectChild(clonedPPr, 'pStyle');
      const styleVal = getWAttr(pStyle, 'val');
      if (pStyle && styleVal && inferHeadingLevel(styleVal, null, null) !== 0) {
        clonedPPr.removeChild(pStyle);
      }
      const sp = getFirstDirectChild(clonedPPr, 'sectPr');
      if (sp) clonedPPr.removeChild(sp);
      if (clonedPPr.childNodes.length > 0) newP.appendChild(clonedPPr);
    }

    const refRuns = getDirectChildrenByLocalName(refEl, 'r').filter((r) => !isProtectedRun(r));
    const newR = xmlDoc.createElementNS(W_NS, 'w:r');
    if (refRuns.length > 0) {
      const refRPr = getFirstDirectChild(refRuns[0], 'rPr');
      if (refRPr) newR.appendChild(refRPr.cloneNode(true));
    }
    setRunText(xmlDoc, newR, initialText);
    newP.appendChild(newR);

    if (refEl.nextSibling) parentNode.insertBefore(newP, refEl.nextSibling);
    else parentNode.appendChild(newP);

    this.modifiedNodes.add(newP);
    this.rebuildModel();
    for (const [id, info] of this.paragraphNodes.entries()) {
      if (info.el === newP) return id;
    }
    return null;
  }

  deleteParagraph(pid: string): boolean {
    const entry = this.paragraphNodes.get(pid);
    if (!entry || !entry.el.parentNode) return false;
    const xmlDoc = this.partDocs.get(entry.partPath);
    if (!xmlDoc) return false;
    const pEl = entry.el;
    const parent = pEl.parentNode as Element;

    this.pushUndoSnapshot();
    if (parent.localName === 'tc' || parent.localName === 'hdr' || parent.localName === 'ftr') {
      const siblingPs = getDirectChildrenByLocalName(parent, 'p');
      if (siblingPs.length <= 1) {
        this.patchParagraphElement(xmlDoc, pEl, '');
        this.modifiedNodes.add(pEl);
        this.rebuildModel();
        return true;
      }
    }

    parent.removeChild(pEl);
    this.modifiedNodes.delete(pEl);
    this.rebuildModel();
    return true;
  }

  cloneTableRowAfter(tid: string, rowIdx: number): boolean {
    const tblEl = this.tableNodes.get(tid);
    const xmlDoc = this.partDocs.get('word/document.xml');
    if (!tblEl || !xmlDoc) return false;

    const trEls = getDirectChildrenByLocalName(tblEl, 'tr');
    const refTr = trEls[rowIdx];
    if (!refTr) return false;

    this.pushUndoSnapshot();
    const clonedTr = refTr.cloneNode(true) as Element;

    const trPr = getFirstDirectChild(clonedTr, 'trPr');
    const tblHeader = trPr ? getFirstDirectChild(trPr, 'tblHeader') : null;
    if (trPr && tblHeader) trPr.removeChild(tblHeader);

    const tcEls = getDirectChildrenByLocalName(clonedTr, 'tc');
    for (const tc of tcEls) {
      const tcPr = getFirstDirectChild(tc, 'tcPr');
      if (tcPr) {
        const vMerge = getFirstDirectChild(tcPr, 'vMerge');
        if (vMerge) tcPr.removeChild(vMerge);
        if (rowIdx === 0) {
          const shd = getFirstDirectChild(tcPr, 'shd');
          if (shd) tcPr.removeChild(shd);
        }
      }
      const pEls = getDirectChildrenByLocalName(tc, 'p');
      pEls.forEach((p, idx) => {
        if (idx === 0) {
          this.patchParagraphElement(xmlDoc, p, '');
          if (rowIdx === 0) {
            const runs = getDirectChildrenByLocalName(p, 'r');
            for (const r of runs) {
              const rPr = getFirstDirectChild(r, 'rPr');
              const b = rPr ? getFirstDirectChild(rPr, 'b') : null;
              if (rPr && b) rPr.removeChild(b);
            }
          }
          this.modifiedNodes.add(p);
        } else {
          tc.removeChild(p);
        }
      });
    }

    if (refTr.nextSibling) tblEl.insertBefore(clonedTr, refTr.nextSibling);
    else tblEl.appendChild(clonedTr);

    this.rebuildModel();
    return true;
  }

  deleteTableRow(tid: string, rowIdx: number): boolean {
    const tblEl = this.tableNodes.get(tid);
    if (!tblEl) return false;
    const trEls = getDirectChildrenByLocalName(tblEl, 'tr');
    if (trEls.length <= 1 || !trEls[rowIdx]) return false;

    this.pushUndoSnapshot();
    tblEl.removeChild(trEls[rowIdx]);
    this.rebuildModel();
    return true;
  }

  replaceAll(findText: string, replaceText: string, caseSensitive: boolean): number {
    if (!findText) return 0;
    const flags = caseSensitive ? 'g' : 'gi';
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(escaped, flags);

    let totalReplacements = 0;
    const patches: Array<{ pid: string; nextText: string }> = [];

    for (const item of this.flattenAllParagraphsWithLocation()) {
      if (!item.text) continue;
      const matches = item.text.match(re);
      if (matches && matches.length > 0) {
        totalReplacements += matches.length;
        patches.push({ pid: item.pid, nextText: item.text.replace(re, replaceText) });
      }
    }

    if (patches.length === 0) return 0;

    this.pushUndoSnapshot();
    for (const patch of patches) {
      const entry = this.paragraphNodes.get(patch.pid);
      const xmlDoc = entry ? this.partDocs.get(entry.partPath) : undefined;
      if (entry && xmlDoc) {
        this.patchParagraphElement(xmlDoc, entry.el, patch.nextText);
        this.modifiedNodes.add(entry.el);
      }
    }
    this.rebuildModel();
    return totalReplacements;
  }

  clearModifiedFlags(): void {
    this.modifiedNodes.clear();
    this.rebuildModel();
    this.captureBaseline();
  }

  async exportBase64(): Promise<string> {
    for (const partPath of this.partDocs.keys()) {
      this.zip.file(partPath, this.serializePartXml(partPath));
    }
    const outBytes = await this.zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
    return uint8ArrayToBase64(outBytes);
  }

  getRawDocumentXmlPreview(): string {
    return this.serializePartXml('word/document.xml')
      .replace(/></g, '>\n<')
      .slice(0, 65000);
  }
}
