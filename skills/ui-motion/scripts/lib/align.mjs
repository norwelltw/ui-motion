// When each word of a script is said in a recording. A speech recogniser gives rough times (off by 0.1 s in the middle of a
// sentence, by 0.4 s around a pause) and its own spelling; the script gives the words, the sound itself gives the edges.
// Input: the script's words, the recogniser's words with their times, the samples. Nothing here opens a file.

const bare = (w) => w.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");
const syllables = (w) => /\d/.test(w) ? bare(w).length * 1.6 : Math.max(1, (bare(w).replace(/e$/, "").match(/[aeiouy\u0430-\u044f]+/g) || [1]).length);

/** 0: the same word, 1: nothing in common. */
function apart(a, b) {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) for (let j = 1, up = row[0], left = (row[0] = i); j <= b.length; j++) { const v = Math.min(row[j] + 1, left + 1, up + (a[i - 1] === b[j - 1] ? 0 : 1)); up = row[j]; row[j] = left = v; }
  return row[b.length] / Math.max(a.length, b.length, 1);
}

/** The script's words on the recogniser's times: words heard as written take theirs, a name heard in two or three words takes
 *  them all, two words heard as one share it; a run of words heard otherwise (a number in figures) shares the time of what was
 *  heard in its place, by syllables. `sure`: heard as written. */
export function match(words, heard) {
  const A = words.map(bare), H = heard.filter((h) => bare(h.text)), B = H.map((h) => bare(h.text)), n = A.length, m = B.length;
  const SKIP = 0.7, JOIN = 0.05, groups = [[1, 1], [1, 2], [1, 3], [2, 1], [1, 0], [0, 1]]; // so many words of the script on so many heard
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity)), how = Array.from({ length: n + 1 }, () => []);
  cost[0][0] = 0;
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) for (const [p, q] of groups) {
    if (p > i || q > j) continue;
    const d = p && q ? apart(A.slice(i - p, i).join(""), B.slice(j - q, j).join("")) : 1;
    if (p + q > 2 && d > 0.25) continue; // words are joined only when that makes the word
    const c = cost[i - p][j - q] + (p && q ? 1.4 * d + JOIN * (p + q - 2) : SKIP);
    if (c < cost[i][j] - 1e-9) { cost[i][j] = c; how[i][j] = [p, q, d]; }
  }
  const out = words.map((text) => ({ text })), pair = new Array(n).fill(null); // for each word, the first and last heard in it
  const share = (i, k, t0, t1) => { const load = words.slice(i, k).map(syllables), all = load.reduce((a, b) => a + b); for (let q = i, at = t0; q < k; q++) { out[q].start = at; out[q].end = at += ((t1 - t0) * load[q - i]) / all; } };
  for (let i = n, j = m; i > 0 || j > 0;) {
    const [p, q, d] = how[i][j];
    if (p && q && d < 0.5) { for (let k = i - p; k < i; k++) { pair[k] = [j - q, j - 1]; out[k].sure = true; } share(i - p, i, H[j - q].start, H[j - 1].end); }
    i -= p; j -= q;
  }
  for (let i = 0; i < n; i++) if (!pair[i]) {
    let k = i; while (k < n && !pair[k]) k++;
    const from = i ? pair[i - 1][1] + 1 : 0, to = k < n ? pair[k][0] - 1 : m - 1; // what was heard in their place
    const t0 = from <= to ? H[from].start : i ? out[i - 1].end : 0, t1 = from <= to ? H[to].end : k < n ? out[k].start : t0 + 0.3 * (k - i);
    share(i, k, t0, t1);
    i = k - 1;
  }
  return { words: out, heard: pair.filter(Boolean).length / n };
}

export const RATE = 16000; // Hz, what refine() expects
const HOP = 160, WIN = 400, N = 512, BANDS = 24;

/** The sound every 10 ms: its level (dB), how much its colour changes there, and whether it is a silence. */
function listen(x) {
  const n = Math.max(0, Math.floor((x.length - WIN) / HOP) + 1), re = new Float64Array(N), im = new Float64Array(N), mel = [], level = new Float64Array(n);
  const hann = Float64Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));
  const toMel = (f) => 2595 * Math.log10(1 + f / 700), edge = Array.from({ length: BANDS + 2 }, (_, i) => ((700 * (10 ** ((toMel(120) + ((toMel(7000) - toMel(120)) * i) / (BANDS + 1)) / 2595) - 1)) * N) / RATE);
  for (let f = 0; f < n; f++) {
    let sum = 0;
    for (let i = 0; i < N; i++) { const v = i < WIN ? x[f * HOP + i] * hann[i] : 0; re[i] = v; im[i] = 0; sum += v * v; }
    level[f] = 10 * Math.log10(sum / WIN + 1e-10);
    fft(re, im);
    mel.push(Array.from({ length: BANDS }, (_, b) => {
      let e = 0; for (let k = Math.ceil(edge[b]); k < edge[b + 2]; k++) e += (re[k] ** 2 + im[k] ** 2) * (k < edge[b + 1] ? (k - edge[b]) / (edge[b + 1] - edge[b]) : (edge[b + 2] - k) / (edge[b + 2] - edge[b + 1]));
      return Math.log(e + 1e-6);
    }));
  }
  const sorted = [...level].sort((a, b) => a - b), top = sorted[Math.floor(n * 0.95)], floor = sorted[Math.floor(n * 0.05)], gate = Math.max(top - 38, Math.min(floor + 8, top - 24));
  const change = Float64Array.from({ length: n }, (_, f) => { const a = mel[Math.max(0, f - 2)], b = mel[Math.min(n - 1, f + 2)]; return Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / BANDS); });
  const mean = change.reduce((a, b) => a + b, 0) / n || 1;
  return { n, level, change: change.map((v) => v / mean), quiet: Array.from(level, (v) => v < gate), top };
}

function fft(re, im) {
  for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= N; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < N; i += len) for (let k = 0, cr = 1, ci = 0; k < len / 2; k++) {
      const p = i + k, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
      re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
      [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
    }
  }
}

/** How long a word takes to say, in the length of one vowel: what the ear expects, before listening. */
const SMALL = new Set("a an the of to in on at is it and or as for you your we our he she i that this with from by be are was but if so".split(" "));
function weight(word) {
  const w = bare(word);
  if (/\d/.test(w)) return w.length * 2.2;
  const v = syllables(word), c = w.replace(/[aeiouy]+/g, " ").replace(/(.)\1/g, "$1").replace(/sh|th|ch|ck|ph|wh|gh|ng/g, "x").replace(/ /g, "").length;
  return (P.base + v + P.consonant * c) * (SMALL.has(w) ? P.small : 1);
}

export const P = { consonant: 0.45, base: 1.2, small: 0.6, last: 1.45, length: 9, bend: 1.6, prior: 0.45, far: 2.2, late: 0.035, change: 0.8, pause: 19, gap: 2.5, long: 22, hole: 13, reach: 0.85 };

/** Moves each word's edges to where the sound changes, near the times given. words: [{ text, start, end }], x: samples at RATE. */
export function refine(words, x) {
  const { n, change, quiet } = listen(x), k = words.length, at = (t) => Math.round((t * RATE - WIN / 2) / HOP), time = (f) => Math.max(0, (f * HOP + WIN / 2) / RATE);
  const calm = new Int32Array(n + 1); quiet.forEach((q, i) => { calm[i + 1] = calm[i] + (q ? 1 : 0); });
  const run = new Int32Array(n + 1); for (let f = 1; f <= n; f++) run[f] = quiet[f - 1] ? run[f - 1] + 1 : 0; // frames of silence just before f
  const stop = (w) => /[.,;:!?\u2026]["'\u201d\u2019)]*$/.test(w.text), load = words.map((w, i) => weight(w.text) * (i === k - 1 || stop(w) ? P.last : 1));
  const unit = (n - calm[n]) / load.reduce((a, b) => a + b, 0); // frames a vowel lasts here
  const first = quiet.indexOf(false), end = n - [...quiet].reverse().indexOf(false);
  const spots = words.map((w, i) => {
    if (!i) return [first];
    const c = at(w.start), r = Math.round((P.reach * RATE) / HOP), out = [];
    // around its rough time; and the first sound after any pause near it: a recogniser may swallow a whole pause in a word
    for (let f = Math.max(first + 1, c - 250); f <= Math.min(end - 1, c + 250); f++) if (!quiet[f] && (Math.abs(f - c) <= r || run[f] >= 10)) out.push(f);
    return out.length ? out : [Math.min(end - 1, Math.max(first + 1, c))];
  });
  const spoken = (i, s, e) => { // a word from s to e: too long or too short for it, or with a hole in the middle
    const d = e - s; if (d < 3) return 60;
    const hole = Math.max(0, calm[e] - calm[s] - 7);
    const off = Math.abs(Math.log(Math.max(0.05, (d - hole) / (load[i] * unit))));
    return P.length * (off < P.bend ? off * off : P.bend * (2 * off - P.bend)) + (P.hole * hole) / 100;
  };
  const edge = (i, f) => P.prior * Math.min(P.far, Math.abs(time(f) - words[i].start + P.late) / 0.1) - P.change * change[f] - (run[f] >= 6 ? Math.min(1, run[f] / P.long) * (stop(words[i - 1]) ? P.pause : P.gap) : 0);
  let best = [0], from = [];
  for (let i = 1; i < k; i++) {
    const now = [], back = [];
    for (const f of spots[i]) {
      let low = Infinity, arg = 0;
      const e = f - (run[f] >= 6 ? run[f] : 0);
      for (let q = 0; q < spots[i - 1].length; q++) { const s = spots[i - 1][q]; if (s >= f) break; const v = best[q] + spoken(i - 1, s, e); if (v < low) { low = v; arg = q; } }
      now.push(low + edge(i, f)); back.push(arg);
    }
    best = now; from.push(back);
  }
  let q = best.reduce((a, v, j) => (v + spoken(k - 1, spots[k - 1][j], end) < best[a] + spoken(k - 1, spots[k - 1][a], end) ? j : a), 0);
  const s = new Array(k); for (let i = k - 1; i >= 0; i--) { s[i] = spots[i][q]; if (i) q = from[i - 1][q]; }
  return words.map((w, i) => { const next = i < k - 1 ? s[i + 1] - (run[s[i + 1]] >= 6 ? run[s[i + 1]] : 0) : end; return { ...w, start: +time(s[i]).toFixed(3), end: +time(Math.max(s[i] + 2, next)).toFixed(3) }; });
}

/** Opens a silence after some of the words. words: [{ text, start, end }], x: samples at `rate`, pauses: [{ after: "no garden", seconds }].
 *  The sound is cut at the quietest point between that word and the next, and the hole is filled with the breath found there, both
 *  ways round, never with a digital zero. → { x, words }; throws when the words are not said, said twice, or run together. */
export function breathe(words, x, rate, pauses) {
  const said = words.map((w) => bare(w.text)), w20 = Math.round(rate / 50), power = (i) => { let s = 0; for (let j = i; j < i + w20; j++) s += (x[j] || 0) ** 2; return 10 * Math.log10(s / w20 + 1e-10); };
  const loud = Array.from({ length: Math.floor(x.length / w20) }, (_, i) => power(i * w20)).sort((a, b) => a - b), top = loud[Math.floor(loud.length * 0.95)];
  const cuts = pauses.map(({ after, seconds }) => {
    const want = after.split(/\s+/).map(bare).filter(Boolean), at = said.flatMap((_, i) => (want.length && want.every((w, k) => said[i + k] === w) ? [i + want.length - 1] : []));
    if (at.length !== 1) throw new Error(at.length ? `"${after}" is said ${at.length} times: give more of the words before the silence` : `"${after}" is not said in this voice`);
    if (!(seconds > 0 && seconds <= 5)) throw new Error(`a silence after "${after}" of ${seconds} s: between 0 and 5`);
    const k = at[0], from = Math.round((words[k].end - 0.04) * rate), to = Math.round(((words[k + 1]?.start ?? words[k].end + 0.04) + 0.01) * rate) - w20;
    let cut = from, low = Infinity; for (let i = from; i <= to; i += rate / 1000) { const p = power(Math.round(i)); if (p < low) { low = p; cut = Math.round(i) + (w20 >> 1); } }
    if (k < words.length - 1 && low > top - 24) throw new Error(`no breath after "${after}": it runs into "${words[k + 1].text}", and a cut there would be heard`);
    let a = cut, b = cut; const calm = (i) => power(i) < low + 6; // the breath around the cut, 0.25 s each way at most
    while (a - w20 > cut - rate / 4 && a > w20 && calm(a - w20)) a -= w20; while (b + w20 < cut + rate / 4 && b + w20 < x.length && calm(b)) b += w20;
    return { k, cut, a: Math.min(a, cut - (w20 >> 2)), b: Math.max(b, cut + (w20 >> 2)), n: Math.round(seconds * rate) };
  }).sort((p, q) => p.cut - q.cut);
  const out = new Float32Array(x.length + cuts.reduce((s, c) => s + c.n, 0)), there = (i, L) => { const m = i % (2 * L); return m < L ? m : 2 * L - 1 - m; };
  let from = 0, to = 0;
  for (const { cut, a, b, n } of cuts) {
    out.set(x.subarray(from, cut), to); to += cut - from; from = cut;
    for (let i = 0; i < n; i++) { const t = (Math.PI / 2) * (i / n); out[to + i] = x[cut - 1 - there(i, cut - a)] * Math.cos(t) + (x[cut + there(n - 1 - i, b - cut)] || 0) * Math.sin(t); }
    to += n;
  }
  out.set(x.subarray(from), to);
  const late = (i) => cuts.reduce((s, c) => s + (c.k < i ? c.n / rate : 0), 0), move = (t, d) => +(t + d).toFixed(3);
  return { x: out, words: words.map((w, i) => ({ ...w, start: move(w.start, late(i)), end: move(w.end, late(i)), ...(w.heard == null ? {} : { heard: move(w.heard, late(i)) }) })) };
}

/** The words cut into captions: at most `max` characters a line, ended at a full stop, else at the comma or the longest breath
 *  that keeps both halves readable. Each: { text, start, end, from, to } (from, to: the words it holds). */
export function captions(words, { max = 42, least = 1 } = {}) {
  const size = (a, b) => words.slice(a, b).reduce((n, w) => n + w.text.length + 1, -1), out = [];
  const ends = (w, re) => re.test(w.text.replace(/["'\u201d\u2019)]+$/, ""));
  const cut = (a, b) => {
    if (size(a, b) <= max || b - a < 2) { out.push([a, b]); return; }
    let best = a + 1, top = -Infinity;
    for (let i = a + 1; i < b; i++) {
      const l = size(a, i), r = size(i, b), breath = words[i].start - words[i - 1].end;
      const v = (ends(words[i - 1], /[,;:\u2014]$/) ? 1 : 0) + Math.min(1, 2 * breath) - (SMALL.has(bare(words[i - 1].text)) ? 0.6 : 0) - 1.6 * (Math.abs(l - r) / (l + r));
      if (v > top) { top = v; best = i; }
    }
    cut(a, best); cut(best, b);
  };
  let a = 0;
  words.forEach((w, i) => { if (i === words.length - 1 || ends(w, /[.!?\u2026]$/)) { cut(a, i + 1); a = i + 1; } });
  // a line stays a moment after its last word, and never less than `least` seconds, but leaves for the next
  return out.map(([from, to], i) => { const start = words[from].start, next = i < out.length - 1 ? words[out[i + 1][0]].start : Infinity; return { text: words.slice(from, to).map((w) => w.text).join(" "), start, end: +Math.min(next, Math.max(words[to - 1].end + 0.3, start + least)).toFixed(3), from, to: to - 1 }; });
}
