// Findings of the sixth review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { fontsFor, outlineText } from '../src/fonts.js';
import { lightGlows } from '../src/glow.js';
import { compileScene } from '../src/scene.js';

const make = (el, top) => compileScene({ dur: 4, size: [640, 360], bg: '#000', el: [el].flat(), ...top });
async function draw(scene, t) { const svg = lightGlows(outlineText(scene.svgAt(t))), px = new Resvg(svg, { font: fontsFor(svg) }).render().pixels; await new Promise((r) => setImmediate(r)); return px; }
const lowest = async (el, t) => { const px = await draw(make(el), t); for (let i = px.length - 4; i >= 0; i -= 4) if (Math.max(px[i], px[i + 1], px[i + 2]) > 90) return Math.floor(i / 4 / 640); return -1; };
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a} should be near ${b}`);

test('see-through stops with a hue of their own change gradually', async () => {
  const at = async (fill, t, x, y) => [...(await draw(make({ t: 'circle', r: 170, x: 320, y: 180, k: fill }, { bg: '#123' }), t)).slice((y * 640 + x) * 4, (y * 640 + x) * 4 + 3)];
  const light = { 0: { fill: 'rad #fff #f800' }, 1: { fill: 'rad #fff #f800' }, 3: { fill: 'rad #fff #08f0' } };
  for (const [t, want] of [[1, [115, 97, 74]], [1.033, [115, 97, 74]], [2, [93, 99, 114]], [3, [54, 97, 135]]]) (await at(light, t, 420, 180)).forEach((v, i) => near(v, want[i], 4, `light at ${t}`));
  for (const to of ['lin 90 #08f #08f0', 'lin 90 #08f #08f', 'lin 90 #08f none']) { const k = { 0: { fill: 'lin 90 #f80 #f800' }, 2: { fill: to } }, a = await at(k, 0, 320, 250), b = await at(k, 0.02, 320, 250); a.forEach((v, i) => near(b[i], v, 5, to)); }
});

test('a falling group lands on its lasting parts, blinking or not, and not on dust', async () => {
  const body = { t: 'rect', w: 80, h: 40 }, fall = { floor: 300 }, group = (part, y = 60) => ({ t: 'group', x: 320, y, fall, el: [body, part] });
  const light = { t: 'circle', r: 8, y: 28, loop: 0.8, k: { 0: { o: 1 }, 0.3: { o: 1 }, 0.31: { o: 0 }, 0.7: { o: 0 }, 0.71: { o: 1 } } };
  near(await lowest(group(light), 3.3), 299, 1, 'a blinking light');
  near(await lowest(group({ t: 'rect', w: 20, h: 40, y: 40, loop: 1, k: { 0: { o: 1 }, 0.1: { o: 1 }, 0.11: { o: 0 }, 0.6: { o: 0 }, 0.61: { o: 1 } } }), 3.8), 299, 1, 'a blinking leg');
  near(await lowest(group({ t: 'ellipse', w: 160, h: 24, y: 24, in: 'fade 0.35 0.1', out: 'fade 0.8 0.2' }), 3.8), 299, 1, 'dust');
  near(await lowest(group({ t: 'rect', w: 20, h: 40, y: 40, show: [0.3, 0.8] }), 3.8), 299, 1, 'a short flash');
  near(await lowest(group({ t: 'rect', w: 20, h: 40, y: 40, in: 'fade' }, 280), 3.8), 299, 1, 'a leg that enters while resting');
  near(await lowest(group({ t: 'group', at: 0.1, el: [{ t: 'rect', w: 20, h: 40, y: 40, in: 'pop 0.1 0.2' }] }), 3.8), 299, 1, 'a leg in a delayed group');
});

test('the note about keys after the end counts every delay', () => {
  const c = { t: 'circle', r: 20, y: 100, id: 'c' }, notes = (el, top) => make(el, top).warnings.filter((n) => /never gets there/.test(n));
  assert.deepEqual(notes({ t: 'group', at: -5, el: [{ ...c, k: { 0: { x: 100 }, 8: { x: 500 } } }] }), []);
  assert.deepEqual(notes({ ...c, x: 90, k: { 8: { x: 500 } }, rep: { n: 3, at: -2, y: 50 } }), []);
  assert.deepEqual(notes({ t: 'group', loop: 12, rep: { n: 6, at: 2, y: 50 }, el: [{ ...c, k: { 0: { x: 0 }, 9: { x: 600 } } }] }), []);
  assert.deepEqual(notes({ t: 'group', at: 3, el: [{ ...c, k: { 0: { x: 100 }, 3: { x: 500 } } }] }), ['"c" has a key at 6s, but the video ends at 4s, so it never gets there']);
  assert.deepEqual(notes({ ...c, x: 100 }, { cam: { k: { 0: { s: 1 }, 7: { s: 2 } } } }), ['cam has a key at 7s, but the video ends at 4s, so it never gets there']);
  assert.throws(() => make({ ...c }, { fsp: 30 }), /did you mean "fps"/);
});

test('a looping group lands on parts that leave at the end of each round', () => {
  const at = (leg) => { const s = compileScene({ size: [640, 640], dur: 10, el: [{ t: 'group', x: 300, y: 100, loop: 2, fall: { floor: 500, bounce: 0 }, el: [{ t: 'rect', w: 40, h: 40 }, { t: 'rect', y: 60, w: 20, h: 80, ...leg }] }] }); return /matrix\([^)]*? (-?[\d.]+)\)|translate\([-\d.]+[ ,]+(-?[\d.]+)\)/.exec(s.svgAt(1.2)).slice(1).find(Boolean); };
  assert.equal(Number(at({ out: 'fade 1.5 0.4' })), Number(at({}))); assert.equal(Number(at({ show: [0, 1.8] })), Number(at({})));
  assert.ok(Math.abs(Number(at({})) - 400) < 1, at({}));
});
