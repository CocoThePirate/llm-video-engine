// Scene files as Windows tools write them, and output names that cannot be used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createVideo, previewSheet, probe, ROOT } from '../src/pipeline.js';

const dir = mkdtempSync(join(tmpdir(), 'lve-files-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));
const scene = { size: [64, 64], fps: 30, dur: 0.2, el: [{ t: 'text', text: 'é', x: 30, y: 30 }] };
const cli = (file, out) => execFileSync(process.execPath, [join(ROOT, 'src', 'cli.js'), 'render', file, '-o', out], { stdio: 'pipe', timeout: 30_000, encoding: 'utf8' });

test('scene files in UTF-16, as older PowerShell writes them, are read', () => {
  const le = Buffer.from(`\uFEFF${JSON.stringify(scene)}\r\n`, 'utf16le');
  for (const [name, bytes] of [['le', le], ['be', Buffer.from(le).swap16()]]) {
    const file = join(dir, `${name}.json`); writeFileSync(file, bytes);
    assert.equal(JSON.parse(cli(file, join(dir, `${name}.mp4`))).frames, 6);
  }
});

test('files that hold no scene are named in the error', () => {
  for (const [text, want] of [['', /none\.json is empty/], ['{"dur":', /none\.json is not valid JSON/], [undefined, /cannot find .*none\.json/]]) {
    const file = join(dir, 'none.json'); if (text === undefined) rmSync(file); else writeFileSync(file, text);
    assert.throws(() => cli(file, join(dir, 'none.mp4')), (err) => want.test(err.stderr));
  }
});

test('an output name that is a folder is refused before anything is drawn', async () => {
  for (const [make, name] of [[createVideo, 'a.mp4'], [previewSheet, 'a.jpg']]) { mkdirSync(join(dir, name)); await assert.rejects(make(scene, { output: join(dir, name) }), /is a folder/); }
});

test('a video that is open elsewhere is not lost: the new one is saved beside it', { skip: process.platform !== 'win32', timeout: 60_000 }, async () => {
  const out = join(dir, 'open.mp4'); writeFileSync(out, 'old'); writeFileSync(join(dir, 'open-2.mp4'), 'mine');
  const player = spawn('powershell', ['-NoProfile', '-Command', '$f = [IO.File]::Open($env:LVE_FILE, "Open", "Read", "Read"); "ready"; [void][Console]::In.ReadLine(); $f.Close()'], { env: { ...process.env, LVE_FILE: out }, stdio: ['pipe', 'pipe', 'ignore'] });
  try {
    await new Promise((ok, fail) => { player.stdout.once('data', ok); player.once('exit', () => fail(new Error('could not open the file'))); });
    const made = await createVideo(scene, { output: out });
    assert.equal(made.path, join(dir, 'open-3.mp4'));
    assert.match(made.notes.join(), /open\.mp4 could not be replaced/);
    assert.equal((await probe(made.path)).frames, 6);
  } finally { player.stdin.end('\n'); await new Promise((r) => (player.exitCode === null ? player.once('exit', r) : r())); }
  assert.deepEqual([out, join(dir, 'open-2.mp4')].map((f) => readFileSync(f, 'utf8')), ['old', 'mine']);
  assert.ok(existsSync(join(dir, 'open-3.mp4')) && !readdirSync(dir).some((f) => f.startsWith('.lve-')));
});
