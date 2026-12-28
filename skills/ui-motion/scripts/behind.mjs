#!/usr/bin/env node
// Does something hide a word while it is being read? An object of the word's own colour that goes behind it, a drawing that
// passes over it, a light that turns to its tint: the words are whole for words.mjs, and nobody can read them.
//
//   node scripts/behind.mjs <project> [--step 0.1] [--size 0.04] [--from 0] [--to end] [--json]
//
// Draws each moment twice, with the text and without it: what differs is the ink the eye gets. Each word is compared with
// its own best moment. Between the first and the last moment it is all there, less than 70 % of its ink for 0.2 s is a
// failure, for less a note. Reads lines of --size x the short side or more (43 px at 1080), at rest or slow, whole in the
// frame, sharp and opaque. Skipped: [data-text-ok]; an object marked [data-over-ok] is left out of both pictures.
// Not read: letters drawn on a canvas or as paths, letters filled with a picture (background-clip: text).
import { open } from "./lib/page.mjs";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

/** Runs of samples under `low` x the best, between the first and the last one that is nearly whole: [[from, to, share], ...] */
export function dips(samples, step, low = 0.7) {
  const best = Math.max(...samples.map(([, ink]) => ink)), whole = samples.filter(([, ink]) => ink >= 0.9 * best).map(([t]) => t), out = [];
  for (const [t, ink] of samples) {
    if (ink >= low * best || t < whole[0] || t > whole.at(-1)) continue;
    const run = out.at(-1), share = ink / best;
    if (run && t - run[1] < 1.5 * step) { run[1] = t; run[2] = Math.min(run[2], share); } else out.push([t, t, share]);
  }
  return out;
}

/* In the page: the words that could be read now, [{ id, line, word, l, t, r, b, area }] in the page's pixels. */
const readable = ({ W, H, least }) => {
  const twins = {}, out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!/\S/.test(n.data) || el.closest("script,style,template,[aria-hidden=true],[data-text-ok]")) continue;
    let line = el; // split letters: the line around them
    while (line.textContent.trim().length < 2 && line.parentElement) line = line.parentElement;
    const text = line.textContent.replace(/\s+/g, " ").trim().slice(0, 40), found = [...n.data.matchAll(/\S+/g)].map((w) => { // numbered before anything is left out: a copy that appears must not take the number of another
      const key = `${line.closest("[id]")?.id} ${text} ${w[0]}`;
      return [w, `${key} ${(twins[key] = (twins[key] || 0) + 1)}`];
    });
    let op = 1, blur = false, m = new DOMMatrix();
    for (let e = el; e && e !== document.documentElement && op; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden") op = 0;
      op *= +s.opacity;
      if (s.transform !== "none") m = new DOMMatrix(s.transform).multiply(m);
      if (+(s.filter.match(/blur\(([\d.]+)px/)?.[1] || 0) > 1) blur = true;
    }
    const px = parseFloat(getComputedStyle(el).fontSize) * Math.hypot(m.c, m.d);
    if (op < 0.95 || blur || px < least) continue;
    for (const [w, id] of found) {
      const g = document.createRange(); g.setStart(n, w.index); g.setEnd(n, w.index + w[0].length);
      const { left: l, top: t, right: r, bottom: b, width } = g.getBoundingClientRect();
      if (width > 1 && l >= 0 && t >= 0 && r <= W && b <= H) out.push({ id, line: text, word: w[0], l, t, r, b, area: px * px * w[0].length });
    }
  }
  return out;
};

/* In the page: how many pixels of each box differ between two pictures. */
const changed = async ({ urls, boxes, k }) => {
  const [a, b] = await Promise.all(urls.map(async (url) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${url}`)).blob()), g = new OffscreenCanvas(img.width, img.height).getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, img.width, img.height);
  }));
  return boxes.map((q) => {
    let n = 0;
    for (let y = Math.floor(q.t * k); y < Math.min(a.height, q.b * k); y++) for (let x = Math.floor(q.l * k); x < Math.min(a.width, q.r * k); x++) {
      const i = (y * a.width + x) * 4;
      if (Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2])) > 40) n++;
    }
    return n / (k * k);
  });
};

const HIDE = `html.no-words *{color:transparent!important;-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;text-shadow:none!important}
html.no-words text,html.no-words tspan{fill:transparent!important;stroke:transparent!important}[data-over-ok]{visibility:hidden!important}`;

async function main() {
  const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : Number(args[i + 1]); };
  const dir = resolve(args.find((a, i) => !a.startsWith("--") && !(i && /^--(step|size|from|to)$/.test(args[i - 1]))) || "");
  if (!existsSync(join(dir, "index.html"))) { console.error("usage: node scripts/behind.mjs <project> [--step 0.1] [--size 0.04] [--from 0] [--to end] [--json]"); process.exit(2); }
  const step = opt("--step", 0.1), film = await open(dir, { draw: true }), { width: W, height: H } = film.size, k = 0.5, words = new Map();
  try {
    await film.page.addStyleTag({ content: HIDE });
    const picture = async (bare) => {
      await film.page.evaluate((on) => document.documentElement.classList.toggle("no-words", on), bare);
      return film.page.screenshot({ encoding: "base64", optimizeForSpeed: true, clip: { x: 0, y: 0, width: W, height: H, scale: k } });
    };
    let before = new Map();
    for (let t = opt("--from", 0); t < Math.min(film.duration, opt("--to", 1e9)) - 1e-6; t += step) {
      await film.seek(+t.toFixed(3));
      const all = await film.page.evaluate(readable, { W, H, least: opt("--size", 0.04) * Math.min(W, H) });
      const boxes = all.filter((q) => { const p = before.get(q.id); return p && Math.hypot(q.l - p.l, q.t - p.t) / step < 0.25 * W; }); // at rest or slow
      before = new Map(all.map((q) => [q.id, q]));
      if (!boxes.length) continue;
      const urls = [await picture(false), await picture(true)], ink = await film.page.evaluate(changed, { urls, boxes, k });
      await film.page.evaluate(() => document.documentElement.classList.remove("no-words"));
      boxes.forEach((q, i) => { const w = words.get(q.id) || words.set(q.id, { line: q.line, word: q.word, samples: [] }).get(q.id); w.samples.push([+t.toFixed(2), ink[i] / q.area]); });
    }
  } finally { await film.close(); }
  const read = [...words.values()].filter((w) => Math.max(...w.samples.map(([, ink]) => ink)) > 0.02), found = new Map();
  for (const w of read) for (const [from, to, share] of dips(w.samples, step)) { // the words of a line hidden at the same time are one fault
    const key = `${w.line} ${Math.round(from)}`, f = found.get(key) || found.set(key, { line: w.line, words: [], from, to, share }).get(key);
    f.words.push(w.word); f.from = Math.min(f.from, from); f.to = Math.max(f.to, to); f.share = Math.min(f.share, share);
  }
  const hits = [...found.values()].map((f) => ({ ...f, share: +f.share.toFixed(2), fail: f.to - f.from + step >= 0.2 - 1e-6 })).sort((a, b) => a.from - b.from);
  const fail = hits.filter((f) => f.fail);
  if (args.includes("--json")) console.log(JSON.stringify({ step, words: read.length, hits }, null, 1));
  else {
    for (const f of hits) console.log(`${f.fail ? "FAIL" : "note"}  ${f.from.toFixed(1)}-${f.to.toFixed(1)} s  "${f.line}": ${f.words.join(" ")} down to ${Math.round(100 * f.share)} % of its ink`);
    console.log(read.length ? `behind: ${fail.length ? `${fail.length} line(s) hidden while they are read` : `ok (${read.length} words)`}` : "behind: NOTHING CHECKED, no text of the page large enough. Letters drawn on a canvas are not read here: look at them");
  }
  if (film.errors.length) console.log(`page errors: ${[...new Set(film.errors)].slice(0, 3).join(" | ")}`);
  process.exit(fail.length || film.errors.length ? 1 : 0);
}

if (process.argv[1]?.endsWith("behind.mjs")) await main(); // not import.meta.url: the skill may be reached through a link
