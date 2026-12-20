// The box behind a text: "box":"24 16 #fff".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileScene, SceneError } from '../src/scene.js';
import { draw } from '../src/raster.js';
import { hardToRead } from '../src/readable.js';

const breathe = () => new Promise((r) => setImmediate(r)), W = 640, H = 360;
/** The box of everything that is red: the label, not its letters. */
async function red(el, t = 0, dur = 4) {
  const px = draw(compileScene({ dur, size: [W, H], bg: '#000', el: [el] }).svgAt(t)).pixels; await breathe();
  const b = [W, H, -1, -1]; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4] > 128 && px[(y * W + x) * 4 + 2] < 80) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x + 1); b[3] = Math.max(b[3], y + 1); }
  return b;
}
const label = { t: 'text', text: 'Hello there', size: 40, x: 320, y: 180, fill: '#00f', box: '20 0 #f00' }, near = (a, b, d = 1.5) => Math.abs(a - b) <= d;

test('the box fits its text and is centred on it', async () => {
  const b = await red(label), long = await red({ ...label, text: 'Hello there again' }), wide = await red({ ...label, box: '50 0 #f00' });
  assert.ok(near(b[3] - b[1], 80) && near((b[0] + b[2]) / 2, 320) && near((b[1] + b[3]) / 2, 180), String(b));
  assert.ok(long[2] - long[0] > b[2] - b[0] + 60, 'more words, wider box'); assert.ok(near(wide[2] - wide[0], b[2] - b[0] + 60) && near(wide[3] - wide[1], 140));
});

test('boxes line up with the anchor, and hold every line', async () => {
  const [l, r, two] = [await red({ ...label, anchor: 'l' }), await red({ ...label, anchor: 'r' }), await red({ ...label, text: 'Hello\nthere' })];
  assert.ok(near(l[0], 300), String(l)); assert.ok(near(r[2], 340), String(r)); assert.ok(near(two[3] - two[1], 80 + 46), String(two));
});

test('the box moves, pops and fades with its text, also letter by letter', async () => {
  const later = { ...label, in: 'fade 1 0.5' }; assert.equal((await red(later, 0.5))[2], -1); assert.ok((await red(later, 2))[2] > 0);
  const typed = { ...label, in: 'type 1 1' }, half = await red(typed, 1.5), whole = await red(typed, 3); assert.equal((await red(typed, 0.5))[2], -1); assert.deepEqual(half, whole);
  const out = { ...label, split: 'char', out: 'fade 1 0.3' }; assert.equal((await red(out, 3.5))[2], -1);
});

test('what lands stands on its box', async () => {
  const b = await red({ ...label, y: 60, fall: { floor: 300 } }, 3.9); assert.ok(near(b[3], 300), String(b));
  const f = await red({ ...label, y: 60, spin: 300, fly: { speed: 100, angle: -90, floor: 300 } }, 7.9, 8); assert.ok(near(f[3], 300), String(f));
});

test('a box that hides its text is noted, one that makes it readable is not', async () => {
  const read = (more) => hardToRead(compileScene({ dur: 3, size: [W, H], bg: '#fff', el: [{ ...label, size: 60, ...more }] }));
  assert.equal((await read({ fill: '#fff', box: '20 10 #123' })).length, 0); assert.equal((await read({ fill: '#fff', box: '20 10 #fff' })).length, 1);
});

test('mistakes in a box are explained', () => {
  for (const box of ['#fff', '20 #fff', 20, '20 10 nocolour', '-5 0 #fff', '20 10']) assert.throws(() => compileScene({ dur: 2, el: [{ ...label, box }] }), (e) => e instanceof SceneError && /box must be padding, corner radius and colour/.test(e.message), String(box));
  assert.throws(() => compileScene({ dur: 2, el: [{ t: 'circle', r: 5, box: '20 0 #fff' }] }), SceneError);
  compileScene({ dur: 2, el: [{ ...label, box: '20 0 lin 90 #f80 #08f' }, { ...label, text: '{n}', n: 0, k: { 1: { n: 900 } } }] });
});
