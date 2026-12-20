import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePath, morph, pathLength } from '../src/path.js';
import { makeTrack, mixColor, parseColor } from '../src/tween.js';
import { compileScene, SceneError } from '../src/scene.js';
import { average } from '../src/raster.js';

test('motion blur: the mean of eight pictures is exact in every channel', async () => {
  const size = 4 * 5000, pics = Array.from({ length: 8 }, (_, k) => Uint8Array.from({ length: size }, (_, j) => (j < 400 ? 255 : j < 800 ? 0 : (j * 7919 + k * 104729 + (j * k) % 251) % 256)));
  const mean = Uint8Array.from({ length: size }, (_, j) => Math.floor((pics.reduce((a, p) => a + p[j], 0) + 4) / 8));
  assert.deepEqual(await average((i) => pics[i]), mean);
  assert.deepEqual(await average((i) => { const b = new Uint8Array(size + 1); b.set(pics[i], 1); return b.subarray(1); }), mean); // an odd place in memory, and buffers used before
  assert.equal((await average((i) => pics[i].subarray(0, 40))).length, 40);
});

const near = (a, b, eps = 0.5) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const problems = (spec) => { try { compileScene(spec); } catch (e) { assert.ok(e instanceof SceneError, e.stack); return e.problems.join('\n'); } return ''; };
const rect = (extra) => ({ id: 'a', t: 'rect', w: 10, h: 10, ...extra });

test('paths: every command, with lengths that match geometry', () => {
  near(pathLength(parsePath('circle 100')), 2 * Math.PI * 100, 1);
  near(pathLength(parsePath('M-100 0A100 100 0 1 1 100 0A100 100 0 1 1 -100 0Z')), 2 * Math.PI * 100, 1);
  near(pathLength(parsePath('M0 0h30v40H0z')), 140);
  near(pathLength(parsePath('M0 0l3 4')), 5, 0.01);
  for (const d of ['M0 0Q10 10 20 0T40 0', 'M0 0C1 1 2 2 3 3S5 5 6 6', 'M0,0L.5.5-1-1', 'm10 10 5 5']) assert.ok(parsePath(d).length);
});

test('paths: bad input gives a clear error', () => {
  assert.throws(() => parsePath('star5 100'), /path|shape|number/);
  assert.throws(() => parsePath('blob 100'), /unknown shape/);
  assert.throws(() => parsePath('M0 0L5'), /needs 2 numbers/);
  assert.throws(() => parsePath(''), /empty path/);
});

test('morph: hits both ends and keeps a sensible size in the middle', () => {
  assert.equal(morph('circle 50', 'rect 80', 0), parsePath('circle 50'));
  assert.equal(morph('circle 50', 'rect 80', 1), parsePath('rect 80'));
  const mid = pathLength(morph('circle 50', 'rect 80', 0.5));
  assert.ok(mid > 280 && mid < 340, `midpoint length ${mid}`);
});

test('tracks: ends at rest, monotone through middle keys, eases hit their targets', () => {
  const f = makeTrack('x', [{ t: 0, v: 0 }, { t: 1, v: 100 }, { t: 2, v: 300 }]);
  let last = -1;
  for (let t = 0; t <= 2; t += 0.02) { const v = f(t); assert.ok(v >= last, `went backwards at ${t}`); last = v; }
  assert.equal(f(1), 100);
  assert.equal(f(9), 300);
  assert.ok((f(1.01) - f(0.99)) / 0.02 > 50, 'should keep moving through a middle key');
  assert.equal(makeTrack('x', [{ t: 0, v: 5 }, { t: 1, v: 9, e: 'hold' }])(0.99), 5);
  for (const e of ['back', 'bounce', 'elastic', 'expo']) near(makeTrack('x', [{ t: 0, v: 0 }, { t: 1, v: 100, e }])(0.99999), 100, 0.2);
});

test('colours: parse, mix and fade from none', () => {
  assert.deepEqual(parseColor('#f00'), [1, 0, 0, 1]);
  assert.equal(parseColor('constructor'), null);
  assert.equal(mixColor('#ff0000', '#0000ff', 0), '#ff0000');
  assert.match(mixColor('none', '#ff0000', 0.5), /^#ff0000[78]/);
});

test('scene: static value is an implicit key at zero', () => {
  const s = compileScene({ dur: 1, el: [rect({ x: 100, k: { 1: { x: 500 } } })] });
  assert.match(s.svgAt(0), /translate\(100 0\)/);
  assert.match(s.svgAt(1), /translate\(500 0\)/);
  assert.equal(s.frames, 60);
});

test('scene: fractional key times sort by number, not by text', () => {
  const s = compileScene({ dur: 12, el: [rect({ k: { 10: { x: 1000 }, 2: { x: 200 }, '0.5': { x: 0 } } })] });
  assert.match(s.svgAt(2), /translate\(200 0\)/);
  assert.match(s.svgAt(10), /translate\(1000 0\)/);
});

test('scene: mistakes are all reported at once, with suggestions', () => {
  const p = problems({ dur: 0, els: [], el: [{ t: 'circle', r: 5, fil: 'red' }, { t: 'blob' }, rect({ k: { a: { x: 1 } } }), rect({ k: { 1: { x: 'left', e: 'zoom' } } })] });
  for (const want of [/dur must be/, /unknown top-level key "els"/, /did you mean "fill"/, /unknown type/, /key must be a time/, /unknown ease "zoom"/, /must be a number/, /duplicate id/]) assert.match(p, want);
});

test('scene: inherited object names are not accepted as types, shapes or eases', () => {
  assert.match(problems({ dur: 1, el: [{ t: 'constructor' }] }), /unknown type/);
  assert.match(problems({ dur: 1, el: [rect({ k: { 1: { x: 1, e: 'toString' } } })] }), /unknown ease/);
  assert.match(problems({ dur: 1, el: [{ t: 'use', ref: 'constructor' }] }), /no def named/);
});

test('scene: a def that uses itself is rejected instead of hanging', () => {
  assert.match(problems({ dur: 1, defs: { a: [{ t: 'use', ref: 'a' }] }, el: [{ t: 'use', ref: 'a' }] }), /uses itself/);
});

test('scene: text and attributes are escaped', () => {
  const svg = compileScene({ dur: 1, el: [{ t: 'text', text: '<a & "b">', id: '"/><script>' }] }).svgAt(0);
  assert.ok(svg.includes('<text') && !svg.includes('<script>') && !svg.includes('<a &'));
  assert.match(problems({ dur: 1, el: [rect({ fill: '"/><script>' })] }), /must be a colour/);
});

test('scene: before its first key a property holds that value, so late entrances stay hidden', () => {
  const s = compileScene({ dur: 4, el: [rect({ k: { 3: { o: 0 }, 3.4: { o: 1 } } })] });
  for (const t of [0, 1.5, 3]) assert.ok(!s.svgAt(t).includes('<g '), `visible at ${t}s`);
  assert.ok(s.svgAt(3.4).includes('<g '));
});
