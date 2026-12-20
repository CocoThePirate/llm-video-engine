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

test('the examples and benchmarks raise no such notes', async () => {
  for (const dir of ['../examples/', '../benchmarks/']) for (const f of readdirSync(new URL(dir, import.meta.url)).filter((n) => n.endsWith('.json'))) assert.deepEqual(await hardToRead(compileScene(JSON.parse(readFileSync(new URL(dir + f, import.meta.url), 'utf8')))), [], f);
});
