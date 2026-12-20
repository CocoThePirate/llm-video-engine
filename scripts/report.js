// Build BENCHMARKS.md from benchmarks/history.jsonl.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../src/pipeline.js';

const rows = readFileSync(join(ROOT, 'benchmarks', 'history.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const vector = rows.filter((r) => r.mode === 'vector'), other = rows.filter((r) => r.mode !== 'vector');
const names = [...new Set(vector.flatMap((r) => r.results.map((x) => x.name)))];
const get = (row, name) => row.results.find((x) => x.name === name);
const table = (title, cell) => `## ${title}\n\n| cycle | ${names.join(' | ')} |\n|---|${names.map(() => '---:').join('|')}|\n${vector.map((r) => `| ${r.label} | ${names.map((n) => { const x = get(r, n); return x ? cell(x) : '-'; }).join(' | ')} |`).join('\n')}\n`;
const modes = other.length ? `## RIFE modes (single runs)\n\n| cycle | mode | ${names.join(' | ')} |\n|---|---|${names.map(() => '---:').join('|')}|\n${other.map((r) => `| ${r.label} | ${r.mode} | ${names.map((n) => { const x = get(r, n); return x ? `${x.seconds}s` : '-'; }).join(' | ')} |`).join('\n')}\n` : '';
writeFileSync(join(ROOT, 'BENCHMARKS.md'), `# Benchmarks

1280x720 at 60 fps, vector mode, median of 3 full renders including encoding, on a laptop with a Ryzen 9 270 and an RTX 5070.
Regenerate with \`npm run bench -- --label NAME\` and then \`npm run report\`.

Token counts are estimates (3 characters per token), because Claude's tokenizer is not available offline. Use them to compare cycles, not as exact counts.

${table('Scene size (estimated tokens)', (x) => x.tokens)}
${table('Render time (seconds)', (x) => x.seconds)}
${table('File size (KB)', (x) => x.kb)}
${modes}`);
