// Flat line ends, which pie and ring charts need.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from '../src/scene.js';

const pixels = async (el, t = 0) => { const px = new Resvg(compileScene({ dur: 2, size: [640, 360], bg: '#000', el: [el] }).svgAt(t)).render().pixels; await new Promise((r) => setImmediate(r)); return (x, y) => px[(y * 640 + x) * 4]; };

test('flat line ends stop where the line stops, round ones reach past it', async () => {
  const quarter = { t: 'path', d: 'circle 100', x: 320, y: 180, stroke: '#fff', sw: 40, trim: 0.25 };
  for (const [el, past] of [[quarter, 255], [{ ...quarter, cap: 'round' }, 255], [{ ...quarter, cap: 'flat' }, 0], [{ t: 'group', cap: 'flat', el: [quarter] }, 0], [{ t: 'group', cap: 'flat', el: [{ ...quarter, cap: 'round' }] }, 255]]) {
    const at = await pixels(el);
    assert.equal(at(335, 80), 255, 'on the line');
    assert.equal(at(310, 80), past, `before its start, ${JSON.stringify(el)}`);
  }
});

test('a pie made of copies shows each share at its true size', async () => {
  const at = await pixels({ t: 'path', d: 'circle 60', x: 320, y: 180, sw: 120, cap: 'flat', in: 'draw 0.1 0.2', rep: { at: 0.2, vals: { trim: [0.5, 0.25, 0.25], rot: [0, 180, 270], stroke: ['#ff0000', '#800000', '#400000'] } } }, 1.5), shares = {};
  for (let a = 2.5; a < 360; a += 5) { const v = at(Math.round(320 + 90 * Math.sin((a * Math.PI) / 180)), Math.round(180 - 90 * Math.cos((a * Math.PI) / 180))); shares[v] = (shares[v] ?? 0) + 1; }
  assert.deepEqual(shares, { 255: 36, 128: 18, 64: 18 });
});

test('a closed line can be filled, and mirrored groups face the other way', async () => {
  const shape = { t: 'line', pts: [[-100, 80], [100, 80], [0, -80]], closed: true, stroke: '#fff', fill: '#ff0000', x: 320, y: 180 };
  assert.equal((await pixels(shape))(320, 200), 255);
  const nose = (sx) => pixels({ t: 'group', x: 320, y: 180, sx, el: [{ t: 'circle', r: 10, x: 100, fill: '#fff' }] });
  assert.deepEqual([(await nose(1))(420, 180), (await nose(1))(220, 180), (await nose(-1))(420, 180), (await nose(-1))(220, 180)], [255, 0, 0, 255]);
});

test('other words for line ends are answered clearly', () => {
  const make = (more) => compileScene({ dur: 1, el: [{ t: 'line', pts: [[0, 0], [9, 9]], ...more }] });
  assert.throws(() => make({ cap: 'butt' }), /cap must be round or flat/);
  assert.throws(() => make({ strokeLinecap: 'butt' }), /did you mean "cap"/);
  assert.throws(() => make({ k: { 1: { cap: 'flat' } } }), /"cap" cannot be animated/);
});
