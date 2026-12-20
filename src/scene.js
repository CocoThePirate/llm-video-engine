// Scene compiler: validates the compact JSON spec and turns any time t into an SVG string.
import { makeTrack, EASES } from './tween.js';
import { parsePath, pathLength, pointAt, toD } from './path.js';
import { esc, fontAttrs, layoutPieces, textWidth, wrapText } from './fonts.js';
import { applyPresets, parsePreset } from './presets.js';
import { parseFall, planFall } from './physics.js';
import { checkAudio } from './audio.js';

const COMMON = ['id', 't', 'k', 'x', 'y', 's', 'sx', 'sy', 'rot', 'skew', 'px', 'py', 'o', 'fill', 'stroke', 'sw', 'dash', 'trim', 'blur', 'shadow', 'glow', 'osc', 'at', 'loop', 'show', 'depth', 'in', 'out', 'fall', 'rep', 'along', 'p', 'turn'];
const TYPES = {
  circle: ['r'],
  ellipse: ['w', 'h'],
  rect: ['w', 'h', 'cr'],
  path: ['d'],
  line: ['pts', 'closed'],
  text: ['text', 'size', 'font', 'weight', 'anchor', 'ls', 'italic', 'wrap', 'split', 'stagger', 'n'],
  group: ['el'],
  use: ['ref'],
};
const REQUIRED = { circle: ['r'], ellipse: ['w', 'h'], rect: ['w', 'h'], path: ['d'], line: ['pts'], text: ['text'], group: ['el'], use: ['ref'] };
const ALL_PROPS = new Set([...COMMON, ...Object.values(TYPES).flat()]);
const NOT_KEYABLE = new Set(['id', 't', 'k', 'el', 'ref', 'osc', 'at', 'loop', 'show', 'font', 'anchor', 'closed', 'fall', 'rep', 'along', 'turn', 'in', 'out', 'wrap', 'split', 'stagger']);
const DEFAULTS = { x: 0, y: 0, s: 1, sx: 1, sy: 1, rot: 0, skew: 0, px: 0, py: 0, o: 1, sw: 4, trim: 1, blur: 0, depth: 1, cr: 0, size: 48, weight: 400, ls: 0 };
const NUMERIC = new Set([...Object.keys(DEFAULTS), 'r', 'w', 'h', 'at', 'loop', 'wrap', 'stagger', 'p', 'n']);
const TOP = ['size', 'fps', 'dur', 'bg', 'defs', 'el', 'cam', 'audio', 'title', 'mblur'];
export const LIMITS = { dur: 120, pixels: 3840 * 2160, fps: 120 };

const num = (n) => String(Math.round(n * 1000) / 1000);

export class SceneError extends Error {
  constructor(problems) {
    super(`Scene has ${problems.length} problem(s):\n- ${problems.slice(0, 12).join('\n- ')}`);
    this.problems = problems;
  }
}

function nearest(word, options) {
  const dist = (a, b) => {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = row[0]; row[0] = i;
      for (let j = 1; j <= b.length; j++) { const tmp = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; }
    }
    return row[b.length];
  };
  const best = [...options].map((o) => [dist(word, o), o]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= 2 ? ` (did you mean "${best[1]}"?)` : '';
}

/** Turn base props plus a `k` map of time -> changed props into one track per property. */
function buildTracks(base, k, where, problems) {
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
      if (!ALL_PROPS.has(p)) { problems.push(`${where}.k["${raw}"]: unknown property "${p}"${nearest(p, ALL_PROPS)}`); continue; }
      if (NOT_KEYABLE.has(p)) { problems.push(`${where}.k["${raw}"]: "${p}" cannot be animated`); continue; }
      if (NUMERIC.has(p) && !Number.isFinite(v)) { problems.push(`${where}.k["${raw}"].${p} must be a number`); continue; }
      (lists[p] ||= []).push({ t, v, e: Object.hasOwn(EASES, e ?? '') ? e : undefined });
    }
  }
  for (const [p, list] of Object.entries(lists)) {
    // A static value the author wrote is an implicit key at 0, so {x:100, k:{1:{x:500}}} moves
    // from 100 to 500. Without one, the first key's value holds from the start: an element keyed
    // {"3":{"o":0},"3.4":{"o":1}} must stay hidden until 3s, not fade out from the default of 1.
    if (list[0].t > 0 && base[p] !== undefined) list.unshift({ t: 0, v: base[p] });
    tracks[p] = makeTrack(p, list);
  }
  return tracks;
}

function compileElement(spec, where, ctx) {
  const { problems } = ctx;
  if (!spec || typeof spec !== 'object') { problems.push(`${where} must be an object`); return null; }
  const type = spec.t;
  if (!Object.hasOwn(TYPES, type ?? '')) { problems.push(`${where}: unknown type t:"${type}"; use ${Object.keys(TYPES).join(', ')}`); return null; }
  const name = spec.id ? `${where}(${spec.id})` : where;
  const allowed = new Set([...COMMON, ...TYPES[type]]);
  for (const [p, v] of Object.entries(spec)) {
    if (!allowed.has(p)) problems.push(`${name}: unknown property "${p}" for ${type}${nearest(p, allowed)}`);
    else if (NUMERIC.has(p) && !Number.isFinite(v)) problems.push(`${name}.${p} must be a number`);
  }
  for (const p of REQUIRED[type]) if (spec[p] === undefined && !Object.values(spec.k || {}).some((c) => c?.[p] !== undefined)) problems.push(`${name}: ${type} needs "${p}"`);
  const tracks = buildTracks(spec, spec.k, name, problems);
  if (type === 'path') {
    for (const d of [spec.d, ...Object.values(spec.k || {}).map((c) => c?.d)]) {
      if (d === undefined) continue;
      try { parsePath(String(d)); } catch (err) { problems.push(`${name}.d: ${err.message}`); }
    }
  }
  if (spec.along !== undefined) try { pointAt(String(spec.along), 0); } catch (err) { problems.push(`${name}.along: ${err.message}`); }
  const node = { type, spec, tracks, osc: Object.entries(spec.osc || {}) };
  if (spec.in !== undefined) node.enter = parsePreset(spec.in, `${name}.in`, problems);
  if (spec.out !== undefined) node.exit = parsePreset(spec.out, `${name}.out`, problems);
  if (spec.fall !== undefined) {
    const fall = parseFall(spec.fall, name, problems);
    // Shapes land on their underside; groups and paths land on their own origin.
    node.half = type === 'circle' ? spec.r : type === 'rect' || type === 'ellipse' ? spec.h / 2 : 0;
    if (tracks.y) problems.push(`${name}: use either fall or keyed y, not both`);
    if (fall) node.fall = planFall(fall, (spec.y ?? 0) + node.half);
  }
  if (spec.split !== undefined && !['char', 'word'].includes(spec.split)) problems.push(`${name}.split must be "char" or "word"`);
  const unit = spec.split ?? (node.enter?.name === 'type' ? 'char' : undefined);
  if (type === 'text' && unit && !COUNTER.test(spec.text) && typeof spec.text === 'string' && !tracks.text) {
    node.size0 = tracks.size ? tracks.size(0) : spec.size ?? DEFAULTS.size;
    node.pieces = layoutPieces(spec.text, { ...DEFAULTS, ...spec, size: node.size0 }, unit);
    // Typing spreads the characters over the preset's duration; other presets overlap.
    node.stagger = spec.stagger ?? (node.enter?.name === 'type' ? node.enter.length / Math.max(1, node.pieces.length) : unit === 'char' ? 0.03 : 0.1);
  }
  for (const [p, o] of node.osc) if (!NUMERIC.has(p) || !Array.isArray(o) || !o.every(Number.isFinite) || !(o[1] > 0)) problems.push(`${name}.osc.${p} must be [amplitude, period, phase?, from?, to?] on a numeric property`);
  if (type === 'group') node.children = compileList(spec.el, `${name}.el`, ctx);
  if (type === 'use') {
    if (!Object.hasOwn(ctx.defs, spec.ref ?? '')) problems.push(`${name}: no def named "${spec.ref}"`);
    else node.children = ctx.resolveDef(spec.ref, name);
  }
  return node;
}

function compileList(list, where, ctx) {
  if (!Array.isArray(list)) { ctx.problems.push(`${where} must be an array`); return []; }
  return list.flatMap((s, i) => {
    const node = compileElement(s, `${where}[${i}]`, ctx);
    return !node ? [] : s.rep === undefined ? [node] : repeat(node, s.rep, `${where}[${i}].rep`, ctx);
  });
}

const REP = ['n', 'x', 'y', 'cols', 'rot', 's', 'at', 'jit'];
/** Wrap copies of a node in groups that shift, turn, scale and delay each one. */
function repeat(node, rep, where, ctx) {
  const { n, x = 0, y = 0, cols, rot = 0, s = 1, at = 0, jit = [] } = rep || {};
  const bad = Object.keys(rep || {}).find((k) => !REP.includes(k));
  if (bad) ctx.problems.push(`${where}: unknown property "${bad}"; use ${REP.join(', ')}`);
  if (!Number.isInteger(n) || n < 1 || n > 500 || ![x, y, rot, s, at].every(Number.isFinite) || (cols !== undefined && !(cols >= 1)) || !Array.isArray(jit) || !jit.every(Number.isFinite)) {
    ctx.problems.push(`${where} needs n (1 to 500) and numbers, e.g. {"n":5,"x":120,"at":0.1}`);
    return [];
  }
  // Scattered but repeatable: the same scene always renders the same way.
  const rand = (i, salt) => { const v = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453; return 2 * (v - Math.floor(v)) - 1; };
  return Array.from({ length: n }, (_, i) => {
    const col = cols ? i % cols : i, row = cols ? Math.floor(i / cols) : i;
    return {
      type: 'group', tracks: {}, osc: [], children: [node],
      spec: { id: i ? undefined : node.spec.id, depth: node.spec.depth, at: at * i, rot: rot * i, s: s ** i, x: col * x + (jit[0] || 0) * rand(i, 1), y: row * y + (jit[1] || 0) * rand(i, 2) },
    };
  });
}

export function compileScene(input) {
  const problems = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new SceneError(['scene must be a JSON object']);
  for (const key of Object.keys(input)) if (!TOP.includes(key)) problems.push(`unknown top-level key "${key}"${nearest(key, TOP)}`);
  const [W, H] = Array.isArray(input.size) ? input.size : [1280, 720];
  const fps = input.fps ?? 60, dur = input.dur;
  if (!(Number.isInteger(W) && Number.isInteger(H) && W >= 16 && H >= 16 && W % 2 === 0 && H % 2 === 0 && W * H <= LIMITS.pixels)) problems.push('size must be two even integers, up to 3840x2160');
  if (!(dur > 0 && dur <= LIMITS.dur)) problems.push(`dur must be seconds between 0 and ${LIMITS.dur}`);
  if (!(fps >= 1 && fps <= LIMITS.fps)) problems.push(`fps must be 1 to ${LIMITS.fps}`);

  const mblur = input.mblur ?? 0;
  if (!(mblur >= 0 && mblur <= 1)) problems.push('mblur must be 0 to 1 (0.5 looks like film)');
  checkAudio(input.audio, problems);
  const defs = input.defs || {}, compiled = {}, active = new Set();
  const ctx = {
    problems, defs,
    resolveDef(ref, where) {
      if (active.has(ref)) { problems.push(`${where}: def "${ref}" uses itself`); return []; }
      if (!compiled[ref]) { active.add(ref); compiled[ref] = compileList(defs[ref], `defs.${ref}`, ctx); active.delete(ref); }
      return compiled[ref];
    },
  };
  const nodes = compileList(input.el, 'el', ctx);
  const ids = new Set();
  for (const { spec } of nodes) if (spec.id) { if (ids.has(spec.id)) problems.push(`duplicate id "${spec.id}"`); ids.add(spec.id); }

  const camBase = { x: W / 2, y: H / 2, s: 1, rot: 0 };
  const { k: camKeys, osc: camOsc, ...camSpec } = input.cam || {};
  for (const p of Object.keys(camSpec)) if (!(p in camBase)) problems.push(`cam: unknown property "${p}"; use x, y, s, rot, k, osc`);
  const cam = { spec: { ...camBase, ...camSpec }, tracks: buildTracks({ ...camBase, ...camSpec }, camKeys, 'cam', problems), osc: Object.entries(camOsc || {}) };
  const bg = input.bg ?? '#000';
  const bgTrack = typeof bg === 'object' ? buildTracks({}, Object.fromEntries(Object.entries(bg).map(([t, v]) => [t, { fill: v }])), 'bg', problems).fill : () => bg;

  if (problems.length) throw new SceneError(problems);
  const scene = { W, H, fps, dur, frames: Math.max(1, Math.round(dur * fps)), nodes, cam, bgTrack };
  return { W, H, fps, dur, frames: scene.frames, audio: input.audio, mblur, warnings: findClippedText(scene), svgAt: (t, scale) => renderSvg(scene, t, scale) };
}

// "{n}" shows the animated number n; "{n:1}" keeps one decimal.
const COUNTER = /\{n(?::(\d))?\}/;
function formatText(p) {
  return String(p.text).replace(new RegExp(COUNTER, 'g'), (_, digits = 0) => (p.n ?? 0).toLocaleString('en-US', { minimumFractionDigits: Number(digits), maximumFractionDigits: Number(digits) }));
}

function propsAt(node, t) {
  const p = { ...DEFAULTS, ...node.spec };
  for (const name in p) if (p[name] === undefined) p[name] = DEFAULTS[name];
  for (const name in node.tracks) p[name] = node.tracks[name](t);
  for (const [name, [amp, period, phase = 0, from = -Infinity, to = Infinity]] of node.osc) {
    // Fade in and out of the window over a quarter second, so a walk cycle settles instead of snapping.
    const gate = Math.min(1, Math.max(0, (t - from) / 0.25), Math.max(0, (to - t) / 0.25));
    if (gate > 0) p[name] = (p[name] ?? 0) + amp * gate * Math.sin((2 * Math.PI * t) / period + phase * 2 * Math.PI);
  }
  if (p.along) {
    const q = pointAt(p.along, p.p ?? 0);
    p.x += q.x; p.y += q.y;
    if (p.turn) p.rot += q.angle;
  }
  if (node.type === 'text') p.text = formatText(p);
  if (node.fall) {
    const f = node.fall(t);
    p.sx *= f.sx; p.sy *= f.sy;
    p.y = f.bottom - node.half * f.sy;
  }
  return p;
}

/** Gradients and filters are collected per frame and de-duplicated. */
class Defs {
  constructor() { this.map = new Map(); }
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

function paint(value, defs) {
  const parts = String(value).trim().split(/\s+/);
  if (parts.length === 1) return esc(value);
  const kind = parts.shift();
  let head = '<radialGradient id="ID">', tail = '</radialGradient>';
  if (kind === 'lin') {
    const a = (parseFloat(parts.shift()) * Math.PI) / 180, dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
    head = `<linearGradient id="ID" x1="${num(0.5 - dx)}" y1="${num(0.5 - dy)}" x2="${num(0.5 + dx)}" y2="${num(0.5 + dy)}">`;
    tail = '</linearGradient>';
  }
  return defs.add(head + parts.map((c, i) => `<stop offset="${num(i / Math.max(1, parts.length - 1))}" stop-color="${esc(c)}"/>`).join('') + tail);
}

const REGION = 'x="-60%" y="-60%" width="220%" height="220%"';
function effects(p, defs) {
  let body = '', input = 'SourceGraphic';
  if (p.blur > 0.05) { body += `<feGaussianBlur in="${input}" stdDeviation="${num(p.blur)}" result="b"/>`; input = 'b'; }
  if (p.glow) {
    const [size, color] = String(p.glow).split(/\s+/);
    body += `<feGaussianBlur in="${input}" stdDeviation="${num(Number(size))}" result="g0"/>`;
    if (color) body += `<feFlood flood-color="${esc(color)}"/><feComposite in2="g0" operator="in" result="g0"/>`;
    body += `<feMerge result="g"><feMergeNode in="g0"/><feMergeNode in="g0"/><feMergeNode in="${input}"/></feMerge>`;
    input = 'g';
  }
  if (p.shadow) {
    const [dx, dy, sd, color = '#0008'] = String(p.shadow).split(/\s+/);
    body += `<feGaussianBlur in="${input}" stdDeviation="${num(Number(sd))}"/><feOffset dx="${num(Number(dx))}" dy="${num(Number(dy))}" result="s0"/><feFlood flood-color="${esc(color)}"/><feComposite in2="s0" operator="in" result="s"/><feMerge><feMergeNode in="s"/><feMergeNode in="${input}"/></feMerge>`;
  }
  return body ? ` filter="${defs.add(`<filter id="ID" ${REGION}>${body}</filter>`)}"` : '';
}

const lengths = new Map();
function trimDash(subs, key, trim) {
  let len = key && lengths.get(key);
  if (!len) { len = pathLength(subs); if (key) { if (lengths.size > 1000) lengths.clear(); lengths.set(key, len); } }
  const on = Math.min(1, Math.max(0, trim)) * len;
  return ` stroke-dasharray="${num(on)} ${num(len + 10)}"`;
}

function style(p, defs, stroked) {
  let s = ` fill="${p.fill === undefined ? (stroked ? 'none' : '#fff') : paint(p.fill, defs)}"`;
  if (p.stroke !== undefined || stroked) s += ` stroke="${paint(p.stroke ?? '#fff', defs)}" stroke-width="${num(p.sw)}" stroke-linecap="round" stroke-linejoin="round"`;
  if (p.dash && p.trim >= 1) s += ` stroke-dasharray="${esc(p.dash)}"`;
  return s;
}

function shape(type, p, defs) {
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
    const attrs = `${fontAttrs(p)} font-size="${num(p.size)}" text-anchor="${anchor}"${p.ls ? ` letter-spacing="${num(p.ls)}"` : ''}${style(p, defs)}`;
    return lines.map((line, i) => `<text xml:space="preserve" y="${num(y0 + i * lh)}"${attrs}>${esc(line)}</text>`).join('');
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
  const trim = p.trim < 1 ? trimDash(subs, d, p.trim) : '';
  return p.trim <= 0.0005 ? '' : `<path d="${d}"${style(p, defs, stroked)}${trim}/>`;
}

/** Text split into characters or words, each entering and leaving on its own beat. */
function renderPieces(node, p, t, defs) {
  const grow = p.size / node.size0, attrs = `${fontAttrs(p)} font-size="${num(p.size)}"${p.ls ? ` letter-spacing="${num(p.ls)}"` : ''}${style(p, defs)}`;
  return node.pieces.map((piece, i) => {
    const q = { x: 0, y: 0, s: 1, rot: 0, o: 1, blur: 0, trim: 1 };
    if (!applyPresets(q, node.enter, node.exit, t, i * node.stagger) || q.o <= 0.001 || q.s < 1e-4) return '';
    const x = piece.x * grow, y = piece.y * grow, cx = x + (piece.w * grow) / 2, cy = y - p.size * 0.35;
    const still = !q.x && !q.y && q.s === 1 && !q.rot;
    const tf = still ? '' : ` transform="translate(${num(cx + q.x)} ${num(cy + q.y)})${q.rot ? `rotate(${num(q.rot)})` : ''}scale(${num(q.s)})translate(${num(-cx)} ${num(-cy)})"`;
    return `<text xml:space="preserve" x="${num(x)}" y="${num(y)}"${tf}${q.o < 0.999 ? ` opacity="${num(q.o)}"` : ''}${effects(q, defs)}${attrs}>${esc(piece.text)}</text>`;
  }).join('');
}

/** Text cut off by the frame is the mistake a language model cannot see, so report it. */
function findClippedText(scene) {
  const warnings = [];
  for (const node of scene.nodes) {
    if (node.type !== 'text') continue;
    let seen = 0, cut = 0, worst = 0;
    for (let i = 0; i < 24; i++) {
      const t = (scene.dur * (i + 0.5)) / 24, { spec } = node, c = propsAt(scene.cam, t);
      if (spec.show && (t < spec.show[0] || t >= (spec.show[1] ?? Infinity))) continue;
      const p = propsAt(node, t - (spec.at ?? 0));
      if (p.o < 0.6 || p.rot || c.rot) continue;
      const z = p.depth ? Math.max(0.01, 1 + (c.s - 1) * p.depth) : 1;
      const x = scene.W / 2 + z * (p.x - scene.W / 2 - (c.x - scene.W / 2) * p.depth);
      const w = Math.max(...wrapText(p.text, p).map((l) => textWidth(l, p))) * Math.abs(p.s * p.sx) * z;
      const left = x - ({ l: 0, r: w }[p.anchor] ?? w / 2);
      if (left + w < 0 || left > scene.W) continue; // fully off screen is deliberate
      const over = Math.max(-left, left + w - scene.W);
      seen++;
      if (over > 2) { cut++; worst = Math.max(worst, over); }
    }
    if (cut && cut >= seen / 2) warnings.push(`text "${node.spec.id ?? String(node.spec.text).slice(0, 20)}" runs ${Math.round(worst)}px past the frame edge; reduce size or set wrap`);
  }
  return warnings;
}

function renderNode(node, t, defs, camera) {
  const { spec } = node;
  if (spec.show && (t < spec.show[0] || t >= (spec.show[1] ?? Infinity))) return '';
  let lt = t - (spec.at ?? 0);
  if (spec.loop) lt = ((lt % spec.loop) + spec.loop) % spec.loop;
  const p = propsAt(node, lt);
  if (!node.pieces && !applyPresets(p, node.enter, node.exit, lt)) return '';
  const sx = p.s * p.sx, sy = p.s * p.sy;
  if (p.o <= 0.001 || Math.abs(sx) < 1e-4 || Math.abs(sy) < 1e-4) return '';
  const inner = node.children ? node.children.map((c) => renderNode(c, lt, defs)).join('') : node.pieces ? renderPieces(node, p, lt, defs) : shape(node.type, p, defs);
  if (!inner) return '';
  let tf = `translate(${num(p.x)} ${num(p.y)})`;
  if (p.rot) tf += `rotate(${num(p.rot)})`;
  if (p.skew) tf += `skewX(${num(p.skew)})`;
  if (sx !== 1 || sy !== 1) tf += `scale(${num(sx)} ${num(sy)})`;
  if (p.px || p.py) tf += `translate(${num(-p.px)} ${num(-p.py)})`;
  const cam = camera ? camera(p.depth) : '';
  return `<g transform="${cam}${tf}"${p.o < 0.999 ? ` opacity="${num(p.o)}"` : ''}${effects(p, defs)}>${inner}</g>`;
}

function renderSvg(scene, t, scale = 1) {
  const { W, H } = scene, defs = new Defs(), c = propsAt(scene.cam, t);
  const still = c.x === W / 2 && c.y === H / 2 && c.s === 1 && !c.rot;
  // depth 0 is pinned to the screen (titles), 1 moves with the world, between is distant background.
  const camera = still ? undefined : (depth) => {
    if (!depth) return '';
    const z = Math.max(0.01, 1 + (c.s - 1) * depth);
    return `translate(${num(W / 2)} ${num(H / 2)})scale(${num(z)})${c.rot ? `rotate(${num(-c.rot)})` : ''}translate(${num(-W / 2 - (c.x - W / 2) * depth)} ${num(-H / 2 - (c.y - H / 2) * depth)})`;
  };
  const back = `<rect width="${W}" height="${H}" fill="${paint(scene.bgTrack(t), defs)}"/>`;
  const body = scene.nodes.map((n) => renderNode(n, t, defs, camera)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(W * scale)}" height="${Math.round(H * scale)}" viewBox="0 0 ${W} ${H}">${defs}${back}${body}</svg>`;
}
