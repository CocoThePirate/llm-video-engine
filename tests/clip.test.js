import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from '../src/scene.js';
import { parsePath } from '../src/path.js';
import { hardToRead } from '../src/readable.js';

const make = (el, more) => compileScene({ dur: 4, size: [640, 360], el: [].concat(el), ...more }), R = { t: 'rect', w: 400, h: 400, fill: '#fff' };
const pixels = (el, t = 0) => { const px = new Resvg(make(el).svgAt(t)).render().pixels; return (x, y) => px[(y * 640 + x) * 4]; };

test('clip: only what is inside the shape is drawn', () => {
  const group = (clip, more, el = [R]) => ({ t: 'group', x: 320, y: 180, clip, el, ...more });
  const box = pixels(group('rect 200 100')); assert.deepEqual([box(320, 180), box(225, 135), box(215, 180), box(320, 125)], [255, 255, 0, 0]);
  const round = pixels(group('rect 200 100 40')); assert.deepEqual([round(320, 180), round(223, 133), round(320, 133)], [255, 0, 255]);
  const turned = pixels(group('rect 200 40', { rot: 90, s: 1.5 })); assert.deepEqual([turned(320, 60), turned(220, 180)], [255, 0], 'it moves with its element');
  const alone = pixels({ ...R, x: 320, y: 180, clip: 'circle 50' }); assert.deepEqual([alone(320, 180), alone(320, 120)], [255, 0], 'on a single shape');
  const iris = { ...group('circle 0'), k: { 0: { clip: 'circle 0' }, 2: { clip: 'circle 100', e: 'lin' } } };
  assert.deepEqual([0.01, 1, 2].map((t) => pixels(iris, t)(320, 115)), [0, 0, 255]); assert.equal(pixels(iris, 1)(320, 140), 255);
  assert.match(make(group('rect 200 100', { shadow: '0 0 9 #f00' })).svgAt(0), /filter="url\(#\w+\)"[^>]*>.*clip-path/, 'a shadow follows the cut shape');
  assert.equal(make(group('M0 0L90 0')).svgAt(0).includes('clip-path'), false, 'a shape without an inside shows nothing');
  assert.throws(() => make(group('blob 3')), /clip: unknown shape "blob"/); assert.throws(() => make(group(5)), /clip must be a string/);
  assert.throws(() => make({ ...R, mask: 'circle 5' }), /did you mean "?clip/i);
  assert.equal(parsePath('rect 200 100 500')[0].segs.length >= 4, true); assert.throws(() => parsePath('rect 1 2 3 4'), /1 to 3 numbers/);
});

test('clip: large and turned layers outside the picture do not crash the renderer', () => {
  // A crash there ends the whole process, so it is tried in another one.
  const scenes = [
    {"size":[64,64],"scenes":[{"dur":1.2,"el":[{"t":"group","el":[{"t":"group","el":[{"t":"rect","w":886.6,"h":424.6,"x":939.3,"y":-1106,"o":0.8,"s":5.1,"rep":{"n":5,"x":417.7,"y":281.8},"rot":-155.6}],"x":1820.3,"clip":"star 5 200","blur":3.7,"s":5.5,"rep":{"n":5,"x":-273.4},"rot":69}],"x":-1027.7}]}],"el":[{"t":"text","text":"Hello world"}]},
    {"dur":7,"el":[{"t":"group","s":2.47,"glow":"20 #0ff","el":[{"t":"text","text":"need fewer words","size":64,"x":640,"split":"word","in":"rise 0.5","box":"78.11 40.89 rad #fff #08f"}]}],"size":[300,1200]},
    {"size":[64,64],"scenes":[{"dur":1.2,"el":[{"t":"group","el":[{"t":"group","el":[{"t":"circle","r":295.6,"x":-492.4,"y":1108.8,"shadow":"2.6 10.8 10.5 #0005","s":4.5,"rep":{"n":3,"x":-106.7}}],"x":1256.7,"y":-447.8,"s":0.3,"rep":{"n":6,"x":-44.5,"y":255.6},"rot":112.3}],"x":-544.8,"clip":"M-300 0L300 -20L0 250","glow":"40 #0ff","s":2.1}]}],"el":[{"t":"rect","w":137.1,"h":528.7}]},
    {"dur":1,"size":[2000,100],"el":[{"t":"path","d":"star 5 120","y":364.2,"clip":"circle 206.7","glow":"38.8 #0ff","blur":20.5,"s":1.5}]},
    {"dur":2,"size":[64,64],"el":[{"t":"group","el":[{"t":"group","el":[{"t":"circle","r":130.5,"shadow":"-3.4 7.4 15 #0005","k":{"2":{"x":-1566.7,"y":1420.4,"s":2.2,"clip":"circle 339.7"}}}],"x":2175.9,"s":2.5,"rep":{"n":6,"x":131.5,"y":103.9},"rot":101.4,"skew":49.6}],"rot":173.1}]},
    {"size":[64,64],"scenes":[{"dur":1.2,"el":[{"t":"group","el":[{"t":"rect","w":320.9,"h":856.4,"x":-439.5,"y":248.9,"clip":"rect 720.6 517 14.4","glow":"33.6 #0ff","s":5.6,"rot":-69.7}],"y":-73.3,"s":1.1,"rep":{"n":6,"y":391.5,"rot":-14.1}}]}]},
    { dur: 1, size: [300, 1920], el: [{ t: 'group', x: 490.7, y: 1511.9, glow: '24.3 #0ff', el: [{ t: 'group', x: 655, s: 0.5, rot: 174.6, el: [{ t: 'group', x: 1886, clip: 'heart 150', s: 1.7, rot: -24.9, el: [{ t: 'rect', w: 285.2, h: 625.7, clip: 'circle 218.4', s: 4.7 }] }] }] }] },
    { dur: 1, size: [300, 1920], el: [{ t: 'group', x: 185.6, y: 1767.6, clip: 'heart 150', o: 0.5, el: [{ t: 'group', y: -766, s: 4.8, rot: -21.8, el: [{ t: 'group', clip: 'heart 150', el: [{ t: 'rect', w: 881.6, h: 246.5 }] }] }] }] },
    { dur: 1, size: [300, 1920], el: [{ t: 'group', clip: 'circle 213.2', glow: '31 #0ff', el: [{ t: 'group', y: 955.9, s: 2.4, el: [{ t: 'path', d: 'star 5 120', y: 699.8, clip: 'circle 333.7', s: 5.5 }, { t: 'group', s: 3.7, el: [{ t: 'path', d: 'star 5 120' }] }] }] }] },
    { dur: 1, size: [2000, 100], el: [{ t: 'group', clip: 'rect 269.6 648.9 12.3', glow: '36.8 #0ff', s: 1.1, el: [{ t: 'group', y: -597.6, o: 0.6, el: [{ t: 'group', y: 709.1, clip: 'heart 150', glow: '29.3 #0ff', shadow: '8.2 -17.5 17.4 #0005', s: 5.6, el: [{ t: 'rect', w: 379.1, h: 155.3 }] }] }] }] },
    { dur: 1, size: [1920, 300], el: [{ t: 'group', o: 0.52, s: 5.58, rot: -15.95, glow: '20.58 #0ff', el: [{ t: 'group', x: 400, y: 360, shadow: '0 10 16 #0005', el: [{ t: 'rect', w: 340, h: 520 }, { t: 'group', x: -30, y: -50, clip: 'rect 220 340 14', el: [{ t: 'rect', w: 220, h: 340, fill: '#123' }] }] }] }] },
    // Letters on their way in that cannot be seen, in their second drawing, when they are outlines.
    { dur: 7, el: [{ t: 'group', s: 4.83, skew: -50.53, glow: '38.88 #0ff', el: [{ t: 'text', text: 'Big ideas', size: 130, x: 640, y: 300, split: 'char', in: 'rise 0' }] }] },
  ];
  const code = `import { compileScene } from ${JSON.stringify(new URL('../src/scene.js', import.meta.url).href)}; import { renderPng } from ${JSON.stringify(new URL('../src/raster.js', import.meta.url).href)}; import { lightGlows } from ${JSON.stringify(new URL('../src/glow.js', import.meta.url).href)};
    for (const s of ${JSON.stringify(scenes)}) for (const [t, scale] of [[0, 0.1], [0, 0.25], [0, 1], [0.4, 0.1], [0.9, 0.1]]) { const svg = compileScene(s).svgAt(t, scale); renderPng(svg); renderPng(lightGlows(svg, 0.8)); } console.log('drawn');`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 60_000 }); assert.equal(r.stdout.trim(), 'drawn', r.stderr.slice(0, 300));
});

test('clip: a thing falls until its visible part touches the floor', () => {
  const y = (clip) => Number(/translate\(320 ([-\d.]+)\)/.exec(make({ t: 'group', x: 320, y: 50, fall: { floor: 300, bounce: 0, squash: 0 }, ...(clip && { clip }), el: [{ t: 'rect', w: 100, h: 200 }] }).svgAt(3.9))[1]);
  assert.equal(y(), 200); assert.equal(y('rect 100 100'), 250);
});

test('clip: notes know what is cut off', async () => {
  const line = (i) => ({ t: 'text', id: `l${i}`, text: `Message ${i}`, y: i * 60, size: 30 }), warn = (el) => make(el).warnings;
  const list = { t: 'group', x: 320, y: 180, clip: 'rect 300 200', el: [{ t: 'group', k: { 0: { y: 0 }, 4: { y: -300, e: 'lin' } }, el: [0, 1, 2, 3, 4, 5, 6].map(line) }] };
  assert.deepEqual(warn(list), [], 'a list that scrolls'); assert.deepEqual(await hardToRead(make(list)), []);
  const still = { t: 'group', x: 320, y: 180, clip: 'rect 120 200', el: [line(0)] }; assert.match(warn(still).join(), /^text "l0" is cut off by the "clip" around it, by \d+px; make the clip larger or the text smaller$/);
  assert.match(warn({ t: 'group', x: 320, y: 180, clip: 'rect 120 100', el: [R, { t: 'circle', id: 'far', r: 9, x: 200 }] }).join(), /"far" never appears/);
  // Two texts at the same place in two windows do not overlap when only one of them is in view.
  const hidden = { t: 'group', x: 320, y: 180, clip: 'rect 300 50', el: [{ ...line(2), id: 'below' }, R] }; assert.doesNotMatch(warn([hidden, { ...line(0), id: 'top', x: 320, y: 300, fill: '#f80' }]).join(), /overlap/);
});

test('clip: notes inside wrappers, copies and round shapes', async () => {
  const make2 = (clip, el) => make({ t: 'group', x: 320, y: 180, clip, el }), text = (text, more) => ({ t: 'text', id: 'words', text, size: 30, ...more });
  const deep = [{ t: 'group', el: [{ t: 'rect', w: 50, h: 50 }, { t: 'circle', id: 'far', r: 9, y: 120 }] }]; assert.match(make2('rect 120 100', deep).warnings.join(), /"far" never appears/);
  const copies = make2('rect 120 300', [text('Message number', { y: -80, rep: { n: 3, y: 80 } })]).warnings; assert.equal(copies.length, 1); assert.match(copies[0], /"words" is cut off by the "clip"/);
  const low = make2('circle 130', [{ t: 'circle', r: 130, fill: '#123' }, text('Message number', { y: 95, fill: '#fff' })]); assert.match(low.warnings.join(), /"words" is cut off by the "clip"/); assert.deepEqual(await hardToRead(low), [], 'nothing covers it');
  const good = make2('circle 130', [{ t: 'circle', r: 130, fill: '#123' }, text('Message', { fill: '#fff' })]); assert.deepEqual([...good.warnings, ...await hardToRead(good)], []);
});

test('clip: a rounded rectangle opens from nothing as one, and a curve lands with its edge', () => {
  const d = make({ ...R, x: 320, y: 180, clip: 'rect 0 200 30', k: { 2: { clip: 'rect 300 200 30', e: 'lin' } } }).svgAt(1); assert.equal(/<clipPath[^>]*><path d="([^"]*)"/.exec(d)[1].match(/C/g).length, 8);
  const lowest = (el) => Number(/translate\(320 ([-\d.]+)\)/.exec(make({ t: 'rect', w: 300, h: 300, x: 320, y: 50, clip: 'M-80 0Q0 160 80 0Z', fall: { floor: 300, bounce: 0, squash: 0 } }).svgAt(3.9))[1]);
  assert.ok(Math.abs(lowest() + 80 - 300) < 0.5, String(lowest()));
});

test('clip: a tail does not depend on which frame was drawn first', () => {
  const s = () => make({ t: 'group', clip: 'circle 5', trail: 0.5, k: { 0: { x: 50, y: 180 }, 4: { x: 600, clip: 'circle 80', e: 'lin' } }, el: [R] }), [a, b] = [s(), s()]; a.svgAt(0.1); assert.equal(a.svgAt(3), b.svgAt(3));
});

test('clip: long content neither stops the renderer nor hides a fade', async () => {
  const at = (el, t, x, y) => pixels({ t: 'group', x: 320, y: 180, clip: 'rect 300 300 20', ...el }, t)(x, y);
  assert.ok(Math.abs(at({ in: 'fade 0 1', el: [{ t: 'rect', w: 200, h: 9000, fill: '#fff' }] }, 0.5, 320, 180) - 128) < 4);
  const list = { el: [{ t: 'group', k: { 0: { y: 0 }, 4: { y: -5000, e: 'lin' } }, el: [{ t: 'rect', w: 300, h: 6600, y: 3150, fill: '#246' }, ...Array.from({ length: 60 }, (_, i) => ({ t: 'rect', w: 260, h: 90, y: i * 110, o: 0.8, fill: '#fff' }))] }] };
  for (const t of [0, 2, 4]) { at(list, t, 320, 180); await new Promise((r) => setImmediate(r)); }
});

test('clip: inside it the picture is the same as without it, outside is only the background', async () => {
  const look = async (el, t) => { const s = compileScene({ dur: 4, size: [640, 360], bg: '#123', el }), px = new Resvg(s.svgAt(t)).render().pixels; await new Promise((r) => setImmediate(r)); return px; };
  const el = [{ t: 'rect', x: 320, y: 300, w: 640, h: 90, fill: 'lin 0 #2a9d8f #e9c46a' }, { t: 'circle', r: 40, x: 200, y: 180, fill: '#e76f51', rep: { n: 5, x: 70 }, k: { 4: { y: 90 } } }, { t: 'group', x: 320, y: 120, o: 0.7, shadow: '4 6 8 #000', el: [{ t: 'path', d: 'star 5 60', fill: '#fff', spin: 40 }] }];
  const cut = [{ t: 'group', x: 320, y: 180, clip: 'rect 320 200', el: [{ t: 'group', x: -320, y: -180, px: 0, py: 0, el }] }];
  for (const t of [0.5, 3]) {
    const [whole, part] = [await look(el, t), await look(cut, t)]; let inside = 0, outside = 0;
    for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) {
      const i = (y * 640 + x) * 4, within = x >= 160 && x < 480 && y >= 80 && y < 280, want = within ? [whole[i], whole[i + 1], whole[i + 2]] : [0x11, 0x22, 0x33];
      if (want.some((v, k) => Math.abs(v - part[i + k]) > 3)) within ? inside++ : outside++;
    }
    assert.equal(outside, 0); assert.ok(inside < 20, `${inside} pixels differ inside`); // single pixels on curved edges may
  }
});
