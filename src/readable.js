// Finds text that cannot be read, which a language model has no way to notice: covered by something, or
// coloured like what is behind it. A few moments are drawn with and without their text and compared.
import { Resvg } from '@resvg/resvg-js';
import { fontsFor, outlineText } from './fonts.js';
import { lightGlows } from './glow.js';
import { oklab } from './tween.js';

const SIDE = 960;
const light = Array.from({ length: 256 }, (_, v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4));
const luminance = (px, i) => 0.2126 * light[px[i]] + 0.7152 * light[px[i + 1]] + 0.0722 * light[px[i + 2]];

/** Whether letters stand out: by brightness, or else by a clearly different hue, as yellow on white does. */
function standsOut(a, b, i) {
  const p = luminance(a, i), q = luminance(b, i);
  if ((Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05) >= 1.6) return true;
  const u = oklab([a[i] / 255, a[i + 1] / 255, a[i + 2] / 255]), v = oklab([b[i] / 255, b[i + 1] / 255, b[i + 2] / 255]);
  return Math.hypot(u[1] - v[1], u[2] - v[2]) > 0.12;
}

async function draw(source) {
  const svg = lightGlows(outlineText(source)), pixels = new Resvg(svg, { font: fontsFor(svg) }).render().pixels;
  await new Promise((r) => setImmediate(r)); // resvg's memory is only freed from the event loop
  return pixels;
}
// Text keeps its place and size, so every layer around it stays as it is.
const recolour = (svg, paint) => svg.replace(/<text[^>]*>/g, (tag) => tag.replace(/ (?:fill|stroke)="[^"]*"/g, '').replace('<text', `<text ${paint}`));
const withoutText = (svg) => recolour(svg, 'fill="#000" fill-opacity="0"');

/** `budget` in ms: a scene that is very slow to draw gets fewer looks, the most useful ones first. */
export async function hardToRead(scene, budget = 4000) {
  const began = performance.now();
  const { W, H, dur } = scene, moments = Math.min(24, Math.max(8, Math.round(dur * 0.8))), samples = Math.max(24, Math.round(Math.min(120, dur * 2, 24_000 / scene.shapes)));
  const scale = Math.min(1, SIDE / Math.max(W, H)), w = Math.round(W * scale), h = Math.round(H * scale);
  const ids = new Map(), idOf = (node) => { if (!ids.has(node)) ids.set(node, ids.size); return ids.get(node); };
  const textsAt = (t) => {
    const count = new Map();
    return scene.textsAt(t).filter((x) => {
      const n = count.get(x.node) ?? 0; count.set(x.node, n + 1); x.key = `${idOf(x.node)} ${n}`;
      return x.alpha > 0.95 && x.whole && !x.faint && // faint text is meant to be faint
        !(x.part && t >= x.part.spec.at + x.part.length) && // its scene is over and the next one is covering it
        x.size * scale >= 8 && x.box[0] < W && x.box[1] < H && x.box[2] > 0 && x.box[3] > 0;
    }).slice(0, 200);
  };
  const times = new Map(), wanted = new Map(), found = new Map();
  for (let i = 0; i < samples; i++) { const t = (dur * (i + 0.5)) / samples; for (const { key } of textsAt(t)) times.set(key, [...(times.get(key) ?? []), t]); }
  for (const list of times.values()) for (const q of [0.5, 0.15, 0.85]) { const t = list[Math.floor(q * list.length)]; wanted.set(t, (wanted.get(t) ?? 0) + 1); }
  for (const t of [...wanted].sort((a, b) => b[1] - a[1]).slice(0, moments).map(([time]) => time)) {
    if (performance.now() - began > budget) break;
    const texts = textsAt(t), svg = scene.svgAt(t, scale);
    // Each text alone in a colour of its own shows which pixels belong to it.
    const marks = await draw(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${W} ${H}">${texts.map((x, i) => `<g transform="matrix(${x.full.map((v) => Number(v.toPrecision(10))).join(' ')})">${x.plain(`#${(i + 1).toString(16).padStart(2, '0')}0000`)}</g>`).join('')}</svg>`);
    const seen = await draw(svg), behind = await draw(withoutText(svg));
    // Where the picture is the same with bright text as without any, something lies over the text.
    let bright;
    const same = (a, b, i) => Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) <= 4;
    for (const [n, x] of texts.entries()) {
      const side = Math.max(5, (x.size * scale) / 2), cells = new Map(), hidden = [], r = x.size * scale * 0.4;
      const [x0, y0, x1, y1] = [Math.max(0, Math.floor(x.box[0] * scale - r)), Math.max(0, Math.floor(x.box[1] * scale - r)), Math.min(w, Math.ceil(x.box[2] * scale + r)), Math.min(h, Math.ceil(x.box[3] * scale + r))];
      for (let y = y0; y < y1; y++) for (let at = x0; at < x1; at++) {
        const i = (y * w + at) * 4, own = marks[i + 3] === 255 && marks[i] === n + 1;
        const apart = Math.max(Math.abs(seen[i] - behind[i]), Math.abs(seen[i + 1] - behind[i + 1]), Math.abs(seen[i + 2] - behind[i + 2]));
        if (!own && apart < 60) continue;
        const id = `${Math.floor(at / side)} ${Math.floor(y / side)}`, cell = cells.get(id) ?? { ink: 0, clear: 0 };
        if (own) {
          cell.ink++;
          if (apart <= 4) hidden.push(i);
        }
        // An outline, glow or shadow around the letters makes them readable too.
        if (apart > 4 && standsOut(seen, behind, i)) cell.clear++;
        cells.set(id, cell);
      }
      let ink = 0, lost = 0, covered = 0;
      for (const c of cells.values()) { ink += c.ink; if (c.clear < c.ink * 0.12) lost += c.ink; }
      if (ink < 20) continue;
      if (hidden.length / ink > 0.15) {
        bright ??= await draw(recolour(svg, 'fill="#f0f"'));
        covered = hidden.filter((i) => same(bright, behind, i) && (behind[i] < 195 || behind[i + 1] > 60 || behind[i + 2] < 195)).length;
      }
      const f = found.get(x.key) ?? { x, checked: 0, bad: [], covered: 0 };
      f.checked++;
      if (covered / ink > 0.15) f.covered++;
      if (covered / ink > 0.15 || lost / ink > 0.2) f.bad.push(t);
      found.set(x.key, f);
    }
  }
  // Something that only passes over a text is fine.
  const bad = [...found.values()].filter((f) => f.bad.length > f.checked / 2);
  return [...new Set(bad.map(({ x, bad: [from, ...more], covered }) => `text "${(x.node.copy ? undefined : x.id) ?? x.text.slice(0, 24)}" ${covered > more.length / 2 ? `is partly covered by something drawn after it at ${Math.min(from, ...more).toFixed(1)}s` : `is hard to read at ${Math.min(from, ...more).toFixed(1)}s, because its colour is close to what is behind it`}`))].slice(0, 4);
}
