import test from 'node:test';
import assert from 'node:assert/strict';
import { pointAt } from '../src/path.js';
import { compileScene } from '../src/scene.js';

const svg = (el, t, top) => compileScene({ dur: 4, el: [el], ...top }).svgAt(t);
const dot = { id: 'd', t: 'circle', r: 5 };

test('rep: spacing, delay, grid and repeatable scatter', () => {
  const row = svg({ ...dot, rep: { n: 4, x: 100 } }, 0);
  for (const x of [0, 100, 200, 300]) assert.ok(row.includes(`translate(${x} 0)`), `no copy at ${x}`);
  const late = { ...dot, in: 'fade 0 0.01', rep: { n: 4, x: 10, at: 1 } };
  assert.equal(svg(late, 0.5).split('<circle').length - 1, 1);
  assert.equal(svg(late, 2.5).split('<circle').length - 1, 3);
  assert.ok(svg({ ...dot, rep: { n: 4, x: 10, y: 20, cols: 2 } }, 0).includes('translate(10 20)'));
  const scatter = { ...dot, rep: { n: 30, jit: [200, 100] } };
  assert.equal(svg(scatter, 0), svg(scatter, 0));
  assert.throws(() => svg({ ...dot, rep: { n: 1e9 } }, 0), /n \(1 to 500\)/);
  assert.throws(() => svg({ ...dot, rep: { n: 2, dx: 5 } }, 0), /unknown property "dx"/);
});

test('rep: copies keep their parallax depth', () => {
  const s = svg({ ...dot, depth: 0, rep: { n: 2, x: 10 } }, 0, { cam: { x: 900 } });
  assert.ok(!s.includes('translate(-'), 'pinned copies must ignore the camera');
});

test('counters format numbers as they change', () => {
  const el = { t: 'text', text: '{n} cups, {n:1}%', n: 0, k: { 2: { n: 12000, e: 'lin' } } };
  assert.match(svg(el, 0), />0 cups, 0\.0%</);
  assert.match(svg(el, 1), />6,000 cups, 6,000\.0%</);
  assert.match(svg({ ...el, in: 'type 0 1' }, 3), /12,000 cups/);
});

test('along: follows the path by distance and can face forwards', () => {
  const q = pointAt('M0 0L100 0L100 100', 0.75);
  assert.ok(Math.abs(q.x - 100) < 0.01 && Math.abs(q.y - 50) < 0.01 && Math.abs(q.angle - 90) < 0.01);
  const el = { ...dot, along: 'M0 0L100 0L100 100', turn: true, p: 0, k: { 1: { p: 1, e: 'lin' } } };
  assert.match(svg(el, 0.75), /translate\(100 50\)rotate\(90\)/);
  assert.throws(() => svg({ ...dot, along: 'nope' }, 0), /along/);
});
