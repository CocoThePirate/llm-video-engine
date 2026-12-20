// Value interpolation: easing, colour mixing and keyframe tracks.
import { morph } from './path.js';

const backOut = (t, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const bounceOut = (t) => {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75;
  if (t < 2.5 / 2.75) return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375;
  return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375;
};

export const EASES = {
  lin: (t) => t,
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) ** 2,
  io: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  in3: (t) => t ** 3,
  out3: (t) => 1 - (1 - t) ** 3,
  expo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  back: (t) => backOut(t),
  bounce: bounceOut,
  elastic: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin(((t * 10 - 0.75) * 2 * Math.PI) / 3) + 1),
  hold: (t) => (t >= 1 ? 1 : 0),
};

const NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', gray: '#808080', grey: '#808080', cyan: '#00ffff', none: '#00000000', transparent: '#00000000' };

/** Parse to [r, g, b, a] in 0..1, or null when it is not a colour we can mix. */
export function parseColor(c) {
  if (typeof c !== 'string') return null;
  const fn = /^rgba?\(([^)]+)\)$/i.exec(c);
  if (fn) {
    const v = fn[1].split(/[\s,/]+/).filter(Boolean).map((x, i) => (x.endsWith('%') ? parseFloat(x) / 100 : parseFloat(x) / (i < 3 ? 255 : 1)));
    return v.length >= 3 && v.every(Number.isFinite) ? [v[0], v[1], v[2], v[3] ?? 1] : null;
  }
  let h = Object.hasOwn(NAMED, c) ? NAMED[c] : c;
  if (!/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(h)) return null;
  h = h.slice(1);
  if (h.length < 5) h = [...h].map((x) => x + x).join('');
  const v = h.match(/../g).map((x) => parseInt(x, 16) / 255);
  return [v[0], v[1], v[2], v[3] ?? 1];
}

const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
function oklab([r, g, b]) {
  [r, g, b] = [toLin(r), toLin(g), toLin(b)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((c) => toGam(Math.min(1, Math.max(0, c))));
}

const hex = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');

/** Mix in OKLab, so blue to yellow does not pass through grey mud. */
export function mixColor(a, b, t) {
  const p = parseColor(a), q = parseColor(b);
  if (!p || !q) return t < 1 ? a : b;
  // Fading from "none" should keep the visible colour, not darken towards black.
  if (p[3] === 0) p.splice(0, 3, q[0], q[1], q[2]);
  if (q[3] === 0) q.splice(0, 3, p[0], p[1], p[2]);
  const u = oklab(p), v = oklab(q);
  const rgb = fromOklab(u.map((x, i) => x + (v[i] - x) * t));
  const alpha = p[3] + (q[3] - p[3]) * Math.min(1, Math.max(0, t));
  return `#${rgb.map(hex).join('')}${alpha < 0.999 ? hex(alpha) : ''}`;
}

/** Mix paints: plain colours, or gradients such as "lin 90 #f00 #00f" with matching shapes. */
export function mixPaint(a, b, t) {
  const p = String(a).trim().split(/\s+/), q = String(b).trim().split(/\s+/);
  if (p.length === 1 && q.length === 1) return mixColor(a, b, t);
  if (p.length !== q.length || p[0] !== q[0]) return t < 0.5 ? a : b;
  return p.map((x, i) => (i === 0 ? x : /^-?[\d.]+$/.test(x) ? Number(x) + (Number(q[i]) - x) * t : mixColor(x, q[i], t))).join(' ');
}

const PAINT = new Set(['fill', 'stroke', 'bg']);

function mixValue(name, a, b, t) {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  if (name === 'd') return { subs: morph(a, b, Math.min(1, Math.max(0, t))) };
  if (PAINT.has(name)) return mixPaint(a, b, t);
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((v, i) => mixValue('', v, b[i], t));
  return t < 1 ? a : b;
}

/**
 * A track is a sorted list of { t, v, e }. `e` eases the segment arriving at
 * that key. Without it, numbers follow a monotone cubic: it starts and ends at
 * rest but flows through middle keys, so a multi-key move never stutters.
 */
export function makeTrack(name, keys) {
  const n = keys.length;
  const numeric = keys.every((k) => typeof k.v === 'number');
  const slopes = new Array(n).fill(0);
  if (numeric) {
    for (let i = 1; i < n - 1; i++) {
      if (keys[i].e || keys[i + 1].e) continue;
      const h0 = keys[i].t - keys[i - 1].t, h1 = keys[i + 1].t - keys[i].t;
      const d0 = (keys[i].v - keys[i - 1].v) / h0, d1 = (keys[i + 1].v - keys[i].v) / h1;
      if (d0 * d1 > 0) slopes[i] = (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
    }
  }
  return (t) => {
    if (t <= keys[0].t) return keys[0].v;
    if (t >= keys[n - 1].t) return keys[n - 1].v;
    let i = 0;
    while (t >= keys[i + 1].t) i++;
    const a = keys[i], b = keys[i + 1], h = b.t - a.t, u = (t - a.t) / h;
    if (b.e) return mixValue(name, a.v, b.v, EASES[b.e](u));
    if (!numeric) return mixValue(name, a.v, b.v, EASES.io(u));
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * a.v + (u3 - 2 * u2 + u) * h * slopes[i] + (-2 * u3 + 3 * u2) * b.v + (u3 - u2) * h * slopes[i + 1];
  };
}
