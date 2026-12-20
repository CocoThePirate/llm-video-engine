// Videos made of several scenes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from '../src/scene.js';
import { hardToRead as judge } from '../src/readable.js';
import { previewTimes } from '../src/pipeline.js';

// What is found must not depend on how busy the computer is; only the test about time gives a limit of its own.
const hardToRead = (scene, budget = 60_000) => judge(scene, budget);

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
    [[{ dur: 2 }], { dur: 5 }, /leave out dur: .* 2s/], [[{ dur: 2 }], { cam: { s: 2 } }, /cam belongs inside a scene/], [[{ dur: 2, cam: { zoom: 2 } }], {}, /scenes\[0\]\.cam: unknown property "zoom"/], [[{ dur: 2, cam: { follow: 'x' } }], {}, /scenes\[0\]\.cam\.follow: no element with id "x"/], [[{ dur: 2, sfx: { 0: 'pop' } }], { audio: 'a.mp3' }, /sfx cannot be added/], [[{ dur: 2, sfx: { 0: 'bang' } }], {}, /audio\.sfx/], [[{ dur: 2, bg: 'bluish' }], {}, /scenes\[0\]\.bg/], [[{ dur: 2, el: [{ t: 'circle' }] }], {}, /scenes\[0\]\.el\[0\]/], [[7], {}, /scenes\[0\] must be an object/], ['x', {}, /scenes must be a list/]]) assert.throws(() => make(scenes, top), want);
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

test('a cut after a scene of 2/3 s comes on its frame', () => {
  const s = make([{ dur: 2 / 3, bg: '#111111' }, { dur: 1, in: 'cut', bg: '#222222' }]); assert.ok(!s.svgAt(39 / 60).includes('#222222')); assert.ok(s.svgAt(40 / 60).includes('#222222'));
});

test('each scene can have its own camera, with depth and follow', async () => {
  const el = [dot({ id: 'a', k: { 0: { x: 100 }, 2: { x: 500, e: 'lin' } } }), dot({ x: 500, y: 250, fill: '#ff0000', depth: 0.3 }), dot({ x: 600, y: 40, fill: '#00ff00', depth: 0 }), { t: 'group', x: 200, y: 200, el: [dot({ id: 'in', r: 10, x: 30, y: 0, fill: '#0000ff' })] }], bg = 'lin 0 #102030 #405060';
  for (const cam of [{ k: { 0: { x: 320 }, 2: { x: 420, s: 1.6, rot: 20 } } }, { follow: 'a', s: 2 }, { follow: 'in', s: 3 }]) for (const how of ['cut', 'left 0.2', 'blur 0.2', 'zoom 0.2']) {
    const alone = compileScene({ size, dur: 2, bg, cam, el }), s = make([{ dur: 1.5, bg: '#fff' }, { dur: 2, bg, cam, el, in: how }, { dur: 1, in: 'cut' }]);
    assert.deepEqual(s.warnings, alone.warnings);
    for (const t of [0.3, 1, 1.9]) for (const [x, y] of [[320, 180], [100, 100], [500, 250], [600, 40], [5, 5], [420, 160]]) { const a = await pixel(s, 1.5 + t, x, y), b = await pixel(alone, t, x, y); assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 3), `${how} ${JSON.stringify(cam)} at ${t}s, ${x} ${y}: ${a} / ${b}`); }
  }
  assert.deepEqual(make([{ dur: 2, cam: { k: { 6: { s: 2 } } }, el }]).warnings, ['scenes[0].cam has a key at 6s, but its scene ends at 2s, so it never gets there']);
});

test('a neighbour that ends above the bottom of the frame leaves a strip of sky, which is reported', () => {
  const notes = (low, high = 260) => compileScene({ size, dur: 2, cam: { k: { 0: { x: 320 }, 2: { x: 900 } } }, el: [{ t: 'rect', id: 'ground', x: 320, base: 360, w: 660, h: 100, fill: '#2a2' }, { t: 'rect', id: 'next', x: 1200, y: (low + high) / 2, w: 1140, h: low - high, fill: '#282' }] }).warnings.join();
  for (const low of [330, 346, 350]) assert.match(notes(low), /"ground" ends inside/, String(low));
  for (const [low, high] of [[360, 260], [400, 260], [360, 272]]) assert.equal(notes(low, high), '', `${low} ${high}`);
});

test('ground that ends where the camera goes is reported', () => {
  const ground = (more) => ({ t: 'rect', id: 'ground', x: 320, base: 360, w: 660, h: 80, fill: '#2a2', ...more }), pan = { k: { 0: { x: 320 }, 2: { x: 600 } } };
  const notes = (el, cam, top) => compileScene({ size, dur: 2, cam, el: [el].flat(), ...top }).warnings;
  assert.match(notes(ground(), pan).join(), /^"ground" ends inside the picture at 0\.\ds, because the camera moves; make it wider \(w at least \d+\)$/);
  for (const [w, cam] of [[660, pan], [660, { k: { 0: { x: 320 }, 2: { x: 100, s: 1.5 } } }], [700, { k: { 0: { s: 1 }, 2: { x: 700, s: 0.6 } } }], [640, { k: { 0: { x: 320 }, 2: { x: 4320, e: 'lin' } } }], [640, { k: { 0: { x: 320 }, 2: { x: 2000, e: 'in3' } } }]]) {
    const [note] = notes(ground({ w, h: 900, base: 900 }), cam), need = Number(/w at least (\d+)/.exec(note)[1]);
    assert.deepEqual(notes(ground({ w: need, h: 900, base: 900 }), cam).filter((x) => /wider/.test(x)), [], `${need} is enough`); assert.match(notes(ground({ w: need * 0.9, h: 900, base: 900 }), cam).join(), /wider/, `${need} is not too much`);
  }
  assert.match(notes(ground(), { s: 0.7 }).join(), /make it wider \(w at least \d+\) and taller$/);
  assert.match(notes({ t: 'path', id: 'hills', d: 'M0 300Q320 200 640 300V360H0Z', fill: '#2a2' }, pan).join(), /^"hills" ends inside the picture/);
  assert.match(make([{ dur: 1 }, { dur: 2, cam: pan, el: [ground()] }]).warnings.join(), /^"ground" ends inside the picture at 1\.\ds/);
  for (const [el, cam] of [[ground({ w: 1400 }), pan], [ground(), undefined], [ground(), { k: { 0: { s: 1 }, 2: { s: 3 } } }], [ground({ depth: 0 }), pan], // wide enough, no camera, zooming in, pinned
    [{ t: 'rect', x: 320, y: 180, w: 500, h: 300, fill: '#fff' }, { k: { 0: { s: 1 }, 2: { x: 500, s: 2 } } }], [{ t: 'rect', x: 320, y: 180, w: 660, h: 60, fill: '#fff' }, pan]]) assert.deepEqual(notes(el, cam), [], JSON.stringify([el, cam])); // a card and a band are things of their own
});

test('a preview shows every scene, after its transition', () => {
  assert.deepEqual(previewTimes(compileScene({ dur: 6, el: [] })), [0.5, 1.5, 2.5, 3.5, 4.5, 5.5]);
  for (const n of [2, 4, 5, 12]) {
    const s = make(Array.from({ length: n }, (_, i) => ({ dur: i % 2 ? 0.8 : 6, in: 'fade 0.7' }))), times = previewTimes(s);
    assert.equal(times.length, n <= 4 ? 2 * n : n);
    for (const p of s.parts) assert.ok(times.some((t) => t >= p.start + p.length && t < p.start + p.dur), `${n} scenes, the one at ${p.start}s`);
  }
  assert.deepEqual(previewTimes(make([{ dur: 3 }, { dur: 0.5 }, { dur: 3 }])).slice(2, 4).map((t) => t < 3.5), [true, true]);
  const many = previewTimes(make(Array.from({ length: 40 }, () => ({ dur: 2 })))); assert.equal(many.length, 12); assert.ok(many[0] < 2 && many[11] > 78);
});

test('scenery that goes on in another element is not reported', () => {
  const wall = (id, x, more) => ({ t: 'rect', id, x, y: 180, w: 640, h: 360, fill: '#246', ...more }), pan = { k: { 0: { x: 320 }, 2: { x: 960 } } };
  const notes = (el, cam, top) => compileScene({ size, dur: 2, cam, el, ...top }).warnings, grass = { t: 'rect', id: 'grass', x: 320, base: 360, w: 640, h: 80, fill: '#2a2' };
  assert.deepEqual(notes([wall('a', 320), wall('b', 960, { fill: '#642' })], pan), []); assert.deepEqual(make([{ dur: 2, cam: pan, el: [wall('a', 320), wall('b', 960)] }]).warnings, []);
  assert.deepEqual(notes([grass, { ...grass, id: 'sand', x: 960, fill: '#cb8' }], pan), []);
  assert.deepEqual(notes([wall('sky', 320, { fill: '#8cf' })], pan, { bg: '#8cf' }), []);
  assert.deepEqual(notes([grass, { ...grass, id: 'front', x: 640, w: 1400, h: 100 }], pan), []);
  assert.deepEqual(notes([wall('wall', 320, { w: 2000, h: 1200 }), wall('screen', 320)], { k: { 0: { s: 1 }, 2: { s: 0.6 } } }), []);
  assert.match(notes([wall('sky', 640, { w: 2000 }), grass], pan).join(), /^"grass" ends/); // the sky behind is no ground
  const room = (id, x, floor) => [wall(id, x, { y: 140, h: 280 }), { t: 'rect', id: `${id} floor`, x, base: 360, w: 640, h: floor, fill: '#642' }];
  assert.deepEqual(notes([wall('one', 320), ...room('two', 960, 80)], pan), []); assert.deepEqual(notes([...room('one', 320, 80), ...room('two', 960, 100)], pan), []);
  // Nothing of this hides where the grass ends.
  for (const front of [wall('tint', 320, { fill: '#00000022', depth: 0 }), wall('frame', 320, { fill: 'none', stroke: '#fff', sw: 8, depth: 0 }), wall('vignette', 320, { fill: 'rad #0000 #000', depth: 0 }), { t: 'group', x: 0, y: 300, el: [{ t: 'rect', w: 20, h: 120 }, { t: 'rect', x: 1200, w: 20, h: 120 }] }, { t: 'line', pts: [[0, 0], [1300, 360]], stroke: '#fff', sw: 4 }]) assert.match(notes([grass, front], pan).join(), /^"grass" ends/, front.id ?? front.t);
});

test('what goes on beside ground is judged by its shape, and the width by what is really open', () => {
  const ground = { t: 'rect', id: 'ground', x: 640, base: 720, w: 1300, h: 140, fill: '#2a2' }, green = { fill: '#2a2' };
  const notes = (el, cam) => compileScene({ dur: 4, bg: '#8cf', el, cam }).warnings, pan = (x) => ({ k: { 0: { x: 640 }, 4: { x, e: 'lin' } } }), width = (list) => Number(/w at least (\d+)/.exec(list[0])?.[1]);
  for (const next of [{ t: 'line', closed: true, pts: [[1280, 580], [1700, 520], [3000, 580], [3000, 720], [1280, 720]] }, { t: 'path', d: 'M1280 580Q1700 480 3000 580V720H1280Z' }, { t: 'ellipse', x: 2100, y: 900, w: 2600, h: 1300 }, { t: 'circle', r: 1500, x: 2300, y: 1500 }]) assert.deepEqual(notes([ground, { ...green, ...next }], pan(1800)), [], next.t);
  const hill = (x) => ({ t: 'path', id: `hill ${x}`, x, y: 0, d: 'M0 600Q640 400 1280 600V720H0Z', ...green });
  assert.deepEqual(notes([hill(0), hill(1280)], pan(1800)), []); assert.match(notes([hill(0)], pan(1800)).join(), /^"hill 0" ends/);
  for (const next of [{ t: 'path', d: 'M1280 720L2400 400L3600 720Z' }, { t: 'line', pts: [[1280, 580], [3000, 580], [3000, 720], [1280, 720]] }]) assert.match(notes([ground, { ...green, ...next }], pan(1800)).join(), /^"ground" ends/, next.t);
  // Up and away, then far to the side: there the ground is out of sight.
  const up = width(notes([ground], { k: { 0: { x: 640, y: 360 }, 1: { x: 940, y: 360, e: 'lin' }, 2: { x: 940, y: -2000, e: 'lin' }, 4: { x: 9000, y: -2000, e: 'lin' } } })); assert.ok(up >= 1860 && up < 2100, `${up}`);
  const gap = [ground, { ...ground, id: 'next', x: 1390 + 4000, w: 8000 }], near = width(notes(gap, pan(6000))); assert.ok(near >= 1480 && near < 1800, `${near}`);
  assert.deepEqual(notes([{ ...ground, w: near }, gap[1]], pan(6000)), []);
});
test('brief elements in a long video are not said to be missing', () => {
  const captions = Array.from({ length: 725 }, (_, i) => ({ t: 'text', text: `Word ${i}`, x: 320, y: 180, size: 40, show: [i * 0.4 + 0.05, i * 0.4 + 0.45] }));
  assert.deepEqual(compileScene({ size, dur: 290, el: captions }).warnings, []);
  const birds = Array.from({ length: 30 }, (_, i) => dot({ k: { [i * 9.37]: { x: -50 }, [i * 9.37 + 0.6]: { x: 700, e: 'lin' } } }));
  assert.deepEqual(compileScene({ size, dur: 290, el: birds }).warnings, []);
  assert.deepEqual(compileScene({ size, dur: 290, el: Array.from({ length: 30 }, (_, i) => dot({ at: i * 9.37, x: -50, k: { 0.6: { x: 700, e: 'lin' } } })) }).warnings, []);
});

test('late keys in a background are told on the clock of their scene', () => {
  for (const how of ['fade 0.5', 'blur 0.5', 'left 0.5']) for (const last of [[], [{ dur: 4 }]]) assert.deepEqual(make([{ dur: 4 }, { dur: 4, in: how, bg: { 0: '#112233', 9: '#445566' } }, ...last]).warnings, ['scenes[1].bg has a key at 9s, but its scene ends at 4s, so it never gets there'], how);
});

test('every scene and caption is checked for readability, however many there are', async () => {
  const words = (i, more) => ({ t: 'text', text: `Caption ${i}`, x: 320, y: 180, size: 50, weight: 800, ...more });
  for (const [n, dur] of [[4, 6], [8, 6], [12, 30]]) for (const bad of [0, n >> 1, n - 1]) {
    const notes = await hardToRead(compileScene({ size, dur, bg: '#123456', el: Array.from({ length: n }, (_, i) => words(i, { show: [(i * dur) / n, ((i + 1) * dur) / n], fill: i === bad ? '#123456' : '#fff' })) }));
    assert.equal(notes.length, 1, `${bad} of ${n}: ${notes}`); assert.match(notes[0], new RegExp(`"Caption ${bad}" is hard to read`));
  }
  for (const bad of [3, 9, 19]) assert.match((await hardToRead(make(Array.from({ length: 20 }, (_, i) => ({ dur: 5, bg: i === bad ? '#ffffff' : '#123456', el: [words(i)] }))))).join(), new RegExp(`^text "Caption ${bad}" is hard to read[^,]*, because its colour is close to what is behind it$`));
  const defs = { badge: [words('x')] }, use = { t: 'use', ref: 'badge' };
  assert.match((await hardToRead(make([{ dur: 3, bg: '#123', el: [use] }, { dur: 3, bg: '#fff', el: [use] }], { defs }))).join(), /hard to read/);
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
