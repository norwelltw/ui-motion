// node tools/stills.mjs <out-prefix> <passes> <t...> : stills of the film, with the time each one took
import { writeFileSync } from "node:fs"; import { pathToFileURL } from "node:url"; import { dirname, resolve } from "node:path";
const dir = resolve(dirname(new URL(import.meta.url).pathname), ".."), { chrome } = await import(pathToFileURL(resolve(dir, "../../skills/ui-motion/scripts/lib/page.mjs")).href);
const [out, passes, ...ts] = process.argv.slice(2), b = await chrome(dir, ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--allow-file-access-from-files"]), p = await b.newPage();
const lang = process.env.POINT_LANG;
await p.setViewport({ width: 1920, height: 1080 }); p.on("pageerror", (e) => { console.log("ERR", e.message.slice(0, 600)); setTimeout(() => { b.process()?.kill("SIGKILL"); process.exit(1); }, 300); }); p.on("console", (m) => /error|warn/i.test(m.type()) && console.log(m.text().slice(0, 900)));
await p.evaluateOnNewDocument((n, l) => { window.__kPasses = +n; window.__kMeasure = true; if (l) Object.defineProperty(window, "POINT_LANG", { get: () => l, set() {} }); }, passes, lang);
await p.goto(pathToFileURL(dir + "/index.html").href, { waitUntil: "load", timeout: 60000 }); await p.waitForFunction(() => window.__ready, { timeout: 20000 });
for (const t of ts) { const a = Date.now(); await p.evaluate((t) => window.__draw(t), +t); const ms = Date.now() - a; writeFileSync(`${out}-${(+t).toFixed(2).padStart(5, "0")}.png`, await p.screenshot({ type: "png", optimizeForSpeed: true })); console.log(t, ms + "ms"); }
b.process()?.kill("SIGKILL"); process.exit(0);
