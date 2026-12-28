// The sound shop of scripts/sound.mjs: reads and writes audio, makes the sounds a recording cannot give (a whoosh as long as
// its move, a note in the key of the music), and puts every effect where its picture is, in one room.
// A sound is { l, r }: two Float32Array at 48 kHz. Same input, same samples: nothing here is random between two runs.
import { execFileSync, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

export const SR = 48000;
const TAU = 2 * Math.PI;
const noise = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1; };
const empty = (seconds) => ({ l: new Float32Array(Math.ceil(seconds * SR)), r: new Float32Array(Math.ceil(seconds * SR)) });

/** A file as a sound; speed 1.04: played faster, so higher and shorter, as a tape. */
export function read(file, speed = 1) {
  const buf = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-af", `aresample=${SR},asetrate=${Math.round(SR * speed)},aresample=${SR}`, "-ac", "2", "-f", "f32le", "-"], { maxBuffer: 1 << 29 });
  const n = Math.floor(buf.length / 8), s = { l: new Float32Array(n), r: new Float32Array(n) };
  for (let i = 0; i < n; i++) { s.l[i] = buf.readFloatLE(8 * i); s.r[i] = buf.readFloatLE(8 * i + 4); }
  return s;
}

/** A sound brought down where it would clip: before it is measured, so its level is the one of its file. */
export function fit({ l, r }) {
  let top = 1; for (let i = 0; i < l.length; i++) top = Math.max(top, Math.abs(l[i]), Math.abs(r[i]));
  return top === 1 ? { l, r } : { l: l.map((v) => v / top), r: r.map((v) => v / top) };
}

/** A sound as a 16-bit WAV file. */
export function write(file, { l, r }) {
  const b = Buffer.alloc(44 + 4 * l.length), k = 32767;
  b.write("RIFF", 0); b.writeUInt32LE(36 + 4 * l.length, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(4 * SR, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(4 * l.length, 40);
  for (let i = 0; i < l.length; i++) { b.writeInt16LE(Math.round(l[i] * k), 44 + 4 * i); b.writeInt16LE(Math.round(r[i] * k), 46 + 4 * i); }
  writeFileSync(file, b);
}

export const mono = ({ l, r }) => l.map((v, i) => (v + r[i]) / 2);

/** One pole and two poles, run in place. */
function lowpass(x, hz) { const k = 1 - Math.exp((-TAU * hz) / SR); let y = 0; for (let i = 0; i < x.length; i++) x[i] = y += k * (x[i] - y); return x; }
function highpass(x, hz) { const k = 1 - Math.exp((-TAU * hz) / SR); let y = 0; for (let i = 0; i < x.length; i++) { y += k * (x[i] - y); x[i] -= y; } return x; }

/** Where a sound sits: x from 0 (left edge of the frame) to 1 (right edge), or [from, to] over its length. */
export function place(s, x) {
  const m = mono(s), n = m.length, [a, b] = Array.isArray(x) ? x : [x, x], out = { l: new Float32Array(n), r: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    const at = Math.min(1, Math.max(0, a + (b - a) * (i / n))), turn = (0.5 + 0.7 * (at - 0.5)) * (Math.PI / 2); // never quite hard left or right
    out.l[i] = m[i] * Math.SQRT2 * Math.cos(turn); out.r[i] = m[i] * Math.SQRT2 * Math.sin(turn);
  }
  return out;
}

/** The same room around every effect: a short stereo tail. wet 0 = dry; size 1 = a room, 3 = a hall. */
export function room(s, wet = 0.15, size = 1) {
  if (!wet) return s;
  const tail = 0.35 * size, n = s.l.length + Math.round(tail * SR), inp = highpass(mono(s), 180), out = { l: new Float32Array(n), r: new Float32Array(n) };
  for (const [side, dry, times] of [["l", s.l, [1433, 1601, 1867, 2053, 2251, 2399]], ["r", s.r, [1493, 1621, 1831, 2099, 2207, 2447]]]) {
    let sum = new Float32Array(n);
    for (const time of times) {
      const d = Math.round(time * size ** 0.5), line = new Float32Array(d), back = 10 ** ((-3 * d) / SR / tail); let p = 0, soft = 0;
      for (let i = 0; i < n; i++) { const y = line[p]; soft += 0.45 * (y - soft); line[p] = (i < inp.length ? inp[i] : 0) + back * soft; p = (p + 1) % d; sum[i] += y / times.length; }
    }
    for (const d of side === "l" ? [347, 113] : [331, 127]) { // thickens the echoes into a tail
      const line = new Float32Array(d); let p = 0;
      for (let i = 0; i < n; i++) { const y = line[p], v = sum[i] + 0.6 * y; line[p] = v; p = (p + 1) % d; sum[i] = y - 0.6 * v; }
    }
    for (let i = 0; i < n; i++) out[side][i] = (i < dry.length ? dry[i] : 0) + 2.5 * wet * sum[i];
  }
  return out;
}

/** Sounds laid on each other: [sound, gain, late by s]. */
export function mix(...layers) {
  const out = empty(Math.max(...layers.map(([s, , late = 0]) => s.l.length / SR + late)));
  for (const [s, gain, late = 0] of layers) { const o = Math.round(late * SR); for (let i = 0; i < s.l.length && i + o < out.l.length; i++) { out.l[i + o] += gain * s.l[i]; out.r[i + o] += gain * s.r[i]; } }
  return out;
}

/** A sound that lasts `seconds`: its recording again and again, each time laid over the end of the one before. */
export function hold(s, seconds) {
  const n = Math.ceil(seconds * SR), len = s.l.length, over = Math.min(Math.round(0.4 * SR), len >> 2), out = empty(seconds);
  for (let from = 0; from < n; from += len - over) for (let i = 0; i < len && from + i < n; i++) {
    const g = from && i < over ? Math.sqrt(i / over) : i >= len - over ? Math.sqrt((len - i) / over) : 1;
    out.l[from + i] += g * s.l[i]; out.r[from + i] += g * s.r[i];
  }
  return out;
}

/** A lasting sound as loud as each value says, one value every `step` seconds, straight lines between them. */
export function ride(s, values, step) {
  const every = step * SR, at = (i) => { const k = Math.min(values.length - 1, i / every), j = Math.floor(k); return values[j] + ((values[j + 1] ?? values[j]) - values[j]) * (k - j); };
  for (let i = 0; i < s.l.length; i++) { const g = at(i); s.l[i] *= g; s.r[i] *= g; }
  return s;
}

/** A sound whose energy sits in the bass alone is silent on a phone: cut what is under `hz`, keep the rest. */
export const lighten = (s, hz) => ({ l: highpass(s.l.slice(), hz), r: highpass(s.r.slice(), hz) });

/** Louder with the same peak: what is over it is held down 3 ms ahead and let go in 60, so the body comes up and the attack stays. */
export function dense(s, times) {
  const n = s.l.length, near = Math.round(0.003 * SR), top = s.l.reduce((a, v, i) => Math.max(a, Math.abs(v), Math.abs(s.r[i])), 1e-6), g = new Float32Array(n).fill(1), back = Math.exp(-1 / (0.06 * SR));
  for (let i = 0; i < n; i++) { const over = Math.max(Math.abs(s.l[i]), Math.abs(s.r[i])) * times / top; if (over > 1) for (let j = Math.max(0, i - near); j <= i; j++) g[j] = Math.min(g[j], 1 / over); }
  for (let i = 1; i < n; i++) g[i] = Math.min(g[i], 1 - (1 - g[i - 1]) * back);
  return { l: s.l.map((v, i) => v * g[i] * times), r: s.r.map((v, i) => v * g[i] * times) };
}

/** Air moved by something that passes, as long as the move: it opens and rises with the speed, loudest in the middle.
 *  Mostly body (200-1500 Hz): bright noise is what makes a whoosh sound cheap, and it hides the hit that follows. */
export function whoosh(seconds, seed = 1) {
  const out = empty(seconds * 1.35), n = out.l.length, mid = 0.45 * n, shared = noise(seed), sides = { l: noise(seed + 101), r: noise(seed + 202) };
  const common = Float32Array.from({ length: n }, shared), top = 700 + 350 * Math.abs(shared()) + 160 / Math.max(0.2, seconds); // a shorter move sounds higher
  for (const side of ["l", "r"]) {
    const x = Float32Array.from({ length: n }, (_, i) => 0.8 * common[i] + 0.6 * sides[side]());
    let low = 0, band = 0, pink = 0;
    for (let i = 0; i < n; i++) {
      const u = i < mid ? (i - mid) / mid : (i - mid) / (n - mid), speed = Math.cos((Math.PI / 2) * u) ** 2; // leaves a little slower than it comes
      pink += 0.06 * (x[i] - pink);
      const f = 2 * Math.sin((Math.PI * (180 + top * speed ** 1.4)) / SR);
      band += f * (3 * pink + 0.12 * x[i] - low - 0.8 * band); low += f * band;
      out[side][i] = speed ** 1.8 * (band + 0.9 * low);
    }
    lowpass(out[side], 5200); highpass(out[side], 45);
  }
  return out;
}

/** A soft mallet on a bar tuned to `hz`. */
export function note(hz) {
  const out = empty(1.1), hiss = noise(7);
  for (let i = 0; i < out.l.length; i++) {
    const t = i / SR, on = Math.min(1, t / 0.002), bar = Math.exp(-t * 5.5) * Math.sin(TAU * hz * t) + 0.32 * Math.exp(-t * 17) * Math.sin(TAU * 3.93 * hz * t) + 0.12 * Math.exp(-t * 42) * Math.sin(TAU * 9.2 * hz * t);
    out.l[i] = out.r[i] = on * Math.min(1, (1.1 - t) / 0.1) * (0.6 * bar + 0.1 * Math.exp(-t * 380) * hiss());
  }
  return out;
}

/** The frequency of a step of the scale that fits over the music: five notes to an octave, none of them wrong. */
export const scale = (step, tonic = 0) => { const at = Math.round(step), k = ((at % 5) + 5) % 5; return 440 * 2 ** ((((tonic + 3) % 12) + 12 * Math.floor(at / 5) + [0, 2, 4, 7, 9][k]) / 12); };

/** The major key whose five notes fit a track best (0 = C … 11 = B; a minor track gives its relative major), and how clearly. */
export function key({ l, r }) {
  const every = 5, m = lowpass(lowpass(mono({ l, r }), 2200), 2200).filter((_, i) => i % every === 0).subarray(0, (90 * SR) / every), sr = SR / every, N = 4096, chroma = new Array(12).fill(0);
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / N));
  for (let p = 48; p < 84; p++) { // C3 to B5, one resonator a note
    const c = 2 * Math.cos((TAU * 440 * 2 ** ((p - 69) / 12)) / sr);
    for (let from = 0; from + N <= m.length; from += N) {
      let a = 0, b = 0; for (let i = 0; i < N; i++) { const v = m[from + i] * win[i] + c * a - b; b = a; a = v; }
      chroma[p % 12] += Math.sqrt(Math.max(0, a * a + b * b - c * a * b));
    }
  }
  const mean = chroma.reduce((a, b) => a + b) / 12, spread = Math.sqrt(chroma.reduce((a, v) => a + (v - mean) ** 2, 0)) || 1, major = [5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4], avg = major.reduce((a, b) => a + b) / 12, size = Math.sqrt(major.reduce((a, v) => a + (v - avg) ** 2, 0));
  const fit = chroma.map((_, k) => major.reduce((a, v, i) => a + (v - avg) * (chroma[(i + k) % 12] - mean), 0) / size / spread), tonic = fit.indexOf(Math.max(...fit));
  return { tonic, name: ["C", "D flat", "D", "E flat", "E", "F", "F sharp", "G", "A flat", "A", "B flat", "B"][tonic], fit: fit[tonic] };
}

/** How loud a stretch of a track is to the ear (LUFS, ffmpeg's ebur128); null when it is silent. */
export function loudness(file, from, seconds) {
  const said = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-ss", String(from), "-t", String(seconds), "-i", file, "-af", "ebur128", "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const v = parseFloat([...said.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1)?.[1]);
  return v > -69 ? v : null;
}

const dB = (v) => 10 * Math.log10(v + 1e-12);

/** The sound's energy in windows of 5 ms, in dB. */
export function envelope(x) { const w = SR / 200, e = []; for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let j = i; j < i + w; j++) s += x[j] * x[j]; e.push(dB(s / w)); } return e; }

/** peak: the middle of the loudest 5 ms; onset: the first 5 ms within 20 dB of it (the attack we hear: files often open on silence or
 *  on a softer first note); db: the level over 50 ms around the peak; rms: over the whole; top: the highest sample, in dB;
 *  high: the envelope over 250 Hz, what a phone plays; keys, keyRate: the median peak of a typing burst and how many it holds
 *  a second (sound_report.py measures a burst in the mix the same way). */
export function measure(s) {
  const x = mono(s), e = envelope(x), top = e.reduce((a, v, i) => (v > e[a] ? i : a), 0), first = e.findIndex((v) => v >= e[top] - 20), w = SR / 200;
  const power = (a, b) => { let t = 0; for (let j = a; j < b; j++) t += x[j] * x[j]; return dB(t / Math.max(1, b - a)); };
  const peaks = e.filter((v, i) => i > first && i < e.length - 1 && v >= e[i - 1] && v >= e[i + 1] && v > e[top] - 25 && v - Math.min(...e.slice(Math.max(first, i - 6), i)) >= 6).sort((a, b) => a - b);
  return { top: 20 * Math.log10(s.l.reduce((a, v, i) => Math.max(a, Math.abs(v), Math.abs(s.r[i])), 1e-6)), peak: (top + 0.5) / 200, onset: first / 200, dur: x.length / SR, env: e, high: envelope(highpass(highpass(x.slice(), 250), 250)), db: power(Math.max(0, top * w - 1200), Math.min(x.length, top * w + 1200)), rms: power(0, x.length),
    keys: peaks.length ? peaks[Math.floor(peaks.length / 2)] : e[top], keyRate: peaks.length / Math.max(0.05, (e.length - first) / 200) };
}
