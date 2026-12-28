// The pure parts of kit/type.js: the fall and the order of a stagger.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = (f) => readFileSync(new URL(`../skills/ui-motion/kit/${f}`, import.meta.url), "utf8");
const ctx = vm.createContext({ window: {}, document: {}, gsap: { registerPlugin() {}, registerEase() {} } });
const { kFall, kOrder, kTravel } = vm.runInContext(`${src("motion.js")}\n${src("type.js")}\n;({ kFall, kOrder, kTravel })`, ctx);

test("kFall starts at its height, lands, and ends at rest on the ground", () => {
  const { duration, hits, ease } = kFall(600, { g: 6000, e: 0.4, bounces: 2 });
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  assert.ok(Math.abs(hits[0] - Math.sqrt(0.2)) < 1e-9); // the time a body takes to fall 600 at 6000/s²
  for (const t of hits) assert.ok(Math.abs(ease(t / duration) - 1) < 1e-6, `on the ground at ${t}`);
  assert.ok(Math.max(...Array.from({ length: 300 }, (_, i) => ease(i / 299))) <= 1 + 1e-9, "never under the ground");
  const top = 1 - ease((hits[0] + hits[1]) / 2 / duration);
  assert.ok(Math.abs(top - 0.16) < 1e-6, `bounces back to e² of the height, not ${top}`);
});

test("kOrder ranks every letter once per place", () => {
  assert.equal(JSON.stringify(kOrder(4, "first")), "[0,1,2,3]");
  assert.equal(JSON.stringify(kOrder(4, "last")), "[3,2,1,0]");
  const c = kOrder(5, "centre"), e = kOrder(5, "edges");
  assert.equal(Math.min(...c), c[2]);
  assert.equal(Math.max(...e), e[2]);
});

test("kTravel is the exact distance for a changing speed, before, between and after its keys", () => {
  const d = kTravel([[1, 100], [3, 500], [4, 0]]);
  assert.equal(d(1), 0);
  assert.equal(d(0), -100);
  assert.equal(d(2), 200);          // speed 300 at t = 2, mean 200 over 1 s
  assert.equal(d(3), 600);
  assert.equal(d(4), 850);
  assert.equal(d(9), 850);          // it has stopped
  assert.equal(kTravel([[2, 900]])(4), 1800);
});
