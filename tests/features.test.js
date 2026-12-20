import { PRESETS } from '../src/presets.js';
import { EASES } from '../src/tween.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { pointAt } from '../src/path.js';
import { compileScene } from '../src/scene.js';

const svg = (el, t, top) => compileScene({ dur: 4, el: [el], ...top }).svgAt(t);
const dot = { id: 'd', t: 'circle', r: 5 };

test('a property with one late key and no starting value is reported, because it never changes', () => {
  const notes = (el) => compileScene({ dur: 14, el: [el].flat() }).warnings, box = { id: 'stage', t: 'rect', x: 640, y: 360, w: 60, h: 80 };
  assert.deepEqual(notes({ ...box, k: { 10: { y: 360 }, 12.5: { y: 600, rot: 80 } } }), ['"stage" has "rot" in one key only (12.5s) and no starting value, so it is 80 all the time; set what it starts with, e.g. "rot":0']);
  assert.match(notes({ ...box, k: { 5: { fill: '#f00' } } }).join(), /"fill" in one key only \(5s\).*set the "fill" it starts with$/);
  assert.equal(notes({ id: 'bars', t: 'rect', y: 360, h: 80, k: { 3: { x: 600 } }, rep: { n: 4, y: 10, vals: { w: [5, 6, 7, 8] } } }).filter((n) => /one key only/.test(n)).length, 1);
  // Once for all copies, so that it does not push out other notes.
  assert.equal(notes({ t: 'rect', x: 200, base: 600, w: 60, k: { 1: { h: '$v' } }, rep: { x: 80, vals: { $v: [100, 200, 300, 400, 500] } } }).length, 1);
  assert.match(notes({ t: 'line', pts: [[0, 0], [900, 0]], y: 99, k: { 2: { trim: 1 } } }).join(), /"trim" in one key only .*e\.g\. "trim":0$/); assert.match(notes({ ...box, k: { 2: { o: 1 } } }).join(), /"o" in one key only .*e\.g\. "o":0$/);
  const top = (more) => compileScene({ dur: 9, el: [box], ...more }).warnings;
  assert.match(top({ cam: { follow: 'stage', k: { 7: { f: 1, s: 3 } } } }).join(), /cam has "f" in one key only \(7s\), so it follows "stage" from the start/); assert.deepEqual(top({ cam: { follow: 'stage', k: { 5: { f: 0 }, 7: { f: 1 } } } }), []);
  assert.match(top({ bg: { 2: '#f00' } }).join(), /bg has one key only/); for (const bg of ['#f00', { 0: '#f00' }, { 0: '#000', 2: '#f00' }]) assert.deepEqual(top({ bg }), []);
  for (const more of [{ rot: 0, k: { 12: { rot: 80 } } }, { k: { 0: { rot: 80 } } }, { k: { 3: { o: 0 }, 3.4: { o: 1 } } }, { k: { 1: { y: 300, s: 1 } } }, { osc: { rot: [5, 2] } }]) assert.deepEqual(notes({ ...box, ...more }), [], JSON.stringify(more));
});

test('copies delayed along a path each stay on it, as the guide says of a train', () => {
  const d = 'M100 500Q400 100 700 400Q900 600 1200 300', wagon = (more) => ({ t: 'group', along: d, turn: true, p: 0, k: { 6: { p: 1, e: 'lin' } }, el: [{ t: 'rect', w: 80, h: 40 }], ...more });
  const places = (el, t) => [...compileScene({ dur: 8, el: [el] }).svgAt(t).matchAll(/transform="([^"]+)"/g)].map((m) => m[1]);
  for (const t of [2, 3.5, 5]) {
    const train = places(wagon({ rep: { n: 4, at: 0.4 } }), t), alone = [0, 1, 2, 3].flatMap((i) => places(wagon(), t - i * 0.4));
    assert.equal(new Set(alone).size >= 4, true); for (const place of alone) assert.ok(train.includes(place), `${place} at ${t}`);
  }
});

test('a preset can be given an ease, so a drawn line keeps pace with what moves along it', () => {
  const at = (el, t) => compileScene({ dur: 5, el: [el] }).svgAt(t), line = { t: 'line', pts: [[100, 500], [400, 200], [1100, 600]], stroke: '#fff', sw: 6, dash: '16 10' };
  for (const t of [1, 2, 3]) {
    assert.equal(at({ ...line, in: 'draw 0 4 lin' }, t), at({ ...line, trim: t / 4 }, t));
    assert.equal(at({ ...line, in: 'draw 0 4' }, t), at({ ...line, in: 'draw 0 4 io' }, t));
    assert.equal(at({ t: 'rect', w: 50, h: 50, in: 'rise 0 4' }, t), at({ t: 'rect', w: 50, h: 50, in: 'rise 0 4 out3' }, t));
  }
  // Eases that overshoot or stand still must not give opacities, blurs or sizes that cannot be drawn.
  for (const name of PRESETS.filter((x) => x !== 'type')) for (const ease of Object.keys(EASES)) for (const t of [0.1, 0.5, 1.3, 2.9, 3.5]) assert.doesNotMatch(at({ t: 'rect', x: 300, y: 300, w: 80, h: 80, stroke: '#fff', in: `${name} 0 2 ${ease}`, out: `${name} 2.5 2 ${ease}` }, t), /NaN|Infinity|(opacity|stdDeviation)="-/, `${name} ${ease} ${t}`);
  assert.throws(() => at({ t: 'rect', w: 5, h: 5, in: 'pop 0 1 quick' }, 1), /may end with an ease/);
  assert.throws(() => at({ t: 'text', text: 'abc', in: 'type 0 1 in' }, 1), /takes no ease/);
  assert.equal(at({ t: 'text', text: 'abc', in: 'type 0 1 lin' }, 0.5), at({ t: 'text', text: 'abc', in: 'type 0 1' }, 0.5)); // that is what it does anyway
  // On the way out an ease means the same as in a key.
  for (const e of ['in', 'out', 'in3', 'expo', 'hold']) for (const t of [1.2, 1.5, 1.8]) {
    const box = { t: 'rect', x: 300, y: 300, w: 80, h: 80 }, opacity = (el) => Number(/ opacity="([\d.]+)"/.exec(at(el, t))?.[1] ?? 1);
    assert.ok(Math.abs(opacity({ ...box, out: `fade 1 1 ${e}` }) - opacity({ ...box, k: { 1: { o: 1 }, 2: { o: 0, e } } })) < 0.002, `${e} ${t}`);
  }
});

test('rep: spacing, delay, grid and repeatable scatter', () => {
  const row = svg({ ...dot, rep: { n: 4, x: 100 } }, 0);
  for (const x of [0, 100, 200, 300]) assert.ok(row.includes(`translate(${x} 0)`), `no copy at ${x}`);
  const late = { ...dot, in: 'fade 0 0.01', rep: { n: 4, x: 10, at: 1 } };
  assert.equal(svg(late, 0.5).split('<circle').length - 1, 1);
  assert.equal(svg(late, 2.5).split('<circle').length - 1, 3);
  assert.ok(svg({ ...dot, rep: { n: 4, x: 10, y: 20, cols: 2 } }, 0).includes('translate(10 20)'));
  const scatter = { ...dot, rep: { n: 30, jit: [200, 100] } };
  assert.equal(svg(scatter, 0), svg(scatter, 0));
  assert.throws(() => svg({ ...dot, rep: { n: 1e9 } }, 0), /n \(1 to 500\)/);
  assert.throws(() => svg({ ...dot, rep: { n: 2, dx: 5 } }, 0), /unknown property "dx"/);
});

test('rep: copies keep their parallax depth', () => {
  const s = svg({ ...dot, depth: 0, rep: { n: 2, x: 10 } }, 0, { cam: { x: 900 } });
  assert.ok(!s.includes('translate(-'), 'pinned copies must ignore the camera');
});

test('counters format numbers as they change', () => {
  const el = { t: 'text', text: '{n} cups, {n:1}%', n: 0, k: { 2: { n: 12000, e: 'lin' } } };
  assert.match(svg(el, 0), />0 cups, 0\.0%</);
  assert.match(svg(el, 1), />6,000 cups, 6,000\.0%</);
  assert.match(svg({ ...el, in: 'type 0 1' }, 3), /12,000 cups/);
});

test('along: follows the path by distance and can face forwards', () => {
  const q = pointAt('M0 0L100 0L100 100', 0.75);
  assert.ok(Math.abs(q.x - 100) < 0.01 && Math.abs(q.y - 50) < 0.01 && Math.abs(q.angle - 90) < 0.01);
  const el = { ...dot, along: 'M0 0L100 0L100 100', turn: true, p: 0, k: { 1: { p: 1, e: 'lin' } } };
  assert.match(svg(el, 0.75), /translate\(100 50\)rotate\(90\)/);
  assert.throws(() => svg({ ...dot, along: 'nope' }, 0), /along/);
});

test('effects off screen are left out, because the renderer crashes on distant ones', async () => {
  const { renderPng } = await import('../src/raster.js');
  const far = [{ x: -900 }, { x: 3000 }, { y: -900 }, { y: 2000 }, { x: 5000 }, { y: 90000 }, { x: -900, rot: 30, s: 2 }];
  for (const fx of [{ glow: '20 #f00' }, { blur: 10 }, { shadow: '4 4 8' }]) for (const pos of far) {
    const s = svg({ ...dot, r: 50, x: 640, y: 360, ...pos, ...fx }, 0);
    assert.ok(!s.includes('<filter'), JSON.stringify({ fx, pos }));
  }
  // Sweep slowly across every edge: these must all draw without taking the process down.
  for (let x = -130; x < 130; x += 3) for (const at of [{ x, y: 90 }, { x: 320 + x, y: 90 }, { x: 160, y: x }, { x: 160, y: 180 + x }]) {
    const group = { t: 'group', ...at, glow: '15', el: [{ t: 'circle', r: 20 }, { t: 'text', text: 'Hi', size: 30, blur: 4 }] };
    assert.ok(renderPng(svg(group, 0, { size: [320, 180] })).length > 100);
  }
});

test('culling never removes something visible', async () => {
  const { Resvg } = await import('@resvg/resvg-js');
  const { textFonts } = await import('../src/fonts.js');
  const cases = [{ t: 'circle', r: 30, stroke: '#fff', sw: 20 }, { t: 'rect', w: 80, h: 20, rot: 45 }, { t: 'path', d: 'M0 0C100 -80 100 80 0 0', px: 40 }, { t: 'line', pts: [[0, 0], [60, 60]], sw: 16 }, { t: 'text', text: 'Wjg', size: 40, anchor: 'l' }, { t: 'group', s: 1.5, skew: 20, el: [{ t: 'rect', w: 30, h: 60, x: 20 }] }];
  const litIn = (s, x0, y0, w, h) => { const r = new Resvg(s, { font: textFonts }).render(), px = r.pixels; let n = 0; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (px[(y * r.width + x) * 4] > 40) n++; return n; };
  let culled = 0;
  for (const el of cases) for (let x = -100; x <= 420; x += 13) {
    const top = { size: [320, 180], bg: '#000', cam: { x: 200, s: 1.2, rot: 10 } }, s = svg({ ...el, x, y: 90 }, 0, top);
    if (s.includes('<g ')) continue;
    // It was culled. Draw the same thing on a canvas with 400px of margin, then look only at the real frame.
    culled++;
    const wide = svg({ ...el, x: x + 400, y: 490 }, 0, { size: [1120, 980], bg: '#000', cam: { x: 600, y: 490, s: 1.2, rot: 10 } });
    assert.ok(wide.includes('<g '), 'the comparison must draw it');
    assert.ok(litIn(wide, 400, 400, 320, 180) <= 12, `${el.t} at ${x} was visible`);
  }
  assert.ok(culled > 20, `only ${culled} cases were culled, so this test proves little`);
});

test('a dashed line keeps its dashes while it draws', () => {
  const el = { t: 'line', pts: [[0, 90], [300, 90]], dash: '10 5', trim: 0.5 };
  const dashes = /stroke-dasharray="([^"]+)"/.exec(svg(el, 0))[1].split(' ').map(Number);
  assert.ok(dashes.length >= 20);
  // Every other value is a dash; ten 10px dashes and their gaps fill the first 150px.
  assert.equal(dashes.filter((_, i) => i % 2 === 0).reduce((a, b) => a + b, 0), 100);
  assert.ok(dashes.at(-1) > 150, 'the rest of the line must stay hidden');
});

test('wrong value types are explained instead of drawing garbage', () => {
  const bad = [[{ fill: null }, /fill must be a colour/], [{ fill: 'lin x #f00 #00f' }, /fill must be/], [{ fill: 'lin 90' }, /fill must be/], [{ glow: {} }, /glow must look like/], [{ shadow: 'big' }, /shadow must look like/], [{ show: 5 }, /show must be/], [{ dash: 'x' }, /dash must be/], [{ k: { 1: { fill: null } } }, /fill must be/], [{ k: { 1: { w: 5 } } }, /unknown property "w"/]];
  for (const [extra, want] of bad) assert.throws(() => svg({ ...dot, ...extra }, 0), want, JSON.stringify(extra));
  for (const pts of [[], 5, [[1]], [null, null]]) assert.throws(() => svg({ t: 'line', pts }, 0), /at least two/);
  assert.throws(() => svg({ t: 'text', text: {} }, 0), /must be a string/);
  assert.throws(() => svg(dot, 0, { bg: { 1: null } }), /bg.*must be a colour/);
  for (const fill of ['#f80', '#ff880080', 'tomato', 'none', 'rgba(0, 0, 0, 0.5)', 'hsl(20 50% 50%)', 'rad rgb(1, 2, 3) #fff']) svg({ ...dot, fill }, 0);
});

test('spin turns steadily and grow keeps the base of a bar still', () => {
  assert.match(svg({ ...dot, spin: 90 }, 2), /rotate\(180\)/);
  const bar = { t: 'rect', w: 40, h: 200, x: 100, y: 300, in: 'grow 0 1' };
  for (const t of [0.1, 0.4, 0.9]) {
    const [, y, sy] = /translate\(100 ([\d.]+)\)scale\(1 ([\d.]+)\)/.exec(svg(bar, t)).map(Number);
    assert.ok(Math.abs(y + 100 * sy - 400) < 0.2, `base moved to ${y + 100 * sy}`);
  }
});

test('the camera can follow an element nested in spinning groups', () => {
  const el = { t: 'group', x: 640, y: 360, spin: 90, el: [{ ...dot, id: 'earth', x: 200 }] };
  const centre = (t, cam) => /translate\((-[\d.]+) (-[\d.]+)\)/.exec(svg(el, t, { cam })).slice(1).map((v) => -v);
  assert.deepEqual(centre(0, { follow: 'earth' }), [840, 360]);
  assert.deepEqual(centre(1, { follow: 'earth' }), [640, 560]);
  assert.deepEqual(centre(0, { follow: 'earth', f: 0.5, s: 2 }), [740, 360]);
  assert.throws(() => svg(el, 0, { cam: { follow: 'mars' } }), /no element with id "mars"/);
});

test('gradient strokes show on flat lines', async () => {
  const { Resvg } = await import('@resvg/resvg-js');
  for (const pts of [[[0, 0], [200, 0]], [[0, 0], [0, 100]]]) for (const stroke of ['lin 0 #f00 #ff0', 'rad #f00 #ff0']) {
    const px = new Resvg(svg({ t: 'line', pts, stroke, sw: 10, x: 60, y: 40 }, 0, { size: [320, 180], bg: '#000' }), { font: { loadSystemFonts: false } }).render().pixels;
    let lit = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 100) lit++;
    assert.ok(lit > 800, `${stroke} on ${JSON.stringify(pts)} lit ${lit} pixels`);
  }
});

test('colours with spaces work in glow and shadow', () => {
  assert.match(svg({ ...dot, x: 99, y: 99, glow: '8 rgba(1, 2, 3, 0.5)' }, 0), /flood-color="#01020380"/);
  assert.match(svg({ ...dot, x: 99, y: 99, shadow: '1 2 3 rgb(9, 8, 7)' }, 0), /flood-color="#090807"/);
});

test('runaway nesting is refused quickly', () => {
  const inner = { t: 'group', rep: { n: 500 }, el: [{ ...dot, id: undefined, rep: { n: 500 } }] };
  delete inner.el[0].id;
  assert.throws(() => svg(inner, 0), /draws 250000 shapes/);
  const defs = { d0: [{ t: 'circle', r: 1 }] };
  for (let i = 1; i < 40; i++) defs[`d${i}`] = [{ t: 'use', ref: `d${i - 1}` }, { t: 'use', ref: `d${i - 1}` }];
  const started = performance.now();
  assert.throws(() => svg({ t: 'use', ref: 'd39' }, 0, { defs }), /above the limit/);
  assert.ok(performance.now() - started < 500);
});

test('scattered copies only warn when none of them show; bad anchors and camera sway are explained', () => {
  const warn = (el) => compileScene({ dur: 2, el: [el] }).warnings;
  assert.deepEqual(warn({ ...dot, x: 640, y: 360, rep: { n: 60, jit: [3000, 3000] } }), []);
  assert.equal(warn({ ...dot, x: -4000, rep: { n: 60, jit: [50, 50] } }).length, 1);
  assert.throws(() => svg({ t: 'text', text: 'a', anchor: 'start' }, 0), /anchor must be l, c or r/);
  assert.throws(() => svg(dot, 0, { cam: { osc: { x: 5 } } }), /cam\.osc\.x must be/);
});

test('camera follow stays off until its first key says otherwise', () => {
  const el = { ...dot, id: 'earth', x: 900, y: 360 }, cam = { follow: 'earth', k: { 2: { f: 0, s: 1 }, 3: { f: 1, s: 2 } } };
  for (const t of [0, 1, 2]) assert.match(svg(el, t, { cam }), /<g transform="translate\(900 360\)"/);
  assert.match(svg(el, 3, { cam }), /translate\(-900 -360\)/);
});

test('rep.vals gives each copy its own values, and base keeps bars on the line', () => {
  const bars = svg({ t: 'rect', w: 50, x: 100, base: 600, rep: { x: 100, vals: { h: [100, 200], fill: ['#ff0000', '#00ff00'] } } }, 0);
  assert.match(bars, /translate\(100 0\)"><g transform="translate\(100 500\)"><rect[^>]*height="200"[^>]*fill="#00ff00"/);
  assert.match(bars, /translate\(100 550\)"><rect[^>]*height="100"[^>]*fill="#ff0000"/);
  for (const vals of [{ h: [1, 2], w: [1] }, [], { h: 5 }, { id: ['a', 'b'] }]) assert.throws(() => svg({ t: 'rect', w: 1, h: 1, rep: { vals } }, 0), /rep\.vals needs/);
});

test('group colours reach children without their own, but never fill lines', () => {
  const s = svg({ t: 'group', x: 99, y: 99, fill: '#112233', k: { 1: { fill: '#445566' } }, el: [{ t: 'circle', r: 5 }, { t: 'circle', r: 5, fill: '#abcdef' }, { t: 'line', pts: [[0, 0], [9, 9]] }, { t: 'path', d: 'M0 0L9 9', stroke: '#fff' }] }, 1);
  assert.equal(s.split('fill="#445566"').length - 1, 1);
  assert.equal(s.split('fill="none"').length - 1, 2);
  assert.match(s, /fill="#abcdef"/);
});

test('a short press that begins creeping at 0 is pointed out, once for all', () => {
  const key = (id, at, more) => ({ t: 'rect', id, w: 70, h: 200, x: 300, y: 500, k: { [at]: { y: 508 }, [at + 0.3]: { y: 500 } }, ...more }), notes = (...el) => compileScene({ dur: 9, el }).warnings;
  assert.deepEqual(notes(key('w1', 1.7)), ['"w1" changes "y" slowly from 0 to 1.7s and is back at 2s; if it should wait first, repeat the starting value shortly before, e.g. "1.5":{"y":500}']);
  const piano = notes(...Array.from({ length: 8 }, (_, i) => key(`w${i}`, 2 + i * 0.5))); assert.equal(piano.length, 1); assert.match(piano[0], /^"w0" changes "y" slowly .* \(so do "w1", "w2", "w3", "w4", "w5" and 2 more\); if it should wait/);
  assert.equal(notes(key('copy', 3, { rep: { n: 5, x: 80 } })).length, 1);
  // Waits first, is meant to be slow, speeds up late, goes on elsewhere, beats in a loop, or jumps.
  for (const k of [{ 1.5: { y: 500 }, 1.7: { y: 508 }, 2: { y: 500 } }, { 2: { y: 300 }, 4: { y: 500 } }, { 3: { y: 300, e: 'in' }, 3.3: { y: 500 } }, { 3: { y: 300 }, 3.3: { y: 400 } }, { 3: { y: 300, e: 'hold' }, 3.3: { y: 500, e: 'hold' } }, { 0.5: { y: 508 }, 0.6: { y: 500 } }]) assert.deepEqual(notes(key('fine', 9, { k })), [], JSON.stringify(k));
  assert.deepEqual(notes(key('beat', 1.5, { loop: 2 })), []);
});

test('keys that a loop can never reach are pointed out', () => {
  const warn = (extra) => compileScene({ dur: 4, el: [{ ...dot, x: 99, y: 99, ...extra }] }).warnings.join();
  assert.match(warn({ loop: 1, k: { 2: { y: 5 }, 3: { y: 50 } } }), /"d" loops every 1s, so its keys after that never play/);
  assert.match(warn({ at: 3, in: 'fade 3 0.4' }), /"d" never appears; its "in" counts from its "at", so it would only come at 6s/); assert.match(warn({ in: 'fade 9 0.4' }), /check its position, opacity and times/);
  // "in" belongs to the round that repeats.
  const beat = { loop: 1, k: { 0: { s: 1 }, 0.25: { s: 1.1 }, 0.5: { s: 1 } } };
  assert.match(warn({ ...beat, in: 'fade 0 0.5' }), /^"d" comes in again every 1s, because "loop" repeats its "in" too; put the "in" on a group around it$/);
  assert.equal(warn({ ...beat, in: 'fade 0 0.5', rep: { n: 4, x: 50 } }).split('comes in again').length, 2, 'once for all copies');
  for (const fine of [beat, { ...beat, in: 'fade 0 0.1' }, { ...beat, in: 'fade 0 0.3', out: 'fade 0.6 0.4' }, { loop: 1, in: 'pop 0 0.5' }, { loop: 1, in: 'fade 0 0.3', k: { 0: { y: 100 }, 1: { y: 400 } } }, { loop: 1, in: 'fade 0 0.3', k: { 0: { o: 1 }, 1: { o: 0 } } }]) assert.equal(warn(fine), '', JSON.stringify(fine));
  const never = warn({ at: 3, loop: 2, in: 'fade 3 0.1', k: { 0: { y: 100 }, 1.9: { y: 400 } } }); assert.match(never, /"d" loops every 2s, but its "in" starts 3s into each round, so it is never seen/); assert.doesNotMatch(never, /keys after that/);
  assert.equal(warn({ loop: 1, at: 2, k: { 0: { y: 50 }, 1: { y: 90 } } }), '');
});

test('every JSON example in the guide is valid', async () => {
  const { readFileSync } = await import('node:fs');
  const blocks = [...readFileSync(new URL('../SCENE.md', import.meta.url), 'utf8').matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.ok(blocks.length >= 2);
  for (const b of blocks) { const v = JSON.parse(`[${b}]`), whole = v[0].dur || v[0].scenes; assert.deepEqual(compileScene(whole ? v[0] : { dur: 4, el: v }).warnings, []); }
});

test('the example and benchmark scenes compile without warnings', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  for (const dir of ['../examples/', '../benchmarks/']) for (const f of readdirSync(new URL(dir, import.meta.url)).filter((n) => n.endsWith('.json'))) {
    assert.deepEqual(compileScene(JSON.parse(readFileSync(new URL(dir + f, import.meta.url), 'utf8'))).warnings, [], f);
  }
});
