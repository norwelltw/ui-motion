#!/usr/bin/env node
// Proves that a film shows only the figures it was given, and that its charts are drawn to scale.
//
//   node scripts/facts.mjs <project> <facts.md> [--step 0.1] [--hold 0.3] [--json]
//
// facts.md: any text that holds every figure the film may show (the client's own lines, copied). Nothing else in it:
// a duration or a frame size left there would be allowed on screen too. What a drawn screen or street needs to look
// real (the time, the neighbour's level, the number of a tram) goes on a line `Drawn: 9:41, 81 dB, 28`: allowed, and listed.
// What the film works out itself (a route measured on its own map) goes on `Computed: 7 min, +3 min (the drawn town)`: same.
// A counter slow enough to be read on the way gives its two ends: `Computed: 0 to 10 min (the clock)`.
//
//   invented   a figure that rests on screen and is not in facts.md, in digits or in words ("doubled", "three times")
//              also a figure given with another unit, sign or currency: €412B for €412M, -12 % for 12 %
//   unit       a given figure shown without its unit, or with one facts.md does not write (a warning: it may be beside it)
//   missing    a figure of facts.md that never rests on screen (a warning: leaving one out can be a choice)
//   scale      bars or areas whose drawn sizes do not follow their values. Mark the group and its marks in the HTML:
//                <div data-chart="height">  <i data-value="412"></i> <i data-value="356"></i> </div>
//              data-chart: height, width, or area (a disc, a square). Measured when every mark has stopped moving.
//              A chart drawn on a canvas says its sizes itself, at each frame, in pixels (area: the diameter or the side):
//                canvas.dataset.charts = JSON.stringify([{ name: "parcels", by: "height", marks: [{ value: 412, size: h1 }, { value: 356, size: h2 }] }])
//
// A figure counts as resting when it stays the same --hold seconds: the values a counter runs through are not judged.
// Same figure, other writing: 96,000 = 96 000 = 96k, 14.2 % = 14,2 %. Reads the page's text (SVG text included)
// and what a canvas writes (stage.js and units.js say theirs in data-says); figures in an image, a video, or drawn as
// paths are not seen: check those by eye. Exit code 1 when something fails.
import { readFileSync } from "node:fs";
import { open } from "./lib/page.mjs";

const SCALE = { k: 1e3, M: 1e6, B: 1e9 }, FALLS = /(?:down|fell|falls?|dropp?e?d?|lost|loss|lower|decreas\w*|baiss\w*|recul\w*|chut\w*|pertes?|moins)\W+(?:\w+\W+){0,2}$/i;
const UNIT = /^\s?(?:(k|thousand|mille)|(M|mio|millions?)|(bn|B|Mds?|billions?|milliards?)|(%|per ?cent|pour cent))(?![\p{L}\d])/iu;

/** Every figure of a text: the values it can stand for, the likely one first ("96,000" is 96000, or 96.0), its unit
 *  (k, M, B, % or none), its currency, and its sign (minus: "-", or "maybe" after a word like "down"; plus). */
export function figures(text) {
  const out = [];
  text = text.replace(/[\w-]+\.(?:mp[34]|m4a|wav|mov|webm|png|jpe?g|svg)\b/gi, (name) => " ".repeat(name.length)); // yard.mp4 is not a 4
  for (const m of text.matchAll(/(?<![\w#])(\d+(?:[ \u00a0\u2009\u202f]\d{3}(?!\d)|[.,'\u2019]\d+)*)(\s?(?:[kK]|bn|[MB])\b)?|(?<=[A-Za-z€$£])\d+(?:[.,]\d+)*/g)) {
    const raw = m[1] ?? m[0], values = new Set(), before = text.slice(0, m.index), after = text.slice(m.index + raw.length);
    const plain = raw.replace(/[ \u00a0\u2009\u202f'\u2019]/g, "");
    if (/^[1-9]\d{0,2}([.,]\d{3})+$/.test(plain)) values.add(+plain.replace(/[.,]/g, ""));
    const last = Math.max(plain.lastIndexOf("."), plain.lastIndexOf(","));
    values.add(last < 0 ? +plain : +(plain.slice(0, last).replace(/[.,]/g, "") + "." + plain.slice(last + 1)));
    const cur = (before.match(/([€$£])\s?$/) || after.match(/^\s?(?:\p{L}{1,2}\s?)?([€$£])/u) || [])[1];
    const u = after.match(UNIT), unit = !u || (/^\s?m$/.test(u[0]) && !cur) ? "" : u[1] ? "k" : u[2] ? "M" : u[3] ? "B" : "%"; // "12 m" is a length, "€12m" is millions
    const sign = (before.match(/(?:^|[^\p{L}\d.,)%])(?:([-−+])|(−\s))[€$£]?$/u) || []).slice(1).find(Boolean)?.trim();
    out.push({ raw: ((sign || "") + m[0]).trim(), values: [...values], unit, cur, plus: sign === "+", minus: sign && sign !== "+" ? "-" : FALLS.test(before) ? "maybe" : "" });
  }
  return out;
}

const WORDS = /\b(doubl(?:e|ed|es|ing)|tripl(?:e|ed|es|ing)|twice|halv(?:e|ed|es|ing)|half|(?:two|three|four|five|ten) (?:times|in|out of)|doubl[ée]e?s?|tripl[ée]e?s?|moiti[ée]|(?:deux|trois|quatre|cinq|dix) (?:fois|sur))\b/gi;
const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
/* "same" figure; "loose": the same number, but one side has no unit, or it reads as 96.0 where the other says 96,000 */
function match(f, g) {
  if ((f.minus === "-" && !g.minus) || (f.plus && g.minus) || (f.cur && g.cur && f.cur !== g.cur)) return "";
  const pct = (x) => x.unit === "%", size = (x) => x.values[0] * (SCALE[x.unit] || 1);
  if (pct(f) === pct(g) && near(size(f), size(g))) return "same";
  if (f.unit && g.unit && f.unit !== g.unit) return "";
  return f.values.some((v) => g.values.some((w) => near(v, w))) ? "loose" : "";
}
export const given = (f, facts) => facts.some((g) => match(f, g));
export const loose = (f, facts) => given(f, facts) && !facts.some((g) => match(f, g) === "same");
/** The counters of a text, by their two ends: "0 to 10 min", "€0 to €412M". */
export const ranges = (text) => [...text.matchAll(/([^\s(,;:]*\d[^\s,;]*)\s+(?:to|à)\s+([^\s,;]*\d[^\s,;]*(?:\s?[%\p{L}]+)?)/gu)].map(([, a, b]) => [figures(a)[0], figures(b)[0]]);
export const within = (f, [a, b]) => {
  const size = (x) => x.values[0] * (SCALE[x.unit] || 1);
  return !f.minus && f.cur === b.cur && (f.unit === "%") === (b.unit === "%") && size(f) >= size(a) && size(f) <= size(b);
};

/* In the page: the text of every visible block, and the drawn size of every marked chart. */
function read() {
  const shown = (el) => { let o = 1; for (let n = el; n instanceof Element; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === "none" || s.visibility === "hidden") return 0; o *= +s.opacity; } return o; };
  const inFrame = (r) => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
  const inline = (el) => /^(inline|contents)/.test(getComputedStyle(el).display) || el instanceof SVGTSpanElement;
  const blocks = new Set(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    let el = walk.currentNode.parentElement;
    if (!walk.currentNode.textContent.trim() || el.closest("script,style,template,noscript")) continue;
    while (inline(el) && el.parentElement !== document.body) el = el.parentElement; // letters and words cut in spans read as one text
    blocks.add(el);
  }
  const texts = [];
  for (const el of blocks) {
    const spans = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) if (shown(w.currentNode.parentElement) > 0.35) {
      const range = document.createRange();
      range.selectNodeContents(w.currentNode);
      if (inFrame(range.getBoundingClientRect())) spans.push(w.currentNode.textContent);
    }
    const text = spans.join("").replace(/\s+/g, " ").trim();
    if (text) texts.push(text);
  }
  for (const c of document.querySelectorAll("canvas[data-says]")) if (shown(c) > 0.35) texts.push(...c.dataset.says.split("\n").filter(Boolean)); // stage.js and units.js say what they write
  texts.push(...window.__kWritten().filter((l) => l.op > 0.35 && l.letters.some((q) => inFrame({ left: q.l, right: q.r, top: q.t, bottom: q.b, width: q.r - q.l, height: q.b - q.t }))).map((l) => l.text));
  const charts = [...document.querySelectorAll("[data-chart]")].map((c, i) => ({
    name: c.id ? `#${c.id}` : `chart ${i + 1}`, by: c.dataset.chart,
    marks: [...c.querySelectorAll("[data-value]")].map((m) => { const r = m.getBoundingClientRect(); return { value: +m.dataset.value, w: r.width, h: r.height, on: shown(m) > 0.5 && inFrame(r) }; }),
  }));
  for (const c of document.querySelectorAll("canvas[data-charts]")) if (shown(c) > 0.5) {
    charts.push(...JSON.parse(c.dataset.charts || "[]").map((d, i) => ({ name: d.name || `drawn chart ${i + 1}`, by: d.by, marks: d.marks.map((m) => ({ value: +m.value, w: m.size, h: m.size, on: m.size > 0 })) })));
  }
  return { texts, charts };
}

async function main() {
  const [project, brief, ...rest] = process.argv.slice(2);
  const opt = (name, d) => { const i = rest.indexOf(`--${name}`); return i < 0 ? d : +rest[i + 1]; };
  if (!project || !brief) { console.error("usage: node scripts/facts.mjs <project> <facts.md> [--step 0.1] [--hold 0.3] [--json]"); process.exit(2); }
  const step = opt("step", 0.1), hold = opt("hold", 0.3), source = readFileSync(brief, "utf8");
  const line = (word) => new RegExp(`^\\W*${word}\\b[^:\\n]*:.*$`, "gim"), DRAWN = line("drawn"), COMPUTED = line("computed");
  const own = (re) => figures((source.match(re) || []).join("\n")), facts = figures(source.replace(DRAWN, "").replace(COMPUTED, "")), props = own(DRAWN), sums = own(COMPUTED), counts = ranges((source.match(COMPUTED) || []).join("\n"));
  const film = await open(project), runs = new Map(), charts = new Map();
  const seen = [];
  const close = (key, r) => { if (r.to - r.from >= hold - 1e-6) seen.push({ key, ...r }); };
  const last = new Map();
  try {
    for (let t = 0; t < film.duration; t += step) {
      await film.seek(t);
      const { texts, charts: cs } = await film.page.evaluate(read);
      const now = new Set();
      for (const text of texts) {
        const all = [...figures(text), ...[...text.matchAll(WORDS)].filter((m) => !source.toLowerCase().includes(m[0].toLowerCase())).map((m) => ({ raw: m[0], word: true, values: [] }))];
        for (const f of all) {
          const key = `${f.raw}|${text}`;
          now.add(key);
          runs.has(key) ? (runs.get(key).to = t) : runs.set(key, { from: t, to: t, f, text });
        }
      }
      for (const [key, r] of runs) if (!now.has(key)) { close(key, r); runs.delete(key); }
      for (const c of cs) {
        if (c.marks.length < 2 || !c.marks.every((m) => m.on)) continue;
        const size = c.marks.map((m) => (c.by === "width" ? m.w : c.by === "area" ? m.w * m.h : m.h));
        const before = last.get(c.name);
        last.set(c.name, size);
        if (!before || !size.every((s, i) => Math.abs(s - before[i]) < 0.5)) continue;
        const top = c.marks.reduce((a, m, i) => (m.value > c.marks[a].value ? i : a), 0);
        const off = c.marks.map((m, i) => ({ value: m.value, drawn: (size[i] / size[top]) * c.marks[top].value })).filter((m) => Math.abs(m.drawn - m.value) > 0.02 * c.marks[top].value);
        charts.set(c.name, { t, by: c.by, off });
      }
    }
    for (const [key, r] of runs) close(key, r);
  } finally { await film.close(); }

  const from = (list) => (s) => !s.f.word && !given(s.f, facts) && given(s.f, list), prop = from(props), sum = (s) => !prop(s) && !s.f.word && !given(s.f, facts) && (given(s.f, sums) || counts.some((c) => within(s.f, c)));
  const names = (is) => [...new Set(seen.filter(is).map((s) => s.f.raw))], made = names(prop), worked = names(sum);
  const invented = seen.filter((s) => s.f.word || (!given(s.f, facts) && !prop(s) && !sum(s)));
  const missing = facts.filter((g) => !seen.some((s) => !s.f.word && given(s.f, [g])));
  const drawn = [...charts].filter(([, c]) => c.off.length);
  const vague = seen.filter((s) => !s.f.word && loose(s.f, facts));
  const errors = [...new Set(film.errors)], blind = !seen.length && !charts.size;
  const ok = !invented.length && !drawn.length && !errors.length && !blind;
  if (rest.includes("--json")) console.log(JSON.stringify({ ok, errors, invented: invented.map(({ f, text, from, to }) => ({ figure: f.raw, text, from, to })), drawn: made, computed: worked, unit: vague.map(({ f, text }) => ({ figure: f.raw, text })), missing: missing.map((f) => f.raw), charts: Object.fromEntries(charts) }, null, 2));
  else {
    const s = (t) => `${t.toFixed(1)} s`;
    for (const i of invented) console.log(`invented  ${i.f.raw}  in "${i.text}"  ${s(i.from)}-${s(i.to)}${i.f.word ? "  (a comparison in words: only if facts.md says it)" : ""}`);
    if (made.length) console.log(`drawn     ${made.join(", ")}  made up for the picture (Drawn: in facts.md): say so to whoever ordered the film`);
    if (worked.length) console.log(`computed  ${worked.join(", ")}  worked out by the film (Computed: in facts.md): say from what, and have it approved`);
    for (const [name, c] of drawn) console.log(`scale     ${name} by ${c.by} at ${s(c.t)}: ${c.off.map((m) => `${m.value} is drawn as ${m.drawn.toFixed(1)}`).join(", ")}`);
    for (const i of vague) console.log(`unit      ${i.f.raw}  in "${i.text}": facts.md writes this figure with another unit or none; is its unit in the same shot?`);
    for (const f of missing) console.log(`missing   ${f.raw}  never rests on screen`);
    if (errors.length) console.log(`page errors (the film may not be what renders): ${errors.slice(0, 3).join(" | ")}`);
    if (blind) console.log("NOTHING CHECKED, no figure rests in the film's text. Figures in an image or drawn as paths are not read here: look at them");
    console.log(`${ok ? "ok" : "FAIL"}  ${new Set(seen.filter((x) => !x.f.word).map((x) => x.f.raw)).size} figures shown, ${facts.length} given, ${charts.size} chart(s) measured`);
  }
  process.exitCode = ok ? 0 : 1;
}
if (process.argv[1]?.endsWith("facts.mjs")) await main();
