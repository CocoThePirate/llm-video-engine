// Reusing text outlines must not change the picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { fontsFor, outlineText } from '../src/fonts.js';
import { compileScene } from '../src/scene.js';

const ROOT = join(import.meta.dirname, '..');
const draw = (s) => new Resvg(s, { font: fontsFor(s) }).render().pixels;
/** Draw with fonts, then with outlines, and return how many texts were replaced. */
function same(svg, what) {
  outlineText(svg); // first sight: remembered only
  const fast = outlineText(svg), count = (s) => s.split('<text').length - 1;
  const a = draw(svg), b = draw(fast);
  let differ = 0, worst = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { differ++; worst = Math.max(worst, Math.abs(a[i] - b[i])); }
  // Outline coordinates are rounded, which may nudge a handful of edge pixels.
  assert.ok(differ <= 40 && worst <= 32, `${what} changed: ${differ} values, by up to ${worst}`);
  return count(svg) - count(fast);
}

test('outlines look the same as text, in every style', () => {
  const styles = [{}, { weight: 700 }, { italic: true, font: 'serif' }, { font: 'mono', ls: 6 }, { font: 'display', ls: -3, anchor: 'r' }, { anchor: 'l', size: 31.7 }, { stroke: '#08f', sw: 3 }, { stroke: '#08f', fill: 'none' }, { rot: 33, skew: 12, s: 1.7, o: 0.6 }, { blur: 3 }, { glow: '12 #f80', shadow: '4 6 5 #0008' }, { wrap: 200, text: 'several words that wrap over lines' }, { split: 'char', in: 'pop 0 2' }, { split: 'word', in: 'blur 0 2', text: 'word by word' }, { text: 'שלום سلام' }, { text: 'สวัสดี नमस्ते 日本語 한국어' }, { text: 'a < b & "c" \'d\'' }, { text: '  spaces  ' }, { text: 'Tiếng Việt ₫ → ★' }];
  let replaced = 0;
  for (const style of styles) {
    const s = compileScene({ dur: 4, size: [640, 360], bg: '#234', el: [{ t: 'text', text: 'Quartz 12', size: 48, x: 320, y: 180, ...style }] });
    replaced += same(s.svgAt(1), JSON.stringify(style));
  }
  assert.ok(replaced > 30, `only ${replaced} texts were replaced, so this proved little`);
});

test('gradients and emoji still draw the same', () => {
  for (const style of [{ fill: 'lin 0 #f00 #00f' }, { stroke: 'rad #f00 #00f' }, { text: '🎉 party 👩‍👩‍👧' }]) same(compileScene({ dur: 1, size: [640, 360], el: [{ t: 'text', text: 'Quartz', size: 80, x: 320, y: 180, ...style }] }).svgAt(0), JSON.stringify(style));
});

test('whole example frames are unchanged, and need no fonts once their text is known', () => {
  for (const dir of ['examples', 'benchmarks']) for (const f of readdirSync(join(ROOT, dir)).filter((x) => x.endsWith('.json'))) {
    const s = compileScene(JSON.parse(readFileSync(join(ROOT, dir, f), 'utf8')));
    for (const u of [0.1, 0.35, 0.6, 0.9]) same(s.svgAt(s.dur * u), `${f} at ${u}`);
  }
});

test('gradient text is reused too, and a star does not load the emoji font', () => {
  const s = compileScene({ dur: 4, el: [{ t: 'text', text: '★ Top pick', x: 400, y: 99, fill: 'lin 0 #f00 #00f', k: { 4: { x: 500 } } }] });
  for (const t of [0.1, 0.2, 0.3]) outlineText(s.svgAt(t));
  assert.ok(!outlineText(s.svgAt(0.4)).includes('<text'));
  if (process.platform !== 'win32') return;
  const files = (text) => fontsFor(compileScene({ dur: 1, el: [{ t: 'text', text, x: 99, y: 99 }] }).svgAt(0)).fontFiles.join();
  for (const text of ['★ ✓ → Top', 'party 🎉']) assert.doesNotMatch(files(text), /seguiemj/);
  for (const text of ['party 🥳', '★ 🧠']) assert.match(files(text), /seguiemj/);
});

test('text that never repeats is left as text', () => {
  const s = compileScene({ dur: 4, el: [{ t: 'text', text: '{n}', n: 0, x: 99, y: 99, k: { 4: { n: 90_000 } } }] });
  for (let i = 1; i < 20; i++) assert.ok(outlineText(s.svgAt(i / 10)).includes('<text'));
});
