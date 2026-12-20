// Videos made of several scenes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from '../src/scene.js';
import { hardToRead } from '../src/readable.js';

const size = [640, 360], make = (scenes, top) => compileScene({ size, scenes, ...top });
const pixel = async (scene, t, x, y) => { const px = new Resvg(scene.svgAt(t), { font: { loadSystemFonts: false } }).render().pixels; await new Promise((r) => setImmediate(r)); return [...px.slice((y * 640 + x) * 4, (y * 640 + x) * 4 + 3)]; };
const dot = (more) => ({ t: 'circle', r: 20, x: 100, y: 100, fill: '#fff', ...more });

test('each scene has its own clock, background and place, and replaces the one before', async () => {
  const s = make([{ dur: 2, bg: '#ff0000', el: [dot({ k: { 1: { x: 100 }, 2: { x: 300 } } })] }, { dur: 3, bg: '#0000ff', el: [dot({ k: { 1: { x: 100 }, 2: { x: 300 } } })] }, { dur: 1, in: 'cut', el: [] }], { bg: '#00ff00' });
  assert.equal(s.dur, 6); assert.equal(s.frames, 360);
  assert.deepEqual(await pixel(s, 0, 600, 300), [255, 0, 0]); // the first scene is there at once
  assert.deepEqual(await pixel(s, 0.5, 100, 100), [255, 255, 255]);
  const mid = await pixel(s, 2.25, 600, 300); assert.ok(mid[0] > 60 && mid[2] > 60, `fading ${mid}`);
  assert.deepEqual(await pixel(s, 2.6, 600, 300), [0, 0, 255]);
  assert.deepEqual(await pixel(s, 2.9, 100, 100), [255, 255, 255]); assert.deepEqual(await pixel(s, 4.2, 300, 100), [255, 255, 255]);
  assert.deepEqual(await pixel(s, 5, 600, 300), [0, 255, 0]); // cut, with the background shared by all
});

test('a sliding scene leaves no strip of the old one at the edge', async () => {
  for (const name of ['left', 'right', 'rise', 'drop']) {
    const s = make([{ dur: 1, bg: '#ff0000' }, { dur: 2, bg: '#0000ff', in: `${name} 1`, el: [dot()] }]), [a, ...others] = [await pixel(s, 1.5, 320, 180), await pixel(s, 1.5, 2, 2), await pixel(s, 1.5, 637, 357)];
    for (const b of others) assert.deepEqual(b, a, name);
    assert.ok(a[0] > 40 && a[2] > 40, `${name} is halfway: ${a}`);
    assert.deepEqual(await pixel(s, 2.5, 100, 100), [255, 255, 255]);
  }
});

test('top-level elements lie over all scenes, and backgrounds can change', async () => {
  const s = make([{ dur: 1, bg: '#f00', el: [] }, { dur: 2, bg: { 0: '#0000ff', 2: '#00ff00' } }], { el: [dot()] });
  for (const t of [0.5, 1.2, 2.9]) assert.deepEqual(await pixel(s, t, 100, 100), [255, 255, 255]);
  const end = await pixel(s, 2.98, 600, 300); assert.ok(end[1] > 240 && end[2] < 40, String(end));
});

test('sounds count from the start of their scene', () => {
  const s = make([{ dur: 2, sfx: { 0.5: 'pop' } }, { dur: 2, sfx: { 0: ['whoosh', 'ding'], 1: 'pop' } }], { audio: { music: 'calm', sfx: { 2: 'thud' } } });
  assert.deepEqual(s.audio, { music: 'calm', sfx: { 0.5: 'pop', 2: ['thud', 'whoosh', 'ding'], 3: 'pop' } });
  assert.deepEqual(make([{ dur: 1, sfx: { 0: 'pop' } }]).audio, { sfx: { 0: 'pop' } });
  assert.equal(make([{ dur: 1 }]).audio, undefined);
});

test('mistakes in scenes are explained', () => {
  for (const [scenes, top, want] of [[[], {}, /scenes must be a list/], [[{ el: [] }], {}, /scenes\[0\]\.dur must be seconds/], [[{ dur: 2, title: 'x' }], {}, /scenes\[0\]: unknown property "title"; use dur/], [[{ dur: 2 }, { dur: 2, in: 'slide' }], {}, /scenes\[1\]\.in must be a transition/], [[{ dur: 2 }, { dur: 2, in: 'fade 3' }], {}, /scenes\[1\]\.in must/],
    [[{ dur: 2 }], { dur: 5 }, /leave out dur: .* 2s/], [[{ dur: 2 }], { cam: { s: 2 } }, /cam cannot be used with scenes/], [[{ dur: 2, sfx: { 0: 'pop' } }], { audio: 'a.mp3' }, /sfx cannot be added/], [[{ dur: 2, sfx: { 0: 'bang' } }], {}, /audio\.sfx/], [[{ dur: 2, bg: 'bluish' }], {}, /scenes\[0\]\.bg/], [[{ dur: 2, el: [{ t: 'circle' }] }], {}, /scenes\[0\]\.el\[0\]/], [[7], {}, /scenes\[0\] must be an object/], ['x', {}, /scenes must be a list/]]) assert.throws(() => make(scenes, top), want);
  assert.throws(() => compileScene({ dur: 1 }), /el must be an array/);
});

test('notes know about scenes', async () => {
  const text = (words, more) => ({ t: 'text', text: words, x: 320, y: 180, size: 40, ...more });
  assert.deepEqual(make([{ dur: 2, el: [text('One')] }, { dur: 2, in: 'fade 2', el: [text('Two')] }]).warnings, []); // not an overlap
  assert.deepEqual(make([{ dur: 2, el: [] }, { dur: 2, el: [dot({ id: 'd', k: { 0: { x: 50 }, 5: { x: 90 } } })] }, { dur: 9, el: [] }]).warnings, ['"d" has a key at 5s, but its scene ends at 2s, so it never gets there']);
  assert.match((await hardToRead(make([{ dur: 9, el: [text('Fine')] }, { dur: 2, bg: '#fff', el: [text('Lost')] }, { dur: 9, el: [text('Good')] }]))).join(), /^text "Lost" is hard to read/);
});

test('a brief overlap is judged the same in a short and in a long video', () => {
  const pass = (seconds) => [{ t: 'text', text: 'Standing', x: 320, y: 180, size: 40 }, { t: 'text', text: 'Passing', x: 320, size: 40, k: { 0: { y: 60 }, 1: { y: 60 }, 1.01: { y: 190, e: 'lin' }, [1 + seconds]: { y: 190 }, [1.01 + seconds]: { y: 320, e: 'lin' } } }];
  for (const [seconds, noted] of [[0.2, false], [0.7, true]]) for (const before of [1, 7.3, 15, ...Array.from({ length: 12 }, (_, i) => 20 + i * 1.3)]) {
    const { warnings } = make([{ dur: before }, { dur: 4, in: 'cut', el: pass(seconds) }]);
    assert.equal(warnings.length, noted ? 1 : 0, `${seconds}s after ${before}s: ${warnings}`);
  }
});

test('lines of text that touch the next text are reported', () => {
  const two = (y) => compileScene({ dur: 3, el: [{ t: 'text', text: '2. Pour the water over the tea', size: 56, weight: 700, x: 840, y: 340, wrap: 620 }, { t: 'text', text: 'Pour it over the leaves and cover the pot.', size: 34, x: 840, y, wrap: 560 }] }).warnings;
  assert.match(two(420).join(), /overlap/); assert.deepEqual(two(450), []);
});
