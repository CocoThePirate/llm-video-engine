#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createVideo, previewSheet, stopAll } from './pipeline.js';

const USAGE = `Usage:
  node src/cli.js render <scene.json> [-o out.mp4] [--mode vector|hybrid|rife] [--crf 0-51, default 18]
  node src/cli.js preview <scene.json> [-o sheet.jpg] [--times 0,1.5,3]
Use - as the file name to read the scene from standard input.`;

/** Read a scene file in UTF-8, or in UTF-16, which older versions of PowerShell write. */
function readScene(file) {
  const name = file === '-' ? 'standard input' : file;
  let bytes;
  try { bytes = readFileSync(file === '-' ? 0 : file); } catch (err) { throw err.code === 'ENOENT' ? new Error(`cannot find ${name}`) : err.code === 'EISDIR' ? new Error(`${name} is a folder, not a scene file`) : err; }
  if (bytes[0] === 0xfe && bytes[1] === 0xff && bytes.length % 2 === 0) bytes.swap16();
  const text = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '');
  if (!text.trim()) throw new Error(`${name} is empty`);
  try { return JSON.parse(text); } catch (err) { throw new Error(`${name} is not valid JSON: ${err.message}`); }
}

try {
  const { values: v, positionals: [command, file, ...more] } = parseArgs({ allowPositionals: true, options: { output: { type: 'string', short: 'o' }, mode: { type: 'string' }, crf: { type: 'string' }, times: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  if (v.help) { console.log(USAGE); process.exit(0); }
  if (!['render', 'preview'].includes(command) || !file) { console.error(USAGE); process.exit(2); }
  if (more.length) throw new Error(`one scene at a time; not understood: ${more.join(' ')} (put quotes around a path with spaces)`);
  for (const [name, only] of [['times', 'preview'], ['mode', 'render'], ['crf', 'render']]) if (v[name] !== undefined && command !== only) throw new Error(`--${name} only works with ${only}`);
  // Ctrl+C stops ffmpeg and lets the render remove its temporary files. A second one ends at once.
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, stopAll);
  const scene = readScene(file);
  const result = command === 'render'
    ? await createVideo(scene, { output: v.output, mode: v.mode, crf: v.crf === undefined ? undefined : v.crf.trim() ? Number(v.crf) : NaN })
    : await previewSheet(scene, { output: v.output, times: v.times?.split(',').map((t) => (t.trim() ? Number(t) : NaN)) });
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
