// Finds text that cannot be read, which a language model has no way to notice: covered by something, or
// coloured like what is behind it. A few moments are drawn with and without their text and compared.
import { Resvg } from '@resvg/resvg-js';
import { fontsFor, outlineText } from './fonts.js';
import { lightGlows } from './glow.js';
import { encloses } from './path.js';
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

/** Whether what lies over a text is a thin line through its middle, as through an old price: letters show above and below it. */
function struck(covered, rows, size) {
  let top = Infinity, bottom = -1; for (const y of covered) { if (y < top) top = y; if (y > bottom) bottom = y; }
  if (bottom - top + 1 > Math.max(2, size * 0.2)) return false;
  let ink = 0, above = 0, below = 0; for (const [y, n] of rows) { ink += n; if (y < top) above += n; if (y > bottom) below += n; }
  return above > ink * 0.2 && below > ink * 0.2;
}

/** `budget` in ms: a scene that is very slow to draw gets fewer looks, the most useful ones first. */
export async function hardToRead(scene, budget = 4000) {
  const began = performance.now();
  const { W, H, dur } = scene, moments = Math.min(24, Math.max(8, Math.round(dur * 0.8))), samples = Math.max(24, Math.round(Math.min(900, dur * 4, 24_000 / scene.shapes)));
  const scale = Math.min(1, SIDE / Math.max(W, H)), w = Math.round(W * scale), h = Math.round(H * scale);
  const ids = new Map(), idOf = (node) => { if (!ids.has(node)) ids.set(node, ids.size); return ids.get(node); };
  const textsAt = (t) => {
    const count = new Map();
    return scene.textsAt(t).filter((x) => {
      // A def used in two scenes is two texts: each scene has its own background.
      const node = `${idOf(x.node)} ${idOf(x.part)}`, n = count.get(node) ?? 0; count.set(node, n + 1); x.key = `${node} ${n}`;
      return x.alpha > 0.95 && x.whole && !x.faint && // faint text is meant to be faint
        !(x.part && t >= x.part.spec.at + x.part.length) && // its scene is over and the next one is covering it
        x.size * scale >= 8 && x.box[0] < W && x.box[1] < H && x.box[2] > 0 && x.box[3] > 0;
    }).slice(0, 200);
  };
  const times = new Map(), shown = new Map(), found = new Map(), done = new Set();
  // Coarse first, then finer: with many busy shapes this takes long, and later texts must not be the ones left out.
  for (const step of [8, 4, 2, 1]) for (let j = 0, n = 0, count = Math.ceil(samples / step); j < count; j++) {
    // Jumping about, so that moments left out for lack of time are spread over the whole video.
    const t = (dur * (((j * 7919) % count) * step + 0.5)) / samples;
    if (shown.has(t) || (step < 8 && performance.now() - began > budget * 0.3)) continue;
    shown.set(t, textsAt(t).map((x) => x.key));
    for (const key of shown.get(t)) times.has(key) ? times.get(key).push(t) : times.set(key, [t]);
    if (++n % 40 === 0) await new Promise((resolve) => setImmediate(resolve));
  }
  const lists = new Map();
  for (const [key, list] of times) { list.sort((a, b) => a - b); lists.set(key, list); times.set(key, [0.5, 0.15, 0.85].map((q) => list[Math.floor(q * list.length)])); }
  // Every text gets one look before any gets a second. Each time, the moment with the most texts still waiting is taken.
  const plan = [], looks = new Map([...times.keys()].map((key) => [key, 0]));
  for (let round = 0; round < 3; round++) {
    const waiting = new Set([...looks].filter(([, n]) => n <= round).map(([key]) => key));
    while (waiting.size && plan.length < (round ? moments : 150)) {
      let best, most = 0;
      for (const t of new Set([...waiting].slice(0, 300).map((key) => times.get(key)[round]))) { const n = plan.includes(t) ? 0 : shown.get(t).reduce((sum, key) => sum + waiting.has(key), 0); if (n > most) [best, most] = [t, n]; }
      if (best === undefined) break;
      plan.push(best);
      for (const key of shown.get(best)) { looks.set(key, looks.get(key) + 1); waiting.delete(key); }
    }
  }
  const look = async (t) => {
    if (done.has(t) || performance.now() - began > budget) return;
    done.add(t);
    const texts = textsAt(t), svg = scene.svgAt(t, scale);
    // Texts on their way in or out are not judged, but their faint letters must not pass for those of a text below.
    const passing = scene.textsAt(t).filter((x) => x.alpha > 0.01 && x.alpha <= 0.95).slice(0, 200);
    // Each text alone in a colour of its own shows which pixels belong to it.
    const marks = await draw(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${W} ${H}">${texts.map((x, i) => `<g transform="matrix(${x.full.map((v) => Number(v.toPrecision(10))).join(' ')})">${x.plain(`#${(i + 1).toString(16).padStart(2, '0')}0000`)}</g>`).join('')}${passing.map((x) => `<g transform="matrix(${x.full.map((v) => Number(v.toPrecision(10))).join(' ')})">${x.plain('#ff0000')}</g>`).join('')}</svg>`);
    const seen = await draw(svg), behind = await draw(withoutText(svg));
    // Where the picture is the same with bright text as without any, something lies over the text.
    let bright;
    // Right beside the letters of another text, their soft edges would pass for this one.
    const beside = [4, -4, 8, -8, 4 * w, -4 * w, 8 * w, -8 * w];
    const same = (a, b, i) => Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) <= 4;
    for (const [n, x] of texts.entries()) {
      const side = Math.max(5, (x.size * scale) / 2), cells = new Map(), hidden = [], rows = new Map(), r = x.size * scale * 0.4;
      const [x0, y0, x1, y1] = [Math.max(0, Math.floor(x.box[0] * scale - r)), Math.max(0, Math.floor(x.box[1] * scale - r)), Math.min(w, Math.ceil(x.box[2] * scale + r)), Math.min(h, Math.ceil(x.box[3] * scale + r))];
      for (let y = y0; y < y1; y++) for (let at = x0; at < x1; at++) {
        const i = (y * w + at) * 4, own = marks[i + 3] === 255 && marks[i] === n + 1 && !beside.some((d) => marks[i + d + 3] === 255 && marks[i + d] !== n + 1)
          && !x.within?.some((loops) => !encloses(loops, (at + 0.5) / scale, (y + 0.5) / scale)); // what a clip cuts off is not covered
        const apart = Math.max(Math.abs(seen[i] - behind[i]), Math.abs(seen[i + 1] - behind[i + 1]), Math.abs(seen[i + 2] - behind[i + 2]));
        if (!own && apart < 60) continue;
        const id = `${Math.floor(at / side)} ${Math.floor(y / side)}`, cell = cells.get(id) ?? { ink: 0, clear: 0 };
        if (own) {
          cell.ink++; rows.set(y, (rows.get(y) ?? 0) + 1);
          if (apart <= 4) hidden.push(i);
        }
        // An outline, glow or shadow around the letters makes them readable too.
        if (apart > 4 && standsOut(seen, behind, i)) cell.clear++;
        cells.set(id, cell);
      }
      let ink = 0, lost = 0, covered = 0;
      for (const c of cells.values()) { ink += c.ink; if (c.clear < c.ink * 0.12) lost += c.ink; }
      if (ink >= 20 && hidden.length / ink > 0.15) {
        bright ??= await draw(recolour(svg, 'fill="#f0f"'));
        // On something as pink as the bright text, only the text's own colour can tell.
        covered = hidden.filter((i) => same(bright, behind, i) && (behind[i] < 195 || behind[i + 1] > 60 || behind[i + 2] < 195 || (x.colour && [0, 1, 2].some((c) => Math.abs(behind[i + c] - x.colour[c] * 255) > 60))));
        covered = struck(covered.map((i) => Math.floor(i / 4 / w)), rows, x.size * scale) ? 0 : covered.length;
      }
      const f = found.get(x.key) ?? { x, at: new Map() };
      // "away": outside the frame or exactly under another text, so this moment says nothing about it.
      f.at.set(t, ink < 20 ? 'away' : covered / ink > 0.97 ? 'gone' : covered / ink > 0.15 ? 'covered' : lost / ink > 0.2 ? 'lost' : 'clear');
      found.set(x.key, f);
    }
  };
  for (const t of plan) await look(t);
  // The moments above suit many texts at once, so one text may have been met just when something lay over it.
  // A text that looked bad is judged by moments of its own, spread over the time it is there.
  const notes = new Set();
  let unseen = 12; // texts not met at all so far that are looked for
  // Those only seen badly come first, then those not seen yet, then the mixed ones: a long deck must not use up the time on its good pages.
  const rank = ({ at }) => { const met = new Set(at.values()); return (met.has('clear') ? 2 : 0) + (met.has('lost') || met.has('covered') ? 0 : 1); };
  for (const [key, { x, at }] of [...found].sort((a, b) => rank(a[1]) - rank(b[1]))) {
    if (notes.size === 4) break;
    const met = new Set(at.values()), out = met.has('gone') || met.has('away');
    if (!met.has('covered') && !met.has('lost') && (met.has('clear') || (!met.has('gone') && unseen-- <= 0))) continue;
    let span = lists.get(key);
    const last = span.length - 1, gone = (i) => ['gone', 'away'].includes(at.get(span[i])), index = (q) => Math.floor(q * span.length), lookAt = async (list) => { for (const i of list) await look(span[i]); };
    let never = false;
    if (out) {
      // Something hides all of it for a while: the next page is laid over it, or a card has yet to uncover it.
      // That is meant, so only the time it can be seen counts. It is found from five looks and then by halving.
      const five = [...new Set([Math.min(1, last), index(0.15), index(0.5), index(0.85), Math.max(0, last - 1)])].sort((a, b) => a - b);
      await lookAt(five);
      // Between five looks it can still be there for a while.
      for (const q of [0.33, 0.67, 0.42, 0.58, 0.24, 0.76, 0.08, 0.92]) { if (five.some((i) => at.has(span[i]) && !gone(i))) break; five.push(index(q)); await lookAt([index(q)]); }
      const known = [...new Set(five)].sort((a, b) => a - b).filter((i) => at.has(span[i])), seen = known.filter((i) => !gone(i));
      if (!known.length || performance.now() - began > budget) continue;
      never = !seen.length;
      if (!never) {
        const ends = [];
        for (const [inside, outside] of [[seen[0], known.filter((i) => i < seen[0]).at(-1)], [seen.at(-1), known.find((i) => i > seen.at(-1))]]) {
          let [a, b] = [inside, outside ?? inside];
          for (let n = 0; n < 4 && Math.abs(a - b) > 1; n++) { const mid = (a + b) >> 1; await look(span[mid]); if (at.has(span[mid]) && !gone(mid)) a = mid; else b = mid; }
          ends.push(outside === undefined ? (ends.length ? last : 0) : a);
        }
        span = span.slice(ends[0], ends[1] + 1);
      }
    }
    const own = [...new Set([0.15, 0.5, 0.85].map((q) => span[Math.floor(q * span.length)]))];
    for (const t of own) await look(t);
    const judged = own.filter((t) => at.has(t) && at.get(t) !== 'away' && (never || at.get(t) !== 'gone')), bad = judged.filter((t) => at.get(t) !== 'clear');
    if (!bad.length || bad.length <= judged.length / 2) continue;
    const over = bad.filter((t) => at.get(t) !== 'lost').length > (bad.length - 1) / 2;
    notes.add(`text "${(x.node.copy ? undefined : x.id) ?? x.text.slice(0, 24)}" ${over ? `is partly covered by something drawn after it at ${bad[0].toFixed(1)}s` : `is hard to read at ${bad[0].toFixed(1)}s, because its colour is close to what is behind it`}`);
  }
  return [...notes];
}
