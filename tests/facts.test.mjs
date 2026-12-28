import { test } from "node:test";
import assert from "node:assert/strict";
import { figures, given, loose, ranges, within } from "../skills/ui-motion/scripts/facts.mjs";

const facts = figures("Revenue €412M vs €356M. 96,000 bikes. Margin 14.2 % vs 11.8 %. Year 2025. Q4. Net cash €88M.");
const ok = (text) => figures(text).every((f) => given(f, facts));

test("a figure of the brief passes in any writing", () => {
  for (const t of ["€412M", "412 M€", "96 000", "96,000", "96k", "14,2 %", "14.2%", "2025", "Q4", "88 millions"]) assert.ok(ok(t) && figures(t).length === 1, t);
});
test("a derived or wrong figure fails", () => {
  for (const t of ["+16%", "€413M", "x1.2", "9,600", "+2.4 pts", "2026"]) assert.ok(!ok(t), t);
});
test("text without a figure has none, and the name of a file is not one", () => {
  for (const t of ["Revenue is up", "The clip yard.mp4 is ours, with bed-2.mp3 and `door.m4a`"]) assert.deepEqual(figures(t), [], t);
  assert.equal(figures("mp4 or 4 bikes").length, 2);
});

test("a wrong unit, sign or currency is another figure", () => {
  const f = figures("Revenue €412M, up 12 %, 96k users, 3 countries, costs down 7 %, net -€5M");
  const pass = (t) => figures(t).every((x) => given(x, f));
  for (const t of ["€412B", "412k", "$412M", "-12 %", "412 %", "12M", "+€5M"]) assert.ok(!pass(t), t);
  for (const t of ["€412m", "0.412 bn", "412 millions", "+12 %", "96,000", "-7 %", "−€5M", "2 of 3".slice(5)]) assert.ok(pass(t), t);
  assert.ok(figures("2024-2025").every((x) => !x.minus), "a range has no minus sign");
});
test("a figure without its unit is reported, not refused", () => {
  const f = figures("96k users, €412M, 14.2 %");
  for (const t of ["96 users", "412", "14.2"]) { const [x] = figures(t); assert.ok(given(x, f), t); assert.ok(loose(x, f), t); }
  assert.ok(!loose(figures("96,000")[0], f));
  assert.ok(loose(figures("96")[0], figures("96,000 bikes")), "96 is not 96,000");
});

test("a counter is declared by its two ends", () => {
  const r = ranges("Computed: 0 to 10 min (the clock), €0 to €412M (the counter), 7 min, 3 steps");
  const pass = (t) => figures(t).every((f) => r.some((x) => within(f, x)));
  assert.equal(r.length, 2);
  for (const t of ["4 min", "0 min", "10", "€200M", "€12k"]) assert.ok(pass(t), t);
  for (const t of ["11 min", "-4 min", "4 %", "€500M", "$200M"]) assert.ok(!pass(t), t);
});

test("a thousand is one figure whatever space groups it", () => {
  for (const [name, space] of [["thin", "\u2009"], ["narrow no-break", "\u202f"], ["no-break", "\u00a0"]])
    assert.deepEqual(figures(`291${space}200 places`).map((f) => f.values ? [...f.values] : f), figures("291 200 places").map((f) => f.values ? [...f.values] : f), name);
});
