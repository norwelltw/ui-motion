// The sound shop: its recordings, the sounds it makes, and the clips sound.mjs writes in a film. Needs ffmpeg; the film needs HyperFrames.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as foley from "../skills/ui-motion/scripts/lib/foley.mjs";
import { cliRoots } from "../skills/ui-motion/scripts/lib/page.mjs";

const skill = fileURLToPath(new URL("../skills/ui-motion/", import.meta.url)), sounds = join(skill, "kit/sounds"), dir = mkdtempSync(join(tmpdir(), "ui-motion-sound-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const power = (x) => x.reduce((a, v) => a + v * v, 0) / x.length, db = (v) => 10 * Math.log10(v + 1e-12);
/* A pure tone, seconds long. */
const tone = (hz, seconds, level = 0.5) => { const x = Float32Array.from({ length: seconds * foley.SR }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / foley.SR)); return { l: x, r: x.slice() }; };

test("every recording of the kit is a kind of sound.mjs, is in its reference and has its author", () => {
  const read = (f) => readFileSync(join(sounds, f), "utf8"), code = read("../../scripts/sound.mjs"), doc = read("../../references/sound.md"), credits = read("LICENSES.txt");
  for (const f of readdirSync(sounds).filter((f) => f.endsWith(".ogg"))) {
    const kind = f.replace(/(-\d)?\.ogg$/, "");
    assert.ok(new RegExp(`\\b${kind}: (hit|span)`).test(code), `${kind} in sound.mjs`);
    assert.ok(doc.includes(`\`${kind}\``), `${kind} in sound.md`);
    assert.ok(credits.includes(`\n  ${f}`), `${f} in LICENSES.txt`);
  }
});

test("every recording is named in the licences, starts on its attack, and is loud enough to use", () => {
  const files = readdirSync(sounds).filter((f) => f.endsWith(".ogg")), said = readFileSync(join(sounds, "LICENSES.txt"), "utf8");
  assert.ok(files.length > 30);
  assert.deepEqual([...said.matchAll(/^ {2}(\S+\.ogg)/gm)].map((m) => m[1]).sort(), files.sort());
  for (const f of files) {
    const s = foley.read(join(sounds, f)), m = foley.measure(s);
    assert.ok(s.l.reduce((a, v) => Math.max(a, Math.abs(v)), 0) > 0.3, `${f} is quiet`);
    if (m.dur < 8) assert.ok(m.onset <= 0.03 && m.dur <= (/^(creak|ring)/.test(f) ? 2.6 : 1.3), `${f}: attack at ${m.onset} s, ${m.dur} s long`);
  }
});

test("a whoosh is as long as its move, loudest near its middle, dark, and the same each time", () => {
  for (const seconds of [0.25, 0.6, 1.5]) {
    const s = foley.whoosh(seconds, 3), m = foley.measure(s), above = foley.lighten(foley.lighten(s, 5000), 5000);
    assert.ok(Math.abs(m.dur - 1.35 * seconds) < 0.02);
    assert.ok(m.peak > 0.25 * m.dur && m.peak < 0.7 * m.dur, `loudest at ${m.peak} of ${m.dur}`);
    assert.ok(power(foley.mono(above)) < 0.06 * power(foley.mono(s)), "hiss");
    assert.deepEqual(foley.whoosh(seconds, 3).l, s.l);
  }
});

test("a sound sits where its picture is, as loud on either side", () => {
  const s = tone(440, 0.5), [left, middle, right] = [0, 0.5, 1].map((x) => foley.place(s, x));
  assert.ok(db(power(left.l)) - db(power(left.r)) > 8);
  assert.ok(db(power(right.r)) - db(power(right.l)) > 8);
  assert.ok(Math.abs(db(power(middle.l)) - db(power(middle.r))) < 0.1);
  for (const p of [left, middle, right]) assert.ok(Math.abs(db(power(p.l) + power(p.r)) - db(2 * power(s.l))) < 0.1);
  const move = foley.place(s, [0, 1]), n = move.l.length >> 2;
  assert.ok(power(move.l.subarray(0, n)) > power(move.r.subarray(0, n)) && power(move.r.subarray(3 * n)) > power(move.l.subarray(3 * n)));
});

test("the notes are in the key of the music", () => {
  const chord = (...hz) => foley.mix(...hz.map((f) => [tone(f, 2, 0.3), 1]));
  assert.equal(foley.key(chord(261.63, 329.63, 392, 523.25)).name, "C");
  assert.equal(foley.key(chord(293.66, 369.99, 440, 587.33)).name, "D");
  const c = [0, 1, 2, 3, 4, 5].map((k) => foley.scale(k, 0));
  c.forEach((f, i) => assert.ok(Math.abs(f - [523.25, 587.33, 659.26, 783.99, 880, 1046.5][i]) < 0.1, `${f}`));
  assert.ok(Math.abs(foley.scale(-5, 0) - 261.63) < 0.1);
});

test("a gain the peak does not allow lifts the body of the sound: the peak and the attack stay", () => {
  for (const [name, more] of [["sea", 3], ["cloth-3", 5], ["glass-3", 0.5]]) {
    const s = foley.fit(foley.read(join(sounds, `${name}.ogg`))), a = foley.measure(s), b = foley.measure(foley.dense(s, 2.5));
    assert.ok(Math.abs(b.top - a.top) < 0.1, `${name}: peak ${a.top} -> ${b.top}`); assert.ok(b.rms - a.rms > more, `${name}: ${b.rms - a.rms} dB more`); assert.ok(Math.abs(b.onset - a.onset) < 0.02, name);
  }
});

test("a place lasts as long as asked, without a hole", () => {
  const s = foley.hold(foley.read(join(sounds, "rain.ogg")), 21), e = foley.envelope(foley.mono(s));
  assert.equal(s.l.length, 21 * foley.SR);
  const seconds = Array.from({ length: 20 }, (_, i) => db(e.slice(i * 200, i * 200 + 200).reduce((a, v) => a + 10 ** (v / 10), 0) / 200));
  assert.ok(Math.max(...seconds) - Math.min(...seconds) < 6, seconds.map((v) => v.toFixed(1)).join(" "));
});

test("sound.mjs puts each effect in its place, under a bed that gives way, and touches no file of the person", { skip: !cliRoots().length && "HyperFrames is not installed" }, () => {
  const p = join(dir, "film"); mkdirSync(join(p, "assets/sfx"), { recursive: true });
  cpSync(join(skill, "kit/motion.js"), join(p, "assets/motion.js"));
  foley.write(join(p, "bed.wav"), tone(220, 8, 0.2)); foley.write(join(p, "assets/sfx/mine.wav"), tone(440, 0.2));
  writeFileSync(join(p, "index.html"), `<!doctype html><html><head><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script></head><body style="margin:0">
<div id="root" data-composition-id="main" data-start="0" data-width="1280" data-height="720" data-duration="6" data-fps="30">
  <div id="left" style="position:absolute;left:40px;top:300px;width:80px;height:80px;background:#234"></div>
</div>
<script src="assets/motion.js"></script>
<script>
  const tl = gsap.timeline({ paused: true });
  tl.to("#left", { y: 20, duration: 6 }, 0);
  kCue(tl, "wood", 1, { x: "#left" }); kCue(tl, "impact", 3); kCue(tl, "whoosh", 4.5, { dur: 0.6, x: [0, 1] }); kCue(tl, "banana", 5);
  window.__timelines = window.__timelines || {}; window.__timelines.main = tl;
</script></body></html>`);
  const go = () => { const r = spawnSync(process.execPath, [join(skill, "scripts/sound.mjs"), p, "--music", "bed.wav", "--silence", "2.4-2.8", "--silence", "3.6-3.9"], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr + r.stdout); return r.stdout; };
  assert.match(go(), /unknown kind: put a banana\.wav/);
  const { cues, music, skipped } = JSON.parse(readFileSync(join(p, "sound/cues.json"), "utf8")), of = (kind) => cues.find((c) => c.kind === kind), heard = (kind) => foley.read(join(p, of(kind).file));
  assert.deepEqual(cues.map((c) => c.kind), ["wood", "impact", "whoosh"]);
  assert.deepEqual(skipped, ["banana@5"]);
  assert.deepEqual(of("wood").x, [0.06]);
  assert.ok(power(heard("wood").l) > 4 * power(heard("wood").r), "the wood is on the left");
  for (const c of cues) assert.ok(Math.abs(c.start + foley.measure(heard(c.kind))[c.on === "peak" ? "peak" : "onset"] - c.t - 1 / 30) < 0.006, `${c.kind} lands off its picture`);
  const m = foley.measure(heard("impact"));
  assert.ok(Math.max(...m.high) > Math.max(...m.env) - 18, "a phone plays the impact");
  const html = readFileSync(join(p, "index.html"), "utf8"), points = [...html.matchAll(/data-automation="([^"]+)"/g)].flatMap((a) => JSON.parse(a[1].replaceAll("&quot;", '"')).lanes[0].points.map((q) => q.v));
  assert.equal(Math.max(...points), 1, "the lane multiplies the bed's volume: 1 where nothing plays");
  assert.ok(Math.abs(20 * Math.log10(Math.min(...points)) + 7) < 0.1, "7 dB under an impact");
  assert.deepEqual(music.pieces, [[0, 2.4], [2.8, 3.6], [3.9, 6]]);
  go();
  assert.equal(readFileSync(join(p, "index.html"), "utf8"), html, "a second run writes the same film");
  assert.ok(existsSync(join(p, "assets/sfx/mine.wav")));
  assert.equal(readdirSync(join(p, "assets/sfx")).length, 4);
});

test("sound.mjs plays a place to the end, follows a crowd of effects, and says what it cannot use", { skip: !cliRoots().length && "HyperFrames is not installed" }, () => {
  const p = join(dir, "long"), own = join(p, "own"); mkdirSync(join(p, "assets"), { recursive: true }); mkdirSync(own);
  cpSync(join(skill, "kit/motion.js"), join(p, "assets/motion.js"));
  foley.write(join(p, "bed.wav"), tone(220, 45, 0.2)); foley.write(join(own, "type.wav"), tone(1800, 0.05));
  writeFileSync(join(p, "index.html"), `<!doctype html><html><head><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script></head><body style="margin:0">
<div id="root" data-composition-id="main" data-start="0" data-width="1280" data-height="720" data-duration="40" data-fps="30"></div>
<script src="assets/motion.js"></script>
<script>
  const tl = gsap.timeline({ paused: true }); tl.to({}, { duration: 40 }, 0);
  const water = { flow: 0 }; tl.to(water, { flow: 1, duration: 2, ease: "none" }, 10).to(water, { flow: 0, duration: 2, ease: "none" }, 14);
  kCue(tl, "river", 9, { dur: 9, level: () => water.flow }); kCue(tl, "rain", 2); for (let i = 0; i < 150; i++) kCue(tl, ["wood", "stone"][i % 2], 1 + i * 0.25); kCue(tl, "type", 39, { dur: 0.6 }); kCue(tl, "wood", 38.8, { gain: 9 });
  window.__timelines = { main: tl };
</script></body></html>`);
  const go = (...args) => spawnSync(process.execPath, [join(skill, "scripts/sound.mjs"), p, ...args], { encoding: "utf8", timeout: 60000 });
  let r = go("--then", "bed.wav@5");
  assert.equal(r.status, 2); assert.match(r.stderr, /--then .*needs --music/);
  r = go("--sfx-dir", own);
  assert.equal(r.status, 2); assert.match(r.stderr, /type\.wav .*too short/);
  r = go("--music", "bed.wav", "--music-land", "none");
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /wood@38\.8\d*: gain 9 .*peak/); assert.equal([...r.stdout.matchAll(/: gain /g)].length, 1, "only the cue that asks for more");
  const rain = JSON.parse(readFileSync(join(p, "sound/cues.json"), "utf8")).cues.find((c) => c.kind === "rain");
  assert.deepEqual([rain.start, rain.end], [2, 40]);
  const river = JSON.parse(readFileSync(join(p, "sound/cues.json"), "utf8")).cues.find((c) => c.kind === "river"), run = foley.read(join(p, river.file)).l, loud = (from, to) => power(run.slice((from - 9) * foley.SR, (to - 9) * foley.SR));
  assert.ok(Math.abs(river.level[60] - 0.5) < 0.03 && river.level[120] === 1, `the level read on the film: ${river.level}`);
  assert.equal(loud(9, 9.9), 0, "no water, no sound"); assert.ok(loud(12.2, 13.8) > 6 * loud(10.3, 10.9) && loud(12.2, 13.8) > 6 * loud(15.1, 15.7), "it swells and dies with the flow"); assert.equal(loud(16.2, 18), 0);
  const points = JSON.parse(readFileSync(join(p, "index.html"), "utf8").match(/data-automation="([^"]+)"/)[1].replaceAll("&quot;", '"')).lanes[0].points;
  assert.ok(points.length <= 512, `${points.length} points`);
  assert.ok(points.filter((q) => q.t > 36 && q.v < 0.7).length > 4, "the bed still gives way at the end");
});

test("sound_on.mjs lays its cues on a finished picture, and copies that picture as it is", { skip: !cliRoots().length && "HyperFrames is not installed" }, () => {
  const p = join(dir, "made elsewhere"), at = (f) => join(p, f); mkdirSync(p, { recursive: true });
  const ff = (...a) => { const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...a], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  ff("-f", "lavfi", "-i", "testsrc2=s=640x360:r=25:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", at("picture.mp4"));
  writeFileSync(at("cues.json"), JSON.stringify([{ kind: "wood", t: 1, x: 0.1 }, { kind: "impact", t: 2, gain: 1.1 }]));
  const go = (...a) => spawnSync(process.execPath, [join(skill, "scripts/sound_on.mjs"), ...a], { encoding: "utf8", timeout: 170000, cwd: p });
  const picture = (f) => ff("-i", f, "-map", "0:v", "-c", "copy", "-f", "md5", "-");
  let r = go("picture.mp4", "cues.json", "film.mp4", "--dry"); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /\(dry\) 2 effects/); assert.ok(!existsSync(at("film.mp4")), "--dry makes no film");
  r = go("picture.mp4", "cues.json", "film.mp4"); assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(picture(at("film.mp4")), picture(at("picture.mp4")), "the picture is not encoded twice");
  const { cues } = JSON.parse(readFileSync(at("film-sound/sound/cues.json"), "utf8"));
  assert.deepEqual(cues.map((c) => [c.kind, c.t, c.lands]), [["wood", 1, 1.04], ["impact", 2, 2.04]], "one frame at 25 images a second");
  ff("-i", at("film.mp4"), "-vn", at("heard.wav"));
  const { l, r: right } = foley.read(at("heard.wav")), part = (x, a, b) => power(x.slice(a * foley.SR, b * foley.SR));
  assert.ok(db(part(l, 1, 1.3)) > db(part(l, 0.6, 0.95)) + 20, "nothing is heard before the wood, and the wood is");
  assert.ok(part(l, 1, 1.3) > 2 * part(right, 1, 1.3), "it is on the left");
  writeFileSync(at("cues.json"), JSON.stringify([{ kind: "wood" }]));
  r = go("picture.mp4", "cues.json", "film.mp4"); assert.equal(r.status, 2); assert.match(r.stderr, /cue 1 .*"kind" and "t"/);
  r = go("picture.mp4", "cues.json", "picture.mp4"); assert.equal(r.status, 2); assert.match(r.stderr, /another name/);
});
