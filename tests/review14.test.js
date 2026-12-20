import test from 'node:test';
import assert from 'node:assert/strict';
import { compileScene } from '../src/scene.js';

const C = { t: 'circle', r: 20, fill: '#f80' }, orbit = (seconds) => ({ loop: seconds, k: { 0: { p: 0 }, [seconds]: { p: 1, e: 'lin' } } });
const make = (el, more) => compileScene({ dur: 4, el: [].concat(el), ...more }), notes = (el, more) => make(el, more).warnings;
const tails = (svg) => [...svg.matchAll(/<path d="M([^"]+)Z" fill="([^"]+)" fill-opacity="[\d.]+"/g)].map((m) => { const p = m[1].split('L').map((q) => q.split(' ').map(Number)), n = p.length - 1; // 8 points along each side, the tip between them
  const way = Array.from({ length: 8 }, (_, i) => [(p[i][0] + p[n - i][0]) / 2, (p[i][1] + p[n - i][1]) / 2]).concat([p[8]]); return { fill: m[2], wide: Math.hypot(p[0][0] - p[n][0], p[0][1] - p[n][1]), long: way.slice(1).reduce((sum, q, i) => sum + Math.hypot(q[0] - way[i][0], q[1] - way[i][1]), 0) }; });
const first = (scene, t) => tails(scene.svgAt(t))[0]?.long ?? 0;

test('rain that already falls when a scene opens has its tails at once', () => {
  const rain = { t: 'circle', r: 5, x: 640, fill: '#f80', trail: 0.3, loop: 0.8, k: { 0: { y: 100 }, 0.8: { y: 600, e: 'lin' } }, rep: { n: 40, jit: [500, 0, 0.8] } }, count = (s, t) => tails(s.svgAt(t)).length;
  const alone = make(rain), later = compileScene({ scenes: [{ dur: 2, el: [] }, { dur: 3, in: 'cut', el: [rain] }] }), group = make({ t: 'group', at: 1, el: [rain] });
  for (const t of [0, 0.02, 0.1, 0.5]) for (const [s, start] of [[alone, 0], [later, 2], [group, 1]]) assert.ok(count(s, start + t) > 30, `${t}s: ${count(s, start + t)}`);
  assert.ok(first(alone, 0) > 5);
});

test('a tail on a child goes on when its group begins another round', () => {
  const group = make({ t: 'group', x: 640, y: 360, along: 'circle 200', ...orbit(2), el: [{ ...C, trail: 0.4 }] }, { dur: 9 });
  for (const t of [0, 1.99, 2, 2.02, 2.1, 4.01]) assert.ok(Math.abs(first(group, t) - 250) < 5, `${t}s: ${first(group, t)}`);
  const moon = make({ t: 'group', x: 640, y: 360, along: 'circle 200', ...orbit(4), el: [{ ...C, along: 'circle 60', trail: 0.4, ...orbit(1) }] }, { dur: 9 });
  for (const t of [3.9, 4, 4.05]) assert.ok(first(moon, t) > 100, `moon ${t}s: ${first(moon, t)}`);
});

test('tails never jump from one frame to the next, except where the thing itself does', () => {
  const dot = { ...C, r: 10, y: 300, k: { 0: { x: 100 }, 4: { x: 900, e: 'lin' } } }, cases = [];
  for (const name of ['left', 'right', 'rise', 'drop', 'fade', 'pop', 'zoom', 'spin']) for (const trail of [0.3, 0.8]) cases.push([`${name} ${trail}`, { t: 'group', in: `${name} 1 0.5`, el: [{ ...dot, trail }] }]);
  for (const trail of [0.5, 1, 2]) for (const e of ['lin', 'in']) cases.push([`loop, trail ${trail} ${e}`, { ...C, x: 300, trail, loop: 0.8, k: { 0: { y: 50 }, 0.8: { y: 650, e } } }]);
  cases.push(['starts and stops', { ...C, y: 300, trail: 0.5, k: { 1: { x: 100 }, 2: { x: 900 } } }]);
  for (const [name, el] of cases) {
    const s = make(el), all = Array.from({ length: 240 }, (_, i) => first(s, i / 60));
    // Within a round a tail may only grow or shrink steadily: one frame that differs from both neighbours by much is a flicker.
    for (let i = 1; i < 239; i++) { const [a, b, c] = [all[i - 1], all[i], all[i + 1]]; assert.ok(!(Math.min(b - a, b - c) > 25 || Math.min(a - b, c - b) > 25), `${name} at ${(i / 60).toFixed(3)}s: ${a | 0} ${b | 0} ${c | 0}`); assert.ok(b < 1300, `${name}: ${b}`); }
  }
});

test('a tail comes to a point also when the thing has just set off', () => {
  const s = make({ ...C, y: 300, trail: 1, k: { 1: { x: 100 }, 2: { x: 900, e: 'lin' } } }), pts = /<path d="M([^"]+)Z" fill="#f80"/.exec(s.svgAt(1.5))[1].split('L').map((p) => p.split(' ').map(Number));
  const last = pts.filter(([x]) => x < 200).map(([, y]) => y); assert.ok(Math.max(...last) - Math.min(...last) < 12, `${Math.max(...last) - Math.min(...last)} px wide near its end`);
});

test('the colour and width of a group tail come from what is seen of it', () => {
  const go = { trail: 0.3, k: { 0: { x: 100 }, 4: { x: 1100, e: 'lin' } } }, tail = (el, t = 1) => tails(make({ t: 'group', y: 300, ...go, el }).svgAt(t))[0];
  const fin = { t: 'circle', r: 12, fill: '#e63946' }, big = { t: 'rect', w: 120, h: 40 };
  assert.equal(tail([fin, big]).fill, '#fff', 'white is the default'); assert.equal(tail([fin, { ...big, fill: '#0000ff', o: 0 }]).fill, '#e63946'); assert.equal(tail([fin, { ...big, fill: '#0000ff', o: 0.1 }]).fill, '#e63946');
  assert.equal(tail([fin, { ...big, fill: '#0000ff', in: 'pop 2' }]).fill, '#e63946'); assert.equal(tail([{ ...big, k: { 0: { fill: '#ff0000' }, 0.5: { fill: '#0000ff' } } }]).fill, '#0000ff');
  const icon = [{ t: 'group', s: 0.1, el: [{ t: 'circle', r: 200, fill: '#f80' }, { t: 'line', pts: [[0, 0], [150, 0]], sw: 60, stroke: '#fff' }] }];
  assert.ok(Math.abs(tail(icon).wide - 20) < 1, `${tail(icon).wide}`); assert.ok(tail([{ ...C, stroke: 'none', sw: 200 }]).wide < 41);
});

test('who is to blame for a cut-off text: copies count once, and a camera that travels with it is not', () => {
  const shop = { t: 'text', text: 'Shop', size: 60, x: 40, y: 60 }, cam = { k: { 0: { x: 640 }, 3: { x: 900, e: 'lin' } } };
  for (const n of [1, 3, 6, 12]) assert.match(notes({ ...shop, rep: { n, y: 50 } }, { cam, dur: 3 }).join(), /the camera is moving past/, `${n} copies`);
  const bus = { t: 'group', id: 'bus', y: 360, k: { 0: { x: 0 }, 4: { x: 3000, e: 'lin' } }, el: [{ t: 'rect', w: 200, h: 80 }, { t: 'text', text: 'To the beach', size: 60, x: 560, y: -100 }] };
  assert.match(notes(bus, { cam: { follow: 'bus' } }).join(), /runs \d+px past the frame edge; reduce size/);
});

test('notes about entrances count the delay of the group around an element', () => {
  const beat = { ...C, loop: 2, in: 'fade 0 0.5', k: { 0: { s: 1 }, 1: { s: 1.2 }, 2: { s: 1 } } }, late = { ...C, id: 'late', in: 'fade 3 0.4' }, group = (at, el, more) => ({ t: 'group', at, x: 300, y: 300, el: [{ t: 'rect', w: 90, h: 9 }, el], ...more });
  assert.deepEqual(notes(group(6, beat), { dur: 8 }), []); assert.match(notes(group(3, beat), { dur: 8 }).join(), /comes in again every 2s/);
  assert.deepEqual(notes(group(2, late)), ['"late" never appears; its "in" counts from the "at" of the group around it, so it would only come at 5s']);
  assert.match(notes(group(1, { ...late, at: 1 }, { el: [{ t: 'rect', w: 90, h: 9 }, group(1, { ...late, at: 1 })] })).join(), /from its "at", so it would only come at 6s/);
  const second = (el, dur = 4) => compileScene({ scenes: [{ dur: 5, el: [] }, { dur, el: [el] }] }).warnings.join();
  assert.equal(second(group(1, { ...late, in: 'fade 2 0.4' })), ''); assert.match(second(group(2, late)), /only come at 5s/); assert.match(second({ ...late, x: 99, y: 99, in: 'fade 9' }), /check its position, opacity and times/);
  assert.match(second({ ...beat, x: 99, y: 99 }, 5), /comes in again/); assert.equal(second({ ...beat, x: 99, y: 99 }, 2), '');
});

test('a crate lands on the floor however late it starts, and notes follow each use', () => {
  const dust = { t: 'ellipse', w: 200, h: 60, y: 80, in: 'fade 0.5 0.1', out: 'fade 1.1 0.3' }, crate = (more) => ({ t: 'group', id: 'crate', x: 0, y: 100, fall: { floor: 600, bounce: 0.3 }, el: [{ t: 'rect', w: 100, h: 100 }, dust], ...more });
  const rests = (spec, t) => { const svg = compileScene(spec).svgAt(t), ys = [...svg.matchAll(/translate\(([-\d.]+) ([-\d.]+)\)/g)].map((m) => Number(m[2])); return ys.includes(550); };
  for (const at of [0, 3, 5, 6, 6.4]) assert.ok(rests({ dur: 8, el: [{ t: 'group', x: 640, y: 0, at, el: [crate()] }] }, 7.99), `group at ${at}`);
  assert.ok(rests({ dur: 8, el: [crate({ at: 6, x: 640 })] }, 7.99), 'its own at');
  assert.ok(rests({ scenes: [{ dur: 5, el: [{ t: 'group', x: 640, y: 0, at: 3, el: [crate()] }] }] }, 4.9), 'in a scene');
  const use = (at, more) => ({ t: 'use', ref: 'b', at, x: 300, y: 300, ...more }), beat = { b: [{ ...C, loop: 2, in: 'fade 0 0.5', k: { 0: { s: 1 }, 1: { s: 1.2 }, 2: { s: 1 } } }] }, says = (defs, el, dur = 8) => compileScene({ dur, defs, el }).warnings.join('; ');
  for (const el of [[use(6), use(0, { x: 600 })], [use(0), use(6, { x: 600 })]]) assert.match(says(beat, el), /comes in again every 2s/);
  assert.equal(says(beat, [use(6)]), ''); assert.equal(says({ b: [{ t: 'group', at: 6, el: beat.b }] }, [use(0)]), '');
  const late = { b: [{ ...C, id: 'late', in: 'fade 3 0.4' }, { t: 'rect', w: 90, h: 9 }] };
  assert.match(says(late, [use(2)], 4), /"late" never appears; its "in" counts from the "at" of the "use" around it, so it would only come at 5s/); assert.equal(says(late, [use(2), use(0, { x: 900 })], 4), '');
  assert.deepEqual(notes({ t: 'text', text: 'Hi', x: 400, y: 300, k: { 3: { text: 'Boo!' }, 3.4: { text: 'Hi' } } }, { dur: 8 }), []);
});

test('a definition used in a short and a long scene is judged by the long one', () => {
  const defs = { beat: [{ ...C, loop: 2, in: 'fade 0 0.5', k: { 0: { s: 1 }, 1: { s: 1.2 }, 2: { s: 1 } } }] }, use = { t: 'use', ref: 'beat', x: 300, y: 300 };
  for (const durs of [[2, 8], [8, 2]]) assert.match(compileScene({ defs, scenes: durs.map((dur) => ({ dur, el: [use] })) }).warnings.join(), /comes in again every 2s/, durs.join());
});
