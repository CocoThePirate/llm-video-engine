// Benchmark runner. Renders one scene at a time so timings are comparable, then audits the results.
// Usage: node scripts/bench.js [--label iter-1] [--mode vector] [--runs 3] [name ...]
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, basename } from 'node:path';
import { createVideo, probe, run, ROOT } from '../src/pipeline.js';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : args.splice(i, 2)[1]; };
const label = opt('label', 'dev'), mode = opt('mode', 'vector'), runs = Number(opt('runs', 3));
const dir = join(ROOT, 'benchmarks');
const names = args.length ? args : readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => basename(f, '.json'));
const shots = join(ROOT, 'output', 'audit');
mkdirSync(shots, { recursive: true });

// Claude's tokenizer is not available offline. Dense JSON runs at roughly 3 characters per token,
// so treat this as an estimate that is only good for comparing one version with another.
const estTokens = (text) => Math.ceil(text.length / 3);

const results = [];
for (const name of names) {
  const spec = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
  const output = join(ROOT, 'output', `${name}${mode === 'vector' ? '' : `-${mode}`}.mp4`);
  const times = [];
  let r;
  for (let i = 0; i < runs; i++) { r = await createVideo(spec, { output, mode }); times.push(r.seconds); }
  times.sort((a, b) => a - b);
  results.push({ name, tokens: estTokens(JSON.stringify(spec)), duration: r.duration, frames: r.frames, seconds: times[Math.floor(times.length / 2)], kb: Math.round(r.bytes / 1024), mode: r.mode, notes: r.notes, path: r.path });
}

// Timing is finished, so the audits can share the machine.
await Promise.all(results.map(async (r) => {
  const info = await probe(r.path);
  r.ok = info.codec === 'h264' && info.pix_fmt === 'yuv420p' && info.frames === r.frames && Math.abs(info.duration - r.duration) < 0.05;
  const picks = [1, 2, 3].map((i) => `eq(n\\,${Math.round((r.frames * i) / 4)})`).join('+');
  r.sheet = join(shots, `${basename(r.path, '.mp4')}.jpg`);
  await run('ffmpeg', ['-v', 'error', '-y', '-i', r.path, '-vf', `select='${picks}',scale='min(720,iw)':-2:in_color_matrix=bt709:out_color_matrix=bt601:out_range=pc,tile=1x3`, '-frames:v', '1', '-q:v', '6', r.sheet], { timeout: 60_000 });
}));

for (const r of results) console.log(`${r.name.padEnd(12)} ~${String(r.tokens).padStart(4)} tok  ${String(r.seconds).padStart(6)}s  ${(r.duration / r.seconds).toFixed(1).padStart(5)}x realtime  ${String(r.kb).padStart(5)} KB  ${r.ok ? 'ok' : 'BAD FILE'}${r.notes ? `  ${r.notes}` : ''}`);
const log = join(ROOT, 'benchmarks', 'history.jsonl');
if (label !== 'dev') writeFileSync(log, `${existsSync(log) ? readFileSync(log, 'utf8') : ''}${JSON.stringify({ label, mode, results: results.map(({ path, sheet, ...r }) => r) })}\n`);
if (results.some((r) => !r.ok)) process.exitCode = 1;
