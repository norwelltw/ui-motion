// The scissors of things.mjs, on pictures drawn here: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { busy, silhouette } from "../skills/ui-motion/scripts/lib/cutout.mjs";

const W = 480, H = 360;
/* A picture from a colour per pixel, with the grain of a photograph. */
const picture = (color) => { const p = new Uint8ClampedArray(W * H * 4); let r = 7; for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i += 4) { r = (r * 16807) % 2147483647; const n = (r % 5) - 2; color(x, y).forEach((v, c) => { p[i + c] = v + n; }); p[i + 3] = 255; } return p; };
/* A museum's grey, brighter at the top left; a cup with a handle, its shadow under it. */
const grey = (x, y) => { const v = 214 - x * 0.09 - y * 0.12; return [v, v, v + 3]; };
const inBody = (x, y) => Math.abs(x - 210) < 80 && Math.abs(y - 180) < 90, ring = (x, y) => Math.hypot(x - 300, y - 175);
const cup = (x, y) => (inBody(x, y) || (ring(x, y) < 52 && ring(x, y) > 28 && x > 285) ? [172, 60, 38] : grey(x, y).map((v) => v * (1 - 0.22 * Math.exp(-(((x - 215) / 90) ** 2) - ((y - 268) / 16) ** 2))));
const at = (mask, x, y) => mask[y * W + x];

test("an object leaves its ground whole, its handle open, its shadow behind", () => {
  const out = silhouette(picture(cup), W, H);
  for (const [x, y] of [[210, 180], [136, 96], [284, 264], [340, 175]]) assert.ok(at(out, x, y) > 240, `the cup is missing at ${x},${y}`);
  for (const [x, y] of [[5, 5], [470, 350], [309, 175], [210, 275], [400, 60]]) assert.equal(at(out, x, y), 0, `the ground is left at ${x},${y}`);
});

test("holes: false keeps what the outline encloses", () => {
  assert.ok(at(silhouette(picture(cup), W, H, { holes: false }), 309, 175) > 240);
});

test("vivid: a thing of a strong colour leaves its tinted shadow behind", () => {
  const disc = (x, y) => Math.hypot(x - 240, y - 170), tomato = picture((x, y) => (disc(x, y) < 30 ? [236, 214, 180] : disc(x, y) < 90 ? [200, 40, 28] : disc(x, y - 20) < 95 ? [214, 170, 160] : [244, 244, 246]));
  assert.ok(at(silhouette(tomato, W, H), 240, 270) > 240, "the tinted shadow is taken for the thing");
  const out = silhouette(tomato, W, H, { vivid: 12 }); assert.equal(at(out, 240, 270), 0, "the shadow is left");
  assert.ok(at(out, 240, 170) > 240, "its pale heart is eaten"); assert.ok(at(out, 240, 95) > 240 && at(out, 165, 170) > 240, "the thing is eaten");
});

test("a plain ground is told from a scene", () => {
  const plain = busy(picture(cup), W, H), scene = busy(picture((x, y) => [40 + ((x * 7) % 180), 200 - ((y * 5) % 170), ((x + y) * 3) % 220]), W, H);
  assert.ok(plain < 4, `plain ground: ${plain}`);
  assert.ok(scene > 9, `scene: ${scene}`);
});

test("around: an outline given by hand cuts what no plain ground allows", () => {
  const scene = picture((x, y) => (inBody(x, y) ? [172, 60, 38] : [40 + ((x * 7) % 180), 200 - ((y * 5) % 170), ((x + y) * 3) % 220]));
  const out = silhouette(scene, W, H, { reach: 0, around: [[130, 90], [290, 90], [290, 270], [130, 270]] });
  for (const [x, y] of [[210, 180], [136, 96], [284, 264]]) assert.ok(at(out, x, y) > 240, `the thing is missing at ${x},${y}`);
  for (const [x, y] of [[5, 5], [120, 180], [300, 180], [210, 80], [210, 280]]) assert.equal(at(out, x, y), 0, `the scene is left at ${x},${y}`);
});

test("around: on a plain ground the outline may be loose, and keeps the neighbours out", () => {
  const two = picture((x, y) => (Math.hypot(x - 430, y - 60) < 30 ? [40, 60, 160] : cup(x, y))), loose = [[100, 60], [380, 60], [380, 320], [100, 320]];
  const out = silhouette(two, W, H, { around: loose });
  assert.ok(at(out, 210, 180) > 240); assert.equal(at(out, 430, 60), 0, "the neighbour is left"); assert.equal(at(out, 110, 70), 0, "the ground inside the outline is left");
});

test("find asks again when a source says it is busy", () => {
  const dir = mkdtempSync(join(tmpdir(), "things-")), fake = join(dir, "fake.mjs");
  writeFileSync(fake, `let asked = 0; const answer = (d) => ({ ok: true, status: 200, json: async () => d });
globalThis.fetch = async (u) => (u.includes("wikimedia") ? (asked++ ? answer({ query: { pages: {} } }) : answer({ error: { info: "Search is currently too busy. Please try again later." } })) : answer({ results: [], data: [], objectIDs: [] }));
process.on("exit", () => console.log("asked " + asked));`);
  const r = spawnSync(process.execPath, ["--import", fake, fileURLToPath(new URL("../skills/ui-motion/scripts/things.mjs", import.meta.url)), "find", "kettle", "--to", dir], { encoding: "utf8" });
  rmSync(dir, { recursive: true });
  assert.ok(r.stdout.includes("asked 2"), r.stdout); assert.ok(!r.stderr.includes("too busy"), r.stderr);
});

test("get keeps the whole photograph when a .jpg is asked for: a matter, not an object", () => {
  const dir = mkdtempSync(join(tmpdir(), "things-")), fake = join(dir, "fake.mjs"), list = join(dir, "wood.json"), png = join(dir, "wood.png");
  execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=c=0x8a5a30:s=640x400", "-frames:v", "1", png]);
  writeFileSync(list, JSON.stringify([{ title: "Oak planks", by: "Somebody", from: "a museum", licence: "CC0 1.0", page: "https://example.org/oak", large: "https://example.org/oak.png" }]));
  writeFileSync(fake, `import { readFileSync } from "node:fs"; globalThis.fetch = async () => ({ ok: true, status: 200, headers: new Headers({ "content-type": "image/png" }), arrayBuffer: async () => { const b = readFileSync(${JSON.stringify(png)}); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } });`);
  const r = spawnSync(process.execPath, ["--import", fake, fileURLToPath(new URL("../skills/ui-motion/scripts/things.mjs", import.meta.url)), "get", list, "1", join(dir, "assets/oak.jpg")], { encoding: "utf8" });
  const px = existsSync(join(dir, "assets/oak.jpg")) ? execFileSync("ffmpeg", ["-v", "error", "-i", join(dir, "assets/oak.jpg"), "-vf", "format=rgb24", "-f", "rawvideo", "-"]) : Buffer.alloc(0), credits = existsSync(join(dir, "assets/CREDITS.md")) ? readFileSync(join(dir, "assets/CREDITS.md"), "utf8") : "";
  rmSync(dir, { recursive: true });
  assert.equal(r.status, 0, r.stderr); assert.equal(px.length, 640 * 400 * 3); assert.ok(Math.abs(px[0] - 0x8a) < 6 && Math.abs(px[2] - 0x30) < 8, `the photograph as it was: ${px[0]}, ${px[1]}, ${px[2]}`);
  assert.match(r.stdout, /whole/); assert.match(credits, /oak\.jpg.*Oak planks.*Somebody/);
});
