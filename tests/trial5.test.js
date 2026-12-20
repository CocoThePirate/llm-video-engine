// Gaps found by writing new kinds of scenes from the guide: a timer ring, a subway map, horizontal bars.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from '../src/scene.js';

/** The box of everything lit, on a black background: left, top, right, bottom. */
function lit(el, t) {
  const px = new Resvg(compileScene({ dur: 4, size: [640, 360], bg: '#000', el: [el] }).svgAt(t), { font: { loadSystemFonts: false } }).render().pixels, b = [640, 360, -1, -1];
  for (let i = 0; i < px.length; i += 4) if (px[i] > 128) { const x = (i / 4) % 640, y = Math.floor(i / 2560); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
}
const near = (a, b, by = 1) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${a} should be near ${b}`));

test('a bar placed by its left edge stays there while it grows, scales or changes width', () => {
  const bar = { t: 'rect', left: 100, y: 180, w: 300, h: 40 };
  for (const more of [{}, { px: 50 }, { px: -150 }]) near(lit({ ...bar, ...more }, 0), [100, 160, 399, 199]);
  near(lit({ ...bar, s: 0.5 }, 0), [100, 170, 249, 189]);
  near(lit({ ...bar, k: { 0: { w: 0 }, 2: { w: 300 } } }, 2), [100, 160, 399, 199]);
  for (const more of [{}, { px: 50 }]) for (const t of [0.1, 0.25]) { const b = lit({ ...bar, ...more, in: 'grow 0 0.5' }, t); near([b[0], b[1], b[3]], [100, 160, 199]); assert.ok(b[2] < 395, `${b}`); }
  near(lit({ ...bar, base: 300, in: 'grow 0 0.5' }, 3), [100, 260, 399, 299]);
  near(lit({ ...bar, rep: { y: 60, n: 2, vals: { w: [300, 100] } } }, 0), [100, 160, 399, 259]);
});

test('circles are drawn clockwise from the top, as the guide says', () => {
  near(lit({ t: 'path', d: 'circle 100', x: 320, y: 180, stroke: '#fff', sw: 4, trim: 0.25 }, 0), [319, 77, 422, 180], 3);
});

test('--help prints the usage', () => {
  assert.match(execFileSync(process.execPath, [new URL('../src/cli.js', import.meta.url).pathname.replace(/^\/(?=[A-Z]:)/i, ''), '--help'], { encoding: 'utf8' }), /Usage:/);
});
