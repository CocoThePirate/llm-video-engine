// Wide glows, computed small. A wide blur holds no fine detail, yet at full size it was most of the
// cost of a frame. Drawing it at a few pixels per blur radius and scaling it up looks the same.
import { createHash } from 'node:crypto';
import { Resvg } from '@resvg/resvg-js';
import { fontsFor } from './fonts.js';

const SAMPLES = 6; // pixels per blur radius: within 4 of 255 of the exact picture; at 4 it starts to show
const SMALLEST = 8; // in pixels of the finished image: narrower glows are cheap already, in previews this would even be slower
// Exactly what effects() in scene.js writes for a glow without blur or shadow.
const GLOW = /<filter id="(\w+)"[^>]* x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"><feGaussianBlur in="SourceGraphic" stdDeviation="([\d.]+)" result="g0"\/>(<feFlood flood-color="[^"]*"\/><feComposite in2="g0" operator="in" result="g0"\/>)?<feMerge result="g"><feMergeNode in="g0"\/><feMergeNode in="g0"\/><feMergeNode in="SourceGraphic"\/><\/feMerge><\/filter>/g;
const MOST_KEPT = 20e6; // characters of pictures remembered between frames
// The renderer unpacks a picture again for every copy. 120 huge glows took 0.8 GB that way, in each worker,
// so a frame has a budget in bytes and any further glows are drawn by the filter.
const BUDGET = 64e6;
const pictures = new Map(); // key -> { id, image }
let kept = 0;

/** Where the group whose content starts at `from` closes. */
function closing(svg, from) {
  const tag = /<(\/?)g\b[^>]*>/g;
  tag.lastIndex = from;
  for (let depth = 1, t; (t = tag.exec(svg));) if ((depth += t[1] ? -1 : 1) === 0) return t.index;
  return -1;
}

/** The part of a picture that is not empty, with two pixels around it: left, top, right, bottom. */
function litPart(px, W, H) {
  const b = [W, H, -1, -1];
  for (let y = 0, i = 3; y < H; y++) for (let x = 0; x < W; x++, i += 4) if (px[i]) { if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; b[3] = y; }
  return b[2] < 0 ? [0, 0, 1, 1] : [Math.max(0, b[0] - 2), Math.max(0, b[1] - 2), Math.min(W, b[2] + 3), Math.min(H, b[3] + 3)];
}

function picture(inner, defs, [x, y, w, h], [W, H], sd, flood) {
  const key = `${x} ${y} ${w} ${h} ${sd} ${flood}${inner}${inner.includes('url(#') ? defs : ''}`;
  let made = pictures.get(key);
  if (!made) {
    const area = `x="${x}" y="${y}" width="${w}" height="${h}"`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${x} ${y} ${w} ${h}" preserveAspectRatio="none">${defs.replace('</defs>', `<filter id="wide" color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" ${area}><feGaussianBlur in="SourceGraphic" stdDeviation="${sd}" result="g0"/>${flood}<feMerge><feMergeNode in="g0"/><feMergeNode in="g0"/></feMerge></filter></defs>`)}<g filter="url(#wide)">${inner}</g></svg>`;
    let small = new Resvg(svg, { font: fontsFor(svg) }).render(), shown = area;
    const [left, top, right, bottom] = litPart(small.pixels, W, H);
    // Scaling the picture up is now the main cost, so empty surroundings are cut off. Cropping is exact;
    // drawing the blur again on a smaller canvas is not.
    if ((right - left) * (bottom - top) < W * H * 0.8) {
      small = new Resvg(svg, { font: fontsFor(svg), crop: { left, top, right, bottom } }).render();
      const ux = w / W, uy = h / H;
      shown = `x="${+x + left * ux}" y="${+y + top * uy}" width="${(right - left) * ux}" height="${(bottom - top) * uy}"`;
    }
    const png = small.asPng().toString('base64');
    // Named after its content, so an id never means two different pictures.
    const id = `w${createHash('sha1').update(key).digest('hex').slice(0, 16)}`;
    made = { id, image: `<image id="${id}" ${shown} preserveAspectRatio="none" href="data:image/png;base64,${png}"/>` };
    if (pictures.size > 200 || kept > MOST_KEPT) { pictures.clear(); kept = 0; }
    pictures.set(key, made);
    kept += made.image.length;
  }
  return made;
}

/**
 * Replace the filter of every wide glow with a small picture of it. The filter lays the glow down twice, and so does the picture.
 * Copies share one picture.
 */
export function lightGlows(svg, smallest = SMALLEST) {
  const defs = /^<svg[^>]*>(<defs>[^]*?<\/defs>)/.exec(svg)?.[1];
  if (!defs) return svg;
  const used = new Map();
  const [, width, across] = /^<svg[^>]* width="(\d+)"[^>]* viewBox="0 0 ([\d.]+)/.exec(svg), scale = width / across;
  let bytes = 0;
  const all = () => (used.size ? defs.replace('</defs>', () => `${[...used.values()].join('')}</defs>`) : defs);
  for (const [, id, x, y, w, h, sd, flood = ''] of defs.matchAll(GLOW)) {
    if (!(sd * scale >= smallest && w > 0 && h > 0)) continue;
    const size = [w, h].map((v) => Math.max(1, Math.ceil((v * SAMPLES) / sd))), cost = size[0] * size[1] * 4;
    const ref = ` filter="url(#${id})"`;
    for (let at = svg.indexOf(ref); at >= 0; at = svg.indexOf(ref, at + 1)) {
      const open = svg.indexOf('>', at) + 1, end = svg.startsWith('<g ', svg.lastIndexOf('<', at)) ? closing(svg, open) : -1;
      if (end < 0 || bytes + cost > BUDGET) continue;
      const inner = svg.slice(open, end);
      // What a clip hides can lie many times the size of this small picture away from it, and resvg panics on that.
      if (inner.includes(' clip-path="')) continue;
      const made = picture(inner, /"#w/.test(inner) ? all() : defs, [x, y, w, h], size, Number(sd), flood);
      used.set(made.id, made.image);
      bytes += cost;
      // On a see-through group the filter also limits its layer to what is in view. Without that limit resvg
      // panics when the group is several frames wide, so a filter that changes nothing takes its place.
      let limit = '';
      if (svg.slice(svg.lastIndexOf('<', at), at).includes(' opacity="')) {
        used.set(`l${id}`, `<filter id="l${id}" color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w}" height="${h}"><feOffset dx="0" dy="0"/></filter>`);
        limit = ` filter="url(#l${id})"`;
      }
      svg = svg.slice(0, at) + limit + svg.slice(at + ref.length, open) + `<use href="#${made.id}"/>` + svg.slice(open);
    }
  }
  return used.size ? svg.replace(defs, all) : svg;
}
