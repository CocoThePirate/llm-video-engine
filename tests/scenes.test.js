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
  for (const name of ['left', 'right', 'rise', 'drop', 'blur']) {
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

test('text of a scene that is over is not judged while the next scene covers it', async () => {
  const text = (words, fill) => [{ t: 'text', text: words, x: 320, y: 180, size: 60, weight: 800, fill }];
  for (const name of ['pop', 'spin', 'fade']) assert.deepEqual(await hardToRead(make([{ dur: 0.5, bg: '#000', el: text('Over', '#888') }, { dur: 5, bg: '#777', in: `${name} 4`, el: [] }])), [], name);
  assert.match((await hardToRead(make([{ dur: 3, bg: '#777', el: text('Pale', '#888') }, { dur: 2, el: [] }]))).join(), /"Pale" is hard to read/);
});

test('a background shared by scenes keeps changing through all of them', async () => {
  const s = make([{ dur: 1 }, { dur: 1, in: 'cut' }, { dur: 1, in: 'left 0.2' }, { dur: 1, in: 'cut' }], { bg: { 0: '#000000', 4: '#ffffff' } }), one = compileScene({ size, dur: 4, bg: { 0: '#000000', 4: '#ffffff' }, el: [] });
  for (const t of [0.5, 1.5, 2.5, 3.5]) assert.deepEqual(await pixel(s, t, 320, 300), await pixel(one, t, 320, 300), `${t}s`);
  const [early] = await pixel(s, 1.5, 320, 300), [late] = await pixel(s, 3.5, 320, 300); assert.ok(early > 20 && late > early + 60, `${early} ${late}`);
  assert.deepEqual(s.warnings, []);
  assert.equal(await pixel(make([{ dur: 1 }], { bg: {} }), 0.5, 5, 5).then(String), '0,0,0');
});

test('scene lengths add up exactly, so cuts come on their frame', () => {
  assert.equal(make(Array.from({ length: 50 }, () => ({ dur: 2.4 }))).dur, 120);
  for (const dur of [2.4, 1.2, 0.1, 0.7, 3.3]) { const s = make(Array.from({ length: 40 }, (_, i) => ({ dur, in: 'cut', bg: i % 2 ? '#111111' : '#222222' })));
    for (let i = 1; i < 40; i++) { const f = Math.round(i * dur * 60), svg = s.svgAt(f / 60), want = i % 2 ? '#111111' : '#222222', last = svg.lastIndexOf(want), other = svg.lastIndexOf(i % 2 ? '#222222' : '#111111'); assert.ok(last > other, `cut ${i} of ${dur}s scenes`); } }
});

test('a def used in a short and in a long scene, and scenes without elements, raise no notes', () => {
  const defs = { logo: [dot({ k: { 0: { x: 100 }, 4: { x: 500 } } })] }, use = { t: 'use', ref: 'logo' };
  assert.deepEqual(make([{ dur: 2, el: [use] }, { dur: 6, el: [use] }], { defs }).warnings, []);
  assert.deepEqual(make([{ dur: 2, el: [use] }, { dur: 3, el: [use] }], { defs }).warnings, ['defs.logo[0] has a key at 4s, but its scene ends at 3s, so it never gets there']);
  assert.deepEqual(make([{ dur: 2 }, { dur: 2, in: 'left 0.5' }]).warnings, []);
  assert.match(make([{ dur: 2 }, { dur: 2, in: 'left 0.5', el: [dot({ id: 'lost', x: 9000 })] }]).warnings.join(), /^"lost" never appears/);
  const many = Array.from({ length: 40 }, () => ({ dur: 3, el: [0, 1, 2, 3, 4].map((i) => dot({ x: 100 + i * 90, at: i * 0.5, in: 'pop 0 0.3' })) }));
  assert.deepEqual(make(many).warnings, []);
});

test('videos can last five minutes, but not more pixels than can be drawn in time', () => {
  const parts = (n, dur) => Array.from({ length: n }, () => ({ dur }));
  assert.equal(make(parts(10, 30)).dur, 300);
  assert.throws(() => make(parts(11, 30)), /the scenes last 330s together, above the limit of 300s/);
  assert.throws(() => compileScene({ dur: 301, el: [] }), /dur must be seconds between 0 and 300/);
  assert.equal(compileScene({ dur: 120, size: [3840, 2160], fps: 120, el: [] }).frames, 14400);
  assert.throws(() => compileScene({ dur: 300, size: [3840, 2160], fps: 60, el: [] }), /3840x2160 at 60 fps can be at most 240s long/);
});

test('lines of text that touch the next text are reported', () => {
  const two = (y) => compileScene({ dur: 3, el: [{ t: 'text', text: '2. Pour the water over the tea', size: 56, weight: 700, x: 840, y: 340, wrap: 620 }, { t: 'text', text: 'Pour it over the leaves and cover the pot.', size: 34, x: 840, y, wrap: 560 }] }).warnings;
  assert.match(two(420).join(), /overlap/); assert.deepEqual(two(450), []);
});
