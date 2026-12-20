// Fonts and text measurement, shared by the renderer and the layout code.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

// resvg reloads fonts on every render. Scanning all system fonts costs hundreds of
// milliseconds a frame, so name the few files we use and only scan when none exist.
const WIN = join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
const FONT_FILES = [
  ...['segoeui', 'segoeuib', 'seguisb', 'seguibl', 'ariblk', 'georgia', 'georgiab', 'consola', 'consolab'].map((f) => join(WIN, `${f}.ttf`)),
  '/System/Library/Fonts/Helvetica.ttc', '/System/Library/Fonts/Menlo.ttc', '/System/Library/Fonts/Supplemental/Arial Black.ttf', '/System/Library/Fonts/Supplemental/Georgia.ttf',
  ...['DejaVuSans', 'DejaVuSans-Bold', 'DejaVuSerif', 'DejaVuSansMono'].map((f) => `/usr/share/fonts/truetype/dejavu/${f}.ttf`),
].filter((f) => existsSync(f));
export const textFonts = { loadSystemFonts: FONT_FILES.length === 0, fontFiles: FONT_FILES, defaultFontFamily: process.platform === 'win32' ? 'Segoe UI' : undefined };

export const FONTS = {
  sans: "'Segoe UI', 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif",
  serif: "Georgia, 'Times New Roman', 'DejaVu Serif', serif",
  mono: "Consolas, Menlo, 'DejaVu Sans Mono', monospace",
  // resvg registers ariblk.ttf under the family "Arial", so both names are needed.
  display: "'Arial Black', Arial, Impact, 'DejaVu Sans', sans-serif",
};
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fontAttrs = (p) => ` font-family="${esc(Object.hasOwn(FONTS, p.font ?? 'sans') ? FONTS[p.font ?? 'sans'] : p.font)}" font-weight="${Math.round(p.weight / 100) * 100}"${p.italic ? ' font-style="italic"' : ''}`;

// Measured at 100px and scaled. The main thread measures once and hands this table to the workers.
let cache = new Map();
export const exportMeasures = () => [...cache];
export const importMeasures = (entries) => { cache = new Map(entries); };

function rightEdge(text, attrs) {
  const key = `${attrs}|${text}`;
  let v = cache.get(key);
  if (v === undefined) {
    const b = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><text xml:space="preserve" font-size="100"${attrs}>${esc(text)}</text></svg>`, { font: textFonts }).getBBox();
    v = b ? b.x + b.width : 0;
    if (cache.size > 5000) cache.clear();
    cache.set(key, v);
  }
  return v;
}

/** Advance width in pixels. The trailing bar makes spaces and side bearings count. */
export function textWidth(text, p) {
  if (!text) return 0;
  const attrs = fontAttrs(p);
  return ((rightEdge(`${text}|`, attrs) - rightEdge('|', attrs)) * p.size) / 100 + [...text].length * p.ls;
}

/** Break text so no line is wider than p.wrap; a single long word is left whole. */
export function wrapText(text, p) {
  if (!p.wrap) return String(text).split('\n');
  return String(text).split('\n').flatMap((para) => {
    const lines = [];
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, p) > p.wrap) { lines.push(line); line = word; } else line = next;
    }
    return [...lines, line];
  });
}

/** Place each character or word of a block relative to its (x, y) origin. */
export function layoutPieces(text, p, unit) {
  const lines = wrapText(text, p), lh = p.size * 1.15, pieces = [];
  lines.forEach((line, row) => {
    const total = textWidth(line, p), y = p.size * 0.35 - ((lines.length - 1) * lh) / 2 + row * lh;
    const x0 = { l: 0, r: -total }[p.anchor] ?? -total / 2;
    let prefix = '';
    for (const part of unit === 'word' ? line.split(/(?<= )/) : [...line]) {
      const x = textWidth(prefix, p);
      prefix += part;
      if (part.trim()) pieces.push({ text: part.trimEnd(), x: x0 + x, y, w: textWidth(part.trimEnd(), p) });
    }
  });
  return pieces;
}
