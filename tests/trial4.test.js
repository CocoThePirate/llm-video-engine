// Gaps found when a smaller model wrote scenes from the guide alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileScene } from '../src/scene.js';

const make = (el) => compileScene({ dur: 2, size: [1280, 720], el });
const bit = { t: 'rect', w: 9, h: 9, x: 640, y: 360, rep: { n: 25, jit: [600, 300] } };
/** Positions of the copies, taken from the wrapper each copy sits in. */
const spots = (svg) => [...svg.matchAll(/<g transform="translate\(([-\d.]+) ([-\d.]+)\)"><g transform="translate\(640 360\)"/g)].map((m) => `${m[1]} ${m[2]}`);

test('every scattered element has its own pattern, the same in every render', () => {
  const both = spots(make([bit, bit]).svgAt(0)), again = spots(make([bit, bit]).svgAt(0)), one = spots(make([bit]).svgAt(0));
  assert.equal(one.length, 25);
  assert.equal(new Set(both).size, 50, 'no copy lands on another');
  assert.deepEqual(both, again);
  assert.deepEqual(both.slice(0, 25), one, 'the first keeps its pattern when another is added');
  // Parts in one group stay together.
  const pair = make([{ t: 'group', x: 640, y: 360, rep: { n: 9, jit: [300, 200] }, el: [{ t: 'circle', r: 5 }, { t: 'circle', r: 9 }] }]).svgAt(0);
  assert.equal(pair.split('<circle').length - 1, 18);
});

test('with n, shorter lists of values repeat; without it they must match', () => {
  const fills = (rep) => [...make([{ t: 'circle', r: 9, x: 99, y: 99, rep }]).svgAt(0).matchAll(/<circle[^>]*fill="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(fills({ n: 5, x: 50, vals: { fill: ['#f00', '#0f0'] } }), ['#f00', '#0f0', '#f00', '#0f0', '#f00']);
  assert.deepEqual(fills({ n: 4, x: 50, vals: { fill: ['#f00', '#0f0'], r: [5, 6, 7, 8] } }), ['#f00', '#0f0', '#f00', '#0f0']);
  const words = make([{ t: 'group', x: 99, y: 99, rep: { n: 3, x: 99, vals: { $a: ['p', 'q'] } }, el: [{ t: 'text', text: '$a', size: 20 }] }]).svgAt(0);
  assert.deepEqual([...words.matchAll(/>([pq])</g)].map((m) => m[1]), ['p', 'q', 'p']);
  for (const rep of [{ x: 50, vals: { fill: ['#f00', '#0f0'], r: [5, 6, 7] } }, { n: 2, vals: { r: [5, 6, 7] } }, { n: 2, vals: { r: [] } }]) assert.throws(() => fills(rep), /shorter lists repeat/);
});
