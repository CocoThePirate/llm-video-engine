#!/usr/bin/env node
// MCP server (stdio). Returns paths and metrics only, never image or video bytes.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { cleanStale, explainCrash, ROOT, run } from './pipeline.js';

const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const server = new McpServer({ name: 'llm-video-engine', version });

// Models sometimes send the scene as a JSON string; accept both rather than failing the call.
const scene = z.union([z.record(z.string(), z.any()), z.string()]).describe('Scene spec object. Call scene_guide once first if you have not seen the format.');
const parse = (s) => {
  if (typeof s !== 'string') return s;
  try { return JSON.parse(s.replace(/^\uFEFF/, '')); } catch (e) { throw new Error(`scene is not valid JSON: ${e.message}`); }
};

const reply = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] });

// The last previews of every server have names of their own, so that calls at the same time and other Claude sessions do not replace them.
let previews = 0;
const previewFile = () => join(ROOT, 'output', `preview-mcp-${process.pid}-${previews++ % 20}.jpg`);
const tidy = (dir = join(ROOT, 'output')) => cleanStale(dir).catch(() => {});

// Each job runs in its own process: a crash in native rendering code becomes an error reply
// instead of taking the server down, and memory is returned after every render.
async function job(op, scene, options, signal) {
  const work = run(process.execPath, [join(ROOT, 'src', 'job.js')], { timeout: 1_900_000, signal, feed: (write) => write(JSON.stringify({ op, scene, options })) });
  // A cancelled or crashed job cannot tidy up after itself, and its images can be large.
  const out = await work.catch(async (err) => { await tidy(options.output && dirname(options.output)); throw new Error(explainCrash(err.message)); });
  const { error, result } = JSON.parse(out);
  if (error) throw new Error(error);
  return result;
}

// Renders already use every core, so run them one after another. A cancelled call, which includes
// one the client gave up waiting for, stops its render and frees the queue.
let queue = Promise.resolve();
const tool = (fn) => (args, { signal, _meta, sendNotification }) => {
  // Many clients give up after a minute of silence. Regular progress tells them the render is alive.
  const progressToken = _meta?.progressToken, started = Date.now();
  const beat = progressToken !== undefined && setInterval(() => {
    const seconds = Math.round((Date.now() - started) / 1000);
    sendNotification({ method: 'notifications/progress', params: { progressToken, progress: seconds, message: `working, ${seconds}s so far` } }).catch(() => {});
  }, 2000);
  const job = queue.then(() => fn(args, signal)).finally(() => clearInterval(beat)).then(reply, (err) => ({ isError: true, ...reply(String(err.message).slice(0, 2000)) }));
  queue = job;
  return job;
};

function safeOutput(path) {
  if (!path) return undefined;
  const full = isAbsolute(path) ? resolve(path) : resolve(ROOT, 'output', path);
  const rel = relative(join(ROOT, 'output'), full);
  const ours = !rel.startsWith('..') && !isAbsolute(rel);
  if (!ours && existsSync(full)) throw new Error(`refusing to overwrite existing file: ${full}`);
  return full;
}

server.registerTool('scene_guide', {
  title: 'Scene format guide',
  description: 'Returns the compact scene format (element types, properties, keyframes, easing, camera). Read once before the first create_video call.',
  inputSchema: {},
}, async () => reply(readFileSync(join(ROOT, 'SCENE.md'), 'utf8')));

server.registerTool('create_video', {
  title: 'Create video',
  description: 'Render a sparse vector keyframe scene to a smooth MP4 locally. Returns the file path, render metrics and, if something looks wrong, notes: fix the scene and render again unless the effect is intended.',
  inputSchema: {
    scene,
    output: z.string().optional().describe('Output .mp4 path. A bare file name is saved in the engine output folder and replaces a video of that name there; elsewhere existing files are refused.'),
    mode: z.enum(['vector', 'hybrid', 'rife']).optional().describe('vector (default): exact and fastest. hybrid: RIFE doubles the frame rate. rife: experimental, ghosts on large motion.'),
  },
}, tool(({ scene: s, output, mode }, signal) => job('render', parse(s), { output: safeOutput(output), mode }, signal)));

server.registerTool('preview_video', {
  title: 'Preview scene',
  description: 'Quickly render a few moments of a scene into one small JPEG contact sheet to check composition. Returns the image path and notes about problems such as unreadable or cut off text.',
  inputSchema: { scene, times: z.array(z.number().min(0)).min(1).max(12).optional().describe('Seconds to sample. Default: 6 evenly spaced moments, or 1 to 2 from each scene.') },
}, tool(({ scene: s, times }, signal) => job('preview', parse(s), { times, output: previewFile() }, signal)));

await tidy();
await server.connect(new StdioServerTransport());
