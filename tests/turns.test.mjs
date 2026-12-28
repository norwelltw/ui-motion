// The pure parts of kit/turns.js: the curves of a move, the order of the tiles and the distance fields of a morph.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = ["motion.js", "turns.js"].map((f) => readFileSync(new URL(`../skills/ui-motion/kit/${f}`, import.meta.url), "utf8")).join("\n");
const ctx = vm.createContext({ window: {}, document: {}, gsap: { registerPlugin() {}, registerEase() {} } });
const { kTurnGlide, kTurnLand, kTurnZoom, kTurnBend, kTurnOrder, kDistance, kTurnIsPath, kTurnBlend, kTurnMix } = vm.runInContext(
  `${src}\n;({ kTurnGlide, kTurnLand, kTurnZoom, kTurnBend, kTurnOrder, kDistance, kTurnIsPath, kTurnBlend, kTurnMix })`, ctx);

const near = (got, want, eps = 1e-6, what = "") => assert.ok(Math.abs(got - want) < eps, `${what} ${got}, not ${want}`);
const steps = Array.from({ length: 401 }, (_, i) => i / 400);

test("kTurnGlide goes from 0 to 1 at rest, never backwards, with a steady middle", () => {
  near(kTurnGlide(0), 0);
  near(kTurnGlide(1), 1);
  const v = steps.slice(1).map((u, i) => (kTurnGlide(u) - kTurnGlide(steps[i])) * 400);
  assert.ok(v.every((s) => s >= 0));
  assert.ok(v[0] < 0.02 && v.at(-1) < 0.02, "eased ends");
  near(v[160], v[240], 1e-9, "cruise");
});

test("kTurnLand overshoots by what it was asked for, once, and settles on 1", () => {
  near(kTurnLand(0, 0.05), 0);
  near(kTurnLand(1, 0.05), 1);
  near(Math.max(...steps.map((u) => kTurnLand(u, 0.05, 0.7))), 1.05, 1e-4);
  near(kTurnLand(0.7 - 1e-9, 0.05, 0.7), kTurnLand(0.7, 0.05, 0.7), 1e-6, "no step at the top");
  assert.ok(Math.max(...steps.map((u) => kTurnLand(u, 0))) <= 1 + 1e-12);
});

test("kTurnZoom multiplies the scale by the same factor in the same time", () => {
  near(kTurnZoom(0, 8), 1);
  near(kTurnZoom(1, 8), 8);
  near(kTurnZoom(2 / 3, 8) / kTurnZoom(1 / 3, 8), kTurnZoom(1 / 3, 8));
});

test("kTurnBend keeps the flat part, then comes back over the sheet", () => {
  const r = 100;
  near(kTurnBend(-40, r), -40);
  near(kTurnBend((Math.PI * r) / 2, r), r, 1e-9, "the crest of the curl");
  near(kTurnBend(Math.PI * r, r), 0, 1e-9);
  near(kTurnBend(Math.PI * r + 50, r), -50);
});

test("kTurnOrder starts at the tile nearest to `from` and ends at the farthest", () => {
  const o = kTurnOrder(4, 3, [0, 1]);
  assert.equal(o.length, 12);
  assert.equal(o[8], 0, "bottom left first");
  assert.equal(o[3], 1, "top right last");
  assert.ok(o.every((v) => v >= 0 && v <= 1));
  assert.equal(JSON.stringify(kTurnOrder(1, 1)), "[0]");
});

/* A disc of radius r, antialiased, centred at (cx, cy). */
const disc = (w, h, cx, cy, r) => Float32Array.from({ length: w * h }, (_, i) => Math.min(1, Math.max(0, r + 0.5 - Math.hypot((i % w) + 0.5 - cx, ((i / w) | 0) + 0.5 - cy))));

test("kDistance is the distance to the edge, negative inside", () => {
  const w = 64, f = kDistance(disc(w, w, 32.5, 32.5, 20), w, w), at = (x, y) => f[y * w + x];
  near(at(32, 32), -20, 1);
  near(at(62, 32), 30 - 20, 1);
  near(at(52, 32), 0, 0.6);
});

test("kTurnBlend redraws each shape at the ends and a shape in between, not a crossfade", () => {
  const w = 96, A = disc(w, w, 48, 48, 10), B = disc(w, w, 48, 48, 30), da = kDistance(A, w, w), db = kDistance(B, w, w);
  const at = (e, swell) => Float32Array.from(da, (v, i) => kTurnBlend(v, db[i], e, swell));
  const area = (c) => c.reduce((s, v) => s + v, 0), radius = (c) => Math.sqrt(area(c) / Math.PI);
  near(radius(at(0)), 10, 0.5);
  near(radius(at(1)), 30, 0.5);
  near(radius(at(0.5)), 20, 0.7);
  near(radius(at(0.5, 4)), 24, 0.7, "swell");
  assert.ok(at(0.5).filter((v) => v > 0.05 && v < 0.95).length < 2 * Math.PI * 20 * 2, "a crisp edge");
});

test("kTurnMix mixes every number of two CSS values of one shape", () => {
  assert.equal(kTurnMix("rgb(0, 0, 0)", "rgb(200, 100, 50)", 0.5), "rgba(100, 50, 25, 1)");
  assert.equal(kTurnMix("10px", "30px", 0.25), "15px");
  assert.equal(kTurnMix("none", "blur(8px)", 0.5), "blur(4px)");
  assert.equal(kTurnMix("block", "flex", 0.8), "flex");
});

test("a word that starts with M is a word, SVG data is a drawing", () => {
  for (const d of ["M10 20H30", "m-4,.5 l3 3", " M 0,0 L 1 1", "M10-20v4", "M1e2 5z"]) assert.ok(kTurnIsPath(d), d);
  for (const w of ["M5", "M-series", "M50", "M 5", "Max", "M.", "m2 now", "M"]) assert.ok(!kTurnIsPath(w), w);
});
