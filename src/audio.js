// Procedural sound: simple synthesised music beds and effects, written as a 16-bit stereo WAV.
import { writeFile } from 'node:fs/promises';

const RATE = 48_000, TAU = 2 * Math.PI;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

const MUSIC = {
  calm: { bpm: 72, chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], arp: 1, drums: false },
  upbeat: { bpm: 116, chords: [[60, 64, 67], [67, 71, 74], [57, 60, 64], [53, 57, 60]], arp: 2, drums: true },
  tense: { bpm: 90, chords: [[50, 53, 57], [50, 53, 58], [49, 52, 57], [50, 53, 57]], arp: 2, drums: false },
};
const SFX = ['pop', 'whoosh', 'click', 'ding', 'thud', 'rise'];

export function checkAudio(audio, problems) {
  if (audio === undefined || typeof audio === 'string') return;
  if (typeof audio !== 'object' || audio === null || Array.isArray(audio)) { problems.push('audio must be a file path, or {"music":"calm","sfx":{"0.5":"pop"}}'); return; }
  const { music, vol = 1, sfx = {}, ...rest } = audio;
  for (const k of Object.keys(rest)) problems.push(`audio: unknown property "${k}"; use music, vol, sfx`);
  if (music !== undefined && !Object.hasOwn(MUSIC, music)) problems.push(`audio.music must be one of ${Object.keys(MUSIC).join(', ')}`);
  if (!(vol >= 0 && vol <= 1)) problems.push('audio.vol must be 0 to 1');
  if (typeof sfx !== 'object' || sfx === null || Array.isArray(sfx)) { problems.push('audio.sfx must map times to sounds, e.g. {"0.5":"pop"}'); return; }
  for (const [t, name] of Object.entries(sfx)) if (!(Number(t) >= 0) || ![name].flat().every((n) => SFX.includes(n))) problems.push(`audio.sfx["${t}"] must map a time to one of ${SFX.join(', ')}`);
}

/** Deterministic noise, so the same scene always gives the same file. */
function noise(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2 ** 31 - 1; };
}

export function synthesize({ music, vol = 1, sfx = {} }, dur) {
  const n = Math.ceil(dur * RATE), L = new Float32Array(n), R = new Float32Array(n);
  const add = (start, length, gain, pan, fn) => {
    const from = Math.round(start * RATE), whole = Math.round(length * RATE), count = Math.min(whole, n - from);
    const fade = Math.min(0.02 * RATE, whole / 4); // a sound that stops before it has died away would click
    for (let i = 0; i < count; i++) { const v = fn(i / RATE) * gain * Math.min(1, (whole - i) / fade); L[from + i] += v * (1 - Math.max(0, pan)); R[from + i] += v * (1 + Math.min(0, pan)); }
  };
  if (music) {
    const { bpm, chords, arp, drums } = MUSIC[music], beat = 60 / bpm, bar = beat * 4, rnd = noise(7);
    for (let b = 0; b * bar < dur; b++) {
      const chord = chords[b % chords.length];
      chord.forEach((m, i) => {
        const f = hz(m), env = (t) => Math.min(1, t / 0.4) * Math.min(1, Math.max(0, (bar + 0.5 - t) / 0.9));
        add(b * bar, bar + 0.5, 0.05, (i - 1) * 0.5, (t) => env(t) * (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 1.003 * t) + 0.15 * Math.sin(TAU * f * 2 * t)));
      });
      const bass = hz(chord[0] - 24 < 28 ? chord[0] - 12 : chord[0] - 24);
      for (const at of drums ? [0, 1.5, 2, 3.5] : [0, 2]) add(b * bar + at * beat, beat * 1.4, 0.16, 0, (t) => Math.exp(-3 * t) * Math.min(1, t * 200) * (Math.sin(TAU * bass * t) + 0.3 * Math.sin(TAU * bass * 2 * t)));
      for (let s = 0; s < 4 * arp; s++) {
        const f = hz(chord[[0, 1, 2, 1][s % 4]] + 12);
        add(b * bar + (s * beat) / arp, 0.7, 0.05, s % 2 ? 0.4 : -0.4, (t) => Math.exp(-6 * t) * Math.min(1, t * 300) * (Math.sin(TAU * f * t) + 0.2 * Math.sin(TAU * f * 3 * t)));
      }
      if (drums) for (let q = 0; q < 4; q++) {
        if (q % 2 === 0) add(b * bar + q * beat, 0.25, 0.3, 0, (t) => Math.exp(-14 * t) * Math.sin(TAU * (48 * t + (70 / 30) * (1 - Math.exp(-30 * t)))));
        add(b * bar + (q + 0.5) * beat, 0.06, 0.03, 0.2, (t) => Math.exp(-70 * t) * rnd());
      }
    }
    for (let i = 0; i < n; i++) { const g = vol * Math.min(1, i / RATE / 0.3) * Math.min(1, (n - i) / RATE / Math.min(1, dur / 3)); L[i] *= g; R[i] *= g; }
  }
  for (const [time, names] of Object.entries(sfx)) for (const name of [names].flat()) {
    const t0 = Number(time), rnd = noise(Math.round(t0 * 1000) + 11);
    let low = 0;
    if (name === 'pop') add(t0, 0.12, 0.4, 0, (t) => Math.exp(-35 * t) * Math.min(1, t * 1500) * Math.sin(TAU * (380 * t + 2200 * t * t)));
    if (name === 'click') add(t0, 0.03, 0.3, 0, (t) => Math.exp(-200 * t) * Math.sin(TAU * 1800 * t));
    if (name === 'ding') add(t0, 1.2, 0.22, 0, (t) => Math.min(1, t * 1000) * Math.exp(-4 * t) * (Math.sin(TAU * 1318.5 * t) + 0.4 * Math.exp(-6 * t) * Math.sin(TAU * 3322 * t)));
    if (name === 'thud') add(t0, 0.3, 0.55, 0, (t) => Math.exp(-14 * t) * Math.sin(TAU * (55 * t + 2.5 * (1 - Math.exp(-35 * t)))));
    if (name === 'rise') add(t0, 0.8, 0.14, 0, (t) => Math.sin((Math.PI * t) / 0.8) * Math.sin(TAU * (300 * t + 500 * t * t)));
    if (name === 'whoosh') add(t0, 0.5, 0.5, 0, (t) => { const u = t / 0.5; low += (rnd() - low) * (0.03 + 0.25 * Math.sin(Math.PI * u)); return Math.sin(Math.PI * u) ** 2 * low; });
  }
  // The same for sounds that still ring when the video ends.
  const close = Math.min(Math.round(0.04 * RATE), n >> 2);
  for (let i = 0; i < close; i++) { L[n - 1 - i] *= i / close; R[n - 1 - i] *= i / close; }
  // Soft limiting: quiet material is untouched and peaks can never clip.
  const limit = (x) => { const v = x * 1.5, a = Math.abs(v); return a < 0.6 ? v : Math.sign(v) * (0.6 + 0.35 * Math.tanh((a - 0.6) / 0.35)); };
  const pcm = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) { pcm[2 * i] = limit(L[i]) * 32767; pcm[2 * i + 1] = limit(R[i]) * 32767; }
  return pcm;
}

export async function writeWav(file, audio, dur) {
  const pcm = synthesize(audio, dur), head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.byteLength, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.byteLength, 40);
  await writeFile(file, Buffer.concat([head, Buffer.from(pcm.buffer)]));
}
