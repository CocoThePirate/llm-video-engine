// Regression tests for bugs found by an independent review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from '../src/scene.js';
import { fontsFor } from '../src/fonts.js';

const svg = (el, t, top) => compileScene({ dur: 4, el: [el], ...top }).svgAt(t);
const draw = (s) => new Resvg(s, { font: fontsFor(s) }).render();
const lit = (s) => { const { pixels } = draw(s); let n = 0; for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 128) n++; return n; };

test('a looping element waits for its at, also inside a delayed group', () => {
  const dot = { t: 'circle', r: 40, x: 640, y: 360, loop: 1, in: 'pop 0 0.3' };
  for (const el of [{ ...dot, at: 2 }, { t: 'group', at: 2, el: [dot] }, { t: 'group', at: 2, el: [{ ...dot, rep: { n: 2, at: 0.5 } }] }]) {
    assert.ok(!svg(el, 0.5).includes('<circle'), JSON.stringify(el));
    assert.ok(svg(el, 2.9).includes('<circle'));
  }
});

test('staggered loops are already running at the start, so rain is steady', () => {
  const drops = { t: 'circle', r: 4, y: 200, loop: 0.8, k: { 0: { y: 200 }, 0.8: { y: 600, e: 'lin' } }, rep: { n: 20, jit: [300, 0, 0.8] } };
  const heights = new Set([...svg(drops, 0).matchAll(/translate\(0 ([\d.]+)\)/g)].map((m) => Math.round(Number(m[1]) / 50)));
  assert.ok(heights.size > 4, `only ${heights.size} different heights at time 0`);
});

test('a falling shape rests on the floor whatever its scale, and may have a keyed size', () => {
  const bottom = (el) => { // lowest lit row
    const { pixels, width, height } = draw(svg(el, 19, { dur: 20 }));
    for (let y = height - 1; y >= 0; y--) for (let x = 0; x < width; x += 4) if (pixels[(y * width + x) * 4] > 128) return y;
    return -1;
  };
  const ball = { t: 'circle', x: 640, y: 100, fall: { floor: 600 } };
  for (const el of [{ ...ball, r: 40 }, { ...ball, r: 40, s: 2 }, { ...ball, r: 40, sy: 0.5 }, { ...ball, k: { 0: { r: 20 }, 2: { r: 60 } } }, { ...ball, t: 'rect', w: 50, h: 80, s: 1.5 }]) {
    assert.ok(Math.abs(bottom(el) - 600) <= 2, `rests at ${bottom(el)}: ${JSON.stringify(el)}`);
  }
});

test('a path with several parts is drawn one part after another', () => {
  const two = { t: 'path', d: 'M0 0L200 0M0 100L200 100', x: 100, y: 100, stroke: '#fff', sw: 6 };
  const full = lit(svg(two, 0));
  for (const trim of [0.25, 0.5, 0.75]) {
    const share = lit(svg({ ...two, trim }, 0)) / full;
    assert.ok(Math.abs(share - trim) < 0.04, `trim ${trim} drew ${share.toFixed(2)}`);
  }
  // The fill keeps its hole while the outline draws.
  const ring = svg({ t: 'path', d: 'M0 0H200V200H0ZM50 50V150H150V50Z', x: 100, y: 100, fill: '#fff', stroke: '#f00', trim: 0.3 }, 0);
  const { pixels, width } = draw(ring), at = (x, y) => [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)];
  assert.deepEqual([at(120, 120), at(200, 200)], [[255, 255, 255], [0, 0, 0]]);
});

test('a group stroke leaves children with their own colour alone', () => {
  const group = (child) => svg({ t: 'group', stroke: '#ff0000', el: [{ t: 'circle', r: 9, ...child }] }, 0);
  assert.ok(!group({ fill: '#00ff00' }).includes('#ff0000'));
  assert.ok(group({}).includes('stroke="#ff0000"'));
});

test('thin elements also show in small previews', () => {
  for (const [size, sw] of [[[1280, 720], 1.5], [[3840, 2160], 6]]) {
    const s = compileScene({ dur: 1, size, el: [{ t: 'line', x: 200, y: 200, pts: [[0, 0], [400, 0]], sw }] });
    assert.ok(s.svgAt(0, 360 / size[0]).includes('<path'), `${size}`);
  }
});

const windows = { skip: process.platform !== 'win32' && 'checks the Windows font files' };
test('italic changes the letters in every font that has an italic', windows, () => {
  for (const font of ['sans', 'serif', 'mono']) for (const weight of [400, 600, 700, 900]) {
    const el = { t: 'text', text: 'angle', size: 90, x: 320, y: 90, font, weight }, size = [640, 180];
    assert.ok(Buffer.compare(draw(svg(el, 0, { size })).pixels, draw(svg({ ...el, italic: true }, 0, { size })).pixels) !== 0, `${font} ${weight}`);
  }
});

test('other scripts draw real letters, not empty boxes, in every font', windows, () => {
  const words = { Hebrew: ['שלום', 'גדעק'], Arabic: ['سلام', 'قطار'], Armenian: ['Բարև', 'Գիրք'], Thai: ['สวัสดี', 'กขคงจฉ'], Greek: ['Γειά', 'Δέκα'], Russian: ['Привет', 'Москва'], Georgian: ['გამა', 'დილა'], Hindi: ['नमस्ते', 'कमल'], Japanese: ['日本', '漢字'], Korean: ['안녕', '한국'] };
  for (const font of ['sans', 'serif', 'mono', 'display']) for (const [script, [word]] of Object.entries(words)) {
    // Missing letters all draw the same box, so each one would look identical on its own.
    const letters = [...new Set(word)].filter((c) => /\p{L}/u.test(c)).slice(0, 3);
    const looks = new Set(letters.map((c) => Buffer.from(draw(svg({ t: 'text', text: c, size: 80, x: 100, y: 80, font }, 0, { size: [200, 160] })).pixels).toString('base64')));
    assert.equal(looks.size, letters.length, `${script} in ${font}`);
  }
});

test('absurd sizes are refused, and large ones that multiply through groups do not crash the renderer', () => {
  const dot = { t: 'circle', r: 40, x: 640, y: 360 };
  for (const el of [{ ...dot, r: 1e9 }, { ...dot, blur: 1e9 }, { ...dot, glow: '1e9' }, { ...dot, k: { 1: { s: -1e9 } } }, { t: 'line', pts: [[0, 0], [1e9, 0]] }, { t: 'path', d: 'M0 0L1e9 0' }, { ...dot, rep: { n: 2, x: 1e9 } }, { ...dot, osc: { x: [1e9, 1] } }]) {
    assert.throws(() => svg(el, 0), (e) => e.name !== 'TypeError' && /1000|500|100000|must/.test(e.message), JSON.stringify(el));
  }
  const nest = (el, n) => (n ? { t: 'group', s: 900, el: [nest(el, n - 1)] } : el);
  for (let n = 0; n < 4; n++) draw(svg({ ...nest({ t: 'circle', r: 900, glow: '40 #f80', blur: 20 }, n), x: 640, y: 360 }, 0));
});

test('a blurred shape under a strong zoom looks the same with its filter region cut down', () => {
  // The same picture twice: once zoomed by the element, once drawn at the final size.
  const zoomed = draw(svg({ t: 'circle', r: 60, s: 20, x: 640, y: 1300, blur: 2, fill: '#fff' }, 0)).pixels;
  const direct = draw(svg({ t: 'circle', r: 1200, x: 640, y: 1300, blur: 40, fill: '#fff' }, 0)).pixels;
  let worst = 0;
  for (let i = 0; i < zoomed.length; i += 4) worst = Math.max(worst, Math.abs(zoomed[i] - direct[i]));
  assert.ok(worst <= 3, `differs by ${worst}`);
});

test('the outline of circles, ellipses and rectangles can draw itself', () => {
  for (const el of [{ t: 'circle', r: 100 }, { t: 'ellipse', w: 300, h: 160 }, { t: 'rect', w: 300, h: 200 }, { t: 'rect', w: 300, h: 200, cr: 40 }]) {
    const ring = { ...el, x: 640, y: 360, stroke: '#fff', sw: 6, fill: 'none' }, full = lit(svg(ring, 0));
    const nearly = lit(svg({ ...ring, trim: 0.999 }, 0)), half = lit(svg({ ...ring, trim: 0.5 }, 0));
    assert.ok(Math.abs(nearly - full) / full < 0.02, `${JSON.stringify(el)} changes size when it starts drawing`);
    assert.ok(Math.abs(half / full - 0.5) < 0.04, `${JSON.stringify(el)} drew ${half / full}`);
  }
});

test('draw on something it cannot work on is pointed out', () => {
  const notes = (el) => compileScene({ dur: 2, el: [{ x: 640, y: 360, in: 'draw 0 1', ...el }] }).warnings.join();
  for (const el of [{ t: 'text', text: 'Hi' }, { t: 'circle', r: 50 }, { t: 'group', el: [{ t: 'circle', r: 9 }] }]) assert.match(notes(el), /draw/, JSON.stringify(el));
  for (const el of [{ t: 'circle', r: 50, stroke: '#f00' }, { t: 'line', pts: [[0, 0], [90, 0]] }]) assert.equal(notes(el), '', JSON.stringify(el));
});

test('looping rain with a start time is hidden before it, and steady from then on', () => {
  const rain = { t: 'circle', r: 4, at: 4, loop: 0.6, k: { 0: { y: 300 }, 0.6: { y: 520, e: 'lin' } }, rep: { n: 40, x: 20, jit: [0, 0, 0.6] } };
  const heights = (t) => [...svg(rain, t, { dur: 9 }).matchAll(/translate\(0 ([\d.]+)\)/g)].map((m) => Number(m[1])).filter((y) => y > 0).map((y) => Math.round(y / 40)); // 0 is the wrapper of the first copy
  assert.equal(heights(3.99).length, 0);
  for (const t of [4, 4.2, 8]) { assert.equal(heights(t).length, 40, `at ${t}`); assert.ok(new Set(heights(t)).size > 4, `bunched up at ${t}`); }
});

test('rep.vals placeholders fill groups at any depth, keep their type and report mistakes', () => {
  const card = (vals, el) => ({ t: 'group', x: 200, y: 300, rep: { x: 200, vals }, el: el ?? [{ t: 'rect', w: 90, h: '$h', fill: '$c' }, { t: 'group', el: [{ t: 'text', text: '$day is $5 off, $deg°', k: { 1: { fill: '$c' } } }] }] });
  const good = { $day: ['Mon', 'Tue'], $c: ['#ff0000', '#00ff00'], $h: [40, 70], $deg: [21, 9], y: [300, 320] };
  const s = svg(card(good), 1);
  for (const want of ['Mon is $5 off, 21°', 'Tue is $5 off, 9°', 'height="40"', 'height="70"', 'translate(200 320)']) assert.ok(s.includes(want), want);
  assert.equal(s.split('#00ff00').length - 1, 2);
  assert.throws(() => svg(card({ ...good, $oops: [1, 2] }), 0), /nothing in the element uses "\$oops"/);
  assert.throws(() => svg(card({ ...good, $c: ['red!', '#fff'] }), 0), /must be a colour/);
  assert.throws(() => svg(card({ ...good, $day: ['Mon'] }), 0), /one list per property/);
});
