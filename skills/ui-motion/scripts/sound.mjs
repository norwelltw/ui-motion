#!/usr/bin/env node
// Writes a film's sound from its kCue() marks: every effect lands just after its picture, where it is on screen.
//
//   node scripts/sound.mjs <project> [--music bed.mp3 [--music-at 8] [--music-land 3.7|none] [--music-gain 1]] [--sfx-dir mine/] [--room 1] [--duck 1] [--dry]
//
// 1. Opens the project through a HyperFrames preview of its own (runtime loaded) and reads window.__kCues in film time,
//    with the place on screen of the element a cue names.
// 2. Takes each kind's recording from --sfx-dir (click.wav, click-2.wav…; any other name makes a kind of its own), else from
//    kit/sounds (what touches, and places), else from the library bundled with the HyperFrames CLI (Pixabay Content License).
//    A whoosh is made as long as its move, a note in the key of the music, an impact with a body a phone can play.
// 3. Makes one file a cue in assets/sfx/ (its take, pitch, place and the film's room), measures it, and writes one <audio> each
//    between the <!-- ui-motion:sound --> markers of index.html: started so its attack or its peak lands LAG after the cue.
// 4. --music: a bed under everything, that gives way for an instant under each effect (--duck 0: not at all, 2: twice as much). It enters at a point of the
//    track chosen so a downbeat lands on the payoff (the last notify cue, or --music-land <s>; none to skip),
//    not before --music-at seconds into the track (skip a quiet intro with it).
//    --then other.mp3@7.4[+12]: from 7.4 s of the film another bed takes over, 12 s into its track (repeatable).
//    The silences the plan names (`Silences:` in the project's SHOTS.md, or --silence 5.2-5.6) cut every bed.
// 5. A voice (scripts/voice.mjs wrote voice/words.js) is placed too, over everything: the bed goes down under each phrase
//    (--voice-duck 11 dB) and comes back in the breaths longer than a second.
// 6. Says which effects the others or the music would hide, and writes sound/cues.json, which scripts/sound_report.py reads.
//    --dry says it too, before anything is rendered or written: set the gains with it.
import { cliRoots, open, rootTag, shotList } from "./lib/page.mjs";
import * as foley from "./lib/foley.mjs";
import { LEVEL as VOICE_LUFS, readVoice } from "./voice.mjs";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MIN_GAP = 0.08;       // two cues of one kind closer than this: keep the first
const BED_LUFS = -19;       // bed level before mastering, as heard, over the stretch the film uses; lower, mastering has to push the whole mix up and crushes the effects
const TOP = -5;             // no effect peaks over this (dBFS): the mix keeps room for the master
const DENSE = 2.5;          // a gain its peak does not allow is reached by holding that peak down, 8 dB at most: beyond, it is heard as crushed
const SOUNDS = fileURLToPath(new URL("../kit/sounds", import.meta.url));
// kind → takes (default: its own name in kit/sounds), level in dBFS (RMS over 50 ms around the peak; typing: the median peak of
// its keys in 5 ms windows, about 10 dB under a click's; a place: over the whole), longest clip in seconds (tap and tick: the
// press only), how much of the room it gets, and what lands on the cue: the attack ("onset", for anything struck), the loudest
// point ("peak", for a swell), or nothing ("span", a place)
const hit = (db, wet = 0.16, max = 1.2) => ({ db, max, wet, on: "onset" }), span = (db) => ({ db, max: Infinity, wet: 0, on: "span" });
const KINDS = {
  click:  { takes: ["click", "click-soft"], db: -17, max: 0.4, wet: 0.05, on: "onset" },
  tap:    { takes: ["click-soft"], db: -20, max: 0.12, wet: 0.05, on: "onset" },
  key:    { takes: ["key-press"], db: -22, max: 0.4, wet: 0.05, on: "onset" },
  type:   { takes: ["typing"], db: -18, max: 1.45, wet: 0.05, on: "onset" },
  pop:    { takes: ["pop"], db: -18, max: 0.7, wet: 0.12, on: "onset" },
  tick:   { takes: ["click-soft"], db: -20, max: 0.12, wet: 0.08, on: "onset" },
  notify: { takes: ["notification"], db: -18, max: 1.6, wet: 0.12, on: "onset" },
  impact: { takes: ["impact-bass-1", "impact-bass-2"], db: -13, max: 2.2, wet: 0.3, on: "onset" },
  riser:  { takes: ["riser"], db: -19, max: 10.1, wet: 0, on: "peak" },
  whoosh: { takes: [], db: -21, max: 6, wet: 0.12, on: "peak" },
  note:   { takes: [], db: -21, max: 1.4, wet: 0.2, on: "onset" },
  // brighter materials sit lower: the ear is keener there
  wood: hit(-18), door: hit(-17, 0.24), book: hit(-18), cloth: hit(-21), switch: hit(-20, 0.08), drop: hit(-20), glass: hit(-22), stone: hit(-20),
  splash: hit(-21), metal: hit(-22), ceramic: hit(-23), paper: hit(-22), shatter: hit(-22), crack: hit(-22), coin: hit(-24), tear: hit(-21),
  creak: hit(-22, 0.24, 1.8), ratchet: hit(-23, 0.1), buzz: hit(-22, 0.08), ring: hit(-24, 0.2, 2.6),
  rain: span(-32), window: span(-32), wind: span(-32), birds: span(-34), river: span(-33),
  cafe: span(-31), street: span(-32), steam: span(-30), sea: span(-31), sand: span(-31), fire: span(-31), night: span(-36),
};
const EVERY = 1 / 30; // seconds between two readings of a level that follows the picture
const PITCHES = [1, 1.04, 0.96]; // played faster or slower, so higher or lower (a tape speed, not atempo)

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const dir = resolve(args.find((a, i) => !a.startsWith("--") && !(i && args[i - 1].startsWith("--") && args[i - 1] !== "--dry")) || "");
if (!existsSync(join(dir, "index.html"))) { console.error("usage: node scripts/sound.mjs <project> [--music f] [--music-at s] [--music-land s|none] [--music-gain g] [--then f@s[+s]] [--silence a-b] [--sfx-dir d] [--room 0-3] [--duck n] [--voice-duck dB] [--fps n] [--dry]"); process.exit(2); }
const dry = args.includes("--dry");
// sound after light: one frame at the render's rate: --fps, else the root's data-fps, else 30 (early reads wrong sooner than late)
const fpsText = opt("--fps", ((rootTag(readFileSync(join(dir, "index.html"), "utf8"))?.tag || "").match(/\sdata-fps\s*=\s*["']?([\d.]+(?:\/[\d.]+)?)/) || [])[1] || "30");
const FPS = fpsText.split("/").map(Number).reduce((a, b) => a / b) || 30;
const LAG = +(1 / FPS).toFixed(3);

function library() {
  return cliRoots().map((r) => join(r, "dist/skills/media-use/audio/assets/sfx")).find((c) => existsSync(join(c, "manifest.json")));
}

/** The recordings of a kind: the person's own, else the kit's, else the library's; null for a kind nobody knows. */
function source(kind) {
  const own = sfxDir ? readdirSync(sfxDir).filter((f) => /\.(wav|mp3|m4a|ogg|flac)$/i.test(f) && basename(f, extname(f)).replace(/-\d+$/, "") === kind).sort() : [];
  if (own.length) return { files: own.map((f) => join(sfxDir, f)), origin: "own" };
  if (!KINDS[kind]) return null;
  const { takes } = KINDS[kind];
  if (!takes) return { files: readdirSync(SOUNDS).filter((f) => f.replace(/(-\d+)?\.ogg$/, "") === kind).sort().map((f) => join(SOUNDS, f)), origin: "ui-motion kit/sounds (CC0)" };
  if (!takes.length) return { files: [], origin: "made by ui-motion" };
  if (!lib) throw new Error("no sound library: pass --sfx-dir, or install the HyperFrames CLI (`npm i -g hyperframes`)");
  // two library names can hold the same bytes (click / click-soft): keep one, so a rotation really alternates
  const seen = new Set(), files = takes.map((k) => join(lib, `${k}.mp3`)).filter((f) => {
    const h = createHash("md5").update(readFileSync(f)).digest("hex"); return !seen.has(h) && seen.add(h);
  });
  return { files, origin: "hyperframes bundled sfx (Pixabay Content License)" };
}

/** What its kind and its gain ask of a sound, and what its peak allows. */
const volumes = (c, k, f) => ({ want: 10 ** ((k.db - (c.kind === "type" ? f.keys : k.on === "span" ? f.rms : f.db)) / 20) * (c.gain ?? 1), room: 10 ** ((TOP - f.top) / 20) }); // a very short click has all its level in its peak

/** The sound of one cue: its take, at its pitch and place, in the room. */
function make(c, k, files, n) {
  const pitch = c.kind === "type" || k.on === "span" ? 1 : PITCHES[Math.floor(n / Math.max(1, files.length)) % PITCHES.length], file = files[n % files.length];
  let s;
  if (file) s = foley.read(file, pitch);
  else if (c.kind === "whoosh") s = foley.whoosh(Math.min(4, Math.max(0.2, c.dur || 0.45)), n + 1);
  else s = foley.note(foley.scale(c.step, tonic));
  if (c.kind === "impact" && !sfxDirHas("impact")) { // a bass alone is silent on a phone: give it the body of a door that slams
    const door = foley.read(join(SOUNDS, `door${n % 2 ? "-2" : ""}.ogg`), 0.9), a = foley.measure(s), b = foley.measure(door), late = a.onset - b.onset;
    s = foley.mix([foley.lighten(s, 45), 0.8, Math.max(0, -late)], [door, 10 ** ((a.db - b.db) / 20), Math.max(0, late)]);
  }
  if (k.on === "span") s = foley.hold(s, Math.min(c.dur, duration - c.t));
  if (c.x != null) s = foley.place(s, c.x);
  let sound = foley.fit(k.on === "span" ? s : foley.room(s, k.wet * Math.min(1, ROOM), Math.max(1, ROOM))), f = foley.measure(sound);
  const { want, room } = volumes(c, k, f);
  if (c.gain > 1 && want > room) { sound = foley.dense(sound, Math.min(DENSE, want / room)); f = foley.measure(sound); }
  return { sound, pitch, f: k.on === "span" && c.level ? { ...foley.measure(foley.ride(sound, c.level, EVERY)), rms: f.rms } : f }; // its kind's level is where the function says 1
}
const sfxDirHas = (kind) => source(kind).origin === "own";

const fmt = (v) => String(Math.round(v * 1000) / 1000);

// a path given relative to the project (its own assets/) works from anywhere
const local = (f) => { const p = resolve(f); if (existsSync(p) || !existsSync(join(dir, f))) return p; return join(dir, f); };
// What was asked is checked before the browser opens.
const music1 = opt("--music") && local(opt("--music"));
if (music1 && !existsSync(music1)) { console.error(`no music file ${music1} (from here or from the project)`); process.exit(2); }
const then = args.flatMap((a, i) => (a === "--then" ? [args[i + 1]] : [])).map((v) => {
  const m = v.match(/^(.+)@(\d+(?:\.\d+)?)(?:\+(\d+(?:\.\d+)?))?$/);
  if (!m || !existsSync(local(m[1]))) { console.error(`--then ${v}: write file@film-second[+seconds into the track]`); process.exit(2); }
  return { src: local(m[1]), from: +m[2], at: +(m[3] || 0) };
}).sort((a, b) => a.from - b.from);
if (then.length && !music1) { console.error("--then takes over from a first bed: it needs --music"); process.exit(2); }

async function readCues() {
  const film = await open(dir);
  try {
    const all = [];
    for (let st = 0; st < film.duration; st += 1) { await film.seek(st); all.push(...(await film.page.evaluate(() => {
      const rootEl = document.querySelector("[data-composition-id]");
      const root = window.__timelines[rootEl.getAttribute("data-composition-id")];
      const ids = new Map(Object.entries(window.__timelines).map(([k, v]) => [v, k]));
      const hostStart = (tl) => { // fallback: a registered sub-timeline not nested in the root one
        const id = ids.get(tl); if (!id) return null;
        let off = 0;
        for (let e = document.querySelector(`[data-composition-id="${id}"]`); e && e !== rootEl; e = e.parentElement) off += parseFloat(e.getAttribute("data-start") || 0);
        return off;
      };
      const film = (tl, t) => {
        let x = t, cur = tl;
        while (cur && cur !== root) {
          if (!cur.parent || cur.parent === gsap.globalTimeline) { const h = hostStart(cur); return h == null ? null : h + x; }
          x = cur.startTime() + x / (cur.timeScale() || 1); cur = cur.parent;
        }
        return x;
      };
      return (window.__kCues || []).map((c, i) => ({ i, kind: c.kind, own: c.t, t: film(c.tl, c.t), dur: c.dur, gain: c.gain, step: c.step || 0, level: typeof c.level === "function", x: c.x instanceof Element || typeof c.x === "function" ? "page" : c.x }));
    }))); }
    // read once a second, so every cue came back many times: keep one of each
    const placed = all.filter((c) => c.t != null), lost = all.filter((c) => c.t == null && !placed.some((p) => p.kind === c.kind && p.own === c.own));
    const out = [...new Map([...placed, ...lost].map((c) => [`${c.kind}@${c.t?.toFixed(4) ?? `? (${c.own} in its own timeline)`}`, c])).values()];
    // an element (or a function) gives its place on screen: at its cue, or at both ends of the move
    for (const c of out.filter((c) => c.x === "page")) {
      const at = [];
      for (const t of c.t == null ? [] : c.kind === "whoosh" ? [c.t - c.dur / 2, c.t + c.dur / 2] : [c.t]) {
        await film.seek(Math.min(film.duration - 0.01, Math.max(0, t)));
        at.push(await film.page.evaluate((i) => { const { x } = window.__kCues[i], r = x.getBoundingClientRect?.(); return Math.min(1, Math.max(0, r ? (r.width || r.height ? (r.left + r.width / 2) / innerWidth : 0.5) : x())); }, c.i));
      }
      c.x = at.length > 1 ? at : at[0] ?? null;
    }
    for (const c of out.filter((c) => c.level)) { // its loudness, read all along on the film itself
      c.level = [];
      for (let t = c.t ?? Infinity; t < Math.min(film.duration, c.t + (c.dur || film.duration)) + EVERY; t += EVERY) { await film.seek(Math.min(film.duration - 0.01, Math.max(0, t))); c.level.push(Math.min(1, Math.max(0, +(await film.page.evaluate((i) => window.__kCues[i].level(), c.i)) || 0))); }
    }
    return { cues: out, duration: film.duration, errors: film.errors };
  } finally { await film.close(); }
}

const { cues: raw, duration, errors } = await readCues();
if (errors.length) console.log(`page errors: ${errors.slice(0, 3).join(" | ")}`);
const lib = library(), sfxDir = opt("--sfx-dir") && local(opt("--sfx-dir")), ROOM = Number(opt("--room", 1));
for (const c of raw) if (!KINDS[c.kind] && source(c.kind)) KINDS[c.kind] = c.dur ? span(-34) : hit(-19); // a kind of the film's own
const bad = raw.filter((c) => !KINDS[c.kind] || c.t == null), called = (c) => `${c.kind}@${c.t ?? `${c.own} of its own timeline`}`;
for (const c of bad) console.log(`skipped cue ${called(c)}: ${KINDS[c.kind] ? "not on the film's timeline" : `unknown kind: put a ${c.kind}.wav in a folder and pass --sfx-dir`}`);
const seen = new Set();
const cues = raw.filter((c) => KINDS[c.kind] && c.t != null && c.t >= 0 && c.t < duration)
  .filter((c) => { const k = `${c.kind}@${c.t.toFixed(3)}`; if (seen.has(k)) return false; seen.add(k); return true; })
  .sort((a, b) => a.t - b.t);
const kept = [], last = {};
for (const c of cues) {
  if (last[c.kind] != null && c.t - last[c.kind] < MIN_GAP) { console.log(`merged ${c.kind}@${fmt(c.t)} into the one ${fmt(c.t - last[c.kind])} s before`); continue; }
  if (c.kind === "type" && c.dur < 0.15) c.kind = "key";
  if (KINDS[c.kind].on === "span") c.dur ||= duration - c.t; // a place with no end lasts as long as the film
  kept.push(c); last[c.kind] = c.t;
}
const voice = readVoice(dir);
if (!kept.length && !opt("--music") && !voice) { console.log("no kCue() marks in this film: add kCue(tl, kind, t) where each sound's cause is on screen"); process.exit(1); }

if (kept.some((c) => c.kind === "type")) for (const file of source("type").files) {
  const { dur, onset } = foley.measure(foley.read(file));
  if (dur - onset < 0.25) { console.error(`${file} is too short to type with (${fmt(dur)} s): record a burst of keys, a second or more`); process.exit(2); }
}
const track = music1 && foley.read(music1);
let tonic = 0;
if (track && kept.some((c) => c.kind === "note")) { const k = foley.key(track); tonic = k.tonic; console.log(`notes on the five of ${k.name} major, the closest to the track (fit ${k.fit.toFixed(2)} of 1)`); }

const out = dry ? mkdtempSync(join(tmpdir(), "ui-motion-sfx-")) : join(dir, "assets/sfx");
if (!dry) { // the files the run before made go, and only those: assets/sfx may hold the person's own
  mkdirSync(out, { recursive: true });
  const before = join(dir, "sound/cues.json");
  if (existsSync(before)) for (const c of JSON.parse(readFileSync(before, "utf8")).cues || []) if (/^assets\/sfx\/\d+-[\w-]+\.wav$/.test(c.file)) rmSync(join(dir, c.file), { force: true });
}

const clips = [], plan = [], parts = []; // parts: what plays when, to tell what hides what
// Studio lanes: each clip on the lowest track from 41 up that it does not overlap (music on 40), so `check` sees
// no two clips of one track playing at once
const lanes = [];
const lane = (a, b) => {
  let i = lanes.findIndex((l) => l.every(([s, e]) => b <= s + 1e-3 || a >= e - 1e-3));
  if (i < 0) i = lanes.push([]) - 1;
  lanes[i].push([a, b]); return 41 + i;
};
const turn = {};
kept.forEach((c, i) => {
  const k = KINDS[c.kind], { files, origin } = source(c.kind), n = (turn[c.kind] = (turn[c.kind] ?? -1) + 1);
  const { sound, pitch, f } = make(c, k, files, n), src = `assets/sfx/${String(i + 1).padStart(2, "0")}-${c.kind}.wav`;
  if (!dry) foley.write(join(dir, src), sound);
  const { want, room } = volumes(c, k, f), vol = Math.min(3.98, want, room);
  if (c.gain > 1 && want > 1.1 * room) console.log(`${c.kind}@${fmt(c.t)}: gain ${fmt(c.gain)} does no more than ${fmt((c.gain * room) / want)}, its peak is at ${TOP} dB: take a heavier kind, or clear what plays over it`);
  if (Math.min(want, room) > 3.98) console.log(`${c.kind}@${fmt(c.t)}: needs volume ${fmt(want)}, capped at 3.98 (+12 dB): its file is too quiet for the kind, use another take`);
  const pieces = [];
  if (c.kind === "type") { // a burst as long as the typing, from the file's first key; chained if longer than the file
    const from = Math.max(0, f.onset - 0.005), span = f.dur - from - 0.05;
    let at = c.t + LAG, left = c.dur + 0.06, m = 0;
    while (left > 0.05) { const d = Math.min(left, k.max, span); pieces.push({ start: at, mediaStart: from + ((m * 0.37) % Math.max(0.01, span - d)), dur: d, fadeOut: Math.min(0.06, d / 3) }); at += d; left -= d; m++; }
  } else if (k.on === "span") {
    const dur = f.dur; // comes up and goes away: a place has no attack
    pieces.push({ start: c.t, mediaStart: 0, dur, ...(c.level ? {} : { fadeIn: Math.min(0.8, dur / 4), fadeOut: Math.min(1, dur / 4) }) }); // a level that follows the picture begins and ends as it says
  } else {
    let start = c.t + LAG - (k.on === "peak" ? f.peak : f.onset), mediaStart = 0;
    if (start < 0) { mediaStart = -start; start = 0; }
    const dur = Math.min(k.max * (c.kind === "tap" || c.kind === "tick" ? 1 : 1.25), f.dur - mediaStart, duration - start);
    pieces.push({ start, mediaStart, dur, fadeOut: dur < f.dur - 0.02 ? Math.min(0.12, dur / 3) : 0 });
  }
  pieces.forEach((p, j) => {
    const id = `sfx-${i + 1}${pieces.length > 1 ? String.fromCharCode(97 + j) : ""}`;
    parts.push({ i, start: p.start, end: p.start + p.dur, media: p.mediaStart, env: f.env, high: f.high, gain: 20 * Math.log10(vol) });
    clips.push(`<audio id="${id}" class="clip" src="${src}" data-start="${fmt(p.start)}" data-duration="${fmt(p.dur)}"` +
      (p.mediaStart ? ` data-media-start="${fmt(p.mediaStart)}"` : "") +
      ` data-volume="${fmt(vol)}"` + (p.fadeIn ? ` data-fade-in="${fmt(p.fadeIn)}"` : "") + (p.fadeOut ? ` data-fade-out="${fmt(p.fadeOut)}"` : "") + ` data-track-index="${lane(p.start, p.start + p.dur)}"></audio>`);
  });
  plan.push({ id: `sfx-${i + 1}`, kind: c.kind, t: +fmt(c.t), dur: +fmt(c.dur || 0), file: src, origin, pitch, volume: +fmt(vol),
    ...(c.x == null ? {} : { x: [c.x].flat().map((v) => +v.toFixed(2)) }), ...(c.level ? { level: c.level.map((v) => +v.toFixed(2)) } : {}), lands: +fmt(c.t + LAG), on: k.on, start: +fmt(pieces[0].start), mediaStart: +fmt(pieces[0].mediaStart), end: +fmt(pieces.at(-1).start + pieces.at(-1).dur),
    ...(c.kind === "type" ? { keyRate: +f.keyRate.toFixed(1) } : {}) });
});

// The track's beats (from `hyperframes beats` on a scratch project holding only the track), cached in sound/.
function beats(src) {
  const id = createHash("md5").update(readFileSync(src)).digest("hex").slice(0, 8), cache = join(dir, "sound", `beats-${basename(src)}-${id}.json`);
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, "utf8"));
  const tmp = mkdtempSync(join(tmpdir(), "ui-motion-beats-"));
  try {
    copyFileSync(src, join(tmp, "track" + extname(src)));
    writeFileSync(join(tmp, "index.html"), `<!doctype html><html><body><div id="root" data-composition-id="main" data-width="1920" data-height="1080" data-duration="1">` +
      `<audio id="music" data-timeline-role="music" class="clip" src="track${extname(src)}" data-start="0" data-duration="1"></audio></div></body></html>`);
    execFileSync("npx", ["--yes", "hyperframes", "beats", tmp, "--json"], { stdio: "pipe" });
    const out = join(tmp, "beats", `track${extname(src)}.json`);
    const b = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")).beats || [] : [];
    if (!dry) { mkdirSync(join(dir, "sound"), { recursive: true }); writeFileSync(cache, JSON.stringify(b) + "\n"); }
    return b;
  } catch { return []; } finally { rmSync(tmp, { recursive: true, force: true }); }
}

// the voice, at its own level: what is said comes first, the rest is set under it
const speech = []; // when somebody speaks, in film time: breaths under a second are part of the phrase, so the bed does not pump
if (voice) {
  if (!existsSync(join(dir, voice.file))) { console.error(`${voice.file} is missing: run scripts/voice.mjs again`); process.exit(1); }
  for (const w of voice.words) { const a = voice.at + w.start, b = voice.at + w.end, on = speech.at(-1); if (on && a - on[1] < 1) on[1] = b; else speech.push([a, b]); }
  const end = Math.min(duration, voice.at + voice.duration), f = foley.measure(foley.read(join(dir, voice.file)));
  if (speech.at(-1)[1] > duration + 0.05) console.log(`the voice is cut: it speaks until ${fmt(speech.at(-1)[1])} s and the film ends at ${fmt(duration)} s`);
  parts.push({ i: -2, start: voice.at, end, media: 0, env: f.env, high: f.high, gain: 0 });
  clips.unshift(`<audio id="voice" data-timeline-role="voiceover" class="clip" src="${voice.file}" data-start="${fmt(voice.at)}" data-duration="${fmt(end - voice.at)}" data-volume="1" data-track-index="39"></audio>`);
}

/** How much the bed gives way at a time of the film, 1 = not at all: 4 dB for the instant of an effect, 7 dB for a big one. */
const DUCK = Number(opt("--duck", 1)), dips = plan.filter((p) => p.kind !== "type" && p.on !== "span").map((p) => {
  const big = p.kind === "impact" || p.kind === "notify", at = p.on === "peak" ? p.lands - 0.12 : p.lands;
  return { from: at - 0.06, down: at, up: at + (big ? 0.25 : 0.1), to: at + (big ? 0.8 : 0.35), low: 10 ** ((-(big ? 7 : 4) * DUCK) / 20) };
}).concat(speech.map(([a, b]) => ({ from: a - 0.35, down: a - 0.05, up: b + 0.1, to: b + 0.7, low: 10 ** (-Number(opt("--voice-duck", 11)) / 20) })));
const dip = (t) => dips.reduce((g, d) => Math.min(g, t <= d.from || t >= d.to ? 1 : t < d.down ? 1 - (1 - d.low) * ((t - d.from) / (d.down - d.from)) : t <= d.up ? d.low : d.low + (1 - d.low) * ((t - d.up) / (d.to - d.up))), 1);

const LANE_MAX = 512; // the points a volume lane may have (CLI 0.8.212)
/** The points of a line without those the ones around them give within eps. */
const thin = (points, eps) => points.reduce((kept, p, i) => {
  const a = kept.at(-1), b = points[i + 1];
  if (!a || !b || Math.abs(p.v - (a.v + ((b.v - a.v) * (p.t - a.t)) / (b.t - a.t))) > eps) kept.push(p);
  return kept;
}, []);

// a bed over [from, to] of the film, `at` s into its track, cut by the silences: one clip per piece
const silenceLine = args.flatMap((a, i) => (a === "--silence" ? [args[i + 1]] : [])).join(", ") || (shotList(dir).match(/^\W*Silences\W*:(.*)$/im) || [0, ""])[1];
const silences = /^\W*(none|no|aucune?)\b/i.test(silenceLine) ? [] : [...silenceLine.replace(/\(.*?(\)|$)/g, "").matchAll(/(\d+(?:[.,]\d+)?)\s*s?\s*(?:[-–]|to\b)\s*(\d+(?:[.,]\d+)?)/g)].map((m) => [m[1], m[2]].map((x) => +x.replace(",", "."))).sort((a, b) => a[0] - b[0]);
function bed(id, src, m, at, from, to, g) {
  if (!dry) mkdirSync(join(dir, "assets/music"), { recursive: true });
  const name = basename(src), dst = join(dir, "assets/music", name), vol = Math.min(3.98, 10 ** ((BED_LUFS - (foley.loudness(src, at, to - from) ?? m.rms)) / 20) * g);
  if (!dry && resolve(src) !== resolve(dst)) copyFileSync(src, dst); // the same name may hold another track
  const end = Math.min(to, from + m.dur - at), pieces = [];
  let t = from;
  for (const [a, b] of silences) if (b > t && a < end) { if (a > t) pieces.push([t, a]); t = b; }
  if (t < end - 0.05) pieces.push([t, end]);
  clips.unshift(...pieces.map(([a, b], i) => {
    const media = at + a - from, last = b >= duration - 0.05;
    parts.push({ i: -1, start: a, end: b, media, env: m.env, high: m.high, gain: 20 * Math.log10(vol), dips: true });
    const times = [...new Set([a, ...dips.flatMap((d) => [d.from, d.down, d.up, d.to]).filter((t) => t > a && t < b)].map((t) => +t.toFixed(3)))].sort((x, y) => x - y);
    let points = times.map((t) => ({ t: +(t - a).toFixed(3), v: +dip(t).toFixed(4) }));
    for (let eps = 1e-4; points.length > LANE_MAX; eps *= 2) points = thin(points, eps); // under a crowd of effects, the bed follows them less closely
    // the lane multiplies data-volume at render (measured, CLI 0.8.212)
    const lane = JSON.stringify({ version: 1, lanes: [{ target: "volume", points }] });
    return `<audio id="${id}${i ? `-${i + 1}` : ""}" data-timeline-role="music" class="clip" src="assets/music/${name}" data-start="${fmt(a)}" data-duration="${fmt(b - a)}"` +
      (media ? ` data-media-start="${fmt(media)}"` : "") + ` data-volume="${fmt(vol)}"` + (points.length > 1 ? ` data-automation="${lane.replaceAll('"', "&quot;")}"` : "") + ` data-fade-in="${a === 0 ? 0.25 : 0.01}" data-fade-out="${fmt(last ? Math.min(1.2, (b - a) / 4) : 0.05)}" data-track-index="40"></audio>`;
  }));
  return { file: `assets/music/${name}`, at: +fmt(at), from: +fmt(from), volume: +fmt(vol), duration: +fmt(end - from), pieces: pieces.map((p) => p.map((v) => +fmt(v))) };
}

let music = null;
if (opt("--music")) {
  const src = music1, g = Number(opt("--music-gain", 1));
  let at = Number(opt("--music-at", 0)), landed = null;
  const m = foley.measure(track);
  // Land a downbeat on the payoff: the last notify cue unless --music-land <s> or none.
  const landOpt = opt("--music-land", "auto"), notify = plan.filter((p) => p.kind === "notify").at(-1);
  const land = landOpt === "none" ? null : landOpt === "auto" ? (notify ? notify.lands : null) : Number(landOpt);
  if (land != null) {
    const b = beats(src);
    if (b.length >= 8) {
      const phase = [0, 1, 2, 3].map((k) => { const v = b.filter((_, i) => i % 4 === k).map((x) => x.strength); return v.reduce((x, y) => x + y, 0) / v.length; });
      const p = phase.indexOf(Math.max(...phase));
      const down = b.filter((_, i) => i % 4 === p).map((x) => x.time);
      const hit = down.find((d) => d - land >= at - 1e-6 && d - land + duration <= m.dur);
      if (hit != null) {
        if (Math.abs(hit - land - at) > 0.02) console.log(`music enters at ${fmt(hit - land)} s, not ${fmt(at)}: the first downbeat on the payoff after --music-at (which is the earliest entry; --music-land none enters exactly there)`);
        at = hit - land; landed = { beat: +fmt(hit), film: +fmt(land) };
      }
      else console.log(`no downbeat of the track lands on ${fmt(land)} s with the bed entering after ${fmt(at)} s; kept --music-at`);
    } else console.log("could not read the track's beats (`npx hyperframes beats`); kept --music-at");
  }
  music = { ...bed("music", src, m, at, 0, then[0]?.from ?? duration, g), downbeatOnPayoff: landed };
  music.then = then.map((n, i) => bed(`music-${"bcdefgh"[i]}`, n.src, foley.measure(foley.read(n.src)), n.at, n.from, then[i + 1]?.from ?? duration, g));
}

const page = join(dir, "index.html");
let html = readFileSync(page, "utf8");
const START = "<!-- ui-motion:sound", END = "<!-- /ui-motion:sound -->";
html = html.replace(new RegExp(`\\n?[ \\t]*${START}[\\s\\S]*?${END}`), "");
const root = rootTag(html);
if (!root) { console.error("no data-composition-id element in index.html"); process.exit(1); }
const pos = root.end;
const indent = (html.slice(pos).match(/\n([ \t]*)\S/) || [0, "  "])[1];
const block = `\n${indent}${START} (written by scripts/sound.mjs from the kCue marks: change the cues, then run it again) -->\n` +
  clips.map((c) => indent + c).join("\n") + `\n${indent}${END}`;
html = html.slice(0, pos) + block + html.slice(pos);

const counts = plan.reduce((a, p) => ((a[p.kind] = (a[p.kind] || 0) + 1), a), {});
const struck = plan.filter((p) => p.kind !== "type" && p.on !== "span" && !(p.kind === "note" && plan.some((q) => q.kind === "note" && q.t < p.t && p.t - q.t < 0.2))); // the notes of a chord count as one
const dense = struck.filter((p) => struck.filter((q) => Math.abs(q.t - p.t) < 0.5).length > 3);
const report = { duration: +fmt(duration), lag: LAG, cues: plan, skipped: bad.map(called), music, silences, ...(voice ? { voice: { file: voice.file, at: voice.at, lufs: VOICE_LUFS, speech: speech.map((v) => v.map((t) => +fmt(t))) } } : {}), licences: [...new Set(plan.map((p) => p.origin))] };
if (dry) rmSync(out, { recursive: true, force: true });
if (!dry) {
  writeFileSync(page, html);
  mkdirSync(join(dir, "sound"), { recursive: true });
  writeFileSync(join(dir, "sound/cues.json"), JSON.stringify(report, null, 1) + "\n");
}
console.log(`${dry ? "(dry) " : ""}${plan.length} effects (${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")})` +
  (music ? `, music bed from ${music.at} s into the track at volume ${music.volume}${music.downbeatOnPayoff ? `, a downbeat on the payoff at ${music.downbeatOnPayoff.film} s` : ""}${music.then.map((n) => `, then ${basename(n.file)} from ${n.from} s`).join("")}${silences.length ? `, silent ${silences.map((s) => s.join("-")).join(", ")}` : ""}` : ", no music") + (voice ? `, the voice from ${fmt(speech[0][0])} to ${fmt(speech.at(-1)[1])} s` : "") + ` → index.html, sound/cues.json`);
if (dense.length) console.log(`busy: more than 3 effects within 1 s around ${[...new Set(dense.map((p) => fmt(p.t)))].slice(0, 5).join(", ")} s; drop the least important`);
// what plays just before an effect, the others and the bed as they are placed. It is heard when it stands 5 dB over that
// (3 in the finished film: mastering takes about 2 off a peak), on the whole or over 250 Hz alone (a bass tail does not hide a
// click); under 5 dB over 250 Hz, a phone does not play it
const level = (part, t, band) => { const k = Math.floor((t - part.start + part.media) * 200); return t < part.start || t >= part.end || !(k in part[band]) ? -120 : part[band][k] + part.gain + (part.dips ? 20 * Math.log10(dip(t)) : 0); };
const steps = (a, b) => Array.from({ length: Math.round((b - a) * 200) }, (_, i) => a + i / 200), middle = (v) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
plan.forEach((p, i) => {
  if (p.kind === "type" || p.on === "span") return;
  const before = steps(p.lands - 0.33, p.lands - 0.06), mine = parts.filter((q) => q.i === i);
  const others = parts.filter((q) => q.i !== i && !(p.kind === "note" && plan[q.i]?.kind === "note")); // the notes of a chord carry each other
  const over = (band) => Math.max(...steps(p.lands - 0.02, p.lands + 0.12).map((t) => Math.max(...mine.map((q) => level(q, t, band))))) -
    Math.max(-60, middle(before.map((t) => 10 * Math.log10(others.reduce((a, q) => a + 10 ** (level(q, t, band) / 10), 1e-12)))));
  const all = over("env"), phone = over("high");
  if (phone >= 5) return;
  const loudest = others.map((q) => [middle(before.map((t) => level(q, t, "high"))), q.i]).sort((a, b) => b[0] - a[0])[0]?.[1] ?? -1, what = loudest === -2 ? "the voice" : loudest < 0 ? "the music" : `${plan[loudest].kind}@${fmt(plan[loudest].t)}`;
  if (all < 5) console.log(`hidden: ${p.kind}@${fmt(p.t)} is ${fmt(all)} dB over ${what} (5 to be heard): move it, raise its gain, or drop it`);
  else console.log(`silent on a phone: ${p.kind}@${fmt(p.t)} is ${fmt(phone)} dB over ${what} above 250 Hz (5 to be heard): move it, or layer something with a body on it`);
});
