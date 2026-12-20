// Fonts and text measurement, shared by the renderer and the layout code.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';

// resvg reloads its fonts for every image, so a frame should name only the files it needs.
// Scanning all system fonts costs hundreds of milliseconds; that is the last resort.
const found = (dir, files) => files.map((f) => join(dir, f)).filter((f) => existsSync(f));
const WIN = join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
const ALL = [
  ...found(WIN, ['segoeui.ttf', 'segoeuib.ttf', 'seguisb.ttf', 'seguibl.ttf', 'ariblk.ttf', 'georgia.ttf', 'georgiab.ttf', 'consola.ttf', 'consolab.ttf',
    'segoeuii.ttf', 'segoeuiz.ttf', 'seguisbi.ttf', 'seguibli.ttf', 'georgiai.ttf', 'georgiaz.ttf', 'consolai.ttf', 'consolaz.ttf']),
  ...found('/System/Library/Fonts', ['Helvetica.ttc', 'Menlo.ttc', 'Supplemental/Arial Black.ttf', 'Supplemental/Georgia.ttf']),
  ...found('/usr/share/fonts/truetype/dejavu', ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'DejaVuSerif.ttf', 'DejaVuSansMono.ttf', 'DejaVuSans-Oblique.ttf', 'DejaVuSansMono-Oblique.ttf', 'DejaVuSerif-Italic.ttf']),
];
const defaults = { defaultFontFamily: process.platform === 'win32' ? 'Segoe UI' : undefined };
export const textFonts = { loadSystemFonts: ALL.length === 0, fontFiles: ALL, ...defaults };

// On Windows the exact file for each family and weight is known. Weights follow CSS matching.
const FACES = [
  [/Segoe UI/, (w, i) => (w <= 500 ? ['segoeui.ttf', 'segoeuii.ttf'] : w === 600 ? ['seguisb.ttf', 'seguisbi.ttf'] : w === 700 ? ['segoeuib.ttf', 'segoeuiz.ttf'] : ['seguibl.ttf', 'seguibli.ttf'])[i]],
  [/Georgia/, (w, i) => (w <= 500 ? ['georgia.ttf', 'georgiai.ttf'] : ['georgiab.ttf', 'georgiaz.ttf'])[i]],
  [/Consolas/, (w, i) => (w <= 500 ? ['consola.ttf', 'consolai.ttf'] : ['consolab.ttf', 'consolaz.ttf'])[i]],
  [/Arial Black/, () => 'ariblk.ttf'],
];
const EXTRA = [
  [/[^\u0000-\u024f\u2000-\u206f\u20ac\u2122]/, ['seguisym.ttf', 'seguiemj.ttf']],
  [/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/, ['msyh.ttc', 'YuGothM.ttc']],
  [/[\u1100-\u11ff\uac00-\ud7af]/, ['malgun.ttf']],
  [/[\u0900-\u0dff]/, ['Nirmala.ttc', 'Nirmala.ttf']],
  [/[\u0370-\u08ff\u10a0-\u10ff\ufb13-\ufefc]/, ['segoeui.ttf', 'segoeuib.ttf']],
  [/[\u0e00-\u0eff\u1780-\u17ff]/, ['LeelawUI.ttf', 'LeelaUIb.ttf']],
  [/[\u1e00-\u1eff\u20a0-\u20ab\u20ad-\u20cf]/, ['segoeui.ttf', 'segoeuib.ttf']],
  // Georgia and Arial Black lack odd hyphens, fractions and more. Last, so it only fills gaps.
  [/[^\u0000-\u017f\u2013\u2014\u2018-\u201e\u2022\u2026\u20ac\u2122]/, ['segoeui.ttf']],
];
const choices = new Map();

/** resvg font options holding only what this SVG uses. */
export function fontsFor(svg) {
  if (!svg.includes('<text')) return { loadSystemFonts: false };
  if (process.platform !== 'win32' || !ALL.length) return textFonts;
  const files = new Set();
  for (const [, family, weight, italic] of svg.matchAll(/font-family="(?:&#39;)?([^"&,]+)[^"]*" font-weight="(\d+)"( font-style="italic")?/g)) {
    const face = FACES.find(([name]) => name.test(family));
    if (face) files.add(face[1](Number(weight), italic ? 1 : 0));
  }
  for (const [chars, extra] of EXTRA) if (chars.test(svg)) extra.forEach((f) => files.add(f));
  // The emoji font is 12 MB, so a star or tick that the symbol font has should not load it.
  if (files.has('seguiemj.ttf')) {
    const [symbols, emoji] = ['seguisym.ttf', 'seguiemj.ttf'].map((f) => charactersIn(join(WIN, f)));
    if (symbols && emoji && !(svg.match(/[^\u0000-\u024f]/gu) ?? []).some((c) => emoji.has(c.codePointAt(0)) && !symbols.has(c.codePointAt(0)) && !INVISIBLE.test(c))) files.delete('seguiemj.ttf');
  }
  const key = [...files].sort().join();
  if (!choices.has(key)) {
    const paths = found(WIN, [...files]);
    choices.set(key, files.size && paths.length ? { loadSystemFonts: false, fontFiles: paths, ...defaults } : textFonts);
  }
  return choices.get(key);
}

// Loading fonts is often most of the cost of a frame, because resvg does it again for every image.
// Text that comes back is therefore turned into outlines once and reused. Rounding in the outline can shift a few edge pixels by an
// invisible amount (at most 18 of 921,600 values in the tests); everything else is identical.
const TEXT = /<text([^>]*)>([^<]*)<\/text>/g, SHAPE = /^(?:x|y|xml:space|font-[a-z]+|text-anchor|letter-spacing)$/;
const outlines = new Map(); // text without its position -> outline, or 1 when seen once, or null when it has to stay text
const placed = new Map(); // text with its position -> finished path

/** Outlines of several texts from one call, so that fonts load once: the path data of each, '' if empty, or null if it is not a plain outline. */
function trace(texts) {
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">${texts.map((t, i) => t.replace('<text', `<text id="t${i}"`)).join('')}</svg>`;
  const made = new Resvg(source, { font: fontsFor(source) }).toString(), PATH = /<path fill="#ffffff" stroke="none" d="([^"]*)"\/>/g;
  return texts.map((_, i) => {
    const body = made.includes(`<g id="t${i}"/>`) ? '' : new RegExp(`<g id="t${i}">([^]*?)</g>`).exec(made)?.[1];
    return body !== undefined && !body.replace(PATH, '').trim() ? [...body.matchAll(PATH)].map((m) => m[1]).join('') : null;
  });
}

/** Path data as a list, or null if it holds anything that cannot simply be moved and scaled. */
const readPath = (d) => (d === null || /[^MLQCZ\d\s.e-]/.test(d) ? null : d.match(/[MLQCZ]|-?[\d.]+(?:e-?\d+)?/g) ?? []);
/** Add a path to out, scaled by k and moved. Few decimals would tip edges that lie exactly between two pixels. */
function movePath(out, path, k, x, y) {
  let odd = false;
  for (const v of path) if (v >= 'A') out.push(v); else { out.push(Math.round((Number(v) * k + (odd ? y : x)) * 1e6) / 1e6); odd = !odd; }
  return out;
}
const asPath = (out) => (out.length ? `<path d="${out.join(' ')}"/>` : '');

// A counter shows a new text in every frame, and loading fonts for each was most of its cost. Digits are
// always the same shapes though, so a text with numbers is put together from its digits and the stretches between them.
const NUMBERS = /^(?=.*\d)[\x20-\x7e\u00a0-\u00ac\u00ae-\u017f\u2013\u2014\u2018-\u201e\u2022\u2026\u20ac\u2122]*$/;
const DIGITS = [...'0123456789'], digitShapes = new Map();
const partsOf = (text) => text.match(/\d|\D+/g);

/** Where each part of a text with numbers starts, at 100px, and the width of them all. Neighbours are measured in pairs, for their kerning. */
function placeParts(parts, attrs) {
  const joints = parts.slice(1).map((next, i) => [parts[i].at(-1), next[0]]), need = new Set(['|', ...parts.map((t) => `${t}|`), ...joints.flatMap(([a, b]) => [`${a}|`, `${b}|`, `${a}${b}|`])]);
  if (cache.size > 5000) cache.clear();
  let missing = [...need].filter((t) => !cache.has(`${attrs}|${t}`));
  if (missing.length) {
    if (missing.some((t) => /^\d+\|$/.test(t))) missing = [...new Set([...missing, ...DIGITS.flatMap((a) => [`${a}|`, ...DIGITS.map((b) => `${a}${b}|`)])])];
    // The bar is always the last thing on the right.
    trace(missing.map((t) => `<text xml:space="preserve" font-size="100"${attrs} fill="#fff">${esc(t)}</text>`)).forEach((d, i) => {
      const xs = (d?.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).filter((_, k) => k % 2 === 0);
      if (xs.length) cache.set(`${attrs}|${missing[i]}`, xs.reduce((m, x) => Math.max(m, Number(x)), -Infinity));
    });
  }
  const bar = rightEdge('|', attrs), advance = (t) => rightEdge(`${t}|`, attrs) - bar, starts = [0];
  parts.forEach((t, i) => { const [a, b] = joints[i] ?? []; starts.push(starts[i] + advance(t) + (a === undefined ? 0 : advance(a + b) - advance(a) - advance(b))); });
  return starts;
}

/** The outline of a text element holding numbers, or undefined if it has to stay text. */
function outlineNumbers(attrs, text) {
  const plain = text.replace(/&#(\d+);/g, (_, c) => String.fromCodePoint(c)), face = / font-family="[^"]*" font-weight="\d+"(?: font-style="italic")?/.exec(attrs)?.[0];
  if (!face || !NUMBERS.test(plain)) return undefined;
  const get = (name) => new RegExp(` ${name}="([^"]*)"`).exec(attrs)?.[1], size = Number(get('font-size')), gap = Number(get('letter-spacing') ?? 0), parts = partsOf(plain);
  const missing = [...new Set(parts)].filter((t) => !digitShapes.has(`${face}|${t}`));
  if (missing.length) {
    if (digitShapes.size > 3000) { digitShapes.clear(); return outlineNumbers(attrs, text); }
    trace(missing.map((t) => `<text xml:space="preserve" x="0" y="0" font-size="100"${gap ? ` letter-spacing="0"` : ''}${face} fill="#fff">${esc(t)}</text>`)).forEach((d, i) => {
      digitShapes.set(`${face}|${missing[i]}`, readPath(missing[i].trim() ? d : ''));
    });
  }
  const shapes = parts.map((t) => digitShapes.get(`${face}|${t}`));
  // Inside a stretch, letter spacing would have to move every letter, so those are drawn as text.
  if (!(size > 0) || shapes.includes(null) || (gap && parts.some((t) => t.length > 1))) return undefined;
  const starts = placeParts(parts, face), k = size / 100;
  // resvg leaves out a character when negative spacing is wider than it.
  if (gap < 0 && parts.some((_, i) => (starts[i + 1] - starts[i]) * k + gap < 0.5)) return undefined;
  const width = starts.at(-1) * k + gap * (parts.length - 1);
  const x0 = Number(get('x') ?? 0) - ({ middle: width / 2, end: width }[get('text-anchor')] ?? 0), y0 = Number(get('y') ?? 0), out = [];
  shapes.forEach((shape, i) => movePath(out, shape, k, x0 + starts[i] * k + gap * i, y0));
  return asPath(out);
}

/** Replace text seen before with its outline, and numbers at once. Other text that changes every frame is left alone, as converting it would not pay. */
export function outlineText(svg) {
  if (!svg.includes('<text')) return svg;
  if (outlines.size > 3000) outlines.clear();
  if (placed.size > 500) placed.clear();
  const wanted = new Set(), parts = new Map();
  for (const [whole, attrs, text] of svg.matchAll(TEXT)) {
    if (parts.has(whole)) continue;
    const all = attrs.match(/[\w:-]+="[^"]*"/g) ?? [], isShape = (a) => SHAPE.test(a.slice(0, a.indexOf('=')));
    // Without its position, because a word beside a counter moves as the number gets wider.
    const shapeOf = all.filter(isShape), key = `<text ${shapeOf.filter((a) => !/^[xy]=/.test(a)).join(' ')} fill="#fff">${text}</text>`, full = `${shapeOf.join(' ')}>${text}`;
    const part = { key, full, rest: all.filter((a) => !isShape(a)).join(' '), at: ['x', 'y'].map((n) => Number(new RegExp(` ${n}="([^"]*)"`).exec(attrs)?.[1] ?? 0)) };
    parts.set(whole, part);
    if (placed.has(full)) continue;
    const number = /\d/.test(text) ? outlineNumbers(attrs, text) : undefined;
    if (number !== undefined) { placed.set(full, number); continue; }
    const known = outlines.get(key);
    if (known === undefined) outlines.set(key, 1); else if (known === 1) wanted.add(key);
  }
  if (wanted.size) {
    // Only plain outlines are reused. Anything else, such as a picture glyph, stays as text.
    const keys = [...wanted];
    trace(keys).forEach((d, i) => outlines.set(keys[i], readPath(d)));
  }
  return svg.replace(TEXT, (whole) => {
    const part = parts.get(whole);
    if (!part) return whole;
    let shape = placed.get(part.full);
    if (shape === undefined && Array.isArray(outlines.get(part.key))) placed.set(part.full, (shape = asPath(movePath([], outlines.get(part.key), 1, ...part.at))));
    return shape !== undefined ? `<g ${part.rest}>${shape}</g>` : whole;
  });
}

export const FONTS = {
  sans: "'Segoe UI', 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif",
  serif: "Georgia, 'Times New Roman', 'DejaVu Serif', serif",
  mono: "Consolas, Menlo, 'DejaVu Sans Mono', monospace",
  // resvg registers ariblk.ttf under the family "Arial", so both names are needed.
  display: "'Arial Black', Arial, Impact, 'DejaVu Sans', sans-serif",
};
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const fontAttrs = (p) => ` font-family="${esc(Object.hasOwn(FONTS, p.font ?? 'sans') ? FONTS[p.font ?? 'sans'] : p.font)}" font-weight="${Math.round(p.weight / 100) * 100}"${p.italic ? ' font-style="italic"' : ''}`;

/** The characters in a font file, from its cmap table. */
function readCharacters(b) {
  const out = new Set(), u16 = (i) => b.readUInt16BE(i), u32 = (i) => b.readUInt32BE(i);
  let at = 0;
  for (let i = 0, p = 12; i < u16(4); i++, p += 16) if (b.toString('latin1', p, p + 4) === 'cmap') at = u32(p + 8);
  for (let i = 0; i < u16(at + 2); i++) {
    const platform = u16(at + 4 + 8 * i), encoding = u16(at + 6 + 8 * i), t = at + u32(at + 8 + 8 * i);
    if (platform !== 0 && !(platform === 3 && (encoding === 1 || encoding === 10))) continue;
    if (u16(t) === 12) {
      for (let g = 0, p = t + 16; g < u32(t + 12); g++, p += 12) for (let c = u32(p); c <= u32(p + 4); c++) if (u32(p + 8) + c - u32(p)) out.add(c);
    } else if (u16(t) === 4) {
      const n = u16(t + 6);
      for (let s = 0; s < n; s += 2) {
        const start = u16(t + 16 + n + s), delta = u16(t + 16 + 2 * n + s), slot = t + 16 + 3 * n + s, offset = u16(slot);
        for (let c = start; c <= u16(t + 14 + s) && c < 0xffff; c++) { const g = offset ? u16(slot + offset + 2 * (c - start)) : c; if ((offset ? g : 1) && (g + delta) & 0xffff) out.add(c); }
      }
    }
  }
  return out;
}
const characters = new Map();
function charactersIn(file) {
  if (!characters.has(file)) { let set; try { set = readCharacters(readFileSync(file)); } catch { /* drawn the old way */ } characters.set(file, set); }
  return characters.get(file);
}
/** What the face chosen by p contains, or undefined where its file is not known. */
function charactersOf(p) {
  if (process.platform !== 'win32') return undefined;
  const family = FONTS[p.font ?? 'sans'] ?? '', face = FACES.find(([name]) => name.test(family)), file = face && join(WIN, face[1](Math.round(p.weight / 100) * 100, p.italic ? 1 : 0));
  return file && charactersIn(file);
}

/** The sans face that goes with p. Arial Black has one weight, which looks like 900 elsewhere. */
const asSans = (p) => ({ ...p, font: 'sans', weight: p.font === 'display' ? 900 : p.weight });
const suited = new Map();
/**
 * Georgia and Arial Black lack many accented letters, Vietnamese ones for example. Borrowing single letters
 * from another font spoils the words, so a text whose letters are not all there is set in sans as a whole.
 */
export function suitFont(text, p) {
  if ((p.font ?? 'sans') === 'sans' || /^[\x00-\x7e]*$/.test(text)) return p;
  const key = `${fontAttrs(p)}|${text}`;
  if (!suited.has(key)) {
    const mine = charactersOf(p), plain = charactersOf(asSans(p)), letters = String(text).normalize('NFC').match(/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/gu) ?? [];
    if (suited.size > 2000) suited.clear();
    suited.set(key, !!mine && !!plain && letters.some((c) => !mine.has(c.codePointAt(0)) && plain.has(c.codePointAt(0))));
  }
  return suited.get(key) ? asSans(p) : p;
}

const runCache = new Map(), INVISIBLE = /^[\u200b-\u200d\ufe0e\ufe0f]$/;
/**
 * Split a line where its font lacks characters. Drawn in one go, a single star or emoji can make resvg
 * switch the whole line to another font, so a bold title would lose its weight.
 */
export function textRuns(text, p) {
  const own = fontAttrs(p);
  if (/^[\x00-\x7e]*$/.test(text) || joinedScript(text)) return [{ text, attrs: own }];
  const key = `${own}|${text}`;
  let runs = runCache.get(key);
  if (!runs) {
    const mine = charactersOf(p), others = [asSans(p), { ...asSans(p), weight: 700 }]; // the 900 weight lacks a few that 700 has
    const has = (set, g) => [...g].every((c) => set?.has(c.codePointAt(0)) || INVISIBLE.test(c));
    runs = [];
    for (const { segment: g } of mine ? graphemes.segment(text) : [{ segment: text }]) {
      const last = runs.at(-1), lent = !mine || has(mine, g) ? undefined : others.find((q) => has(charactersOf(q), g)), attrs = lent ? fontAttrs(lent) : own, other = !!mine && !has(mine, g);
      if (last && ((last.attrs === attrs && last.other === other) || !g.trim())) last.text += g; else runs.push({ text: g, attrs, other });
    }
    if (runCache.size > 2000) runCache.clear();
    runCache.set(key, runs);
  }
  return runs;
}

// Measured at 100px and scaled. The main thread measures once and hands this table to the workers.
let cache = new Map();
export const exportMeasures = () => [...cache];
export const importMeasures = (entries) => { cache = new Map(entries); };

function rightEdge(text, attrs) {
  const key = `${attrs}|${text}`;
  let v = cache.get(key);
  if (v === undefined) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><text xml:space="preserve" font-size="100"${attrs}>${esc(text)}</text></svg>`;
    const b = new Resvg(svg, { font: fontsFor(svg) }).getBBox();
    v = b ? b.x + b.width : 0;
    if (cache.size > 5000) cache.clear();
    cache.set(key, v);
  }
  return v;
}

/** Advance width in pixels. The trailing bar makes spaces and side bearings count. */
export function textWidth(text, p) {
  if (!text) return 0;
  const at100 = textRuns(text, p).reduce((sum, r) => sum + (NUMBERS.test(r.text) ? placeParts(partsOf(r.text), r.attrs).at(-1) : rightEdge(`${r.text}|`, r.attrs) - rightEdge('|', r.attrs)), 0);
  // Spacing follows every visible character; a family emoji is one, though it is made of several.
  const count = !p.ls || /^[\x00-\x7e]*$/.test(text) ? text.length : [...graphemes.segment(text)].length;
  return (at100 * p.size) / 100 + count * p.ls;
}

// Japanese, Chinese, Thai, Lao and Khmer are written without spaces, so their words have to be found.
const NO_SPACES = /[\u0e00-\u0eff\u1780-\u17ff\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/, OPENING = /[([{「『（〈《【“‘]$/;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
/** The places a line may break, as [space before, word]. Punctuation stays with the word it belongs to. */
function breakable(para) {
  if (!NO_SPACES.test(para)) return para.split(' ').map((word, i) => [i ? ' ' : '', word]);
  const out = [];
  let gap = '', open = false;
  for (const { segment, isWordLike } of segmenter.segment(para)) {
    if (!segment.trim()) { gap += segment; continue; }
    if (out.length && !gap && (open || (!isWordLike && !OPENING.test(segment)))) out.at(-1)[1] += segment; else out.push([gap, segment]);
    gap = ''; open = OPENING.test(segment);
  }
  return out.length ? out : [['', para]];
}

/** Break text so no line is wider than p.wrap; a single long word is left whole. */
export function wrapText(text, p) {
  if (!p.wrap) return String(text).split('\n');
  return String(text).split('\n').flatMap((para) => {
    const lines = [];
    let line = '';
    for (const [gap, word] of breakable(para)) {
      const next = line ? line + gap + word : word;
      if (line && textWidth(next, p) > p.wrap) { lines.push(line); line = word; } else line = next;
    }
    return [...lines, line];
  });
}

// Letters of these scripts join or run right to left, so they cannot be placed one by one.
export const joinedScript = (text) => /[\u0590-\u08ff\u0900-\u0dff\ufb1d-\ufdff\ufe70-\ufefc]/.test(text); // not \ufe0f, which only asks for the emoji form of a sign
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** Place each character or word of a block relative to its (x, y) origin. */
export function layoutPieces(text, p, unit) {
  const lines = wrapText(text, p), lh = p.size * 1.15, pieces = [];
  lines.forEach((line, row) => {
    const total = textWidth(line, p) - p.ls, y = p.size * 0.35 - ((lines.length - 1) * lh) / 2 + row * lh;
    const x0 = { l: 0, r: -total }[p.anchor] ?? -total / 2;
    let prefix = '';
    for (const part of unit === 'word' ? (NO_SPACES.test(line) ? breakable(line).map(([, word], i, all) => word + (all[i + 1]?.[0] ?? '')) : line.split(/(?<= )/)) : Array.from(graphemes.segment(line), (g) => g.segment)) {
      prefix += part;
      const x = textWidth(prefix, p) - textWidth(part, p); // not the width of what is before it: "To" moves the o closer
      if (part.trim()) pieces.push({ text: part.trimEnd(), x: x0 + x, y, w: textWidth(part.trimEnd(), p) });
    }
  });
  return pieces;
}
