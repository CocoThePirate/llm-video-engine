// Reusing text outlines must not change the picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { esc, exportMeasures, fontAttrs, fontsFor, outlineText, textWidth } from '../src/fonts.js';
import { compileScene } from '../src/scene.js';

const ROOT = join(import.meta.dirname, '..');
const draw = (s) => new Resvg(s, { font: fontsFor(s) }).render().pixels;
const LIMIT = 120; // values, of at least 640 x 200 x 4
/** Draw with fonts, then with outlines, and return how many texts were replaced. */
function same(svg, what) {
  outlineText(svg); // first sight: remembered only
  const fast = outlineText(svg), count = (s) => s.split('<text').length - 1;
  const a = draw(svg), b = draw(fast);
  let differ = 0, worst = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) { differ++; worst = Math.max(worst, Math.abs(a[i] - b[i])); }
  // The renderer samples a pixel in four rows. Rounding in the last decimals can tip an edge that lies exactly on
  // such a row, which changes a pixel by at most a quarter. The next test shows that a real shift is far above this.
  assert.ok(differ <= LIMIT && worst <= 64, `${what} changed: ${differ} values, by up to ${worst}`);
  return count(svg) - count(fast);
}

test('the limit for differences would notice text that is a twentieth of a pixel off', () => {
  for (const style of [{}, { stroke: '#08f', sw: 3 }, { stroke: 'rad #f00 #00f' }, { text: '1,234' }, { font: 'serif', weight: 700 }]) {
    const at = (x) => draw(compileScene({ dur: 1, size: [640, 360], bg: '#234', el: [{ t: 'text', text: 'Quartz 12', size: 48, x, y: 180, ...style }] }).svgAt(0));
    const a = at(320), b = at(320.05);
    let differ = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) differ++;
    assert.ok(differ > LIMIT * 3, `${JSON.stringify(style)}: only ${differ} values`);
  }
});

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
  for (let i = 1; i < 20; i++) assert.ok(outlineText(compileScene({ dur: 1, el: [{ t: 'text', text: 'x'.repeat(i), x: 99, y: 99 }] }).svgAt(0)).includes('<text'));
});

test('numbers are put together from digits, exactly where the font puts them', async () => {
  const edge = (text, attrs) => { const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><text xml:space="preserve" font-size="100"${attrs}>${esc(text)}</text></svg>`, b = new Resvg(svg, { font: fontsFor(svg) }).getBBox(); return b.x + b.width; };
  const texts = ['0', '1,234,567', '$12.99', '47%', '7 11 17 71 74 47', 'Top 10 in 2026', '€1.50/kg', '12:45 – 13:07', 'A1 V2 T7 7A Y4', '1st 2nd', '+3.1 °C', 'Café № 5'.replace('№', 'nr'), '10 < 20 & "30"'];
  for (const font of ['sans', 'serif', 'mono', 'display']) for (const weight of [400, 600, 700, 900]) for (const italic of [false, true]) {
    const p = { font, weight, italic, size: 100, ls: 0 }, attrs = fontAttrs(p);
    for (const text of texts) { const exact = edge(`${text}|`, attrs) - edge('|', attrs), got = textWidth(text, p); assert.ok(Math.abs(got - exact) < 0.02, `${font} ${weight} ${italic} "${text}": ${got}, not ${exact}`); }
    await new Promise((r) => setImmediate(r));
    for (const [i, more] of [{}, { anchor: 'l', size: 33.3 }, { anchor: 'r', stroke: '#08f', sw: 2 }, { fill: 'lin 0 #f00 #00f', rot: 12 }, { ls: 7, text: '1234567' }, { ls: -3, text: '90125', anchor: 'r' }].entries()) {
      const svg = compileScene({ dur: 1, size: [640, 200], bg: '#234', el: [{ t: 'text', text: texts[(i * 3 + weight / 100) % texts.length], font, weight, italic, size: 48, x: 320, y: 100, ...more }] }).svgAt(0), fast = outlineText(svg);
      assert.ok(!fast.includes('<text'), `${JSON.stringify(more)} stayed text`);
      const a = draw(svg), b = draw(fast); let off = 0, worst = 0;
      for (let k = 0; k < a.length; k++) { const d = Math.abs(a[k] - b[k]); if (d > 2) off++; if (d > worst) worst = d; }
      assert.ok(off <= LIMIT && worst <= 64, `${font} ${weight} ${italic} ${JSON.stringify(more)}: ${off} values differ, by up to ${worst}`);
    }
  }
});

test('spacing tighter than a character is left to the renderer, which then leaves that character out', () => {
  const svg = compileScene({ dur: 1, size: [640, 360], el: [{ t: 'text', text: '2,659,153', font: 'serif', size: 17.5, ls: -7, x: 320, y: 180 }] }).svgAt(0);
  same(svg, 'very tight spacing');
  assert.equal(same(compileScene({ dur: 1, size: [640, 360], el: [{ t: 'text', text: '2,659,153', font: 'serif', size: 60, ls: -7, x: 320, y: 180 }] }).svgAt(0), 'tight spacing'), 1);
});

test('the table of measured text stays limited, and measures the same after it was emptied', () => {
  const p = { font: 'sans', weight: 400, size: 100, ls: 0 }, before = textWidth('1,234 items', p);
  for (let i = 0; i < 12; i++) textWidth(Array.from({ length: 900 }, (_, j) => `1 w${String.fromCharCode(97 + (i % 26))}${[...String(j)].map((c) => String.fromCharCode(97 + Number(c))).join('')} `).join(''), p);
  assert.ok(exportMeasures().length < 8000, `${exportMeasures().length} entries`);
  assert.equal(textWidth('1,234 items', p), before);
});

test('a running counter loads fonts only at its start', () => {
  const s = compileScene({ dur: 4, el: [{ t: 'text', text: '★ {n} happy customers', n: 0, x: 400, y: 99, weight: 700, fill: 'lin 0 #f00 #00f', k: { 4: { n: 90_000 } } }] });
  for (const t of [0.1, 0.2]) outlineText(s.svgAt(t));
  for (let i = 3; i < 40; i++) assert.ok(!outlineText(s.svgAt(i / 10)).includes('<text'), `at ${i / 10}s`);
});
