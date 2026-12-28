// node render.mjs <lang> <out.mp4> [from to] [passes]: frames drawn one by one, piped to ffmpeg
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
const S = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, ""); // the ui-motion folder
const page_ = await import(pathToFileURL(S + "/skills/ui-motion/scripts/lib/page.mjs").href);
const dir = fileURLToPath(new URL(".", import.meta.url)).replace(/\/$/, "");
const [lang, out, from = "0", to = "900", passes = "16"] = process.argv.slice(2);
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
const segs = `${out}.parts`; mkdirSync(segs, { recursive: true });
const limit = (pr, ms, what) => { let t; return Promise.race([pr, new Promise((_, no) => { t = setTimeout(() => no(new Error("timeout " + what)), ms); })]).finally(() => clearTimeout(t)); };
let b, p;
async function start() {
  if (b) { const proc = b.process(); proc?.kill("SIGKILL"); }
  b = await page_.chrome(dir, ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--allow-file-access-from-files"]);
  p = await b.newPage();
  await p.setViewport({ width: 1920, height: 1080 });
  p.on("pageerror", (e) => console.log("ERR", e.message));
  await p.evaluateOnNewDocument((n, l) => { window.__kPasses = +n; window.__kManual = true; let v; Object.defineProperty(window, "NUIT", { get: () => v, set: (x) => { x.lang = l; v = x; } }); }, passes, lang);
  await p.goto(pathToFileURL(dir + "/index.html").href, { waitUntil: "load", timeout: 180000 });
  await p.waitForFunction(() => !!window.__timelines?.film, { timeout: 180000 });
  await p.evaluate(() => document.fonts.ready);
}
const t0 = Date.now(), CH = 30;
await start();
for (let a = +from; a < +to; a += CH) {
  const seg = `${segs}/${String(a).padStart(4, "0")}.mp4`;
  if (existsSync(seg)) continue;
  for (let attempt = 0; ; attempt++) {
    const tmp = seg + ".tmp.mp4";
    const ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", "60", "-i", "-", "-vf", "scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-maxrate", "26M", "-bufsize", "40M", "-threads", "4", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", tmp], { stdio: ["pipe", "inherit", "inherit"] });
    try {
      for (let f = a; f < Math.min(a + CH, +to); f++) {
        const lost = await limit(p.evaluate((t) => { window.__timelines.film.time(t, false); window.__draw(t); return document.querySelector("canvas").getContext("webgl2").isContextLost(); }, f / 60), 90000, "draw " + f);
        if (lost) throw new Error("WebGL context lost " + f);
        const png = await limit(p.screenshot({ type: "png", optimizeForSpeed: true }), 90000, "shot " + f);
        if (!ff.stdin.write(png)) await new Promise((ok) => ff.stdin.once("drain", ok));
      }
      ff.stdin.end(); await new Promise((ok) => ff.on("close", ok));
      renameSync(tmp, seg);
      break;
    } catch (e) {
      console.log(e.message, "restart"); ff.kill("SIGKILL");
      if (attempt > 4) throw e;
      await start();
    }
  }
  console.log(a + CH, ((Date.now() - t0) / 1000).toFixed(0) + "s");
}
b.process()?.kill("SIGKILL");
const list = [];
for (let a = +from; a < +to; a += CH) list.push(`file '${segs}/${String(a).padStart(4, "0")}.mp4'`);
writeFileSync(`${segs}/list.txt`, list.join("\n"));
const c = spawn("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", `${segs}/list.txt`, "-c", "copy", "-movflags", "+faststart", out], { stdio: "inherit" });
await new Promise((ok) => c.on("close", ok));
console.log("done", out, ((Date.now() - t0) / 1000).toFixed(0) + "s");
process.exit(0);
