import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from '../src/scene.js';
import { parsePath } from '../src/path.js';
import { hardToRead } from '../src/readable.js';

const make = (el, more) => compileScene({ dur: 4, size: [640, 360], el: [].concat(el), ...more }), R = { t: 'rect', w: 400, h: 400, fill: '#fff' };
const pixels = (el, t = 0) => { const px = new Resvg(make(el).svgAt(t)).render().pixels; return (x, y) => px[(y * 640 + x) * 4]; };

test('clip: only what is inside the shape is drawn', () => {
  const group = (clip, more, el = [R]) => ({ t: 'group', x: 320, y: 180, clip, el, ...more });
  const box = pixels(group('rect 200 100')); assert.deepEqual([box(320, 180), box(225, 135), box(215, 180), box(320, 125)], [255, 255, 0, 0]);
  const round = pixels(group('rect 200 100 40')); assert.deepEqual([round(320, 180), round(223, 133), round(320, 133)], [255, 0, 255]);
  const turned = pixels(group('rect 200 40', { rot: 90, s: 1.5 })); assert.deepEqual([turned(320, 60), turned(220, 180)], [255, 0], 'it moves with its element');
  const alone = pixels({ ...R, x: 320, y: 180, clip: 'circle 50' }); assert.deepEqual([alone(320, 180), alone(320, 120)], [255, 0], 'on a single shape');
  const iris = { ...group('circle 0'), k: { 0: { clip: 'circle 0' }, 2: { clip: 'circle 100', e: 'lin' } } };
  assert.deepEqual([0.01, 1, 2].map((t) => pixels(iris, t)(320, 115)), [0, 0, 255]); assert.equal(pixels(iris, 1)(320, 140), 255);
  assert.match(make(group('rect 200 100', { shadow: '0 0 9 #f00' })).svgAt(0), /filter="url\(#\w+\)"[^>]*>.*clip-path/, 'a shadow follows the cut shape');
  assert.equal(make(group('M0 0L90 0')).svgAt(0).includes('clip-path'), false, 'a shape without an inside shows nothing');
  assert.throws(() => make(group('blob 3')), /clip: unknown shape "blob"/); assert.throws(() => make(group(5)), /clip must be a string/);
  assert.throws(() => make({ ...R, mask: 'circle 5' }), /did you mean "?clip/i);
  assert.equal(parsePath('rect 200 100 500')[0].segs.length >= 4, true); assert.throws(() => parsePath('rect 1 2 3 4'), /1 to 3 numbers/);
});

test('clip: a thing falls until its visible part touches the floor', () => {
  const y = (clip) => Number(/translate\(320 ([-\d.]+)\)/.exec(make({ t: 'group', x: 320, y: 50, fall: { floor: 300, bounce: 0, squash: 0 }, ...(clip && { clip }), el: [{ t: 'rect', w: 100, h: 200 }] }).svgAt(3.9))[1]);
  assert.equal(y(), 200); assert.equal(y('rect 100 100'), 250);
});

test('clip: notes know what is cut off', async () => {
  const line = (i) => ({ t: 'text', id: `l${i}`, text: `Message ${i}`, y: i * 60, size: 30 }), warn = (el) => make(el).warnings;
  const list = { t: 'group', x: 320, y: 180, clip: 'rect 300 200', el: [{ t: 'group', k: { 0: { y: 0 }, 4: { y: -300, e: 'lin' } }, el: [0, 1, 2, 3, 4, 5, 6].map(line) }] };
  assert.deepEqual(warn(list), [], 'a list that scrolls'); assert.deepEqual(await hardToRead(make(list)), []);
  const still = { t: 'group', x: 320, y: 180, clip: 'rect 120 200', el: [line(0)] }; assert.match(warn(still).join(), /^text "l0" is cut off by the "clip" around it, by \d+px; make the clip larger or the text smaller$/);
  assert.match(warn({ t: 'group', x: 320, y: 180, clip: 'rect 120 100', el: [R, { t: 'circle', id: 'far', r: 9, x: 200 }] }).join(), /"far" never appears/);
  // Two texts at the same place in two windows do not overlap when only one of them is in view.
  const hidden = { t: 'group', x: 320, y: 180, clip: 'rect 300 50', el: [{ ...line(2), id: 'below' }, R] }; assert.doesNotMatch(warn([hidden, { ...line(0), id: 'top', x: 320, y: 300, fill: '#f80' }]).join(), /overlap/);
});

test('clip: inside it the picture is the same as without it, outside is only the background', async () => {
  const look = async (el, t) => { const s = compileScene({ dur: 4, size: [640, 360], bg: '#123', el }), px = new Resvg(s.svgAt(t)).render().pixels; await new Promise((r) => setImmediate(r)); return px; };
  const el = [{ t: 'rect', x: 320, y: 300, w: 640, h: 90, fill: 'lin 0 #2a9d8f #e9c46a' }, { t: 'circle', r: 40, x: 200, y: 180, fill: '#e76f51', rep: { n: 5, x: 70 }, k: { 4: { y: 90 } } }, { t: 'group', x: 320, y: 120, o: 0.7, shadow: '4 6 8 #000', el: [{ t: 'path', d: 'star 5 60', fill: '#fff', spin: 40 }] }];
  const cut = [{ t: 'group', x: 320, y: 180, clip: 'rect 320 200', el: [{ t: 'group', x: -320, y: -180, px: 0, py: 0, el }] }];
  for (const t of [0.5, 3]) {
    const [whole, part] = [await look(el, t), await look(cut, t)]; let inside = 0, outside = 0;
    for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) {
      const i = (y * 640 + x) * 4, within = x >= 160 && x < 480 && y >= 80 && y < 280, want = within ? [whole[i], whole[i + 1], whole[i + 2]] : [0x11, 0x22, 0x33];
      if (want.some((v, k) => Math.abs(v - part[i + k]) > 3)) within ? inside++ : outside++;
    }
    assert.equal(outside, 0); assert.ok(inside < 20, `${inside} pixels differ inside`); // single pixels on curved edges may
  }
});
