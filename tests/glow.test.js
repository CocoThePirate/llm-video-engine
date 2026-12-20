// Wide glows are computed small and scaled up. The picture has to stay the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { fontsFor } from '../src/fonts.js';
import { lightGlows } from '../src/glow.js';
import { compileScene } from '../src/scene.js';

const draw = (s) => new Resvg(s, { font: fontsFor(s) }).render().pixels;
// Where a glow touches the frame's edge, resvg's filter shifts the crisp shape by part of a pixel, so a few of its
// edge pixels differ; without the filter they are drawn as they are everywhere else. Hence a count as well as a limit.
function compare(svg, what, most = 30, share = 0.0005) {
  const fast = lightGlows(svg);
  assert.ok(fast.includes('<image'), `${what}: nothing was replaced`);
  const a = draw(svg), b = draw(fast);
  let worst = 0, off = 0;
  for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); worst = Math.max(worst, d); if (d > 4) off++; }
  assert.ok(worst <= most && off / a.length < share, `${what} changed: worst ${worst}, ${off} values off by more than 4`);
}
const scene = (el, top) => compileScene({ dur: 2, size: [640, 360], bg: '#123', el: [el].flat().map((e) => ({ x: 320, y: 180, ...e })), ...top });

test('wide glows look the same on every kind of element', () => {
  const dot = { t: 'circle', r: 40, fill: '#fff' };
  for (const el of [
    { ...dot, glow: '30 #f80' }, { ...dot, glow: '8' }, { ...dot, glow: '90 #0ff' }, { ...dot, glow: '25 #f808', o: 0.5 },
    { t: 'path', d: 'star 5 120 50', fill: 'lin 0 #f00 #00f', glow: '20' }, { t: 'line', pts: [[-200, 0], [200, 30]], sw: 3, glow: '12 #0ff' },
    { t: 'rect', w: 40, h: 20, s: 5, rot: 25, glow: '9 #f0f' }, { ...dot, x: -30, glow: '30 #fff' }, { ...dot, r: 500, y: 700, glow: '40 #fff' },
    { t: 'text', text: 'Glow', size: 90, weight: 700, glow: '16 #f80' }, { t: 'text', text: 'Glow', size: 60, split: 'char', in: 'pop 0 0.5', glow: '16 #f80' },
    { t: 'group', glow: '24 #f80', el: [dot, { ...dot, x: 90, glow: '10 #0f0' }, { t: 'group', x: -90, o: 0.5, el: [dot, { t: 'text', text: 'hi', fill: '#000' }] }] },
    [{ ...dot, glow: '30 #f80' }, { ...dot, x: 120, glow: '30 #f80' }, { t: 'use', ref: 'lamp', x: 500, glow: '20 #ff0' }],
  ]) compare(scene(el, { defs: { lamp: [{ t: 'circle', r: 20 }, { t: 'rect', w: 8, h: 60, y: 40 }] } }).svgAt(1), JSON.stringify(el).slice(0, 120));
});

test('copies share one picture of their glow', () => {
  const svg = scene({ t: 'circle', r: 60, fill: '#fff', glow: '12 #f80', rep: { n: 120, jit: [300, 170] } }).svgAt(1), fast = lightGlows(svg);
  assert.equal(fast.split('<image').length - 1, 1);
  assert.equal(fast.split('<use').length - 1, 120);
  assert.ok(fast.length < 200_000, `${fast.length} characters`);
  compare(svg, '120 copies', 60, 0.005); // the small differences at the edges of 120 overlapping circles add up
});

test('the empty surroundings of a glow are not part of its picture', () => {
  // Letters may travel 150 px while they enter, so the region of split text is much larger than the text.
  const svg = scene({ t: 'text', text: 'Glow', split: 'word', in: 'rise 0 0.5', size: 54, x: 320, y: 180, glow: '14 #6cf' }).svgAt(1.5), fast = lightGlows(svg);
  const [, w, h] = /<image[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(fast), [, rw, rh] = /<filter[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(svg);
  assert.ok(w * h < rw * rh * 0.6, `${w}x${h} of ${rw}x${rh}`);
  compare(svg, 'cropped glow');
});

test('steeply skewed glows use the exact filter', () => {
  for (const more of [{ skew: 60 }, { skew: -40 }, { rot: 45, skew: 35 }]) { const svg = scene({ t: 'circle', r: 60, glow: '14 #f80', ...more }).svgAt(1); assert.equal(lightGlows(svg), svg); }
  for (const more of [{}, { rot: 45 }, { sx: 2 }]) compare(scene({ t: 'circle', r: 60, glow: '14 #f80', ...more }).svgAt(1), JSON.stringify(more));
  // Mildly skewed, the soft part of the glow differs a little, which does not show.
  compare(scene({ t: 'circle', r: 60, glow: '14 #f80', skew: 12 }).svgAt(1), 'skew 12', 20, 0.05);
});

test('small images and very many large glows use the filter, which is faster or lighter there', () => {
  const dots = (r, n) => compileScene({ dur: 2, el: [{ t: 'circle', r, x: 640, y: 360, glow: '10 #f80', rep: { n, jit: [600, 300] } }] });
  const small = dots(40, 3).svgAt(1, 0.25);
  assert.equal(lightGlows(small), small);
  const many = lightGlows(dots(630, 120).svgAt(1)), copies = many.split('<use').length - 1, [, w, h] = /<svg[^>]*>.*?<image[^>]* width="([\d.]+)" height="([\d.]+)"/.exec(many);
  assert.ok(copies > 0 && copies < 120, `${copies} copies`);
  assert.ok(copies * 4 * w * h * 0.36 <= 66e6, `${copies} copies of ${w}x${h}`);
  assert.ok(many.includes('filter="url('), 'the rest keep their filter');
});

test('a skewed wide glow stays close', () => {
  // resvg blurs along the skewed axes only roughly, so the two differ a little, however finely the small picture is drawn.
  compare(scene({ t: 'rect', w: 40, h: 20, s: 5, rot: 25, skew: 10, glow: '9 #f0f' }).svgAt(1), 'skewed', 12, 0.05);
});

test('example scenes look the same, and unrelated effects are left alone', () => {
  for (const f of ['weather', 'planets', 'rain']) { const s = compileScene(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'examples', `${f}.json`), 'utf8'))); for (const u of [0.2, 0.5, 0.8]) compare(s.svgAt(s.dur * u), `${f} at ${u}`); }
  for (const fx of [{ glow: '5 #fff' }, { blur: 30 }, { shadow: '4 4 30 #000' }, { glow: '30 #fff', shadow: '4 4 30 #000' }, {}]) { const s = scene({ t: 'circle', r: 40, ...fx }).svgAt(0); assert.equal(lightGlows(s), s, JSON.stringify(fx)); }
});
