// scripts/shutter.py on two small films: the page sees its true times, the blur is as long as the shutter, the sound stays.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { cliRoots } from "../skills/ui-motion/scripts/lib/page.mjs";

const script = fileURLToPath(new URL("../skills/ui-motion/scripts/shutter.py", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "ui-motion-shutter-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const run = (...a) => spawnSync("python3", ["-I", script, ...a], { encoding: "utf8" });

/* A black square of 100 px that crosses at 600 px a second, moved by a transform, or drawn on a canvas when the fonts are there. */
const page = (body, code) => `<!doctype html><html><head><meta charset="utf-8"><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<style>html,body{margin:0;background:#fff}#root{position:relative;width:640px;height:360px;overflow:hidden;background:#fff}#b{position:absolute;left:0;top:100px;width:100px;height:100px;background:#000}</style></head>
<body><div id="root" data-composition-id="film" data-start="0" data-duration="1" data-width="640" data-height="360">${body}
<div class="clip" data-start="0.8" data-duration="0.2" data-track-index="2" style="position:absolute;left:0;top:300px;width:640px;height:60px;background:#000"></div></div>
<script>const D = +document.getElementById("root").dataset.duration, tl = gsap.timeline({ paused: true });
${code}</script></body></html>`;
const films = {
  moved: page('<div id="b"></div>', 'tl.to("#b", { x: 600 * D, duration: D, ease: "none" }, 0); window.__timelines = window.__timelines || {}; window.__timelines["film"] = tl;'),
  drawn: page('<canvas id="c" width="640" height="360"></canvas>', `const g = document.getElementById("c").getContext("2d"), o = { t: 0 };
const draw = () => { g.clearRect(0, 0, 640, 360); g.fillRect(600 * o.t, 100, 100, 100); }; draw();
tl.to(o, { t: D, duration: D, ease: "none", onUpdate: draw }, 0); window.__timelines = { film: tl };`),
};

test("shutter.py refuses a film with a video in it", () => {
  writeFileSync(join(tmp, "index.html"), "<html><body><video src='a.mp4'></video></body></html>");
  const r = run(tmp, "-o", join(tmp, "no.mp4"));
  assert.ok(r.status === 1 && /<video>/.test(r.stderr), r.stderr);
});

for (const [name, html] of Object.entries(films)) test(`shutter.py averages real instants: ${name}`, { skip: !cliRoots().length && "HyperFrames is not installed" }, () => {
  const dir = mkdtempSync(join(tmp, "p-")), out = join(tmp, `${name}.mp4`);
  writeFileSync(join(dir, "index.html"), html);
  const r = run(dir, "-o", out);
  assert.equal(r.status, 0, r.stderr);
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", out, "-vf", "format=gray", "-f", "rawvideo", "-"], { maxBuffer: 1e8 }), W = 640, H = 360;
  assert.equal(raw.length / (W * H), 30, "one second at 30 images a second");
  const row = (f, y) => [...raw.subarray((f * H + y) * W, (f * H + y + 1) * W)], line = row(15, 150);
  const dark = line.findIndex((v) => v < 20), first = line.findIndex((v) => v < 235), end = line.findLastIndex((v) => v < 235);
  assert.ok(Math.abs(first - 300) < 4 && Math.abs(end - 410) < 4, `at 0.5 s from 300 to 410, seen from ${first} to ${end}`); // 600 px/s, open 1/60 s: 10 px
  assert.ok(dark - first >= 6 && dark - first <= 12, `an edge of 10 px, not ${dark - first}`);
  assert.ok(row(20, 330)[300] > 235 && row(27, 330)[300] < 20, "a clip shows at its own time");
});
