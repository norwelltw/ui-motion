#!/usr/bin/env node
// Real things for a film: free photographs (CC0 or public domain) of an object, cut out of their ground, with their source written down.
//
//   node scripts/things.mjs find "old telephone" [more words…] [--to things]   → things/old-telephone.jpg, a numbered sheet to look at
//   node scripts/things.mjs get things/old-telephone.json 7 assets/things/phone.png   → downloaded, cut out, credited in CREDITS.md beside it
//   node scripts/things.mjs get things/oak-planks.json 3 assets/things/oak.jpg        → .jpg: the whole photograph, not cut: a matter for kit/stage.js
//   node scripts/things.mjs cut photo.jpg out.png [--reach 5] [--shade 34] [--vivid 12] [--fill] [--around "x,y x,y …"]   → the same cut on a picture you were given
//
// Sources, without a key: Openverse (StockSnap, Rawpixel, Flickr… ten searches a day), Wikimedia Commons, the Met, the Cleveland Museum of Art.
// Only the words searched for are sent.
// The cut needs a plain ground: the sheet says which pictures have one. --reach: how far from the ground's colour is still ground. --shade: how dark a shadow of it
// may be (lower it when a grey thing on white is eaten). --fill: what the outline encloses is kept: a white dial, a silver pot, and also
// the ground seen through a handle. --around: an outline you draw, in pixels of the picture `get` or `cut` wrote (its size is printed). What is outside
// goes; with --reach 0 the outline alone decides, for chrome or a ground that is not plain. A person or a hand: npx hyperframes remove-background.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { busy, silhouette } from "./lib/cutout.mjs";

const AGENT = { "user-agent": "ui-motion-skill/3.0" }, PLAIN = 4, SCENE = 9, CELL = 300, BIG = { maxBuffer: 1 << 30 };
const die = (m) => { console.error(`things.mjs: ${m}`); process.exit(2); };
const json = async (url, tries = 3) => {
  const r = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(25000) }), d = r.ok ? await r.json() : null, why = `${r.status} ${d?.error?.info || ""}`;
  if (d && !d.error) return d;
  if (tries > 1 && /^503|too busy/.test(why)) { await new Promise((go) => setTimeout(go, 1500)); return json(url, tries - 1); }
  throw new Error(`${why} from ${new URL(url).host}`);
};

/** The pixels of a picture, `max` px at most on its long side. */
function pixels(input, max = 2000) {
  const w = `trunc(iw*min(1\\,${max}/max(iw\\,ih))/2)*2`, h = `trunc(ih*min(1\\,${max}/max(iw\\,ih))/2)*2`;
  const ppm = execFileSync("ffmpeg", ["-v", "fatal", "-i", "-", "-frames:v", "1", "-vf", `scale=w='${w}':h='${h}':flags=area,format=rgb24`, "-c:v", "ppm", "-f", "image2pipe", "-"], { input, ...BIG });
  const [, W, H] = ppm.subarray(0, 40).toString("latin1").match(/^P6\s+(\d+)\s+(\d+)\s+255\s/), n = W * H, from = ppm.length - n * 3, rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) { rgba[i * 4] = ppm[from + i * 3]; rgba[i * 4 + 1] = ppm[from + i * 3 + 1]; rgba[i * 4 + 2] = ppm[from + i * 3 + 2]; rgba[i * 4 + 3] = 255; }
  return { rgba, w: +W, h: +H };
}
const save = (rgba, w, h, out) => execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${w}x${h}`, "-i", "-", "-frames:v", "1", ...(out.endsWith(".png") ? [] : ["-q:v", "3"]), out], { input: rgba, ...BIG });
async function download(url) {
  if (!url.startsWith("https://")) throw new Error(`not an https address: ${url}`);
  const r = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(90000) }), type = r.headers.get("content-type") || "";
  if (!r.ok || !type.startsWith("image/")) throw new Error(`${r.status} ${type || "no type"} from ${new URL(url).host}`);
  const b = Buffer.from(await r.arrayBuffer()); if (b.length > 60e6) throw new Error("larger than 60 MB");
  return b;
}

const FLAT = /paint|print|draw|manuscript|photograph|book|poster|album|lithograph|etching|on paper|on canvas/i; // a picture of a thing is not a thing
/* Each source: words → [{ title, by, from, page, licence, small, large }]. */
const SOURCES = {
  openverse: async (q) => (await json(`https://api.openverse.org/v1/images/?q=${q}&license=cc0,pdm&category=photograph&size=large&page_size=20`)).results
    .map((r) => ({ title: r.title, by: r.creator, from: r.source, page: r.foreign_landing_url, licence: r.license === "cc0" ? "CC0 1.0" : "public domain", small: r.url, large: r.url })),
  wikimedia: async (q) => Object.values((await json(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${q}%20haswbstatement%3AP275%3DQ6938433%20filetype%3Abitmap&prop=imageinfo&iiprop=url%7Cextmetadata&iiurlwidth=1920`)).query?.pages || {})
    .map(({ title, imageinfo: [i] }) => ({ title: title.replace(/^File:|\.\w+$/g, ""), by: i.extmetadata.Artist?.value.replace(/<[^>]*>/g, "").trim(), from: "Wikimedia Commons", page: i.descriptionurl, licence: "CC0 1.0", small: i.thumburl, large: i.thumburl })),
  cleveland: async (q) => (await json(`https://openaccess-api.clevelandart.org/api/artworks/?title=${q}&cc0=1&has_image=1&limit=30&fields=title,type,technique,creators,images,url,share_license_status`)).data
    .filter((a) => a.share_license_status === "CC0" && a.images?.web && !FLAT.test(`${a.type} ${a.technique}`)).slice(0, 10).map((a) => ({ title: a.title, by: a.creators?.[0]?.description, from: "Cleveland Museum of Art", page: a.url, licence: "CC0 1.0", small: a.images.web.url, large: (a.images.print || a.images.web).url })),
  met: async (q) => { const ids = (await json(`https://collectionapi.metmuseum.org/public/collection/v1.1/search?title=true&q=${q}&hasImages=true&isPublicDomain=true`)).objectIDs || [];
    const all = await Promise.allSettled(ids.slice(0, 20).map((id) => json(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`)));
    return all.flatMap(({ value: o }) => (o?.isPublicDomain && o.primaryImage && !FLAT.test(`${o.classification} ${o.medium}`) ? [{ title: o.title, by: o.artistDisplayName, from: "The Metropolitan Museum of Art", page: o.objectURL, licence: "CC0 1.0", small: o.primaryImageSmall, large: o.primaryImage }] : [])).slice(0, 10); },
};

/* Digits drawn on the sheet: 3 × 5 dots each, because not every ffmpeg can write text. */
const DIGITS = "75557 26227 71747 71717 55711 74717 74757 71111 75757 75717".split(" ").map((d) => [...d].map(Number));

async function find(words, to) {
  const q = encodeURIComponent(words), got = await Promise.allSettled(Object.values(SOURCES).map((f) => f(q)));
  got.forEach((r, i) => r.status === "rejected" && console.error(`  ${Object.keys(SOURCES)[i]}: ${/^429/.test(r.reason.message) ? "no more searches allowed for now" : r.reason.message}`));
  const seen = await Promise.allSettled(got.flatMap((r) => r.value || []).map(async (t) => { const p = pixels(await download(t.small), CELL - 8); return { ...t, ...p, busy: busy(p.rgba, p.w, p.h) }; }));
  const list = seen.flatMap((r) => r.value || []).sort((a, b) => a.busy - b.busy);
  if (got.every((r) => r.status === "rejected")) die("no collection answered: check the connection, or try again in an hour");
  if (!list.length) die(`nothing free found for "${words}". Try the plain English name of one object ("chair", "key"), or a shorter one`);
  const cols = 6, W = cols * CELL, H = Math.ceil(list.length / cols) * CELL, sheet = new Uint8ClampedArray(W * H * 4).fill(255);
  list.forEach((t, k) => {
    const x0 = (k % cols) * CELL + 4, y0 = Math.floor(k / cols) * CELL + 4;
    for (let y = 0; y < t.h; y++) sheet.set(t.rgba.subarray(y * t.w * 4, (y + 1) * t.w * 4), ((y0 + y) * W + x0) * 4);
    [...String(k + 1)].forEach((d, n) => { for (let y = 0; y < 42; y++) for (let x = 0; x < 30; x++) { const cx = Math.floor(x / 6) - 1, cy = Math.floor(y / 6) - 1, on = cx >= 0 && cx < 3 && cy >= 0 && cy < 5 && (DIGITS[d][cy] >> (2 - cx)) & 1, i = ((y0 + y) * W + x0 + n * 24 + x) * 4; sheet[i] = on ? 0 : 255; sheet[i + 1] = on ? 0 : 230; sheet[i + 2] = 0; } });
  });
  mkdirSync(to, { recursive: true }); const name = join(to, words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-"));
  save(sheet, W, H, `${name}.jpg`); writeFileSync(`${name}.json`, JSON.stringify(list.map(({ rgba, w, h, ...t }) => ({ ...t, busy: +t.busy.toFixed(1) })), null, 1));
  list.forEach((t, k) => console.log(`${String(k + 1).padStart(3)}  ${t.busy < PLAIN ? "plain ground" : t.busy < SCENE ? "uneven     " : "a scene    "}  ${(t.title || "untitled").slice(0, 60)}  (${t.from}, ${t.licence})`));
  const quoted = `'${`${name}.json`.replaceAll("'", "'\\''")}'`;  // to be copied into a shell
  console.log(`\nLook at ${name}.jpg, then: node scripts/things.mjs get ${quoted} <number> assets/things/<name>.png`);
}

/** The whole photograph, for a matter: the wood of a table, linen, kraft paper. */
function keep(input, out) {
  const { rgba, w, h } = pixels(input, 3000);
  mkdirSync(dirname(out), { recursive: true }); save(rgba, w, h, out);
  console.log(`${out}: ${w} × ${h}, the whole photograph`);
}

function cut(input, out, o) {
  const { rgba, w, h } = pixels(input), rim = busy(rgba, w, h), alpha = silhouette(rgba, w, h, o), kept = alpha.reduce((s, v) => s + v, 0) / 2.55 / alpha.length;
  for (let i = 0; i < alpha.length; i++) rgba[i * 4 + 3] = alpha[i];
  mkdirSync(dirname(out), { recursive: true }); save(rgba, w, h, out);
  console.log(`${out}: ${w} × ${h}, ${kept.toFixed(0)} % kept`);
  if ((rim > SCENE && !o.around) || kept < 2 || kept > 92) console.log("  this ground is not plain: the cut is probably wrong. Choose another picture, or draw its outline: --reach 0 --around \"x,y x,y …\".");
  else console.log("  look at it on a strong colour before using it. Silver, glass or a white face eaten: --fill, or --shade 10. Some ground left: --reach 8");
}

const args = process.argv.slice(2), flag = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const fill = args.includes("--fill") && args.splice(args.indexOf("--fill"), 1), opts = { holes: !fill }, to = flag("to") || "things";
for (const k of ["reach", "shade", "vivid"]) { const v = flag(k); if (v !== undefined) { if (!(+v >= 0)) die(`--${k} wants a number`); opts[k] = +v; } }
const outline = flag("around");
if (outline !== undefined) { opts.around = outline.trim().split(/\s+/).map((p) => p.split(",").map(Number)); if (opts.around.length < 3 || opts.around.some((p) => p.length !== 2 || !p.every(Number.isFinite))) die('--around wants three points or more: "120,40 600,52 610,800"'); }
const [verb, ...rest] = args;
if (verb === "find" && rest.length) await find(rest.join(" "), to);
else if (verb === "get" && rest.length === 3) {
  const [from, k, out] = rest; if (!existsSync(from)) die(`no ${from}: run find first`);
  const t = JSON.parse(readFileSync(from, "utf8"))[k - 1]; if (!t) die(`no picture ${k} in ${from}`);
  (/\.jpe?g$/i.test(out) ? keep : cut)(await download(t.large).catch((e) => die(`could not download it: ${e.message}`)), out, opts);
  const credits = join(dirname(out), "CREDITS.md"), line = `- \`${basename(out)}\`: "${(t.title || "untitled").replace(/\s+/g, " ")}"${t.by ? `, ${t.by.replace(/\s+/g, " ")}` : ""}, ${t.from}, ${t.licence}, ${t.page}\n`;
  if (!existsSync(credits)) appendFileSync(credits, "# Pictures used in this film\n\n");
  if (!readFileSync(credits, "utf8").includes(line)) appendFileSync(credits, line);
} else if (verb === "cut" && rest.length === 2) { if (!existsSync(rest[0])) die(`no ${rest[0]}`); cut(readFileSync(rest[0]), rest[1], opts); }
else die("usage: find \"<object>\" | get <list.json> <number> <out.png, or out.jpg for the whole photograph> | cut <photo> <out.png>");
