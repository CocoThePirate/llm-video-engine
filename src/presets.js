// Entrance and exit presets: "pop 0.5 0.4" = name, start time, duration, and if wanted an ease: "draw 0.5 9 lin".
import { EASES } from './tween.js';

const { back, out3, io, lin } = EASES;
const CURVES = { fade: lin, blur: lin, draw: io, pop: back };
const share = (v) => Math.min(1, Math.max(0, v));
// u runs 0 (hidden) to 1 (settled), e is u after easing. dir is 1 entering and -1 leaving, so "rise" keeps travelling upwards on exit.
// "left" and "right" name a side instead: in from it, out to it.
const FX = {
  fade: (p, u, dir, e) => { p.o *= share(e); },
  pop: (p, u, dir, e) => { p.s *= Math.max(0, e); p.o *= Math.min(1, u * 4); },
  rise: (p, u, dir, e) => { p.y += dir * 60 * (1 - e); p.o *= u; },
  drop: (p, u, dir, e) => { p.y -= dir * 60 * (1 - e); p.o *= u; },
  left: (p, u, dir, e) => { p.x -= 120 * (1 - e); p.o *= u; },
  right: (p, u, dir, e) => { p.x += 120 * (1 - e); p.o *= u; },
  zoom: (p, u, dir, e) => { p.s *= 1 + 1.5 * (1 - e); p.o *= u; },
  spin: (p, u, dir, e) => { p.rot -= dir * 180 * (1 - e); p.s *= Math.max(0, e); },
  blur: (p, u, dir, e) => { p.blur += 24 * (1 - share(e)); p.o *= share(e); },
  // Stretch up from the base: what a bar in a chart needs. A bar placed by its left edge stretches to the right.
  grow: (p, u, dir, turned) => {
    const e = Math.max(0, turned);
    if (p.left !== undefined && p.base === undefined) {
      const back = (p.w / 2 + p.px) * p.s * p.sx * (1 - e), a = (p.rot * Math.PI) / 180;
      p.x -= Math.cos(a) * back; p.y -= Math.sin(a) * back; p.sx *= e;
      return;
    }
    const down = p.h ? (p.h / 2 - p.py) * p.s * p.sy * (1 - e) : 0, a = (p.rot * Math.PI) / 180;
    p.x -= Math.sin(a) * down; p.y += Math.cos(a) * down; p.sy *= e;
  },
  draw: (p, u, dir, e) => { p.trim *= share(e); },
  type: (p, u) => { if (u <= 0) p.o = 0; },
};
export const PRESETS = Object.keys(FX);

export function parsePreset(value, where, problems) {
  const [name, at = '0', dur = '0.5', ease, extra] = String(value).trim().split(/\s+/);
  const start = Number(at), length = Number(dur);
  if (!Object.hasOwn(FX, name) || !(start >= 0) || !(length > 0) || extra !== undefined || (ease !== undefined && !Object.hasOwn(EASES, ease))) {
    problems.push(`${where} must be "name start duration", e.g. "pop 0.5 0.4", and may end with an ease, e.g. "draw 0.5 3 lin"; names: ${PRESETS.join(', ')}; eases: ${Object.keys(EASES).join(', ')}`);
    return null;
  }
  if (name === 'type' && ease !== undefined && ease !== 'lin') { problems.push(`${where}: letters of "type" appear evenly, so it takes no ease`); return null; }
  const given = EASES[ease], curve = given ?? CURVES[name] ?? out3;
  // A given ease means the same on the way out as in a key: "in" starts slowly. u runs backwards there.
  return { name, start, length, curve, leave: given ? (u) => 1 - given(1 - u) : curve };
}

/** Apply presets to props; returns false when the element is not on screen. */
export function applyPresets(p, enter, exit, t, delay = 0) {
  if (enter) {
    const u = (t - enter.start - delay) / enter.length;
    if (u < 0) return false;
    if (u < 1) FX[enter.name](p, enter.name === 'type' ? 1 : u, 1, enter.curve(u));
  }
  if (exit) {
    const u = 1 - (t - exit.start - delay) / exit.length;
    if (u <= 0) return false;
    if (u < 1) FX[exit.name](p, u, -1, exit.leave(u));
  }
  return true;
}
