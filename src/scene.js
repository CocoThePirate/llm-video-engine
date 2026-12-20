// Scene compiler: validates the compact JSON spec and turns any time t into an SVG string.
import { makeTrack, paintParts, parseColor, toHex, EASES } from './tween.js';
import { NAMED } from './colors.js';
import { area, edgeDistance, encloses, parsePath, pathLength, pointAt, toD } from './path.js';
import { esc, FONTS, joinedScript, layoutPieces, suitFont, textRuns, textWidth, wrapText } from './fonts.js';
import { applyPresets, parsePreset } from './presets.js';
import { parseFall, parseFly, planFall, planFly } from './physics.js';
import { checkAudio } from './audio.js';

export const COMMON = ['id', 't', 'k', 'x', 'y', 's', 'sx', 'sy', 'rot', 'skew', 'px', 'py', 'o', 'fill', 'stroke', 'sw', 'dash', 'cap', 'trim', 'blur', 'shadow', 'glow', 'osc', 'at', 'loop', 'show', 'depth', 'in', 'out', 'fall', 'fly', 'rep', 'along', 'p', 'turn', 'spin', 'trail', 'clip'];
export const TYPES = {
  circle: ['r'],
  ellipse: ['w', 'h'],
  rect: ['w', 'h', 'cr', 'base', 'left'],
  path: ['d', 'arrow'],
  line: ['pts', 'closed', 'arrow'],
  text: ['text', 'size', 'font', 'weight', 'anchor', 'ls', 'italic', 'wrap', 'split', 'stagger', 'n', 'box'],
  group: ['el'],
  use: ['ref'],
};
const REQUIRED = { circle: ['r'], ellipse: ['w', 'h'], rect: ['w', 'h'], path: ['d'], line: ['pts'], text: ['text'], group: ['el'], use: ['ref'] };
const NOT_KEYABLE = new Set(['id', 't', 'k', 'el', 'ref', 'osc', 'at', 'loop', 'show', 'font', 'anchor', 'cap', 'closed', 'fall', 'fly', 'rep', 'along', 'turn', 'trail', 'in', 'out', 'wrap', 'split', 'stagger', 'box']);
const DEFAULTS = { x: 0, y: 0, s: 1, sx: 1, sy: 1, rot: 0, skew: 0, px: 0, py: 0, o: 1, sw: 4, trim: 1, blur: 0, depth: 1, cr: 0, size: 48, weight: 400, ls: 0 };
const NUMERIC = new Set([...Object.keys(DEFAULTS), 'r', 'w', 'h', 'at', 'loop', 'wrap', 'stagger', 'p', 'n', 'f', 'spin', 'base', 'left', 'trail', 'arrow']);
const TOP = ['scenes', 'size', 'fps', 'dur', 'bg', 'defs', 'el', 'cam', 'audio', 'title', 'mblur'];
// `work` is all pixels of the video: two minutes of 4K at 120 fps, which still ends well before the time limit.
export const LIMITS = { dur: 300, pixels: 3840 * 2160, fps: 120, shapes: 5000, work: 3840 * 2160 * 120 * 120 };

// Far beyond anything useful, and well inside what the renderer survives: it crashes on huge shapes.
const MOST = { s: 1000, sx: 1000, sy: 1000, blur: 500, skew: 85, n: 1e15, arrow: 1000 }, FAR = 100_000, MOST_BLUR = 500;
const badNumber = (p, v) => {
  if (!Number.isFinite(v)) return 'must be a number';
  const most = MOST[p] ?? FAR;
  return Math.abs(v) > most ? `must be between ${-most} and ${most}` : undefined;
};
const tooFar = (subs) => subs.some((s) => [s.start, ...s.segs].some((q) => q.some((v) => Math.abs(v) > FAR)));

const num = (n) => String(Math.round(n * 1000) / 1000);

export class SceneError extends Error {
  constructor(found) {
    const problems = [...new Set(found)];
    super(`Scene has ${problems.length} problem(s):\n- ${problems.slice(0, 12).join('\n- ')}`);
    this.problems = problems;
  }
}

// What other formats call these properties.
const ALSO = { mask: 'clip', clipPath: 'clip', 'clip-path': 'clip', overflow: 'clip', opacity: 'o', alpha: 'o', color: 'fill', colour: 'fill', background: 'fill', fontSize: 'size', 'font-size': 'size', fontWeight: 'weight', fontFamily: 'font', align: 'anchor', textAlign: 'anchor', letterSpacing: 'ls', content: 'text', strokeWidth: 'sw', strokeLinecap: 'cap', 'stroke-linecap': 'cap', linecap: 'cap', 'stroke-width': 'sw', width: 'w', height: 'h', radius: 'r', rx: 'cr', cornerRadius: 'cr', borderRadius: 'cr', scale: 's', zoom: 's', scaleX: 'sx', scaleY: 'sy', rotation: 'rot', rotate: 'rot', angle: 'rot', children: 'el', elements: 'el', items: 'el', points: 'pts', path: 'd', delay: 'at', start: 'at', visible: 'show', href: 'ref', name: 'id', keyframes: 'k', padding: 'box', pad: 'box', arrowhead: 'arrow', head: 'arrow', markerEnd: 'arrow', ease: 'e', easing: 'e', duration: 'dur', cx: 'x', cy: 'y' };
function nearest(word, options) {
  if (Object.hasOwn(ALSO, word) && [...options].includes(ALSO[word])) return ` (did you mean "${ALSO[word]}"?)`;
  const dist = (a, b) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0]; row[0] = i;
      for (let j = 1; j <= b.length; j++) { const tmp = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; }
    }
    return row[b.length];
  };
  const best = [...options].map((o) => [dist(word, o), o]).sort((a, b) => a[0] - b[0])[0];
  const letters = (s) => [...s].sort().join(''), swapped = word.length > 2 && [...options].find((o) => letters(o) === letters(word));
  if (swapped && !(best?.[0] <= 1)) return ` (did you mean "${swapped}"?)`;
  return best && best[0] <= Math.min(2, Math.max(1, (word.length - 1) >> 1)) ? ` (did you mean "${best[1]}"?)` : '';
}

const isColor = (c) => parseColor(c) !== null;
/** "24 16 #fff": the padding, corner radius and fill of the box behind a text. */
function labelOf(v) {
  const [, pad, radius, fill] = /^\s*(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\S.*?)\s*$/.exec(typeof v === 'string' ? v : '') ?? [];
  return fill && Number(pad) <= 1000 && Number(radius) <= 1000 && !badValue('fill', fill) ? { pad: Number(pad), cr: Number(radius), fill } : undefined;
}
// The renderer draws names it does not know as black, so it only ever sees hex.
const ink = (c) => { const v = String(c).trim(), rgba = parseColor(v); return /^#/.test(v) || !rgba ? esc(v) : toHex(rgba); };
const numbers = (v, min) => Array.isArray(v) && v.length >= min && v.every(Number.isFinite);

/** Why a value will not work for a property, or undefined when it is fine. */
function badValue(p, v) {
  if (p === 'fill' || p === 'stroke') {
    const [kind, ...rest] = typeof v === 'string' ? paintParts(v) : [''];
    if (kind === 'lin' && rest.length >= 3 && Number.isFinite(Number(rest[0])) && rest.slice(1).every(isColor)) return undefined;
    if (kind === 'rad' && rest.length >= 2 && rest.every(isColor)) return undefined;
    if (!rest.length && kind !== 'lin' && kind !== 'rad' && isColor(kind)) return undefined;
    const wrong = [kind, ...rest].find((c) => /^[a-z]{3,}$/i.test(c) && !['lin', 'rad'].includes(c) && !isColor(c));
    return `must be a colour such as "#f80", "lin 90 #f80 #08f" or "rad #fff #08f"${wrong ? nearest(wrong.toLowerCase(), Object.keys(NAMED)) : ''}`;
  }
  if (p === 'pts') return Array.isArray(v) && v.length >= 2 && v.every((q) => numbers(q, 2) && q.every((c) => Math.abs(c) <= FAR)) ? undefined : `must be at least two [x,y] points, each within ${FAR} of 0`;
  if (p === 'show') return numbers(v, 1) ? undefined : 'must be [from, to] in seconds';
  if (p === 'dash') return numbers(v, 1) || (typeof v === 'string' && numbers(v.trim().split(/[\s,]+/).map(Number), 1)) ? undefined : 'must be lengths such as "12 8"';
  if (p === 'glow' || p === 'shadow') {
    const parts = typeof v === 'string' || typeof v === 'number' ? paintParts(v) : [], n = p === 'glow' ? 1 : 3;
    return parts.length >= n && parts.length <= n + 1 && parts.slice(0, n).every((q) => Math.abs(Number(q)) <= MOST_BLUR) && (parts.length === n || isColor(parts[n])) ? undefined : `must look like ${p === 'glow' ? '"30 #ffd98a"' : '"4 6 10 #0008"'}`;
  }
  if (p === 'box') return labelOf(v) ? undefined : 'must be padding, corner radius and colour, such as "24 16 #fff"';
  if (p === 'text') return ['string', 'number'].includes(typeof v) ? undefined : 'must be a string';
  if (p === 'font') return Object.hasOwn(FONTS, v) ? undefined : `must be ${Object.keys(FONTS).join(', ')}`;
  if (p === 'cap') return ['round', 'flat'].includes(v) ? undefined : 'must be round or flat';
  if (p === 'anchor') return ['l', 'c', 'r'].includes(v) ? undefined : 'must be l, c or r';
  if (['d', 'clip', 'along', 'ref', 'id', 'in', 'out', 'split'].includes(p)) return typeof v === 'string' ? undefined : 'must be a string';
  return undefined;
}

function checkOsc(osc, where, problems) {
  const list = Object.entries(osc ?? {});
  for (const [p, o] of list) if (!NUMERIC.has(p) || !numbers(o, 2) || !(o[1] > 0) || badNumber(p, o[0])) problems.push(`${where}.osc.${p} must be [amplitude, period, phase?, from?, to?] on a numeric property`);
  return list;
}

/** Turn base props plus a `k` map of time -> changed props into one track per property. */
function buildTracks(base, k, where, problems, allowed) {
  const tracks = {}, lists = {};
  if (k !== undefined && (typeof k !== 'object' || k === null || Array.isArray(k))) {
    problems.push(`${where}.k must be an object of time -> changes, e.g. {"0":{"x":0},"1.5":{"x":400}}`);
    k = {};
  }
  const times = Object.keys(k || {}).map((s) => [Number(s), s]).sort((a, b) => a[0] - b[0]);
  for (const [t, raw] of times) {
    if (!Number.isFinite(t) || t < 0) { problems.push(`${where}.k["${raw}"]: key must be a time in seconds`); continue; }
    const { e, ...changes } = k[raw] || {};
    if (e !== undefined && !Object.hasOwn(EASES, e)) problems.push(`${where}.k["${raw}"].e: unknown ease "${e}"; use ${Object.keys(EASES).join(', ')}`);
    for (const [p, v] of Object.entries(changes)) {
      if (!allowed.has(p)) { problems.push(`${where}.k["${raw}"]: unknown property "${p}"${nearest(p, [...allowed, 'e'])}`); continue; }
      if (NOT_KEYABLE.has(p)) { problems.push(`${where}.k["${raw}"]: "${p}" cannot be animated`); continue; }
      if (NUMERIC.has(p) && badNumber(p, v)) { problems.push(`${where}.k["${raw}"].${p} ${badNumber(p, v)}`); continue; }
      const why = badValue(p, v);
      if (why) { problems.push(`${where}.k["${raw}"].${p} ${why}`); continue; }
      (lists[p] ||= []).push({ t, v: p === 'text' ? String(v) : v, e: Object.hasOwn(EASES, e ?? '') ? e : undefined });
    }
  }
  for (const [p, list] of Object.entries(lists)) {
    // A static value the author wrote is an implicit key at 0, so {x:100, k:{1:{x:500}}} moves
    // from 100 to 500. Without one, the first key's value holds from the start: an element keyed
    // {"3":{"o":0},"3.4":{"o":1}} must stay hidden until 3s, not fade out from the default of 1.
    if (list[0].t > 0 && base[p] !== undefined) list.unshift({ t: 0, v: p === 'text' ? String(base[p]) : base[p] });
    tracks[p] = makeTrack(p, list);
  }
  return tracks;
}

function compileElement(spec, where, ctx) {
  const { problems } = ctx;
  if (!spec || typeof spec !== 'object') { problems.push(`${where} must be an object`); return null; }
  const type = spec.t;
  if (!Object.hasOwn(TYPES, type ?? '')) { problems.push(`${where}: ${type === undefined ? 'needs a type "t"' : `unknown type t:"${type}"`}; use ${Object.keys(TYPES).join(', ')}`); return null; }
  const name = spec.id ? `${where}(${spec.id})` : where;
  const allowed = new Set([...COMMON, ...TYPES[type]]);
  for (const [p, v] of Object.entries(spec)) {
    if (!allowed.has(p)) problems.push(`${name}: unknown property "${p}" for ${type}${nearest(p, allowed)}`);
    else if (NUMERIC.has(p) && badNumber(p, v)) problems.push(`${name}.${p} ${badNumber(p, v)}`);
    else if (badValue(p, v)) problems.push(`${name}.${p} ${badValue(p, v)}`);
  }
  for (const p of REQUIRED[type]) if (spec[p] === undefined && !Object.values(spec.k || {}).some((c) => c?.[p] !== undefined)) problems.push(`${name}: ${type} needs "${p}"`);
  const tracks = buildTracks(spec, spec.k, name, problems, allowed);
  for (const key of type === 'path' ? ['d', 'clip'] : ['clip']) {
    for (const d of [spec[key], ...Object.values(spec.k || {}).map((c) => c?.[key])]) {
      if (d === undefined) continue;
      try { if (tooFar(parsePath(String(d)))) problems.push(`${name}.${key}: numbers must be within ${FAR} of 0`); } catch (err) { problems.push(`${name}.${key}: ${err.message}`); }
    }
  }
  if (spec.along !== undefined) try { pointAt(String(spec.along), 0); if (tooFar(parsePath(String(spec.along)))) problems.push(`${name}.along: numbers must be within ${FAR} of 0`); } catch (err) { problems.push(`${name}.along: ${err.message}`); }
  const node = { type, spec, tracks, osc: checkOsc(spec.osc, name, problems), where, weight: 1 };
  if (spec.in !== undefined) node.enter = parsePreset(spec.in, `${name}.in`, problems);
  if (spec.out !== undefined) node.exit = parsePreset(spec.out, `${name}.out`, problems);
  if (spec.split !== undefined && !['char', 'word'].includes(spec.split)) problems.push(`${name}.split must be "char" or "word"`);
  const unit = spec.split ?? (node.enter?.name === 'type' ? 'char' : undefined);
  const called = spec.id ? `"${spec.id}"` : where, text = typeof spec.text === 'number' ? String(spec.text) : spec.text;
  if (unit && (type !== 'text' || COUNTER.test(text) || tracks.text)) ctx.notes.push(`${called} uses ${spec.split ? '"split"' : '"type"'}, which only works on text elements with fixed text; it appears all at once`);
  if (type === 'text' && unit && typeof text === 'string' && !COUNTER.test(text) && !joinedScript(text) && !tracks.text) {
    node.size0 = (tracks.size ? tracks.size(0) : spec.size ?? DEFAULTS.size) || 100; // laid out once, then scaled, so not at 0
    node.pieces = layoutPieces(text, suitFont(text, { ...DEFAULTS, ...spec, size: node.size0 }), unit);
    // Typing spreads the characters over the preset's duration; other presets overlap.
    node.stagger = spec.stagger ?? (node.enter?.name === 'type' ? node.enter.length / Math.max(1, node.pieces.length) : unit === 'char' ? 0.03 : 0.1);
  }
  // One late key and no starting value: the value holds from the start, so nothing moves. A rocket stage lay on its side that way.
  for (const p of Object.keys(tracks)) {
    const keys = Object.entries(spec.k).filter(([, c]) => c?.[p] !== undefined), [[time, only]] = keys, v = only[p];
    if (spec[p] !== undefined || keys.length > 1 || !(Number(time) > 0) || ctx.oneKey.has(`${where} ${p}`)) continue;
    // Keyed to 1 without a start, a line was meant to be drawn and a shape to fade in. Other usual values do no harm.
    const hidden = v === 1 && ((p === 'trim' && node.enter?.name !== 'draw') || (p === 'o' && !node.enter));
    if (v === DEFAULTS[p] && !hidden) continue;
    ctx.oneKey.add(`${where} ${p}`); // once for all copies
    const note = `${called} has "${p}" in one key only (${Number(time)}s) and no starting value, so it is ${typeof v === 'object' || String(v).length > 24 ? 'the same' : v} all the time; ${DEFAULTS[p] === undefined ? `set the "${p}" it starts with` : `set what it starts with, e.g. "${p}":${hidden ? 0 : DEFAULTS[p]}`}`;
    ctx.notes.push(note);
  }
  // A piano key that is pressed at 7s and back at 7.3s sank for seven seconds, because its starting value counts as a key at 0.
  for (const p of spec.loop > 0 || problems.length ? [] : Object.keys(tracks)) { // a shape with a mistake in it cannot be blended
    const keys = Object.entries(spec.k).filter(([, c]) => c?.[p] !== undefined).map(([time, c]) => [Number(time), c[p], c.e]).sort((a, b) => a[0] - b[0]);
    if (spec[p] !== undefined && keys[0]?.[0] > 0) keys.unshift([0, spec[p]]);
    if (keys.length < 3 || keys[0][0] !== 0 || ctx.oneKey.has(`${where} slow`)) continue;
    const [[, from], [there, v, e], [back, again]] = keys, same = (a, b) => String(a) === String(b);
    if (same(tracks[p](there / 2), from)) continue; // words, for one, change at their key and not on the way
    if (there < 1 || back - there > Math.min(1, there / 4) || same(from, v) || !same(from, again) || ['hold', 'in', 'in3'].includes(e)) continue;
    ctx.oneKey.add(`${where} slow`);
    // All the keys of a piano are one mistake, so they share one note.
    const slow = (ctx.slow ??= { at: ctx.notes.push('') - 1, names: [], first: `"${p}" slowly from 0 to ${num(there)}s and is back at ${num(back)}s`, fix: `"${num(Math.max(there / 2, there - 0.2))}":{"${p}":${JSON.stringify(from)}}` });
    slow.names.push(called); const more = slow.names.slice(1);
    ctx.notes[slow.at] = `${slow.names[0]} changes ${slow.first}${more.length ? ` (so ${more.length > 1 ? 'do' : 'does'} ${more.slice(0, 5).join(', ')}${more.length > 5 ? ` and ${more.length - 5} more` : ''})` : ''}; if it should wait first, repeat the starting value shortly before, e.g. ${slow.fix}`;
  }
  if ([node.enter, node.exit].some((q) => q?.name === 'draw') && type !== 'line' && (['text', 'group', 'use'].includes(type) || (spec.stroke === undefined && !tracks.stroke && !(ctx.stroked && spec.fill === undefined)))) {
    ctx.notes.push(`${spec.id ? `"${spec.id}"` : where} uses "draw", which only works on lines and on shapes with a stroke`);
  }
  if ((spec.arrow > 0 || tracks.arrow) && ((type === 'line' && (spec.closed || (spec.fill !== undefined && spec.stroke === undefined && spec.pts?.length > 2))) || (type === 'path' && ((spec.stroke === undefined && !tracks.stroke && !ctx.stroked) || (typeof spec.d === 'string' && !tracks.d && parsePath(spec.d).at(-1)?.closed))))) {
    ctx.notes.push(`${spec.id ? `"${spec.id}"` : where} uses "arrow", which only works on lines and paths with a stroke that are open at the end`);
  }
  if ((spec.depth !== undefined || tracks.depth) && (where.replace(/^scenes\[\d+\]\.el/, 'el').includes('.el[') || where.startsWith('defs.'))) {
    ctx.notes.push(`${spec.id ? `"${spec.id}"` : where} has "depth", which only works on top-level elements; set it on the outermost group`);
  }
  const outer = ctx.stroked;
  ctx.stroked ||= type === 'group' && (spec.stroke !== undefined || !!tracks.stroke);
  if (type === 'group') node.children = compileList(spec.el, `${name}.el`, ctx);
  ctx.stroked = outer;
  if (type === 'use') {
    if (!Object.hasOwn(ctx.defs, spec.ref ?? '')) problems.push(`${name}: no def named "${spec.ref}"`);
    else node.children = ctx.resolveDef(spec.ref, name);
  }
  if (node.children) node.weight = weigh(node.children);
  const uses = (p) => spec[p] !== undefined || !!tracks[p] || node.osc.some(([o]) => o === p);
  // Reading an element's size needs valid values throughout, and a sane number of shapes.
  const ready = !problems.length && node.weight <= LIMITS.shapes;
  if (spec.trail < 0 || spec.trail > 2) problems.push(`${name}.trail is the length of its tail in seconds, 0 to 2, e.g. 0.2`);
  node.trail = spec.trail;
  node.holds = Object.entries(spec.k ?? {}).filter(([, key]) => key?.e === 'hold').map(([time]) => Number(time)).filter(Number.isFinite);
  // Only what is there when it first lands can touch the floor. Near the end of the video a puff of dust is still a puff, so at least 3 seconds count.
  const bodyAt = (t) => {
    const spread = (from, to, n) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1)), lasts = where.startsWith('defs.') ? ctx.longest ?? ctx.dur : ctx.dur, end = Math.min(Math.max(lasts - (Number(spec.at) || 0), t + 3), spec.loop > 0 ? spec.loop : Infinity);
    return bodyOf(spread(0, Math.max(0.05, t), 13), spread(t, Math.max(t + (spec.loop > 0 ? 0.05 : 0.5), end), 24));
  };
  if (spec.fly !== undefined) {
    node.fly = parseFly(spec.fly, name, problems);
    node.trail ??= node.fly?.trail;
    if (spec.fall !== undefined || spec.along !== undefined) problems.push(`${name}: use only one of fly, fall and along`);
    if (node.fly?.floor !== undefined && tracks.y) problems.push(`${name}: use either fly with a floor or keyed y, not both`);
    else if (node.fly && ready && !problems.length) {
      node.flight = throwOf(node, 0.5, 0);
      if (node.flight.rest !== undefined && node.children) { node.body = bodyAt(node.flight.rest); node.foot = node.poses = undefined; node.flight = throwOf(node, 0.5, 0); }
      if (node.flight.missed) ctx.notes.push(`${called} is thrown too slowly to get up to its "floor" at y ${node.fly.floor}, so it falls past it; give it more speed or a lower floor`);
    }
  }
  if (spec.fall !== undefined) {
    const fall = parseFall(spec.fall, name, problems);
    if (tracks.y) problems.push(`${name}: use either fall or keyed y, not both`);
    if (fall && ready && !problems.length) { 
      // The moment it lands depends on the size, so it is found in two steps.
      const p = propsAt(node, 0), landing = (below) => Math.sqrt((2 * Math.max(0, fall.floor - p.y - below)) / fall.g);
      node.body = bodyAt(landing(bottomOf(node, p, bodyAt(landing(0)))));
      const start = p.y + bottomOf(node, p, node.body); node.fallFrom = (dy) => planFall(fall, start + dy); node.fall = node.fallFrom(0); }
  }
  // A group placed by its children alone has its origin in the frame's corner. Scaling or turning it on
  // entry about that corner would make it fly across the screen, so it uses its children's middle.
  const turning = [node.enter, node.exit].map((q) => q?.name).filter((q) => ['pop', 'zoom', 'spin', 'grow'].includes(q));
  if (node.children && turning.length && ready && !spec.x && !spec.y && !['px', 'py', 's', 'sx', 'sy', 'rot', 'skew', 'spin', 'along', 'base', 'fall', 'fly'].some(uses)) {
    const b = bounds(node, propsAt(node, 0), [1, 0, 0, 1, 0, 0]);
    // Where x or y moves, the origin may have been chosen on purpose, such as a character's feet. It then lies on or in the children.
    const inside = (i) => b[i] < -1 && b[i + 2] > 1, touches = (i) => b[i] <= 1 && b[i + 2] >= -1;
    const chosen = b && (uses('x') || uses('y')) && ((inside(0) && touches(1)) || (inside(1) && touches(0)));
    if (b && !chosen) node.middle = [(b[0] + b[2]) / 2, turning.includes('grow') ? b[3] : (b[1] + b[3]) / 2];
  }
  if (spec.along !== undefined && ready) {
    if (!uses('p')) ctx.notes.push(`${called} has "along" but no "p", so it stays at the start of the path; key p from 0 to 1`);
    const from = pointAt(String(spec.along), 0);
    if ((spec.x || spec.y) && Math.hypot(from.x - (spec.x ?? 0), from.y - (spec.y ?? 0)) < 3) ctx.notes.push(`${called}: "along" is added to x and y, so this path starts at twice its position; leave out x and y, or start the path at 0 0`);
  }
  if (spec.loop > 0) {
    const late = Math.max(0, ...Object.keys(spec.k || {}).map(Number).filter(Number.isFinite)), once = (note) => { if (!ctx.oneKey.has(`${where} loop`)) ctx.notes.push(note); ctx.oneKey.add(`${where} loop`); };
    if (node.enter?.start >= spec.loop) once(`${called} loops every ${spec.loop}s, but its "in" starts ${node.enter.start}s into each round, so it is never seen; "in" counts from "at", so start it at 0`);
    else if (ready && spec.k && node.enter && node.enter.length >= 0.3 && !node.exit && !node.flight && !node.fall && !['type', 'draw'].includes(node.enter.name)) {
      // A beating heart with a fade in would fade in at every beat. Rain, which ends elsewhere than it starts, may.
      const [a, b] = [propsAt(node, 0), propsAt(node, spec.loop - 1e-6)];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 20 && ['s', 'sx', 'sy', 'o'].every((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) < 0.1) && b.o > 0.3) node.again = () => once(`${called} comes in again every ${spec.loop}s, because "loop" repeats its "in" too; put the "in" on a group around it`);
    }
    if (late > spec.loop) ctx.notes.push(`${called} loops every ${spec.loop}s, so its keys after that never play; use at for the start time and count key times from there`);
  }
  return node;
}

/**
 * Notes that depend on when an element really starts: in a late group, through `use`, in a short scene.
 * Returns, for elements whose entrance always comes after the end, when that would be.
 */
function timeNotes(nodes, dur) {
  const lates = new Map();
  const walk = (list, base, end, around) => {
    for (const n of list) {
      if (!n.weight) continue;
      if (n.length > 0) { walk(n.children, 0, n.length, around); continue; } // a scene, with a clock of its own
      const own = Number(n.spec.at) || 0, start = base + own, comes = start + (n.enter?.start ?? 0);
      if (n.again && n.spec.loop < end - start - 0.1) n.again();
      if (n.rep) ; // the wrapper of a copy has the name of the element, but no entrance
      else if (start > 0 && n.enter?.start > 0 && n.enter.start < end && comes >= end) { if (!lates.has(n.where)) lates.set(n.where, { time: num(comes), from: own > 0 ? 'its "at"' : around }); } else lates.set(n.where, undefined);
      if (n.children) walk(n.children, start, end, own <= 0 ? around : n.rep ? 'the delay that "rep" gives it' : `the "at" of the ${n.type === 'use' ? '"use"' : 'group'} around it`);
    }
  };
  walk(nodes, 0, dur, 'its "at"');
  return lates;
}

// How many shapes a list draws. Nested repeats and defs multiply, so a short scene can ask for millions.
const weigh = (nodes) => nodes.reduce((sum, n) => sum + n.weight, 0);

function compileList(list, where, ctx) {
  if (!Array.isArray(list)) { ctx.problems.push(`${where} must be an array`); return []; }
  return list.flatMap((s, i) => {
    const here = `${where}[${i}]`;
    if (s?.rep?.vals !== undefined) return repeatWithValues(s, here, ctx);
    const node = compileElement(s, here, ctx);
    return !node ? [] : s.rep === undefined ? [node] : repeat([node], s.rep, `${here}.rep`, ctx);
  });
}

/** Replace "$name" inside an element, at any depth. A value that is only "$name" keeps its own type. */
function fillIn(value, values, used) {
  if (typeof value === 'string') {
    if (Object.hasOwn(values, value)) { used.add(value); return values[value]; }
    return value.replace(/\$[a-z]\w*/gi, (name) => (Object.hasOwn(values, name) ? (used.add(name), String(values[name])) : name));
  }
  if (Array.isArray(value)) return value.map((v) => fillIn(v, values, used));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillIn(v, values, used)]));
  return value;
}

/**
 * rep.vals gives each copy its own property values: one line for all the bars of a chart. Names that
 * start with $ are placeholders instead, usable anywhere inside the element: one group for all its cards.
 */
function repeatWithValues(s, where, ctx) {
  const { rep, ...base } = s, { vals, ...rest } = rep;
  const lists = vals && typeof vals === 'object' && !Array.isArray(vals) ? Object.entries(vals) : [];
  const n = rest.n ?? lists[0]?.[1]?.length;
  if (!lists.length || !Number.isInteger(n) || n < 1 || n > 500 || lists.some(([p, v]) => ['t', 'id', 'rep'].includes(p) || !Array.isArray(v) || !v.length || (rest.n === undefined ? v.length !== n : v.length > n))) {
    ctx.problems.push(`${where}.rep.vals needs one list per property, all equally long (or give n, and shorter lists repeat), e.g. {"x":150,"vals":{"h":[80,120],"fill":["#f80","#08f"]}}`);
    return [];
  }
  const own = lists.filter(([p]) => !p.startsWith('$')), slots = lists.filter(([p]) => p.startsWith('$')), used = new Set();
  const nodes = Array.from({ length: n }, (_, i) => {
    const spec = { ...base, ...Object.fromEntries(own.map(([p, v]) => [p, v[i % v.length]])) };
    return compileElement(slots.length ? fillIn(spec, Object.fromEntries(slots.map(([p, v]) => [p, v[i % v.length]])), used) : spec, where, ctx);
  });
  for (const [p, v] of slots) if (v.some((x) => x === null || typeof x === 'boolean' || (typeof x === 'object' && !Array.isArray(x)))) ctx.problems.push(`${where}.rep.vals.${p} must list text, numbers or point lists`);
  for (const [p] of slots) if (!used.has(p)) ctx.problems.push(`${where}.rep.vals: nothing in the element uses "${p}"; placeholders are a $ and a word, e.g. "text":"$day"`);
  if (nodes.some((node) => !node)) return [];
  for (const node of nodes) node.copy = true;
  return repeat(nodes, { ...rest, n }, `${where}.rep`, ctx);
}

const REP = ['n', 'x', 'y', 'cols', 'rot', 's', 'at', 'jit'];
/** Wrap copies in groups that shift, turn, scale and delay each one. */
const toss = (node, side, slow, sink = node.sink ?? 0) => ({ toss: [side, slow], sink, flight: throwOf(node, side, slow, sink) });

/**
 * How far an element reaches below its origin. Its outline is taken once and only moved, turned and scaled after that:
 * 500 flipping stars ask hundreds of times each. Where the shape itself changes, it is measured every time.
 */
const RESHAPING = ['r', 'w', 'h', 'cr', 'd', 'pts', 'text', 'size', 'n', 'weight', 'ls', 'wrap'], SHAPING = [...RESHAPING, 'clip', 'sx', 'sy', 'skew', 'px', 'py', 'base'];
const changes = (node, names) => names.some((k) => node.tracks[k] || node.osc.some(([o]) => o === k));
function lowOf(node, p) {
  if (node.foot === undefined) node.foot = changes(node, RESHAPING) ? null : { body: contentFoot(node, p, node.body), all: node.body && contentFoot(node, p), edges: [new Map(), new WeakMap()] };
  if (!node.foot) return bottomOf(node, p, node.body);
  const { body, all } = node.foot, m = matrixOf(p, 0, 0), edges = node.foot.edges[typeof p.clip === 'string' ? 0 : 1]; if (p.clip !== undefined && !edges.has(p.clip)) edges.set(p.clip, edgeOf(p)); // a window that opens changes only its own edge, and before and after that not even this
  const low = (inner) => (p.clip === undefined ? inner : through(inner, edges.get(p.clip))).low(m), y = low(body); if (y > -Infinity) return y;
  const whole = all ? low(all) : y; return whole > -Infinity ? whole : 0;
}
// Below, a foot is { low, box }: from a matrix to the lowest point under it, or to the whole box, the same as `bounds` gives. Where nothing is seen that is -Infinity, or undefined.
/** What is seen of a foot through a clip. Whether anything is depends on both axes, so it takes the whole box. */
function through(inner, edge) {
  const box = (m) => { const a = inner.box(m); return a && seenIn(a, edge.box(m)); };
  return { box, low: (m) => box(m)?.[3] ?? -Infinity };
}
const edgeOf = (p) => lowest(hull(clipOf(p).loops().flat()));
function lowest(points, rx = 0, ry = rx) {
  const low = reach(points, rx, ry); // the other sides are the lowest points of the thing turned over
  return { low, box: ([a, b, c, d, e, f]) => [-low([-b, -a, -d, -c, -f, -e]), -low([-a, -b, -c, -d, -e, -f]), low([b, a, d, c, f, e]), low([a, b, c, d, e, f])] };
}
/** A function from a matrix to the lowest of these points under it. */
function reach(points, rx, ry) {
  if (points.length < 9) return (m) => { let y = -Infinity; for (const q of points) { const v = m[1] * q[0] + m[3] * q[1]; if (v > y) y = v; } return y + m[5] + Math.hypot(m[1] * rx, m[3] * ry); };
  // Going round a hull it only rises to the lowest point and falls after it. From one step to the next that point hardly moves, so the search starts at the last one.
  const n = points.length, last = [0, 0, 0, 0];
  return (m) => {
    const k = (m[1] < 0 ? 1 : 0) + (m[3] < 0 ? 2 : 0), at = (i) => m[1] * points[i][0] + m[3] * points[i][1]; let i = last[k], y = at(i);
    for (const step of [1, n - 1]) for (let j = (i + step) % n, v = at(j), left = n; left > 0 && v > y; left--) { i = j; y = v; j = (i + step) % n; v = at(j); }
    last[k] = i; return y + m[5];
  };
}
function footOf(node, p, body) { // with its own clip
  const inner = contentFoot(node, p, body); return p.clip === undefined ? inner : through(inner, edgeOf(p));
}
/** The same without the element's own clip. */
function contentFoot(node, p, body) {
  if (node.children) {
    const parts = node.children.flatMap((c, i) => { const own = body && partOf(body, c, i); if (body && !own) return []; const q = propsAt(c, 0); return [[matrixOf(q), footOf(c, q, own)]]; });
    return { low: (m) => { let y = -Infinity; for (const [own, f] of parts) y = Math.max(y, f.low(mul(m, own))); return y; }, box: (m) => parts.reduce((b, [own, f]) => { const c = f.box(mul(m, own)); return c ? union(b, c) : b; }, undefined) };
  }
  if (node.type === 'circle') return lowest([[0, 0]], p.r);
  if (node.type === 'ellipse') return lowest([[0, 0]], p.w / 2, p.h / 2);
  if (node.type === 'rect') { const r = cornerOf(p), x = p.w / 2 - r, y = p.h / 2 - r; return lowest([[-x, -y], [x, -y], [x, y], [-x, y]], r); }
  if (node.type === 'text') { const b = fullBounds(node, p, [1, 0, 0, 1, 0, 0]); return lowest([[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]]); }
  return lowest(hull(node.type === 'line' ? p.pts : tracePath(p.d)));
}
const cornerOf = (p) => Math.max(0, Math.min(p.cr ?? 0, Math.abs(p.w) / 2, Math.abs(p.h) / 2));
/** The points that others lie between, which are all that can be lowest. */
function hull(points) {
  // Two corners above each other may differ by a rounding error, and then one of them would look like a point on the way.
  const tidy = (v) => Math.round(v * 1e4) / 1e4, sorted = points.map(([x, y]) => [tidy(x), tidy(y)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (sorted.length < 4) return sorted;
  const half = (list) => { const out = []; for (const q of list) { while (out.length > 1 && (out.at(-1)[0] - out.at(-2)[0]) * (q[1] - out.at(-2)[1]) - (out.at(-1)[1] - out.at(-2)[1]) * (q[0] - out.at(-2)[0]) <= 1e-6) out.pop(); out.push(q); } return out.slice(0, -1); }; // no point twice, and none on a straight line
  return [...half(sorted), ...half(sorted.toReversed())];
}
/** The flight of one copy. With a floor, what turns ends on one of its sides, on a long one if it has any. */
function throwOf(node, side, slow, sink = 0) {
  const { fly } = node; if (fly.floor === undefined) return planFly(fly, side, slow);
  const moves = Boolean(node.spec.turn) || changes(node, [...SHAPING, 'y', 's', 'rot', 'spin']) || Boolean(node.spec.spin), still = { ...node, flight: undefined, still: true }, ground = fly.floor - sink;
  // All copies look alike at the same time, so they share what is worked out for it.
  const poses = (node.poses ??= new Map()), pose = (t) => { const k = moves ? Math.round(t * 120) : 0; if (!poses.has(k)) poses.set(k, propsAt(still, k / 120)); return poses.get(k); };
  const { spin } = pose(0), plan = (turned, lift) => {
    const depth = (t, way) => { const p = pose(t), { rot } = p; p.rot = rot + turned(t) + (p.turn ? way : 0); const low = ground - p.y - lowOf(node, p); p.rot = rot; // quicker than a copy of p at every step
      return lift ? Math.max(0, low) : low; };
    depth.fixed = !moves; return planFly(fly, side, slow, depth);
  };
  const box = (rot) => bounds(node, { ...pose(0), rot }, matrixOf({ ...pose(0), rot }, 0, 0), node.body) ?? [0, 0, 0, 0], high = (b) => b[3] - b[1];
  // What already touches the floor stands on it. What starts well below has to get up to it.
  const fit = (turned) => { const f = plan(turned); return f.missed && ground - pose(0).y - lowOf(node, pose(0)) > -Math.max(1, high(box(pose(0).rot))) - Math.abs(sink) ? Object.assign(plan(turned, true), { lifted: true }) : f; };
  let flight = fit((t) => (spin ? spin * t : 0)), turn;
  if (spin && flight.rest !== undefined) {
    const [lying, upright] = [high(box(0)), high(box(90))], [step, first] = node.type === 'text' ? [360, 0] : lying < upright * 0.8 ? [180, 0] : upright < lying * 0.8 ? [180, 90] : [90, 0];
    const was = pose(flight.rest).rot, all = first + step * Math.round((was + spin * flight.rest - first) / step) - was;
    // It turns until it rests, and when it rests depends on how it turns. Sometimes no moment fits, as one more bounce comes or goes. Then it stops turning a little before, never after.
    let lo, hi = Infinity;
    const attempt = (until) => { const now = { all, until }, f = fit((t) => turnedBy(now, t)); if (f.rest === undefined) return undefined; if (f.rest < until - 0.02) hi = Math.min(hi, until); else if (!lo || until > lo.turn.until) lo = { turn: now, f }; return f.rest; };
    for (let i = 0, at = flight.rest; i < 14 && at !== undefined; i++) {
      const rest = attempt(at); if (rest === undefined || Math.abs(rest - at) < 0.02) break;
      const from = lo?.turn.until ?? 0; if (hi - from < 0.02) break;
      at = hi === Infinity || (i < 4 && rest > from && rest < hi) ? rest : (from + hi) / 2;
    }
    if (!lo) attempt(0); if (lo) ({ turn, f: flight } = lo);
  }
  return Object.assign(flight, { ground, turn, moves: moves || flight.lifted });
}
const turnedBy = ({ all, until }, t) => (until > 0 ? (all * Math.min(Math.max(0, t), until)) / until : all);
const scatters = (node) => (node.fly ? node.fly.spread !== 0 : Boolean(node.children?.some(scatters)));
/** The same element with everything in it that is thrown at random thrown in another way. */
function throwAgain(node, i, level = 0) {
  if (!scatters(node)) return node;
  if (!node.fly) return { ...node, children: node.children.map((c) => throwAgain(c, i, level + (node.rep ? 1 : 0))) };
  const [side, slow] = node.toss ?? [0.5, 0];
  return { ...node, ...toss(node, (side + i * [0.5698402910, 0.7320508076, 0.4142135624, 0.2360679775][level % 4]) % 1, (slow + i * [0.7548776662, 0.6457513111, 0.3166247904, 0.6055512755][level % 4]) % 1) };
}
function repeat(nodes, rep, where, ctx) {
  const { n, x = 0, y = 0, cols, rot = 0, s = 1, at = 0, jit = [] } = rep || {};
  const bad = Object.keys(rep || {}).find((k) => !REP.includes(k));
  if (bad) ctx.problems.push(`${where}: unknown property "${bad}"; use ${REP.join(', ')}, vals`);
  if (!Number.isInteger(n) || n < 1 || n > 500 || [x, y, rot, at].some((v) => badNumber('x', v)) || badNumber('s', s) || (cols !== undefined && !(cols >= 1)) || !Array.isArray(jit) || jit.some((v) => badNumber('x', v))) {
    ctx.problems.push(`${where} needs n (1 to 500) and numbers, e.g. {"n":5,"x":120,"at":0.1}`);
    return [];
  }
  // Scattered but repeatable: the same scene always renders the same way. Each element has a pattern of
  // its own, or confetti written as one element per colour would fall in identical clumps.
  const own = jit.some(Boolean) || nodes.some((node) => node.fly) ? (ctx.scatters = (ctx.scatters ?? -1) + 1) : 0;
  const rand = (i, salt) => { const v = Math.sin((i + 1) * 12.9898 + (salt + own * 4) * 78.233) * 43758.5453; return 2 * (v - Math.floor(v)) - 1; };
  const sound = !ctx.problems.length, short = [], noted = nodes.some((node) => node.flight?.missed); // a throw needs valid shapes, and what is wrong is reported below. A middle throw that is too weak has its own note
  const bursts = nodes.map((node) => sound && n * node.weight <= LIMITS.shapes && scatters(node)); // what is too much is refused below, not copied first
  const copies = Array.from({ length: n }, (_, i) => {
    let node = nodes[i % nodes.length];
    if (i && bursts[i % nodes.length] && !node.fly) node = throwAgain(node, i); // three fireworks are not three times the same one
    const col = cols ? i % cols : i, row = cols ? Math.floor(i / cols) : i;
    let dy = row * y + (jit[1] || 0) * rand(i, 2);
    // Directions are spread evenly but in no order, or copies that start one after another would sweep from side to side.
    const sink = rot || s !== 1 ? 0 : dy;
    if (node.fly && sound) node = { ...node, thrown: true, ...toss(node, ((i + 1) * 0.6180339887 + own * 0.37) % 1, (rand(i, 0.5) + 1) / 2, sink) };
    if (node.flight?.missed) short.push(node.fly.floor);
    // Falling and thrown copies start at different heights but share one floor.
    if (node.fallFrom && dy && !rot && s === 1) { node = { ...node, fall: node.fallFrom(dy) }; dy = 0; }
    return {
      type: 'group', rep: true, tracks: {}, osc: [], children: [node], where: node.where, weight: node.weight, loose: Boolean(node.thrown || jit[0] || jit[1]),
      spec: { id: i ? undefined : node.spec.id, depth: node.spec.depth, at: at * i + (jit[2] || 0) * (rand(i, 3) + 1) / 2, rot: rot * i, s: s ** i, x: col * x + (jit[0] || 0) * rand(i, 1), y: dy },
    };
  });
  const first = nodes[0];
  if (short.length && !noted) ctx.notes.push(`${short.length} of the ${n} copies of ${first.spec.id ? `"${first.spec.id}"` : first.where} are thrown too slowly to get up to their "floor" at y ${[...new Set(short)].slice(0, 3).join(' or ')}, because copies fly at different speeds, so they fall past it; give them more speed or a lower floor`);
  return copies;
}

const SCENE = ['dur', 'bg', 'el', 'in', 'cam', 'sfx'], CHANGES = ['fade', 'left', 'right', 'rise', 'drop', 'zoom', 'blur', 'pop', 'spin'];
/** Work out when each of several scenes starts, and put their sounds on the video's clock. */
function planScenes({ scenes, audio, dur, cam, fps }, problems) {
  const rate = fps > 0 ? Number(fps) : 60;
  const list = [], sfx = { ...(typeof audio === 'object' ? audio?.sfx : undefined) }; let start = 0, sounds = false;
  if (!Array.isArray(scenes) || !scenes.length || scenes.length > 100) { problems.push('scenes must be a list of 1 to 100 scenes, e.g. [{"dur":5,"bg":"#123","el":[...]},{"dur":4,"in":"fade 0.5","el":[...]}]'); return { dur: 1, audio, list }; }
  scenes.forEach((s, i) => {
    const where = `scenes[${i}]`;
    if (!s || typeof s !== 'object' || Array.isArray(s)) { problems.push(`${where} must be an object`); return; }
    for (const key of Object.keys(s)) if (!SCENE.includes(key)) problems.push(`${where}: unknown property "${key}"${nearest(key, SCENE) || `; use ${SCENE.join(', ')}`}`);
    if (!(s.dur > 0 && s.dur <= LIMITS.dur)) { problems.push(`${where}.dur must be seconds between 0 and ${LIMITS.dur}`); return; }
    const [name, seconds = '0.5', ...rest] = String(s.in ?? (i ? 'fade' : 'cut')).trim().split(/\s+/), length = name === 'cut' ? 0 : Math.min(Number(seconds), s.in === undefined ? s.dur : Infinity);
    if ((s.in !== undefined && typeof s.in !== 'string') || rest.length || !['cut', ...CHANGES].includes(name) || !(length >= 0 && length <= s.dur)) problems.push(`${where}.in must be a transition and its seconds, e.g. "fade 0.5"; names: cut, ${CHANGES.join(', ')}`);
    if (s.sfx !== undefined && (typeof s.sfx !== 'object' || s.sfx === null || Array.isArray(s.sfx))) problems.push(`${where}.sfx must map times to sounds, e.g. {"0.5":"pop"}`);
    else for (const [t, sound] of Object.entries(s.sfx ?? {})) {
      if (!(Number(t) >= 0)) { problems.push(`${where}.sfx["${t}"]: the time must be in seconds`); continue; }
      const at = String(Number((start + Number(t)).toFixed(3))); sounds = true;
      sfx[at] = sfx[at] === undefined ? sound : [sfx[at], sound].flat();
    }
    list.push({ where, scene: s, start, name, length }); start += s.dur;
    // 50 x 2.4 is not quite 120, and 2/3 s is not quite 40 frames. A start beside a frame is put on it.
    const frame = Math.round(start * rate); start = Math.abs(start * rate - frame) < 1e-4 ? frame / rate : start;
  });
  if (sounds && typeof audio === 'string') problems.push('sfx cannot be added to an audio file; use either');
  if (dur !== undefined && !(Math.abs(dur - start) < 0.01)) problems.push(`leave out dur: the video is as long as its scenes together, ${num(start)}s`);
  if (cam !== undefined) problems.push('cam belongs inside a scene: {"dur":5,"cam":{...},"el":[...]}');
  return { dur: start || 1, audio: sounds && typeof audio !== 'string' ? { ...audio, sfx } : audio, list };
}

/** Each scene is a group with a background, its own clock, and a preset that brings it in over the one before. */
function compileCam(input, nodes, [W, H], where, { problems, notes }) {
  const camBase = { x: W / 2, y: H / 2, s: 1, rot: 0, f: 1 };
  const { k: camKeys, osc: camOsc, follow, ...camSpec } = input || {};
  for (const p of Object.keys(camSpec)) if (!(p in camBase)) problems.push(`${where}: unknown property "${p}"; use x, y, s, rot, follow, f, k, osc`);
    else if (badNumber(p, camSpec[p])) problems.push(`${where}.${p} ${badNumber(p, camSpec[p])}`);
  const target = follow === undefined ? undefined : findPath(nodes, follow);
  if (follow !== undefined && !target) problems.push(`${where}.follow: no element with id "${follow}"`);
  const glide = Object.keys(camKeys ?? {}).filter((t) => camKeys[t]?.f !== undefined);
  if (target && camSpec.f === undefined && glide.length === 1 && Number(glide[0]) > 0 && camKeys[glide[0]].f !== 0) notes.push(`${where} has "f" in one key only (${Number(glide[0])}s), so it follows "${follow}" from the start; to glide there, key "f":0 where the move begins`);
  const cam = { last: Math.max(0, ...Object.keys(camKeys ?? {}).map(Number).filter(Number.isFinite)), spec: { ...camBase, ...camSpec }, tracks: buildTracks({ ...camBase, f: undefined, ...camSpec }, camKeys, where, problems, new Set(Object.keys(camBase))), osc: checkOsc(camOsc, where, problems) };
  return { W, H, cam, target };
}

function compileScenes({ list }, shared, [W, H], ctx) {
  const whole = ctx.dur; ctx.longest = Math.max(...list.map(({ scene }) => scene.dur));
  const nodes = list.flatMap(({ where, scene, start, name, length }, i) => {
    const next = list[i + 1], bg = scene.bg ?? shared(0);
    ctx.dur = scene.dur;
    const show = [start, ...(next ? [next.start + next.length] : [])], slides = length > 0 && ['left', 'right', 'rise', 'drop', 'blur'].includes(name);
    const node = compileElement({ t: 'group', at: start, show, el: scene.el ?? [], ...(length > 0 && { in: `${name} 0 ${length}` }) }, where, ctx);
    // Where the contents slide or sharpen, the background fades in place: moved or blurred too, it would leave a strip of the old scene.
    const back = compileElement({ t: 'rect', depth: 0, ...(slides && { at: start, show, in: `fade 0 ${length}` }), x: W / 2, y: H / 2, w: W, h: H, ...(bg && typeof bg === 'object' ? { k: Object.fromEntries(Object.entries(bg).map(([t, fill]) => [t, { fill }])) } : { fill: bg }) }, `${where}.bg`, ctx);
    if (!node || !back) return [];
    if (scene.bg === undefined) back.tracks.fill = (t) => shared(start + t); // one background behind several scenes keeps running
    if (scene.cam !== undefined) node.camera = compileCam(scene.cam, node.children, [W, H], `${where}.cam`, ctx);
    back.span = { from: start, length: scene.dur };
    if (!slides) { node.children.unshift(back); node.weight++; }
    return [...(slides ? [back] : []), Object.assign(node, { middle: [W / 2, H / 2], length: scene.dur, back })];
  });
  ctx.dur = whole;
  return nodes;
}

export function compileScene(input) {
  const problems = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new SceneError(['scene must be a JSON object']);
  for (const key of Object.keys(input)) if (!TOP.includes(key)) problems.push(`unknown top-level key "${key}"${['sfx', 'music'].includes(key) ? `; it goes inside "audio": "audio":{"${key}":${key === 'sfx' ? '{"0.5":"pop"}' : '"calm"'}}` : nearest(key, TOP)}`);
  const [W, H] = Array.isArray(input.size) ? input.size : [1280, 720];
  const plan = input.scenes === undefined ? undefined : planScenes(input, problems);
  const fps = input.fps ?? 60, { dur, audio } = plan ?? input;
  if (!(Number.isInteger(W) && Number.isInteger(H) && W >= 16 && H >= 16 && W % 2 === 0 && H % 2 === 0 && W * H <= LIMITS.pixels)) problems.push('size must be two even integers, up to 3840x2160');
  if (!(dur > 0 && dur <= LIMITS.dur)) problems.push(plan ? `the scenes last ${num(dur)}s together, above the limit of ${LIMITS.dur}s; make more than one video` : `dur must be seconds between 0 and ${LIMITS.dur}`);
  else if (W * H * fps * dur > LIMITS.work) problems.push(`${W}x${H} at ${fps} fps can be at most ${Math.floor(LIMITS.work / (W * H * fps))}s long; use a smaller size, fewer fps or a shorter video`);
  if (!(fps >= 1 && fps <= LIMITS.fps)) problems.push(`fps must be 1 to ${LIMITS.fps}`);

  const mblur = input.mblur ?? 0;
  if (!(mblur >= 0 && mblur <= 1)) problems.push('mblur must be 0 to 1 (0.5 looks like film)');
  checkAudio(audio, problems);
  const defs = input.defs || {}, compiled = {}, active = new Set();
  const ctx = {
    problems, defs, notes: [], oneKey: new Set(), dur,
    resolveDef(ref, where) {
      if (active.has(ref)) { problems.push(`${where}: def "${ref}" uses itself`); return []; }
      if (!compiled[ref]) { active.add(ref); compiled[ref] = compileList(defs[ref], `defs.${ref}`, ctx); active.delete(ref); }
      return compiled[ref];
    },
  };
  const bg = input.bg ?? '#000';
  if (typeof bg !== 'object' && badValue('fill', bg)) problems.push(`bg ${badValue('fill', bg)}`);
  const bgTrack = (typeof bg === 'object' && Object.keys(bg).length ? buildTracks({}, Object.fromEntries(Object.entries(bg).map(([t, v]) => [t, { fill: v }])), 'bg', problems, new Set(['fill'])).fill : undefined) ?? (() => (typeof bg === 'string' ? bg : '#000'));
  if (bg && typeof bg === 'object' && Object.keys(bg).length === 1 && Number(Object.keys(bg)[0]) > 0) ctx.notes.push(`bg has one key only (${Number(Object.keys(bg)[0])}s), so it has that colour all the time; add the one it starts with as "0"`);
  const nodes = plan ? [...compileScenes(plan, bgTrack, [W, H], ctx), ...compileList(input.el ?? [], 'el', ctx)] : compileList(input.el, 'el', ctx);
  const shapes = weigh(nodes);
  if (shapes > LIMITS.shapes) problems.push(`scene draws ${shapes} shapes, above the limit of ${LIMITS.shapes}; use smaller rep counts`);
  const ids = new Set();
  for (const { spec } of nodes) if (spec.id) { if (ids.has(spec.id)) problems.push(`duplicate id "${spec.id}"`); ids.add(spec.id); }

  const { cam, target } = compileCam(input.cam, nodes, [W, H], 'cam', ctx);

  if (problems.length) throw new SceneError(problems);
  const scene = { W, H, fps, dur, frames: Math.max(1, Math.round(dur * fps)), nodes, shapes, cam, bgTrack, target, lates: timeNotes(nodes, dur) };
  return { W, H, fps, dur, frames: scene.frames, shapes, audio, mblur, parts: (plan?.list ?? []).map((s) => ({ start: s.start, dur: s.scene.dur, length: s.length })), cuts: (plan?.list ?? []).filter((s) => s.start > 0 && !s.length).map((s) => s.start), textsAt(t) { const canvas = [W, H]; canvas.texts = []; canvas.alpha = 1; canvas.seen = new Set(); renderSvg(scene, t, 1, canvas); return canvas.texts; }, get warnings() { const all = [...new Set(ctx.notes), ...lateKeys(scene), ...shortBackdrops(scene), ...audit(scene)]; return all.length > 12 ? [...all.slice(0, 12), `and ${all.length - 12} more`] : all; }, svgAt: (t, scale) => renderSvg(scene, t, scale) };
}

// "{n}" shows the animated number n; "{n:1}" keeps one decimal.
const COUNTER = /\{n(?::(\d))?\}/;
function formatText(p) {
  return String(p.text).replace(new RegExp(COUNTER, 'g'), (_, digits = 0) => (p.n ?? 0).toLocaleString('en-US', { minimumFractionDigits: Number(digits), maximumFractionDigits: Number(digits) }).replace(/^-(?=[0.]+$)/, ''));
}

/** The chain of nested nodes from the top level down to the element with this id. */
function findPath(nodes, id) {
  for (const n of nodes) {
    if (n.spec.id === id && !n.rep) return [n]; // rep's wrapper borrows the id; the element itself is inside
    const rest = n.children && findPath(n.children, id);
    if (rest) return [n, ...rest];
  }
  return undefined;
}

/**
 * An element's own clock. A loop waits for its `at`, except for the part of the delay that came from
 * rep (`lead`): staggered copies are already mid-loop at time 0, which is what makes rain steady.
 */
function localTime({ at = 0, loop }, t, lead = 0) {
  const lt = t - at;
  return loop > 0 && lt + lead >= -1e-9 ? ((lt % loop) + loop) % loop : lt;
}
const leadFor = (node, lead) => (node.rep ? lead + node.spec.at : node.spec.loop > 0 ? 0 : lead);

/** Camera properties at t; with `follow`, x and y move towards the target by the fraction f. */
function cameraAt(scene, t) {
  const c = propsAt(scene.cam, t);
  if (scene.target) {
    let m = [1, 0, 0, 1, 0, 0], lt = t, lead = 0;
    for (const n of scene.target) { lt = localTime(n.spec, lt, lead); const p = propsAt(n, lt, lead); lead = leadFor(n, lead); m = mul(m, matrixOf(p)); }
    // Distant layers move less than the camera, so it has to travel further to centre them.
    const depth = Math.max(0.05, scene.target[0].spec.depth ?? 1), { W, H } = scene;
    c.x += (W / 2 + (m[4] - W / 2) / depth - c.x) * c.f; c.y += (H / 2 + (m[5] - H / 2) / depth - c.y) * c.f;
  }
  return c;
}

/** Where p puts an element. A bounce squashes a turned element along the screen's axes, outside its own rotation. */
function matrixOf(p, x = p.x, y = p.y) {
  const own = place(0, 0, p.rot, p.skew, p.s * p.sx, p.s * p.sy, p.px, p.py);
  return mul([p.land?.[0] ?? 1, 0, 0, p.land?.[1] ?? 1, x + p.px, y + p.py], own);
}

const pointsOf = (type, p) => (type === 'line' ? p.pts : (typeof p.d === 'string' ? parsePath(p.d) : p.d.subs).flatMap((s) => [s.start, ...s.segs.flatMap((g) => [[g[0], g[1]], [g[2], g[3]], [g[4], g[5]]])]));

/** Points on the curves of a path. Its control points can lie far outside it. */
function tracePath(d) {
  const at = (a, b, c, e, t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * e; };
  return (typeof d === 'string' ? parsePath(d) : d.subs).flatMap((s) => {
    let from = s.start;
    return [from, ...s.segs.flatMap((g) => { const [x, y] = from; from = [g[4], g[5]]; return Array.from({ length: 16 }, (_, i) => [at(x, g[0], g[2], g[4], (i + 1) / 16), at(y, g[1], g[3], g[5], (i + 1) / 16)]); })];
  });
}

/**
 * The box an element fills under matrix m, without strokes or effects. Children count as they are at their
 * start; given a falling body, those that do not belong to it are left out.
 */
function bounds(node, p, m, body) {
  const b = fullBounds(node, p, m, body);
  // The box in clipOf goes round the handles of curves, which lie outside them. What lands has to touch with the curve itself.
  return b && p.clip !== undefined ? seenIn(b, boxOf(clipOf(p).loops().flat().map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]))) : b;
}
function fullBounds(node, p, m, body) {
  const { type } = node;
  if (node.children) {
    return node.children.reduce((b, c, i) => {
      const part = body && partOf(body, c, i);
      if (body && !part) return b;
      const q = propsAt(c, 0), inner = bounds(c, q, mul(m, matrixOf(q)), part);
      return inner ? union(b, inner) : b;
    }, undefined);
  }
  if (type === 'circle' || type === 'ellipse') {
    const rx = type === 'circle' ? p.r : p.w / 2, ry = type === 'circle' ? p.r : p.h / 2, x = Math.hypot(m[0] * rx, m[2] * ry), y = Math.hypot(m[1] * rx, m[3] * ry);
    return [m[4] - x, m[5] - y, m[4] + x, m[5] + y];
  }
  if (type === 'rect') {
    const r = cornerOf(p), b = mapBox([r - Math.abs(p.w) / 2, r - Math.abs(p.h) / 2, Math.abs(p.w) / 2 - r, Math.abs(p.h) / 2 - r], m), x = r * Math.hypot(m[0], m[2]), y = r * Math.hypot(m[1], m[3]);
    return [b[0] - x, b[1] - y, b[2] + x, b[3] + y];
  }
  if (type === 'text') {
    const lines = wrapText(p.text, p), w = Math.max(...lines.map((l) => textWidth(l, p))), x = { l: 0, r: -w }[p.anchor] ?? -w / 2, half = (((lines.length - 1) * 1.15) / 2 + 0.35) * p.size;
    return mapBox(p.box === undefined ? [x, -half, x + w, half] : labelBox(p), m);
  }
  let b;
  for (const [x, y] of type === 'line' ? p.pts : tracePath(p.d)) {
    const u = m[0] * x + m[2] * y + m[4], v = m[1] * x + m[3] * y + m[5];
    if (!b) b = [u, v, u, v];
    else { if (u < b[0]) b[0] = u; if (v < b[1]) b[1] = v; if (u > b[2]) b[2] = u; if (v > b[3]) b[3] = v; }
  }
  return b;
}
/** How far an element reaches below its own y. */
const bottomOf = (node, p, body) => (bounds(node, p, matrixOf(p, 0, 0), body) ?? bounds(node, p, matrixOf(p, 0, 0)))?.[3] ?? 0;
/**
 * The parts a falling group lands on: those seen before it first lands and for at least a third of the time after.
 * So a leg that pops in on the way counts, and a blinking light too, but not text that comes later or a puff of dust.
 * `before` and `after` are sample times on the group's own clock.
 */
const bodyOf = (before, after) => ({ before, after, parts: new Map() });
function partOf(body, node, i) {
  if (node.flight) return undefined; // sparks fly off, so nothing comes to rest on them
  if (!body.parts.has(i)) {
    const seen = (times) => times.filter((t) => showsAt(node, t)).length, local = (times) => times.map((t) => localTime(node.spec, t));
    const belongs = seen(body.before) > 0 && seen(body.after) >= (node.spec.loop > 0 ? 1 : body.after.length / 3);
    body.parts.set(i, belongs ? bodyOf(local(body.before), local(body.after)) : undefined);
  }
  return body.parts.get(i);
}
function showsAt(node, t) {
  const { show } = node.spec, lt = localTime(node.spec, t);
  if (node.thrown && lt < 0) return false;
  return !(show && (t < show[0] || t >= (show[1] ?? Infinity))) && !(node.enter && lt <= node.enter.start) && !(node.exit && lt >= node.exit.start + node.exit.length) && propsAt(node, lt).o > 0.001;
}

/** `lead` is how much of the time before 0 came from rep's stagger; anything earlier is before the element's start. */
/** With `quick` only the place matters: shapes do not morph, and the lowest point of a falling thing is measured once. */
function propsAt(node, t, lead = 0, quick) {
  const run = Math.max(t, -lead);
  const p = { ...DEFAULTS, ...node.spec };
  for (const name in p) if (p[name] === undefined) p[name] = DEFAULTS[name];
  for (const name in node.tracks) if (!quick || name !== 'd' || node.fall || node.flight?.ground !== undefined) p[name] = node.tracks[name](t);
  for (const [name, [amp, period, phase = 0, from = -Infinity, to = Infinity]] of node.osc) {
    // Fade in and out of the window over a quarter second, so a walk cycle settles instead of snapping.
    const gate = Math.min(1, Math.max(0, (run - from) / 0.25), Math.max(0, (to - run) / 0.25));
    if (gate > 0) p[name] = (p[name] ?? 0) + amp * gate * Math.sin((2 * Math.PI * run) / period + phase * 2 * Math.PI);
  }
  if (p.base !== undefined) p.y = p.base - (p.py + (p.h / 2 - p.py) * Math.abs(p.s * p.sy));
  if (p.left !== undefined) p.x = p.left - (p.px - (p.w / 2 + p.px) * Math.abs(p.s * p.sx));
  // What lands stops turning, on one of its sides.
  const down = node.flight?.rest;
  if (p.spin && !node.still) p.rot += node.flight?.turn ? turnedBy(node.flight.turn, run) : p.spin * run;
  if (p.along) {
    const q = pointAt(p.along, p.p ?? 0);
    p.x += q.x; p.y += q.y;
    if (p.turn) p.rot += q.angle;
  }
  if (node.type === 'text' && !quick) { p.text = formatText(p); const { font, weight } = suitFont(p.text, p); p.font = font; p.weight = weight; }
  if (node.flight) {
    const f = node.flight(Math.max(0, t));
    p.x += f.x; p.y += f.y;
    if (p.turn) p.rot += f.angle;
    // A corner that turns downwards does not go through the floor either. On its way up to a higher floor it may pass that.
    if (down !== undefined && node.flight.moves && t >= node.flight.from) { const most = node.flight.ground - lowOf(node, p); p.y = f.down ? most : Math.min(p.y, most); }
  }
  if (node.fall) {
    const f = node.fall(t);
    if (p.rot || p.skew) p.land = [f.sx, f.sy]; else { p.sx *= f.sx; p.sy *= f.sy; }
    const low = quick?.low ?? bottomOf(node, p, node.body); if (quick) quick.low = low;
    p.y = f.bottom - low;
  }
  return p;
}

/** Gradients and filters are collected per frame and de-duplicated. */
class Defs {
  constructor() { this.map = new Map(); this.shadows = 0; }
  add(body) {
    if (!this.map.has(body)) this.map.set(body, `d${this.map.size}`);
    return `url(#${this.map.get(body)})`;
  }
  toString() {
    let out = '';
    for (const [body, id] of this.map) out += body.replace('ID', id);
    return out && `<defs>${out}</defs>`;
  }
}

/** With a box, gradients use real coordinates: relative ones vanish on a flat horizontal line. */
function paint(value, defs, box) {
  const parts = paintParts(value);
  if (parts.length === 1) return /^\s*none\s*$/i.test(value) ? 'none' : ink(value);
  const kind = parts.shift();
  const cx = box && (box[0] + box[2]) / 2, cy = box && (box[1] + box[3]) / 2, w = box ? box[2] - box[0] : 1, h = box ? box[3] - box[1] : 1;
  const units = box ? ' gradientUnits="userSpaceOnUse"' : '';
  let head = `<radialGradient id="ID"${box ? `${units} cx="${num(cx)}" cy="${num(cy)}" r="${num(Math.max(w, h) / 2)}"` : ''}>`, tail = '</radialGradient>';
  if (kind === 'lin') {
    const a = (parseFloat(parts.shift()) * Math.PI) / 180, dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
    const mx = cx ?? 0.5, my = cy ?? 0.5;
    head = `<linearGradient id="ID"${units} x1="${num(mx - dx * w)}" y1="${num(my - dy * h)}" x2="${num(mx + dx * w)}" y2="${num(my + dy * h)}">`;
    tail = '</linearGradient>';
  }
  // "none" in a gradient fades the colour beside it out; taken literally it would be see-through black, a dark rim.
  const rgba = parts.map(parseColor), clear = (c) => c && !c[3] && !c[0] && !c[1] && !c[2];
  const stops = parts.flatMap((c, i) => {
    if (!clear(rgba[i])) return [[i, ink(c)]];
    const beside = [rgba.slice(0, i).reverse(), rgba.slice(i + 1)].map((side) => side.find((q) => q && !clear(q))).filter(Boolean);
    return beside.length ? beside.map((q) => [i, toHex([...q.slice(0, 3), 0])]) : [[i, '#0000']];
  });
  return defs.add(head + stops.map(([i, c]) => `<stop offset="${num(i / Math.max(1, parts.length - 1))}" stop-color="${c}"/>`).join('') + tail);
}

/** How far an element's effects reach beyond its own outline. */
function effectReach(p) {
  let pad = p.blur > 0.05 ? p.blur * 3 : 0;
  if (p.glow) pad += 3 * (parseFloat(p.glow) || 0);
  if (p.shadow) { const [dx, dy, sd] = paintParts(p.shadow).map((v) => Math.abs(parseFloat(v)) || 0); pad += Math.max(dx, dy) + 3 * sd; }
  return pad;
}

function effects(p, defs, box, [kx, ky] = [1, 1], exact = false) {
  let body = '', input = 'SourceGraphic';
  const spread = (n) => { const [x, y] = [num(n * kx), num(n * ky)]; return x === y && !exact ? x : `${x} ${y}`; };
  if (p.blur > 0.05) { body += `<feGaussianBlur in="${input}" stdDeviation="${spread(p.blur)}" result="b"/>`; input = 'b'; }
  if (p.glow) {
    const [size, color] = paintParts(p.glow);
    body += `<feGaussianBlur in="${input}" stdDeviation="${spread(Math.max(0, parseFloat(size) || 0))}" result="g0"/>`;
    if (color) body += `<feFlood flood-color="${ink(color)}"/><feComposite in2="g0" operator="in" result="g0"/>`;
    body += `<feMerge result="g"><feMergeNode in="g0"/><feMergeNode in="g0"/><feMergeNode in="${input}"/></feMerge>`;
    input = 'g';
  }
  if (p.shadow) {
    defs.shadows++;
    const [dx, dy, sd, color = '#0008'] = paintParts(p.shadow), v = (n, k) => num((parseFloat(n) || 0) * k);
    body += `<feGaussianBlur in="${input}" stdDeviation="${spread(Math.max(0, parseFloat(sd) || 0))}"/><feOffset dx="${v(dx, kx)}" dy="${v(dy, ky)}" result="s0"/><feFlood flood-color="${ink(color)}"/><feComposite in2="s0" operator="in" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="${input}"/></feMerge>`;
  }
  if (!body) return '';
  return ` filter="${defs.add(`<filter id="ID" color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" x="${num(box[0])}" y="${num(box[1])}" width="${num(box[2] - box[0])}" height="${num(box[3] - box[1])}">${body}</filter>`)}"`;
}

// Affine matrices [a b c d e f] and boxes [x0 y0 x1 y1], used to leave out anything off screen.
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
function place(x, y, rot, skew, sx, sy, px, py) {
  const a = (rot * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), k = Math.tan((skew * Math.PI) / 180);
  const m = [c * sx, s * sx, (c * k - s) * sy, (s * k + c) * sy, x, y];
  return [m[0], m[1], m[2], m[3], x - m[0] * px - m[2] * py, y - m[1] * px - m[3] * py];
}
const grow = (b, d) => [b[0] - d, b[1] - d, b[2] + d, b[3] + d];
const union = (a, b) => (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b);
/** What two boxes have in common, or undefined when they do not meet. */
/** What of box a lies in window b. A flat line has no height, and is seen all the same. */
const seenIn = (a, b) => { const c = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]; return [0, 1].every((i) => c[i + 2] - c[i] > (a[i + 2] - a[i] > 1e-6 ? 1e-6 : -1e-6)) ? c : undefined; };
const meet = (a, b) => { const c = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]; return c[2] - c[0] > 1e-6 && c[3] - c[1] > 1e-6 ? c : undefined; };
/** The shape that `clip` cuts with, in the element's own coordinates. */
function clipOf(p) {
  const subs = typeof p.clip === 'string' ? parsePath(p.clip) : p.clip.subs;
  return { d: toD(subs), box: boxOf(pointsOf('path', { d: { subs } })), loops: () => subs.map((s) => tracePath({ subs: [s] })) };
}
const boxOf = (points) => points.reduce((b, [x, y]) => union(b, [x, y, x, y]), undefined) ?? [0, 0, 0, 0];
/** Texts inside a clip: those outside it are not there, and those it cuts are neither judged as a whole nor beyond its edge. */
function clipTexts(canvas, from, clip, m) {
  if (!canvas.texts || canvas.texts.length <= from) return;
  const box = mapBox(clip.box, m), loops = clip.loops().map((l) => l.map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]));
  // A circle or star cuts corners off that its box does not. The box around turned text says nothing about that.
  const round = Math.abs(m[1]) + Math.abs(m[2]) < 1e-6 && loops.flat().length < 4000 && Math.abs(loops.reduce((s, l) => s + area(l), 0)) / 2 < 0.95 * (box[2] - box[0]) * (box[3] - box[1]);
  const outside = (b) => Math.max(...[0, 0.25, 0.5, 0.75, 1].flatMap((f) => [[b[0] + (b[2] - b[0]) * f, b[1]], [b[0] + (b[2] - b[0]) * f, b[3]], [b[0], b[1] + (b[3] - b[1]) * f], [b[2], b[1] + (b[3] - b[1]) * f]]).map(([x, y]) => (encloses(loops, x, y) ? 0 : edgeDistance(loops, x, y))));
  const kept = canvas.texts.splice(from).filter((x) => {
    const inside = meet(x.box, box); if (!inside) return false;
    let over = Math.max(box[0] - x.box[0], box[1] - x.box[1], x.box[2] - box[2], x.box[3] - box[3]);
    if (round && over <= 2) { const far = outside(x.box); if (far > Math.max(2, x.size * 0.15)) over = far; }
    (x.within ??= []).push(loops);
    if (over > 2) { x.whole = false; x.cut = { over: Math.max(over, x.cut?.over ?? 0), at: [x.box[0] - box[0], x.box[1] - box[1]] }; }
    x.box = inside; return true;
  });
  canvas.texts.push(...kept);
}
function mapBox(b, m) {
  const xs = [], ys = [];
  for (const x of [b[0], b[2]]) for (const y of [b[1], b[3]]) { xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]); }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
// resvg panics, taking the whole process down, when a filtered element is several canvas widths
// off screen (just outside is fine). Dropping everything with less than about a pixel inside the
// frame avoids that and saves time. Something thin but wholly inside is kept: previews are small.
const zoomOf = (m) => Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]));
// It also panics when a see-through child lies two frames or more from the edge where the layer it is in starts,
// even if it is in view. So a layer starts less than half a frame outside the picture, and things that only
// matter for a glow or blur around them are kept up to the same distance.
const FURTHEST = 0.48; // frames
const TOO_BIG = 1e7; // pixels; scales multiply through groups, so the limits on single values are not enough
function onScreen(box, m, canvas, pad = 0) {
  const b = mapBox(box, m);
  if (!(b[2] - b[0] < TOO_BIG && b[3] - b[1] < TOO_BIG)) return false;
  const shows = (lo, hi, size) => { const d = Math.min(pad, size * FURTHEST); return Math.min(hi, size + d) - Math.max(lo, -d) > 1.01 || (lo >= -d && hi <= size + d); };
  return shows(b[0], b[2], canvas[0]) && shows(b[1], b[3], canvas[1]);
}

/**
 * Cut an oversized filter region down to the part that can affect the picture. The renderer allocates
 * the whole region, so a blurred shape under a strong zoom could otherwise ask for hundreds of gigabytes.
 * Half a frame of margin is kept at most: only blurs wider than that could show a difference. Around other
 * layers (`nested`) it has to be a little less, see FURTHEST.
 */
function filterBox(box, m, canvas, reach, pad, always = false, nested = true) {
  const b = mapBox(box, m), det = m[0] * m[3] - m[1] * m[2];
  if ((!always && b[2] - b[0] <= canvas[0] * 1.9 && b[3] - b[1] <= canvas[1] * 1.9) || Math.abs(det) < 1e-9) return box;
  const back = [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
  const margin = Math.min(reach * zoomOf(m) + 2, Math.max(...canvas) / 2) + pad;
  const [dx, dy] = [0, 1].map((i) => (nested ? Math.min(margin, canvas[i] * FURTHEST) : Math.min(margin, Math.max(...canvas) / 2))), v = mapBox([-dx, -dy, canvas[0] + dx, canvas[1] + dy], back);
  return [Math.max(box[0], v[0]), Math.max(box[1], v[1]), Math.min(box[2], v[2]), Math.min(box[3], v[3])];
}

/**
 * Anything see-through is drawn on a layer of its own that starts at its far edge. resvg panics when
 * something inside then lies more than two frames from that edge, even if it is in view. A filter that
 * changes nothing limits the layer to the visible part. It is needed as soon as the box reaches half a
 * frame outside: boxes of turned shapes are too large, so the shape itself may be far beyond the edge.
 */
/** Too far away to show, or turned inside out by the limits of `filterBox`. resvg panics on an empty area, so what has one is left out. */
const isEmpty = (b) => !(b[2] - b[0] > 0.01 && b[3] - b[1] > 0.01);
const reachesOut = (b, canvas) => [0, 1].some((i) => b[i] < -0.5 * canvas[i] || b[i + 2] > 1.5 * canvas[i]);
const invert = (m) => { const d = m[0] * m[3] - m[1] * m[2]; return Math.abs(d) < 1e-9 ? undefined : [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
/**
 * A group with its opacity and effects. On a turned group, a region that covers the frame would start far
 * outside it, so there the region is set in screen coordinates: undo the parent's transform, then repeat it.
 */
function layer(tf, inner, p, box, m, parent, canvas, pad, defs, shadowInside) {
  const see = p.o < 0.999 ? ` opacity="${num(p.o)}"` : '', reach = effectReach(p), b = mapBox(box, m), back = invert(parent);
  // The renderer blurs in screen directions, the small picture that glow.js makes in the element's own. Steeply skewed
  // that shows, as it does with uneven scale or a shadow inside on anything turned. The radius is then written as
  // two numbers, which glow.js leaves alone.
  const across = Math.hypot(m[0], m[1]), along = Math.hypot(m[2], m[3]), turned = Math.abs(m[1]) > 0.05 * across || Math.abs(m[2]) > 0.05 * along;
  const exact = Math.abs(m[0] * m[2] + m[1] * m[3]) > 0.35 * across * along || (turned && Math.abs(across - along) > 0.05 * Math.max(across, along)) || (shadowInside && (turned || m[0] < 0 || m[3] < 0));
  const nested = / (?:opacity|filter|clip-path)="/.test(inner), cut = filterBox(box, m, canvas, reach, pad, false, nested), own = effects(p, defs, cut, undefined, exact), limited = !own && see && reachesOut(b, canvas);
  if (own && cut !== box && isEmpty(cut)) return '';
  if (!(own ? cut !== box : limited) || !back || (Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9)) { const limit = own || (limited ? layerLimit(box, m, canvas, pad, defs) : ''); return limit === undefined ? '' : `<g transform="${tf}"${see}${limit}>${inner}</g>`; }
  const still = [1, 0, 0, 1, 0, 0], matrix = (q) => `matrix(${q.map((v) => Number(v.toPrecision(10))).join(' ')})`;
  // The renderer scales effects by these two factors, whatever the angle.
  const scale = [Math.hypot(m[0], m[2]), Math.hypot(m[1], m[3])];
  const area = own && filterBox(b, still, canvas, reach * zoomOf(m), pad, false, nested); if (own && area !== b && isEmpty(area)) return '';
  const region = own ? effects(p, defs, area, scale, exact) : layerLimit(b, still, canvas, pad, defs); if (region === undefined) return '';
  return `<g transform="${matrix(back)}"${see}${region}><g transform="${matrix(parent)}${tf}">${inner}</g></g>`;
}

/**
 * A clip is a layer to the renderer, so it must not start far outside the picture either. The renderer makes it as large as
 * all that is in it, `whole`, and not as what the clip leaves of that, so its area is then given: in whole pixels and a little
 * larger than the clip, or the edge of the area would replace the soft edge of the clip. `reach` is how far effects around it look.
 */
function clipped(inner, d, box, whole, m, canvas, reach, defs) {
  const cutter = (tf = '') => ` clip-path="${defs.add(`<clipPath id="ID"><path${tf} d="${d}"/></clipPath>`)}"`, back = reachesOut(mapBox(whole, m), canvas) && invert(m);
  if (!back) return `<g${cutter()}>${inner}</g>`;
  const matrix = (q) => ` transform="matrix(${q.map((v) => Number(v.toPrecision(10))).join(' ')})"`;
  const cut = filterBox(mapBox(box, m), [1, 0, 0, 1, 0, 0], canvas, 0, reach, true); if (isEmpty(cut)) return '';
  // But never more than half a frame outside: what starts two frames from the edge of the layer it is in makes resvg panic. In pictures under 75 px the two pixels would be enough for that.
  const [x, y, r, b] = cut.map((v, i) => (i < 2 ? Math.max(Math.floor(v) - 2, Math.ceil(-canvas[i] / 2)) : Math.ceil(v) + 2));
  return `<g${matrix(back)}${cutter(matrix(m))} filter="${defs.add(`<filter id="ID" color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" x="${x}" y="${y}" width="${r - x}" height="${b - y}"><feOffset dx="0" dy="0"/></filter>`)}"><g${matrix(m)}>${inner}</g></g>`;
}

/** Undefined when nothing of it can be seen. */
function layerLimit(box, m, canvas, pad, defs) {
  const cut = filterBox(box, m, canvas, 0, pad, true); if (cut !== box && isEmpty(cut)) return undefined;
  return cut === box ? '' : ` filter="${defs.add(`<filter id="ID" color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" x="${num(cut[0])}" y="${num(cut[1])}" width="${num(cut[2] - cut[0])}" height="${num(cut[3] - cut[1])}"><feOffset dx="0" dy="0"/></filter>`)}"`;
}

/** The box behind a text. It is as high as its lines, however far their letters reach up or down. */
function labelBox(p) {
  const { pad } = labelOf(p.box), lines = wrapText(p.text, p), w = Math.max(...lines.map((l) => textWidth(l, p))) - p.ls, x = { l: 0, r: -w }[p.anchor] ?? -w / 2, half = (((lines.length - 1) * 1.15) / 2 + 0.5) * p.size;
  return grow([x, -half, x + w, half], pad);
}
function drawLabel(p, defs, o = 1) {
  if (p.box === undefined || !String(p.text).trim() || o <= 0.001) return '';
  const { cr, fill } = labelOf(p.box), b = labelBox(p), w = b[2] - b[0], h = b[3] - b[1];
  return `<rect x="${num(b[0])}" y="${num(b[1])}" width="${num(w)}" height="${num(h)}" rx="${num(Math.min(cr, w / 2, h / 2))}" fill="${paint(fill, defs, b)}"${o < 0.999 ? ` fill-opacity="${num(o)}"` : ''}/>`; // not opacity, which would take a layer of its own
}

function outline(type, p) {
  const sw = p.stroke !== undefined || type === 'line' ? p.sw / 2 + 1 : 1;
  if (type === 'circle') return grow([-p.r, -p.r, p.r, p.r], sw);
  if (type === 'rect' || type === 'ellipse') return grow([-p.w / 2, -p.h / 2, p.w / 2, p.h / 2], sw);
  if (type === 'text') {
    const lines = wrapText(p.text, p), w = Math.max(...lines.map((l) => textWidth(l, p))), h = lines.length * p.size * 1.15;
    const x = { l: 0, r: -w }[p.anchor] ?? -w / 2;
    return grow([x, -h / 2, x + w, h / 2], p.size * 0.35 + sw);
  }
  let b;
  for (const [x, y] of pointsOf(type, p)) b = union(b, [x, y, x, y]);
  return grow(b, sw + (p.arrow > 0 ? p.arrow / 2 : 0));
}

const lengths = new Map();
function lengthOf(subs, key) {
  let len = lengths.get(key);
  if (len === undefined) { len = pathLength(subs); if (lengths.size > 1000) lengths.clear(); lengths.set(key, len); }
  return len;
}

function trimDash(subs, key, trim, dash) {
  const len = lengthOf(subs, key);
  const on = Math.min(1, Math.max(0, trim)) * len;
  // A dashed line keeps its dashes while it draws: repeat the pattern up to the drawn length, then stop.
  const pattern = String(dash ?? '').trim().split(/[\s,]+/).map(Number), cycle = pattern.reduce((a, b) => a + b, 0);
  if (!dash || pattern.some((v) => !(v >= 0)) || !(cycle > 0) || on / cycle > 400) return ` stroke-dasharray="${num(on)} ${num(len + 10)}"`;
  if (pattern.length % 2) pattern.push(...pattern);
  const out = [];
  for (let left = on, i = 0; left > 0; i++) { const v = Math.min(left, pattern[i % pattern.length]); out.push(v); left -= v; }
  if (out.length % 2) out.push(len + 10); else out[out.length - 1] += len + 10;
  return ` stroke-dasharray="${out.map(num).join(' ')}"`;
}

function style(p, defs, stroked, box, fillBox) {
  let s = ` fill="${p.fill === undefined ? (stroked ? 'none' : '#fff') : paint(p.fill, defs, fillBox)}"`;
  if (p.stroke !== undefined || stroked) s += ` stroke="${paint(p.stroke ?? '#fff', defs, box)}" stroke-width="${num(p.sw)}" stroke-linecap="${p.cap === 'flat' ? 'butt' : 'round'}" stroke-linejoin="round"`;
  if (p.dash && p.trim >= 1) s += ` stroke-dasharray="${esc(p.dash)}"`;
  return s;
}

/** Circles, ellipses and rectangles as path data, starting at the top, so their outline can draw itself. */
function asPath(type, p) {
  const w = Math.max(0, type === 'circle' ? p.r * 2 : p.w), h = Math.max(0, type === 'circle' ? p.r * 2 : p.h), x = w / 2, y = h / 2;
  if (!(w > 0.01 && h > 0.01)) return '';
  if (type !== 'rect') return `ellipse ${num(w)} ${num(h)}`;
  const c = Math.max(0, Math.min(p.cr, x, y)), arc = (ax, ay) => (c > 0.01 ? `A${num(c)} ${num(c)} 0 0 1 ${num(ax)} ${num(ay)}` : '');
  return `M${num(c - x)} ${num(-y)}H${num(x - c)}${arc(x, c - y)}V${num(y - c)}${arc(x - c, y)}H${num(c - x)}${arc(-x, y - c)}V${num(c - y)}${arc(c - x, -y)}Z`;
}

const textSize = (p) => ` font-size="${num(p.size)}"${p.ls ? ` letter-spacing="${num(p.ls)}"` : ''}`;
/** Runs in different fonts, one after the other from x. `look` is their shared fill and stroke. */
function drawRuns(runs, p, x, y, look) {
  return runs.map((r) => { const at = x; x += textWidth(r.text, p); return `<text xml:space="preserve" x="${num(at)}" y="${num(y)}"${r.attrs}${textSize(p)}${look}>${esc(r.text)}</text>`; }).join('');
}

function shape(type, p, defs) {
  if (p.trim < 1 && p.stroke !== undefined && ['circle', 'ellipse', 'rect'].includes(type)) {
    const d = asPath(type, p);
    return d && shape('path', { ...p, d, fill: p.fill ?? '#fff' }, defs);
  }
  if (type === 'circle') return `<circle r="${num(Math.max(0, p.r))}"${style(p, defs)}/>`;
  if (type === 'ellipse') return `<ellipse rx="${num(Math.max(0, p.w / 2))}" ry="${num(Math.max(0, p.h / 2))}"${style(p, defs)}/>`;
  if (type === 'rect') {
    const w = Math.max(0, p.w), h = Math.max(0, p.h);
    return w && h ? `<rect x="${num(-w / 2)}" y="${num(-h / 2)}" width="${num(w)}" height="${num(h)}" rx="${num(Math.min(p.cr, w / 2, h / 2))}"${style(p, defs)}/>` : '';
  }
  if (type === 'text') {
    const anchor = { l: 'start', c: 'middle', r: 'end' }[p.anchor] ?? 'middle';
    const lines = wrapText(p.text, p), lh = p.size * 1.15;
    // The baseline offset centres capitals on (x, y), so text aligns with shapes at the same y.
    const y0 = p.size * 0.35 - ((lines.length - 1) * lh) / 2;
    return lines.map((line, i) => {
      const runs = textRuns(line, p), y = y0 + i * lh, blend = [p.fill, p.stroke].some((v) => v !== undefined && paintParts(v).length > 1);
      if (runs.length === 1 && !blend) return `<text xml:space="preserve" y="${num(y)}"${runs[0].attrs} text-anchor="${anchor}"${textSize(p)}${style(p, defs)}>${esc(line)}</text>`;
      const w = textWidth(line, p) - p.ls, x = { l: 0, r: -w }[p.anchor] ?? -w / 2, box = [x, y - p.size * 1.07, x + w, y + p.size * 0.26];
      // In real coordinates, so that outlines of this text can be reused: they have a different box of their own.
      const look = style(p, defs, false, box, box);
      // The renderer places a single run itself: it does not space the letters of every script, and knows which.
      return runs.length === 1 ? `<text xml:space="preserve" y="${num(y)}"${runs[0].attrs} text-anchor="${anchor}"${textSize(p)}${look}>${esc(line)}</text>` : drawRuns(runs, p, x, y, look);
    }).join('');
  }
  // path and line
  const stroked = type === 'line' ? p.fill === undefined : p.stroke !== undefined && p.fill === undefined;
  let subs, d;
  if (type === 'line') {
    d = `M${p.pts.map((q) => q.map(num).join(' ')).join('L')}${p.closed ? 'Z' : ''}`;
    if (p.trim < 1) subs = parsePath(d);
  } else {
    subs = typeof p.d === 'string' ? parsePath(p.d) : p.d.subs;
    d = toD(subs);
  }
  if (p.trim <= 0.0005) return '';
  const box = outline(type, p);
  if (p.arrow > 0 && (p.stroke !== undefined || stroked)) {
    const all = subs ?? parsePath(d), head = arrowHead(all, p);
    if (head) return `${shape(type, { ...p, arrow: undefined, trim: head.trim }, defs)}<path d="${head.d}" fill="${paint(p.stroke ?? '#fff', defs, box)}"/>`;
  }
  if (!(p.trim < 1)) return `<path d="${d}"${style(p, defs, stroked, box)}/>`;
  if (subs.length === 1) return `<path d="${d}"${style(p, defs, stroked, box)}${trimDash(subs, d, p.trim, p.dash)}/>`;
  // Dashes restart on every subpath, so draw each one separately, in turn, with its share of the length.
  const parts = subs.map((s) => ({ d: toD([s]), s: [s] })), sizes = parts.map((q) => lengthOf(q.s, q.d));
  let left = Math.max(0, p.trim) * sizes.reduce((a, b) => a + b, 0), out = p.fill === undefined ? '' : `<path d="${d}" fill="${paint(p.fill, defs)}"/>`;
  const line = { ...p, fill: 'none', stroke: p.stroke ?? (stroked ? '#fff' : undefined) };
  if (line.stroke === undefined) return out || `<path d="${d}"${style(p, defs, stroked, box)}/>`;
  for (const [i, q] of parts.entries()) {
    if (left <= 0.01) break;
    out += `<path d="${q.d}"${style(line, defs, true, box)}${trimDash(q.s, q.d, sizes[i] ? left / sizes[i] : 1, p.dash)}/>`;
    left -= sizes[i];
  }
  return out;
}

/** The head at the end of what is drawn so far, which grows with the first bit of line, and how far the line itself goes: not to the tip, or its blunt end would show there. */
function arrowHead(subs, p) {
  const last = subs.at(-1); if (!last || last.closed) return undefined;
  const sizes = subs.map((s) => lengthOf([s], toD([s]))), total = sizes.reduce((a, b) => a + b, 0), size = sizes.at(-1), on = Math.min(1, p.trim) * total, here = on - (total - size), h = Math.min(p.arrow, here);
  if (!(h > 0.01)) return undefined;
  const d = toD([last]), tip = pointAt(d, here / size), from = pointAt(d, (here - h) / size), way = Math.hypot(tip.x - from.x, tip.y - from.y) > 0.01 ? Math.atan2(tip.y - from.y, tip.x - from.x) : (tip.angle * Math.PI) / 180;
  const corner = (along, side) => `${num(tip.x + Math.cos(way) * along - Math.sin(way) * side)} ${num(tip.y + Math.sin(way) * along + Math.cos(way) * side)}`;
  return { trim: (on - h * 0.7) / total, d: `M${corner(0, 0)}L${corner(-h, h / 2)}L${corner(-h, -h / 2)}Z` };
}

/** Text split into characters or words, each entering and leaving on its own beat. */
function renderPieces(node, p, t, defs, m, canvas, pad) {
  const grow1 = p.size / node.size0, rows = new Map();
  // A gradient spans its whole line, as it does on text that is not split, instead of starting again on every letter.
  for (const { x, y, w } of node.pieces) { const r = rows.get(y); rows.set(y, r ? [Math.min(r[0], x), Math.max(r[1], x + w)] : [x, x + w]); }
  for (const [y, [from, to]] of rows) { const box = [from * grow1, y * grow1 - p.size * 1.07, to * grow1, y * grow1 + p.size * 0.26]; rows.set(y, style(p, defs, false, box, box)); }
  return node.pieces.map((piece, i) => {
    const q = { x: 0, y: 0, s: 1, sy: 1, rot: 0, o: 1, blur: 0, trim: 1 };
    if (!applyPresets(q, node.enter, node.exit, t, i * node.stagger) || q.o <= 0.001 || q.s < 1e-4) return '';
    const x = piece.x * grow1, y = piece.y * grow1, cx = x + (piece.w * grow1) / 2, cy = y - p.size * 0.35;
    const still = !q.x && !q.y && q.s === 1 && q.sy === 1 && !q.rot;
    const box = grow([x, y - p.size, x + piece.w * grow1, y + p.size * 0.4], p.size * 0.3 + effectReach(q));
    const full = mul(m, place(cx + q.x, cy + q.y, q.rot, 0, q.s, q.s * q.sy, cx, cy));
    if (!onScreen(box, full, canvas, pad)) return '';
    const tf = still ? '' : ` transform="translate(${num(cx + q.x)} ${num(cy + q.y)})${q.rot ? `rotate(${num(q.rot)})` : ''}scale(${num(q.s)} ${num(q.s * q.sy)})translate(${num(-cx)} ${num(-cy)})"`;
    const area = filterBox(box, full, canvas, effectReach(q), pad); if (area !== box && isEmpty(area)) return '';
    const limit = effects(q, defs, area) || (q.o < 0.999 && reachesOut(mapBox(box, full), canvas) ? layerLimit(box, full, canvas, pad, defs) : ''); if (limit === undefined) return '';
    const runs = textRuns(piece.text, p), look = `${tf}${q.o < 0.999 ? ` opacity="${num(q.o)}"` : ''}${limit}`;
    if (runs.length > 1) return `<g${look}>${drawRuns(runs, p, x, y, rows.get(piece.y))}</g>`;
    return `<text xml:space="preserve" x="${num(x)}" y="${num(y)}"${look}${runs[0].attrs}${textSize(p)}${rows.get(piece.y)}>${esc(piece.text)}</text>`;
  }).join('');
}

/**
 * Report mistakes a language model cannot see: text that is cut off or overlaps other text, and
 * elements that never show. Works on real screen positions, so groups and cameras are included.
 */
/** Moments when something is most likely to show: inside `show`, after entering, before leaving, at keys. */
function ownMoments(scene, seen) {
  const { dur } = scene, found = new Set(), most = Math.ceil(Math.min(1000, Math.max(120, 600_000 / scene.shapes))), missing = (n) => !seen.has(n) || n.children?.some(missing);
  const walk = (nodes, base) => {
    for (const n of nodes) {
      if (found.size > 3000) return;
      if (!missing(n)) continue;
      const { show, at = 0 } = n.spec, start = base + at, add = (t) => { if (t >= 0 && t < dur) found.add(Math.round(t * 100) / 100); };
      if (show) add(base + (show[0] + Math.min(show[1] ?? dur, dur)) / 2);
      if (n.enter) add(start + n.enter.start + n.enter.length);
      if (n.exit) add(start + n.exit.start - 0.02);
      if (n.flight) for (const t of [0.1, 0.3, 0.6, 1, 1.5, 2.5]) add(start + t);
      // Something that crosses the frame is outside it at both keys.
      (n.spec.k ? [0, ...Object.keys(n.spec.k).map(Number)] : []).sort((a, b) => a - b).forEach((t, i, all) => { add(start + t); if (i) add(start + (t + all[i - 1]) / 2); });
      if (n.children) walk(n.children, start);
    }
  };
  walk(scene.nodes, 0);
  const all = [...found].sort((a, b) => a - b), step = Math.max(1, all.length / most);
  return Array.from({ length: Math.min(all.length, most) }, (_, i) => all[Math.floor(i * step)]);
}

/** Keys that lie beyond the end of the video, with the delays of parents and copies counted in. */
function lateKeys({ nodes, cam, dur }) {
  const first = new Map(); let visits = 0;
  const walk = (list, base, looping, outer) => {
    for (const n of list) {
      const part = n.span ?? outer;
      if (++visits > 5000) return;
      const start = base + (n.spec.at ?? 0), times = Object.keys(n.spec.k ?? {}).map(Number), again = looping || n.spec.loop > 0;
      // Of several copies, the one that gets furthest counts.
      if (times.length) { const at = again ? 0 : start + Math.max(...times) - (part?.from ?? 0), end = part?.length ?? dur, old = first.get(n.where); if (!old || at - end < old.at - old.end) first.set(n.where, { at, end, what: part ? 'its scene' : 'the video', name: n.spec.id ? `"${n.spec.id}"` : n.where }); }
      if (n.camera?.cam.last) first.set(`${n.where}.cam`, { at: n.camera.cam.last, end: n.length, what: 'its scene', name: `${n.where}.cam` });
      if (n.children) walk(n.children, start, again, n.length ? { from: start, length: n.length } : part);
    }
  };
  walk(nodes, 0, false);
  if (cam.last) first.set('cam', { at: cam.last, end: dur, what: 'the video', name: 'cam' });
  if (visits > 5000) return [];
  // Movement that runs on a little past the end is normal.
  return [...first.values()].filter(({ at, end }) => at > end + Math.max(0.5, end * 0.1)).slice(0, 4).map(({ at, name, end, what }) => `${name} has a key at ${num(at)}s, but ${what} ends at ${end}s, so it never gets there`);
}

/** Whether a point lies inside an element that is drawn with the matrix `m`. Its outline is worked out when first asked for. */
function insideOf(node, p, m, box) {
  const { type } = node, ring = (a, b) => Array.from({ length: 32 }, (_, i) => [a * Math.cos((i * Math.PI) / 16), b * Math.sin((i * Math.PI) / 16)]);
  const trace = () => {
    if (type === 'rect') return [[[-p.w / 2, -p.h / 2], [p.w / 2, -p.h / 2], [p.w / 2, p.h / 2], [-p.w / 2, p.h / 2]]];
    if (type === 'circle') return [ring(p.r, p.r)];
    if (type === 'ellipse') return [ring(p.w / 2, p.h / 2)];
    return type === 'line' ? [p.pts] : (typeof p.d === 'string' ? parsePath(p.d) : p.d.subs).map((s) => tracePath({ subs: [s] }));
  };
  let rings;
  return (x, y) => {
    if (x < box[0] || x > box[2] || y < box[1] || y > box[3]) return false;
    rings ??= trace().map((r) => r.map(([a, b]) => [m[0] * a + m[2] * b + m[4], m[1] * a + m[3] * b + m[5]]));
    let winding = 0;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [ax, ay] = r[j], [bx, by] = r[i];
      if (ay <= y !== by <= y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) winding += by > ay ? 1 : -1;
    }
    return winding !== 0;
  };
}

/** The parts of an element that nothing shows through: not outlines and veils. */
function solidParts(node, t, m, out = []) {
  if (out.length > 2000) return out;
  const { type } = node, lt = localTime(node.spec, t), p = propsAt(node, lt);
  if (p.o < 0.9) return out;
  if (node.children) { for (const c of node.children) if (showsAt(c, lt)) solidParts(c, lt, mul(m, matrixOf(propsAt(c, localTime(c.spec, lt)))), out); return out; }
  if (type === 'text' || p.fill === 'none' || (type === 'line' && (!node.spec.closed || p.fill === undefined)) || (type === 'path' && p.fill === undefined && p.stroke !== undefined)) return out;
  const parts = p.fill === undefined ? ['#fff'] : paintParts(p.fill).filter((v) => v === 'none' || parseColor(v));
  if (!parts.every((v) => v !== 'none' && parseColor(v)[3] >= 0.9)) return out;
  const box = bounds(node, p, m);
  if (box) out.push({ box, has: insideOf(node, p, m, box) });
  return out;
}

/**
 * Ground, sky and the like that fill the frame until the camera moves and shows where they end. Not when something
 * else goes on there: a neighbour, something in front, or the wall behind a whole screen. A sky behind ground is no excuse.
 */
function shortBackdrops(scene) {
  const { W, H, dur } = scene, found = new Map(), need = new Map(), inside = (a, b) => a[0] >= b[0] - 2 && a[1] >= b[1] - 2 && a[2] <= b[2] + 2 && a[3] <= b[3] + 2;
  const whole = { camera: scene, nodes: scene.nodes, from: 0, length: dur, paint: scene.bgTrack };
  for (const world of [whole, ...scene.nodes.filter((n) => n.camera).map((n) => ({ camera: n.camera, nodes: n.children.filter((c) => c !== n.back), from: n.spec.at, length: n.length, paint: (t) => propsAt(n.back, t).fill }))]) {
    const shapes = world.nodes.filter((n) => ['rect', 'path', 'line'].includes(n.type));
    for (let i = 0; shapes.length && i < 40; i++) {
      const t = Math.min((world.length * i) / 39, world.length - 0.001), camera = cameraFor(world.camera, t);
      if (!camera) continue;
      let solid;
      const solids = () => (solid ??= world.nodes.flatMap((o, at) => { if (!showsAt(o, t)) return []; const p = propsAt(o, localTime(o.spec, t)), c = camera(p.depth), own = matrixOf(p); return solidParts(o, t, c ? mul(c.m, own) : own).map((s) => ({ ...s, at })); }));
      for (const n of shapes) {
        if (!showsAt(n, t)) continue;
        const p = propsAt(n, localTime(n.spec, t)), cam = camera(p.depth), own = matrixOf(p), rest = cam && p.o >= 0.1 && bounds(n, p, own);
        if (!rest) continue;
        const [left, top, right, bottom] = [rest[0] <= 1, rest[1] <= 1, rest[2] >= W - 1, rest[3] >= H - 1];
        if (!(left && right && (top || bottom)) && !(top && bottom && (left || right))) continue;
        const m = mul(cam.m, own), b = bounds(n, p, m), away = b[0] > W || b[2] < 0; // away: the camera has left it behind
        if (b[1] > H || b[3] < 0 || (typeof p.fill === 'string' && p.fill === world.paint(t))) continue;
        const seen = [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(W, b[2]), Math.min(H, b[3])];
        const gaps = [[left && b[0] > W * 0.01, [0, seen[1], Math.min(W, b[0]), seen[3]], 'wider', -1], [right && b[2] < W * 0.99, [Math.max(0, b[2]), seen[1], W, seen[3]], 'wider', 1], [!away && top && b[1] > H * 0.01, [seen[0], 0, seen[2], b[1]], 'taller', -1], [!away && bottom && b[3] < H * 0.99, [seen[0], b[3], seen[2], H], 'taller', 1]].filter(([open]) => open);
        if (!gaps.length) continue;
        // Several elements may fill a gap together, such as a wall and its floor.
        const at = world.nodes.indexOf(n), fill = solids().filter((x) => x.at !== at && (x.at > at || (left && right && top && bottom) || !inside(seen, x.box))), has = insideOf(n, p, m, b), open = [];
        for (const [, [x0, y0, x1, y1], way, dir] of gaps) {
          const side = way === 'wider', near = fill.filter((f) => f.box[0] <= x1 && f.box[2] >= x0 && f.box[1] <= y1 && f.box[3] >= y0);
          const point = (along, across) => (side ? [x0 + (x1 - x0) * along, y0 + (y1 - y0) * across] : [x0 + (x1 - x0) * across, y0 + (y1 - y0) * along]);
          // Hills are lower at their end than in the middle: what follows need only be as high as they are there.
          const edge = side ? (dir > 0 ? b[2] - (b[2] - b[0]) * 0.02 : b[0] + (b[2] - b[0]) * 0.02) : dir > 0 ? b[3] - (b[3] - b[1]) * 0.02 : b[1] + (b[3] - b[1]) * 0.02;
          const lines = Array.from({ length: 12 }, (_, k) => (k + 0.5) / 12), own = lines.filter((v) => { const [x, y] = point(0, v); return side ? has(edge, y) : has(x, edge); }), across = own.length ? own : lines;
          // A little less height is fine where hills go on, but not along the frame's edge, where a strip of sky would show.
          const rim = side ? [top && y0 <= 1 && lines[0], bottom && y1 >= H - 1 && lines.at(-1)] : [], bare = (k, v) => { const [x, y] = point((k + 0.5) / 24, v); return !near.some((f) => f.has(x, y)); };
          const free = Array.from({ length: 24 }, (_, k) => k).filter((k) => { const gone = across.filter((v) => bare(k, v)); return gone.length > across.length * 0.2 || gone.some((v) => rim.includes(v)); });
          if (!free.length) continue;
          open.push(way);
          // The width that reaches the far end of what is open, also when the camera has left the element behind.
          const far = x0 + ((x1 - x0) * (dir > 0 ? free.at(-1) + 1 : free[0])) / 24;
          if (side && n.type === 'rect' && n.spec.left === undefined && b[2] > b[0]) need.set(n.where, Math.max(need.get(n.where) ?? 0, (p.w * 2 * Math.abs(far - (b[0] + b[2]) / 2)) / (b[2] - b[0])));
        }
        if (away || !open.length) continue;
        const f = found.get(n.where) ?? { name: n.spec.id ? `"${n.spec.id}"` : n.where, where: n.where, at: world.from + t, ways: new Set() };
        for (const way of open) f.ways.add(way);
        found.set(n.where, f);
      }
    }
  }
  return [...found.values()].slice(0, 4).map(({ name, where, at, ways }) => `${name} ends inside the picture at ${at.toFixed(1)}s, because the camera moves; make it ${[...ways].map((way) => (way === 'wider' && need.has(where) ? `wider (w at least ${Math.ceil((need.get(where) * 1.02) / 20) * 20})` : way)).join(' and ')}`);
}

function audit(scene) {
  // Looks are at most 0.13 s apart up to 40 s, so a note does not depend on how long the rest of the video is.
  const { W, H, dur } = scene, samples = Math.max(60, Math.ceil(Math.min(300, dur * 7.5, 60_000 / scene.shapes))), clipped = new Map(), overlaps = new Map(), cutting = new Map(), seen = new Set(), ids = new Map(), numberOf = (node) => ids.get(node) ?? (ids.set(node, ids.size), ids.size - 1);
  // A title "Pulse One" and the same words on the watch below it: then the place in the scene tells which is meant.
  const symbol = (x) => !/[\p{L}\p{N}]{2}/u.test(x.text);
  const short = (x) => (x.node.copy ? undefined : x.id) ?? x.text.slice(0, 24), places = new Map();
  const name = (x) => `"${short(x)}"${places.get(short(x))?.size > 1 ? ` (${x.node.where})` : ''}`;
  for (let i = 0; i < samples; i++) {
    const canvas = [W, H];
    canvas.texts = []; canvas.alpha = 1; canvas.seen = seen;
    renderSvg(scene, (dur * (i + 0.5)) / samples, 1, canvas);
    const texts = canvas.texts.filter((x) => x.alpha > 0.6);
    const nth = new Map(); // copies that look alike are one node, and each stands in a place of its own
    for (const x of texts) {
      const n = nth.get(x.node) ?? 0, key = `${numberOf(x.node)} ${n}`, c = cutting.get(key) ?? { x, still: true, over: 0, at: x.cut?.at }; nth.set(x.node, n + 1);
      c.still &&= Boolean(x.cut) && Math.hypot(x.cut.at[0] - c.at[0], x.cut.at[1] - c.at[1]) < 3; c.over = Math.max(c.over, x.cut?.over ?? 0); cutting.set(key, c);
    }
    for (const x of texts) {
      for (const words of [short(x), x.text.slice(0, 24)]) places.set(words, (places.get(words) ?? new Set()).add(x.node.where));
      if (x.box[2] < 0 || x.box[3] < 0 || x.box[0] > W || x.box[1] > H) continue; // waiting off stage is fine
      const over = Math.max(-x.box[0], -x.box[1], x.box[2] - W, x.box[3] - H), c = clipped.get(x.node) ?? { seen: 0, cut: 0, worst: 0, x, fits: true, looks: new Map() };
      c.seen++;
      c.fits &&= x.box[2] - x.box[0] < W * 0.98 && x.box[3] - x.box[1] < H * 0.98;
      if (!c.looks.has(i)) c.looks.set(i, []);
      c.looks.get(i).push({ eye: x.eye, over: over > 2, mid: [(x.box[0] + x.box[2]) / 2, (x.box[1] + x.box[3]) / 2] });
      if (over > 2) { c.cut++; c.worst = Math.max(c.worst, over); }
      clipped.set(x.node, c);
    }
    for (let a = 0; a < texts.length; a++) for (let b = a + 1; b < texts.length; b++) {
      const p = texts[a], q = texts[b];
      if (p.part !== q.part && p.part && q.part) continue; // one scene replacing another
      if (symbol(p) && symbol(q) && p.loose && q.loose && p.loose !== q.loose && p.loose.where === q.loose.where) continue; // symbols scattered at random are not read
      if (p.text === q.text) continue; // stacking the same words is a deliberate effect
      const w = Math.min(p.box[2], q.box[2]) - Math.max(p.box[0], q.box[0]), h = Math.min(p.box[3], q.box[3]) - Math.max(p.box[1], q.box[1]);
      // Measured against one line, because lines that run into each other cannot be read however many there are.
      const size = (t) => ((t.box[2] - t.box[0]) * (t.box[3] - t.box[1]) * 0.7) / ((t.lines - 1) * 1.15 + 0.7);
      if (w > 0 && h > 0 && (w * h) / Math.min(size(p), size(q)) > 0.12) {
        const key = `${short(p)}\n${p.node.where}\n${short(q)}\n${q.node.where}`, o = overlaps.get(key) ?? { p, q, count: 0, from: (dur * i) / samples };
        o.count++; overlaps.set(key, o);
      }
    }
  }
  for (const t of ownMoments(scene, seen)) { const canvas = [W, H]; canvas.seen = seen; renderSvg(scene, t, 1, canvas); }
  const out = [];
  // When the camera glides past a text that would fit, a smaller size does not help.
  // It glides where it carries the text along by more than 3% of the picture per second. Shaking or a slow zoom does not,
  // nor does a camera that travels along with the text, which then stays where it is in the picture.
  const passed = [], step = dur / samples, reach = Math.max(1, Math.round(0.5 / step)), to = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const gliding = (looks, cut) => [...looks].flatMap(([i, copies]) => copies.map(({ eye, over, mid }, k) => {
    const back = over && eye && invert(eye); if (!back) return false;
    let a = i - reach, b = i + reach; while (!looks.get(a)?.[k]) a++; while (!looks.get(b)?.[k]) b--;
    const [p, q] = [looks.get(a)[k], looks.get(b)[k]]; if (!p.eye || !q.eye) return false;
    const spot = to(back, mid), [u, v] = [to(p.eye, spot), to(q.eye, spot)], fast = (g, h) => Math.hypot(g[0] - h[0], g[1] - h[1]) / Math.max(0.6, (b - a) * step) > W * 0.03;
    return fast(u, v) && fast(p.mid, q.mid);
  })).filter(Boolean).length >= cut / 2;
  for (const { seen: n, cut, worst, x, fits, looks } of clipped.values()) if (cut >= n / 2) fits && gliding(looks, cut) ? passed.push(name(x)) : out.push(`text ${name(x)} runs ${Math.round(worst)}px past the frame edge; reduce size, set wrap or move it`);
  if (passed.length) out.push(`${passed.length > 1 ? 'texts' : 'text'} ${passed.slice(0, 6).join(', ')} ${passed.length > 6 ? `and ${passed.length - 6} more ` : ''}${passed.length > 1 ? 'are' : 'is'} cut off by the frame edge most of the time, because the camera is moving past; let it arrive first and rest there (key the same x and y twice), show the text later, or pin it to the screen with "depth":0`);
  // A list that scrolls is cut by its window now and then. Text that stands still and is always cut was not meant to be.
  const worst = new Map(); for (const c of cutting.values()) if (c.still && c.over > (worst.get(c.x.node)?.over ?? 0)) worst.set(c.x.node, c);
  out.push(...new Set([...worst.values()].map(({ x, over }) => `text ${name(x)} is cut off by the "clip" around it, by ${Math.round(over)}px; make the clip larger or the text smaller`))); // copies with the same words are one mistake
  // Copies made by rep or use share one original, which counts as shown when any copy is. Children
  // are only listed when their parent shows, because otherwise the parent is the thing to fix.
  const shown = new Map(), visited = new Set();
  const collect = (nodes, parent) => {
    for (const n of nodes) {
      if (visited.has(n)) continue;
      visited.add(n);
      const s = shown.get(n.where) ?? { seen: false, id: n.spec.id, parent };
      s.late = scene.lates.get(n.where); s.seen ||= seen.has(n) || n.length > 0; shown.set(n.where, s);
      if (n.children) collect(n.children, n.rep ? parent : n.where);
    }
  };
  collect(scene.nodes);
  for (const [where, s] of shown) if (!s.seen && (s.parent === undefined || shown.get(s.parent).seen)) out.push(`${s.id ? `"${s.id}"` : where} never appears; ${s.late ? `its "in" counts from ${s.late.from}, so it would only come at ${s.late.time}s` : 'check its position, opacity and times'}`);
  // Words scattered by one repeat are one problem, however many pairs of them collide.
  const clouds = new Map();
  for (const o of overlaps.values()) {
    if (!(o.count > 1 && (o.count * dur) / samples > 0.3)) continue;
    const cloud = o.p.loose && o.q.loose && o.p.loose !== o.q.loose && o.p.loose.where === o.q.loose.where ? o.p.loose.where : undefined, c = clouds.get(cloud);
    if (cloud !== undefined && c) c.pairs++; else { const entry = { ...o, pairs: 1, at: out.push('') - 1 }; clouds.set(cloud ?? entry, entry); }
  }
  for (const { p, q, from, pairs, at } of clouds.values()) out[at] = `texts ${name(p)} and ${name(q)} ${pairs > 1 ? `(and ${pairs - 1} more ${pairs > 2 ? 'pairs' : 'pair'} scattered with them) ` : ''}overlap from about ${from.toFixed(1)}s`;
  return out.length > 8 ? [...out.slice(0, 8), `and ${out.length - 8} more`] : out;
}

/**
 * Where an element was d seconds ago: the matrix from its inside to the top of its scene without cameras, its own time,
 * and `edge`, how long ago something could last have broken its way before that: a round of a loop began, a hold key
 * jumped, or it came into view. Undefined when it was not there yet. Siblings share what is found out about their group.
 */
function pastOf(node, past, lead) {
  const quick = {}, known = new Map(), { at = 0, loop, show } = node.spec; let looping;
  return (d) => {
    if (known.has(d)) return known.get(d);
    looping ??= loop > 0 && past(0).t - at + lead >= -1e-9;
    const from = past(d); known.set(d, undefined); if (!from) return undefined;
    // What loops has always been looping, also before the video began: rain is already falling in the first frame.
    const { m, t } = from, lt = looping ? (((t - at) % loop) + loop) % loop : t - at, p = propsAt(node, lt, lead, quick);
    if (show && (t < show[0] || t >= (show[1] ?? Infinity))) return undefined;
    if (node.middle) [p.px, p.py] = node.middle;
    if (!node.pieces && !applyPresets(p, node.enter, node.exit, lt)) return undefined;
    let edge = from.edge ?? Infinity; const broke = (ago) => { if (ago >= 0) edge = Math.min(edge, d + ago); };
    if (looping) broke(lt); if (show) broke(t - show[0]); if (node.enter) broke(lt - node.enter.start);
    for (const time of node.holds ?? []) broke(lt - time);
    const found = { m: mul(m, matrixOf(p)), t: lt, edge }; known.set(d, found); return found;
  };
}

/** How wide the strokes of an element are. A flat line has no height of its own. */
function strokeOf(node, p, given) {
  const sw = node.spec.sw !== undefined || node.tracks.sw ? p.sw : given;
  if (node.children) return Math.max(0, ...node.children.map((c) => { const q = propsAt(c, 0); return strokeOf(c, q, sw) * Math.abs(q.s) * Math.min(Math.abs(q.sx), Math.abs(q.sy)); }));
  return node.type === 'line' || (p.stroke !== undefined && !/^\s*none\s*$/i.test(p.stroke)) ? sw ?? p.sw : 0;
}

/** The colour for a tail at time t of the element. A group without its own takes that of its largest child in view. */
function tintOf(node, p, colours, t) {
  const seen = (v) => { if (v === undefined) return undefined; const [c] = paintParts(v).filter((c) => parseColor(c)?.[3] > 0).sort((x, y) => parseColor(y)[3] - parseColor(x)[3]); return c; };
  const own = seen(p.fill) ?? seen(p.stroke); if (own) return own;
  if (!node.children) return seen(colours.fill) ?? seen(colours.stroke) ?? (p.fill === undefined ? '#fff' : undefined); // white unless told otherwise
  node.bySize ??= node.children.map((c) => { const q = propsAt(c, 0), b = bounds(c, q, matrixOf(q)); return { c, area: b ? (b[2] - b[0]) * (b[3] - b[1]) : 0 }; }).sort((x, y) => y.area - x.area).map(({ c }) => c);
  for (const c of node.bySize) {
    const lt = localTime(c.spec, t), q = showsAt(c, t) ? propsAt(c, lt) : { o: 0 }, found = q.o > 0.3 ? tintOf(c, q, colours, lt) : undefined;
    if (found) return found;
  }
  return undefined;
}

/** A tapering tail along the way an element came, in the coordinates of its parent. */
function tailOf(node, t, parent, canvas, camera, colours, lead, pad, past) {
  const { spec } = node;
  if (isWaiting(node, t, lead)) return null;
  const lt = localTime(spec, t, lead), p = propsAt(node, lt, lead);
  if (!applyPresets(p, node.enter, node.exit, lt) || p.o <= 0.01) return null;
  let size = node.children ? (node.extent ??= fullBounds(node, p, [1, 0, 0, 1, 0, 0])) : bounds(node, p, [1, 0, 0, 1, 0, 0]);
  if (size && node.children && p.clip !== undefined) size = meet(size, clipOf(p).box); // not kept, as it can change
  if (!size) return null;
  // Circles and rectangles are as wide in the middle as their box. Other shapes are not, and the tail would stick out beside them.
  const thin = node.type === 'line' && (p.fill === undefined || /^\s*none\s*$/i.test(p.fill)), full = ['circle', 'ellipse', 'rect'].includes(node.type) ? 1 : 0.5;
  const stroke = strokeOf(node, p, colours.sw), wide = Math.min(size[2] - size[0], size[3] - size[1]) * full;
  const thick = ((thin ? stroke : Math.max(wide, stroke)) / 2) * Math.min(Math.abs(p.s * p.sx), Math.abs(p.s * p.sy));
  if (!(thick > 0.1)) return null; // it has shrunk to nothing
  const mid = [(size[0] + size[2]) / 2, (size[1] + size[3]) / 2], before = pastOf(node, past, lead), home = invert(past(0).m); if (!home || !before(0)) return null;
  const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], at = (d) => { const q = before(d); return q && apply(home, apply(q.m, mid)); }, gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // The tail ends where the way was broken. A loop that ends where it began, such as an orbit, does not break it.
  let length = node.flight ? Math.min(node.trail, lt - 1e-9) : node.trail;
  for (let n = 0, { edge } = before(0); edge < length && n < 40; n++) {
    const [a, b] = [at(Math.max(0, edge - 1e-5)), at(edge + 1e-5)];
    if (!a || !b || gap(a, b) > 3) { length = edge - 1e-5; break; }
    ({ edge } = before(edge + 1e-5));
  }
  if (length < 1e-3) return null;
  const trace = () => Array.from({ length: 9 }, (_, i) => at((length * i) / 8));
  let line = trace(); if (!line.every(Boolean)) return null;
  // Where it first stood still, the tail begins where it set off, so that it still comes to a point.
  if (!node.flight && gap(line[7], line[8]) < 0.5) {
    const rest = line[8]; let lo = 0, hi = (length * 7) / 8;
    for (let n = 0; n < 12; n++) { const m = (lo + hi) / 2; if (gap(at(m) ?? rest, rest) < 0.5) hi = m; else lo = m; }
    length = hi; line = trace(); if (length < 1e-3 || !line.every(Boolean)) return null;
  }
  if (line.some(([x, y]) => !(Math.abs(x) < FAR && Math.abs(y) < FAR))) return null;
  const left = [], right = [];
  for (let i = 0, nx = 0, ny = 0; i < 8; i++) {
    const [x, y] = line[i], [ax, ay] = line[Math.max(0, i - 1)], [bx, by] = line[i + 1], d = Math.hypot(ax - bx, ay - by), w = thick * (1 - i / 8);
    if (d > 0.01) [nx, ny] = [(by - ay) / d, (ax - bx) / d]; // where it stood still, the last direction goes on
    left.push([x + nx * w, y + ny * w]); right.unshift([x - nx * w, y - ny * w]);
  }
  if (line.every(([x, y]) => Math.hypot(x - line[0][0], y - line[0][1]) < 0.5)) return null;
  const pts = [...left, line[8], ...right], cam = camera?.(p.depth), m = cam?.m ?? [1, 0, 0, 1, 0, 0];
  const box = pts.reduce((b, [x, y]) => union(b, [x, y, x, y]), undefined);
  if (!onScreen(box, mul(parent, m), canvas, pad)) return null;
  const path = `<path d="M${pts.map(([x, y]) => `${num(x)} ${num(y)}`).join('L')}Z" fill="${ink(tintOf(node, p, colours, lt) ?? '#fff')}" fill-opacity="${num(p.o * 0.5)}"/>`; // not opacity, which would cost a layer for each
  return { svg: cam?.tf ? `<g transform="${cam.tf}">${path}</g>` : path, box: mapBox(box, m) };
}
function isWaiting({ spec, thrown }, t, lead) {
  if (spec.show && (t < spec.show[0] || t >= (spec.show[1] ?? Infinity))) return true;
  if (spec.loop > 0 && spec.at > 0 && t - spec.at + lead < -1e-9) return true; // "rain from 4s" must not hang in the air before that
  return Boolean(thrown) && t - (spec.at ?? 0) + (spec.loop > 0 ? lead : 0) < -1e-9; // nor a pile of sparks before the bang, or before their group starts
}

/** Returns { svg, box } with the box in the parent's coordinates, or null when nothing shows. */
function renderNode(node, t, defs, parent, canvas, camera, colours = {}, lead = 0, pad = 0, past = (d) => ({ m: [1, 0, 0, 1, 0, 0], t: t - d })) {
  const body = renderBody(node, t, defs, parent, canvas, camera, colours, lead, pad, past), tail = node.trail ? tailOf(node, t, parent, canvas, camera, colours, lead, pad, past) : null;
  return body && tail ? { svg: tail.svg + body.svg, box: union(tail.box, body.box) } : body ?? tail;
}
function renderBody(node, t, defs, parent, canvas, camera, colours, lead, pad, past) {
  const { spec } = node;
  if (isWaiting(node, t, lead)) return null;
  const lt = localTime(spec, t, lead);
  const p = propsAt(node, lt, lead);
  if (node.middle) [p.px, p.py] = node.middle;
  if (!node.pieces && !applyPresets(p, node.enter, node.exit, lt)) return null;
  const sx = p.s * p.sx, sy = p.s * p.sy;
  if (p.o <= 0.001 || Math.abs(sx) < 1e-4 || Math.abs(sy) < 1e-4) return null;
  const cam = camera?.(p.depth), own = matrixOf(p);
  const local = cam ? mul(cam.m, own) : own, full = mul(parent, local);
  const shadows = defs.shadows, clip = p.clip === undefined ? undefined : clipOf(p), firstText = canvas.texts?.length;
  let inner, box;
  if (node.children) {
    inner = '';
    const alpha = canvas.alpha, inside = leadFor(node, lead), own = (k) => (spec[k] !== undefined || node.tracks[k] || node.osc.some(([o]) => o === k) ? p[k] : colours[k]);
    const passed = { fill: p.fill ?? colours.fill, stroke: p.stroke ?? colours.stroke, sw: own('sw'), dash: own('dash'), cap: own('cap') };
    // A child just outside the frame still matters when this group's glow, blur or shadow reaches in.
    const reach = Math.min(Math.max(...canvas), pad + effectReach(p) * zoomOf(full));
    const { part, loose, eye, window } = canvas, moved = node.camera && cameraFor(node.camera, lt);
    if (canvas.texts) { canvas.alpha *= p.o; if (node.length) canvas.part = node; if (node.loose) canvas.loose = node; canvas.eye = cam?.m ?? eye; }
    if (clip && canvas.seen) { const w = mapBox(clip.box, full); canvas.window = (window ? meet(window, w) : w) ?? [0, 0, 0, 0]; }
    const before = node.length ? undefined : pastOf(node, past, lead); // a scene that slides in leaves no tails
    for (const c of node.children) {
      const texts = canvas.texts?.length, r = renderNode(c, lt, defs, full, canvas, moved, passed, inside, reach, before);
      if (!r) continue;
      if (clip && !meet(r.box, clip.box)) { if (canvas.texts) canvas.texts.length = texts; continue; }
      inner += r.svg; box = union(box, r.box);
    }
    canvas.alpha = alpha; canvas.part = part; canvas.loose = loose; canvas.eye = eye; canvas.window = window;
  } else {
    // A colour on a group applies to children that do not set their own. Lines and outlined paths stay unfilled.
    if (p.fill === undefined && p.stroke === undefined) {
      if (node.type !== 'line') p.fill = colours.fill;
      p.stroke = colours.stroke ?? (node.type === 'line' ? colours.fill : undefined);
    }
    if (colours.sw !== undefined && spec.sw === undefined && !node.tracks.sw) p.sw = colours.sw;
    p.dash ??= colours.dash;
    p.cap ??= colours.cap;
    // A single straight line has no inside, so a fill can only have meant its colour.
    if (node.type === 'line' && p.stroke === undefined && p.fill !== undefined && p.pts.length === 2) { p.stroke = p.fill; p.fill = undefined; }
    box = outline(node.type, p);
    if (node.type === 'text' && canvas.texts) {
      const q = { ...DEFAULTS };
      const showing = !node.pieces || applyPresets(q, node.enter, node.exit, lt, (node.pieces.length / 2) * node.stagger);
      const lines = wrapText(p.text, p).length, trimmed = [box[0] + p.size * 0.35, box[1] + p.size * (0.35 + 0.2), box[2] - p.size * 0.35, box[3] - p.size * (0.35 + 0.2)];
      const r = { ...DEFAULTS }, whole = !node.pieces || [0, node.pieces.length - 1].every((i) => applyPresets(r, node.enter, node.exit, lt, i * node.stagger));
      if (lines && showing) canvas.texts.push({ node, lines, whole: whole && r.o > 0.95, part: canvas.part, loose: canvas.loose, eye: cam?.m ?? canvas.eye, full, colour: parseColor(p.fill ?? '#fff') ?? undefined, faint: paintParts(p.fill ?? '#fff').some((c) => (parseColor(c)?.[3] ?? 1) < 0.35), size: p.size * zoomOf(full), plain: (fill) => shape('text', { ...p, fill, stroke: undefined, dash: undefined }, new Defs()), id: spec.id, text: String(p.text), alpha: canvas.alpha * p.o * q.o, box: mapBox(trimmed, full) });
    }
    if (node.type === 'text' && p.box !== undefined) box = union(box, grow(labelBox(p), 1));
    if (node.pieces) box = grow(box, 150); // pieces travel while they enter and leave
    if (!onScreen(grow(box, effectReach(p)), full, canvas, pad)) return null;
    inner = node.pieces ? renderPieces(node, p, lt, defs, full, canvas, pad) : shape(node.type, p, defs);
    if (node.type === 'text' && p.box !== undefined) {
      // Letters that come one by one: the box comes with the first and goes with the last.
      const o = node.pieces ? Math.max(...[0, node.pieces.length - 1].map((i) => { const q = { ...DEFAULTS }; return applyPresets(q, node.enter, node.exit, lt, i * node.stagger) ? q.o : 0; })) : 1;
      inner = drawLabel(p, defs, o) + inner;
    }
  }
  if (!inner) return null;
  if (clip) {
    clipTexts(canvas, firstText, clip, full);
    const whole = box; if (!(box = meet(box, clip.box)) || !onScreen(grow(box, effectReach(p)), full, canvas, pad)) return null;
    if (!(inner = clipped(inner, clip.d, box, whole, full, canvas, pad + effectReach(p) * zoomOf(full), defs))) return null; // inside the glow and shadow, which then follow the cut shape
  }
  box = grow(box, effectReach(p));
  if (!onScreen(box, full, canvas, pad)) return null;
  if (canvas.seen && onScreen(box, full, canvas) && (!canvas.window || meet(mapBox(box, full), canvas.window))) canvas.seen.add(node);
  let tf = `translate(${num(p.x + p.px)} ${num(p.y + p.py)})`;
  if (p.land) tf += `scale(${num(p.land[0])} ${num(p.land[1])})`;
  if (p.rot) tf += `rotate(${num(p.rot)})`;
  if (p.skew) tf += `skewX(${num(p.skew)})`;
  if (sx !== 1 || sy !== 1) tf += `scale(${num(sx)} ${num(sy)})`;
  if (p.px || p.py) tf += `translate(${num(-p.px)} ${num(-p.py)})`;
  const svg = layer(`${cam?.tf ?? ''}${tf}`, inner, p, box, full, parent, canvas, pad, defs, defs.shadows > shadows); return svg ? { svg, box: mapBox(box, local) } : null;
}

/** How the camera moves elements at time t, by their depth; undefined while it is in its place. */
function cameraFor(scene, t) {
  const { W, H } = scene, c = cameraAt(scene, t);
  if (c.x === W / 2 && c.y === H / 2 && c.s === 1 && !c.rot) return undefined;
  // depth 0 is pinned to the screen (titles), 1 moves with the world, between is distant background.
  return (depth) => {
    if (!depth) return undefined;
    const z = Math.max(0.01, 1 + (c.s - 1) * depth);
    const px = W / 2 + (c.x - W / 2) * depth, py = H / 2 + (c.y - H / 2) * depth;
    return { m: place(W / 2, H / 2, -c.rot, 0, z, z, px, py), tf: `translate(${num(W / 2)} ${num(H / 2)})scale(${num(z)})${c.rot ? `rotate(${num(-c.rot)})` : ''}translate(${num(-px)} ${num(-py)})` };
  };
}

function renderSvg(scene, t, scale = 1, canvas = [scene.W * scale, scene.H * scale]) {
  const { W, H } = scene, defs = new Defs(), camera = cameraFor(scene, t);
  const back = `<rect width="${W}" height="${H}" fill="${paint(scene.bgTrack(t), defs)}"/>`;
  const body = scene.nodes.map((n) => renderNode(n, t, defs, [scale, 0, 0, scale, 0, 0], canvas, camera)?.svg ?? '').join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W * scale)}" height="${Math.round(H * scale)}" viewBox="0 0 ${W} ${H}">${defs}${back}${body}</svg>`;
}
