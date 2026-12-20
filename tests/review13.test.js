import test from 'node:test';
import assert from 'node:assert/strict';
import { compileScene } from '../src/scene.js';

const C = { t: 'circle', r: 20, fill: '#f80' };
const make = (el, more) => compileScene({ dur: 4, el: [].concat(el), ...more }), notes = (el, more) => make(el, more).warnings;
/** Tails as lists of points, drawn half see-through. */
const tails = (el, t, more) => [...make(el, more).svgAt(t).matchAll(/<path d="M([^"]+)Z" fill="([^"]+)" fill-opacity="[\d.]+"/g)].map((m) => ({ fill: m[2], pts: m[1].split('L').map((p) => p.split(' ').map(Number)) }));
const span = ({ pts }, i) => Math.max(...pts.map((p) => p[i])) - Math.min(...pts.map((p) => p[i]));

test('a shaking or resting camera is not blamed for a text past the edge', () => {
  const label = { t: 'text', text: 'Population', size: 48, x: 1230, y: 300 };
  const shake = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i / 10, { x: 640 + (i % 2 ? 6 : -6) }]));
  const bob = { t: 'circle', id: 'dot', r: 5, x: 640, y: 360, osc: { y: [8, 1] } };
  for (const [cam, dur = 4] of [[{ osc: { x: [6, 0.3] } }], [{ k: shake }], [{ k: { 0: { s: 1 }, 4: { s: 1.06 } } }], [{ follow: 'dot' }], [{ k: { 0: { x: 640 }, 2.8: { x: 640 }, 3.2: { x: 600 }, 6: { x: 600 } } }, 6]])
    assert.match(notes([bob, label], { cam, dur }).join(), /^text "Population" runs \d+px past the frame edge; reduce size/, JSON.stringify(cam));
});

test('"comes in again" is said only when a round is repeated, also for an orbit', () => {
  const beat = { ...C, x: 300, y: 300, in: 'fade 0 0.5', k: { 0: { s: 1 }, 1: { s: 1.2 }, 2: { s: 1 } } };
  for (const more of [{ loop: 4 }, { loop: 10 }, { at: 2, loop: 3 }]) assert.deepEqual(notes({ ...beat, ...more }), [], JSON.stringify(more));
  assert.match(notes({ ...beat, loop: 2 }).join(), /comes in again every 2s/);
  assert.match(notes({ ...C, x: 640, y: 360, along: 'circle 200', loop: 2, in: 'fade 0 0.5', k: { 0: { p: 0 }, 2: { p: 1, e: 'lin' } } }).join(), /comes in again every 2s/);
  assert.deepEqual(compileScene({ scenes: [{ dur: 3, el: [{ ...beat, loop: 3 }] }, { dur: 3, el: [C] }] }).warnings.filter((n) => /again/.test(n)), []);
});

test('words scattered together give one note, so others are not pushed out', () => {
  const words = ['Faster', 'Cheaper', 'Simpler', 'Local', 'Private', 'Open', 'Smooth', 'Small'];
  const all = notes([{ t: 'text', size: 60, x: 640, y: 360, rep: { jit: [200, 60], vals: { text: words } } }, { ...C, id: 'logo', x: 3000, y: 300 }]);
  assert.equal(all.length, 2); assert.match(all.join('\n'), /\(and \d+ more pairs scattered with them\) overlap from about/); assert.match(all.join('\n'), /"logo" never appears/);
});

test('a tail shows the whole way, also the part that comes from a group or an entrance', () => {
  const [ball] = tails({ t: 'group', k: { 0: { x: 100 }, 2: { x: 1100, e: 'lin' } }, el: [{ ...C, y: 100, trail: 0.3, fall: { floor: 600 } }] }, 0.5);
  assert.ok(span(ball, 0) > 130, 'slanted, because its group moves sideways');
  assert.equal(tails({ t: 'group', x: 640, y: 360, spin: 180, el: [{ ...C, x: 200, trail: 0.3 }] }, 1).length, 1, 'a planet in a spinning group');
  assert.equal(tails({ ...C, x: 640, y: 360, trail: 0.3, in: 'left 0 0.6' }, 0.3).length, 1); assert.equal(tails({ ...C, x: 640, y: 360, trail: 0.3, in: 'left 0 0.6' }, 2).length, 0);
  const slide = compileScene({ scenes: [{ dur: 2, el: [] }, { dur: 2, in: 'left 0.5', el: [{ ...C, x: 640, y: 360, trail: 0.3 }] }] }).svgAt(1.8); assert.doesNotMatch(slide, /fill-opacity/, 'a scene that slides in leaves no tails');
});

test('the tail of an orbit goes on through the rounds, and ends where something jumps', () => {
  const orbit = { ...C, x: 640, y: 360, along: 'circle 200', trail: 0.5, loop: 2, k: { 0: { p: 0 }, 2: { p: 1, e: 'lin' } } }, long = (t) => { const [a] = tails(orbit, t); return a ? Math.hypot(span(a, 0), span(a, 1)) : 0; };
  for (const t of [1.99, 2, 2.02, 2.3]) assert.ok(long(t) > 250, `${t}s: ${long(t)}`);
  assert.deepEqual(tails({ ...C, y: 360, trail: 0.3, k: { 0: { x: 200 }, 1: { x: 1000, e: 'hold' } } }, 1.05), []);
  const rain = { ...C, x: 300, trail: 0.3, loop: 1, k: { 0: { y: 0 }, 1: { y: 700, e: 'lin' } } }; // each round starts at the top
  for (const t of [1.02, 1.1, 1.2]) { const [drop] = tails(rain, t); assert.ok(drop && span(drop, 1) < (t - 1) * 700 + 25, `${t}s`); }
});

test('sparks under way when their scene opens have tails from its first frame', () => {
  const lava = { ...C, x: 640, y: 300, loop: 1.7, trail: 0.15, fly: { speed: 820, spread: 50 }, rep: { n: 60, jit: [40, 0, 1.7] } }, count = (s, t) => (s.svgAt(t).match(/fill-opacity/g) ?? []).length;
  const alone = make(lava), later = compileScene({ scenes: [{ dur: 4, el: [] }, { dur: 4, in: 'cut', el: [lava] }] });
  for (const t of [0, 0.05, 0.1, 1]) { assert.ok(count(alone, t) > 50, `${t}s: ${count(alone, t)}`); assert.ok(count(later, 4 + t) > 50, `scene at ${t}s: ${count(later, 4 + t)}`); }
});

test('width and colour of tails', () => {
  const fly = { speed: 400, angle: 0, g: 0, trail: 0.3 }, high = (el) => Math.round(span(tails({ x: 100, y: 360, fly, ...el }, 1)[0], 1));
  assert.equal(high({ t: 'path', d: 'M-20 0H20', stroke: '#f80', sw: 10 }), 10);
  assert.equal(high({ t: 'group', el: [{ t: 'line', pts: [[-20, 0], [20, 0]], stroke: '#f80', sw: 8 }] }), 8);
  assert.equal(Math.round(span(tails({ t: 'group', sw: 20, el: [{ t: 'line', x: 100, y: 360, pts: [[-20, 0], [20, 0]], stroke: '#f80', fly }] }, 1)[0], 1)), 20);
  const rocket = { t: 'group', x: 100, y: 360, fly, el: [{ t: 'circle', r: 5, fill: '#fff' }, { t: 'rect', w: 90, h: 40, fill: '#e63946' }] };
  assert.equal(tails(rocket, 1)[0].fill, '#e63946', 'the colour of its largest part'); assert.equal(tails({ ...rocket, fill: '#00ff00' }, 1)[0].fill, '#00ff00');
  for (const fill of ['lin 0 none #f80', 'rad none #f80', 'lin 0 #f800 #f80']) assert.equal(tails({ ...C, fill, x: 100, y: 360, fly }, 1)[0].fill, '#f80', fill);
});

test('never appears: the reason is given inside scenes and for copies', () => {
  assert.match(compileScene({ scenes: [{ dur: 4, el: [{ ...C, id: 'd', at: 3, in: 'fade 3 0.4' }] }, { dur: 4, el: [] }] }).warnings.join(), /"d" never appears.*only come at 6s/);
  assert.match(notes({ ...C, x: 99, y: 99, at: 4, in: 'fade 4 0.4', rep: { n: 2 } }, { dur: 6 }).join(), /only come at 8s/);
  assert.deepEqual(notes({ t: 'line', pts: [[0, 0], [300, 0]], x: 99, y: 99, stroke: '#fff', in: 'draw 0 1', k: { 3: { trim: 1 } } }), [], 'draw already begins at 0');
});
