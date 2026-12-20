import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { synthesize } from '../src/audio.js';
import { createVideo, probe } from '../src/pipeline.js';
import { compileScene } from '../src/scene.js';

const peak = (pcm, from = 0, to = pcm.length) => { let m = 0; for (let i = from; i < to; i++) m = Math.max(m, Math.abs(pcm[i])); return m / 32767; };

test('music beds are audible, unclipped, the right length and repeatable', () => {
  for (const music of ['calm', 'upbeat', 'tense']) {
    const pcm = synthesize({ music }, 6);
    assert.equal(pcm.length, 6 * 48000 * 2);
    const p = peak(pcm);
    assert.ok(p > 0.1 && p < 0.96, `${music} peak ${p}`);
    assert.ok(peak(pcm, pcm.length - 200) < 0.02, `${music} ends abruptly`);
    assert.deepEqual(synthesize({ music }, 6), pcm);
  }
});

test('effects start on time, even when many overlap', () => {
  for (const name of ['pop', 'whoosh', 'click', 'ding', 'thud', 'rise']) {
    const pcm = synthesize({ sfx: { 1: name } }, 2);
    assert.equal(peak(pcm, 0, 95000), 0, `${name} early`);
    assert.ok(peak(pcm, 96000) > 0.05, `${name} silent`);
  }
  assert.ok(peak(synthesize({ music: 'upbeat', sfx: { 1: Array(12).fill('thud') } }, 2)) <= 0.96);
});

test('no sound is cut off while it is still loud, not even by the end of the video', () => {
  for (const name of ['pop', 'whoosh', 'click', 'ding', 'thud', 'rise']) {
    const pcm = synthesize({ sfx: { 0: name } }, 2); let last = pcm.length - 1; while (last > 0 && !pcm[last]) last--;
    assert.ok(Math.max(...pcm.slice(last - 9, last + 1).map(Math.abs)) < 60, `${name} ends at ${Math.max(...pcm.slice(last - 9, last + 1).map(Math.abs))} of 32767`);
    const late = synthesize({ sfx: { 1.95: name } }, 2);
    assert.ok(Math.max(...late.slice(-8).map(Math.abs)) < 60, `${name} is cut off by the end of the video`);
    assert.ok(late.some((v) => Math.abs(v) > 1000) || name === 'rise' || name === 'whoosh', `${name} can still be heard`);
  }
});

test('the bass notes of the upbeat bed end without a click', () => {
  // A click is a bend in the wave far sharper than those just before it.
  const pcm = synthesize({ music: 'upbeat' }, 12), beat = 60 / 116, ends = [0, 1.5, 2, 3.5].flatMap((b) => [1, 2, 3].map((bar) => (bar * 4 + b + 1.4) * beat));
  const bend = (i) => Math.abs(pcm[2 * i] - 2 * pcm[2 * i - 2] + pcm[2 * i - 4]);
  for (const t of ends) { const at = Math.round(t * 48_000), around = Array.from({ length: 400 }, (_, i) => bend(at - 500 + i)).sort((a, b) => a - b)[380], here = Math.max(...Array.from({ length: 7 }, (_, i) => bend(at - 3 + i))); assert.ok(here < around * 2 + 60, `a click at ${t.toFixed(3)} s: ${here} against ${around} before`); }
});

test('mistakes are explained, and a full render has sound and leaves no temporary files', async () => {
  assert.throws(() => compileScene({ dur: 1, el: [], audio: { music: 'jazz', sfx: { 1: 'bang' } } }), /audio\.music must be[\s\S]*audio\.sfx/);
  const dir = mkdtempSync(join(tmpdir(), 'lve-audio-'));
  try {
    const r = await createVideo({ size: [160, 90], dur: 1, el: [{ t: 'circle', r: 20, x: 80, y: 45 }], audio: { music: 'calm', sfx: { 0.2: 'pop' } } }, { output: join(dir, 'a.mp4') });
    assert.equal((await probe(r.path)).audio, true);
    assert.deepEqual(readdirSync(dir), ['a.mp4']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
