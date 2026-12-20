// Regression tests for bugs found by the second independent review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from '../src/scene.js';
import { fontsFor, wrapText } from '../src/fonts.js';
import { morph, parsePath, pathLength } from '../src/path.js';

const scene = (el, top) => compileScene({ dur: 4, size: [320, 180], el: [el].flat(), ...top });
const svg = (el, t, top) => scene(el, top).svgAt(t);
const draw = (s) => new Resvg(s, { font: fontsFor(s) }).render();
/** Box [left, top, right, bottom] around everything brighter than half. */
function box(s) {
  const { pixels, width, height } = draw(s), b = [Infinity, Infinity, -1, -1];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (pixels[(y * width + x) * 4] > 128) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
const near = (got, want, eps = 2) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= eps, `${got} is not close to ${want}`));
const light = (s) => { const { pixels } = draw(s); let n = 0; for (let i = 0; i < pixels.length; i += 4) n += pixels[i]; return n; };

test('the camera follows repeated elements and distant layers', () => {
  const a = { id: 'a', t: 'circle', r: 20, x: 250, y: 120 };
  for (const el of [a, { ...a, rep: { n: 2, x: 300 } }, { ...a, rep: { x: 300, vals: { r: [20, 5] } } }, { ...a, depth: 0.5 }]) near(box(svg(el, 1, { cam: { follow: 'a' } })), [140, 70, 179, 109]);
});

test('depth inside a group is pointed out', () => {
  assert.match(scene({ t: 'group', el: [{ t: 'circle', r: 9, x: 99, y: 99, depth: 0 }] }).warnings.join(), /top-level/);
  assert.deepEqual(scene({ t: 'circle', r: 9, x: 99, y: 99, depth: 0 }).warnings, []);
});

test('keyed numbers used as text are shown as written', () => {
  const s = scene({ t: 'text', x: 160, y: 90, text: 4, k: { 1: { text: 3 }, 2: { text: 2 } } });
  for (const [t, want] of [[0.5, 4], [1.5, 3], [2.5, 2]]) assert.match(s.svgAt(t), new RegExp(`>${want}</text>`));
});

test('colour names, hsl and spaced rgba mix smoothly; misspelled names are refused', () => {
  const mid = (a, b) => /<circle[^>]*fill="([^"]+)"/.exec(svg({ t: 'circle', r: 9, x: 99, y: 99, k: { 0: { fill: a }, 2: { fill: b, e: 'lin' } } }, 1))[1];
  for (const [a, b] of [['navy', 'gold'], ['hsl(0, 100%, 50%)', 'hsl(240,100%,50%)'], ['rgba(255, 0, 0, 1)', 'rgba(0, 0, 255, 1)']]) assert.match(mid(a, b), /^#[\da-f]{6}$/, a);
  assert.equal(mid('rgba(255, 0, 0, 1)', 'rgba(0, 0, 255, 1)'), mid('#f00', '#00f'));
  assert.throws(() => svg({ t: 'circle', r: 9, fill: 'lightblu' }, 0), /did you mean "lightblue"/);
  assert.throws(() => svg({ t: 'circle', r: 9 }, 0, { bg: 'blurple' }), /must be a colour/);
  assert.ok(svg({ t: 'circle', r: 9, x: 9, y: 9, fill: 'RebeccaPurple' }, 0).includes('#663399'));
});

test('the glow and shadow of a group show while its children are just off screen', () => {
  const ball = { t: 'circle', r: 30 }, at = { x: -34, y: 90, glow: '30 #fff' };
  const alone = light(svg({ ...ball, ...at }, 0)), grouped = light(svg({ t: 'group', ...at, el: [ball] }, 0)), nested = light(svg({ t: 'group', ...at, el: [{ t: 'group', el: [ball] }] }, 0));
  assert.ok(alone > 50_000);
  for (const v of [grouped, nested]) assert.ok(Math.abs(v / alone - 1) < 0.02, `${v} against ${alone}`);
  near(box(svg({ t: 'group', x: 160, y: -40, shadow: '0 100 0.5 #fff', el: [{ t: 'circle', r: 20, fill: '#111' }] }, 0)), [140, 40, 179, 79]);
});

test('glow, shadow, dash and unequal point lists move smoothly', () => {
  const at = (el, t) => svg({ x: 60, y: 60, ...el }, t);
  const g = { t: 'circle', r: 9, k: { 0: { glow: '0' }, 2: { glow: '30 #f80', e: 'lin' } } };
  assert.ok(at(g, 1).includes('stdDeviation="15"') && at(g, 1).includes('#ff8800'));
  const wave = { t: 'line', k: { 0: { pts: [[0, 0], [200, 0]] }, 2: { pts: [[0, 50], [100, 0], [200, 50]], e: 'lin' } } };
  assert.ok(at(wave, 1).includes('M0 25L100 0L200 25'));
  assert.ok(at(wave, 0).includes('M0 0L200 0"') && at(wave, 2).includes('M0 50L100 0L200 50'));
});

test('shapes drawn in opposite directions morph without collapsing', () => {
  for (const u of [0.25, 0.5, 0.75]) assert.ok(pathLength(morph('M-100 -100V100H100V-100Z', 'circle 100', u)) > 600);
});

test('a pivot does not move the element, and bars grow from their base', () => {
  const bar = { t: 'rect', w: 40, h: 100, x: 160, y: 90 };
  for (const extra of [{}, { py: 50 }, { px: 20, py: -50 }]) near(box(svg({ ...bar, ...extra }, 0)), [140, 40, 179, 139], 1);
  near(box(svg({ ...bar, py: 50, sy: 0.5 }, 0)), [140, 90, 179, 139], 1);
  near(box(svg({ ...bar, base: 150, s: 0.5 }, 0)), [150, 100, 169, 149], 1);
  for (const extra of [{}, { py: 50 }, { py: 20 }]) for (const t of [0.1, 0.25]) assert.ok(Math.abs(box(svg({ ...bar, ...extra, in: 'grow 0 0.5' }, t))[3] - 139) <= 1);
  for (const t of [0.1, 0.25]) assert.ok(Math.abs(box(svg({ ...bar, rot: 90, in: 'grow 0 0.5' }, t))[0] - 110) <= 1, 'a bar lying down grows along its length');
});

test('falling text lands on the floor, not through it', () => {
  near([box(svg({ t: 'text', text: 'HE', size: 60, x: 160, y: 40, fall: { floor: 150 } }, 3.9))[3]], [149], 2);
});

test('Vietnamese and currency signs have letters in every font', { skip: process.platform !== 'win32' && 'checks the Windows font files' }, () => {
  for (const font of ['sans', 'serif', 'mono', 'display']) {
    const looks = new Set([...'ếệ₫₹'].map((c) => Buffer.from(draw(svg({ t: 'text', text: c, font, size: 80, x: 160, y: 90 }, 0)).pixels).toString('base64')));
    assert.equal(looks.size, 4, font);
  }
});

test('brief elements raise no false alarm, and hidden children are reported', () => {
  const dot = { t: 'circle', r: 9, x: 99, y: 99 };
  for (const el of [{ ...dot, show: [3, 3.4] }, { ...dot, in: 'pop 30 0.1', out: 'fade 30.2 0.1' }, { t: 'group', at: 10, el: [{ ...dot, show: [1, 1.2] }] }]) assert.deepEqual(scene(el, { dur: 60 }).warnings, [], JSON.stringify(el));
  assert.match(scene({ t: 'group', el: [dot, { ...dot, id: 'lost', x: 5000 }] }).warnings.join(), /"lost" never appears/);
  assert.equal(scene({ t: 'group', x: 5000, id: 'g', el: [dot, dot] }).warnings.length, 1); // only the parent, not every child
});

test('paths: compact arc flags and capital exponents work; incomplete shapes are refused', () => {
  assert.equal(pathLength(parsePath('M0 0a1 1 0 01.5.5')), pathLength(parsePath('M0 0a1 1 0 0 1 0.5 0.5')));
  assert.equal(Math.round(pathLength(parsePath('M0 0L1E2 0'))), 100);
  for (const d of ['ngon 6', 'star 5', 'ellipse 90', 'ngon 100000000 80', 'ngon 2.5 80', 'circle 1 2']) assert.throws(() => parsePath(d), /needs/, d);
  assert.throws(() => parsePath('M0 0L5 5 # 4'), /path/);
});

test('the number of notes is limited', () => {
  const el = Array.from({ length: 200 }, (_, i) => ({ id: `loop${i}`, t: 'circle', r: 4, x: 50, y: 50, loop: 0.5, k: { 3: { x: 60 } } }));
  assert.ok(scene(el).warnings.join('\n').length < 3000);
});

test('smaller fixes: waiting spin, filled lines, zero, missing sounds, inherited strokes', () => {
  assert.ok(!svg({ t: 'rect', w: 9, h: 9, x: 99, y: 99, at: 2, spin: 30 }, 0).includes('rotate'));
  assert.ok(svg({ t: 'line', pts: [[0, 0], [90, 0]], x: 99, y: 99, fill: '#f00' }, 0).includes('stroke="#f00"'));
  assert.match(svg({ t: 'text', text: '{n}', n: -0.2, x: 99, y: 99 }, 0), />0</);
  assert.throws(() => scene([], { audio: { music: 'calm', sfx: null } }), /audio.sfx must map/);
  assert.deepEqual(scene({ t: 'group', stroke: '#f00', el: [{ t: 'circle', r: 30, x: 99, y: 99, in: 'draw 0 1' }] }).warnings, []);
});

test('text without spaces wraps, and punctuation never starts a line', () => {
  for (const text of ['日本語の文章は、単語の間に空白がありません。だから折り返しが必要です。', 'ภาษาไทยไม่มีช่องว่างระหว่างคำจึงต้องหาที่ตัดบรรทัด']) {
    const lines = wrapText(text, { size: 40, weight: 400, ls: 0, wrap: 300 });
    assert.ok(lines.length > 2);
    assert.equal(lines.join(''), text);
    for (const l of lines) assert.ok(!/^[、。」）]/.test(l), l);
  }
  assert.deepEqual(wrapText('two  spaces stay', { size: 40, weight: 400, ls: 0, wrap: 9000 }), ['two  spaces stay']);
});

test('a scene file saved with a byte order mark is accepted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lve-bom-'));
  try {
    writeFileSync(join(dir, 's.json'), `\uFEFF${JSON.stringify({ dur: 0.2, size: [64, 64], el: [{ t: 'circle', r: 9, x: 30, y: 30 }] })}`);
    execFileSync(process.execPath, [join(import.meta.dirname, '..', 'src', 'cli.js'), 'render', join(dir, 's.json'), '-o', join(dir, 's.mp4')], { stdio: 'pipe', timeout: 30_000 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('placeholder values that cannot be written as text are refused', () => {
  const card = (v) => ({ t: 'group', rep: { x: 90, vals: { $deg: [24, v] } }, el: [{ t: 'text', text: '$deg°', x: 60, y: 90 }] });
  for (const v of [null, {}, { a: 1 }, true]) assert.throws(() => svg(card(v), 0), /rep.vals.\$deg must list text, numbers/, JSON.stringify(v));
  assert.ok(svg(card(0), 0).includes('>0°<'));
});

test('a see-through group with one huge member does not crash the renderer, and looks right', () => {
  for (const size of [[128, 72], [320, 180]]) for (const s of [5, 20, 65, 400]) for (const x of [0.1, 0.5, 0.9]) for (const fx of [{ shadow: '-4 3 2 #0008' }, { o: 0.5 }, { glow: '4' }]) {
    const el = [{ t: 'ellipse', w: 60, h: 20, s, fill: '#00f' }, { t: 'group', x: size[0] * x - size[0] / 2, ...fx, el: [{ t: 'circle', r: 8 }, { t: 'circle', r: 5, x: 9, o: 0.7 }] }];
    draw(svg({ t: 'group', x: size[0] / 2, y: size[1] / 2, o: 0.8, el }, 0, { size }));
  }
  // The same scene with and without the huge member's overhang: the visible part must match.
  const picture = (w) => draw(svg({ t: 'group', x: 160, y: 90, o: 0.5, el: [{ t: 'rect', w, h: 400, fill: '#08f' }, { t: 'circle', r: 30, glow: '6 #f80' }] }, 0)).pixels, a = picture(400), b = picture(9000);
  let worst = 0; for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs(a[i] - b[i]));
  assert.ok(worst <= 2, `differs by ${worst}`);
});
