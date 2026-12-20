// Hard cuts between scenes in the modes that interpolate frames.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileScene } from '../src/scene.js';
import { createVideo, findRife } from '../src/pipeline.js';

const scene = { size: [320, 180], fps: 30, scenes: [
  { dur: 0.5, bg: '#123456', el: [{ t: 'circle', r: 30, x: 80, y: 90, fill: '#ff8800' }] },
  { dur: 0.7, bg: '#f4e8c8', in: 'cut', el: [{ t: 'rect', w: 60, h: 60, x: 220, y: 90, fill: '#225588' }] },
  { dur: 0.4, bg: '#0b3d2e', in: 'fade 0.2', el: [] }, { dur: 0.4, bg: '#ffffff', in: 'cut', el: [] }] };

test('a scene knows its hard cuts', () => {
  assert.deepEqual(compileScene(scene).cuts, [0.5, 1.6]);
  assert.deepEqual(compileScene({ dur: 1, el: [] }).cuts, []);
});

test('interpolation does not melt two scenes together at a cut', { skip: !findRife() && 'RIFE is not installed' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cuts-'));
  try {
    const exact = (await createVideo(scene, { output: join(dir, 'vector.mp4') })).path;
    for (const mode of ['hybrid', 'rife']) {
      const made = await createVideo(scene, { output: join(dir, `${mode}.mp4`), mode });
      assert.equal(made.mode, mode); assert.equal(made.frames, 60);
      const { stdout } = spawnSync('ffmpeg', ['-hide_banner', '-i', made.path, '-i', exact, '-lavfi', '[0:v][1:v]psnr=stats_file=-', '-f', 'null', '-'], { encoding: 'utf8' });
      const dB = [...stdout.matchAll(/psnr_avg:(inf|[\d.]+)/g)].map((m) => (m[1] === 'inf' ? 99 : Number(m[1]))); assert.equal(dB.length, 60);
      for (const cut of [15, 48]) for (const f of [cut - 1, cut, cut + 1]) assert.ok(dB[f] > 30, `${mode}, frame ${f}: ${dB[f]} dB`);
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});
