// node render.mjs stills <passes> <t> [t …]            → trial/t<t>.png (1920×1080)
// node render.mjs film <fps> <passes> <res> <out.mp4>    → the whole film, 3 pages sharing one browser
// node render.mjs cues <out.json>                        → flap and turn times for sound.py
// node render.mjs check                                 → counts what the card draws, fails if a figure is off
import { chrome } from "../../skills/ui-motion/scripts/lib/page.mjs";
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join, resolve, extname, sep } from "node:path";
const dir = new URL(".", import.meta.url).pathname, [mode, ...args] = process.argv.slice(2);
const types = { ".html": "text/html", ".js": "text/javascript", ".ttf": "font/ttf" };
// serves this folder and nothing above it, to this computer's own address only
const root = resolve(dir), own = () => `127.0.0.1:${srv.address().port}`;
const srv = createServer(async (q, s) => { try { const p = decodeURIComponent(q.url.split("?")[0]), f = resolve(root, "." + (p === "/" ? "/index.html" : p));
  if (q.headers.host !== own() || !f.startsWith(root + sep)) throw new Error("not served"); const b = await readFile(f); s.writeHead(200, { "content-type": types[extname(p)] || "text/html" }); s.end(b); } catch { s.writeHead(404); s.end(); } });
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const browser = await chrome(dir, ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]);
const open = async (passes, res) => {
  const page = await browser.newPage(); await page.setViewport({ width: 1920, height: 1080 });
  page.on("pageerror", (e) => { console.error("page:", e.message); });
  page.on("console", (m) => { if (/error|warn/.test(m.type())) console.error("console:", m.text().slice(0, 1500)); });
  await page.goto(`http://127.0.0.1:${srv.address().port}/index.html?passes=${passes}&res=${res}${process.env.FILM_LANG ? "&lang=" + process.env.FILM_LANG : ""}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  return page;
};
const paint = (page, t, sh) => page.evaluate((t, sh) => window.__film.paint(t, sh), t, sh);
try {
  if (mode === "stills") {
    const [passes, ...ts] = args, page = await open(passes, 1); await mkdir(join(dir, "trial"), { recursive: true });
    for (const t of ts) { const a = Date.now(); await paint(page, +t); await page.screenshot({ path: join(dir, "trial", `t${(+t).toFixed(2).padStart(5, "0")}.png`) }); console.log("t", t, (Date.now() - a) / 1000, "s"); }
  } else if (mode === "film") {
    const [fps, passes, res, out] = args, n = Math.round(21.4 * fps), tmp = join(dir, "raw"); await mkdir(tmp, { recursive: true });
    const pages = []; for (let i = 0; i < 3; i++) pages.push(await open(passes, res));
    const a = Date.now(); let next = 0;
    await Promise.all(pages.map(async (page) => { while (next < n) { const f = next++; await paint(page, f / fps, 0.5 / fps); await page.screenshot({ path: join(tmp, `f${String(f).padStart(5, "0")}.jpg`), type: "jpeg", quality: 95, optimizeForSpeed: true }); if (f % 100 === 0) console.log(f, "/", n, ((Date.now() - a) / 1000) | 0, "s"); } }));
    execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", fps, "-i", join(tmp, "f%05d.jpg"), "-vf", `scale=${1920 * res}:${1080 * res}:flags=lanczos:in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p`, "-c:v", "libx264", "-crf", "19", "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-movflags", "+faststart", resolve(dir, out)]);
    await rm(tmp, { recursive: true, force: true }); console.log("done", (Date.now() - a) / 1000, "s");
  } else if (mode === "cues") {
    const page = await open(1, 0.25); await writeFile(args[0], JSON.stringify(await page.evaluate(() => window.__film.cues())));
  } else if (mode === "check") {
    const page = await open(1, 0.25), at = async (t) => page.evaluate((t) => window.__film.count(t), t);
    let bad = 0; const is = (name, got, want) => { console.log(got === want ? "ok  " : "FAIL", name, got, want === got ? "" : "expected " + want); if (got !== want) bad++; };
    const a = await at(7.0), b = await at(9.4), c = await at(13.7);
    is("seats", a.seats, 1600); is("flaps down before the last (84 %)", a.down, 1344); is("flaps down (91 %)", b.down, 1456); is("flaps up", b.up, 144);
    is("blue seats before 1 in 4", b.blue, 0); is("blue seats (1 in 4 of 1,456)", c.blue, 364);
    is("houses", b.houses, 200); is("points", b.points, 320000); is("lit points (seats sold)", b.lit, 291200); is("blue points", b.young, 72800);
    console.log("city box", JSON.stringify(b.city.map(Math.round))); console.log("friend groups", b.groups, "| whole-house camera", JSON.stringify({ elev: b.fill.elev, fov: b.fill.fov, box: b.fill.box.map(Math.round) }));
    process.exitCode = bad ? 1 : 0;
  }
} finally { await browser.close(); srv.close(); }
