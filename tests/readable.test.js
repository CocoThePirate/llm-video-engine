// Text that is covered or hardly differs from its background is pointed out, and nothing else is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { compileScene } from '../src/scene.js';
import { hardToRead as judge } from '../src/readable.js';

// What is found must not depend on how busy the computer is; only the test about time gives a limit of its own.
const hardToRead = (scene, budget = 60_000) => judge(scene, budget);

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

test('a panel that comes and goes, and pages laid over each other, raise no notes', async () => {
  const text = (words, y, more) => ({ t: 'text', text: words, x: 640, y, size: 60, weight: 700, ...more }), check = (dur, el) => hardToRead(compileScene({ dur, bg: '#123', el }));
  for (const lines of [0, 1, 2, 4]) for (const [dur, from, to] of [[20, 12, 16], [10, 8, 9], [30, 20, 22]]) {
    const panel = { t: 'group', x: 640, y: 360, in: `fade ${from} 0.3`, out: `fade ${to} 0.3`, el: [{ t: 'rect', w: 900, h: 600, fill: '#fff' }, ...Array.from({ length: lines }, (_, i) => ({ t: 'text', text: `Detail ${i}`, y: i * 60 - 60, size: 36, fill: '#123' }))] };
    assert.deepEqual(await check(dur, [text('Monthly report', 90), panel]), [], `${lines} lines, ${from} to ${to} of ${dur}`);
  }
  for (const n of [2, 3, 5, 10, 16]) assert.deepEqual(await check(n * 3, Array.from({ length: n }, (_, i) => [{ t: 'rect', x: 640, y: 360, w: 1280, h: 720, fill: i % 2 ? '#5a1f3c' : '#1f3c5a', ...(i && { in: `fade ${i * 3} 0.3` }) }, text(`Page ${i}`, 200 + (i % 3) * 120, i ? { in: `fade ${i * 3 + 0.3} 0.3` } : {})]).flat()), [], `${n} pages`);
  assert.deepEqual(await check(20, [text('Title card', 200), { t: 'rect', x: 640, y: 360, w: 1280, h: 720, fill: '#5a1f3c', in: 'fade 2 0.3' }, text('The rest', 500, { in: 'fade 2.3 0.3' })]), []);
  assert.match((await check(20, [text('Title', 360), { t: 'rect', x: 500, y: 360, w: 200, h: 200, fill: '#fff', in: 'pop 1 0.3' }, text('More', 600, { in: 'fade 3' })])).join(), /"Title" is partly covered/);
});

test('a text seen only between two looks is not called covered, and the good pages of a deck do not use up the time', async () => {
  const text = (words, y, more) => ({ t: 'text', text: words, x: 640, y, size: 60, weight: 700, ...more }), full = (fill, more) => ({ t: 'rect', x: 640, y: 360, w: 1280, h: 720, fill, ...more });
  for (const [dur, from, to] of [[60, 31, 45], [10, 1.8, 4.6], [10, 2, 4], [10, 5.4, 8], [10, 5.5, 8.2], [10, 6, 7.5]]) {
    const scene = (fill) => compileScene({ dur, bg: '#123', el: [text('Paris', 360, { fill }), { t: 'rect', x: 640, y: 360, w: 500, h: 160, fill: '#f80', out: `fade ${from} 0.3` }, full('#222', { in: `fade ${to} 0.3` })] });
    assert.deepEqual(await hardToRead(scene('#fff')), [], `${from} to ${to} of ${dur}`); assert.match((await hardToRead(scene('#1a2b3c'))).join(), /"Paris" is hard to read/);
  }
  // Counted in pictures drawn, not in seconds, so that a busy computer gives the same answer.
  const later = (i) => (i ? { in: `fade ${i * 4} 0.4` } : {}), n = 12, deck = compileScene({ dur: n * 4, bg: '#123', el: Array.from({ length: n }, (_, i) => [full(i % 2 ? '#1f3c5a' : '#5a1f3c', i ? { in: `fade ${i * 4} 0.4` } : {}), text(`Slide ${i}`, 120, { ...later(i), ...(i === 10 && { fill: '#64294a' }) }), ...[1, 2, 3].map((k) => text(`Line ${k} of ${i}`, 200 + k * 100, { size: 36, ...later(i) }))]).flat() });
  let drawn = 0; const draw = deck.svgAt; deck.svgAt = (...a) => { drawn++; return draw.apply(deck, a); };
  const notes = await hardToRead(deck); assert.match(notes.join(), /"Slide 10" is hard to read/); assert.ok(drawn < 75, `${drawn} pictures`);
});

test('a text is judged by the time it can be seen: before the next page, or after it is revealed', async () => {
  const text = (words, y, more) => ({ t: 'text', text: words, x: 640, y, size: 60, weight: 700, ...more }), check = (dur, el, bg = '#123') => hardToRead(compileScene({ dur, bg, el })), card = (more) => ({ t: 'rect', x: 640, y: 360, w: 500, h: 160, fill: '#f80', ...more });
  for (const x of [1, 3, 5.3, 6, 8, 9]) assert.deepEqual(await check(10, [text('What is the capital?', 150), text('Paris', 360), card({ out: `fade ${x} 0.4` })]), [], `revealed at ${x}`);
  assert.deepEqual(await check(10, [text('Paris', 360), card({ k: { 6: { x: 640 }, 7: { x: 1800 } } })]), []);
  assert.match((await check(10, [text('Paris', 360, { fill: '#1a2b3c' }), card({ out: 'fade 6 0.4' })])).join(), /"Paris" is hard to read/);
  assert.match((await check(10, [text('Paris', 360), card()])).join(), /"Paris" is partly covered/);
  const page = (i, fill = '#123') => ({ t: 'rect', x: 640, y: 360, w: 1280, h: 720, fill, ...(i && { in: `fade ${i} 0.3` }) });
  for (const dur of [12, 20, 30, 60]) {
    assert.match((await check(dur, [text('Our year', 360, { fill: '#f4f0e0' }), page(3), text('The rest', 150, { in: 'fade 3.3 0.3' })], '#fff')).join(), /^text "Our year" is hard to read/, `${dur} s`);
    assert.match((await check(dur, [text('Our year', 360), { ...card({ x: 500, w: 200 }) }, page(3), text('The rest', 150, { in: 'fade 3.3 0.3' })])).join(), /^text "Our year" is partly covered/, `${dur} s`);
  }
  const slides = await check(32, Array.from({ length: 8 }, (_, i) => [page(i * 4, '#fff'), text(`Slide ${i}`, 360, { fill: i % 2 ? '#123' : '#f4f0e0', ...(i && { in: `fade ${i * 4 + 0.3} 0.3` }) })]).flat());
  assert.deepEqual(slides.map((n) => /"(.*?)" is hard/.exec(n)?.[1]), ['Slide 0', 'Slide 2', 'Slide 4', 'Slide 6']);
});

test('the check ends in time on a scene that is slow to draw', async () => {
  const scene = compileScene({ dur: 30, bg: '#123', el: Array.from({ length: 12 }, (_, i) => ({ t: 'text', text: `Word ${i}`, x: 640, y: 40 + i * 55, size: 40, glow: '20 #0ff', in: `fade ${i}` })) }), start = performance.now();
  await hardToRead(scene, 1); assert.ok(performance.now() - start < 1500);
});

test('the examples and benchmarks raise no such notes', async () => {
  for (const dir of ['../examples/', '../benchmarks/']) for (const f of readdirSync(new URL(dir, import.meta.url)).filter((n) => n.endsWith('.json'))) assert.deepEqual(await hardToRead(compileScene(JSON.parse(readFileSync(new URL(dir + f, import.meta.url), 'utf8')))), [], f);
});
