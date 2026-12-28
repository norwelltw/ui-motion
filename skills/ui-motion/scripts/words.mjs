#!/usr/bin/env node
// Every large word needs its portrait: a moment when it can be read as a typographer would have set it.
//
//   node scripts/words.mjs <project> [--step 0.1] [--hold 0.3] [--size 0.06] [--json]
//
// Seeks the film like the renderer and follows each line of text that reaches --size x the short side (65 px at 1080).
// The portrait is the longest run during which the line is, all at once:
//   whole       no letter out of the frame, cut by a mask or an overflow, or under something opaque
//   solid       no letter under 95 % opacity, no blur
//   undeformed  as wide as it is high (within 5 %), leaning less than 15 degrees
//   set         its letters on one line, turned the same way
//   readable    crossing less than 45 % of the frame's width in a second
// It fails under --hold seconds (0.3), and says what spoiled the word most often. The flights before and after are free.
// It also fails on data-motion-blur-samples under 32: a large letter at speed then shows separate copies, as stripes.
// Split letters are read as one line; of a word repeated in the same place, the best copy counts. Skipped: aria-hidden copies,
// [data-moves-ok] (a word whose movement is what it says and never stops: behind.mjs and framing.mjs still read it), and [data-text-ok] (a line that rides a curve, a
// word broken on purpose for good). An object that belongs on a letter carries [data-over-ok]. The words written on a 2D canvas are
// read too (lib/canvas.mjs). Not seen: letters drawn as paths (a film with no other text fails: nothing was checked). What a
// drawing hides, behind the words or over them: behind.mjs.
// With a SHOTS.md in the project or beside it, every word of its `## Words` table, whatever its size, must be on the screen
// between its `In` and its `Out`: a script that fails takes a word away without a sound. Words that are not text in the page
// (letters drawn as paths, on a video, made of particles) are said by the `aria-label` of the element that shows them.
import { open, shotList } from "./lib/page.mjs";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

/** Longest run of samples with no fault, in seconds, and the faults counted: samples = [[t, [fault, ...]], ...] */
export function portrait(samples, step) {
  let best = 0, at = null, from = null;
  const faults = {};
  for (const [t, bad] of samples) {
    if (bad.length) { from = null; for (const b of bad) faults[b] = (faults[b] || 0) + 1; continue; }
    if (from == null) from = t;
    if (t - from + step > best) { best = t - from + step; at = from; }
  }
  return { best: +best.toFixed(2), at, faults: Object.entries(faults).sort((a, b) => b[1] - a[1]).map(([f]) => f) };
}

const sample = ({ W, H, step }) => {
  const last = (window.__words ||= new Map()), out = [], twins = {}, styles = new Map();
  const cs = (e) => styles.get(e) || (styles.set(e, getComputedStyle(e)), styles.get(e));
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const units = new Map(); // the line → its pieces of text
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    let u = n.parentElement;
    if (!u || !/\S/.test(n.data) || u.closest("script,style,template,[aria-hidden=true],[data-text-ok],[data-moves-ok]")) continue;
    // a letter in its own box belongs to the line of split letters around it; alone among whole words ("CO2") it is not a line
    if (n.data.trim().length < 2) {
      while (u.parentElement && u.textContent.trim().length < 2) u = u.parentElement;
      const all = document.createTreeWalker(u, NodeFilter.SHOW_TEXT);
      let split = true;
      for (let k = all.nextNode(); k && split; k = all.nextNode()) split = k.data.trim().length < 2;
      if (!split) continue;
    }
    (units.get(u) || units.set(u, []).get(u)).push(n);
  }
  for (const [u, nodes] of units) {
    const letters = [], bad = new Set();
    let size = 0, shown = false;
    for (const n of nodes) {
      const el = n.parentElement;
      let op = 1, m = new DOMMatrix(), blur = 0, box = [-1e9, -1e9, 1e9, 1e9];
      const cut = (l, t, r, b) => { box = [Math.max(box[0], l), Math.max(box[1], t), Math.min(box[2], r), Math.min(box[3], b)]; };
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        const s = cs(e);
        if (s.display === "none" || s.visibility === "hidden") { op = 0; break; }
        op *= parseFloat(s.opacity);
        if (s.transform !== "none") m = new DOMMatrix(s.transform).multiply(m);
        const f = s.filter.match(/blur\(([\d.]+)px/); if (f) blur = Math.max(blur, parseFloat(f[1]));
        const r = e.getBoundingClientRect(), k = e.offsetWidth ? r.width / e.offsetWidth : 1;
        if (/hidden|clip/.test(s.overflowX + s.overflowY)) cut(r.left, r.top, r.right, r.bottom);
        const c = s.clipPath.match(/^(inset|circle|polygon)\(([^)]*)\)/);
        if (c) {
          const len = (v, ref) => (/%$/.test(v) ? (parseFloat(v) / 100) * ref : parseFloat(v) * k);
          if (c[1] === "inset") { const [t, x = t, b = t, l = x] = c[2].split(" round ")[0].trim().split(/\s+/); cut(r.left + len(l, r.width), r.top + len(t, r.height), r.right - len(x, r.width), r.bottom - len(b, r.height)); }
          else if (c[1] === "polygon") { const p = c[2].replace(/^\s*(evenodd|nonzero)\s*,/, "").split(",").map((q) => q.trim().split(/\s+/)), xs = p.map((q) => r.left + len(q[0], r.width)), ys = p.map((q) => r.top + len(q[1], r.height)); cut(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)); }
          else { const [rad, at = "50% 50%"] = c[2].split(/\s+at\s+/), [ax, ay = ax] = at.trim().split(/\s+/), R = len(rad, Math.hypot(r.width, r.height) / Math.SQRT2) * 0.95, x = r.left + len(ax, r.width), y = r.top + len(ay, r.height); cut(x - R, y - R, x + R, y + R); }
        }
      }
      if (op < 0.15) { bad.add(letters.length ? "a letter is missing" : "not all there"); continue; }
      for (const w of n.data.matchAll(/\S+/g)) {
        const g = document.createRange(); g.setStart(n, w.index); g.setEnd(n, w.index + w[0].length);
        const r = g.getBoundingClientRect(); if (r.width < 1) continue;
        const sx = Math.hypot(m.a, m.b), sy = Math.hypot(m.c, m.d), px = parseFloat(cs(el).fontSize) * sy, cy = (r.top + r.bottom) / 2;
        const q = { l: r.left, r: r.right, t: cy - 0.35 * px, b: cy + 0.35 * px, cx: (r.left + r.right) / 2, cy, el, turn: Math.atan2(m.b, m.a), px, line: el.offsetTop };
        letters.push(q); size = Math.max(size, px);
        if (q.r > 0 && q.l < W && q.b > 0 && q.t < H && q.r > box[0] && q.l < box[2] && q.b > box[1] && q.t < box[3]) shown = true;
        if (op < 0.95) bad.add("a letter is half transparent");
        if (blur > 1) bad.add("blurred");
        if (q.l < -2 || q.r > W + 2 || q.t < -2 || q.b > H + 2) bad.add("cut by the frame");
        const tol = 0.04 * px;
        if (q.l < box[0] - tol || q.r > box[2] + tol || q.t < box[1] - tol || q.b > box[3] + tol) bad.add("cut by a mask");
        if (sy < 1e-3 || !near(sx / sy, 1, 0.05) || Math.abs((m.a * m.c + m.b * m.d) / (sx * sy)) > Math.sin(Math.PI / 12)) bad.add("stretched or squashed");
        const stack = document.elementsFromPoint(q.cx, cy);
        for (const e of stack.slice(0, Math.max(0, stack.findIndex((e) => u.contains(e))))) {
          if (e.closest("[data-over-ok]")) continue;
          const s = cs(e), c = (e instanceof SVGGeometryElement ? s.fill : s.backgroundColor).match(/[\d.]+/g);
          if (c && (c.length < 4 || +c[3] > 0.5) && parseFloat(s.opacity) > 0.5) { bad.add("something lies over it"); break; }
        }
      }
    }
    const line = named(u.closest("[id]") ? "#" + u.closest("[id]").id : u.tagName.toLowerCase(), u.textContent.replace(/\s+/g, " ").trim());
    if (shown) judge(line, letters, bad, size);
  }
  for (const line of window.__kWritten()) {
    const bad = new Set(), seen = line.letters.filter((q) => q.r > 0 && q.l < W && q.b > 0 && q.t < H);
    if (line.op < 0.15 || !seen.length) continue;
    if (line.op < 0.95) bad.add("half transparent");
    if (line.blur > 1) bad.add("blurred");
    if (line.cut) bad.add("cut by a mask");
    if (line.over > 0.1) bad.add("something lies over it");
    for (const q of line.letters) {
      if (q.l < -2 || q.r > W + 2 || q.t < -2 || q.b > H + 2) bad.add("cut by the frame");
      if (!near(q.sx / q.sy, 1, 0.05) || q.skew > Math.sin(Math.PI / 12)) bad.add("stretched or squashed");
    }
    judge(named(line.where, line.text), line.letters, bad, Math.max(...line.letters.map((q) => q.px)));
  }
  return out;

  // a line is known by its words and its place, not by its node: some films write their nodes again at each frame.
  // Its number is given before anything is left out: a copy that appears must not take the number of another
  function named(where, whole) {
    const text = whole.slice(0, 40);
    return { where, text, id: `${where} ${text} ${(twins[where + text] = (twins[where + text] || 0) + 1)}` };
  }
  function judge({ where, text, id }, letters, bad, size) {
    // the letters of one laid-out line stay on one line, whatever the angle of the whole (the words of one element never part: it wraps)
    const a = letters[0], rows = new Map();
    for (const q of letters) {
      if (Math.abs(q.turn - a.turn) > 0.035) bad.add("letters off their line");
      const y = -q.cx * Math.sin(a.turn) + q.cy * Math.cos(a.turn), p = rows.get(q.line);
      if (p == null) rows.set(q.line, { y, el: q.el }); else if (!(q.el && q.el === p.el) && !near(p.y, y, 0.04 * q.px)) bad.add("letters off their line");
    }
    const cx = letters.reduce((s, q) => s + q.cx, 0) / letters.length, before = last.get(id);
    last.set(id, cx);
    if (before != null && Math.abs(cx - before) / step > 0.45 * W) bad.add("too fast to read");
    out.push({ id, text, where, size, bad: [...bad] });
  }
};

const bare = (s) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** The rows of `## Words` in a shot list: the line, its words, its times. */
export function planned(shots) {
  const [head, , ...rows] = ((shots.match(/^##\s+Words\b.*\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/im) || [])[1] || "").split("\n").filter((l) => l.trim().startsWith("|")).map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
  const at = (name) => (head || []).findIndex((h) => h.toLowerCase() === name), time = (c) => parseFloat((c || "").replace(",", "."));
  return rows.map((r) => ({ line: (r[at("line")] || "").replace(/[*`]/g, ""), in: time(r[at("in")]), out: time(r[at("out")]) }))
    .map((r) => ({ ...r, words: r.line.split(/\s+/).filter(bare) })).filter((r) => r.words.length && r.in < r.out);
}

/** Everything that is written on the screen now, in the order of the page, and what the drawn words say they are. */
const written = ({ W, H }) => {
  const seen = (e, r) => {
    if (!(r.width > 0 && r.right > 0 && r.left < W && r.bottom > 0 && r.top < H)) return false;
    let op = 1;
    for (; e && e !== document.documentElement; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === "none" || s.visibility === "hidden") return false; op *= parseFloat(s.opacity); }
    return op >= 0.15;
  };
  const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), box = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!/\S/.test(n.data) || n.parentElement.closest("script,style,template")) continue;
    box.selectNodeContents(n);
    if (seen(n.parentElement, box.getBoundingClientRect())) out.push(n.data);
  }
  for (const e of document.querySelectorAll("[aria-label]")) if (seen(e, e.getBoundingClientRect())) out.push(e.getAttribute("aria-label"));
  for (const l of window.__kWritten()) if (l.op >= 0.15) out.push(l.text);
  return out.join("");
};

async function main() {
  const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : Number(args[i + 1]); };
  const dir = resolve(args.find((a, i) => !a.startsWith("--") && !(i && /^--(step|hold|size)$/.test(args[i - 1]))) || "");
  if (!existsSync(join(dir, "index.html"))) { console.error("usage: node scripts/words.mjs <project> [--step 0.1] [--hold 0.3] [--size 0.06] [--json]"); process.exit(2); }
  const step = opt("--step", 0.1), hold = opt("--hold", 0.3), film = await open(dir), { width: W, height: H } = film.size, lines = new Map();
  const plan = planned(shotList(dir)).map((r) => ({ ...r, left: new Set(r.words) }));
  let samples = 0;
  try {
    for (let t = 0; t < film.duration - 1e-6; t += step) {
      await film.seek(+t.toFixed(3));
      for (const u of await film.page.evaluate(sample, { W, H, step })) {
        const l = lines.get(u.id) || lines.set(u.id, { ...u, samples: [] }).get(u.id);
        l.size = Math.max(l.size, u.size); l.samples.push([+t.toFixed(2), u.bad]);
      }
      const due = plan.filter((r) => r.left.size && t > r.in - 1e-6 && t < r.out + 1e-6);
      if (due.length) { const now = bare(await film.page.evaluate(written, { W, H })); for (const r of due) for (const w of r.left) if (now.includes(bare(w))) r.left.delete(w); }
    }
    samples = await film.page.evaluate(() => +document.querySelector('[data-motion-blur="on"]')?.getAttribute("data-motion-blur-samples"));
  } finally { await film.close(); }
  // a figure shown under --hold is a step of a counter
  const all = [...lines.values()].filter((l) => l.size >= opt("--size", 0.06) * Math.min(W, H) && !(/\d/.test(l.text) && l.samples.length * step < hold - 1e-6)).map(({ text, where, size, samples }) => ({ text, where, size: Math.round(size), from: samples[0][0], ...portrait(samples, step) }));
  // a word said several times in one place (rows, a refrain, a belt) needs one portrait, not one per copy
  const large = [...all.reduce((m, l) => { const k = `${l.where} ${l.text}`, o = m.get(k); return m.set(k, !o || l.best > o.best ? { ...l, copies: (o?.copies || 0) + 1 } : { ...o, copies: o.copies + 1 }); }, new Map()).values()];
  const fail = large.filter((l) => l.best < hold - 1e-6), stripes = samples > 0 && samples < 32 && large.length > 0;
  const missing = plan.filter((r) => r.left.size).map((r) => ({ line: r.line, in: r.in, out: r.out, words: [...r.left].map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")) }));
  if (args.includes("--json")) console.log(JSON.stringify({ step, hold, stripes, missing, lines: large }, null, 1));
  else {
    for (const l of large) console.log(`${l.best < hold - 1e-6 ? "FAIL" : "  ok"}  ${l.best.toFixed(1)} s${l.at == null ? "         " : ` at ${l.at.toFixed(1).padStart(5)}`}  "${l.text}"${l.copies > 1 ? ` x${l.copies}` : ""}  ${l.where}${l.best < hold - 1e-6 ? `  ${l.faults.slice(0, 3).join(", ")}` : ""}`);
    if (!large.length) console.log("words: NOTHING CHECKED, no large text in the film. Letters drawn as paths are not read here: look at them (sheet.sh, 10 frames a second)");
    else console.log(fail.length ? `words: ${fail.length} of ${large.length} large lines are never seen intact for ${hold} s` : `words: ok (${large.length} large lines, each seen intact for ${hold} s)`);
  }
  if (!args.includes("--json")) for (const m of missing) console.log(`FAIL  "${m.line}" ${m.in}-${m.out} s in the plan: "${m.words.join('", "')}" never on the screen. Drawn, filmed or made of particles: write it in the aria-label of what shows it`);
  if (stripes && !args.includes("--json")) console.log(`words: data-motion-blur-samples="${samples}" draws stripes in large letters at speed: remove it, the renderer sizes it to the smear`);
  if (film.errors.length) console.log(`page errors (the film may not be what renders): ${[...new Set(film.errors)].slice(0, 3).join(" | ")}`);
  process.exit(fail.length || missing.length || stripes || !large.length || film.errors.length ? 1 : 0);
}

if (process.argv[1]?.endsWith("words.mjs")) await main(); // not import.meta.url: the skill may be reached through a link
