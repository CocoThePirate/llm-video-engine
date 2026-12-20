// Change working scenes at random. Each must either draw cleanly or be rejected with a clear error.
// Usage: npm run fuzz -- [seconds] [seed] [case]
// Every case has its own number, so a failure can be repeated alone: npm run fuzz -- 1 <seed> <case>
// The number is saved before compiling, because a crash in native code ends the process.
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { COMMON, compileScene, SceneError, TYPES } from '../src/scene.js';
import { draw } from '../src/raster.js';
import { hardToRead } from '../src/readable.js';
import { fontsFor, outlineText } from '../src/fonts.js';
import { lightGlows } from '../src/glow.js';
import { ROOT } from '../src/pipeline.js';

const seconds = Number(process.argv[2] ?? 20), seed = Number(process.argv[3] ?? 1), only = process.argv[4] === undefined ? undefined : Number(process.argv[4]);
const last = join(ROOT, 'output', `fuzz-${seed}.txt`);
const bases = ['benchmarks', 'examples'].flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(ROOT, d, f), 'utf8'))));

// mulberry32: integer steps only, so it does not lose precision and fall into a short cycle.
let state = 0;
const rnd = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)], between = (a, b) => Math.round((a + rnd() * (b - a)) * 100) / 100;

const junk = [null, true, -1, 0, 1e9, -1e9, 0.0001, '', 'x', '#f00', 'lin', 'lin 90', 'lin x #f00 #00f', 'pop', 'pop 1 0', 'grow 0', [], [1], [1, 2], [[1, 2]], [null], {}, { a: 1 }, 'M0 0', 'star 0 0', 'circle -5', '{n}', '1 2 3 #000', '__proto__'];
const props = 'clip x y s o rot spin fill stroke sw glow shadow blur trim dash cap in out fall fly trail rep along p n k osc at loop show depth d pts text size font weight wrap split stagger anchor box arrow el ref r w h cr id cam follow bg mblur'.split(' ');
const colour = () => pick(['#f80', '#123456', '#0f08', 'none', 'lin 90 #f00 #00f', 'rad #fff #000', 'rgba(10, 20, 30, 0.5)', 'rad #ff0 none', 'lin 0 #f00 none #00f', 'hsl(120deg 100% 40% / 50%)']);
const preset = () => `${pick('fade pop rise drop left right zoom spin blur grow draw type'.split(' '))} ${between(0, 3)} ${between(0, 1.5)}${rnd() < 0.3 ? ` ${pick('lin in out io in3 out3 expo back bounce elastic hold'.split(' '))}` : ''}`;
// Values that usually make sense, so most scenes get as far as drawing.
const sensible = {
  x: () => between(-5000, 5000), y: () => between(-5000, 5000), s: () => (rnd() < 0.2 ? between(-90, 90) : between(-3, 8)), sx: () => between(-2, 3), sy: () => between(-2, 3), rot: () => between(-720, 720), skew: () => between(-80, 80), px: () => between(-300, 300), o: () => between(0, 1),
  spin: () => between(-400, 400), fill: colour, stroke: colour, sw: () => between(0, 60), glow: () => `${between(0, 60)} ${pick(['#fff', '#f80'])}`, shadow: () => `${between(-40, 40)} ${between(-40, 40)} ${between(0, 30)} #0008`, blur: () => between(0, 60), arrow: () => between(0, 80), box: () => `${Math.abs(between(0, 80))} ${Math.abs(between(0, 60))} ${pick(['#123', '#f80c', 'lin 90 #f80 #08f', 'rad #fff #08f'])}`,
  trim: () => between(-0.2, 1.2), dash: () => pick(['4', '10 6', '1 2 3', '0 0']), cap: () => pick(['flat', 'round']), in: preset, out: preset, fall: () => ({ floor: between(-200, 900), bounce: between(0, 0.95), squash: between(0, 0.8) }), trail: () => between(0, 2.1), clip: () => pick(['circle 90', 'circle 0', 'rect 300 200', 'rect 200 90 30', 'star 5 100', 'M0 0L90 0', 'M-50 -50H50V50Z', 'heart 80']), fly: () => ({ ...(rnd() < 0.5 && { trail: between(0, 2) }), ...(rnd() < 0.5 && { floor: between(-200, 900), bounce: between(0, 0.95) }), speed: between(0, 3000), angle: between(-180, 180), spread: between(0, 360), g: between(-500, 3000) }),
  rep: () => ({ n: Math.ceil(rnd() * 12), x: between(-200, 200), rot: between(-90, 90), s: between(0.3, 1.5), at: between(0, 0.5), jit: [between(0, 900), between(0, 900), between(0, 2)], ...(rnd() < 0.3 && { n: 2, vals: pick([{ x: [between(0, 900), 5] }, { $a: [1, 2] }, { $a: ['#f80', 'x'], y: [1, 2] }]) }), ...(rnd() < 0.2 && { n: 5, vals: { fill: ['#f80', '#08f'], s: [1, 0.5, 2] } }) }),
  along: () => pick(['M0 0L400 300', 'circle 200', 'M0 0Q300 -300 600 0M50 50L80 80']), p: () => between(-0.5, 1.5), osc: () => ({ [pick(['x', 'rot', 's', 'o', 'r'])]: [between(-100, 100), between(0.1, 4), between(0, 1)] }),
  at: () => between(-2, 4), loop: () => between(0.1, 3), show: () => [between(0, 2), between(0, 5)], depth: () => between(0, 2), d: () => pick(['circle 80', 'star 5 100 45', 'heart 90', 'M0 0L200 0M0 100L200 100', 'M0 0H200V200H0ZM50 50V150H150V50Z', 'M0 0A50 50 0 1 1 10 10']),
  pts: () => Array.from({ length: 2 + Math.floor(rnd() * 5) }, () => [between(-600, 600), between(-600, 600)]), text: () => pick(['Hi', 'two\nlines', '', ' ', '{n} of {n:2}', 'שלום', 'สวัสดี', '🎉👩‍👩‍👧', 'a "quoted" <b>&', '$a', '$a and $b', '★ Top ✓', 'Wi\u2011Fi ⅓ cup', '日本 10 個', 'a → b 🎉']), size: () => between(0, 400),
  font: () => pick(['sans', 'serif', 'mono', 'display']), weight: () => between(100, 900), italic: () => true, wrap: () => between(1, 900), split: () => pick(['char', 'word']), stagger: () => between(0, 0.5), anchor: () => pick(['l', 'c', 'r']), ls: () => between(-20, 40),
  r: () => between(-5, 900), w: () => between(-5, 3000), h: () => between(-5, 2000), cr: () => between(0, 400), base: () => between(0, 900), left: () => between(-200, 1200), n: () => between(-1e6, 1e6), mblur: () => between(0, 1),
};
const objects = (o, out = []) => { if (o && typeof o === 'object') { out.push(o); for (const v of Object.values(o)) objects(v, out); } return out; };
const elements = (o, out = []) => { for (const x of objects(o)) if (typeof x.t === 'string') out.push(x); return out; };

/**
 * The share of values that clearly change when text outlines and small glow pictures are used, against the plain renderer.
 * The plain renderer has two faults of its own: at the edge of its canvas it loses part of a glow inside a glowing
 * group, and with a border around the canvas it draws long hairlines differently. So a picture only counts as
 * different when it matches neither the plain picture nor one cut out of a larger canvas.
 */
async function difference(svg) {
  outlineText(svg); // text is replaced when it is seen a second time
  const quick = lightGlows(outlineText(svg), 2);
  if (quick === svg) return 0;
  const pixels = (s) => new Resvg(s, { font: fontsFor(s) }).render().pixels, b = pixels(quick);
  const share = (a) => { let off = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 24) off++; return off / a.length; };
  let off = share(pixels(svg));
  if (off > 0.003) {
    const [, w, h, W, H] = /^<svg[^>]* width="(\d+)" height="(\d+)" viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg).map(Number), edge = 100, [ex, ey] = [(edge * W) / w, (edge * H) / h], row = (w + 2 * edge) * 4;
    const all = pixels(svg.replace(/ width="\d+" height="\d+" viewBox="[^"]+"/, ` width="${w + 2 * edge}" height="${h + 2 * edge}" viewBox="${-ex} ${-ey} ${W + 2 * ex} ${H + 2 * ey}"`)), a = Buffer.alloc(b.length);
    for (let y = 0; y < h; y++) all.copy(a, y * w * 4, (y + edge) * row + edge * 4, (y + edge) * row + (edge + w) * 4);
    off = Math.min(off, share(a));
  }
  await new Promise((r) => setImmediate(r));
  return off;
}

const faults = new Map(), end = Date.now() + seconds * 1000;
let total = 0, drawn = 0, rejected = 0, peak = 0;
for (let id = only ?? 0; only === undefined ? Date.now() < end : id === only; id++) {
  // resvg's memory is only freed when Node gets back to its event loop. Without this pause a long run
  // grew by several GB, and four at once used up the memory of the whole computer.
  await new Promise((r) => setImmediate(r));
  const { rss } = process.memoryUsage();
  peak = Math.max(peak, rss);
  if (rss > 2e9) { console.log(`stopped before case ${id}: using ${(rss / 1e9).toFixed(1)} GB`); process.exitCode = 1; break; }
  state = Math.imul(seed, 0x9e3779b1) ^ Math.imul(id + 1, 0x85ebca6b);
  const scene = structuredClone(pick(bases)), changes = [];
  for (let i = 0; i < 1 + Math.floor(rnd() * 4); i++) {
    const good = rnd() < 0.85, list = good ? elements(scene) : objects(scene);
    if (!list.length) continue;
    const target = pick(list), own = Object.hasOwn(TYPES, target.t) ? TYPES[target.t] : [];
    const key = good ? pick([...COMMON, ...own, ...own].filter((p) => Object.hasOwn(sensible, p))) : Array.isArray(target) ? pick(Object.keys(target)) : rnd() < 0.6 ? pick(props) : pick(Object.keys(target));
    if (key === undefined) continue;
    const value = good ? sensible[key]() : structuredClone(pick(junk));
    // Half of the number changes become keyframes, so odd values are also reached by moving.
    if (good && typeof value === 'number' && rnd() < 0.5 && !['at', 'loop', 'wrap', 'stagger'].includes(key) && target.k && typeof target.k === 'object') { const time = String(between(0, 4)); target.k[time] = { ...target.k[time], [key]: value }; changes.push(`k.${time}.${key}=${value}`); continue; }
    target[key] = value;
    changes.push(`${key}=${JSON.stringify(value)}`);
  }
  // Everything inside one see-through, glowing and often oversized group: the layers that upset the renderer.
  if (rnd() < 0.1 && Array.isArray(scene.el)) { const wrap = { t: 'group', o: between(0.1, 0.9), s: between(0.5, 12), ...(rnd() < 0.3 && { rot: between(-180, 180) }), ...(rnd() < 0.3 && { clip: sensible.clip() }), ...(rnd() < 0.1 && { skew: between(-60, 60) }), ...(rnd() < 0.8 ? { glow: `${between(8, 40)} #0ff` } : { blur: between(1, 20) }) }; scene.el = [{ ...wrap, el: scene.el }]; if (rnd() < 0.3) scene.size = pick([[1920, 300], [300, 1200], [720, 1280]]); changes.push(`size ${scene.size}`, `wrapped in ${JSON.stringify(wrap)}`); }
  // The same elements as one or more scenes of a longer video. Drawn last, so other cases keep their numbers.
  if (rnd() < 0.15 && Array.isArray(scene.el)) {
    const { dur, bg, el, cam, ...top } = scene, way = () => (rnd() < 0.1 ? pick(junk) : `${pick('cut fade left right rise drop zoom blur pop spin'.split(' '))} ${between(0, 0.8)}`);
    const part = () => ({ dur: between(0.3, 4), bg: rnd() < 0.2 ? { 0: '#123', 1: colour() } : colour(), el: rnd() < 0.2 ? [] : structuredClone(el), in: way(), ...(cam !== undefined && rnd() < 0.7 && { cam: structuredClone(cam) }), ...(rnd() < 0.3 && { sfx: { [between(0, 3)]: 'pop' } }) });
    for (const key of Object.keys(scene)) delete scene[key];
    Object.assign(scene, top, { scenes: Array.from({ length: 1 + Math.floor(rnd() * 4) }, part) }, rnd() < 0.2 && { el: structuredClone(el) });
    changes.push(`as ${scene.scenes.length} scenes: ${scene.scenes.map((s) => `${s.dur}s ${JSON.stringify(s.in)}`).join(', ')}`);
  }
  const fault = (what) => { const f = faults.get(what) ?? { count: 0, example: `case ${id}: ${changes.join(' ')}` }; f.count++; faults.set(what, f); };
  total++;
  try {
    writeFileSync(last, `seed ${seed} case ${id}\n${changes.join(' ')}`);
    const c = compileScene(scene);
    for (const t of [0, c.dur * 0.37, c.dur]) {
      const svg = c.svgAt(t, 0.1), bad = /NaN|undefined|Infinity|\[object|null/.exec(svg);
      if (bad) { fault(`"${bad[0]}" in the SVG`); break; }
      if (svg.length < 400_000) for (const s of [svg, lightGlows(svg, 0.8)]) draw(s); // as in a video: without fonts, texts are empty, which hides some crashes and causes others. Two drawings even of the same picture, because texts are outlines from the second on
      if (id % 10 === 0 && svg.length < 200_000) await hardToRead(c);
      if (id % 5 === 0 && svg.length < 200_000) { const off = await difference(c.svgAt(t, 0.25)); if (off > 0.003) fault(`looks different without the shortcuts (${off > 0.02 ? 'much' : 'a little'})`); }
    }
    drawn++;
  } catch (err) { if (err instanceof SceneError) rejected++; else fault(String(err.message).slice(0, 120)); }
}
rmSync(last, { force: true });
console.log(`${total} scenes: ${drawn} drawn, ${rejected} rejected with a clear error, ${faults.size} kinds of fault, at most ${Math.round(peak / 1e6)} MB`);
for (const [what, f] of [...faults].slice(0, 20)) console.log(`  ${f.count}x ${what}   e.g. ${f.example}`);
if (faults.size) process.exitCode = 1;
