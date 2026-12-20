// Break benchmark scenes at random. Each must either draw cleanly or be rejected with a clear error.
// Usage: npm run fuzz -- [seconds] [seed]
// The last drawn SVG is kept in output/fuzz-last.svg, because a crash in native code ends the process.
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { compileScene, SceneError } from '../src/scene.js';
import { ROOT } from '../src/pipeline.js';

const seconds = Number(process.argv[2] ?? 20), dir = join(ROOT, 'benchmarks'), last = join(ROOT, 'output', 'fuzz-last.svg');
let seed = Number(process.argv[3] ?? 1);
const bases = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, pick = (a) => a[Math.floor(rnd() * a.length)];
const junk = [null, true, -1, 0, 1e9, -1e9, 0.0001, '', 'x', '#f00', 'lin', 'lin 90', 'lin x #f00 #00f', 'pop', 'pop 1 0', 'grow 0', [], [1], [1, 2], [[1, 2]], [null], {}, { a: 1 }, 'M0 0', 'star 0 0', 'circle -5', '{n}', '1 2 3 #000', '__proto__'];
const props = 'x y s o rot spin fill stroke sw glow shadow blur trim dash in out fall rep along p n k osc at loop show depth d pts text size font weight wrap split stagger anchor el ref r w h cr id cam follow bg mblur'.split(' ');
const objects = (o, out = []) => { if (o && typeof o === 'object') { out.push(o); for (const v of Object.values(o)) objects(v, out); } return out; };

const faults = new Map(), end = Date.now() + seconds * 1000;
let total = 0, drawn = 0, rejected = 0;
while (Date.now() < end) {
  const scene = structuredClone(pick(bases)), changes = [];
  for (let i = 0; i < 1 + Math.floor(rnd() * 2); i++) {
    const target = pick(objects(scene)), key = Array.isArray(target) ? pick(Object.keys(target)) : rnd() < 0.6 ? pick(props) : pick(Object.keys(target));
    if (key === undefined) continue;
    target[key] = structuredClone(pick(junk));
    changes.push(`${key}=${JSON.stringify(target[key])}`);
  }
  const fault = (what) => { const f = faults.get(what) ?? { count: 0, example: changes.join(' ') }; f.count++; faults.set(what, f); };
  total++;
  try {
    const c = compileScene(scene);
    for (const t of [0, c.dur * 0.37, c.dur]) {
      const svg = c.svgAt(t, 0.1), bad = /NaN|undefined|Infinity|\[object|null/.exec(svg);
      if (bad) { fault(`"${bad[0]}" in the SVG`); break; }
      if (svg.length < 400_000) { writeFileSync(last, svg); new Resvg(svg, { font: { loadSystemFonts: false } }).render(); }
    }
    drawn++;
  } catch (err) { if (err instanceof SceneError) rejected++; else fault(String(err.message).slice(0, 120)); }
}
rmSync(last, { force: true });
console.log(`${total} scenes: ${drawn} drawn, ${rejected} rejected with a clear error, ${faults.size} kinds of fault`);
for (const [what, f] of [...faults].slice(0, 20)) console.log(`  ${f.count}x ${what}   e.g. ${f.example}`);
if (faults.size) process.exitCode = 1;
