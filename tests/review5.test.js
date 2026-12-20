// Findings of the fifth review, and answers to typical mistakes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { fontsFor, outlineText } from '../src/fonts.js';
import { lightGlows } from '../src/glow.js';
import { compileScene } from '../src/scene.js';

const pause = () => new Promise((r) => setImmediate(r));
const make = (el, top) => compileScene({ dur: 4, size: [640, 360], bg: '#000', el: [el].flat(), ...top });
const draw = async (scene, t) => { const svg = lightGlows(outlineText(scene.svgAt(t))), px = new Resvg(svg, { font: fontsFor(svg) }).render().pixels; await pause(); return px; };
async function lit(el, t, top) {
  const px = await draw(make(el, top), t), w = top?.size?.[0] ?? 640, b = [1e9, 1e9, -1, -1];
  for (let i = 0; i < px.length; i += 4) if (Math.max(px[i], px[i + 1], px[i + 2]) > 90) { const x = (i / 4) % w, y = Math.floor(i / 4 / w); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} should be near ${b}`);

test('parts that appear before the landing count for where a group lands, later ones do not', async () => {
  const leg = { t: 'rect', y: 60, w: 20, h: 60 }, fall = { floor: 300, bounce: 0 };
  const land = async (extra, more) => (await lit({ t: 'group', x: 320, y: 60, fall, el: [{ t: 'circle', r: 30, in: 'pop 0 0.3' }, { ...leg, ...extra }], ...more }, 3.8))[3];
  for (const extra of [{}, { in: 'pop 0.1 0.3' }, { in: 'fade 0.2 0.2' }, { show: [0, 10] }, { k: { 0: { o: 0 }, 0.2: { o: 1 } } }, { at: 0.1, in: 'fade 0' }]) near(await land(extra), 299, 2, JSON.stringify(extra));
  for (const extra of [{ in: 'fade 3.9' }, { show: [0, 0.1] }, { in: 'fade 0 0.1', out: 'fade 0.1 0.1' }]) near(await land(extra), 299, 2, JSON.stringify(extra));
  near((await lit({ t: 'group', x: 320, y: 60, fall, el: [{ t: 'circle', r: 30 }, { ...leg, in: 'fade 3.9', rep: { n: 2, x: 40 } }] }, 3.8))[3], 299, 2, 'late copies');
});

test('gradients fade in from none in their own colours, and do not jump', async () => {
  const el = (a, b) => ({ t: 'rect', x: 320, y: 180, w: 600, h: 300, fill: a, k: { 1: { fill: b, e: 'lin' } } }), at = (px, x) => [...px.slice((180 * 640 + x) * 4, (180 * 640 + x) * 4 + 3)];
  const dim = at(await draw(make(el('lin 0 none none', 'lin 0 #f00 #ff0'), { bg: '#fff' }), 0.5), 170);
  [255, 159, 127].forEach((v, i) => near(dim[i], v, 3, `fading in ${dim}`));
  for (const [a, b] of [['lin 0 #f00 none #00f', 'lin 0 #0f0 none #ff0'], ['lin 0 #f00 none', 'lin 0 #f00 #00f'], ['rad #fff none', 'rad #f80 none']]) {
    const s = make(el(a, b), { bg: '#fff' }), [p, q] = [await draw(s, 0), await draw(s, 0.001)];
    let most = 0; for (let i = 0; i < p.length; i++) most = Math.max(most, Math.abs(p[i] - q[i]));
    assert.ok(most <= 4, `${a} to ${b} jumps by ${most}`);
  }
});

test('spaced text in any script sits in the same place with a gradient as without', async () => {
  for (const text of ['سلام', 'नमस्ते', 'שלום', 'Spaced', '12 345']) for (const anchor of ['l', 'c', 'r']) {
    const el = { t: 'text', text, size: 60, ls: 16, x: 320, y: 180, anchor }, a = await lit({ ...el, fill: '#ff0' }, 0), b = await lit({ ...el, fill: 'lin 0 #ff0 #fd0' }, 0);
    for (const i of [0, 2]) near(b[i], a[i], 2, `${text} ${anchor}`);
  }
});

test('a glow looks the same however large its group is', async () => {
  for (const more of [{ rot: 30, sx: 3 }, { rot: 30, sx: 1.5 }, { skew: 25 }, { rot: 30 }, { rot: 90, shadowed: true }, { sx: -1, shadowed: true }]) {
    const { shadowed, ...turn } = more, kid = { t: 'rect', w: 50, h: 50, fill: '#08f', ...(shadowed && { shadow: '40 0 4 #f0f' }) };
    const [a, b] = await Promise.all([100, 4000].map((w) => draw(make({ t: 'group', x: 320, y: 180, glow: '12 #0ff', ...turn, el: [kid, { t: 'rect', w, h: 6, fill: '#0000' }] }), 0)));
    let off = 0, most = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); most = Math.max(most, d); if (d > 16) off++; }
    assert.ok(off < 300, `${JSON.stringify(more)}: ${off} values differ, at most by ${most}`);
  }
});

test('a strongly zoomed blur does not darken at the edge of the frame', async () => {
  for (const s of [4, 8]) { const px = await draw(make({ t: 'rect', x: 640, y: 360, w: 1400, h: 800, blur: 30 }, { size: [1280, 720], cam: { s } }), 0); let least = 255; for (let i = 0; i < px.length; i += 4) least = Math.min(least, px[i]); assert.ok(least > 245, `zoom ${s}: ${least}`); }
});

test('names from other formats are answered with the right one, and keys after the end are pointed out', () => {
  const c = { t: 'circle', r: 9 }, T = { t: 'text', text: 'a' };
  for (const [el, want] of [[{ ...c, opacity: 1 }, 'o'], [{ ...T, color: '#f00' }, 'fill'], [{ ...T, fontSize: 9 }, 'size'], [{ ...c, strokeWidth: 2 }, 'sw'], [{ t: 'rect', width: 9, h: 9 }, 'w'], [{ t: 'group', children: [] }, 'el'], [{ ...c, k: { 1: { x: 9, ease: 'out' } } }, 'e'], [{ ...c, fil: '#f00' }, 'fill']]) assert.throws(() => make(el), new RegExp(`did you mean "${want}"`), JSON.stringify(el));
  assert.throws(() => make({ type: 'circle', r: 9 }), /needs a type "t"; use circle/);
  assert.throws(() => make({ ...c, k: { 1: { ease: 'out' } } }), (err) => !/dash/.test(err.message));
  assert.match(make({ ...c, id: 'a', x: 99, y: 99, k: { 9: { x: 300 } } }).warnings.join(), /"a" has a key at 9s, but the video ends at 4s/);
  assert.deepEqual(make({ ...c, x: 99, y: 99, k: { 4.3: { x: 300 } } }).warnings, []);
});
