// Pure parts of the kit, run without a browser: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const load = (file, names) => {
  const ctx = vm.createContext({ window: {}, document: {}, console, Element: class {}, HTMLElement: class {} });
  vm.runInContext(readFileSync(new URL(`../skills/ui-motion/kit/${file}`, import.meta.url), "utf8") + `\n;globalThis.out = { ${names} };`, ctx);
  return ctx.out;
};
const { kNum, kSpring, kSpill } = load("motion.js", "kNum, kSpring, kSpill");

test("kNum reads a figure in its own format", () => {
  const cases = { "€412M": 412, "96,000": 96000, "96 000 vélos": 96000, "€1,240": 1240, "48 260 €": 48260, "14.2%": 14.2, "12,5 %": 12.5, "1.240,50 €": 1240.5, "$1,240.50": 1240.5, "0.125": 0.125, "-3.4 pts": -3.4, "×4": 4, "1,240,000": 1240000, "Q4 2025": 4, "2025 96 000": 2025 };
  for (const [text, value] of Object.entries(cases)) assert.equal(kNum(text).value, value, text);
});

test("kNum prints other values in that same format", () => {
  assert.equal(kNum("€412M").print(356), "€356M");
  assert.equal(kNum("96,000").print(1234.4), "1,234");
  assert.equal(kNum("96 000 vélos").print(57600), "57 600 vélos");
  assert.equal(kNum("14.2%").print(11.84), "11.8%");
  assert.equal(kNum("12,5 %").print(9), "9,0 %");
  assert.equal(kNum("1.240,50 €").print(999999.5), "999.999,50 €");
  for (const t of ["€412M", "96,000", "48 260 €", "$1,240.50", "-3.4 pts"]) assert.equal(kNum(t).print(kNum(t).value), t);
});

test("kSpring lands exactly and bounces only when asked", () => {
  const flat = kSpring(0.5, 0), live = kSpring(0.5, 0.3), max = (s) => Math.max(...Array.from({ length: 200 }, (_, i) => s.ease(i / 200)));
  assert.equal(flat.ease(1), 1);
  assert.ok(max(flat) <= 1.0001);
  assert.ok(max(live) > 1.02);
});

test("a spill covers the frame it was made for, and is not a disc", () => {
  for (const seed of [1, 2, 3, 8]) {
    const { reach, path } = kSpill(seed), all = Array.from({ length: 720 }, (_, i) => reach((i / 720) * 2 * Math.PI));
    assert.ok(Math.min(...all) > 0.995, `seed ${seed} leaves a corner bare`);
    assert.ok(Math.max(...all) > 1.4 && Math.max(...all) < 3, `seed ${seed}: ${Math.max(...all)}`);
    assert.match(path(100, 960, 540), /^polygon\((\S+px \S+px,?){120}\)$/);
  }
  assert.equal(kSpill(4).path(50, 0, 0), kSpill(4).path(50, 0, 0));
});

test("no two files of the kit declare the same global: loaded together, the second would replace the first", () => {
  const dir = new URL("../skills/ui-motion/kit/", import.meta.url), owner = {};
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".js"))) {
    for (const [, name] of readFileSync(new URL(f, dir), "utf8").matchAll(/^(?:async )?(?:function|const|let|var|class) (\w+)/gm)) {
      assert.equal(owner[name], undefined, `${name} is in ${owner[name]} and in ${f}`);
      owner[name] = f;
    }
  }
});
