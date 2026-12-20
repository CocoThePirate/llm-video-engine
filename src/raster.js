// Rasterisation: SVG -> pixels with resvg, spread across worker threads, delivered in order.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from './scene.js';

// resvg reloads fonts on every render. Scanning all system fonts costs hundreds of
// milliseconds a frame, so name the few files we use and only scan when none exist.
const WIN = join(process.env.WINDIR || 'C:\\Windows', 'Fonts');
const FONT_FILES = [
  ...['segoeui', 'segoeuib', 'seguisb', 'seguibl', 'ariblk', 'georgia', 'georgiab', 'consola', 'consolab'].map((f) => join(WIN, `${f}.ttf`)),
  '/System/Library/Fonts/Helvetica.ttc', '/System/Library/Fonts/Menlo.ttc', '/System/Library/Fonts/Supplemental/Arial Black.ttf', '/System/Library/Fonts/Supplemental/Georgia.ttf',
  ...['DejaVuSans', 'DejaVuSans-Bold', 'DejaVuSerif', 'DejaVuSansMono'].map((f) => `/usr/share/fonts/truetype/dejavu/${f}.ttf`),
].filter((f) => existsSync(f));

const textFonts = { loadSystemFonts: FONT_FILES.length === 0, fontFiles: FONT_FILES, defaultFontFamily: process.platform === 'win32' ? 'Segoe UI' : undefined };
const noFonts = { loadSystemFonts: false };

const draw = (svg) => new Resvg(svg, { font: svg.includes('<text') ? textFonts : noFonts }).render();
export const renderPng = (svg) => draw(svg).asPng();

if (!isMainThread && workerData?.role === 'raster') {
  const scene = compileScene(workerData.scene);
  let lastSvg, lastPixels;
  parentPort.on('message', ({ index, t }) => {
    const svg = scene.svgAt(t, workerData.scale);
    if (svg !== lastSvg) { lastPixels = draw(svg).pixels; lastSvg = svg; }
    const out = new Uint8Array(lastPixels); // copy, because the buffer is transferred away
    parentPort.postMessage({ index, pixels: out }, [out.buffer]);
  });
}

/** Render the scene at the given times, awaiting onFrame(pixels, index) strictly in order. */
export async function rasterize(sceneSpec, times, onFrame, { scale = 1, workers } = {}) {
  const size = Math.min(times.length, workers ?? Math.max(1, Math.min(12, availableParallelism() - 2)));
  const pool = Array.from({ length: size }, () => new Worker(new URL(import.meta.url), { workerData: { role: 'raster', scene: sceneSpec, scale } }));
  const ready = new Map(), window = size * 3; // the window bounds memory when the encoder is slower
  let next = 0, emitted = 0, wake, failure;
  const signal = () => { wake?.(); wake = undefined; };
  const idle = [];
  const feed = () => {
    while (idle.length && next < times.length && next < emitted + window) idle.pop().postMessage({ index: next, t: times[next++] });
  };
  for (const w of pool) {
    w.on('message', ({ index, pixels }) => { ready.set(index, pixels); idle.push(w); feed(); signal(); });
    w.on('error', (err) => { failure = err; signal(); });
    idle.push(w);
  }
  try {
    feed();
    while (emitted < times.length) {
      if (failure) throw failure;
      const pixels = ready.get(emitted);
      if (!pixels) { await new Promise((r) => { wake = r; }); continue; }
      ready.delete(emitted);
      await onFrame(pixels, emitted);
      emitted++;
      feed();
    }
  } finally {
    await Promise.all(pool.map((w) => w.terminate()));
  }
}
