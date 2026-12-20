// Entrance and exit presets: "pop 0.5 0.4" = name, start time, duration.
import { EASES } from './tween.js';

const { back, out3, io } = EASES;
// u runs 0 (hidden) to 1 (settled). dir is 1 entering and -1 leaving, so "rise" keeps travelling upwards on exit.
// "left" and "right" name a side instead: in from it, out to it.
const FX = {
  fade: (p, u) => { p.o *= u; },
  pop: (p, u) => { p.s *= Math.max(0, back(u)); p.o *= Math.min(1, u * 4); },
  rise: (p, u, dir) => { p.y += dir * 60 * (1 - out3(u)); p.o *= u; },
  drop: (p, u, dir) => { p.y -= dir * 60 * (1 - out3(u)); p.o *= u; },
  left: (p, u) => { p.x -= 120 * (1 - out3(u)); p.o *= u; },
  right: (p, u) => { p.x += 120 * (1 - out3(u)); p.o *= u; },
  zoom: (p, u) => { p.s *= 1 + 1.5 * (1 - out3(u)); p.o *= u; },
  spin: (p, u, dir) => { p.rot -= dir * 180 * (1 - out3(u)); p.s *= out3(u); },
  blur: (p, u) => { p.blur += 24 * (1 - u); p.o *= u; },
  // Stretch up from the base: what a bar in a chart needs. A bar placed by its left edge stretches to the right.
  grow: (p, u) => {
    if (p.left !== undefined && p.base === undefined) {
      const e = out3(u), back = (p.w / 2 + p.px) * p.s * p.sx * (1 - e), a = (p.rot * Math.PI) / 180;
      p.x -= Math.cos(a) * back; p.y -= Math.sin(a) * back; p.sx *= e;
      return;
    }
    const e = out3(u), down = p.h ? (p.h / 2 - p.py) * p.s * p.sy * (1 - e) : 0, a = (p.rot * Math.PI) / 180;
    p.x -= Math.sin(a) * down; p.y += Math.cos(a) * down; p.sy *= e;
  },
  draw: (p, u) => { p.trim *= io(u); },
  type: (p, u) => { if (u <= 0) p.o = 0; },
};
export const PRESETS = Object.keys(FX);

export function parsePreset(value, where, problems) {
  const [name, at = '0', dur = '0.5', extra] = String(value).trim().split(/\s+/);
  const start = Number(at), length = Number(dur);
  if (!Object.hasOwn(FX, name) || !(start >= 0) || !(length > 0) || extra !== undefined) {
    problems.push(`${where} must be "name start duration", e.g. "pop 0.5 0.4"; names: ${PRESETS.join(', ')}`);
    return null;
  }
  return { name, start, length };
}

/** Apply presets to props; returns false when the element is not on screen. */
export function applyPresets(p, enter, exit, t, delay = 0) {
  if (enter) {
    const u = (t - enter.start - delay) / enter.length;
    if (u < 0) return false;
    if (u < 1) FX[enter.name](p, enter.name === 'type' ? 1 : u, 1);
  }
  if (exit) {
    const u = 1 - (t - exit.start - delay) / exit.length;
    if (u <= 0) return false;
    if (u < 1) FX[exit.name](p, u, -1);
  }
  return true;
}
