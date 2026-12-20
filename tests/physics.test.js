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
