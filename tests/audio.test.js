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

test('mistakes are explained, and a full render has sound and leaves no temporary files', async () => {
  assert.throws(() => compileScene({ dur: 1, el: [], audio: { music: 'jazz', sfx: { 1: 'bang' } } }), /audio\.music must be[\s\S]*audio\.sfx/);
  const dir = mkdtempSync(join(tmpdir(), 'lve-audio-'));
  try {
    const r = await createVideo({ size: [160, 90], dur: 1, el: [{ t: 'circle', r: 20, x: 80, y: 45 }], audio: { music: 'calm', sfx: { 0.2: 'pop' } } }, { output: join(dir, 'a.mp4') });
    assert.equal((await probe(r.path)).audio, true);
    assert.deepEqual(readdirSync(dir), ['a.mp4']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
