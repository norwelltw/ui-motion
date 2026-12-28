#!/usr/bin/env node
// Puts a voice in a film, and knows when each word is said.
//
//   node scripts/voice.mjs <project> <recording> --text script.txt [--at 0.4] [--lang en]    the person's recording
//   node scripts/voice.mjs <project> --say script.txt [--voice am_michael] [--speed 1] [--at 0.4]    a synthetic voice, made on
//                                                this computer (`npx hyperframes tts --list` for the others: ff_siwis speaks French)
//   node scripts/voice.mjs <project> --breathe "nobody has time for = 0.4, no garden = 0.6"    opens a silence after these words; the voice
//                                                itself is untouched. It adds up: to start over, give the recording again
//   node scripts/voice.mjs <project> --edit      opens the timing in a browser: the film plays under the words, drag what is off
//   node scripts/voice.mjs <project> --at 0.8    moves the voice in the film; alone, writes the captions again
//
// 1. Writes voice/voice.wav: 48 kHz, rumble cut, at -16 LUFS.
// 2. Hears it with `hyperframes transcribe`, puts the script's own words and spelling on what was heard, then moves each word to
//    where the sound changes (lib/align.mjs): a recogniser alone is late or early by more than 0.1 s on two words in five.
// 3. Writes voice/words.js (window.kWords, read by kit/voice.js, scripts/sound.mjs and sound_report.py) and the captions
//    voice/film.vtt and voice/film.srt, in film time.
// --text and --say take a file or the text itself. Without --text, the words are the recogniser's: read them.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { breathe, captions, match, RATE, refine } from "./lib/align.mjs";
import { loudness, SR } from "./lib/foley.mjs";

export const LEVEL = -16; // LUFS

/** voice/words.js of a project as an object, null without one. */
export function readVoice(dir) {
  const f = join(dir, "voice/words.js");
  return existsSync(f) ? { ...JSON.parse(readFileSync(f, "utf8").replace(/^[^{]*/, "").replace(/;\s*$/, "")), file: "voice/voice.wav" } : null; // never another file, whatever the project says
}

/** The project's recording, or null: a link that leads out of the project is neither served nor read. */
export function recording(dir) {
  const f = join(dir, "voice/voice.wav");
  try { return realpathSync(f) === join(realpathSync(dir), "voice/voice.wav") && statSync(f).isFile() ? f : null; } catch { return null; }
}

/** Writes voice/<name> of a project, `make(path)` giving its content: beside it first, then in its place, so that a link found there is replaced and never followed. */
export function put(dir, name, make) {
  const folder = join(dir, "voice"); mkdirSync(folder, { recursive: true });
  if (realpathSync(folder) !== join(realpathSync(dir), "voice")) throw new Error(`${folder} leads out of the project`);
  const tmp = mkdtempSync(join(folder, ".new-"));
  try { make(join(tmp, name)); renameSync(join(tmp, name), join(folder, name)); } finally { rmSync(tmp, { recursive: true, force: true }); }
}

const stamp = (t, dot) => { const ms = Math.max(0, Math.round(t * 1000)), p = (v, n = 2) => String(v).padStart(n, "0"); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${dot}${p(ms % 1000, 3)}`; };

/** Writes voice/words.js and the captions; the lines follow the words. */
export function writeVoice(dir, v) {
  v = { file: v.file, at: v.at, duration: v.duration, lines: captions(v.words), words: v.words };
  const rows = (list) => list.map((x) => "    " + JSON.stringify(x)).join(",\n");
  put(dir, "words.js", (f) => writeFileSync(f, `/* Written by ui-motion scripts/voice.mjs. Times in seconds of the recording, which starts at "at" in the film. */\nwindow.kWords = {\n  "file": ${JSON.stringify(v.file)}, "at": ${v.at}, "duration": ${v.duration},\n  "lines": [\n${rows(v.lines)}\n  ],\n  "words": [\n${rows(v.words)}\n  ]\n};\n`));
  const cue = (dot) => (l) => `${stamp(v.at + l.start, dot)} --> ${stamp(v.at + l.end, dot)}\n${l.text}\n`;
  put(dir, "film.vtt", (f) => writeFileSync(f, "WEBVTT\n\n" + v.lines.map(cue(".")).join("\n")));
  put(dir, "film.srt", (f) => writeFileSync(f, v.lines.map((l, i) => `${i + 1}\n${cue(",")(l)}`).join("\n")));
  return v;
}

const samples = (file, rate = RATE) => { const b = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-ac", "1", "-ar", String(rate), "-f", "f32le", "-"], { maxBuffer: 1 << 30 }); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const fail = (why, code = 1) => { console.error(why); process.exit(code); };

async function main() {
  const args = process.argv.slice(2), flags = new Set(["--edit"]);
  const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
  const free = args.filter((a, i) => !a.startsWith("--") && !(i && args[i - 1].startsWith("--") && !flags.has(args[i - 1])));
  const dir = resolve(free[0] || "");
  if (!free[0] || !existsSync(dir)) fail("usage: node scripts/voice.mjs <project> [<recording> --text script.txt | --say script.txt [--voice id] [--speed 1]] [--at 0.4] [--lang en] [--breathe \"words = 0.4\"] [--edit]", 2);
  const given = (v) => { if (v == null) return null; const f = [resolve(v), join(dir, v)].find((p) => v.length < 400 && existsSync(p)); if (!f && /\.(txt|md)$/i.test(v)) fail(`no file ${v}`, 2); return (f ? readFileSync(f, "utf8") : v).replace(/\s+/g, " ").trim(); };
  const say = given(opt("--say")), take = free[1] && [resolve(free[1]), join(dir, free[1])].find(existsSync);
  if (free[1] && !take) fail(`no recording ${free[1]}`, 2);
  if (args.includes("--edit")) { if (!readVoice(dir)) fail("no voice in this project yet: give it a recording or --say first", 2); return (await import("./lib/voice_editor.mjs")).edit(dir); }
  const at = opt("--at") == null ? null : Number(opt("--at"));
  if (at != null && !(at >= 0)) fail("--at: seconds of the film, 0 or more", 2);
  if (!say && !take) {
    let v = readVoice(dir); if (!v) fail("give a recording, or --say \"the text\"", 2);
    if (args.includes("--breathe")) {
      const pauses = [...(opt("--breathe") || "").matchAll(/([^=]+)=\s*(\d+(?:\.\d+)?)\s*s?[\s,;]*/g)].map((m) => ({ after: m[1].trim(), seconds: Number(m[2]) }));
      if (!pauses.length) fail('--breathe "the words before the silence = 0.4, other words = 0.6"', 2);
      const wav = recording(dir); if (!wav) fail("no voice/voice.wav in this project (a link that leads out of it is not one)", 2);
      let r; try { r = breathe(v.words, samples(wav, SR), SR, pauses); } catch (e) { fail(e.message, 2); }
      put(dir, "voice.wav", (f) => execFileSync("ffmpeg", ["-v", "error", "-f", "f32le", "-ar", String(SR), "-ac", "1", "-i", "-", "-c:a", "pcm_s16le", f], { input: Buffer.from(r.x.buffer) }));
      v = { ...v, words: r.words, duration: +(r.x.length / SR).toFixed(3) };
    }
    const w = writeVoice(dir, { ...v, at: at ?? v.at });
    return console.log(`voice from ${w.at} s to ${(w.at + w.duration).toFixed(2)} s of the film → voice/words.js, voice/film.vtt, voice/film.srt`);
  }

  const tmp = mkdtempSync(join(tmpdir(), "ui-motion-voice-")), out = join(dir, "voice/voice.wav"), who = opt("--voice", "am_michael"), lang = opt("--lang", (say && { e: "es", f: "fr", h: "hi", i: "it", j: "ja", p: "pt", z: "zh" }[who[0]]) || "en"); // a Kokoro voice says its language in its first letter
  try {
    let raw = take;
    if (say) {
      raw = join(tmp, "said.wav"); writeFileSync(join(tmp, "say.txt"), say);
      const r = spawnSync("npx", ["--yes", "hyperframes", "tts", join(tmp, "say.txt"), "-o", raw, "-v", who, "-s", opt("--speed", "1")], { encoding: "utf8" });
      if (!existsSync(raw)) fail(`${(r.stdout + r.stderr).trim()}\nThe voice is made by Kokoro, on this computer: it needs a Python with kokoro-onnx and soundfile (python3 -m venv v && v/bin/pip install kokoro-onnx soundfile), named in HYPERFRAMES_PYTHON.`);
    }
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", raw, "-af", "highpass=f=70", "-ac", "1", "-ar", "48000", join(tmp, "a.wav")]);
    const heardAt = loudness(join(tmp, "a.wav"), 0, 36000);
    if (heardAt == null) fail(`${raw} is silent`);
    put(dir, "voice.wav", (f) => execFileSync("ffmpeg", ["-v", "error", "-i", join(tmp, "a.wav"), "-af", `volume=${(LEVEL - heardAt).toFixed(2)}dB,alimiter=limit=0.84:level=0:attack=3:release=60`, "-c:a", "pcm_s16le", f]));
    const r = spawnSync("npx", ["--yes", "hyperframes", "transcribe", out, "-d", tmp, "--json", ...(lang === "en" ? [] : ["-m", opt("--model", "small"), "-l", lang])], { encoding: "utf8" });
    if (!existsSync(join(tmp, "transcript.json"))) fail(`could not hear the words: ${(r.stdout + r.stderr).trim().slice(-600)}`);
    const heard = JSON.parse(readFileSync(join(tmp, "transcript.json"), "utf8")), text = say || given(opt("--text"));
    const m = match(text ? text.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)) : heard.map((h) => h.text), heard);
    const x = samples(out), words = refine(m.words.map(({ text, start, end }) => ({ text, start, end })), x);
    const v = writeVoice(dir, { file: "voice/voice.wav", at: at ?? readVoice(dir)?.at ?? 0.4, duration: +(x.length / RATE).toFixed(3), words });
    console.log(`${words.length} words in ${v.duration.toFixed(2)} s (${Math.round((words.length / v.duration) * 60)} a minute), in the film from ${v.at} to ${(v.at + v.duration).toFixed(2)} s → voice/voice.wav, voice/words.js, voice/film.vtt, voice/film.srt`);
    if (m.heard < 0.85) console.log(`only ${Math.round(m.heard * 100)} % of the script was heard as written: is it the text of this recording? If so, check the timing with --edit`);
    const odd = m.words.filter((w) => !w.sure).map((w) => w.text);
    if (odd.length && m.heard >= 0.85) console.log(`placed by ear, not heard as written: ${odd.slice(0, 12).join(" ")}`);
    for (const l of v.lines) console.log(`  ${(v.at + l.start).toFixed(2).padStart(6)}  ${l.text}`);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
if (process.argv[1]?.endsWith("voice.mjs")) await main();
