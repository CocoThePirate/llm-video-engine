// Faults that a review of iter-65 and a random test found, one test each.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileScene } from '../src/scene.js';
import { Resvg } from '@resvg/resvg-js';

const notes = (el, dur = 3) => compileScene({ dur, el }).warnings;
/** Lowest row with something in it, with the scene's background left out. */
function lowest(el, t, dur = 6) {
  const svg = compileScene({ dur, size: [1280, 720], bg: '#000', el }).svgAt(t), image = new Resvg(svg, { font: { loadSystemFonts: false } }).render(), { width, height } = image, px = image.pixels;
  for (let y = height - 1; y >= 0; y--) for (let x = 0; x < width; x++) if (px[(y * width + x) * 4] > 128) return y + 1;
  return -1;
}

test('what a clip hides does not keep a thrown group above the floor', () => {
  const card = { t: 'rect', w: 200, h: 60, fill: '#fff' }, hidden = { t: 'group', y: 40, clip: 'rect 160 60', el: [{ t: 'rect', w: 50, h: 50, x: 300, fill: '#fff' }] };
  const fly = { speed: 500, angle: -70, floor: 600, bounce: 0.4 };
  for (const el of [[card], [card, hidden]]) assert.ok(Math.abs(lowest([{ t: 'group', x: 400, y: 200, fly, el }], 5.9) - 600) <= 1);
});

test('what spins has stopped turning when it comes to rest', () => {
  for (const [w, h] of [[60, 60], [160, 30]]) for (const spin of [200, 300, 400, 500, -600]) {
    const c = compileScene({ dur: 8, el: [{ t: 'rect', w, h, x: 600, y: 300, spin, fly: { speed: 600, angle: -80, floor: 600, bounce: 0.4 } }] });
    const frames = [];
    for (let t = 0; t < 7.9; t += 1 / 60) {
      const [, y, r = 0] = /translate\([-\d.]+ ([-\d.]+)\)(?:rotate\(([-\d.]+)\))?/.exec(c.svgAt(t)).map(Number), rot = r || 0, a = (rot * Math.PI) / 180;
      frames.push({ t, rot, up: Math.abs(y + (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * h) / 2 - 600) > 0.1 });
    }
    // On its way it may roll over a corner. After it has left the floor for the last time, it must lie still.
    const rest = frames.slice(frames.findLastIndex((f) => f.up) + 2), still = rest.at(-1).rot, late = rest.find((f) => Math.abs(f.rot - still) > 0.5);
    assert.ok(rest.length > 60 && !late, `${w}x${h}, spin ${spin}: turns on the floor at ${late?.t.toFixed(2)}s`);
  }
});

test('copies that are thrown in different ways get one note, with their own floors', () => {
  const c = { t: 'circle', id: 'c', r: 10, x: 640 }, slow = (el) => notes([el]).filter((n) => n.includes('too slowly'));
  assert.equal(slow({ ...c, fly: { speed: 800, angle: -90, spread: 0, floor: 400 }, rep: { x: 20, vals: { y: [450, 700, 1400] } } }).length, 1);
  const own = slow({ ...c, y: 700, rep: { x: 20, vals: { fly: [{ speed: 500 }, { speed: 300, angle: -90, floor: 350 }] } } }); assert.equal(own.length, 1); assert.match(own[0], /at y 350/);
});

test('words shown one after another in a clip each get their note', () => {
  const text = ['A very long first line', 'Another very long line', 'The third long line here'];
  for (const anchor of ['c', 'l']) { const all = notes([{ t: 'group', x: 640, y: 360, clip: 'rect 200 100', el: [{ t: 'text', anchor, size: 40, in: 'fade 0 0.3', out: 'fade 1.6 0.3', rep: { at: 2, vals: { text } } }] }], 6.5); for (const words of text) assert.ok(all.some((n) => n.includes(words) && n.includes('cut off')), words); }
});

test('a thrown group with a window that opens is ready in reasonable time', () => {
  const spec = {"dur":4,"el":[{"t":"group","el":[{"t":"circle","r":66.8,"x":539.4,"y":26.5,"fall":{"floor":544.9,"bounce":0.4},"rep":{"n":4,"x":80.7,"at":0.3},"in":"fade 0.7","k":{"0":{"x":516.3,"s":1.3},"2":{"x":1119.2,"s":1.2}}},{"t":"group","el":[{"t":"text","text":"Hello world","size":25.3,"split":"char","x":191.5,"y":261.6,"spin":-199.6},{"t":"rect","w":275.3,"h":127.9,"x":128.9,"y":452,"fall":{"floor":614.9,"bounce":0.4},"rep":{"n":5,"x":21.5,"at":0.1,"jit":[40.2,60.8,0.9]},"at":1,"loop":2.8,"k":{"0":{"x":572,"s":1.2},"2":{"x":1174.4,"s":1,"clip":"rect 191.7 206.5 1.8"}}},{"t":"circle","r":48.6,"x":927.9,"y":4,"fly":{"speed":774,"angle":-62,"floor":691.2,"bounce":0.1},"in":"pop 0.3","k":{"0":{"x":99.5,"s":0.9},"2":{"x":701,"s":1.6,"clip":"circle 160.3"}}}],"x":1085.7,"y":418.3,"clip":"rect 367.2 165.3 8.3","turn":true,"fall":{"floor":611.2,"bounce":0.7},"rep":{"n":6,"x":-171.8,"at":0.4},"loop":2.4,"in":"zoom 0.9"},{"t":"group","el":[{"t":"circle","r":3.6,"x":675.6,"y":296.6,"turn":true,"at":0.5,"loop":2.9},{"t":"rect","w":5.8,"h":242,"x":1267.2,"y":173.8,"rep":{"n":4,"x":-18.2},"loop":2.1,"in":"fade 0.8"},{"t":"text","text":"Hello world","size":53.8,"x":1009.4,"y":377.4,"clip":"rect 427.5 145.8 10.6","rep":{"n":5,"x":-18.9,"at":0.1},"in":"zoom 0.9"}],"x":876.6,"y":123.7,"fly":{"speed":1123.4,"angle":-26.7,"floor":570.1,"bounce":0.5},"in":"pop 0.3"}],"x":867.1,"y":362.6,"spin":123.9,"fly":{"speed":1086,"angle":-53.7,"floor":610.7,"bounce":0.7},"in":"zoom 0.2","k":{"0":{"x":422.5,"s":0.9},"2":{"x":474.2,"s":1.5,"clip":"star 5 200"}}},{"t":"circle","r":48.9,"x":487.2,"y":426.9,"clip":"rect 356.8 395.5 15.6","fall":{"floor":489.6,"bounce":0.6},"loop":2.8}]};
  const start = performance.now(); compileScene(spec); assert.ok(performance.now() - start < 25000); // it was 60000, and is 2500 with nothing else running
});

test('a thrown thing seen through a turned rectangle lands with the corner of that rectangle', () => {
  for (const [w, h] of [[185.1, 60.8], [141.9, 24.4], [46.7, 91.4], [120.3, 77.7]]) for (const rot of [-91.6, 69.6, 20, -35, 110]) {
    const row = lowest([{ t: 'circle', r: 150, fill: '#fff', x: 500, y: 200, rot, clip: `rect ${w} ${h}`, fly: { speed: 300, angle: -70, floor: 600, bounce: 0.3 } }], 5.9);
    assert.ok(Math.abs(row - 600) <= 1, `${w}x${h} turned by ${rot}: lowest row ${row}`);
  }
});

test('a flat line inside a clip counts as part of what lands', () => {
  const el = [{ t: 'line', pts: [[-60, 0], [60, 0]], y: 80, sw: 6, stroke: '#fff' }], thing = { t: 'group', x: 600, y: 200, clip: 'rect 200 200', el };
  for (const way of [{ fly: { speed: 300, angle: -80, floor: 600, bounce: 0.3 } }, { fall: { floor: 600, bounce: 0.3 } }]) { const row = lowest([{ ...thing, ...way }], 5.9); assert.ok(Math.abs(row - 603) <= 1, `${Object.keys(way)}: lowest row ${row}`); } // half of its stroke lies below the floor, as without a clip
});

test('clips inside each other do not multiply the time a throw takes to prepare', () => {
  let el = { t: 'rect', w: 80, h: 40 }; for (let i = 0; i < 6; i++) el = { t: 'group', rot: 10, clip: `rect ${90 + i * 5} ${60 + i * 5} 8`, el: [el] };
  const start = performance.now(); compileScene({ dur: 5, el: [{ t: 'group', x: 600, y: 300, spin: 300, fly: { speed: 500, spread: 60, floor: 600, bounce: 0.4 }, rep: { n: 10 }, el: [el] }] }); assert.ok(performance.now() - start < 2000); // it was 4000 to 25000, and is 20 with nothing else running
});

test('copies with the same words cut off by a clip are one note', () => {
  const all = notes([{ t: 'group', x: 640, y: 360, clip: 'rect 200 600', el: [{ t: 'text', size: 40, rep: { y: 60, vals: { text: Array(8).fill('The same very long words') } } }] }]); assert.equal(all.filter((n) => n.includes('cut off')).length, 1);
});
