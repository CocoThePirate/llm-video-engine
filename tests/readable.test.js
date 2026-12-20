// Text that is covered or hardly differs from its background is pointed out, and nothing else is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { compileScene } from '../src/scene.js';
import { hardToRead } from '../src/readable.js';

const read = (el, top) => hardToRead(compileScene({ dur: 4, size: [640, 360], bg: '#123', el: [el].flat(), ...top }));
const T = { t: 'text', id: 'words', text: 'Read this', size: 60, x: 320, y: 180 }, cover = { t: 'rect', x: 250, y: 180, w: 200, h: 90, fill: '#f35' };

test('unreadable text is reported', async () => {
  for (const [name, el, top] of [
    ['same colour', T, { bg: '#fff' }], ['white on cream', [{ t: 'circle', r: 300, x: 320, y: 180, fill: '#fff3d6' }, T]], ['white on light blue', T, { bg: '#9fdcff' }], ['dark on dark', { ...T, fill: '#223' }, { bg: '#112' }],
    ['covered', [T, cover]], ['lower half covered', [T, { t: 'rect', x: 320, y: 200, w: 400, h: 45, fill: '#f35' }]], ['its lower edge covered', [T, { t: 'rect', x: 300, y: 210, w: 260, h: 40, fill: '#f35' }]], ['in a group', { t: 'group', x: 100, s: 0.8, el: [T, cover] }],
    ['a counter', [{ ...T, text: '{n} BPM', n: 0, k: { 3: { n: 72 } } }, cover]], ['split letters', { ...T, split: 'char', in: 'rise 0.2' }, { bg: '#fefefe' }], ['one copy of three', { ...T, size: 30, y: 60, rep: { y: 100, vals: { fill: ['#fff', '#fff', '#153050'] } } }],
  ]) { const notes = await read(el, top); assert.equal(notes.length, 1, `${name}: ${notes}`); assert.match(notes[0], /cover|counter/.test(name) || name === 'in a group' ? /partly covered by something drawn after it at \d/ : /hard to read at \d/, name); }
});

test('readable text is not', async () => {
  for (const [name, el, top] of [
    ['plain', T], ['with a shadow', { ...T, shadow: '3 3 4 #000' }, { bg: '#fff' }], ['with an outline', { ...T, stroke: '#111', sw: 3 }, { bg: '#fff' }], ['an outline in front of its own fill', { ...T, stroke: '#111', sw: 9 }, { bg: '#eee' }], ['half see-through', { ...T, fill: '#ffffffaa' }], ['soft', { ...T, blur: 3 }], ['with a glow', { ...T, glow: '10 #f0f' }, { bg: '#fff' }],
    ['yellow on white', { ...T, fill: '#fc0' }, { bg: '#fff' }], ['white on mid blue', T, { bg: '#5f9fe0' }], ['white on orange', T, { bg: '#ff8a00' }], ['red on green', { ...T, fill: '#d00' }, { bg: '#070' }], ['a faint watermark', { ...T, o: 0.08 }], ['a faint colour', { ...T, fill: '#ffffff14' }],
    ['something passes over it', [T, { ...cover, w: 80, k: { 0: { x: -100 }, 4: { x: 740, e: 'lin' } } }]], ['covered after it has left', [{ ...T, out: 'fade 1.5' }, { ...cover, in: 'fade 2' }]],
    ['entering', { ...T, in: 'blur 1 1', out: 'zoom 3 1' }], ['off stage', { ...T, x: 2000 }], ['on a button', [cover, { ...T, text: 'Go', x: 250 }]], ['nothing to read', { ...T, text: ' ' }],
  ]) assert.deepEqual(await read(el, top), [], name);
});

test('typed and split text is judged once all of it is there', async () => {
  const note = async (text, dur = 4, size = [1280, 720]) => (await hardToRead(compileScene({ dur, size, bg: '#111', el: [{ t: 'text', text: 'The quick brown fox jumps', x: 640, y: 360, size: 60, ...text }] }))).join();
  for (const [how, dur] of [['type 0.5 3.2', 4], ['type 0.5 2.5', 3], ['type 0.5 4', 5]]) assert.equal(await note({ in: how }, dur), '', how);
  for (const text of ['AVATAR', 'WAVE', 'Today', 'Yearly Total', 'Tokyo']) for (const weight of [400, 700]) assert.equal(await note({ text, weight, size: 90, split: 'char', in: 'rise 0.2' }, 3, [1920, 1080]), '', text);
  assert.match(await note({ in: 'type 0.2 1', fill: '#181818' }), /hard to read/);
});

test('a note names the real reason', async () => {
  const notes = (text, ...over) => hardToRead(compileScene({ dur: 3, bg: '#123', el: [{ t: 'text', text: 'Welcome', x: 640, y: 360, size: 120, weight: 800, ...text }, ...over] }));
  const card = (more) => ({ t: 'rect', x: 640, y: 360, w: 300, h: 200, fill: '#fff', ...more });
  for (const fill of ['#fff', 'lin 0 #f80 #ff0', '#f0f']) assert.match((await notes({ fill }, card())).join(), /partly covered/, fill);
  for (const fill of ['#f0f', '#ff2bd6']) assert.match((await notes({}, card({ fill }))).join(), /partly covered/, `under ${fill}`);
  const page = (more) => ({ t: 'rect', x: 640, y: 360, w: 1280, h: 720, fill: '#fff', ...more });
  assert.deepEqual(await notes({}, page({ show: [1.5, 3] })), []); // the next page
  assert.match((await notes({}, page())).join(), /partly covered/); // never to be seen
  assert.match((await notes({ fill: '#1a2a3a' })).join(), /colour is close/);
  assert.deepEqual(await notes({}, card({ fill: '#0004' })), []); // a light veil
  assert.deepEqual(await notes({ weight: 400 }, card({ w: 560, h: 6 })), []); // struck through
});

test('the check ends in time on a scene that is slow to draw', async () => {
  const scene = compileScene({ dur: 30, bg: '#123', el: Array.from({ length: 12 }, (_, i) => ({ t: 'text', text: `Word ${i}`, x: 640, y: 40 + i * 55, size: 40, glow: '20 #0ff', in: `fade ${i}` })) }), start = performance.now();
  await hardToRead(scene, 1); assert.ok(performance.now() - start < 1500);
});

test('the examples and benchmarks raise no such notes', async () => {
  for (const dir of ['../examples/', '../benchmarks/']) for (const f of readdirSync(new URL(dir, import.meta.url)).filter((n) => n.endsWith('.json'))) assert.deepEqual(await hardToRead(compileScene(JSON.parse(readFileSync(new URL(dir + f, import.meta.url), 'utf8')))), [], f);
});
