import test from 'node:test';
import { explainCrash } from '../src/pipeline.js';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { cleanStale, createVideo, previewSheet, ROOT } from '../src/pipeline.js';

const scene = { dur: 0.5, size: [64, 64], el: [{ t: 'circle', r: 9, x: 32, y: 32 }] }, windows = process.platform === 'win32';
const folder = (t) => { const dir = mkdtempSync(join(tmpdir(), 'lve-usage-')); t.after(() => rmSync(dir, { recursive: true, force: true })); writeFileSync(join(dir, 'scene.json'), JSON.stringify(scene)); return dir; };
const cli = (...args) => { const r = spawnSync(process.execPath, [join(ROOT, 'src', 'cli.js'), ...args], { encoding: 'utf8', timeout: 60_000 }); return { code: r.status, text: r.stdout + r.stderr }; };

test('a wrong output path is refused before any work, in words that help', async (t) => {
  const dir = folder(t), long = { ...scene, dur: 300 }, began = performance.now();
  if (windows) for (const name of ['Teil: 1.mp4', 'Warum?.mp4']) await assert.rejects(createVideo(long, { output: join(dir, name) }), /contains "[:?]", which Windows does not allow in file names/);
  await assert.rejects(createVideo(long, { output: join(dir, 'scene.json', 'a.mp4') }), /cannot create the folder .*choose another output path/);
  for (const crf of [NaN, -5, 99]) await assert.rejects(createVideo(long, { output: join(dir, 'a.mp4'), crf }), /crf must be 0 to 51/);
  assert.ok(performance.now() - began < 20_000);
});

test('previews: only sensible times, only pictures, and never in place of a video', async (t) => {
  const dir = folder(t), output = join(dir, 'a.jpg');
  for (const times of [[NaN], [-1], [99], [], Array(13).fill(0)]) await assert.rejects(previewSheet(scene, { output, times }), /times must be 1 to 12 numbers of seconds from 0 to 0.5/);
  writeFileSync(join(dir, 'keep.mp4'), 'a video'); await assert.rejects(previewSheet(scene, { output: join(dir, 'keep.mp4') }), /must end in \.jpg/); assert.equal(readFileSync(join(dir, 'keep.mp4'), 'utf8'), 'a video');
  assert.equal((await previewSheet(scene, { output, times: [0, 0.5] })).path, output); assert.ok(statSync(output).size > 200);
  chmodSync(output, 0o444);
  const again = await previewSheet(scene, { output }); if (windows) { assert.equal(again.path, join(dir, 'a-2.jpg')); assert.match(again.notes.join(), /could not be replaced.*saved as/); }
  chmodSync(output, 0o666); assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith('.lve')), []);
});

test('two servers do not see each other\'s previews, and old previews are tidied', async (t) => {
  const start = async () => { const c = new Client({ name: 'usage', version: '1' }); await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src', 'mcp.js')] })); t.after(() => c.close()); return c; };
  const look = async (c, bg) => JSON.parse((await c.callTool({ name: 'preview_video', arguments: { scene: { ...scene, bg } } })).content[0].text).path;
  const [a, b] = await Promise.all([start(), start()]), [red, blue, green] = await Promise.all([look(a, '#f00'), look(b, '#00f'), look(a, '#0f0')]);
  t.after(() => { for (const f of [red, blue, green]) rmSync(f, { force: true }); });
  assert.equal(new Set([red, blue, green]).size, 3); assert.notDeepEqual(readFileSync(red), readFileSync(green)); const first = readFileSync(red); await look(b, '#0f0'); assert.deepEqual(readFileSync(red), first);
  const gone = spawnSync(process.execPath, ['-e', '']).pid, old = join(ROOT, 'output', `preview-mcp-${gone}-3-2.jpg`); writeFileSync(old, 'x');
  await cleanStale(folder(t)); assert.ok(!existsSync(old)); assert.ok(existsSync(red)); // the servers are still running
});

test('the command line says what it does not understand', (t) => {
  const dir = folder(t), file = join(dir, 'scene.json'), jpg = join(dir, 'b.jpg');
  for (const [args, text] of [[['render', dir], /is a folder, not a scene file/], [['render', file, file], /one scene at a time/], [['render', file, '--times', '1'], /--times only works with preview/], [['preview', file, '--crf', '20'], /--crf only works with render/], [['preview', file, '-o', jpg, '--times', 'abc'], /times must be .* not NaN/], [['preview', file, '-o', jpg, '--times', '0,,1'], /times must be/], [['render', file, '--crf', 'abc'], /crf must be 0 to 51/], [['render', file, '--crf', ''], /crf must be 0 to 51/], [['render', file, '-o', join(dir, '.mp4')], /needs a name before \.mp4/]]) {
    const r = cli(...args); assert.equal(r.code, 1, args.join(' ')); assert.match(r.text, text);
  }
  assert.ok(!existsSync(jpg));
});

test('a stopped render leaves nothing behind', (t) => {
  const dir = folder(t), code = `import { createVideo, stopAll } from ${JSON.stringify(new URL('../src/pipeline.js', import.meta.url).href)}; setTimeout(stopAll, 900);
    await createVideo({ dur: 120, audio: { music: 'calm' }, el: [{ t: 'circle', r: 9, x: 32, y: 32 }] }, { output: ${JSON.stringify(join(dir, 'long.mp4'))} }).then(() => console.log('finished'), (e) => console.log('failed:', e.message)); process.exit();`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 60_000 }); assert.match(r.stdout, /failed: cancelled/, r.stdout + r.stderr); assert.deepEqual(readdirSync(dir), ['scene.json']);
});

test('a crash of the drawing library is explained in terms of the scene', () => {
  assert.match(explainCrash("node.exe exited with code 3221226505: thread '<unnamed>' panicked at C:\\x\\geom.rs:27:61:"), /^The drawing library crashed on this scene.*then render again\.$/);
  assert.equal(explainCrash('render took too long'), 'render took too long');
});
