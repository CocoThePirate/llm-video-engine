// Wide glows, computed small. A wide blur holds no fine detail, yet at full size it was most of the
// cost of a frame. Drawing it at a few pixels per blur radius and scaling it up looks the same.
import { Resvg } from '@resvg/resvg-js';
import { fontsFor } from './fonts.js';

const SAMPLES = 6; // pixels per blur radius: within 4 of 255 of the exact picture; at 4 it starts to show
const SMALLEST = 8; // narrower glows are cheap already
// Exactly what effects() in scene.js writes for a glow without blur or shadow.
const GLOW = /<filter id="(\w+)"[^>]* x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"><feGaussianBlur in="SourceGraphic" stdDeviation="([\d.]+)" result="g0"\/>(<feFlood flood-color="[^"]*"\/><feComposite in2="g0" operator="in" result="g0"\/>)?<feMerge result="g"><feMergeNode in="g0"\/><feMergeNode in="g0"\/><feMergeNode in="SourceGraphic"\/><\/feMerge><\/filter>/g;
const pictures = new Map();

/** Where the group whose content starts at `from` closes. */
function closing(svg, from) {
  const tag = /<(\/?)g\b[^>]*>/g;
  tag.lastIndex = from;
  for (let depth = 1, t; (t = tag.exec(svg));) if ((depth += t[1] ? -1 : 1) === 0) return t.index;
  return -1;
}

function picture(inner, defs, [x, y, w, h], sd, flood) {
  const key = `${x} ${y} ${w} ${h} ${sd} ${flood}${inner}${inner.includes('url(#') ? defs : ''}`;
  let image = pictures.get(key);
  if (image === undefined) {
    const k = SAMPLES / sd, area = `x="${x}" y="${y}" width="${w}" height="${h}"`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(1, Math.ceil(w * k))}" height="${Math.max(1, Math.ceil(h * k))}" viewBox="${x} ${y} ${w} ${h}" preserveAspectRatio="none">${defs.replace('</defs>', `<filter id="wide" color-interpolation-filters="sRGB" filterUnits="userSpaceOnUse" ${area}><feGaussianBlur in="SourceGraphic" stdDeviation="${sd}" result="g0"/>${flood}</filter></defs>`)}<g filter="url(#wide)">${inner}</g></svg>`;
    const png = new Resvg(svg, { font: fontsFor(svg) }).render().asPng().toString('base64');
    image = `<image ${area} preserveAspectRatio="none" href="data:image/png;base64,${png}"/>`;
    if (pictures.size > 200) pictures.clear();
    pictures.set(key, image);
  }
  return image;
}

/** Replace the filter of every wide glow with a small picture of it, drawn twice as the filter would. */
export function lightGlows(svg) {
  const defs = /^<svg[^>]*>(<defs>[^]*?<\/defs>)/.exec(svg)?.[1];
  if (!defs) return svg;
  for (const [, id, x, y, w, h, sd, flood = ''] of defs.matchAll(GLOW)) {
    if (!(sd >= SMALLEST && w > 0 && h > 0)) continue;
    const ref = ` filter="url(#${id})"`;
    for (let at = svg.indexOf(ref); at >= 0; at = svg.indexOf(ref, at + 1)) {
      const open = svg.indexOf('>', at) + 1, end = svg.startsWith('<g ', svg.lastIndexOf('<', at)) ? closing(svg, open) : -1;
      if (end < 0) continue;
      const image = picture(svg.slice(open, end), defs, [x, y, w, h], Number(sd), flood);
      svg = svg.slice(0, at) + svg.slice(at + ref.length, open) + image + image + svg.slice(open);
    }
  }
  return svg;
}
