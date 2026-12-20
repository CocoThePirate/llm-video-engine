// One render in its own process, started by the MCP server: JSON in on stdin, JSON out on stdout.
import { readFileSync } from 'node:fs';
import { createVideo, previewSheet } from './pipeline.js';

try {
  const { op, scene, options } = JSON.parse(readFileSync(0, 'utf8'));
  const result = await (op === 'preview' ? previewSheet : createVideo)(scene, options);
  console.log(JSON.stringify({ result }));
} catch (err) {
  console.log(JSON.stringify({ error: String(err.message).slice(0, 2000) }));
}
