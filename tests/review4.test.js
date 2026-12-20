// Findings of the fourth review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { fontsFor } from '../src/fonts.js';
import { lightGlows } from '../src/glow.js';
import { compileScene } from '../src/scene.js';
import { mixPaint } from '../src/tween.js';

const make = (el, top) => compileScene({ dur: 4, size: [640, 360], el: [el].flat(), ...top });
const pause = () => new Promise((r) => setImmediate(r));
const pixelsOf = (svg) => new Resvg(svg, { font: fontsFor(svg) }).render().pixels;
/** The box of everything lit, on a black background. */
async function lit(el, t, top) {
  const px = pixelsOf(make(el, top).svgAt(t)), b = [1e9, 1e9, -1, -1];
  for (let i = 0; i < px.length; i += 4) if (Math.max(px[i], px[i + 1], px[i + 2]) > 90) { const x = (i / 4) % 640, y = Math.floor(i / 2560); b.splice(0, 4, Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)); }
  await pause();
  return b;
}
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} should be near ${b}`);
const windows = { skip: process.platform !== 'win32' };

test('a wide glow on a see-through group much larger than the frame does not crash, and looks the same', async () => {
  const size = [1280, 720], wide = { t: 'group', in: 'fade 0 2', glow: '12 #0ff', el: [{ t: 'rect', w: 4000, h: 120, x: 2000, y: 660, fill: '#264' }, { t: 'circle', r: 40, x: 3300, y: 200, o: 0.7 }] };
  const moving = make(wide, { size, dur: 2, cam: { k: { 0: { x: 640 }, 2: { x: 3400 } } } });
  for (let t = 0.1; t < 2; t += 0.1) { pixelsOf(lightGlows(moving.svgAt(t))); await pause(); }
  for (const s of [1, 4, 10]) for (const o of [0.2, 0.5, 0.95]) {
    const svg = make({ t: 'group', x: 640, y: 360, s, o, glow: '12 #0ff', el: [{ t: 'circle', r: 3000, y: 3200, fill: '#146' }, { t: 'circle', r: 20, x: -300 / s, o: 0.5 }] }, { size }).svgAt(0), fast = lightGlows(svg);
    assert.ok(fast.includes('<image'), 'the fast way was taken');
    const a = pixelsOf(svg), b = pixelsOf(fast);
    let off = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 8) off++;
    assert.ok(off < 2000, `s ${s} o ${o}: ${off} values differ`);
    await pause();
  }
});

test('something just outside the frame in a see-through, enlarged group does not crash', async () => {
  const dots = [[0.8, 25.4], [156.8, 64.7], [62.1, 144.6], [-17.7, 6.7]].map(([x, y]) => ({ t: 'group', x, y, o: 0.7, el: [{ t: 'circle', r: 1.5 }] }));
  for (const size of [[1280, 720], [720, 1280], [1920, 300]]) for (const rot of [0, 30, 45, 90, 200]) for (const more of [{ glow: '29.74 #0ff' }, { blur: 20 }, {}]) {
    const svg = make({ t: 'group', s: 11.87, o: 0.54, rot, ...more, el: dots }, { size }).svgAt(0, 0.1);
    for (const s of [svg, lightGlows(svg, 0.8)]) pixelsOf(s);
    await pause();
  }
});

test('see-through shapes far out of the frame do not crash, whatever their angle', async () => {
  for (const rot of [0, 22, 45, 80]) for (const [x, y] of [[1500, 900], [-900, 1200], [2300, 360], [640, -1100], [640, 1700]]) for (const kid of [{ t: 'circle', r: 900 }, { t: 'rect', w: 2000, h: 30, skew: 60 }, { t: 'path', d: 'M0 0Q3000 1500 0 900' }]) {
    const svg = make([{ ...kid, x, y, rot, o: 0.5 }, { t: 'group', o: 0.4, x: 640, y: 360, rot, glow: '20 #0ff', el: [{ ...kid, x: x - 640, y: y - 360, o: 0.5 }, { t: 'group', x: x / 2, y: y / 2, o: 0.5, el: [{ ...kid, s: 0.5 }] }] }], { size: [1280, 720] }).svgAt(0, 0.1);
    for (const s of [svg, lightGlows(svg, 0.8)]) pixelsOf(s);
    await pause();
  }
});

test('letters fading in under a huge zoom do not crash', async () => {
  for (const s of [5, 20, 84]) for (const split of ['char', 'word']) for (const more of [{ glow: '20.28 #0ff' }, {}]) {
    const c = make({ t: 'group', s: 9.92, o: 0.83, ...more, el: [{ t: 'text', text: 'Say more with fewer words', split, in: 'rise 0 1', stagger: 0.2, size: 64, x: 640, y: 420, s }] }, { size: [1280, 720] });
    for (let t = 0.05; t < 3; t += 0.15) { const svg = c.svgAt(t, 0.1); for (const v of [svg, lightGlows(svg, 0.8)]) pixelsOf(v); await pause(); }
  }
});

test('the limited region of a turned group does not change the picture', async () => {
  const el = [{ t: 'circle', r: 20, x: 10, y: -10, fill: '#f80' }, { t: 'group', o: 0.6, el: [{ t: 'rect', w: 50, h: 14, x: -20, y: 25, fill: '#0f8' }] }];
  const unseen = { t: 'rect', w: 3000, h: 3000, fill: '#0000' }; // makes the group much larger than the frame
  for (const turn of [{ rot: 30 }, { rot: 135, sy: -1 }, { rot: 20, sx: 2 }, { skew: 25 }]) for (const more of [{ glow: '6 #0ff' }, { blur: 4 }, { shadow: '9.2 14.2 3 #fff' }, { glow: '5 #f0f', shadow: '-9.2 4.2 3 #ff0', blur: 1 }, {}]) {
    const draw = (kids) => make({ t: 'group', x: 320, y: 180, s: 2, o: 0.7, ...turn, ...more, el: kids }).svgAt(0);
    const big = draw([unseen, ...el]), a = pixelsOf(big), b = pixelsOf(draw(el));
    assert.match(big, /<g transform="matrix/);
    let most = 0, off = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); most = Math.max(most, d); if (d > 12) off++; }
    assert.ok(off < 400, `${JSON.stringify({ ...turn, ...more })}: ${off} values differ, at most by ${most}`);
    await pause();
  }
});

test('signs followed by the emoji marker keep the font, typing and splitting of their line', windows, async () => {
  const stem = async (text) => { const px = pixelsOf(make({ t: 'text', text, weight: 700, size: 80, x: 620, y: 60, anchor: 'r' }).svgAt(0)); let n = 0; for (let x = 582; x < 640; x++) if (px[(60 * 640 + x) * 4] > 128) n++; await pause(); return n; };
  const bold = await stem('I');
  for (const c of ['❤️', '⚠️', '☀️', '✔️', '▶️', '➡️', '1️⃣']) near(await stem(`${c} I`), bold, 1, `${c} I`);
  for (const more of [{ in: 'type 0 2' }, { split: 'char', in: 'fade 0 1' }]) assert.ok(make({ t: 'text', text: 'I ❤️ you so', x: 320, y: 60, ...more }).svgAt(3).split('<text').length > 6);
});

test('a group without a position pops in place, also when it floats or says x 0', async () => {
  const el = [{ t: 'circle', r: 30, x: 480, y: 240 }];
  for (const more of [{ x: 0, y: 0 }, { osc: { y: [6, 3] } }, { k: { 0: { y: 0 }, 4: { y: 8 } } }]) { const b = await lit({ t: 'group', in: 'pop 0 0.5', el, ...more }, 0.1); near((b[0] + b[2]) / 2, 480, 3, JSON.stringify(more)); near((b[1] + b[3]) / 2, 240, 7, JSON.stringify(more)); }
  // A walking figure whose origin is at its feet still grows from the ground.
  const feet = await lit({ t: 'group', y: 0, k: { 0: { x: 200, y: 300 }, 4: { x: 210 } }, in: 'pop 0 0.5', el: [{ t: 'rect', w: 30, h: 100, y: -50 }] }, 0.08);
  near(feet[3], 299, 2, 'feet');
});

test('spaced text with a symbol is centred and aligned like text without one', async () => {
  for (const text of ['★ TOP PICK', 'TOP PICK', '★ TOP ✓']) for (const more of [{}, { split: 'char', in: 'fade 0 0.1' }]) {
    const c = await lit({ t: 'text', text, weight: 700, ls: 16, size: 40, x: 320, y: 180, ...more }, 3), r = await lit({ t: 'text', text, weight: 700, ls: 16, size: 40, x: 600, y: 180, anchor: 'r', ...more }, 3);
    near((c[0] + c[2]) / 2, 320, 3, `${text} ${JSON.stringify(more)} centred`); near(r[2], 599, 5, `${text} ${JSON.stringify(more)} right`);
  }
  const gap = async (ls) => (await lit({ t: 'text', text: '👨‍👩‍👧 H', size: 48, ls, anchor: 'l', x: 20, y: 60 }, 0))[2];
  near((await gap(10)) - (await gap(0)), 20, 2, 'two gaps of 10');
});

test('curves, late children and passing ones do not change where things land', async () => {
  const fall = { floor: 300, bounce: 0 }, ball = { t: 'circle', r: 20 };
  for (const el of [{ t: 'path', d: 'M-60 -20Q0 80 60 -20Z', fall }, { t: 'path', d: 'M-60 -20Q0 80 60 -20Z', rot: 40, fall }, { t: 'group', fall, el: [ball, { t: 'text', text: 'Thud!', size: 24, y: 70, in: 'fade 3.9' }] }, { t: 'group', fall, el: [ball, { t: 'rect', w: 9, h: 9, y: 90, show: [0, 0.2] }] }, { t: 'group', fall, el: [{ ...ball, in: 'pop 1' }] }]) near((await lit({ x: 320, y: 60, ...el }, 3.8))[3], 299, 2, JSON.stringify(el));
});

test('a gradient stop fading from none keeps its hue from the first frame', () => {
  const stop = mixPaint('lin 0 #f00 none', 'lin 0 #f00 #00f', 0.02).split(' ').at(-1);
  assert.ok(parseInt(stop.slice(1, 3), 16) > 200, `${stop} should still be red`);
  assert.match(mixPaint('#f00', 'none', 0.5), /^#ff0000/);
});

test('split text whose size grows from 0 shows', async () => {
  const b = await lit({ t: 'text', text: 'Grow', split: 'char', in: 'fade 0 0.1', x: 320, y: 180, k: { 0: { size: 0 }, 1: { size: 80 } } }, 3);
  assert.ok(b[2] - b[0] > 100, `${b}`);
});
