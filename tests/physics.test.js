import test from 'node:test';
import assert from 'node:assert/strict';
import { planFall, parseFall } from '../src/physics.js';
import { compileScene } from '../src/scene.js';

const plan = planFall(parseFall({ floor: 600 }, 'x', []), 100);
const samples = Array.from({ length: 2400 }, (_, i) => plan(i / 400));

test('falls under gravity, never sinks through the floor, then rests', () => {
  assert.equal(plan(0).bottom, 100);
  assert.ok(Math.abs(plan(0.3).bottom - (100 + 0.5 * 2400 * 0.09)) < 1e-6);
  for (const s of samples) assert.ok(s.bottom <= 600);
  assert.deepEqual(plan(20), { bottom: 600, sx: 1, sy: 1 });
});

test('squashes only while touching the floor, and moves without jumps', () => {
  for (const s of samples) if (s.bottom < 599) assert.ok(s.sy >= 1, 'squashed in mid-air');
  assert.ok(Math.min(...samples.map((s) => s.sy)) < 0.75);
  for (let i = 1; i < samples.length; i++) {
    assert.ok(Math.abs(samples[i].bottom - samples[i - 1].bottom) < 5, `position jump at ${i / 400}s`);
    assert.ok(Math.abs(samples[i].sy - samples[i - 1].sy) < 0.06, `shape jump at ${i / 400}s`);
  }
});

test('each bounce is lower than the last', () => {
  const peaks = [];
  for (let i = 1; i < samples.length - 1; i++) if (samples[i].bottom < samples[i - 1].bottom && samples[i].bottom <= samples[i + 1].bottom && samples[i].bottom < 599) peaks.push(samples[i].bottom);
  assert.ok(peaks.length >= 3);
  for (let i = 1; i < peaks.length; i++) assert.ok(peaks[i] > peaks[i - 1]);
});

test('bad fall settings are explained', () => {
  const make = (extra) => () => compileScene({ dur: 1, el: [{ t: 'circle', r: 5, ...extra }] });
  assert.throws(make({ fall: {} }), /needs floor/);
  assert.throws(make({ fall: { floor: 5, bounce: 1 } }), /bounce 0 to <1/);
  assert.throws(make({ fall: { floor: 5 }, k: { 1: { y: 3 } } }), /not both/);
});

test('thrown copies in groups: hidden before the group starts, no support for a falling one, another burst for each copy', () => {
  const compile = (el, dur = 6) => compileScene({ dur, el: [el] }), count = (el, t) => (compile(el).svgAt(t).match(/<circle/g) ?? []).length;
  const lava = { t: 'circle', r: 10, x: 640, y: 330, loop: 1.6, fly: { speed: 750, spread: 50 }, rep: { n: 40, jit: [20, 0, 1.6] } };
  assert.deepEqual([0, 1, 1.99, 2.01].map((t) => count({ t: 'group', at: 2, el: [lava] }, t)), [0, 0, 0, 40]); assert.equal(count(lava, 0), 40);
  assert.equal(count({ t: 'group', at: 2, el: [{ t: 'circle', r: 9, loop: 1, k: { 0.5: { x: 40 } } }] }, 1), 1, 'a lamp that blinks on a waiting car stays');
  // A crate that throws up dust as it lands stands on the floor, not on the dust.
  const crate = (more) => ({ t: 'group', x: 640, y: 100, fall: { floor: 600, bounce: 0, squash: 0 }, el: [{ t: 'rect', w: 100, h: 100 }, ...more] }), dust = { t: 'circle', r: 10, y: 50, at: 0.65, fly: { speed: 300, spread: 160 }, rep: { n: 20, jit: [30, 30] } };
  const height = (more) => compile(crate(more)).svgAt(5).match(/translate\(640 ([\d.]+)\)/)[1];
  assert.equal(height([]), '550'); for (const d of [dust, { ...dust, at: 0, y: 80 }]) assert.equal(height([d]), '550');
  const burst = { t: 'circle', r: 4, fly: { speed: 300, spread: 360 }, rep: { n: 12 } }, spots = (el, t = 0.3) => [...compile(el).svgAt(t).matchAll(/translate\(([-\d.]+) ([-\d.]+)\)(?=[^<]*><circle)/g)].map((m) => m.slice(1).join());
  assert.equal(new Set(spots({ t: 'group', x: 300, y: 300, el: [burst], rep: { n: 3 } })).size, 36);
  assert.equal(new Set(spots({ t: 'group', x: 640, y: 360, el: [{ ...burst, rep: undefined }], rep: { n: 5 } })).size, 5);
  assert.equal(new Set(spots({ t: 'group', el: [{ t: 'circle', r: 4, fly: { speed: 300, angle: -60 } }], x: 300, y: 300, rep: { n: 3, x: 200 } })).size, 1, 'without spread every player throws the same way');
  const grid = compile({ t: 'group', rep: { n: 3, y: 150 }, el: [{ t: 'group', x: 200, y: 200, rep: { n: 3, x: 300 }, el: [{ ...burst, rep: { n: 6 } }] }] }).svgAt(0.2), each = [...grid.matchAll(/translate\(([-\d.]+) ([-\d.]+)\)(?=[^<]*><circle)/g)].map((m) => m.slice(1).join());
  assert.equal(new Set(each).size, 54, 'nine different bursts'); const began = performance.now();
  assert.throws(() => compile({ t: 'group', rep: { n: 200 }, el: [{ t: 'group', rep: { n: 200 }, el: [{ ...burst, rep: { n: 200 } }] }] }), /shapes, above the limit/); assert.ok(performance.now() - began < 1000);
  // Symbols thrown from one point lie over each other at first. Labels that do are still reported.
  const hearts = { t: 'text', text: 'x', size: 40, x: 640, y: 500, rep: { n: 12, vals: { text: ['★', '♥', '●'] } } };
  assert.deepEqual(compile({ ...hearts, fly: { speed: 900, spread: 70 } }).warnings, []); assert.match(compile(hearts).warnings.join(), /overlap/);
});

test('a trail follows what is thrown, from its start until it has left the picture', () => {
  const at = (more, t, fly) => compileScene({ dur: 6, el: [{ t: 'circle', r: 10, x: 640, y: 600, fill: '#f80', fly: { speed: 500, angle: 0, g: 0, ...fly }, ...more }] }).svgAt(t);
  const tail = (svg) => [...svg.matchAll(/<path d="M([^"]+)Z" fill="#f80" fill-opacity="([\d.]+)"/g)].map((m) => ({ x: m[1].split('L').map((p) => Number(p.split(' ')[0])), y: m[1].split('L').map((p) => Number(p.split(' ')[1])), o: Number(m[2]) }));
  assert.deepEqual(tail(at({}, 1)), []); assert.deepEqual(tail(at({}, 0, { trail: 0.2 })), [], 'nothing behind it yet');
  const [t1] = tail(at({}, 1, { trail: 0.2 })); assert.ok(Math.abs(Math.max(...t1.x) - 1140) < 0.01 && Math.abs(Math.min(...t1.x) - 1040) < 0.01 && Math.max(...t1.y) === 610 && Math.min(...t1.y) === 590 && t1.o === 0.5);
  const [t2] = tail(at({}, 0.1, { trail: 0.2 })); assert.ok(Math.abs(Math.min(...t2.x) - 640) < 0.01, 'not longer than the way so far');
  assert.equal(tail(at({}, 1.4, { trail: 0.3 })).length, 1, 'the head has left the picture, the tail has not'); assert.equal(tail(at({}, 2, { trail: 0.3 })).length, 0);
  assert.ok(tail(at({ out: 'fade 0.8 0.4' }, 1, { trail: 0.2 }))[0].o < 0.4); assert.deepEqual(tail(at({ out: 'fade 0.5 0.2' }, 1, { trail: 0.2 })), []);
  assert.deepEqual(tail(at({ at: 2, rep: { n: 5 } }, 1.9, { trail: 0.2 })), []); assert.equal(tail(at({ at: 2, rep: { n: 5 } }, 2.4, { trail: 0.2, spread: 360 })).length, 5);
  // Every kind of element can have one, also a group and a hollow line, in a camera view and inside a glowing group.
  for (const el of [{ t: 'text', text: 'x' }, { t: 'line', pts: [[0, 0], [20, 0]], stroke: '#0f0' }, { t: 'path', d: 'star 5 20 9', fill: 'lin 90 #f00 #00f' }, { t: 'group', el: [{ t: 'rect', w: 9, h: 9 }] }]) {
    const svg = compileScene({ dur: 3, cam: { x: 700, s: 1.2 }, el: [{ t: 'group', glow: '10 #fff', o: 0.8, el: [{ x: 500, y: 300, ...el, fly: { speed: 300, trail: 0.2 } }] }] }).svgAt(0.5); assert.match(svg, /Z" fill="#[0-9a-f]+" fill-opacity="0\.5"/, el.t); assert.doesNotMatch(svg, /NaN|undefined/);
  }
  // Beside fly or inside it, and on anything else that moves: by keys, along a path, falling.
  assert.equal(at({ trail: 0.2 }, 1), at({}, 1, { trail: 0.2 }));
  const moving = (el, t) => compileScene({ dur: 6, el: [{ t: 'circle', r: 10, fill: '#f80', trail: 0.5, ...el }] }).svgAt(t), xs = (svg) => tail(svg).map(({ x }) => [Math.min(...x), Math.max(...x)].map(Math.round));
  assert.deepEqual(xs(moving({ y: 300, k: { 0: { x: 100 }, 2: { x: 900, e: 'lin' } } }, 1)), [[300, 500]]);
  assert.deepEqual(xs(moving({ y: 300, k: { 0: { x: 100 }, 2: { x: 900, e: 'lin' } } }, 2.25)), [[800, 900]], 'it catches up once the element stands');
  assert.deepEqual(xs(moving({ y: 300, k: { 0: { x: 100 }, 2: { x: 900, e: 'lin' } } }, 4)), []); assert.deepEqual(xs(moving({ x: 300, y: 300, spin: 90 }, 1)), [], 'nothing behind what stands still');
  assert.deepEqual(xs(moving({ y: 300, at: 1, k: { 0: { x: 100 }, 2: { x: 900, e: 'lin' } } }, 0.9)), []);
  assert.equal(xs(moving({ x: 400, y: 100, fall: { floor: 600 } }, 0.4)).length, 1); assert.equal(xs(moving({ along: 'M100 100H900', k: { 0: { p: 0 }, 2: { p: 1 } } }, 1)).length, 1);
  assert.deepEqual(tail(compileScene({ dur: 3, el: [{ t: 'line', pts: [[0, 0], [-200, 100]], stroke: '#f80', sw: 6, trail: 0.2, y: 300, k: { 0: { x: 300 }, 2: { x: 900, e: 'lin' } } }] }).svgAt(1)).map(({ y }) => Math.max(...y) - Math.min(...y)), [6], 'as thick as the line, not as its box');
  const plane = tail(compileScene({ dur: 3, el: [{ t: 'line', closed: true, pts: [[100, 0], [-100, -70], [-100, 70]], fill: '#f80', sw: 3, trail: 0.2, y: 300, k: { 0: { x: 300 }, 2: { x: 900, e: 'lin' } } }] }).svgAt(1)); assert.equal(Math.max(...plane[0].y) - Math.min(...plane[0].y), 70, 'a closed and filled line is a shape, half as wide in its middle as its box');
  // It starts at the middle of what is drawn, wherever the element's own origin is.
  const start = (el) => { const [q] = tail(compileScene({ dur: 3, el: [{ fill: '#f80', trail: 0.2, fly: { speed: 500, angle: 0, g: 0 }, ...el }] }).svgAt(0.6)); return [Math.max(...q.x), (Math.max(...q.y) + Math.min(...q.y)) / 2].map(Math.round); };
  assert.deepEqual(start({ t: 'group', el: [{ t: 'circle', r: 20, x: 100, y: 300 }] }), [400, 300]); assert.deepEqual(start({ t: 'path', d: 'M80 280H120V320H80Z' }), [400, 300]);
  assert.deepEqual(start({ t: 'rect', w: 100, h: 100, py: 50, x: 100, y: 300 }), [400, 300]); assert.ok(start({ t: 'text', text: 'comet', anchor: 'l', x: 100, y: 300 })[0] > 440);
  for (const k of [{ 0: { s: 1 }, 0.8: { s: 0 } }, { 0: { r: 10 }, 0.8: { r: 0 } }]) assert.deepEqual([0.5, 1].map((t) => tail(at({ k, rep: { n: 7 } }, t, { trail: 0.3, spread: 360, speed: 200 })).length), [7, 0], 'nothing is left of sparks that have shrunk away');
  for (const trail of [-1, 3, 'long']) assert.throws(() => at({ trail }, 0), /trail is the length|must be a number/);
  for (const trail of [-1, 3, 'long']) assert.throws(() => at({}, 0, { trail }), /trail is the length|needs numbers/);
});

test('thrown things land on a floor, bounce and stay there', () => {
  const coin = { t: 'circle', r: 10, x: 640, y: 400, fly: { speed: 500, spread: 60, floor: 600 } }, svg = (el, t) => compileScene({ dur: 12, el: [el] }).svgAt(t);
  const spots = (el, t) => [...svg(el, t).matchAll(/translate\(([-\d.]+) ([-\d.]+)\)/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const pile = { ...coin, rep: { n: 30, jit: [40, 80, 0.5] } }, world = (t) => compileScene({ dur: 12, el: [pile] }).svgAt(t);
  // One coin: never below the line, lands, comes up again, then rests with its underside on it.
  const way = Array.from({ length: 300 }, (_, i) => spots(coin, i / 60)[0][1]); assert.ok(Math.max(...way) <= 590.01); assert.equal(way.at(-1), 590);
  const first = way.findIndex((y, i) => i > 5 && y > 575); assert.ok(way.slice(first).some((y) => y < 570), 'it bounces'); assert.equal(spots(coin, 8)[0][0], spots(coin, 11)[0][0]);
  assert.equal(spots({ ...coin, fly: { ...coin.fly, bounce: 0 } }, 2.5)[0][1], 590);
  for (let i = 1; i < way.length; i++) assert.ok(Math.abs(way[i] - way[i - 1]) < 20, 'no jumps');
  const heights = (t) => [...world(t).matchAll(/translate\(([-\d.]+) ([-\d.]+)\)/g)].map((m) => Number(m[2]));
  assert.ok(heights(10).length >= 30); const sums = (t) => { const h = heights(t); return h.length === 60 ? Array.from({ length: 30 }, (_, i) => Math.round(h[2 * i] + h[2 * i + 1])) : h.map(Math.round); };
  assert.deepEqual([...new Set(sums(10))], [590], 'copies that start at other heights share the floor');
  // A die stops on one of its sides, and a growing one stands on the floor with its final size.
  const die = { t: 'rect', w: 40, h: 40, x: 300, y: 300, spin: 400, fly: { speed: 500, angle: -70, floor: 600 } }; const turned = Number(/rotate\(([-\d.]+)\)/.exec(svg(die, 9))?.[1] ?? 0); assert.equal(turned % 90, 0); assert.ok(turned > 360); assert.equal(spots(die, 9)[0][1], 580);
  assert.equal(spots({ t: 'group', x: 300, y: 300, fly: coin.fly, el: [{ t: 'rect', w: 40, h: 100 }] }, 9)[0][1], 550);
  for (const [fly, why] of [[{ floor: 'low' }, /needs floor/], [{ floor: 600, g: 0 }, /g > 0/], [{ floor: 600, bounce: 1 }, /bounce 0 to <1/], [{ bounce: 0.5 }, /needs floor/]]) assert.throws(() => svg({ ...coin, fly }, 0), why);
  assert.throws(() => svg({ ...coin, k: { 1: { y: 3 } } }, 0), /fly with a floor or keyed y/);
  assert.doesNotMatch(svg({ ...coin, y: 700, fly: { speed: 0, floor: 600 } }, 5), /NaN/);
});

test('thrown things of any shape touch the floor at every bounce and do not step', () => {
  const FLOOR = 600, RATE = 120, spots = (svg) => [...svg.matchAll(/(?:<g transform="translate\([-\d.]+ ([-\d.]+)\)"[^>]*>)?<g transform="translate\(([-\d.]+) ([-\d.]+)\)(?:rotate\(([-\d.]+)\))?(?:scale\(([-\d.]+) [-\d.]+\))?"[^>]*><rect/g)];
  const follow = (el, what, dur = 8) => {
    const s = compileScene({ dur, size: [3840, 1080], el: [{ t: 'rect', x: 1500, y: 300, ...el }] }), ways = [];
    for (let f = 0; f < (dur - 0.1) * RATE; f++) spots(s.svgAt(f / RATE)).forEach((m, i) => { const a = (Number(m[4] ?? 0) * Math.PI) / 180, y = Number(m[3]) + Number(m[1] ?? 0); (ways[i] ??= []).push([y, y + ((el.w * Math.abs(Math.sin(a)) + el.h * Math.abs(Math.cos(a))) / 2) * Number(m[5] ?? 1), Number(m[4] ?? 0)]); });
    assert.ok(ways.length, what);
    for (const q of ways) {
      assert.ok(Math.max(...q.map((r) => r[1])) < FLOOR + 0.6, `${what} sinks`); assert.ok(Math.abs(q.at(-1)[1] - FLOOR) < 0.1, `${what} rests at ${q.at(-1)[1]}`);
      for (let i = 2; i < q.length; i++) {
        const before = q[i - 1][0] - q[i - 2][0], now = q[i][0] - q[i - 1][0]; assert.ok(now - Math.max(0, before) < 2, `${what} drops by ${now} in one step`);
        if (before > 0.8 && now < -0.8) assert.ok(FLOOR - Math.max(q[i - 2][1], q[i - 1][1], q[i][1]) < 8, `${what} bounces in the air`);
      }
    }
    return ways.map((q) => q.at(-1));
  };
  const fly = { speed: 600, angle: -70, floor: FLOOR, bounce: 0.4 };
  for (const [w, h, spin] of [[120, 30, 360], [30, 120, 200], [300, 20, 45], [100, 50, -500]]) { const [[, , rot]] = follow({ w, h, spin, rot: 15, fly }, `${w}x${h} spin ${spin}`); assert.equal(((rot % 180) + 180) % 180, w > h ? 0 : 90, 'it ends on a long side'); }
  follow({ w: 100, h: 50, spin: 300, fly: { ...fly, spread: 60 }, rep: { n: 12, jit: [0, 30] } }, 'copies'); follow({ w: 120, h: 12, turn: true, fly: { ...fly, spread: 60 }, rep: { n: 8 } }, 'copies that point where they fly');
  follow({ w: 60, h: 60, k: { 0: { s: 0.2 }, 4: { s: 1.5 } }, fly }, 'one that grows');
});

test('thrown things can land on something higher, and a throw that is too weak gets a note', () => {
  const scene = (el) => compileScene({ dur: 8, el: [{ t: 'circle', id: 'ball', r: 10, x: 300, y: 650, fill: '#fff', ...el }] }), y = (s, t) => Number(/translate\([-\d.]+ ([-\d.]+)\)/.exec(s.svgAt(t))[1]);
  const shelf = scene({ fly: { speed: 900, angle: -70, floor: 400 } }); assert.deepEqual([y(shelf, 0), y(shelf, 7.9)], [650, 390]); assert.ok(y(shelf, 0.1) > 560); assert.deepEqual(shelf.warnings, []);
  const weak = scene({ fly: { speed: 200, angle: -70, floor: 400 } }); assert.match(weak.warnings.join(), /"ball" is thrown too slowly to get up to its "floor" at y 400/); assert.equal(y(weak, 0), 650);
  assert.equal(y(scene({ y: 598, fly: { speed: 100, angle: 0, floor: 600 } }), 5), 590, 'what touches the floor at the start stands on it');
  const turned = (text) => /translate\([-\d.]+ ([-\d.]+)\)/.exec(compileScene({ dur: 9, el: [{ t: 'text', text, n: 1234567, size: 60, rot: 90, x: 300, y: 300, fly: { speed: 100, floor: 600 } }] }).svgAt(8))[1]; assert.equal(turned('{n}'), turned('1,234,567'));
  assert.match(compileScene({ dur: 4, el: [{ t: 'circle', id: 'a', r: 20, x: 300, y: 300, in: 'fade 4.5', rep: { n: 3, jit: [50, 0, 1] } }] }).warnings.join(), /"a" never appears; check its position, opacity and times/);
});

test('thrown things fly in an arc, each copy its own way', () => {
  const at = (el, t, dur = 6) => compileScene({ dur, el: [el] }).svgAt(t), dot = { t: 'circle', r: 5 }, rad = Math.PI / 180;
  const place = (t, { speed = 700, angle = -90, g = 900 } = {}) => ({ x: 640 + speed * Math.cos(angle * rad) * t, y: 600 + speed * Math.sin(angle * rad) * t + (g * t * t) / 2 });
  for (const fly of [{}, { speed: 500, angle: -60 }, { speed: 900, angle: 200, g: 0 }]) for (const t of [0, 0.4, 1.1]) {
    assert.equal(at({ ...dot, x: 640, y: 600, fly }, t), at({ ...dot, ...place(t, fly) }, t));
    // Inside a group with a glow, the area that is drawn has to follow it.
    const glowing = (el) => ({ t: 'group', glow: '20 #f80', o: 0.8, el: [el] });
    assert.equal(at(glowing({ ...dot, x: 640, y: 600, fly }), t), at(glowing({ ...dot, ...place(t, fly) }), t));
  }
  assert.equal(at({ ...dot, x: 640, y: 600, fly: {}, at: 1, loop: 2 }, 3.5), at({ ...dot, ...place(0.5) }, 0)); // delayed, then again from the start
  const spots = (el, t) => [...at(el, t).matchAll(/translate\(([-\d.]+) ([-\d.]+)\)(?=[^<]*><circle)/g)].map((m) => [Number(m[1]) - 640, Number(m[2]) - 600]);
  const burst = { ...dot, x: 640, y: 600, fly: { speed: 400, spread: 90, g: 0 }, rep: { n: 60 } }, there = spots(burst, 1), angles = there.map(([x, y]) => Math.atan2(y, x) / rad), far = there.map(([x, y]) => Math.hypot(x, y));
  assert.equal(new Set(there.map(String)).size, 60); assert.deepEqual(there, spots(burst, 1));
  assert.ok(Math.min(...angles) >= -135.01 && Math.min(...angles) < -125 && Math.max(...angles) <= -44.99 && Math.max(...angles) > -55, 'the whole spread is used, and no more');
  assert.ok(Math.min(...far) >= 219 && Math.max(...far) <= 400.01 && Math.max(...far) - Math.min(...far) > 100);
  // Sparks are not there before the bang, also when each has a delay of its own; a single ball waits in view.
  const count = (el, t) => (at(el, t).match(/<circle/g) ?? []).length, sparks = { ...burst, at: 2 };
  assert.deepEqual([0, 1.9, 2, 2.2].map((t) => count(sparks, t)), [0, 0, 60, 60]); assert.equal(count({ ...dot, x: 640, y: 600, fly: {}, at: 2 }, 1), 1);
  const late = [0.1, 0.5, 1.2].map((t) => count({ ...burst, rep: { n: 60, jit: [0, 0, 1] } }, t)); assert.ok(late[0] < 20 && late[1] > 15 && late[1] < 50 && late[2] === 60, String(late));
  assert.match(at({ t: 'rect', w: 30, h: 4, turn: true, fly: { angle: 0, g: 700 } }, 1), /rotate\(45\)/);
  assert.doesNotMatch(at({ ...dot, x: 640, y: 600, fly: { speed: 20000, g: 20000 } }, 299, 300), /NaN|\d{7}/);
  assert.deepEqual(compileScene({ dur: 290, el: [{ ...dot, at: 201.7, x: 640, y: 760, fly: { speed: 900 } }] }).warnings, []);
  for (const [el, why] of [[{ fly: 5 }, /must be an object/], [{ fly: { power: 3 } }, /unknown property "power"/], [{ fly: { speed: 'fast' } }, /needs numbers/], [{ fly: {}, fall: { floor: 600 } }, /only one of/]]) assert.throws(() => at({ ...dot, ...el }, 0), why);
});
