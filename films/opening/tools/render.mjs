// node tools/render.mjs <out.mp4> [passes] [from to] [step] [workers] : draws the film frame by frame. Frames go in chunks, so a stopped render picks up where it was.
import { writeFileSync, existsSync, mkdirSync, renameSync } from "node:fs"; import { spawn } from "node:child_process"; import { pathToFileURL } from "node:url"; import { dirname, resolve } from "node:path";
const dir = resolve(dirname(new URL(import.meta.url).pathname), ".."), { chrome } = await import(pathToFileURL(resolve(dir, "../../skills/ui-motion/scripts/lib/page.mjs")).href);
const [out, passes = "24", from = "0", to = "1920", step = "1", workers = "2"] = process.argv.slice(2), lang = process.env.POINT_LANG || "en", small = process.env.SMALL, CH = 30, segs = `${out}.parts`; mkdirSync(segs, { recursive: true });
const limit = (pr, ms, what) => { let t; return Promise.race([pr, new Promise((_, no) => { t = setTimeout(() => no(new Error("timeout " + what)), ms); })]).finally(() => clearTimeout(t)); };
const jobs = []; for (let a = +from; a < +to; a += CH * +step) jobs.push(a); const names = jobs.map((a) => `${segs}/${String(a).padStart(4, "0")}.mp4`), t0 = Date.now(); let done = 0;
const colour = "scale=in_range=pc:out_range=tv:out_color_matrix=bt709" + (small ? ":w=960:h=540" : "") + ",format=yuv420p";
async function worker() {
  let b, p; const start = async () => { b?.process()?.kill("SIGKILL"); b = await chrome(dir, ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--allow-file-access-from-files"]); p = await b.newPage(); await p.setViewport({ width: 1920, height: 1080 }); p.on("pageerror", (e) => console.log("ERR", e.message));
    await p.evaluateOnNewDocument((n, l) => { window.__kPasses = +n; window.__kMeasure = true; if (l !== "en") Object.defineProperty(window, "POINT_LANG", { get: () => l, set() {} }); }, passes, lang);
    await p.goto(pathToFileURL(dir + "/index.html").href, { waitUntil: "load", timeout: 60000 }); await p.waitForFunction(() => window.__ready, { timeout: 60000 }); };
  await start();
  while (jobs.length) { const a = jobs.shift(), seg = `${segs}/${String(a).padStart(4, "0")}.mp4`; if (existsSync(seg)) continue;
    for (let tries = 0; ; tries++) { const tmp = seg + ".tmp.mp4", ff = spawn("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-framerate", String(60 / +step), "-i", "-", "-vf", colour, "-c:v", "libx264", "-preset", small ? "veryfast" : "medium", "-crf", small ? "23" : "16", "-threads", "3", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", tmp], { stdio: ["pipe", "inherit", "inherit"] });
      try { for (let f = a; f < Math.min(a + CH * +step, +to); f += +step) { await limit(p.evaluate((t) => window.__draw(t), f / 60), 60000, "draw " + f); const png = await limit(p.screenshot({ type: "png", optimizeForSpeed: true }), 60000, "shot " + f); if (!ff.stdin.write(png)) await new Promise((ok) => ff.stdin.once("drain", ok)); }
        ff.stdin.end(); await new Promise((ok) => ff.on("close", ok)); renameSync(tmp, seg); break;
      } catch (e) { console.log(e.message, "restart"); ff.kill("SIGKILL"); if (tries > 3) throw e; await start(); } }
    done++; if (done % 8 === 0) console.log(done, "chunks", ((Date.now() - t0) / 1000).toFixed(0) + "s"); }
  b.process()?.kill("SIGKILL");
}
await Promise.all(Array.from({ length: +workers }, worker));
writeFileSync(`${segs}/list.txt`, names.map((n) => `file '${n}'`).join("\n"));
await new Promise((ok) => spawn("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", `${segs}/list.txt`, "-c", "copy", "-movflags", "+faststart", out], { stdio: "inherit" }).on("close", ok));
console.log("done", out, ((Date.now() - t0) / 1000).toFixed(0) + "s"); process.exit(0);
