import test from 'node:test';
import assert from 'node:assert/strict';
import { textWidth, wrapText, layoutPieces } from '../src/fonts.js';
import { compileScene } from '../src/scene.js';

const P = { size: 100, weight: 400, ls: 0 };
const text = (extra) => ({ id: 'x', t: 'text', text: 'Hello world', size: 60, x: 640, y: 360, ...extra });
const svg = (el, t, top) => compileScene({ dur: 4, el: [el], ...top }).svgAt(t);
const count = (s) => s.split('<text').length - 1;

test('width scales with size, includes spaces and letter spacing', () => {
  const w = textWidth('Hello', P);
  assert.ok(w > 150 && w < 350, `width ${w}`);
  assert.ok(Math.abs(textWidth('Hello', { ...P, size: 50 }) - w / 2) < 0.01);
  assert.ok(textWidth('a b', P) > textWidth('ab', P) + 10);
  assert.equal(Math.round(textWidth('Hello', { ...P, ls: 10 }) - w), 50);
});

test('wrapping respects the limit and keeps every word', () => {
  const line = 'the quick brown fox jumps over the lazy dog', p = { ...P, size: 40, wrap: 300 };
  const lines = wrapText(line, p);
  assert.ok(lines.length > 2);
  assert.equal(lines.join(' '), line);
  for (const l of lines) assert.ok(textWidth(l, p) <= 300, l);
  assert.deepEqual(wrapText('Incomprehensibilities', { ...p, wrap: 50 }), ['Incomprehensibilities']);
});

test('split pieces sit where the whole line would', () => {
  const pieces = layoutPieces('Hi there', { ...P, anchor: 'c' }, 'word'), total = textWidth('Hi there', P);
  assert.deepEqual(pieces.map((p) => p.text), ['Hi', 'there']);
  assert.ok(Math.abs(pieces[0].x + total / 2) < 0.01);
  assert.ok(Math.abs(pieces[1].x + pieces[1].w - total / 2) < 0.5);
});

test('presets hide before entry and after exit, and settle exactly in between', () => {
  for (const name of ['fade', 'pop', 'rise', 'drop', 'left', 'right', 'zoom', 'spin', 'blur']) {
    const el = text({ in: `${name} 1 0.5`, out: `${name} 3 0.5` });
    assert.equal(count(svg(el, 0.9)), 0, `${name} visible early`);
    assert.equal(count(svg(el, 1.25)), 1, `${name} missing mid-entry`);
    assert.equal(svg(el, 2), svg(text(), 2), `${name} does not settle`);
    assert.equal(count(svg(el, 3.6)), 0, `${name} visible after exit`);
  }
});

test('type reveals characters one by one; split staggers entry', () => {
  const el = text({ in: 'type 0 1' });
  assert.ok(count(svg(el, 0.5)) >= 4 && count(svg(el, 0.5)) <= 6);
  assert.equal(count(svg(el, 1.1)), 10);
  const words = text({ split: 'word', in: 'rise 1', stagger: 0.5 });
  assert.equal(count(svg(words, 1.2)), 1);
  assert.equal(count(svg(words, 1.7)), 2);
});

test('clipped text is reported; fitting, off-screen and wrapped text is not', () => {
  const warn = (el) => compileScene({ dur: 2, el: [el] }).warnings;
  assert.match(warn(text({ size: 400 }))[0], /past the frame edge/);
  for (const ok of [text(), text({ size: 120, text: 'a long line that needs several rows to fit', wrap: 1100 }), text({ k: { 0: { x: -2000 }, 2: { x: 640 } } })]) assert.deepEqual(warn(ok), []);
  assert.deepEqual(warn(text({ x: -2000 })), ['"x" never appears; check its position, opacity and times']);
});

test('bad preset and split values are explained', () => {
  for (const el of [text({ in: 'swoosh 1' }), text({ in: 'pop soon' }), text({ split: 'letters' })]) assert.throws(() => svg(el, 0), /name start duration|must be "char"/);
});

test('loading only the needed font files draws exactly the same text', async () => {
  const { Resvg } = await import('@resvg/resvg-js');
  const { fontsFor, textFonts, FONTS } = await import('../src/fonts.js');
  const draw = (s, font) => new Resvg(s, { font }).render().pixels;
  for (const font of Object.keys(FONTS)) for (const weight of [300, 400, 500, 600, 700, 800, 900]) {
    const s = svg(text({ font, weight, text: 'Sphinx of 12 quartz', size: 50, x: 320, y: 45 }), 0, { size: [640, 90] });
    const want = draw(s, textFonts), got = draw(s, fontsFor(s));
    assert.ok(want.some((v, i) => i % 4 === 0 && v > 200), `${font} ${weight} drew nothing`);
    assert.ok(Buffer.compare(want, got) === 0, `${font} ${weight} differs`);
  }
  assert.throws(() => svg(text({ font: 'Papyrus' }), 0), /font must be sans, serif, mono, display/);
});

test('warnings cover nested text, overlaps and elements that never show, without false alarms', () => {
  const warn = (el, top) => compileScene({ dur: 4, el, ...top }).warnings.join('\n');
  const a = text({ id: 'a', text: 'First line' }), b = text({ id: 'b', text: 'Second line', y: 370 });
  assert.match(warn([a, b]), /"a" and "b" overlap/);
  assert.equal(warn([a, { ...b, y: 450 }]), '');
  assert.equal(warn([{ ...a, out: 'fade 1.8 0.4' }, { ...b, in: 'fade 1.9 0.4' }]), '', 'a quick crossfade is fine');
  assert.equal(warn([a, { ...a, id: 'echo', x: 646 }]), '', 'stacked copies are an effect');
  assert.match(warn([{ t: 'group', x: 1200, y: 100, el: [text({ id: 'in', x: 0, y: 0 })] }]), /"in" runs \d+px past/);
  assert.match(warn([a], { cam: { x: 900, s: 2 } }), /past the frame edge/);
  assert.equal(warn([{ ...a, depth: 0 }], { cam: { x: 900, s: 2 } }), '', 'pinned text ignores the camera');
  assert.match(warn([a, { t: 'circle', r: 9, id: 'lost', x: -500 }]), /"lost" never appears/);
  assert.match(warn([a, { t: 'circle', r: 9, id: 'late', x: 99, y: 99, in: 'pop 9' }]), /"late" never appears/);
  // A camera that glides past is the cause, not the size of the text. One note names all the texts.
  const stops = (more, cam) => ({ el: [1, 2, 3].map((i) => text({ id: `stop${i}`, text: `Stop ${i}`, size: 200, x: 640 + (i - 1) * 1300, in: `fade ${i * 3 - 2.9} 0.3`, out: `fade ${i * 3 - 0.3} 0.3`, ...more })), dur: 9, cam });
  const glide = { k: { 0: { x: 640 }, 3: { x: 1940 }, 6: { x: 3240 } } }, rest = { k: { 0: { x: 640 }, 2.7: { x: 640 }, 3.1: { x: 1940 }, 5.7: { x: 1940 }, 6.1: { x: 3240 } } };
  for (const scene of [stops({}, glide), { scenes: [{ dur: 1, bg: '#000', el: [] }, { in: 'cut', ...stops({}, glide) }] }, { scenes: [{ dur: 1, bg: '#000', el: [] }, { in: 'left 0.4', ...stops({}, glide) }] }]) {
    const cut = compileScene(scene).warnings.filter((n) => /frame edge/.test(n)); assert.equal(cut.length, 1); assert.match(cut[0], /^texts "stop1", "stop2" are cut off by the frame edge most of the time, because the camera is moving past/);
  }
  assert.deepEqual(compileScene(stops({}, rest)).warnings, []); assert.match(compileScene(stops({ text: 'Far too many words for one line of this size', size: 90 }, rest)).warnings[0], /runs \d+px past the frame edge; reduce size/);
  // A camera that stands still while the text is cut off is not the cause.
  const label = (cam, more) => compileScene({ dur: 10, cam, el: [{ t: 'circle', id: 'dot', r: 5, x: 640, y: 360 }, text({ id: 'label', text: 'Population', x: 1230, out: 'fade 5.5 0.4', ...more })] }).warnings.filter((n) => /frame edge/.test(n)).join();
  for (const cam of [{ k: { 0: { x: 640 }, 6: { x: 640 }, 8: { x: 2000 }, 10: { x: 2000 } } }, { k: { 8: { s: 1 }, 10: { s: 2 } } }, { k: { 0: { x: 640 }, 5: { x: 640 } } }, { follow: 'dot' }]) assert.match(label(cam), /"label" runs \d+px past the frame edge; reduce size/, JSON.stringify(cam));
  assert.match(compileScene({ dur: 6, cam: glide, el: [{ t: 'group', depth: 0, el: [text({ id: 'hud', text: 'Population', x: 1230 })] }] }).warnings.join(), /"hud" runs/);
  // Words scattered at random are still read, symbols are not.
  const cloud = (words) => warn([{ t: 'text', size: 60, x: 640, y: 360, rep: { jit: [200, 60], vals: { text: words } } }]);
  assert.match(cloud(['Faster', 'Cheaper', 'Simpler', 'Local', 'Private', 'Open', 'Smooth', 'Small']), /overlap/); assert.equal(cloud(['★', '♥', '●', '☀️', '★', '♥', '●', '★']), '');
  // The same words twice: the note says which of them it means.
  const title = text({ id: 'title', text: 'Pulse One', y: 100 }), on = (words, y) => ({ t: 'text', text: words, y }), watch = { t: 'group', id: 'watch', x: 640, y: 400, el: [on('10:09', 0), on('Pulse One', 12)] };
  assert.equal(warn([title, watch]), 'texts "10:09" and "Pulse One" (el[1](watch).el[1]) overlap from about 0.0s');
  assert.equal(warn([watch]), 'texts "10:09" and "Pulse One" overlap from about 0.0s');
});

test('letters that must stay together are not split', () => {
  const n = (t) => count(svg(text({ text: t, in: 'type 0 1' }), 2));
  assert.equal(n('👨‍👩‍👧e\u0301x'), 3);
  assert.equal(n('مرحبا'), 1);
  assert.equal(n('नमस्ते'), 1);
});
