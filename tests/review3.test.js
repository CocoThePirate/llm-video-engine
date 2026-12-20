// Findings of the third review: scenes that drew the wrong picture without any error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Resvg } from '@resvg/resvg-js';
import { fontsFor, outlineText } from '../src/fonts.js';
import { compileScene } from '../src/scene.js';

const make = (el, top) => compileScene({ dur: 4, size: [320, 180], el: [el].flat(), ...top });
/** Pixels are copied on every read of .pixels, so they are read once here. */
const draw = (svg) => { const image = new Resvg(svg, { font: fontsFor(svg) }).render(), { pixels, width, height } = image; return { pixels, width, height, at: (x, y) => [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)] }; };
/** The box of everything brighter than the black background. */
function lit(el, t, top) {
  const { pixels, width, height } = draw(make(el, top).svgAt(t)), b = [1e9, 1e9, -1, -1];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const i = (y * width + x) * 4; if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 60) b.splice(0, 4, Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)); }
  return b;
}
const near = (a, b, by, what) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= by), `${what}: ${a} should be near ${b}`);
const dot = { t: 'circle', r: 10, x: 160, y: 90 };

test('left and right enter from and leave to the side they name', () => {
  for (const [side, sign] of [['left', -1], ['right', 1]]) {
    for (const el of [{ ...dot, in: `${side} 0 1` }, { ...dot, out: `${side} 0 1` }]) { const b = lit(el, 0.5); assert.ok(Math.sign((b[0] + b[2]) / 2 - 160) === sign, `${JSON.stringify(el)} is at ${b}`); }
  }
});

test('every accepted colour notation draws its colour', () => {
  const colours = { 'rgba(255,0,0,50%)': [255, 127, 127], 'rgba(255 0 0 / 50%)': [255, 127, 127], 'rgb(255 0 0 / 0.5)': [255, 127, 127], 'hsl(120deg 100% 40%)': [0, 204, 0], 'hsl(120deg, 100%, 40%)': [0, 204, 0], 'hsla(120, 100%, 40%, 50%)': [127, 229, 127], teal: [0, 128, 128], '#f80': [255, 136, 0] };
  for (const [c, rgb] of Object.entries(colours)) {
    near(draw(make({ ...dot, fill: c }, { bg: '#fff' }).svgAt(0)).at(160, 90), rgb, 2, `fill ${c}`);
    near(draw(make({ ...dot, r: 5, fill: 'none', stroke: c, sw: 20 }, { bg: '#fff' }).svgAt(0)).at(168, 90), rgb, 2, `stroke ${c}`);
  }
  near(draw(make({ ...dot, fill: 'none' }, { bg: '#fff' }).svgAt(0)).at(160, 90), [255, 255, 255], 0, 'none');
});

test('a gradient to none fades out instead of turning black', () => {
  const edge = (fill) => draw(make({ t: 'circle', r: 80, x: 160, y: 90, fill }, { bg: '#87ceeb' }).svgAt(0));
  for (const end of ['none', 'transparent', '#0000']) { const a = edge(`rad #fff8c0 ${end}`), b = edge('rad #fff8c0 #fff8c000'); for (const x of [160, 200, 225, 238]) near(a.at(x, 90), b.at(x, 90), 1, `${end} at ${x}`); }
  const both = draw(make({ t: 'rect', w: 300, h: 100, x: 160, y: 90, fill: 'lin 0 #f00 none #00f' }, { bg: '#fff' }).svgAt(0));
  const left = both.at(130, 90), right = both.at(190, 90);
  assert.ok(left[0] > 250 && right[2] > 250, `fading must keep each side's own colour: ${left} and ${right}`);
});

test('whatever falls comes to rest on its underside, also while turning', () => {
  const kids = [{ t: 'circle', r: 20 }], top = { defs: { ball: kids } };
  for (const el of [{ t: 'path', d: 'star 5 20' }, { t: 'path', d: 'circle 20' }, { t: 'group', el: kids }, { t: 'group', el: [{ t: 'group', y: 8, el: kids }] }, { t: 'use', ref: 'ball' }, { t: 'circle', r: 20 }, { t: 'rect', w: 60, h: 30, rot: 30 }, { t: 'circle', r: 20, spin: 360 }, { t: 'group', rot: 45, el: kids }]) {
    const b = lit({ ...el, x: 160, y: 40, fall: { floor: 150, bounce: 0 } }, 3.9, top), points = el.d === 'star 5 20' ? 5 : 1.5;
    assert.ok(b[3] <= 151 && b[3] >= 150 - points, `${JSON.stringify(el)} rests at ${b}`);
  }
  const turning = make({ t: 'rect', w: 80, h: 30, x: 160, y: 30, spin: 90, fall: { floor: 150 } });
  for (let t = 0; t < 3; t += 0.1) { const { pixels, width } = draw(turning.svgAt(t)); for (let x = 0; x < width; x++) assert.ok(pixels[(153 * width + x) * 4] < 60, `below the floor at ${t.toFixed(1)}`); }
});

test('children take stroke width, dashes and, for lines, the fill of their group', () => {
  const line = { t: 'line', pts: [[-50, 0], [50, 0]] }, bend = { t: 'line', pts: [[-50, 0], [0, 0], [50, 0]] }, tall = (el) => { const b = lit(el, 0); return b[3] - b[1] + 1; }, at = { t: 'group', x: 160, y: 90 };
  near([tall({ ...at, stroke: '#fff', sw: 20, el: [line] })], [20], 1, 'group sw');
  near([tall({ ...at, stroke: '#fff', sw: 20, el: [{ ...line, sw: 6 }] })], [6], 1, 'own sw wins');
  near([tall({ ...at, stroke: '#fff', sw: 20, el: [{ ...line, rep: { n: 2 } }] })], [20], 1, 'through rep');
  for (const l of [line, bend]) near(draw(make({ ...at, fill: '#f00', el: [l] }).svgAt(0)).at(160, 90), [255, 0, 0], 0, 'group fill');
  near(draw(make({ ...at, fill: '#f00', el: [{ ...line, stroke: '#0f0' }] }).svgAt(0)).at(160, 90), [0, 255, 0], 0, 'own stroke wins');
  assert.match(make({ ...at, stroke: '#fff', dash: '4 8', el: [line] }).svgAt(0), /stroke-dasharray="4 8"/);
});

test('a group without a position pops in place', () => {
  const el = [{ t: 'circle', r: 20, x: 260, y: 140 }];
  for (const name of ['pop', 'zoom', 'spin']) for (const t of [0.3, 0.6, 2]) { const b = lit({ t: 'group', in: `${name} 0 1`, el }, t); near([(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], [260, 140], 1.5, `${name} at ${t}`); }
  const grown = lit({ t: 'group', in: 'grow 0 1', el: [{ t: 'rect', w: 40, h: 60, x: 100, y: 120 }] }, 0.3);
  near([grown[3]], [149], 1, 'grow keeps its base');
  // With a position, the origin the author chose stays the pivot.
  const placed = lit({ t: 'group', x: 100, y: 100, in: 'pop 0 1', el: [{ t: 'rect', w: 10, h: 40, y: -20 }] }, 0.15);
  near([placed[3]], [99], 1.5, 'a chosen origin');
});

test('a gradient runs across split text as it does across whole text', () => {
  const text = { t: 'text', text: 'HHHHHH', fill: 'lin 0 #f00 #00f', size: 60, x: 160, y: 90 }, whole = draw(make(text).svgAt(2)), split = draw(make({ ...text, split: 'char', in: 'fade' }).svgAt(2)), typed = draw(make({ ...text, in: 'type 0 1' }).svgAt(2));
  for (let x = 40; x < 280; x += 3) { const a = whole.at(x, 90); if (Math.max(...a) < 60) continue; near(split.at(x, 90), a, 12, `split at ${x}`); near(typed.at(x, 90), a, 12, `typed at ${x}`); }
});

test('characters missing from a font look the same with and without other text beside them', () => {
  for (const font of ['serif', 'display']) for (const text of ['Wi\u2011Fi', '\u2153 cup', 'a \u2192 b']) {
    const own = { t: 'text', text, font, size: 60, x: 160, y: 60 }, alone = make(own).svgAt(0), beside = make([own, { t: 'text', text: 'plain', size: 20, weight: 700, x: 160, y: 160 }]).svgAt(0);
    const a = draw(alone), b = draw(beside);
    outlineText(beside); const c = draw(outlineText(beside));
    for (const [name, q] of [['beside', b], ['outlined', c]]) { let off = 0; for (let i = 0; i < 320 * 110 * 4; i++) if (Math.abs(a.pixels[i] - q.pixels[i]) > 60) off++; assert.ok(off < 5, `${font} ${text} ${name}: ${off} values differ`); }
  }
});

test('a character the font lacks does not change the font of the line', { skip: process.platform !== 'win32' }, async () => {
  const styles = [{}, { weight: 700 }, { weight: 600 }, { italic: true }, { font: 'serif' }, { font: 'serif', weight: 700 }, { font: 'mono' }, { font: 'display' }], size = [600, 110];
  for (const st of styles) for (const word of ['Ham', '10']) {
    const shot = async (text, more) => { await new Promise((r) => setImmediate(r)); return draw(make({ t: 'text', x: 10, y: 50, size: 60, anchor: 'l', text, ...st, ...more }, { size }).svgAt(2)).pixels; };
    const plain = await shot(word);
    for (const c of ['★', '→', '✓', '⅓', '\u2011', '₂', '☀', '▶', '♥', '🎉', '日本', 'Ж', 'é']) for (const more of [{}, { split: 'word', in: 'fade 0 0.2' }]) {
      const both = await shot(`${word} ${c}`, more);
      let off = 0;
      for (let y = 0; y < 110; y++) for (let x = 0; x < (word === '10' ? 60 : 110); x++) { const i = (y * 600 + x) * 4; if (Math.abs(plain[i] - both[i]) > 80) off++; }
      assert.ok(off < 30, `"${word} ${c}" in ${JSON.stringify({ ...st, ...more })}: ${off} pixels of "${word}" changed`);
    }
  }
});

test('a text whose letters a font lacks is set in one other font, whole or split', { skip: process.platform !== 'win32' }, () => {
  const faces = (el) => new Set([...make({ t: 'text', size: 30, x: 160, y: 90, ...el }).svgAt(2).matchAll(/<text[^>]* font-family="(?:&#39;)?([^&,"]*)[^>]* font-weight="(\d+)"/g)].map((m) => `${m[1]} ${m[2]}`));
  for (const more of [{}, { split: 'char', in: 'fade 0 0.2' }, { split: 'word', in: 'fade 0 0.2' }, { wrap: 90 }]) {
    assert.deepEqual(faces({ text: 'Tiếng Việt đẹp', font: 'serif', weight: 700, ...more }), new Set(['Segoe UI 700']));
    assert.deepEqual(faces({ text: 'Tiếng Việt đẹp', font: 'display', ...more }), new Set(['Segoe UI 900']));
    assert.deepEqual(faces({ text: 'Café déjà vu', font: 'serif', ...more }), new Set(['Georgia 400']));
  }
  // A fraction is not a letter: only it is borrowed.
  assert.deepEqual(faces({ text: '⅓ cup', font: 'serif' }), new Set(['Segoe UI 400', 'Georgia 400']));
});

test('mixed lines keep their place, order and gradient', { skip: process.platform !== 'win32' }, () => {
  const text = { t: 'text', text: '★ Top pick ✓', weight: 700, size: 40, x: 160, y: 90 }, [l, , r] = lit(text, 0);
  near([(l + r) / 2], [160], 3, 'centred');
  near([lit({ ...text, anchor: 'l', x: 20 }, 0)[0]], [21], 4, 'left'); near([lit({ ...text, anchor: 'r', x: 300 }, 0)[2]], [299], 4, 'right');
  const svg = make({ ...text, fill: 'lin 0 #f00 #00f' }).svgAt(0);
  assert.deepEqual([...svg.matchAll(/<text[^>]*>([^<]*)/g)].map((m) => m[1]), ['★ ', 'Top pick ', '✓']);
  assert.equal(new Set(svg.match(/fill="url[^"]*"/g)).size, 1, 'one gradient for the whole line');
  const xs = [...svg.matchAll(/<text[^>]* x="([-\d.]+)"/g)].map((m) => Number(m[1]));
  assert.ok(xs[0] < xs[1] - 20 && xs[1] < xs[2] - 100, `in order: ${xs}`);
});

test('numbers are typed like text, and effects that cannot work are reported', () => {
  const shown = (text) => make({ t: 'text', size: 30, x: 80, y: 90, text, in: 'type 0 2' }).svgAt(0.1).match(/<text[^>]*>([^<]*)/g).length;
  assert.equal(shown(2024), shown('2024'));
  for (const [el, pattern] of [
    [{ t: 'text', x: 9, y: 90, text: '{n}', n: 5, in: 'type 0 1' }, /"type"/], [{ t: 'group', el: [dot], in: 'type 0 1' }, /"type"/],
    [{ ...dot, along: 'M0 0L9 9' }, /no "p"/], [{ t: 'circle', r: 5, x: 40, y: 150, along: 'M40 150L280 30', k: { 0: { p: 0 }, 2: { p: 1 } } }, /twice its position/],
  ]) assert.match(make(el).warnings.join(), pattern);
  for (const el of [{ t: 'text', x: 90, y: 90, text: 'hi', in: 'type 0 1' }, { t: 'circle', r: 5, along: 'M40 150L280 30', k: { 0: { p: 0 }, 2: { p: 1 } } }, { ...dot, along: 'M0 0L9 9', p: 0.5 }]) assert.deepEqual(make(el).warnings, []);
});
