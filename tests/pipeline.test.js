import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { cleanStale, createVideo, findRife, pickGpu, probe, rifeBytes, ROOT, run, tempName } from '../src/pipeline.js';

const dir = mkdtempSync(join(tmpdir(), 'lve-test-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const scene = { size: [320, 180], fps: 30, dur: 1, bg: '#204080', el: [{ id: 'c', t: 'circle', r: 30, y: 90, fill: '#ffffff', k: { 0: { x: 40 }, 1: { x: 280, e: 'lin' } } }] };

/** Read one pixel of one frame back out of a finished mp4. */
async function pixel(file, frame, x, y) {
  const out = join(dir, `px-${frame}-${x}.raw`);
  await run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', `select=eq(n\\,${frame}),scale=in_color_matrix=bt709:in_range=tv,format=rgb24,crop=2:2:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', out]);
  const { readFileSync } = await import('node:fs');
  return [...readFileSync(out).subarray(0, 3)];
}
const close = (got, want, eps = 8) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= eps, `pixel ${got} is not close to ${want}`));

test('vector mode writes a web-compatible mp4 with the right pixels', async () => {
  const r = await createVideo(scene, { output: join(dir, 'v.mp4') });
  const p = await probe(r.path);
  assert.deepEqual([p.codec, p.pix_fmt, p.width, p.height, p.frames, p.duration, p.audio], ['h264', 'yuv420p', 320, 180, 30, 1, false]);
  close(await pixel(r.path, 15, 160, 90), [255, 255, 255]);
  close(await pixel(r.path, 15, 20, 20), [0x20, 0x40, 0x80]);
});

test('audio is padded to the video length, and a missing file is a clear error', async () => {
  const wav = join(dir, 'a.wav');
  await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=440:duration=0.3', wav]);
  const p = await probe((await createVideo({ ...scene, audio: wav }, { output: join(dir, 'a.mp4') })).path);
  assert.equal(p.audio, true);
  assert.ok(Math.abs(p.duration - 1) < 0.1);
  await assert.rejects(createVideo({ ...scene, audio: join(dir, 'nope.wav') }, { output: join(dir, 'b.mp4') }), /audio file not found/);
});

test('a failed encode rejects promptly and leaves no partial file', { timeout: 30_000 }, async () => {
  await assert.rejects(createVideo(scene, { output: join(dir, 'bad.mp4'), preset: 'not-a-preset' }));
  assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith('bad')), []);
});

test('RIFE failure falls back to vector mode and says so', async () => {
  process.env.RIFE_PATH = join(dir, 'missing.exe');
  try {
    const r = await createVideo(scene, { output: join(dir, 'f.mp4'), mode: 'hybrid' });
    assert.equal(r.mode, 'vector');
    assert.match(r.notes.join(), /RIFE/);
  } finally { delete process.env.RIFE_PATH; }
});

test('hybrid mode runs real RIFE and cleans up its frames', { skip: !findRife() && 'RIFE is not installed' }, async () => {
  const r = await createVideo(scene, { output: join(dir, 'h.mp4'), mode: 'hybrid' });
  assert.equal(r.mode, 'hybrid');
  assert.equal((await probe(r.path)).frames, 30);
  assert.deepEqual(readdirSync(join(ROOT, 'interpolated')).filter((f) => f.startsWith(`job-${process.pid}-`)), []);
});

test('MCP server: small text replies, real file, useful errors, no overwriting', { timeout: 60_000 }, async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src', 'mcp.js')], stderr: 'inherit' }));
  try {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), ['create_video', 'preview_video', 'scene_guide']);
    const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); assert.equal(r.content.length, 1); assert.equal(r.content[0].type, 'text'); return { error: !!r.isError, text: r.content[0].text }; };

    const made = await call('create_video', { scene, output: join(dir, 'm.mp4') });
    assert.equal(made.error, false, made.text);
    assert.ok(made.text.length < 600, `reply is ${made.text.length} characters`);
    assert.ok(existsSync(JSON.parse(made.text).path));

    const asString = await call('create_video', { scene: JSON.stringify(scene), output: join(dir, 'm2.mp4') });
    assert.equal(asString.error, false, asString.text);

    const bad = await call('create_video', { scene: { dur: 1, el: [{ t: 'circel', r: 4 }] } });
    assert.ok(bad.error && /unknown type/.test(bad.text));

    writeFileSync(join(dir, 'keep.mp4'), 'precious');
    const blocked = await call('create_video', { scene, output: join(dir, 'keep.mp4') });
    assert.ok(blocked.error && /refusing to overwrite/.test(blocked.text));
    assert.equal(statSync(join(dir, 'keep.mp4')).size, 8);

    rmSync(join(ROOT, 'output', 'preview.jpg'), { force: true }); // an old sheet must not pass for a new one
    const sheet = await call('preview_video', { scene, times: [0, 0.5] });
    assert.equal(sheet.error, false, sheet.text);
    const { path } = JSON.parse(sheet.text), { width, height } = await probe(path);
    assert.deepEqual([width, height], [644, 180]); // two 320x180 frames and a 4px gap
    for (const [x, want] of [[40, [255, 255, 255]], [160, [0x20, 0x40, 0x80]], [324 + 160, [255, 255, 255]], [324 + 40, [0x20, 0x40, 0x80]]]) close(await pixel(path, 0, x, 90), want, 14);
    assert.match((await call('scene_guide', {})).text, /create_video|"el"/);
  } finally { await client.close(); }
});

test('motion blur smears a moving edge but leaves still areas exact', async () => {
  const fast = { ...scene, mblur: 1, el: [{ ...scene.el[0], k: { 0: { x: -200 }, 1: { x: 520, e: 'lin' } } }] };
  const sharp = await createVideo({ ...fast, mblur: 0 }, { output: join(dir, 's.mp4') }), soft = await createVideo(fast, { output: join(dir, 'mb.mp4') });
  close(await pixel(soft.path, 15, 20, 20), [0x20, 0x40, 0x80]);
  const row = async (f) => Promise.all([176, 182, 188, 194, 200].map(async (x) => (await pixel(f, 15, x, 90))[0]));
  const partial = (v) => v.filter((r) => r > 60 && r < 225).length;
  assert.ok(partial(await row(soft.path)) > partial(await row(sharp.path)), 'blurred edge should have more in-between values');
});

test('the discrete GPU is chosen over a built-in one listed first', () => {
  const list = (...names) => names.map((n, i) => `[${i} ${n}]  queueC=1[2]\n[${i} ${n}]  fp16-p/s/a=1/1/1`).join('\n');
  assert.equal(pickGpu(list('AMD Radeon 780M Graphics', 'NVIDIA GeForce RTX 5070 Laptop GPU')), '1');
  assert.equal(pickGpu(list('Intel(R) UHD Graphics', 'AMD Radeon RX 7800 XT')), '1');
  assert.equal(pickGpu(list('Apple M3')), undefined);
  assert.equal(pickGpu(''), undefined);
});

test('leftovers of a killed render are removed; live renders and other files are not', async () => {
  const { mkdirSync } = await import('node:fs');
  const { spawnSync } = await import('node:child_process');
  const gone = spawnSync(process.execPath, ['-e', '']).pid, out = join(dir, 'stale'), work = join(dir, 'work');
  mkdirSync(join(work, `job-${gone}-abcdef`, 'in'), { recursive: true });
  mkdirSync(join(work, `job-${process.pid}-abcdef`)); mkdirSync(out);
  const live = tempName('mp4'), dead = (ext) => tempName(ext).replace(process.pid, gone);
  // The user's own files keep their names even when they look a little like ours.
  const keep = [live, `holiday.${gone}.part.mp4`, 'trip.20241219.part.mp4', 'c.part.mp4', 'mine.mp4'], folder = dead('mp4');
  for (const f of [dead('mp4'), dead('wav'), ...keep]) writeFileSync(join(out, f), 'x');
  mkdirSync(join(out, folder));
  await cleanStale(out, work);
  assert.deepEqual(readdirSync(out).sort(), [...keep, folder].sort());
  assert.deepEqual(readdirSync(work), [`job-${process.pid}-abcdef`]);
});

test('the MCP server survives a render process that is killed', { timeout: 60_000 }, async () => {
  const { execFileSync } = await import('node:child_process');
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src', 'mcp.js')], stderr: 'inherit' });
  await client.connect(transport);
  try {
    const long = client.callTool({ name: 'create_video', arguments: { scene: { ...scene, size: [1920, 1080], dur: 60 }, output: join(dir, 'killed.mp4') } });
    const children = () => (process.platform === 'win32'
      ? execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${transport.pid} and Name='node.exe'").ProcessId`], { encoding: 'utf8' })
      : execFileSync('pgrep', ['-P', String(transport.pid)], { encoding: 'utf8' })).trim().split(/\s+/).filter(Boolean).map(Number);
    let pids = [];
    // The wait between checks lets the request leave this process.
    for (let i = 0; i < 20 && !pids.length; i++) { await new Promise((r) => setTimeout(r, 150)); pids = children(); }
    assert.equal(pids.length, 1, 'expected one render process');
    process.kill(pids[0], 'SIGKILL');
    assert.equal((await long).isError, true);
    const next = await client.callTool({ name: 'create_video', arguments: { scene, output: join(dir, 'after.mp4') } });
    assert.ok(!next.isError, next.content[0].text);
  } finally { await client.close(); }
});

test('fewer workers start for large frames or low memory, but always at least one', async () => {
  const { workerCount } = await import('../src/raster.js');
  const hd = 1280 * 720 * 4, uhd = 3840 * 2160 * 4;
  assert.equal(workerCount(hd, { free: 16e9, cores: 16 }), 12);
  assert.equal(workerCount(uhd, { free: 32e9, cores: 16 }), 5);
  assert.equal(workerCount(uhd, { free: 1e9, cores: 16 }), 1);
  assert.equal(workerCount(hd, { free: 16e9, cores: 2 }), 1);
});

test('RIFE modes refuse scenes whose images could fill the disk, and use vector mode instead', { skip: !findRife() && 'RIFE is not installed' }, async () => {
  assert.ok(rifeBytes(3840, 2160, 21_600) > 500e9);
  // Small enough to render quickly as vectors, but above the limit as raw images.
  const r = await createVideo({ ...scene, size: [1920, 1080], fps: 120, dur: 20, el: [] }, { output: join(dir, 'big.mp4'), mode: 'hybrid' });
  assert.equal(r.mode, 'vector');
  assert.match(r.notes.join(), /GB of temporary images/);
});

test('cancelling a call stops its render, leaves nothing running and frees the server', { timeout: 60_000 }, async (t) => {
  const { execFileSync } = await import('node:child_process');
  const client = new Client({ name: 'test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src', 'mcp.js')], stderr: 'inherit' });
  await client.connect(transport);
  // Every process started by this server, directly or not. Recorded while the render runs, because orphans lose their parent.
  // Process numbers are reused: a program whose parent is long gone can seem to belong to us, so a child must also be younger.
  const family = () => {
    const rows = process.platform === 'win32'
      ? execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $(if ($_.CreationDate) { $_.CreationDate.Ticks } else { 0 }) $($_.Name)" }'], { encoding: 'utf8' })
      : execFileSync('ps', ['-eo', 'pid=,ppid=,comm='], { encoding: 'utf8' }).replace(/^(\s*\d+\s+\d+)/gm, '$1 0');
    const all = rows.trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/)), found = new Map(), todo = [String(transport.pid)], born = new Map(all.map(([pid, , time]) => [pid, BigInt(time)]));
    while (todo.length) { const parent = todo.pop(); for (const [pid, ppid, time, name] of all) if (ppid === parent && !found.has(pid) && BigInt(time) >= (born.get(parent) ?? 0n)) { found.set(pid, name); todo.push(pid); } }
    return found;
  };
  const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
  try {
    const stop = new AbortController();
    const long = client.callTool({ name: 'create_video', arguments: { scene: { ...scene, size: [1920, 1080], dur: 120, mblur: 1 }, output: join(dir, 'cancel.mp4') } }, undefined, { signal: stop.signal });
    long.catch(() => {});
    let started = new Map();
    for (let i = 0; i < 20 && ![...started.values()].some((n) => /ffmpeg/.test(n)); i++) { await new Promise((r) => setTimeout(r, 200)); started = family(); }
    assert.ok([...started.values()].some((n) => /ffmpeg/.test(n)), 'the render should have started ffmpeg');
    assert.match((await client.callTool({ name: 'scene_guide', arguments: {} }, undefined, { timeout: 5000 })).content[0].text, /"el"/); // not queued behind a render
    stop.abort();
    await assert.rejects(long);
    // Its partial file goes too, without waiting for another render in the same folder.
    const partial = () => readdirSync(dir).filter((f) => f.startsWith('.lve-'));
    for (let i = 0; i < 50 && partial().length; i++) await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(partial(), []);
    const next = await client.callTool({ name: 'create_video', arguments: { scene, output: join(dir, 'next.mp4') } }, undefined, { timeout: 20_000 });
    assert.ok(!next.isError, next.content[0].text);
    // On a busy computer a stopped process can need a moment to go. One that stays still fails the test.
    const left = () => [...started].filter(([pid]) => alive(pid)), since = Date.now(), first = left();
    while (left().length && Date.now() - since < 10_000) await new Promise((r) => setTimeout(r, 50));
    if (first.length) t.diagnostic(`${first.map(([, name]) => name).join(', ')} needed ${Date.now() - since} ms more to end`);
    assert.deepEqual(left(), [], 'processes of the cancelled render are still running');
    assert.ok(!existsSync(join(dir, 'cancel.mp4')));
  } finally { await client.close(); }
});

test('a render longer than the client timeout finishes, because progress keeps it waiting', { timeout: 90_000 }, async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src', 'mcp.js')], stderr: 'inherit' }));
  try {
    let beats = 0;
    const started = Date.now(), long = { ...scene, size: [1920, 1080], fps: 60, dur: 40, mblur: 0.5 };
    const r = await client.callTool({ name: 'create_video', arguments: { scene: long, output: join(dir, 'long.mp4') } }, undefined, { timeout: 4000, resetTimeoutOnProgress: true, onprogress: () => { beats++; } });
    assert.ok(!r.isError, r.content[0].text);
    assert.ok(Date.now() - started > 4000, 'the render was too short to test this');
    assert.ok(beats >= 1);
  } finally { await client.close(); }
});

test('a missing ffmpeg is explained', async () => {
  const { execFileSync } = await import('node:child_process');
  const file = join(dir, 'noffmpeg.json');
  writeFileSync(file, JSON.stringify(scene));
  assert.throws(() => execFileSync(process.execPath, [join(ROOT, 'src', 'cli.js'), 'render', file, '-o', join(dir, 'none.mp4')], { env: { ...process.env, FFMPEG_PATH: 'no-such-ffmpeg' }, stdio: 'pipe', timeout: 30_000 }), (e) => /Install ffmpeg/.test(e.stderr.toString()));
  assert.deepEqual(readdirSync(dir).filter((f) => /none|^\.lve/.test(f)), []);
});
