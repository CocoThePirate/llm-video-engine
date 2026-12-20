// Path geometry: parsing, shape shorthands, resampling and morphing.
// Every path is normalised to subpaths of absolute cubic Beziers:
//   { closed, start: [x, y], segs: [[x1, y1, x2, y2, x, y], ...] }

const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const K = 0.5522847498; // cubic approximation of a quarter circle

const lineSeg = (x0, y0, x, y) => [
  x0 + (x - x0) / 3, y0 + (y - y0) / 3, x0 + ((x - x0) * 2) / 3, y0 + ((y - y0) * 2) / 3, x, y,
];

export function polyPath(pts, closed = true) {
  const segs = [];
  for (let i = 1; i < pts.length; i++) segs.push(lineSeg(...pts[i - 1], ...pts[i]));
  if (closed && pts.length > 1) segs.push(lineSeg(...pts[pts.length - 1], ...pts[0]));
  return [{ closed, start: [...pts[0]], segs }];
}

function ngon(n, r, r2) {
  const pts = [];
  const count = r2 === undefined ? n : n * 2;
  for (let i = 0; i < count; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    const rad = r2 !== undefined && i % 2 ? r2 : r;
    pts.push([Math.cos(a) * rad, Math.sin(a) * rad]);
  }
  return polyPath(pts);
}

function ellipse(rx, ry) {
  return [{
    closed: true,
    start: [0, -ry],
    segs: [
      [K * rx, -ry, rx, -K * ry, rx, 0],
      [rx, K * ry, K * rx, ry, 0, ry],
      [-K * rx, ry, -rx, K * ry, -rx, 0],
      [-rx, -K * ry, -K * rx, -ry, 0, -ry],
    ],
  }];
}

// Shorthands cost a handful of tokens where path data costs dozens.
const TAKES = { circle: [1, 1], ellipse: [2, 2], rect: [1, 3], ngon: [2, 2], star: [2, 3], heart: [1, 1] };
const SHAPES = {
  circle: (r) => ellipse(r, r),
  ellipse: (w, h) => ellipse(w / 2, h / 2),
  rect: (w, h = w, corner = 0) => {
    const x = w / 2, y = h / 2, r = Math.min(Math.abs(corner), Math.abs(x), Math.abs(y));
    if (!(r > 0) && !(Math.abs(corner) > 0)) return polyPath([[-x, -y], [x, -y], [x, y], [-x, y]]);
    // With a corner it keeps its eight parts at width or height 0 too, so that it opens as a rounded rectangle.
    const arc = (to) => (r > 0 ? `A${r} ${r} 0 0 1 ${to}` : `L${to}`), [a, b] = [Math.abs(x), Math.abs(y)];
    return parsePath(`M${r - a} ${-b}H${a - r}${arc(`${a} ${r - b}`)}V${b - r}${arc(`${a - r} ${b}`)}H${r - a}${arc(`${-a} ${b - r}`)}V${r - b}${arc(`${r - a} ${-b}`)}Z`);
  },
  ngon: (n, r) => ngon(n, r),
  star: (n, r, r2 = r * 0.45) => ngon(n, r, r2),
  heart: (r) => parsePath(
    `M0 ${-0.45 * r}C${0.25 * r} ${-1.15 * r} ${1.25 * r} ${-0.95 * r} ${r} ${-0.15 * r}C${0.85 * r} ${0.35 * r} ${0.3 * r} ${0.65 * r} 0 ${r}C${-0.3 * r} ${0.65 * r} ${-0.85 * r} ${0.35 * r} ${-r} ${-0.15 * r}C${-1.25 * r} ${-0.95 * r} ${-0.25 * r} ${-1.15 * r} 0 ${-0.45 * r}Z`),
};
export const SHAPE_NAMES = Object.keys(SHAPES);

const cache = new Map();

/** Parse SVG path data or a shorthand such as "star 5 100 45". */
export function parsePath(d) {
  const hit = cache.get(d);
  if (hit) return hit;
  const named = /^([a-z]{4,})((?:[\s,]+[-+\d.e]+)*)$/i.exec(d.trim());
  let out;
  if (named) {
    if (!Object.hasOwn(SHAPES, named[1])) throw new Error(`unknown shape "${named[1]}" (use ${SHAPE_NAMES.join(', ')} or SVG path data)`);
    const nums = named[2].split(/[\s,]+/).filter(Boolean).map(Number), [least, most] = TAKES[named[1]];
    if (nums.some((n) => !Number.isFinite(n))) throw new Error(`bad numbers in shape "${d}"`);
    if (nums.length < least || nums.length > most) throw new Error(`"${named[1]}" needs ${least === most ? least : `${least} ${most - least > 1 ? 'to' : 'or'} ${most}`} number${most > 1 ? 's' : ''}, got "${d.slice(0, 40)}"`);
    if (['ngon', 'star'].includes(named[1]) && !(Number.isInteger(nums[0]) && nums[0] >= 2 && nums[0] <= 500)) throw new Error(`"${named[1]}" needs a whole number of points from 2 to 500, got ${nums[0]}`);
    out = SHAPES[named[1]](...nums);
  } else out = parseSvgPath(d);
  if (cache.size > 2000) cache.clear();
  cache.set(d, out);
  return out;
}

function parseSvgPath(d) {
  const subs = [], LETTER = /[\s,]*([a-zA-Z])/y, NUMBER = /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/y, FLAG = /[\s,]*([01])/y;
  let sub = null, x = 0, y = 0, cmd = null, i = 0, ctrl = null, prev = '';
  const read = (pattern) => { pattern.lastIndex = i; const m = pattern.exec(d); if (m) i = pattern.lastIndex; return m?.[1]; };
  const push = (seg) => {
    if (!sub) { sub = { closed: false, start: [x, y], segs: [] }; subs.push(sub); }
    sub.segs.push(seg);
    x = seg[4]; y = seg[5];
  };
  while (/[^\s,]/.test(d.slice(i))) {
    const letter = read(LETTER);
    if (letter) cmd = letter;
    else if (!cmd || /z/i.test(cmd)) throw new Error(`unexpected "${d.slice(i).trim().slice(0, 12)}" in path "${d.slice(0, 40)}"`);
    const C = cmd.toUpperCase(), rel = cmd !== C, n = ARGS[C];
    if (n === undefined) throw new Error(`unknown path command "${cmd}" in "${d.slice(0, 40)}"`);
    // An arc's two flags may be written without spaces: "a1 1 0 01.5.5".
    const a = Array.from({ length: n }, (_, j) => Number(read(C === 'A' && (j === 3 || j === 4) ? FLAG : NUMBER)));
    if (a.some((v) => !Number.isFinite(v))) throw new Error(`path command "${cmd}" needs ${n} numbers in "${d.slice(0, 40)}"`);
    const ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'M') {
      x = a[0] + ox; y = a[1] + oy;
      sub = { closed: false, start: [x, y], segs: [] };
      subs.push(sub);
      cmd = rel ? 'l' : 'L';
    } else if (C === 'L') push(lineSeg(x, y, a[0] + ox, a[1] + oy));
    else if (C === 'H') push(lineSeg(x, y, a[0] + ox, y));
    else if (C === 'V') push(lineSeg(x, y, x, a[0] + oy));
    else if (C === 'C') {
      ctrl = [a[2] + ox, a[3] + oy];
      push([a[0] + ox, a[1] + oy, ...ctrl, a[4] + ox, a[5] + oy]);
    } else if (C === 'S') {
      const c1 = /[CS]/.test(prev) ? [2 * x - ctrl[0], 2 * y - ctrl[1]] : [x, y];
      ctrl = [a[0] + ox, a[1] + oy];
      push([...c1, ...ctrl, a[2] + ox, a[3] + oy]);
    } else if (C === 'Q' || C === 'T') {
      let q, ex, ey;
      if (C === 'Q') { q = [a[0] + ox, a[1] + oy]; ex = a[2] + ox; ey = a[3] + oy; }
      else { q = /[QT]/.test(prev) ? [2 * x - ctrl[0], 2 * y - ctrl[1]] : [x, y]; ex = a[0] + ox; ey = a[1] + oy; }
      ctrl = q;
      push([x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y), ex + (2 / 3) * (q[0] - ex), ey + (2 / 3) * (q[1] - ey), ex, ey]);
    } else if (C === 'A') {
      for (const s of arcToCubics(x, y, a[0], a[1], a[2], a[3], a[4], a[5] + ox, a[6] + oy)) push(s);
    } else if (C === 'Z' && sub) {
      if (Math.hypot(x - sub.start[0], y - sub.start[1]) > 1e-6) push(lineSeg(x, y, ...sub.start));
      sub.closed = true;
      [x, y] = sub.start;
      sub = null;
    }
    prev = C;
  }
  const out = subs.filter((s) => s.segs.length);
  if (!out.length) throw new Error(`empty path "${d.slice(0, 40)}"`);
  return out;
}

function arcToCubics(x1, y1, rx, ry, phi, large, sweep, x2, y2) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) return [lineSeg(x1, y1, x2, y2)];
  if (x1 === x2 && y1 === y2) return [];
  const p = (phi * Math.PI) / 180, cos = Math.cos(p), sin = Math.sin(p);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
  const lam = (xp / rx) ** 2 + (yp / ry) ** 2;
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const co = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)));
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const t1 = Math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
  let dt = Math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - t1;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n, k = (4 / 3) * Math.tan(step / 4), out = [];
  const pt = (ux, uy) => [cx + cos * rx * ux - sin * ry * uy, cy + sin * rx * ux + cos * ry * uy];
  for (let j = 0; j < n; j++) {
    const a = t1 + j * step, b = a + step;
    out.push([
      ...pt(Math.cos(a) - k * Math.sin(a), Math.sin(a) + k * Math.cos(a)),
      ...pt(Math.cos(b) + k * Math.sin(b), Math.sin(b) - k * Math.cos(b)),
      ...pt(Math.cos(b), Math.sin(b)),
    ]);
  }
  return out;
}

const bez = (a, b, c, d, t) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

function flatten(sub, per = 16) {
  const pts = [[...sub.start]];
  let [x, y] = sub.start;
  for (const s of sub.segs) {
    for (let i = 1; i <= per; i++) pts.push([bez(x, s[0], s[2], s[4], i / per), bez(y, s[1], s[3], s[5], i / per)]);
    x = s[4]; y = s[5];
  }
  return pts;
}

/** n points spaced evenly by arc length. */
export function resample(sub, n) {
  const pts = flatten(sub), len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = len[len.length - 1], out = [], div = sub.closed ? n : n - 1;
  let j = 1;
  for (let i = 0; i < n; i++) {
    const target = (total * i) / div;
    while (j < len.length - 1 && len[j] < target) j++;
    const f = (target - len[j - 1]) / (len[j] - len[j - 1] || 1);
    out.push([pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * f, pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * f]);
  }
  return out;
}

export function pathLength(subs) {
  let total = 0;
  for (const s of subs) {
    const p = flatten(s);
    for (let i = 1; i < p.length; i++) total += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  }
  return total;
}

const walkCache = new Map();
/** Point and heading at a fraction p (0 to 1) of a path's length. */
export function pointAt(d, p) {
  let w = walkCache.get(d);
  if (!w) {
    const pts = parsePath(d).flatMap((s) => flatten(s, 32)), len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    if (walkCache.size > 200) walkCache.clear();
    walkCache.set(d, (w = { pts, len }));
  }
  const { pts, len } = w, target = Math.min(1, Math.max(0, p)) * len[len.length - 1];
  let lo = 1, hi = len.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (len[mid] < target) lo = mid + 1; else hi = mid; }
  const a = pts[lo - 1], b = pts[lo], f = (target - len[lo - 1]) / (len[lo] - len[lo - 1] || 1);
  return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, angle: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI };
}

/** Whether a point lies inside loops of points, counted the way the renderer fills them. */
export function encloses(loops, x, y) {
  let turns = 0;
  for (const loop of loops) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, ay] = loop[j], [bx, by] = loop[i]; if ((ay <= y) === (by <= y)) continue;
    if (((bx - ax) * (y - ay) - (x - ax) * (by - ay) > 0) === (by > ay)) turns += by > ay ? 1 : -1;
  }
  return turns !== 0;
}
/** How far a point is from the edge of such loops. */
export function edgeDistance(loops, x, y) {
  let least = Infinity;
  for (const loop of loops) for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [ax, ay] = loop[j], u = loop[i][0] - ax, v = loop[i][1] - ay, f = Math.min(1, Math.max(0, ((x - ax) * u + (y - ay) * v) / (u * u + v * v || 1)));
    least = Math.min(least, Math.hypot(ax + u * f - x, ay + v * f - y));
  }
  return least;
}

const centre = (p) => [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
export const area = (p) => p.reduce((s, q, i) => { const r = p[(i + 1) % p.length]; return s + q[0] * r[1] - r[0] * q[1]; }, 0);

const morphCache = new Map();
const MORPH_POINTS = 180; // divisible by 3, 4, 5, 6, 9, 10 so regular shapes keep their corners

function prepareMorph(a, b) {
  const same = a.length === b.length && a.every((s, i) => s.closed === b[i].closed && s.segs.length === b[i].segs.length
    // Closed shapes drawn in opposite directions would turn inside out on the way.
    && !(s.closed && area(flatten(s)) * area(flatten(b[i])) < 0));
  if (same) return { pairs: a.map((s, i) => [s, b[i]]) };
  const pairs = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const sa = a[i], sb = b[i], ref = sa || sb;
    // A subpath with no partner grows from, or shrinks to, its own centre.
    const pa = sa && resample(sa, MORPH_POINTS), pb = sb && resample(sb, MORPH_POINTS);
    let p = pa || pb.map(() => centre(pb)), q = pb || pa.map(() => centre(pa));
    if (sa && sb && sa.closed && sb.closed) {
      if (area(p) * area(q) < 0) q = [...q].reverse();
      // Rotate the start point to minimise travel, which prevents the shape folding through itself.
      const cp = centre(p), cq = centre(q);
      let best = Infinity, shift = 0;
      for (let s = 0; s < MORPH_POINTS; s++) {
        let c = 0;
        for (let k = 0; k < MORPH_POINTS; k += 5) {
          const m = q[(k + s) % MORPH_POINTS];
          c += (p[k][0] - cp[0] - m[0] + cq[0]) ** 2 + (p[k][1] - cp[1] - m[1] + cq[1]) ** 2;
        }
        if (c < best - 1e-6) { best = c; shift = s; }
      }
      q = q.map((_, k) => q[(k + shift) % MORPH_POINTS]);
    }
    pairs.push([polyPath(p, ref.closed)[0], polyPath(q, ref.closed)[0]]);
  }
  return { pairs };
}

/** Interpolate two path strings; returns normalised subpaths. */
export function morph(da, db, t) {
  if (t <= 0 || da === db) return parsePath(da);
  if (t >= 1) return parsePath(db);
  const key = `${da}|${db}`;
  let m = morphCache.get(key);
  if (!m) {
    if (morphCache.size > 500) morphCache.clear();
    morphCache.set(key, (m = prepareMorph(parsePath(da), parsePath(db))));
  }
  const mix = (p, q) => p.map((v, i) => v + (q[i] - v) * t);
  return m.pairs.map(([p, q]) => ({ closed: p.closed, start: mix(p.start, q.start), segs: p.segs.map((s, i) => mix(s, q.segs[i])) }));
}

const f = (n) => String(Math.round(n * 100) / 100);
export const toD = (subs) => subs.map((s) => `M${f(s.start[0])} ${f(s.start[1])}${s.segs.map((g) => `C${g.map(f).join(' ')}`).join('')}${s.closed ? 'Z' : ''}`).join('');
