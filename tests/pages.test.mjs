// Plays every example, and the pages of tests/pages, in the browser that draws the films: no error, and the same picture at
// a time whatever was drawn before, since the renderer cuts a film in pieces. Needs HyperFrames; skipped without it.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { cliRoots, open } from "../skills/ui-motion/scripts/lib/page.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url)), kit = here("../skills/ui-motion/kit");
const dirs = [here("../skills/ui-motion/examples"), here("pages")].flatMap((dir) => readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dir, e.name)));
const tmp = mkdtempSync(join(tmpdir(), "ui-motion-pages-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

/* The share of a picture that differs from another, both at a quarter of their size: the browser may smooth an outline differently. */
const apart = (page, a, b) => page.evaluate(async (urls) => {
  const [x, y] = await Promise.all(urls.map(async (url) => {
    const img = await createImageBitmap(await (await fetch(url)).blob()), c = new OffscreenCanvas(img.width / 4, img.height / 4), g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, 0, 0, c.width, c.height);
    return g.getImageData(0, 0, c.width, c.height).data;
  }));
  let n = 0;
  for (let i = 0; i < x.length; i += 4) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 24) n++;
  return n / (x.length / 4);
}, [a, b].map((s) => `data:image/png;base64,${s}`));

describe("pages in the browser", { skip: !cliRoots().length && "HyperFrames is not installed", concurrency: 3 }, () => {
  for (const dir of dirs) test(dir.split("/").slice(-2).join("/"), async () => {
    const copy = join(tmp, dir.split("/").slice(-2).join("-"));
    cpSync(dir, copy, { recursive: true });
    cpSync(kit, join(copy, "assets/kit"), { recursive: true }); // a copy: opening a project writes in its HTML
    const film = await open(copy, { draw: true });
    try {
      const times = [0.13, 0.31, 0.47, 0.62, 0.78, 0.94].map((s) => s * film.duration), shots = [];
      // Drawn afresh each time: Chrome stretches the letters of a layer it already has, so their edges depend on where the film came from.
      const redraw = () => { const h = document.documentElement; h.style.display = "none"; void h.offsetHeight; h.style.display = ""; };
      const shot = async (t) => { await film.seek(t); await film.page.evaluate(redraw); return film.page.screenshot({ encoding: "base64" }); };
      for (const t of times) shots.push(await shot(t));
      for (const i of [4, 1, 3, 0]) assert.ok((await apart(film.page, shots[i], await shot(times[i]))) < 2e-4, `another picture at ${times[i].toFixed(2)} s when the film is not read in order`);
      assert.deepEqual(film.errors, []);
    } finally { await film.close(); }
  });

  const colours = async (film, t, spots) => {
    await film.seek(t);
    return film.page.evaluate(async (url, spots) => {
      const img = await createImageBitmap(await (await fetch(url)).blob()), g = new OffscreenCanvas(img.width, img.height).getContext("2d"); g.drawImage(img, 0, 0);
      return spots.map(([x, y]) => [...g.getImageData(x * img.width, y * img.height, 1, 1).data].slice(0, 3));
    }, `data:image/png;base64,${await film.page.screenshot({ encoding: "base64" })}`, spots);
  };
  test("S.clip shows the picture of the moment on a volume, and S.pool keeps the light on one place", async () => {
    const copy = join(tmp, "clip-colours");
    cpSync(here("pages/clip"), copy, { recursive: true }); cpSync(kit, join(copy, "assets/kit"), { recursive: true });
    const film = await open(copy, { draw: true });
    const at = (t, spots) => colours(film, t, spots);
    const like = (got, want, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 14, `${what}: ${got}, not ${want}`)), sum = (c) => c[0] + c[1] + c[2];
    try {
      for (const [t, want] of [[0, [208, 32, 32]], [44 / 30, [208, 32, 32]], [45 / 30, [32, 64, 208]], [2.4, [32, 64, 208]]]) like((await at(t, [[0.5, 0.5]]))[0], want, `the clip at ${t.toFixed(2)} s`);
      const spots = [[0.5, 0.5], [0.03, 0.9], [0.0625, 0.122], [0.5, 0.878], [0.9375, 0.122]], [clip, floor, far, close, under] = await at(2.4, spots), dark = await at(3.2, spots), out = await at(3.8, spots);
      like(dark[0], clip, "the clip under its lamp");
      assert.ok(sum(dark[1]) < 0.5 * sum(floor) && sum(dark[2]) < 0.5 * sum(far) && sum(dark[4]) < 0.5 * sum(under) && sum(dark[3]) > 0.7 * sum(close), `the room without its light: ${dark}`);
      assert.ok(sum(out[0]) < 0.5 * sum(clip) && sum(out[3]) < 0.5 * sum(close), `the last lamp out: ${out}`);
      assert.deepEqual(film.errors, []);
    } finally { await film.close(); }
  });

  test("a volume of any outline carries a picture, keeps its part when it is cut, and a jar wears it", async () => {
    const copy = join(tmp, "pieces");
    cpSync(here("pages/pieces"), copy, { recursive: true }); cpSync(kit, join(copy, "assets/kit"), { recursive: true });
    const film = await open(copy, { draw: true }), px = (x, z) => [0.5 + x / 16, 0.5 + z / 9];
    const RED = [208, 32, 32], BLUE = [32, 64, 208], GREEN = [16, 128, 64], like = (got, want, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 16, `${what}: ${got}, not ${want}`));
    try {
      const [left, right, seam, rim, jarL, jarR, tile, wide, edge, pen] = await colours(film, 0.5, [px(-4.9, 0), px(-2.6, 0), px(-4.1, 0.6), px(-6.17, 0), px(4.6, 0), px(5.8, 0), px(6.9, -3.2), px(0.75, 2.9), px(-0.3, 2.9), px(6.72, -3.525)]);
      like(left, RED, "the left half"); like(right, BLUE, "the right half"); like(seam, RED, "up to the bevel of the cut"); like(jarL, RED, "the label, left"); like(jarR, BLUE, "the label, right"); like(tile, GREEN, "a part of the picture, closer");
      like(wide, RED, "the plate"); like(edge, GREEN, "the edge of the plate"); like(pen, [16, 16, 16], "a line of the pen on the tile");
      assert.ok(rim[0] > 150 && rim[1] > 90 && rim[2] < rim[1] - 20, `the rim keeps the colour of the thing: ${rim}`);
      const [moved, gap, still, gone] = await colours(film, 2, [px(-6, 0), px(-3.7, 0), px(0.75, 2.9), px(-0.3, 2.9)]);
      like(moved, RED, "the half that left, with its part"); assert.ok(Math.max(...gap) - Math.min(...gap) < 60, `nothing between them: ${gap}`);
      like(still, RED, "the picture under the outline that changed"); assert.ok(gone[1] - gone[0] < 40, `the outline closed over the edge: ${gone}`);
      assert.deepEqual(film.errors, []);
    } finally { await film.close(); }
  });

  test("Paper.hand writes a text in order, accents and marks included, no letter twice the same", async () => {
    const copy = join(tmp, "hand");
    cpSync(here("pages/hand"), copy, { recursive: true }); cpSync(kit, join(copy, "assets/kit"), { recursive: true });
    const film = await open(copy);
    try {
      const out = await film.page.evaluate(() => {
        const ink = (c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, box = [c.width, 0, 0]; for (let i = 3, n = 0; i < d.length; i += 4, n++) if (d[i] > 60) { const x = n % c.width; box[0] = Math.min(box[0], x); box[1] = Math.max(box[1], x); box[2]++; } return box; };
        const said = (f) => { try { f(); return ""; } catch (e) { return e.message; } }, size = 200;
        const word = Paper.hand("Demain soir", { size }), pen = Paper.marker(word.d, { width: 9, dry: 0 }), whole = (pen.draw(1), ink(pen.canvas)), first = (pen.draw(word.words[0].to), ink(pen.canvas)), none = (pen.draw(0), ink(pen.canvas));
        const dot = Paper.marker(Paper.hand(".", { size, face: "card" }).d, { width: 9, dry: 0 }), ll = Paper.hand("ll", { size }).d.split("M").slice(1), box = document.createElementNS("http://www.w3.org/2000/svg", "path");
        box.setAttribute("d", Paper.hand("H", { size }).d); document.body.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "svg")).append(box);
        return { words: word.words, whole, first, none, dot: ink(dot.canvas)[2], same: Paper.hand("Demain soir", { size }).d === word.d, twice: ll[0] === ll[1], tall: box.getBBox().height,
          missing: said(() => Paper.hand("日", { size })), face: said(() => Paper.hand("a", { face: "none" })), lines: window.lines.map((l) => l.hand.words.map((w) => w.text).join(" ")) };
      });
      assert.deepEqual(out.words.map((w) => w.text), ["Demain", "soir"]);
      assert.ok(out.words[0].from === 0 && Math.abs(out.words[0].to - out.words[1].from) < 1e-9 && Math.abs(out.words[1].to - 1) < 1e-9, JSON.stringify(out.words));
      assert.ok(out.none[2] === 0 && out.first[2] > 500 && out.first[1] < 0.72 * out.whole[1], `the first word alone: ${out.first}, of ${out.whole}`);
      assert.ok(out.dot > 40, `a full stop is seen: ${out.dot} px`);
      assert.ok(out.same && !out.twice, "the same for the same seed; two letters that follow each other differ");
      assert.ok(Math.abs(out.tall - 200) < 16, `a capital is as high as asked: ${out.tall}`);
      assert.match(out.missing, /the hand "letter" has no "日"/); assert.match(out.face, /no hand called "none" \(note, letter, card\)/);
      assert.deepEqual(out.lines, Array(3).fill("Écris-lui ce soir, mon coeur. 25 €, l'été !"));
      assert.deepEqual(film.errors, []);
    } finally { await film.close(); }
  });

  test("kInside keeps its window on the letters, and kOpen fills the frame with it", async () => {
    const copy = join(tmp, "inside-ink");
    cpSync(here("pages/inside"), copy, { recursive: true }); cpSync(kit, join(copy, "assets/kit"), { recursive: true });
    const film = await open(copy);
    const inks = async (t) => {
      await film.seek(t);
      return film.page.evaluate(async (url) => {
        const img = await createImageBitmap(await (await fetch(url)).blob()), g = new OffscreenCanvas(img.width, img.height).getContext("2d"); g.drawImage(img, 0, 0);
        const { data } = g.getImageData(0, 0, img.width, img.height), n = data.length / 4; let red = 0, blue = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] > 150 && data[i + 1] < 90 && data[i + 2] < 90) red++; else if (data[i + 2] > 200 && data[i] < 40) blue++;
        return { red: red / n, blue: blue / n };
      }, `data:image/png;base64,${await film.page.screenshot({ encoding: "base64" })}`);
    };
    try {
      for (const t of [1.6, 2.1, 3.2, 4.2, 4.8]) { const { red, blue } = await inks(t); assert.ok(red < 1e-3 && blue > 0.04, `${t} s: ${JSON.stringify({ red, blue })}`); }
      for (const t of [0.2, 5.6]) assert.equal((await inks(t)).blue, 1, `the whole frame at ${t} s`);
    } finally { await film.close(); }
  });

  test("the shadows of stage.js follow a lamp that travels", async () => {
    const copy = join(tmp, "sun-side"); cpSync(here("pages/sun"), copy, { recursive: true }); cpSync(kit, join(copy, "assets/kit"), { recursive: true });
    const film = await open(copy, { draw: true });
    const side = async (t) => { // the shaded floor right of the box less the one on its left, along a line through its foot
      await film.seek(t);
      return film.page.evaluate(async (url) => {
        const img = await createImageBitmap(await (await fetch(url)).blob()), g = new OffscreenCanvas(img.width, img.height).getContext("2d"); g.drawImage(img, 0, 0);
        const { data } = g.getImageData(0, 0, img.width, img.height), W = img.width, sum = [0, 0];
        for (let y = Math.round(img.height * 0.35); y < img.height * 0.6; y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4; if (Math.abs(x - W / 2) > W * 0.06 && data[i] < 215) sum[x > W / 2 ? 1 : 0]++; }
        return sum[1] - sum[0];
      }, `data:image/png;base64,${await film.page.screenshot({ encoding: "base64" })}`);
    };
    try { const [early, late] = [await side(0.2), await side(3.8)]; assert.ok(early > 2000 && late < -2000, `${early} then ${late}`); } finally { await film.close(); }
  });

  test("studio.js photographs the volumes of stage.js on a paper that keeps its colour", async () => {
    const copy = join(tmp, "studio"); cpSync(here("pages/studio"), copy, { recursive: true }); cpSync(kit, join(copy, "assets/kit"), { recursive: true });
    const film = await open(copy, { draw: true });
    const at = async (t, ...spots) => { // the colours of the picture at t, [x, y] in shares of the frame
      await film.seek(t);
      return film.page.evaluate(async (url, spots) => {
        const img = await createImageBitmap(await (await fetch(url)).blob()), g = new OffscreenCanvas(img.width, img.height).getContext("2d"); g.drawImage(img, 0, 0);
        return spots.map(([x, y]) => [...g.getImageData(x * img.width, y * img.height, 1, 1).data].slice(0, 3));
      }, `data:image/png;base64,${await film.page.screenshot({ encoding: "base64" })}`, spots);
    };
    const close = (got, want, eps, what) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= eps), `${what}: ${got}, not ${want}`);
    try {
      const [paper, bar, pot] = await at(0.5, [0.5, 0.25], [0.12, 0.16], [0.67, 0.71]);
      close(paper, [255, 171, 0], 22, "the paper"); close(bar, [10, 10, 14], 16, "the print"); assert.ok(pot[0] > 110 && pot[1] < 90 && pot[2] < 90, `the pot: ${pot}`);
      const [blue, gone] = await at(1.5, [0.5, 0.25], [0.12, 0.16]);
      close(blue, [21, 49, 230], 22, "the second paper"); close(gone, [21, 49, 230], 30, "the print is taken away");
      assert.deepEqual(film.errors, []);
    } finally { await film.close(); }
  });

  const check = (name, ...args) => new Promise((ok, no) => { let out = "", err = ""; const p = spawn(process.execPath, [here(`../skills/ui-motion/scripts/${name}.mjs`), ...args, "--json"]); p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; }); p.on("close", (code) => { try { ok(JSON.parse(out)); } catch { no(new Error(`${name}.mjs, code ${code}: ${err || out || "it said nothing"}`)); } }); });
  const project = (name, page = "canvas") => { const copy = join(tmp, name); cpSync(here(`pages/${page}`), copy, { recursive: true }); return copy; };
  const page = (name, body, move = "") => { const dir = join(tmp, name); mkdirSync(dir); writeFileSync(join(dir, "index.html"), `<!doctype html><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script><style>body{margin:0}#root{position:relative;width:1920px;height:1080px;overflow:hidden;background:#777;isolation:isolate}h1{position:absolute;inset:0;margin:0;display:grid;place-items:center;font:700 300px/1 sans-serif;color:#777}</style><div id="root" data-composition-id="main" data-start="0" data-width="1920" data-height="1080" data-duration="2">${body}</div><script>const tl=gsap.timeline({paused:true});${move}tl.set({},{},2);window.__timelines={main:tl}</script>`); return dir; };

  test("words.mjs reads the words written on a canvas", async () => {
    const { lines } = await check("words", project("words"), "--step", "0.5"), of = (text) => lines.find((l) => l.text === text);
    for (const text of ["WHOLE", "SPLIT", "COPIED"]) assert.deepEqual(of(text)?.faults, [], text);
    assert.deepEqual(of("EDGE").faults, ["cut by the frame"]);
    assert.deepEqual(of("COVERED").faults, ["something lies over it"]);
    assert.deepEqual(of("WIDE").faults, ["stretched or squashed"]);
    assert.equal(of("GONE") || of("MASKED"), undefined);
  });

  test("a pattern in data-text-ok leaves out the letters thrown as particles", async () => {
    const dir = project("thrown"), page = join(dir, "index.html"), html = readFileSync(page, "utf8");
    writeFileSync(page, html.replace('id="world"', 'id="world" data-text-ok="/^(EDGE|C.*)$/"'));
    const texts = (await check("words", dir, "--step", "0.5")).lines.map((l) => l.text);
    assert.ok(texts.includes("WHOLE")); assert.deepEqual(texts.filter((t) => /EDGE|COVERED|COPIED/.test(t)), []);
  });

  test("letters mixed with the picture are not judged on the colour written, and a word that never stops can say so", async () => {
    const faults = async (dir) => (await check("framing", dir)).fail.map((f) => f.kind), wide = 'tl.fromTo("h1",{scaleX:1.2},{scaleX:1.8,duration:2,ease:"none"});';
    assert.deepEqual(await Promise.all([faults(page("flat", "<h1>Crumb</h1>")), faults(page("mixed", '<h1 style="mix-blend-mode:screen">Crumb</h1>'))]), [["legible"], []]);
    const seen = async (dir) => (await check("words", dir)).lines.map((l) => l.faults.length > 0);
    assert.deepEqual(await Promise.all([seen(page("wide", "<h1>Round</h1>", wide)), seen(page("wide-ok", "<h1 data-moves-ok>Round</h1><h1>Still</h1>", wide.replace('"h1"', '"h1[data-moves-ok]"')))]), [[true], [false]]);
  });

  test("words.mjs names the words of the plan that never come on the screen", async () => {
    const table = (rows) => `Film: footage\n\n## Words\n\n| In | Out | Line | Changes under it |\n|---|---|---|---|\n${rows.map(([a, b, l]) => `| ${a} | ${b} | ${l} | none |`).join("\n")}\n`;
    const split = [..."Crumb & Co"].map((c) => `<span>${c}</span>`).join("");
    const dir = page("planned", `<h1>Still <i style="opacity:0">warm.</i></h1><h2>${split}</h2><svg aria-label="Forge" width="200" height="80"><path d="M0 0h200v80H0z"/></svg><p style="position:absolute;left:-900px">Late</p>`);
    writeFileSync(join(dir, "SHOTS.md"), table([[0, 1, "Still warm."], [0, 1.5, "**Crumb** & Co"], [0.5, 1.5, "FORGE"], [0, 1, "Late"]]));
    const { missing } = await check("words", dir);
    assert.deepEqual(missing.map((m) => [m.line, m.words]), [["Still warm.", ["warm"]], ["Late", ["Late"]]]);
    writeFileSync(join(dir, "SHOTS.md"), table([[0, 1, "Still"], [0, 1, "Crumb"]]));
    assert.deepEqual((await check("words", dir)).missing, []);
  });

  test("words.mjs refuses a number of blur samples that draws stripes, and nothing else about the blur", async () => {
    const set = async (name, attributes) => { const dir = project(name), page = join(dir, "index.html"); writeFileSync(page, readFileSync(page, "utf8").replace('id="world"', `id="world" data-motion-blur="on" ${attributes}`)); return (await check("words", dir, "--step", "1")).stripes; };
    assert.deepEqual(await Promise.all([set("few", 'data-motion-blur-samples="16"'), set("many", 'data-motion-blur-samples="48"'), set("free", 'data-motion-blur-shutter="120"')]), [true, false, false]);
  });

  test("a layer over a whole canvas hides the words under it where it is opaque, and only there", async () => {
    const [{ lines }, { fail }] = await Promise.all([check("words", project("layers-words", "layers"), "--step", "0.5"), check("framing", project("layers-framing", "layers"), "--step", "0.5")]);
    assert.deepEqual(lines.map((l) => [l.text, ...l.faults]).sort(), [["MOVES"], ["SHINE"], ["STAYS"]]);
    assert.deepEqual(fail, []);
  });

  test("behind.mjs finds the words hidden while they are read", async () => {
    const copy = join(tmp, "behind");
    cpSync(here("pages/behind"), copy, { recursive: true });
    const { words, hits } = await check("behind", copy);
    assert.equal(words, 8);
    assert.deepEqual(hits.filter((h) => h.fail).map((h) => h.line).sort(), ["CROSSED line", "OVER it"]);
  });

  test("the same word several times on the page is as many words, whichever are shown", async () => {
    const dir = join(tmp, "twins"); mkdirSync(dir);
    writeFileSync(join(dir, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<style>body{margin:0}#root{position:relative;width:1280px;height:720px;overflow:hidden;background:#f4efe6;color:#14110f;font:900 60px/1 Arial,sans-serif}p{position:absolute;left:60px;margin:0}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-width="1280" data-height="720" data-duration="3">
<p class="flat" style="top:40px;font-size:160px;transform:scaleY(.4)">RAIN</p><p class="late" style="top:240px;opacity:0">RAIN</p><p style="top:400px;font-size:200px">RAIN</p></div>
<script>const tl = gsap.timeline({ paused: true }); tl.set(".flat", { opacity: 0 }, 1.5).set(".late", { opacity: 1 }, 1.5).set({}, {}, 3); window.__timelines = { main: tl };</script></body></html>`);
    const [{ words, hits }, { lines }] = await Promise.all([check("behind", dir), check("words", dir)]);
    assert.equal(words, 3); assert.deepEqual(hits, []);
    assert.deepEqual(lines.map((l) => [l.copies, ...l.faults]), [[3]]); // copies in one place need one portrait
  });

  test("kPin keeps a label beside its thing, out of the band, and lets it go with it", async () => {
    const copy = join(tmp, "pin-places"); cpSync(here("pages/pin"), copy, { recursive: true }); cpSync(kit, join(copy, "assets/kit"), { recursive: true });
    const film = await open(copy), at = async (t) => { await film.seek(t); return film.page.evaluate(() => Object.fromEntries([..."abc"].map((id) => [id, document.getElementById(id)]).concat([["tank", document.querySelector("#tank")]]).map(([k, el]) => { const r = el.getBoundingClientRect(); return [k, { x: r.x, y: r.y, w: r.width, h: r.height, seen: +getComputedStyle(el.parentElement).opacity }]; }))); };
    try {
      for (const t of [0, 1.4, 0.7, 2.4]) {
        const { a, b, tank } = await at(t);
        assert.ok(Math.abs(a.x + a.w / 2 - tank.x - tank.w / 2) < 0.6 && Math.abs(a.y + a.h + 16 - tank.y) < 0.6, `on its top at ${t} s`); assert.ok(Math.abs(b.x - 16 - tank.x - tank.w) < 0.6, `on its corner at ${t} s`);
        assert.equal(a.h, 48, "at one size");
      }
      const low = await at(3.6); assert.ok(low.tank.y + low.tank.h > 880 && Math.abs(low.c.y + low.c.h - 880) < 0.6, "above the caption's band"); assert.equal(low.c.seen, 1);
      assert.equal((await at(5.5)).a.seen, 0, "gone with its thing");
    } finally { await film.close(); }
  });

  test("kStick lays its words on the four corners of every picture, and takes them away after", async () => {
    const copy = join(tmp, "stick"); mkdirSync(copy); cpSync(kit, join(copy, "assets/kit"), { recursive: true });
    const q = [[300, 200, 900, 260, 880, 420, 310, 400], [340, 210, 980, 300, 950, 480, 350, 430], [400, 220, 1100, 360, 1040, 560, 410, 470]];
    writeFileSync(join(copy, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script><script src="assets/kit/motion.js"></script>
<style>body{margin:0}#root{position:relative;width:1280px;height:720px;overflow:hidden;background:#ddd}i{position:absolute;width:0;height:0}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-width="1280" data-height="720" data-duration="3"><p id="side"><i style="left:0;top:0"></i><i style="right:0;top:0"></i><i style="right:0;bottom:0"></i><i style="left:0;bottom:0"></i>words</p></div>
<script>window.__timelines = window.__timelines || {}; const tl = gsap.timeline({ paused: true }); tl.to({}, { duration: 3 }, 0);
kStick(tl, "#side", { fps: 2, w: 600, h: 160, q: ${JSON.stringify(q)} }, 1); window.__timelines.main = tl;</script></body></html>`);
    const film = await open(copy), at = async (t) => { await film.seek(t); return film.page.evaluate(() => ({ seen: getComputedStyle(document.querySelector("#side")).visibility, q: [...document.querySelectorAll("#side i")].flatMap((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y]; }) })); };
    try {
      for (const [t, n] of [[2.2, 2], [1, 0], [1.7, 1], [1.4, 0]]) { const r = await at(t); assert.equal(r.seen, "visible"); r.q.forEach((v, i) => assert.ok(Math.abs(v - q[n][i]) < 0.1, `${t} s: ${r.q}`)); }
      for (const t of [0.5, 2.8, 0]) assert.equal((await at(t)).seen, "hidden", `at ${t} s`);
    } finally { await film.close(); }
  });

  test("kTouch: a letter stays until the filmed thing reaches it, goes the way it is pushed, and lies in the picture", async () => {
    const copy = join(tmp, "touch"); mkdirSync(copy); cpSync(kit, join(copy, "assets/kit"), { recursive: true });
    // a thing 4 cells wide that crosses a film of 1280 x 720 from the left, one cell of 13.33 px a picture, over the lower half
    const w = 96, h = 54, n = 90, bits = Buffer.alloc((w * h * n) / 8);
    for (let f = 0; f < n; f++) for (let y = 27; y < 45; y++) for (let x = f; x < Math.min(w, f + 4); x++) { const i = (f * h + y) * w + x; bits[i >> 3] |= 128 >> (i & 7); }
    const page = (top, call = "") => `<!doctype html><html><head><meta charset="utf-8"><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script><script src="assets/kit/motion.js"></script><script src="assets/kit/type.js"></script>
<style>body{margin:0}#root{position:relative;width:1280px;height:720px;overflow:hidden;background:#ddd}#plate{position:absolute;inset:0}#line{position:absolute;left:400px;top:${top}px;margin:0;font:700 120px/1 Arial;white-space:nowrap}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-width="1280" data-height="720" data-duration="5"><div id="plate"></div><p id="line">stop now</p></div>
<script>window.__timelines = window.__timelines || {}; const tl = gsap.timeline({ paused: true }); tl.to({}, { duration: 5 }, 0);
try { window.end = kTouch(tl, "#line", { fps: 30, from: 0, w: ${w}, h: ${h}, s: "${bits.toString("base64")}" }, 0.5, { plate: "#plate"${call} }); } catch (e) { window.said = e.message; } window.__timelines.main = tl;</script></body></html>`;
    writeFileSync(join(copy, "index.html"), page(420));
    const film = await open(copy), at = async (t) => { await film.seek(t); return film.page.evaluate(() => kLetters("#line").map((s) => { const r = s.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => +v.toFixed(1)); })); };
    try {
      assert.equal(await film.page.evaluate(() => window.said), undefined);
      const rest = await at(0), hits = await film.page.evaluate(() => document.querySelector("#line").touched), end = await film.page.evaluate(() => window.end);
      assert.equal(hits.length, 7); assert.deepEqual(hits.map((x) => x.t), hits.map((x) => x.t).sort((a, b) => a - b), "one after the other, from the left");
      const before = await at(hits[3].t - 0.05), after = await at(hits[3].t + 0.12);
      assert.deepEqual(before.slice(3), rest.slice(3), "not touched, not moved");
      assert.ok(before[0][0] > rest[0][0] + 5); assert.ok(after[3][0] > rest[3][0] + 5, "pushed the way the thing goes");
      hits.forEach((x, i) => { const front = ((x.t - 0.5) * 30 + 4) * (1280 / w), edge = rest[i][0]; assert.ok(front > edge && front < edge + rest[i][2], `letter ${i}: the front is at ${front}, the letter from ${edge}`); });
      const last = await at(end), later = await at(Math.min(4.9, end + 0.5)), floor = Math.max(...rest.map((r) => r[1] + r[3]));
      assert.deepEqual(later, last, "it lies still");
      last.forEach((r, i) => { assert.ok(r[0] > 0 && r[0] + r[2] < 1280, `letter ${i} is in the picture: ${r}`); assert.ok(Math.abs(r[1] + r[3] - floor) < 60, `letter ${i} is on the ground: ${r}`); });
      assert.deepEqual(await at(0), rest, "and back");
    } finally { await film.close(); }
    writeFileSync(join(copy, "index.html"), page(40)); // out of its way
    const away = await open(copy);
    try { assert.match(await away.page.evaluate(() => window.said), /nothing touches "stop now".*(\d+) px/); } finally { await away.close(); }
  });

  test("framing.mjs reads the words written on a canvas", async () => {
    const { fail } = await check("framing", project("framing"), "--step", "0.5");
    assert.deepEqual(fail.map((f) => `${f.kind} ${f.word} ${f.edge}`).sort(), ["covered COVERED text", "cut BOTH left", "cut BOTH right", "cut EDGE right", "overlap LAP text"]);
  });

  test("framing.mjs reads the scale of a camera that lives in a canvas", async () => {
    const run = async (name, scale) => {
      const dir = project(name, "camera");
      writeFileSync(join(dir, "SHOTS.md"), "Film: explainer\n");
      writeFileSync(join(dir, "index.html"), readFileSync(join(dir, "index.html"), "utf8").replace("window.cameraScale = 1 + t / 4;", scale));
      return (await check("framing", dir, "--step", "0.5")).direction;
    };
    const [moves, still, silent] = await Promise.all([run("cam-moves", "window.cameraScale = 1 + t / 4;"), run("cam-still", "window.cameraScale = 1;"), run("cam-silent", "")]);
    assert.ok(moves.scale.ratio > 1.6); assert.deepEqual(moves.fail, []);
    assert.match(still.fail.join(), /barely changes scale/);
    assert.match(silent.fail.join(), /cameraScale/);
  });

  test("framing.mjs measures the text of a turned card, and leaves a word already read", async () => {
    const dir = project("boxes", "boxes"), { fail } = await check("framing", dir, "--step", "0.2"), of = (kind) => [...new Set(fail.filter((f) => f.kind === kind).map((f) => f.where.split(" ")[0]))].sort();
    assert.deepEqual(of("spill"), ["#leaves", "#turned"]);
    assert.deepEqual(of("legible"), ["#leaves", "#pale", "#turned"], "the ends out of their card, and the pale line nobody has read");
    assert.deepEqual(of("straddle"), [], "a sheet as large as the frame is a ground");
    assert.deepEqual((await check("words", dir, "--step", "0.5")).lines.find((l) => l.text.startsWith("Two lines")).faults, []);
  });

  test("framing.mjs judges the words over a 3D set on the set as it is drawn, and sees its camera come closer", async () => {
    const run = async (name, move) => {
      const dir = join(tmp, name); mkdirSync(dir); cpSync(kit, join(dir, "assets/kit"), { recursive: true });
      const html = readFileSync(here("pages/sun/index.html"), "utf8").replace('data-duration="4"', 'data-duration="7"').replace("#f3e3c3", "#14213d").replace(/S\.box\(.*\n/, `S.box(1.4, 3, 1.4, { color: "#f5b52e" });\n${move}\n`)
        .replace("</canvas>", '</canvas><p id="dark" style="left:200px;color:#111">Harbour</p><p id="pale" style="left:1200px;color:#fff">Lantern</p>').replace("</style>", "p{position:absolute;top:80px;margin:0;font:700 90px Arial}</style>");
      writeFileSync(join(dir, "index.html"), html);
      return check("framing", dir, "--step", "0.5");
    };
    const [closer, still] = await Promise.all([run("set-closer", 'S.tl.fromTo(S.cam, { high: 12 }, { high: 4, duration: 7, ease: "none" }, 0);'), run("set-still", "")]);
    for (const { fail } of [closer, still]) assert.deepEqual([...new Set(fail.map((f) => `${f.kind} ${f.word}`))], ["legible Harbour"], "black on a night ground, and nothing against the white word");
    assert.deepEqual(closer.direction.fail, []);
    assert.match(still.direction.fail.join(), /shot scales barely change/);
  });

  test("facts.mjs reads the figures written on a canvas", async () => {
    const dir = project("facts"), facts = join(dir, "facts.md");
    writeFileSync(facts, "Revenue: €412M\n");
    assert.deepEqual((await check("facts", dir, facts, "--step", "0.5")).invented.map((f) => f.figure), ["999M"]);
    writeFileSync(facts, "Revenue: €412M\n\nDrawn: the neighbour's figure, €999M\n");
    const r = await check("facts", dir, facts, "--step", "0.5");
    assert.deepEqual([r.invented, r.drawn, r.missing], [[], ["999M"], ["412M"]]);
    writeFileSync(facts, "Revenue: €412M\n\nComputed: €999M, 7 min (the model of the film)\n");
    const c = await check("facts", dir, facts, "--step", "0.5");
    assert.deepEqual([c.invented, c.drawn, c.computed, c.missing], [[], [], ["999M"], ["412M"]]);
  });

  test("facts.mjs measures a chart that a canvas declares", async () => {
    const dir = project("facts-chart"), page = join(dir, "index.html"), facts = join(dir, "facts.md"), html = readFileSync(page, "utf8");
    writeFileSync(facts, "Revenue: €412M, €999M\n");
    const charts = async (size) => {
      writeFileSync(page, html.replace("window.__timelines", `c.dataset.charts = JSON.stringify([{ name: "parcels", by: "height", marks: [{ value: 200, size: 400 }, { value: 100, size: ${size} }] }]);\nwindow.__timelines`));
      return (await check("facts", dir, facts, "--step", "0.5")).charts.parcels.off;
    };
    assert.deepEqual(await charts(200), []);
    assert.deepEqual(await charts(300), [{ value: 100, drawn: 150 }]);
  });
});

// After the others and one at a time: the time to open a film, not the time its neighbours take from it.
describe("a film being opened", { skip: !cliRoots().length && "HyperFrames is not installed" }, () => {
  test("a page that breaks says why, and at once", async () => {
    const dir = join(tmp, "broken"); mkdirSync(dir);
    writeFileSync(join(dir, "index.html"), `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="film" data-composition-id="film" data-width="640" data-height="360" data-duration="2"></div>
<script>window.__timelines = {}; (async () => { undefinedThing.start(); })();</script></body></html>`);
    const from = Date.now();
    await assert.rejects(open(dir), /undefinedThing is not defined/);
    assert.ok(Date.now() - from < 20000, `${Date.now() - from} ms`);
  });

  test("a film that has its sound opens as fast as one without, its pictures loaded", async () => {
    const dir = join(tmp, "heard"); mkdirSync(join(dir, "assets"), { recursive: true });
    const bed = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "anoisesrc=d=100:c=pink:r=44100", "-ac", "2", "-b:a", "256k", join(dir, "assets/bed.mp3")]); assert.equal(bed.status, 0, String(bed.stderr)); // 3 MB, as a track is: Chrome keeps the line open once it has enough of it
    writeFileSync(join(dir, "assets/a.svg"), `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>`);
    writeFileSync(join(dir, "index.html"), `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="film" data-composition-id="film" data-start="0" data-width="640" data-height="360" data-duration="2">
<audio id="music" class="clip" src="assets/bed.mp3" data-start="0" data-duration="2" data-track-index="40"></audio></div>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<script>window.__timelines = { film: gsap.timeline({ paused: true }).to("#film", { opacity: 0.9, duration: 2 }) }; const m = document.querySelector("audio"); m.preload = "auto"; m.currentTime = 20; const im = window.im = new Image(); im.src = "assets/a.svg";</script></body></html>`);
    const from = Date.now(), film = await open(dir), ms = Date.now() - from;
    try {
      assert.ok(await film.page.evaluate(() => window.im.complete && window.im.naturalWidth > 0), "a picture the page asked for is there");
      assert.ok(ms < 9000, `${ms} ms`);
    } finally { await film.close(); }
  });

  test("a film slow to start is opened with its pictures, however long the page is busy before it asks for them", async () => {
    const dir = join(tmp, "slow"); mkdirSync(join(dir, "assets"), { recursive: true });
    const noise = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "nullsrc=s=3000x3000,geq=random(1)*255:128:128", "-frames:v", "1", join(dir, "assets/a.png")]); assert.equal(noise.status, 0, String(noise.stderr)); // heavy enough not to be there at once
    writeFileSync(join(dir, "index.html"), `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="film" data-composition-id="film" data-start="0" data-width="640" data-height="360" data-duration="2"></div>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<script>for (const end = performance.now() + 1500; performance.now() < end;); window.__timelines = { film: gsap.timeline({ paused: true }).to("#film", { opacity: 0.9, duration: 2 }) }; const im = window.im = new Image(); im.src = "assets/a.png";</script></body></html>`);
    const film = await open(dir);
    try { assert.ok(await film.page.evaluate(() => window.im.complete && window.im.naturalWidth > 0), "a picture the page asked for is there"); }
    finally { await film.close(); }
  });
});
