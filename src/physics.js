// Gravity with bounces: {"floor":600,"bounce":0.7} replaces about twenty hand-written keyframes.
const CONTACT = 0.09; // seconds spent squashed on the floor

export function parseFall(fall, where, problems) {
  if (typeof fall !== 'object' || fall === null) { problems.push(`${where}.fall must be an object, e.g. {"floor":600,"bounce":0.7}`); return null; }
  const { floor, g = 2400, bounce = 0.7, squash = 0.3, ...rest } = fall;
  const extra = Object.keys(rest);
  if (extra.length) problems.push(`${where}.fall: unknown property "${extra[0]}"; use floor, g, bounce, squash`);
  if (!(Math.abs(floor) <= 100_000) || !(g > 0) || !(bounce >= 0 && bounce < 1) || !(squash >= 0 && squash < 0.9)) { problems.push(`${where}.fall needs floor (y), g > 0, bounce 0 to <1, squash 0 to <0.9`); return null; }
  return { floor, g, bounce, squash };
}

/** Precompute the flight phases for an object whose underside starts at `bottom`, at rest. */
export function planFall({ floor, g, bounce, squash }, bottom) {
  const height = Math.max(0, floor - bottom), v0 = Math.sqrt(2 * g * height);
  if (!v0) return () => ({ bottom: floor, sx: 1, sy: 1 });
  const phases = [{ start: 0, v: 0, y: bottom }];
  let t = v0 / g, v = v0;
  while (v > v0 * 0.06 && phases.length < 60) {
    phases.push({ start: t, hit: v / v0 });
    t += CONTACT;
    v *= bounce;
    if (v <= v0 * 0.06) break;
    phases.push({ start: t, v, y: floor });
    t += (2 * v) / g;
  }
  phases.push({ start: t, rest: true });
  return (time) => {
    let i = phases.length - 1;
    while (i > 0 && time < phases[i].start) i--;
    const p = phases[i], u = Math.max(0, time - p.start);
    let y = floor, sy = 1;
    if (p.hit) sy = 1 - squash * p.hit * Math.sin((Math.PI * Math.min(u, CONTACT)) / CONTACT);
    else if (!p.rest) {
      y = Math.min(floor, p.y - p.v * u + (g * u * u) / 2);
      // Stretch with speed, easing in near the floor so it joins the squash without a jump.
      const speed = Math.abs(g * u - p.v) / v0, clear = Math.min(1, (floor - y) / (height * 0.12));
      sy = 1 + squash * 0.35 * speed * clear;
    }
    return { bottom: y, sx: 1 / sy, sy }; // volume is preserved
  };
}
