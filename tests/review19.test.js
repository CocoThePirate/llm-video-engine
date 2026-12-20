// Faults a review of iter-64 found, each compared with a simpler scene whose result is known.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compileScene, SceneError } from '../src/scene.js';
import { draw } from '../src/raster.js';

const breathe = () => new Promise((r) => setImmediate(r));
const picture = async (el, t = 0, size = [640, 360]) => { const px = draw(compileScene({ dur: 4, size, el: [el] }).svgAt(t)).pixels; await breathe(); return (x, y) => px[(y * size[0] + x) * 4]; };
const places = (el, times, dur = 8) => { const s = compileScene({ dur, size: [1280, 720], el: [el] }); return times.map((t) => Number(/translate\([-\d.]+ ([-\d.]+)\)/.exec(s.svgAt(t))[1])); };
const every = (dur, step = 1 / 60) => Array.from({ length: Math.floor(dur / step) }, (_, i) => i * step);
const fly = { speed: 330, angle: -70, g: 900, floor: 330, bounce: 0.5 };

test('effects around a clip are the same at the frame edge whether its content is long or short', async () => {
  const at = (w, x, more) => picture({ t: 'group', x, y: 180, clip: 'rect 640 360', ...more, el: [{ t: 'rect', w, h: 360, fill: '#fff' }] });
  for (const [x, more] of [[350, { blur: 20 }], [-330, { glow: '30 #fff' }], [-340, { shadow: '0 0 20 #fff' }], [300, { blur: 12, rot: 10 }]]) {
    const [long, short] = [await at(5000, x, more), await at(640, x, more)];
    for (const px of [0, 1, 3, 8, 20, 40, 320, 600, 639]) assert.ok(Math.abs(long(px, 180) - short(px, 180)) <= 4, `${JSON.stringify(more)} at column ${px}: ${long(px, 180)} and ${short(px, 180)}`);
  }
});

test('the edge of a clip stays soft and in its place around long content', async () => {
  const at = (w, x) => picture({ t: 'group', x, y: 180, clip: 'rect 400 300', el: [{ t: 'rect', w, h: 500, fill: '#fff' }] });
  for (const x of [60, 300.5, 310.25]) { const [long, short] = [await at(4000, x), await at(420, x)]; for (let px = 0; px < 640; px++) assert.ok(Math.abs(long(px, 180) - short(px, 180)) <= 2, `x ${x}, column ${px}: ${long(px, 180)} and ${short(px, 180)}`); }
});

test('mistakes in thrown copies are listed like any others', () => {
  const problems = (el) => { try { compileScene({ dur: 2, el: [{ x: 300, y: 300, fly: { speed: 600, floor: 600 }, rep: { n: 3 }, ...el }] }); } catch (e) { assert.ok(e instanceof SceneError, String(e)); return e.message; } return assert.fail('accepted'); };
  assert.match(problems({ t: 'path' }), /el\[0\].*needs "?d/); assert.match(problems({ t: 'use', ref: 'nothing' }), /no def named "nothing"/);
  assert.match(problems({ t: 'circle', r: 9, clip: 'blob 3' }), /el\[0\].*clip/); assert.match(problems({ t: 'line', pts: [1, 2] }), /el\[0\].*pts/);
});

test('a mistake in a shape that changes is listed too', () => {
  const k = { 1: { d: 'circle 50' }, 1.2: { d: 'circle 20' } }; assert.throws(() => compileScene({ dur: 3, el: [{ t: 'path', d: 'x', k }] }), (e) => e instanceof SceneError && /el\[0\].*unknown path command "x"/.test(e.message));
  assert.throws(() => compileScene({ dur: 3, el: [{ t: 'path', d: 'circle 20', k: { ...k, 1: { d: 'x' } } }] }), SceneError);
});

test('every copy with a text of its own that a clip cuts off gets its note', () => {
  const texts = ['A rather long message', 'Second long message', 'Third long message'];
  const { warnings } = compileScene({ dur: 4, el: [{ t: 'group', x: 640, y: 360, clip: 'rect 200 300 20', el: [{ t: 'text', size: 30, y: -80, rep: { y: 80, vals: { text: texts } } }] }] });
  for (const text of texts) assert.equal(warnings.filter((w) => w.includes(`"${text}"`) && /cut off by the "clip"/.test(w)).length, 1, warnings.join('\n'));
});

test('round things land on their curve, at every angle', () => {
  const ball = { t: 'group', x: 150, y: 150, clip: 'circle 40', el: [{ t: 'rect', w: 100, h: 100 }] }, badge = { t: 'rect', w: 80, h: 80, cr: 40, x: 150, y: 150 };
  for (const el of [ball, badge]) {
    assert.ok(Math.abs(places({ ...el, rot: 45, fly }, [7.9])[0] - 290) < 0.5); assert.ok(Math.abs(places({ ...el, rot: 45, fall: { floor: 330, squash: 0 } }, [7.9])[0] - 290) < 0.5);
    const round = places({ t: 'circle', r: 40, x: 150, y: 150, fly }, every(5)); places({ ...el, spin: 200, fly }, every(5)).forEach((y, i) => assert.ok(Math.abs(y - round[i]) < 0.5, `${y} and ${round[i]} in frame ${i}`));
  }
});

test('copies that do not get up to their floor are noted', () => {
  const coins = (speed) => compileScene({ dur: 5, el: [{ t: 'circle', id: 'coin', r: 10, x: 640, y: 650, fly: { speed, angle: -90, spread: 30, floor: 400 }, rep: { n: 12 } }] }).warnings;
  assert.match(coins(800).join(), /\d+ of the 12 copies of "coin" are thrown too slowly to get up to their "floor" at y 400/); assert.deepEqual(coins(1800), []);
});

test('what sways or grows from its base does not go through the floor', () => {
  for (const y of places({ t: 'circle', r: 20, x: 150, y: 150, osc: { y: [20, 0.8] }, fly }, every(7.9))) assert.ok(y < 310.1, String(y));
  const s = compileScene({ dur: 8, el: [{ t: 'rect', w: 60, h: 60, x: 150, base: 230, k: { 0: { s: 0.3 }, 2: { s: 1.4 } }, fly }] }), low = every(7.9).map((t) => { const [, y, k] = /translate\([-\d.]+ ([-\d.]+)\)(?:scale\(([\d.]+))?/.exec(s.svgAt(t)); return Number(y) + 30 * Number(k ?? 1); });
  low.forEach((y, i) => { assert.ok(y < 330.3, `${y} in frame ${i}`); if (i > 1) assert.ok(y - low[i - 1] - Math.max(0, low[i - 1] - low[i - 2]) < 3, `drops in frame ${i}`); }); assert.ok(Math.abs(low.at(-1) - 330) < 0.1);
});

test('a thrown path that changes its shape can have a tail', () => {
  const s = compileScene({ dur: 3, el: [{ t: 'path', x: 300, y: 300, trail: 0.3, k: { 0: { d: 'circle 20' }, 1: { d: 'star 5 30' } }, fly: { speed: 500, floor: 600 } }] }); for (const t of [0.1, 0.5, 1.5]) assert.doesNotMatch(s.svgAt(t), /NaN|undefined/);
});

test('many flipping copies with a floor are ready in reasonable time', () => {
  const began = performance.now(); compileScene({ dur: 5, el: [{ t: 'path', d: 'star 5 20', x: 640, y: 100, spin: 200, osc: { sx: [1, 0.7] }, fly: { speed: 500, spread: 120, floor: 650 }, rep: { n: 500 } }] });
  assert.ok(performance.now() - began < 3000, `${Math.round(performance.now() - began)} ms`); // it was 16000
});
