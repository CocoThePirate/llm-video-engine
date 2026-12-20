// Arrowheads on lines and paths, lines through a text, and sound written at the wrong place.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileScene, SceneError } from '../src/scene.js';
import { draw } from '../src/raster.js';
import { hardToRead } from '../src/readable.js';

const W = 640, H = 360, line = { t: 'line', x: 100, y: 180, pts: [[0, 0], [400, 0]], sw: 6, stroke: '#fff', arrow: 40 };
async function picture(el, t = 0) {
  const px = draw(compileScene({ dur: 3, size: [W, H], bg: '#000', el: [el] }).svgAt(t)).pixels; await new Promise((r) => setImmediate(r));
  const lit = (x, y) => px[(y * W + x) * 4] > 128; return { lit, tall: (x) => { let n = 0; for (let y = 0; y < H; y++) n += lit(x, y); return n; }, right: () => { for (let x = W - 1; x >= 0; x--) for (let y = 0; y < H; y++) if (lit(x, y)) return x + 1; return 0; } };
}

test('the head ends exactly where the line does, and is as long as asked', async () => {
  const p = await picture(line); assert.ok(Math.abs(p.right() - 500) <= 1, String(p.right()));
  assert.ok(Math.abs(p.tall(462) - 38) <= 3, String(p.tall(462))); assert.equal(p.tall(450), 6); assert.ok(p.tall(497) <= 4, 'sharp at the tip');
});

test('the head travels with the tip while the line is drawn', async () => {
  const el = { ...line, in: 'draw 0 2 lin' }, half = await picture(el, 1); assert.ok(Math.abs(half.right() - 300) <= 2, String(half.right())); assert.ok(half.tall(262) > 30);
  assert.equal((await picture(el, 0)).right(), 0);
});

test('on a curve the head points along it, and dashes stay', async () => {
  const curve = await picture({ t: 'path', d: 'M100 60 C 300 60 400 100 400 300', sw: 6, stroke: '#fff', arrow: 40 }); assert.ok(curve.lit(400, 290) && curve.lit(385, 264) && curve.lit(411, 264), 'it points down there');
  const dashed = await picture({ ...line, dash: '20 20' }); assert.ok(dashed.tall(462) > 30); let gaps = 0; for (let x = 110; x < 440; x++) gaps += dashed.tall(x) === 0; assert.ok(gaps > 80, String(gaps));
});

test('an arrow that cannot show is noted', () => {
  const notes = (el) => compileScene({ dur: 2, el: [el] }).warnings.filter((n) => n.includes('"arrow"'));
  assert.equal(notes(line).length, 0); assert.equal(notes({ t: 'path', d: 'M100 60 L 400 300', stroke: '#fff', arrow: 20 }).length, 0);
  assert.equal(notes({ ...line, closed: true }).length, 1); assert.equal(notes({ t: 'path', d: 'circle 50', stroke: '#fff', arrow: 20, x: 200, y: 200 }).length, 1);
  assert.throws(() => compileScene({ dur: 2, el: [{ t: 'circle', r: 9, arrow: 5 }] }), SceneError);
});

test('a price that is crossed out is not covered, one half under a card is', async () => {
  const old = { t: 'text', id: 'old', text: '$80', size: 90, x: 320, y: 180, fill: '#333' }, read = (el) => hardToRead(compileScene({ dur: 3, size: [W, H], bg: '#fff', el: [old, el] }));
  assert.deepEqual(await read({ t: 'line', pts: [[-110, 0], [110, 0]], x: 320, y: 180, sw: 10, stroke: '#e11' }), []);
  assert.equal((await read({ t: 'rect', w: 300, h: 60, x: 320, y: 220, fill: '#e11' })).length, 1); assert.equal((await read({ t: 'rect', w: 300, h: 40, x: 320, y: 180, fill: '#e11' })).length, 1);
});

test('sound at the top level is sent to its place', () => {
  for (const [k, v] of [['sfx', { 1: 'pop' }], ['music', 'calm']]) assert.throws(() => compileScene({ dur: 2, el: [line], [k]: v }), (e) => e instanceof SceneError && /goes inside "audio"/.test(e.message));
});
