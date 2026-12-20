#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createVideo, previewSheet } from './pipeline.js';

const USAGE = `Usage:
  node src/cli.js render <scene.json> [-o out.mp4] [--mode vector|hybrid|rife] [--crf 18]
  node src/cli.js preview <scene.json> [-o sheet.jpg] [--times 0,1.5,3]
Use - as the file name to read the scene from standard input.`;

/** Read a scene file in UTF-8, or in UTF-16, which older versions of PowerShell write. */
function readScene(file) {
  const name = file === '-' ? 'standard input' : file;
  let bytes;
  try { bytes = readFileSync(file === '-' ? 0 : file); } catch (err) { throw err.code === 'ENOENT' ? new Error(`cannot find ${name}`) : err; }
  if (bytes[0] === 0xfe && bytes[1] === 0xff && bytes.length % 2 === 0) bytes.swap16();
  const text = bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '');
  if (!text.trim()) throw new Error(`${name} is empty`);
  try { return JSON.parse(text); } catch (err) { throw new Error(`${name} is not valid JSON: ${err.message}`); }
}

try {
  const { values: v, positionals: [command, file] } = parseArgs({ allowPositionals: true, options: { output: { type: 'string', short: 'o' }, mode: { type: 'string' }, crf: { type: 'string' }, times: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
  if (v.help) { console.log(USAGE); process.exit(0); }
  if (!['render', 'preview'].includes(command) || !file) { console.error(USAGE); process.exit(2); }
  const scene = readScene(file);
  const result = command === 'render'
    ? await createVideo(scene, { output: v.output, mode: v.mode, crf: v.crf && Number(v.crf) })
    : await previewSheet(scene, { output: v.output, times: v.times?.split(',').map(Number) });
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
