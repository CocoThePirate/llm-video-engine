// Rasterisation: SVG -> pixels with resvg, spread across worker threads, delivered in order.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism, freemem } from 'node:os';
import { Resvg } from '@resvg/resvg-js';
import { compileScene } from './scene.js';
import { exportMeasures, fontsFor, importMeasures, outlineText } from './fonts.js';
import { lightGlows } from './glow.js';

const draw = (source) => { const svg = lightGlows(outlineText(source)); return new Resvg(svg, { font: fontsFor(svg) }).render(); };
export const renderPng = (svg) => draw(svg).asPng();

const BLUR_SAMPLES = 8;
async function average(n, sample) {
  let sum;
  for (let i = 0; i < n; i++) {
    const px = sample(i);
    sum ||= new Uint16Array(px.length);
    for (let j = 0; j < px.length; j++) sum[j] += px[j];
    // resvg's memory is only freed from the event loop. Without this pause, 4K kept 8 pictures per worker.
    await new Promise((r) => setImmediate(r));
  }
  const out = new Uint8Array(sum.length);
  for (let j = 0; j < sum.length; j++) out[j] = (sum[j] + n / 2) / n;
  return out;
}

if (!isMainThread && workerData?.role === 'raster') {
  importMeasures(workerData.measures);
  const scene = compileScene(workerData.scene);
  let lastSvg, lastPixels;
  parentPort.on('message', async ({ index, t }) => {
    const still = (time) => {
      const svg = scene.svgAt(time, workerData.scale);
      if (svg !== lastSvg) { lastPixels = draw(svg).pixels; lastSvg = svg; }
      return lastPixels;
    };
    // Motion blur averages several moments within the shutter; unchanged frames skip the extra work.
    const open = scene.mblur / scene.fps;
    const moving = open > 0 && scene.svgAt(t, 1) !== scene.svgAt(t + open, 1);
    const out = moving ? await average(BLUR_SAMPLES, (i) => still(t + (open * i) / BLUR_SAMPLES)) : new Uint8Array(still(t)); // copy, because the buffer is transferred away
    parentPort.postMessage({ index, pixels: out }, [out.buffer]);
  });
}

/**
 * Workers to start for frames of this many bytes. Each was measured to hold about 22 frames' worth
 * of memory at its peak, so large frames get fewer workers instead of exhausting the machine.
 */
export function workerCount(frameBytes, { free = freemem(), cores = availableParallelism() } = {}) {
  const budget = Math.min(4e9, free * 0.4);
  return Math.max(1, Math.min(12, cores - 2, Math.floor(budget / (frameBytes * 22))));
}

/** Render the scene at the given times, awaiting onFrame(pixels, index) strictly in order. */
export async function rasterize(sceneSpec, times, onFrame, { scale = 1, workers } = {}) {
  const [w, h] = sceneSpec.size ?? [1280, 720];
  const size = Math.min(times.length, workers ?? workerCount(w * h * 4 * scale * scale));
  const pool = Array.from({ length: size }, () => new Worker(new URL(import.meta.url), { workerData: { role: 'raster', scene: sceneSpec, scale, measures: exportMeasures() } }));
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
