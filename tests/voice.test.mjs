// The voice: the script's words on what was heard, their edges on the sound, the captions, and the words on screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { breathe, captions, match, RATE, refine } from "../skills/ui-motion/scripts/lib/align.mjs";
import { put, readVoice, recording, writeVoice } from "../skills/ui-motion/scripts/voice.mjs";
import { accept, allowed } from "../skills/ui-motion/scripts/lib/voice_editor.mjs";

const kit = (f) => readFileSync(new URL(`../skills/ui-motion/kit/${f}`, import.meta.url), "utf8");
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b} (within ${by})`);

test("match puts the script's words on what was heard, names and figures too", () => {
  const heard = [["Plot", 0, 0.3], ["share", 0.3, 0.6], ["finds", 0.7, 1], ["400,000", 1, 2.2], ["homes.", 2.2, 2.6]].map(([text, start, end]) => ({ text, start, end }));
  const m = match("Plotshare finds four hundred thousand homes.".split(" "), heard);
  assert.deepEqual(m.words.map((w) => w.text), ["Plotshare", "finds", "four", "hundred", "thousand", "homes."]);
  near(m.words[0].start, 0, 1e-9, "a name heard in two words starts with the first");
  near(m.words[0].end, 0.6, 1e-9, "and ends with the last");
  near(m.words[2].start, 1, 1e-9, "a number heard in figures starts with them"); near(m.words[4].end, 2.2, 1e-9, "and ends with them");
  assert.ok(m.words[2].start < m.words[3].start && m.words[3].start < m.words[4].start);
  assert.equal(m.words[5].start, 2.2);
});

test("match survives a word the recogniser missed and one it added", () => {
  const heard = [["We", 0, 0.2], ["uh", 0.2, 0.4], ["build", 0.4, 0.8], ["that", 1, 1.4]].map(([text, start, end]) => ({ text, start, end }));
  const m = match(["We", "build", "houses", "that"], heard);
  assert.equal(m.words[1].start, 0.4); assert.ok(m.words[2].start >= 0.8 && m.words[2].end <= 1);
  near(m.heard, 0.75, 1e-9, "three of four heard");
  assert.deepEqual(m.words.map((w) => !!w.sure), [true, true, false, true]);
});

test("match shares one heard word between two of the script", () => {
  const m = match(["Set", "up", "once."], [{ text: "Setup", start: 0, end: 0.6 }, { text: "once.", start: 0.6, end: 1 }]);
  assert.equal(m.words[0].start, 0); near(m.words[1].start, 0.3, 1e-9, "up"); near(m.words[1].end, 0.6, 1e-9, "its end"); assert.equal(m.heard, 1);
});

// words as a voice makes them: harmonics of one pitch, each word with its own colour, over a faint noise
function speak(words) {
  const x = new Float32Array(Math.round((words.at(-1)[2] + 0.4) * RATE)); let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < x.length; i++) x[i] = 0.0005 * rnd();
  words.forEach(([, a, b], k) => { const hz = [300, 1100, 500, 2000, 800][k % 5], n0 = Math.round(a * RATE), n1 = Math.round(b * RATE); for (let h = 1; h < 40; h++) { const f = 120 * h, g = 0.12 / (1 + ((f - hz) / 200) ** 2); for (let i = n0; i < n1; i++) x[i] += g * Math.sin((2 * Math.PI * f * i) / RATE) * Math.min(1, (i - n0) / 160, (n1 - i) / 160); } });
  return x;
}
const TRUE = [["Give", 0.3, 0.55], ["people", 0.55, 0.95], ["windows,", 0.95, 1.45], ["then", 2.05, 2.3], ["orange", 2.3, 2.75], ["paint.", 2.75, 3.15]];

test("refine moves words to where the sound changes, and out of the pauses", () => {
  const off = [0.1, 0.13, 0.2, -0.45, 0.12, -0.09]; // as a recogniser errs: late in a phrase, a pause swallowed by the next word
  const rough = TRUE.map(([text, start], i) => ({ text, start: start + off[i], end: (TRUE[i + 1]?.[1] ?? 3.2) + (off[i + 1] || 0) }));
  const fine = refine(rough, speak(TRUE));
  TRUE.forEach(([text, start], i) => near(fine[i].start, start, 0.05, text));
  assert.ok(fine[2].end < 1.6, "a word ends where the pause starts, not where the next one does");
  assert.ok(fine.every((w, i) => w.end > w.start && (!i || w.start >= fine[i - 1].end - 0.03)));
});

test("breathe opens a silence after a word, moves what follows, and leaves the voice alone", () => {
  const x = speak(TRUE), said = TRUE.map(([text, start, end]) => ({ text, start, end })), r = breathe(said, x, RATE, [{ after: "people windows", seconds: 0.5 }]);
  assert.equal(r.x.length, x.length + RATE / 2);
  assert.deepEqual(r.words.map((w) => w.start), [0.3, 0.55, 0.95, 2.55, 2.8, 3.25]); assert.equal(r.words[2].end, 1.45);
  const cut = 2.0 * RATE, level = (a, from, to) => Math.sqrt(a.slice(from, to).reduce((s, v) => s + v * v, 0) / (to - from));
  assert.deepEqual([...r.x.slice(0, 1.45 * RATE)], [...x.slice(0, 1.45 * RATE)]); assert.deepEqual([...r.x.slice(2.55 * RATE)], [...x.slice(2.05 * RATE)]);
  const hole = level(r.x, 1.5 * RATE, cut), room = level(x, 1.5 * RATE, cut); assert.ok(hole > room / 2 && hole < room * 2, `the hole holds the room (${hole} for ${room})`);
  assert.throws(() => breathe(said, x, RATE, [{ after: "Give", seconds: 0.5 }]), /no breath after "Give"/);
  assert.throws(() => breathe(said, x, RATE, [{ after: "door", seconds: 0.5 }]), /is not said/);
  assert.throws(() => breathe([...said, { text: "paint", start: 3.2, end: 3.3 }], x, RATE, [{ after: "paint", seconds: 0.5 }]), /said 2 times/);
});

const words = "Every winter, four hundred thousand homes throw their heat through the window. Nobody sees it.".split(" ").map((text, i) => ({ text, start: +(0.3 * i + (i > 11 ? 0.4 : 0)).toFixed(3), end: +(0.3 * i + 0.28 + (i > 11 ? 0.4 : 0)).toFixed(3) }));

test("voice.mjs --breathe rewrites the voice, its timing and its captions", () => {
  const dir = mkdtempSync(join(tmpdir(), "voice-breathe-")), run = (...a) => spawnSync("node", [fileURLToPath(new URL("../skills/ui-motion/scripts/voice.mjs", import.meta.url)), dir, ...a], { encoding: "utf8" });
  put(dir, "voice.wav", (f) => execFileSync("ffmpeg", ["-v", "error", "-f", "f32le", "-ar", String(RATE), "-ac", "1", "-i", "-", "-ar", "48000", f], { input: Buffer.from(speak(TRUE).buffer) }));
  const before = writeVoice(dir, { file: "voice/voice.wav", at: 0.4, duration: speak(TRUE).length / RATE, words: TRUE.map(([text, start, end]) => ({ text, start, end })) });
  const r = run("--breathe", "people windows = 0.5"); assert.equal(r.status, 0, r.stderr);
  const v = readVoice(dir); near(v.duration, before.duration + 0.5, 0.002, "the voice lasts longer"); near(v.words[3].start, TRUE[3][1] + 0.5, 0.002, "what follows is said later");
  rmSync(join(dir, "voice/voice.wav")); assert.equal(run("--breathe", "people windows = 0.5").status, 2, "no recording, no silence");
  rmSync(dir, { recursive: true });
});

test("captions hold every word once, in lines that fit, and never overlap", () => {
  const lines = captions(words);
  assert.equal(lines.map((l) => l.text).join(" "), words.map((w) => w.text).join(" "));
  assert.ok(lines.every((l) => l.text.length <= 42), lines.map((l) => l.text).join(" | "));
  assert.equal(lines.at(-1).text, "Nobody sees it.");
  lines.forEach((l, i) => { assert.equal(l.start, words[l.from].start); if (i) assert.ok(lines[i - 1].end <= l.start); });
});

test("a voice is written and read back, with its captions in film time", () => {
  const dir = mkdtempSync(join(tmpdir(), "voice-test-")); mkdirSync(join(dir, "voice"));
  try {
    assert.equal(readVoice(dir), null);
    const v = writeVoice(dir, { file: "voice/voice.wav", at: 1.5, duration: 6, words });
    assert.deepEqual(readVoice(dir), v);
    assert.match(readFileSync(join(dir, "voice/film.vtt"), "utf8"), /^WEBVTT\n\n00:00:01\.500 --> /);
    assert.match(readFileSync(join(dir, "voice/film.srt"), "utf8"), /^1\n00:00:01,500 --> [\d:,]+\nEvery winter/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the editor takes only the words of this recording, in order, and keeps what was heard", () => {
  const old = { file: "voice/voice.wav", at: 0.4, duration: 6, lines: [], words }, sent = structuredClone(words);
  sent[3].start += 0.05; sent[2].end = sent[3].start;
  const v = accept(old, { at: 0.6, words: sent });
  assert.equal(v.at, 0.6); assert.deepEqual(v.words[3].heard, [words[3].start, words[3].end]); assert.equal(v.words[0].heard, undefined);
  const back = accept(v, { at: 0.6, words }); assert.equal(back.words[3].heard, undefined, "put back where it was heard");
  assert.throws(() => accept(old, { at: 0, words: sent.slice(1) }), /not the words/);
  const wrong = structuredClone(words); wrong[4].start = 0; assert.throws(() => accept(old, { at: 0, words: wrong }), /out of order/);
  assert.throws(() => accept(old, { at: 0, words: words.map(() => ({ start: "x", end: "<b>" })) }), /out of order/);
});

function page() {
  const c = vm.createContext({ console, Math, window: {}, document: { getElementById: () => null } });
  vm.runInContext(kit("motion.js") + kit("voice.js"), c);
  c.window.kWords = { at: 0.4, words, lines: captions(words) };
  return c;
}

test("kVoice says when words are said, in film time, and refuses one that is not", () => {
  const v = vm.runInContext("kVoice()", page());
  near(v.at("winter"), 0.7, 1e-9, "winter"); near(v.at("the window"), 0.4 + words[10].start, 1e-9, "two words");
  near(v.till("window"), 0.4 + words[11].end, 1e-9, "its end"); assert.equal(v.line(-1).text, "Nobody sees it.");
  assert.throws(() => v.at("orange"), /"orange" is not said; what is: Every winter/);
  assert.throws(() => v.at("winter", 2), /not said 2 times/);
});

test("kSay lands each word just before its sound, and an unsaid one with the word before", () => {
  const c = page(), at = [];
  c.spans = ["400,000", "homes", "throw", "heat"].map((textContent) => ({ textContent }));
  c.el = { __words: c.spans, textContent: "400,000 homes throw heat" };
  c.move = (tl, s, t) => at.push([s.textContent, t]);
  const end = vm.runInContext("kSay({}, el, { move })", c);
  near(at[1][1], 0.4 + words[5].start - 0.06, 1e-9, "homes"); near(at[3][1], 0.4 + words[8].start - 0.06, 1e-9, "heat");
  assert.equal(at[0][1], at[1][1], "a first word that is not said comes with the first that is"); near(end, 0.4 + words[8].end, 1e-9, "the end");
  c.el = { __words: [{ textContent: "never" }], textContent: "never" };
  assert.throws(() => vm.runInContext("kSay({}, el, { move })", c), /nothing of "never" is said/);
});

test("kSaid keeps the words of a line together, and skips the one that is not said", () => {
  const c = page(), said = (shown, voice) => (c.a = shown.split(" "), c.b = voice.split(" "), [...vm.runInContext("kSaid(a, b)", c)]);
  assert.deepEqual(said("a chair", "rent for a drawer you pay storage for a chair"), [8, 9], "not the first a");
  assert.deepEqual(said("keep the big drawer", "give us the chair keep the drawer"), [4, 5, -1, 6]);
  assert.deepEqual(said("you pay", "you pay rent you pay storage"), [0, 1], "said twice: the first time");
  assert.deepEqual(said("nothing here", "you pay rent"), [-1, -1]);
});

test("editor: only its own page may talk to it", () => {
  const host = "127.0.0.1:4100", own = { host, origin: `http://${host}`, "sec-fetch-site": "same-origin" };
  assert.ok(allowed({ method: "GET", headers: { host, "sec-fetch-site": "none" } }), "the address typed or opened");
  assert.ok(allowed({ method: "GET", headers: own }) && allowed({ method: "POST", headers: own }));
  for (const site of ["cross-site", "same-site"]) assert.ok(!allowed({ method: "GET", headers: { host, "sec-fetch-site": site } }), `a script tag, ${site}`);
  assert.ok(!allowed({ method: "GET", headers: { host: "evil.test:4100" } }), "another name for this computer");
  assert.ok(!allowed({ method: "POST", headers: { host, origin: "https://evil.test" } }) && !allowed({ method: "POST", headers: { host } }));
  for (const method of ["PUT", "DELETE", "PATCH", "OPTIONS"]) assert.ok(!allowed({ method, headers: own }), method);
});

test("a link in the project is never followed, to read or to write", () => {
  const dir = mkdtempSync(join(tmpdir(), "ui-motion-link-")), out = join(dir, "secret.txt"), film = join(dir, "film");
  mkdirSync(join(film, "voice"), { recursive: true }); writeFileSync(out, "private");
  assert.equal(recording(film), null, "none yet");
  symlinkSync(out, join(film, "voice/voice.wav")); assert.equal(recording(film), null, "a link");
  unlinkSync(join(film, "voice/voice.wav")); writeFileSync(join(film, "voice/voice.wav"), "RIFF"); assert.equal(recording(film), join(film, "voice/voice.wav"));
  symlinkSync(out, join(film, "voice/film.vtt")); put(film, "film.vtt", (f) => writeFileSync(f, "WEBVTT")); assert.equal(readFileSync(join(film, "voice/film.vtt"), "utf8"), "WEBVTT");
  assert.throws(() => put(film, "film.srt", () => { throw new Error("no sound"); }), /no sound/); assert.deepEqual(readdirSync(join(film, "voice")).sort(), ["film.vtt", "voice.wav"], "nothing left behind");
  const other = join(dir, "other"); mkdirSync(other); symlinkSync(dir, join(other, "voice")); assert.throws(() => put(other, "secret.txt", (f) => writeFileSync(f, "x")), /out of the project/);
  assert.equal(readFileSync(out, "utf8"), "private", "what the links lead to is untouched");
  rmSync(dir, { recursive: true });
});
