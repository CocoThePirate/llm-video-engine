import test from 'node:test';
import assert from 'node:assert/strict';
import { planFall, parseFall } from '../src/physics.js';
import { compileScene } from '../src/scene.js';

const plan = planFall(parseFall({ floor: 600 }, 'x', []), 100);
const samples = Array.from({ length: 2400 }, (_, i) => plan(i / 400));

test('falls under gravity, never sinks through the floor, then rests', () => {
  assert.equal(plan(0).bottom, 100);
  assert.ok(Math.abs(plan(0.3).bottom - (100 + 0.5 * 2400 * 0.09)) < 1e-6);
  for (const s of samples) assert.ok(s.bottom <= 600);
  assert.deepEqual(plan(20), { bottom: 600, sx: 1, sy: 1 });
});

test('squashes only while touching the floor, and moves without jumps', () => {
  for (const s of samples) if (s.bottom < 599) assert.ok(s.sy >= 1, 'squashed in mid-air');
  assert.ok(Math.min(...samples.map((s) => s.sy)) < 0.75);
  for (let i = 1; i < samples.length; i++) {
    assert.ok(Math.abs(samples[i].bottom - samples[i - 1].bottom) < 5, `position jump at ${i / 400}s`);
    assert.ok(Math.abs(samples[i].sy - samples[i - 1].sy) < 0.06, `shape jump at ${i / 400}s`);
  }
});

test('each bounce is lower than the last', () => {
  const peaks = [];
  for (let i = 1; i < samples.length - 1; i++) if (samples[i].bottom < samples[i - 1].bottom && samples[i].bottom <= samples[i + 1].bottom && samples[i].bottom < 599) peaks.push(samples[i].bottom);
  assert.ok(peaks.length >= 3);
  for (let i = 1; i < peaks.length; i++) assert.ok(peaks[i] > peaks[i - 1]);
});

test('bad fall settings are explained', () => {
  const make = (extra) => () => compileScene({ dur: 1, el: [{ t: 'circle', r: 5, ...extra }] });
  assert.throws(make({ fall: {} }), /needs floor/);
  assert.throws(make({ fall: { floor: 5, bounce: 1 } }), /bounce 0 to <1/);
  assert.throws(make({ fall: { floor: 5 }, k: { 1: { y: 3 } } }), /not both/);
});

test('thrown things fly in an arc, each copy its own way', () => {
  const at = (el, t, dur = 6) => compileScene({ dur, el: [el] }).svgAt(t), dot = { t: 'circle', r: 5 }, rad = Math.PI / 180;
  const place = (t, { speed = 700, angle = -90, g = 900 } = {}) => ({ x: 640 + speed * Math.cos(angle * rad) * t, y: 600 + speed * Math.sin(angle * rad) * t + (g * t * t) / 2 });
  for (const fly of [{}, { speed: 500, angle: -60 }, { speed: 900, angle: 200, g: 0 }]) for (const t of [0, 0.4, 1.1]) {
    assert.equal(at({ ...dot, x: 640, y: 600, fly }, t), at({ ...dot, ...place(t, fly) }, t));
    // Inside a group with a glow, the area that is drawn has to follow it.
    const glowing = (el) => ({ t: 'group', glow: '20 #f80', o: 0.8, el: [el] });
    assert.equal(at(glowing({ ...dot, x: 640, y: 600, fly }), t), at(glowing({ ...dot, ...place(t, fly) }), t));
  }
  assert.equal(at({ ...dot, x: 640, y: 600, fly: {}, at: 1, loop: 2 }, 3.5), at({ ...dot, ...place(0.5) }, 0)); // delayed, then again from the start
  const spots = (el, t) => [...at(el, t).matchAll(/translate\(([-\d.]+) ([-\d.]+)\)(?=[^<]*><circle)/g)].map((m) => [Number(m[1]) - 640, Number(m[2]) - 600]);
  const burst = { ...dot, x: 640, y: 600, fly: { speed: 400, spread: 90, g: 0 }, rep: { n: 60 } }, there = spots(burst, 1), angles = there.map(([x, y]) => Math.atan2(y, x) / rad), far = there.map(([x, y]) => Math.hypot(x, y));
  assert.equal(new Set(there.map(String)).size, 60); assert.deepEqual(there, spots(burst, 1));
  assert.ok(Math.min(...angles) >= -135.01 && Math.min(...angles) < -125 && Math.max(...angles) <= -44.99 && Math.max(...angles) > -55, 'the whole spread is used, and no more');
  assert.ok(Math.min(...far) >= 219 && Math.max(...far) <= 400.01 && Math.max(...far) - Math.min(...far) > 100);
  // Sparks are not there before the bang, also when each has a delay of its own; a single ball waits in view.
  const count = (el, t) => (at(el, t).match(/<circle/g) ?? []).length, sparks = { ...burst, at: 2 };
  assert.deepEqual([0, 1.9, 2, 2.2].map((t) => count(sparks, t)), [0, 0, 60, 60]); assert.equal(count({ ...dot, x: 640, y: 600, fly: {}, at: 2 }, 1), 1);
  const late = [0.1, 0.5, 1.2].map((t) => count({ ...burst, rep: { n: 60, jit: [0, 0, 1] } }, t)); assert.ok(late[0] < 20 && late[1] > 15 && late[1] < 50 && late[2] === 60, String(late));
  assert.match(at({ t: 'rect', w: 30, h: 4, turn: true, fly: { angle: 0, g: 700 } }, 1), /rotate\(45\)/);
  assert.doesNotMatch(at({ ...dot, x: 640, y: 600, fly: { speed: 20000, g: 20000 } }, 299, 300), /NaN|\d{7}/);
  assert.deepEqual(compileScene({ dur: 290, el: [{ ...dot, at: 201.7, x: 640, y: 760, fly: { speed: 900 } }] }).warnings, []);
  for (const [el, why] of [[{ fly: 5 }, /must be an object/], [{ fly: { power: 3 } }, /unknown property "power"/], [{ fly: { speed: 'fast' } }, /needs numbers/], [{ fly: {}, fall: { floor: 600 } }, /only one of/]]) assert.throws(() => at({ ...dot, ...el }, 0), why);
});
