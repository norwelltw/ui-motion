#!/usr/bin/env node
// Lays the sound of a film on a picture that was made elsewhere (your own renderer, an editor): the picture is copied, not encoded twice.
//
//   node scripts/sound_on.mjs picture.mp4 cues.json film.mp4 [the options of sound.mjs: --music bed.mp3, --sfx-dir mine/, --silence 5.2-5.6, --dry…]
//
// cues.json: [{ "kind": "impact", "t": 5.35, "gain": 1.2, "x": 0.3, "dur": 0.4, "step": 2 }, …]: what kCue() takes, t in seconds of the film,
// x from 0 (left) to 1 (right), or [from, to] for a whoosh; only kind and t are needed.
// The sound the picture may already have is left out: give what you keep of it as a kind of your own (--sfx-dir).
// --dry stops before anything is rendered: it names in seconds the effects the music would hide. Set the gains with it, then run once.
// It writes <film>-sound/ beside the film: an empty page of the picture's length and rate, with the cues, that sound.mjs reads and HyperFrames
// renders for its sound alone. Then master_audio.py and sound_report.py, on the film.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const stop = (why) => { console.error(why); process.exit(2); };
const [picture, list, film, ...options] = process.argv.slice(2);
if (!film || [picture, list, film].some((a) => a.startsWith("--"))) stop("usage: node scripts/sound_on.mjs picture.mp4 cues.json film.mp4 [options of sound.mjs]");
for (const f of [picture, list]) if (!existsSync(f)) stop(`no file ${f}`);
if (resolve(film) === resolve(picture)) stop(`${film} is the picture itself: give the film another name`);

let cues;
try { cues = JSON.parse(readFileSync(list, "utf8")); } catch (e) { stop(`${list} is not JSON: ${e.message}`); }
if (!Array.isArray(cues)) stop(`${list} holds no list: [{ "kind": "wood", "t": 1.2 }, …]`);
cues.forEach((c, i) => { if (typeof c?.kind !== "string" || !Number.isFinite(c.t)) stop(`cue ${i + 1} of ${list} needs a "kind" and "t", its second in the film: ${JSON.stringify(c)}`); });

const run = (cmd, args, stdio = "inherit") => {
  const r = spawnSync(cmd, args, { encoding: "utf8", stdio });
  if (r.error || r.status) { console.error(`${cmd} ${args[0]} failed${r.error ? `: ${r.error.message}` : ""}\n${(r.stderr || r.stdout || "").slice(-1500)}`); process.exit(1); }
  return r.stdout;
};
const probe = JSON.parse(run("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate,duration:format=duration", "-of", "json", picture], "pipe"));
const fps = probe.streams[0].r_frame_rate, seconds = Number(probe.streams[0].duration ?? probe.format.duration);

const dir = `${resolve(film).replace(/\.[^./]+$/, "")}-sound`;
mkdirSync(join(dir, "assets"), { recursive: true });
copyFileSync(here("../kit/motion.js"), join(dir, "assets/motion.js"));
const page = join(dir, "index.html");
writeFileSync(page, `<!doctype html><html><head><meta charset="utf-8"><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script></head><body style="margin:0;background:#000">
<div id="root" data-composition-id="main" data-start="0" data-width="320" data-height="180" data-duration="${seconds}" data-fps="${fps}"></div>
<script src="assets/motion.js"></script>
<script>
  const tl = gsap.timeline({ paused: true });
  tl.to("#root", { opacity: 0.99, duration: ${seconds} }, 0);
  for (const { kind, t, ...rest } of ${JSON.stringify(cues).replaceAll("<", "\\u003c")}) kCue(tl, kind, t, rest);
  window.__timelines = window.__timelines || {}; window.__timelines.main = tl;
</script></body></html>
`);
run(process.execPath, [here("sound.mjs"), dir, ...options]);
if (options.includes("--dry")) process.exit(0);

const heard = join(dir, "sound.mp4"), mixed = join(dir, "mixed.mp4");
run("npx", ["--yes", "hyperframes", "render", dir, "--output", heard, "--quality", "draft", "--fps", fps], "pipe");
run("ffmpeg", ["-v", "error", "-y", "-i", picture, "-i", heard, "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", mixed], "pipe");
run("python3", [here("master_audio.py"), mixed, "-o", resolve(film)]);
for (const f of [heard, mixed]) rmSync(f, { force: true });
const said = spawnSync("python3", [here("sound_report.py"), resolve(film), join(dir, "sound/cues.json")], { stdio: "inherit" });
process.exit(said.status ?? 1);
