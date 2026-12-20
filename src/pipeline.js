// Pipeline: scene -> frames -> mp4. Frames are streamed to ffmpeg, so vector mode writes no PNGs.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdir, mkdtemp, rm, stat, statfs, writeFile, rename } from 'node:fs/promises';
import { basename, dirname, extname, join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileScene } from './scene.js';
import { rasterize, renderPng } from './raster.js';
import { writeWav } from './audio.js';
import { hardToRead } from './readable.js';

/** Notes are help, not part of the result: a problem in finding them must not cost the video. */
const readingNotes = (scene, budget) => hardToRead(scene, budget).catch(() => []);

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Where videos without a path of their own go. An installed plugin lives in a folder that updates replace, so there it is one in the project.
export const VIDEOS = process.env.LVE_OUTPUT ? resolve(process.env.LVE_OUTPUT) : join(ROOT, 'output');
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';
const MIN_FREE_BYTES = 5e9, MAX_TEMP_BYTES = 20e9;

const running = new Set(); let stopping = false;
/** Stop every program this process started, and start no more. A render then fails and removes its temporary files. */
/** resvg ends its whole process on a fault of its own. Its message names a line of its source, which helps nobody who wrote a scene. */
export const explainCrash = (message) => (/panicked at/.test(message)
  ? 'The drawing library crashed on this scene. That is a fault in the library, not an error in the JSON. It has happened with see-through, glowing, blurred, shadowed or clipped things many picture sizes outside the frame. Move such elements closer, make them smaller, or leave out their "o", "glow", "blur", "shadow" or "clip", then render again.'
  : message);
export const stopAll = () => { stopping = true; for (const child of running) child.kill(); };

/** Run a program with a time limit, keeping only the tail of its output. */
export function run(cmd, args, { timeout = 600_000, cwd, feed, withStderr, signal } = {}) {
  return new Promise((ok, fail) => {
    if (signal?.aborted || stopping) return fail(new Error('cancelled'));
    const child = spawn(cmd, args, { cwd, windowsHide: true, stdio: [feed ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    let out = '', err = '', fed = Promise.resolve(), timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeout);
    const cancel = () => child.kill();
    const finish = () => { clearTimeout(timer); running.delete(child); signal?.removeEventListener('abort', cancel); };
    running.add(child);
    signal?.addEventListener('abort', cancel);
    child.stdout.on('data', (d) => { out = (out + d).slice(-20_000); });
    child.stderr.on('data', (d) => { err = (err + d).slice(-4_000); });
    child.on('error', (e) => { finish(); fail(new Error(e.code === 'ENOENT' && [FFMPEG, FFPROBE].includes(cmd) ? `${cmd} was not found. Install ffmpeg (https://ffmpeg.org), or set FFMPEG_PATH and FFPROBE_PATH to the full paths, then restart the app that runs this server.` : `could not start ${cmd}: ${e.message}`)); });
    child.on('close', async (code) => {
      finish();
      const fedError = await fed.then(() => null, (e) => e);
      if (signal?.aborted || stopping) fail(new Error('cancelled'));
      else if (code === 0 && !fedError) ok(withStderr ? out + err : out);
      else fail(code === 0 ? fedError : new Error(`${cmd} ${timedOut ? `timed out after ${timeout / 1000}s` : `exited with code ${code}`}: ${err.trim().split('\n').slice(-6).join('\n')}`));
    });
    if (feed) {
      let closed = false;
      child.stdin.on('error', () => {}); // a crash is reported through the exit code
      child.on('close', () => { closed = true; });
      const write = (buf) => new Promise((r, j) => {
        if (closed) return j(new Error(`${cmd} stopped early`));
        const stop = () => j(new Error(`${cmd} stopped early`));
        child.once('close', stop);
        child.stdin.write(buf, () => { child.off('close', stop); r(); });
      });
      fed = feed(write).finally(() => child.stdin.end());
      fed.catch(() => child.kill());
    }
  });
}

async function checkDisk(dir, needed = 0) {
  const s = await statfs(dir);
  if (s.bavail * s.bsize < MIN_FREE_BYTES + needed) throw new Error(`less than ${Math.ceil((MIN_FREE_BYTES + needed) / 1e9)} GB free on the drive holding ${dir}; refusing to render`);
}

/** Worst case for RIFE's image files, which compress far better in practice: every pixel stored raw. */
export const rifeBytes = (width, height, images) => width * height * 3 * images;

/**
 * Remove what a killed render left behind. This runs in folders the user chose, so it only touches
 * files with our full naming pattern whose process has ended; renders in progress are safe.
 */
export async function cleanStale(outDir, workDir = join(ROOT, 'interpolated')) {
  const ended = (pid) => { try { process.kill(Number(pid), 0); return false; } catch (err) { return err.code === 'ESRCH'; } };
  for (const [dir, pattern, folders] of [[outDir, /^\.lve-(\d+)-[0-9a-f]{12}\.part\.(?:mp4|wav|jpe?g)$/, false], [join(ROOT, 'output'), /^preview-mcp-(\d+)(?:-\d+)*\.jpg$/, false], [workDir, /^job-(\d+)-\w{6}$/, true]]) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const pid = pattern.exec(entry.name)?.[1];
      if (pid && (folders ? entry.isDirectory() : entry.isFile()) && ended(pid)) await rm(join(dir, entry.name), { recursive: folders, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}
export const tempName = (ext) => `.lve-${process.pid}-${randomBytes(6).toString('hex')}.part.${ext}`;

let rifeCache;
export function findRife() {
  if (process.env.RIFE_PATH) return existsSync(process.env.RIFE_PATH) ? process.env.RIFE_PATH : null;
  if (rifeCache !== undefined) return rifeCache;
  const base = join(ROOT, 'vendor', 'rife'), exe = process.platform === 'win32' ? 'rife-ncnn-vulkan.exe' : 'rife-ncnn-vulkan';
  rifeCache = null;
  if (existsSync(base)) for (const d of readdirSync(base)) if (existsSync(join(base, d, exe))) rifeCache = join(base, d, exe);
  return rifeCache;
}

/** Pick the discrete GPU from RIFE's device list; laptops often list the slow built-in one first. */
export function pickGpu(listing) {
  const names = new Map([...listing.matchAll(/^\[(\d+) ([^\]]+)\]/gm)].map((m) => [m[1], m[2]]));
  for (const kind of [/nvidia|geforce|rtx|quadro/i, /radeon rx|radeon pro|\barc\b/i]) for (const [id, name] of names) if (kind.test(name)) return id;
  return undefined;
}

let gpuCache;
async function rifeGpu(exe, work) {
  if (process.env.RIFE_GPU) return process.env.RIFE_GPU;
  if (gpuCache === undefined) {
    // With an empty input folder RIFE prints its device list and exits.
    const empty = join(work, 'empty');
    await mkdir(empty);
    gpuCache = run(exe, ['-i', empty, '-o', empty, '-m', 'rife-v4.6'], { cwd: dirname(exe), timeout: 20_000, withStderr: true }).then(pickGpu, () => undefined);
  }
  return gpuCache;
}

// Tag and convert as BT.709; ffmpeg's default BT.601 maths shifts colours in HD players.
const COLOR = ['-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
const x264 = (crf, preset) => ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', String(crf), '-preset', preset, ...COLOR, '-movflags', '+faststart'];

export async function probe(file) {
  const j = JSON.parse(await run(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,pix_fmt,nb_frames,r_frame_rate:format=duration,size', '-of', 'json', file], { timeout: 30_000 }));
  const v = j.streams.find((s) => s.codec_type === 'video');
  return { codec: v.codec_name, width: v.width, height: v.height, pix_fmt: v.pix_fmt, frames: Number(v.nb_frames), fps: v.r_frame_rate, duration: Number(j.format.duration), bytes: Number(j.format.size), audio: j.streams.some((s) => s.codec_type === 'audio') };
}

/** Save still PNGs at the given times, for previews and for RIFE anchors. */
export async function renderStills(spec, times, dir, { scale = 1 } = {}) {
  const scene = compileScene(spec);
  await mkdir(dir, { recursive: true });
  const files = [];
  for (const [i, t] of times.entries()) {
    const file = join(dir, `frame_${String(i).padStart(3, '0')}.png`);
    await writeFile(file, renderPng(scene.svgAt(t, scale)));
    files.push(file);
  }
  return files;
}

/** Check where a file should go before any work is done, and make its folder. */
async function prepare(path) {
  const bad = process.platform === 'win32' && /[<>:"|?*\x00-\x1f]/.exec(path.slice(parse(path).root.length));
  if (bad) throw new Error(`output ${path} contains ${JSON.stringify(bad[0])}, which Windows does not allow in file names; leave it out`);
  if (statSync(path, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`output ${path} is a folder`);
  if (/^\.\w+$/.test(basename(path))) throw new Error(`output ${path} needs a name before ${basename(path)}`);
  if (!statSync(dirname(path), { throwIfNoEntry: false })?.isDirectory()) await mkdir(dirname(path), { recursive: true }).catch((err) => { throw new Error(`cannot create the folder ${dirname(path)} (${err.code}); choose another output path`); });
}

/** Move a finished video or preview into place. Windows cannot replace a file that a player has open, so it then gets a free name beside it. */
async function moveInto(tmp, out, notes) {
  try { await rename(tmp, out); return out; } catch (err) {
    if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code) || !existsSync(out)) throw err;
    const ext = extname(out), beside = (n) => `${out.slice(0, -ext.length)}-${n}${ext}`;
    let n = 2; while (existsSync(beside(n))) n++;
    const other = beside(n);
    await rename(tmp, other);
    notes.push(`${out} could not be replaced, probably because it is open in another program or write-protected; saved as ${other} instead`);
    return other;
  }
}

/** Six moments of the video; with several scenes, one or two of each (at most 12), once its transition is over. */
export function previewTimes({ dur, parts }) {
  const round = (t) => Number(t.toFixed(2));
  if (parts.length < 2) return Array.from({ length: 6 }, (_, i) => round((dur * (i + 0.5)) / 6));
  const shown = parts.length <= 12 ? parts : Array.from({ length: 12 }, (_, i) => parts[Math.round((i * (parts.length - 1)) / 11)]);
  return shown.flatMap((p) => (parts.length <= 4 ? [0.4, 0.85] : [0.7]).map((share) => round(p.start + Math.min(p.length + (p.dur - p.length) * share, p.dur * 0.95))));
}

/** Render a few moments into one small JPEG contact sheet (at most 720px wide). */
export async function previewSheet(spec, { times, output } = {}) {
  const scene = compileScene(spec);
  const warnings = [...scene.warnings, ...await readingNotes(scene, 1500)];
  const at = times ?? previewTimes(scene), odd = at.find((t) => !(t >= 0 && t <= scene.dur));
  if (!at.length || at.length > 12 || odd !== undefined) throw new Error(`times must be 1 to 12 numbers of seconds from 0 to ${scene.dur}${odd === undefined ? '' : `, not ${odd}`}`);
  const cols = at.length > 1 ? 2 : 1, scale = Math.min(1, 720 / cols / scene.W);
  const out = resolve(output || join(ROOT, 'output', 'preview.jpg'));
  if (!/\.jpe?g$/i.test(out)) throw new Error('a preview is a picture; its output must end in .jpg');
  await prepare(out);
  const tmp = join(dirname(out), tempName('jpg')); let path;
  try {
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${Math.round(scene.W * scale)}x${Math.round(scene.H * scale)}`, '-i', '-', '-vf', `tile=${cols}x${Math.ceil(at.length / cols)}:padding=4:color=gray`, '-frames:v', '1', '-q:v', '6', '-update', '1', tmp], {
      timeout: 60_000,
      feed: (write) => rasterize(spec, at, write, { scale, workers: Math.min(4, at.length) }),
    });
    path = await moveInto(tmp, out, warnings);
  } finally { await rm(tmp, { force: true }); }
  return { path, times: at, layout: 'left to right, then down', ...(!times && scene.parts.length > 12 && { shown: `12 of ${scene.parts.length} scenes; pass times to see others` }), ...(warnings.length && { notes: warnings }) };
}

/** For every hard cut, the output frames that lie between the two source pictures around it. */
function framesAtCuts({ cuts }, times, total, inputs) {
  const ranges = new Map();
  for (const cut of cuts) {
    const next = times.findIndex((t) => t >= cut);
    if (next < 1) continue;
    const frames = Array.from({ length: total }, (_, i) => i).filter((i) => i * inputs > (next - 1) * total && i * inputs < next * total);
    if (frames.length) ranges.set(next, frames);
  }
  return [...ranges.values()];
}

async function rifeVideo(scene, spec, out, { sourceFps, crf, preset, audioArgs, model = 'rife-v4.6' }) {
  const exe = findRife();
  if (!exe) throw new Error('RIFE is not installed');
  const count = Math.max(2, Math.round(scene.dur * sourceFps));
  // Measured: RIFE puts output frame i at input position i * inputs / outputs, and repeats the last input after that.
  // One anchor past the end keeps the closing frames moving; the surplus output frames are not encoded.
  const inputs = count + 1, total = Math.ceil((scene.frames * inputs) / count);
  // RIFE needs every frame on disk at once, so a long or large scene could fill the drive.
  const bytes = rifeBytes(scene.W, scene.H, inputs + total);
  if (bytes > MAX_TEMP_BYTES) throw new Error(`it could need ${Math.round(bytes / 1e9)} GB of temporary images, above the ${MAX_TEMP_BYTES / 1e9} GB limit`);
  await mkdir(join(ROOT, 'interpolated'), { recursive: true });
  await checkDisk(join(ROOT, 'interpolated'), bytes);
  const work = await mkdtemp(join(ROOT, 'interpolated', `job-${process.pid}-`));
  try {
    const inDir = join(work, 'in'), outDir = join(work, 'out');
    await mkdir(inDir); await mkdir(outDir);
    const gpu = await rifeGpu(exe, work);
    const times = Array.from({ length: inputs }, (_, i) => (i * total) / inputs / scene.fps);
    const { width, height } = { width: scene.W, height: scene.H };
    // One ffmpeg writes every anchor; low PNG compression is faster and the files are deleted straight after.
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', '-', '-pix_fmt', 'rgb24', '-compression_level', '1', join(inDir, '%08d.png')], { feed: (write) => rasterize(spec, times, write) });
    await run(exe, ['-i', inDir, '-o', outDir, '-n', String(total), '-m', model, '-f', '%08d.png', ...(gpu ? ['-g', gpu] : [])], { cwd: dirname(exe), timeout: 900_000 });
    const made = readdirSync(outDir).length;
    if (made < total) throw new Error(`RIFE produced ${made} of ${total} frames`);
    // Between the last picture of one scene and the first of the next, RIFE melts the two together. Those frames are drawn instead.
    const drawn = framesAtCuts(scene, times, total, inputs);
    for (const range of drawn) {
      await run(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', '-', '-pix_fmt', 'rgb24', '-compression_level', '1', '-start_number', String(range[0] + 1), join(outDir, '%08d.png')], { feed: (write) => rasterize(spec, range.map((i) => i / scene.fps), write) });
    }
    await run(FFMPEG, ['-v', 'error', '-y', '-framerate', String(scene.fps), '-i', join(outDir, '%08d.png'), ...audioArgs.input, ...x264(crf, preset), ...audioArgs.output, '-frames:v', String(scene.frames), '-t', String(scene.dur), out]);
    return inputs + drawn.flat().length;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * Render a scene to mp4.
 * mode: "vector" (default, exact), "hybrid" (vector at half rate, then RIFE x2), "rife" (RIFE from sparse anchors).
 */
export async function createVideo(spec, { output, mode = 'vector', crf = 18, preset = 'medium', anchorFps = 2, workers } = {}) {
  const started = performance.now(), scene = compileScene(spec), notes = [...scene.warnings];
  if (!['vector', 'hybrid', 'rife'].includes(mode)) throw new Error(`unknown mode "${mode}"; use vector, hybrid or rife`);
  const out = resolve(output || join(VIDEOS, `video-${Date.now()}.mp4`));
  if (!out.toLowerCase().endsWith('.mp4')) throw new Error('output must end in .mp4');
  if (!(Number.isFinite(crf) && crf >= 0 && crf <= 51)) throw new Error('crf must be 0 to 51: 18 looks like the original, higher numbers make smaller files');
  await prepare(out);
  await cleanStale(dirname(out));
  await checkDisk(dirname(out));
  const tmp = join(dirname(out), tempName('mp4'));
  const audioArgs = { input: [], output: ['-an'] };
  const wav = tmp.replace(/mp4$/, 'wav'), synth = scene.audio && typeof scene.audio === 'object';
  if (scene.audio) {
    if (!synth && !existsSync(scene.audio)) throw new Error(`audio file not found: ${scene.audio}`);
    audioArgs.input = ['-i', synth ? wav : scene.audio];
    audioArgs.output = ['-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '192k', '-af', 'apad'];
  }
  let rendered = scene.frames, used = mode, path = out;
  const reading = readingNotes(scene); // beside the rendering, where it costs next to no time
  try {
    if (synth) await writeWav(wav, scene.audio, scene.dur);
    if (mode !== 'vector') {
      try {
        rendered = await rifeVideo(scene, spec, tmp, { sourceFps: mode === 'hybrid' ? scene.fps / 2 : anchorFps, crf, preset, audioArgs });
      } catch (err) {
        notes.push(`RIFE failed, used vector mode instead: ${err.message.slice(0, 200)}`);
        used = 'vector';
      }
    }
    if (used === 'vector') {
      rendered = scene.frames;
      const times = Array.from({ length: scene.frames }, (_, i) => i / scene.fps);
      await run(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${scene.W}x${scene.H}`, '-framerate', String(scene.fps), '-i', '-', ...audioArgs.input, ...x264(crf, preset), ...audioArgs.output, '-t', String(scene.dur), tmp], {
        timeout: 1_800_000,
        feed: (write) => rasterize(spec, times, write, { workers }),
      });
    }
    path = await moveInto(tmp, out, notes);
  } finally {
    await rm(tmp, { force: true });
    await rm(wav, { force: true });
  }
  notes.push(...await reading);
  const seconds = (performance.now() - started) / 1000;
  return {
    path, mode: used, size: `${scene.W}x${scene.H}`, fps: scene.fps, duration: scene.dur, frames: scene.frames, rendered,
    seconds: Number(seconds.toFixed(2)), realtime: Number((scene.dur / seconds).toFixed(2)), bytes: (await stat(path)).size, ...(notes.length && { notes }),
  };
}
