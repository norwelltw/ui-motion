// The pure parts of kit/tiles.js and kit/units.js: the seeded composition, exact counts, the assignment of units to places,
// and the wall's state at any time (the canvas is a stub: nothing is drawn).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = (f) => readFileSync(new URL(`../skills/ui-motion/kit/${f}`, import.meta.url), "utf8");
const pen = new Proxy({}, { get: () => () => {}, set: () => true });
const ctx = vm.createContext({ window: {}, document: {}, gsap: { registerPlugin() {}, registerEase() {} }, Path2D: class {}, DOMMatrix: class {} });
const { kCompose, kCounts, kAssign, kFill, kWall, kUnits } = vm.runInContext(`${src("motion.js")}\n${src("tiles.js")}\n${src("units.js")}\n;({ kCompose, kCounts, kAssign, kFill, kWall, kUnits })`, ctx);

const tl = { fromTo() {} }, canvas = () => ({ width: 1920, height: 1080, dataset: {}, getContext: () => pen });
const plain = (v) => JSON.parse(JSON.stringify(v));
const covered = (mods) => mods.flatMap((m) => Array.from({ length: m.n * m.n }, (_, i) => `${m.c + (i % m.n)},${m.r + Math.floor(i / m.n)}`));

test("kCompose tiles the whole wall once, the same way for the same seed", () => {
  for (const [cols, rows, mirror] of [[16, 9, null], [16, 9, "x"], [15, 9, "quad"], [8, 5, "y"]]) {
    const mods = kCompose(cols, rows, { seed: 7, mirror, big: 0.2 }), cells = covered(mods);
    assert.equal(cells.length, cols * rows, `${cols}x${rows} ${mirror}`);
    assert.equal(new Set(cells).size, cols * rows, `no overlap ${cols}x${rows} ${mirror}`);
    assert.deepEqual(plain(mods), plain(kCompose(cols, rows, { seed: 7, mirror, big: 0.2 })));
  }
  assert.notDeepEqual(plain(kCompose(16, 9, { seed: 1 })), plain(kCompose(16, 9, { seed: 2 })));
  assert.ok(kCompose(16, 9, { big: 0.2 }).some((m) => m.n === 2));
  assert.ok(kCompose(16, 9, { big: 0 }).every((m) => m.n === 1));
});

test("kCompose mirrors left to right", () => {
  const mods = kCompose(16, 9, { seed: 3, mirror: "x" }), at = new Map(mods.map((m) => [`${m.c},${m.r}`, m]));
  for (const m of mods) {
    const twin = at.get(`${16 - m.c - m.n},${m.r}`);
    assert.deepEqual([twin.shape, twin.bi, twin.fi, twin.rot, twin.flip], [m.shape, m.bi, m.fi, (4 - m.rot) % 4, !m.flip]);
  }
});

test("a turn is an exact number of quarters at its end, and a pure function of time", () => {
  const wall = kWall(tl, canvas(), { colors: ["#000000", "#ffffff"], dur: 10 }), before = wall.mods.map((m) => m.first.rot);
  const end = wall.turn(1, { turns: 1 });
  wall.turn(end, { turns: -2 });
  wall.mods.forEach((m, i) => {
    assert.equal(wall.state(m, end).rot, before[i] + 1);
    assert.equal(wall.state(m, 10).rot, before[i] - 1);
    assert.equal(wall.state(m, 0.5).rot, before[i]);
    const half = wall.state(m, 1.3).rot;
    wall.state(m, 9);
    assert.equal(wall.state(m, 1.3).rot, half);
  });
  assert.throws(() => wall.turn(0.2), /time order/);
});

test("paint changes every colour to the new palette, collapse leaves only the mark", () => {
  const wall = kWall(tl, canvas(), { colors: ["#000000", "#111111"], big: 0, dur: 10 });
  const end = wall.paint(1, ["#222222", "#333333"]);
  for (const m of wall.mods) assert.ok(["#222222", "#333333"].includes(wall.state(m, end).bg));
  const spec = { shape: "quarter", bg: "#000000", fg: "#ffffff", rot: 1 };
  const done = wall.collapse(end, { x: 760, y: 340, cell: 200, cells: [[spec, spec], [spec, spec]] });
  const left = wall.mods.map((m) => wall.state(m, done)).filter((s) => s.grow > 0);
  assert.equal(left.length, 4);
  assert.deepEqual(plain(left.map((s) => [s.x, s.y, s.w, ((s.rot % 4) + 4) % 4]).sort()), [[760, 340, 200, 1], [760, 540, 200, 1], [960, 340, 200, 1], [960, 540, 200, 1]]);
});

test("kCounts is exact and shows a remainder as a part, or refuses it", () => {
  assert.deepEqual(plain(kCounts([300, 250], 100)), [{ full: 3, part: 0 }, { full: 2, part: 0.5 }]);
  assert.deepEqual(plain(kCounts([0.3], 0.1)), [{ full: 3, part: 0 }]);
  assert.throws(() => kCounts([250], 100, { exact: true }), /whole number/);
  assert.throws(() => kCounts([-1]), /below zero/);
});

test("kAssign gives one place to each unit, keeps order, and is deterministic", () => {
  const row = (n, y) => Array.from({ length: n }, (_, i) => [i * 10, y]);
  assert.deepEqual(plain(kAssign(row(9, 0), row(9, 500))), [0, 1, 2, 3, 4, 5, 6, 7, 8]); // parallel rows: no path crosses
  let s = 1;
  const rnd = () => (s = (s * 16807) % 2147483647) % 1000, a = Array.from({ length: 777 }, () => [rnd(), rnd()]), b = Array.from({ length: 777 }, () => [rnd(), rnd()]);
  const to = kAssign(a, b);
  assert.equal(new Set(to).size, 777);
  assert.deepEqual(plain(to), plain(kAssign(a, b)));
  const length = (map) => map.reduce((t, j, i) => t + Math.hypot(a[i][0] - b[j][0], a[i][1] - b[j][1]), 0);
  assert.ok(length(to) < 0.35 * length(a.map((_, i) => i)), "far shorter than any order");
  assert.throws(() => kAssign(row(2, 0), row(3, 0)));
});

test("kFill puts exactly n points inside the shape", () => {
  const disc = (x, y) => Math.hypot(x - 200, y - 200) <= 200;
  for (const n of [1, 72, 1000, 3600]) {
    const { points } = kFill(n, disc, { x: 0, y: 0, w: 400, h: 400 });
    assert.equal(points.length, n);
    assert.ok(points.every(([x, y]) => disc(x, y)));
    assert.equal(new Set(points.map(String)).size, n);
  }
});

test("units: shares and bars count exactly, and no unit is lost on the way", () => {
  const U = kUnits(tl, canvas(), { n: 100, dur: 10 }), box = { x: 0, y: 0, w: 1000, h: 1000 };
  assert.equal(U.share(72, 100, box).filter((p) => p.g === 0).length, 72);
  assert.throws(() => U.share(72.5, 100, box), /whole number/);
  const bars = U.bars([30, 45], box, { per: 2, cols: 5 });
  assert.equal(bars.length, 38);
  assert.equal(bars.filter((p) => p.part === 0.5).length, 1);
  assert.equal(U.ring(500, 500, 200, 400).length, 100);
  assert.equal(U.crowd(box).length, 100);
  assert.throws(() => U.grid(box, { count: 101 }), /there are 100/);
  U.set(0, U.grid(box));
  const end = U.to(1, bars), places = U.units.map((u) => U.where(u, end)).filter((s) => s.a === 1).map((s) => `${s.x},${s.y}`);
  assert.equal(places.length, 38);
  assert.deepEqual(plain(places).sort(), plain(bars.map((p) => `${p.x},${p.y}`)).sort());
});

test("units that make a picture take the colour of what they cover, and only where it is kept", () => {
  const w = 400, h = 200, data = new Uint8ClampedArray(w * h * 4); // red on the left, blue on the right
  for (let i = 0; i < w * h; i++) data.set(i % w < w / 2 ? [200, 0, 0, 255] : [0, 0, 100, 255], i * 4);
  const sheet = { drawImage() {}, getImageData: () => ({ data }) };
  ctx.document.createElement = () => ({ getContext: () => sheet });
  const U = kUnits(tl, canvas(), { n: 200, dur: 10 }), box = { x: 100, y: 50, w, h }, all = U.image({ width: w, height: h }, box);
  assert.equal(all.length, 200);
  for (const p of all) if (Math.abs(p.x - 300) > 12) assert.deepEqual(plain(p.c), p.x < 300 ? [200, 0, 0] : [0, 0, 100]);
  const red = U.image({ width: w, height: h }, box, { keep: ([r]) => r > 100 });
  assert.equal(red.length, 200);
  assert.ok(red.every((p) => p.x < 300 && p.c[0] === 200 && p.c[2] === 0));
});

test("a ring laid at the start turns from the start, and leaves from where it has turned to", () => {
  const U = kUnits(tl, canvas(), { n: 12, dur: 10 }), u = U.units[0], angle = (t) => { const p = U.where(u, t); return Math.atan2(p.y - 500, p.x - 500); };
  U.set(0, U.ring(500, 500, 200, 400, { spin: 0.4 }));
  assert.ok(angle(2) - angle(1) > 0.35, "it turns");
  U.to(3, U.grid({ x: 0, y: 0, w: 1000, h: 1000 }), { spread: 0 });
  const a = U.where(u, 3 - 1e-3), b = U.where(u, u.track[0].t0 + 1e-3);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 12, `it jumps ${Math.hypot(a.x - b.x, a.y - b.y).toFixed(0)} px as it leaves`);
});

test("a second wave may reach a unit or a module before the first one did", () => {
  const box = { x: 0, y: 0, w: 1920, h: 1080 }, U = kUnits(tl, canvas(), { n: 400, dur: 10 }), a = U.grid(box), b = U.crowd(box);
  U.set(0, U.crowd(box));
  U.to(1, a, { from: [0, 0], spread: 0.6 });
  const end = U.to(1.2, b, { from: [1920, 1080], spread: 0.6 });
  const at = U.units.map((u) => U.where(u, end)).map((s) => `${s.x},${s.y}`);
  assert.deepEqual(plain(at).sort(), plain(b.map((p) => `${p.x},${p.y}`)).sort());
  assert.throws(() => U.to(1.1, a), /time order/);

  const wall = kWall(tl, canvas(), { colors: ["#111111", "#222222", "#333333"], dur: 10 }), rot = new Map(wall.mods.map((m) => [m, m.last.rot]));
  wall.turn(1, { from: [0, 0], spread: 0.6 });
  const over = wall.turn(1.2, { from: [1920, 1080], spread: 0.6 });
  for (const m of wall.mods) assert.equal(wall.state(m, over).rot, rot.get(m) + 2);
  assert.throws(() => wall.turn(1.1), /time order/);
});

test("a wave that reaches a module while it changes colour waits for the end of that change", () => {
  const wall = kWall(tl, canvas(), { colors: ["#111111", "#222222"], dur: 10 });
  wall.paint(1, ["#aaaaaa", "#bbbbbb"], { spread: 0, d: 0.4 });
  const end = wall.turn(1.2, { spread: 0, d: 0.4 });
  for (const m of wall.mods) {
    assert.equal(m.track.at(-1).t0, 1.4);
    assert.ok(end >= m.track.at(-1).t0 + m.track.at(-1).d, "the returned time counts that wait");
    assert.equal(m.track.at(-1).a.to, undefined);
  }
});
