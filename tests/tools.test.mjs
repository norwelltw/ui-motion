// The pages of tools/, in the browser they are made for. Needs HyperFrames for its Chrome; skipped without it.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chrome, cliRoots } from "../skills/ui-motion/scripts/lib/page.mjs";

const skill = new URL("../skills/ui-motion/", import.meta.url), tool = (name) => new URL(`tools/${name}.html`, skill).href;
const moves = ["type", "turns"].flatMap((f) => [...readFileSync(new URL(`kit/${f}.js`, skill), "utf8").matchAll(/^\/\* [A-Z][^\n]*(?:\n(?!\/\*).*)*?\nfunction (k[A-Z]\w+)\(tl,/gm)].map((m) => m[1])).filter((name) => !name.startsWith("kTurn"));

describe("tools", { skip: !cliRoots().length && "HyperFrames is not installed" }, () => {
  let browser; const errors = [], tmp = mkdtempSync(join(tmpdir(), "ui-motion-tools-"));
  before(async () => { browser = await chrome(".", ["--autoplay-policy=no-user-gesture-required"]); });
  after(async () => { await browser?.close(); rmSync(tmp, { recursive: true, force: true }); });
  const visit = async (url) => { const page = await browser.newPage(); page.on("pageerror", (e) => errors.push(e.message)); await page.goto(url); return page; };
  const settled = (page) => page.waitForFunction(() => live?.tl || live?.error, { timeout: 15000 });

  test("moves.html plays every move of type.js and turns.js, with any of its settings", async () => {
    const page = await visit(tool("moves")); await settled(page);
    const played = await page.evaluate(() => Object.keys(MOVES).join(" ") + Object.values(MOVES).map((m) => m.line(Object.fromEntries(m.sets.map((s) => [s[0], start(s)])), () => "")).join(" "));
    assert.ok(moves.length > 18, moves.join(" ")); for (const name of moves) assert.ok(played.includes(name), `${name} is not in moves.html`);
    const wrong = await page.evaluate(async () => {
      pause(true); const out = [];
      await Promise.all(Object.keys(MOVES).map(async (move) => {
        const ends = (i) => Object.fromEntries(MOVES[move].sets.filter((s) => s[0] !== "letter").map((s) => [s[0], typeof s[2] === "object" ? Object.keys(s[2]).at(i) : i ? s[3] : s[2]]));
        for (const v of [{}, ends(0), ends(-1)]) { const it = await build({ ...state, move, v, w: MOVES[move].figure ? "48,260" : "BREAD" }); try { if (it.error) throw new Error(it.error); for (const at of [0.2, 0.6, 1]) it.tl.time(at * it.end); } catch (e) { out.push(`${it.line}: ${e.message}`); } it.box.remove(); }
      }));
      return out;
    });
    assert.deepEqual(wrong, []);
  });

  test("moves.html: the address opens a move, and cannot write in the page", async () => {
    const bad = '</script><img src=x onerror="parent.hacked=1">', page = await visit(`${tool("moves")}#${new URLSearchParams({ move: "kSwap", w: bad, w2: bad, font: "constructor", ground: "red;}", d: "99" })}`);
    await settled(page); await new Promise((ok) => setTimeout(ok, 200));
    assert.deepEqual(await page.evaluate(() => ["hacked" in window, live.error, state.move, state.font, state.ground, state.v.d]), [false, "", "kSwap", "Archivo", "#f2c230", 1]);
  });

  test("review.html reads the film's rate, steps one frame and keeps notes at their time", async (t) => {
    const film = join(tmp, "film.webm"); if (spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=s=320x180:r=60:d=3", "-c:v", "libvpx", "-b:v", "1M", film]).status !== 0) return t.skip("no ffmpeg with VP8");
    const page = await visit(`${tool("review")}#${new URLSearchParams({ a: film, b: film })}`); await page.waitForFunction(() => sure, { timeout: 10000 });
    const at = async (act) => { await page.evaluate(act); await page.waitForFunction(() => !A.seeking && !B.seeking); return page.evaluate(() => [frame(), frame(B.currentTime)]); };
    assert.equal(await page.evaluate(() => fps), 60);
    assert.deepEqual(await at(() => put(61.5 / 60)), [61, 61]); assert.deepEqual(await at(() => step(1)), [62, 62]); assert.deepEqual(await at(() => step(-1)), [61, 61]);
    await page.focus("#note"); await page.keyboard.type("too fast, 1 2 w"); await page.keyboard.press("Enter");
    assert.match(await page.evaluate(() => text()), /^Notes on film\.webm \(3\.0 s, 60 fps\), seen beside film\.webm\n1\.0\d s, frame 61: too fast, 1 2 w$/);
  });

  test("no error in either page", () => assert.deepEqual(errors, []));
});
