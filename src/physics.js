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

const FLY = { speed: 700, angle: -90, spread: 0, g: 900, trail: 0 };
/** Thrown into the air: {"speed":700,"angle":-90,"spread":60,"g":900}. Copies made by rep each get a direction and speed of their own. */
export function parseFly(fly, where, problems) {
  if (typeof fly !== 'object' || fly === null || Array.isArray(fly)) { problems.push(`${where}.fly must be an object, e.g. {"speed":700,"angle":-90,"spread":60,"g":900}`); return null; }
  const { floor, bounce, ...free } = fly, extra = Object.keys(free).find((k) => !Object.hasOwn(FLY, k)), all = { ...FLY, ...free };
  if (extra) problems.push(`${where}.fly: unknown property "${extra}"; use speed, angle, spread, g, trail, floor, bounce`);
  if (Object.values(all).some((v) => !Number.isFinite(v) || Math.abs(v) > 20_000)) { problems.push(`${where}.fly needs numbers: speed in px per second, angle in degrees (-90 is up, 0 is right), spread in degrees, g`); return null; }
  if (all.trail < 0 || all.trail > 2) { problems.push(`${where}.fly.trail is the length of its tail in seconds, 0 to 2, e.g. 0.2`); return null; }
  if (floor === undefined && bounce === undefined) return all;
  if (!(Math.abs(floor) <= 100_000) || !(all.g > 0) || !((bounce ?? 0) >= 0 && (bounce ?? 0) < 1)) { problems.push(`${where}.fly needs floor (the y to land on), g > 0 and bounce 0 to <1 to land`); return null; }
  return { ...all, floor, bounce: bounce ?? 0.5 };
}

/** Where a thrown thing is after t seconds, and the way it is heading. `side` 0 to 1 picks a direction within the spread, `slow` 0 to 1 a lower speed. */
export function planFly({ speed, angle, spread, g, bounce }, side = 0.5, slow = 0, depthAt) {
  const a = ((angle + spread * (side - 0.5)) * Math.PI) / 180, v = speed * (1 - 0.45 * slow), vx = v * Math.cos(a), vy = v * Math.sin(a), degrees = (y, x) => (Math.atan2(y, x) * 180) / Math.PI;
  const near = (d) => Math.max(-20_000, Math.min(20_000, d)); // long out of sight, and within what the renderer can draw
  const free = (t) => ({ x: near(vx * t), y: near(vy * t + (g * t * t) / 2), angle: degrees(vy + g * t, vx) });
  if (!depthAt) return free;
  // With a floor it bounces, loses sideways speed each time, and slides to rest. `depthAt(time, direction)` is how far below
  // the start it can get. That changes while it turns, so from the top of each arc the first contact is looked for step by step.
  const arcs = [], begin = depthAt(0, degrees(vy, vx)); let at = 0, x = 0, y = 0, u = vx, w = vy, hit = 0;
  if (begin < 0 && !(vy < 0 && vy * vy + 2 * g * begin >= 0)) return Object.assign(free, { missed: true }); // the floor is above it, and it does not get up there
  do {
    const over = (d) => y + w * d + (g * d * d) / 2 - depthAt(at + d, degrees(w + g * d, u)), lands = (low) => (-w + Math.sqrt(Math.max(0, w * w + 2 * g * (low - y)))) / g;
    let time = Math.max(0, -w / g);
    if (depthAt.fixed) time = Math.max(0, lands(begin));
    else for (let before = over(time), step = Math.max(1 / 120, (lands(depthAt(at, 0)) - time) / 200), n = 0; before < 0 && n < 5000; n++) {
      const now = over(time + step); if (now < 0) { time += step; before = now; } else { time += (step * before) / (before - now); break; }
    }
    arcs.push({ at, x, y, u, w }); y = depthAt(at + time, degrees(w + g * time, u)); at += time; x += u * time;
    hit = degrees(w + g * time, u); w = -(w + g * time) * bounce; u *= Math.sqrt(bounce);
  } while (w < -40 && arcs.length < 60);
  const rest = at, end = x, deep = y, flat = Math.abs(hit) > 90 ? 180 * Math.sign(hit) : 0;
  return Object.assign((t) => {
    if (t >= rest) { const left = Math.exp((rest - t) / 0.15); return { x: near(end + u * 0.15 * (1 - left)), y: deep, angle: bounce ? flat + (hit - flat) * left : hit, down: true }; }
    const arc = arcs.findLast((q) => t >= q.at) ?? arcs[0], d = t - arc.at;
    return { x: near(arc.x + arc.u * d), y: near(arc.y + arc.w * d + (g * d * d) / 2), angle: degrees(arc.w + g * d, arc.u) };
  }, { rest, from: begin < 0 ? -vy / g : 0 });
}
