// Opens a HyperFrames project in headless Chrome through a preview server of its own, with the
// HyperFrames runtime loaded, so a script can read the timelines and seek the film exactly as the renderer
// does (sub-compositions mounted, clips shown and hidden by their data-start / data-duration).
// Uses the puppeteer-core and the Chrome that the HyperFrames CLI already installed: nothing to add.
import { createRequire } from "node:module";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import net from "node:net";
import { listen } from "./canvas.mjs";

/** Every folder the HyperFrames CLI may be installed in: the global one, then npx's. */
export function cliRoots() {
  const roots = [];
  try { roots.push(join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "hyperframes")); } catch {}
  const npx = join(homedir(), ".npm/_npx");
  if (existsSync(npx)) for (const d of readdirSync(npx)) roots.push(join(npx, d, "node_modules/hyperframes"));
  return roots;
}

function puppeteer() {
  for (const r of cliRoots()) {
    if (!existsSync(join(r, "package.json"))) continue;
    try { return createRequire(join(r, "package.json"))("puppeteer-core"); } catch {}
  }
  throw new Error("puppeteer-core not found next to the HyperFrames CLI: run `npx hyperframes doctor` (or `npm i -g hyperframes`)");
}

function chromePath(dir) {
  const r = spawnSync("npx", ["--yes", "hyperframes", "browser", "path"], { cwd: dir, encoding: "utf8" });
  const p = (r.stdout || "").trim().split("\n").pop();
  if (p && existsSync(p)) return p;
  throw new Error("no Chrome for HyperFrames: run `npx hyperframes browser ensure`");
}

/** The Chrome of HyperFrames, started. Its path first: on a new machine that call is the one that installs the CLI.
    Without a graphics card, a recent Chrome draws 3D only if it is told that software may do it. */
export function chrome(dir = ".", args = []) {
  const executablePath = chromePath(dir);
  return puppeteer().launch({ executablePath, headless: true, args: ["--enable-unsafe-swiftshader", ...args] });
}

const freePort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** The text of the project's shot list (SHOTS.md, in the project or beside it), "" without one. */
export function shotList(dir) {
  const f = ["SHOTS.md", "../SHOTS.md"].map((f) => join(dir, f)).find((f) => existsSync(f));
  return f ? readFileSync(f, "utf8") : "";
}

/** The kind of film a shot list names on its `Film:` line, "product" without one. */
export const filmKind = (shots) => (shots.match(/^[^\w\n]*Film[^\w\n]*:[^\w\n]*([a-z]+)/im) || [0, "product"])[1].toLowerCase();

/** The root's opening tag in index.html and the place it ends at: the first data-composition-id that is not in a comment. */
export function rootTag(html) {
  const m = html.replace(/<!--[\s\S]*?-->/g, (c) => " ".repeat(c.length)).match(/<[a-z][^>]*\sdata-composition-id\s*=[^>]*>/i);
  return m && { tag: m[0], end: m.index + m[0].length };
}

/** Root composition size from index.html (data-width / data-height of the root). */
export function rootSize(dir) {
  const tag = rootTag(readFileSync(join(dir, "index.html"), "utf8"))?.tag || "";
  const n = (a) => Number(tag.match(new RegExp(`${a}="(\\d+)"`))?.[1]);
  return { width: n("data-width") || 1920, height: n("data-height") || 1080 };
}

/** A preview server of our own, on a free port: two scripts can read one project at the same time, and the preview the
 *  user has open is neither borrowed nor stopped. It dies with this process, however it ends. Since 0.10.80 a preview
 *  answers only the link it prints, with its key: that link is the one opened here. */
export async function serve(dir) {
  let log = "";
  for (let attempt = 0; attempt < 3; attempt++) { // a free port can still be refused (another process on another interface)
    const url = `http://127.0.0.1:${await freePort()}`;
    const child = spawn("npx", ["--yes", "hyperframes", "preview", "--foreground", "--no-open", "--force-new", "--port", new URL(url).port], { cwd: dir, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let gone = false, key = "";
    log = "";
    for (const out of [child.stdout, child.stderr]) out.on("data", (d) => { log = (log + d).slice(-2000); key ||= log.match(/[?&](hf_key=[^#&\s]+)[#&\s]/)?.[1] || ""; });
    child.on("error", (e) => { gone = true; log += e.message; });
    child.on("exit", () => { gone = true; });
    const stop = () => { process.off("exit", stop); try { process.kill(-child.pid, "SIGTERM"); } catch {} };
    process.on("exit", stop);
    for (const end = Date.now() + 60000; !gone && Date.now() < end; await new Promise((ok) => setTimeout(ok, 100))) {
      const id = await fetch(`${url}/api/projects?${key}`).then((r) => r.json()).then((r) => r.projects?.[0]?.id, () => null);
      if (id) return { url: `${url}/api/projects/${encodeURIComponent(id)}/preview${key && `?${key}`}`, stop };
    }
    stop();
  }
  throw new Error(`could not start \`hyperframes preview\` in ${dir}: ${log.trim() || "no reply"}`);
}
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(s, () => process.exit(1)); // so that "exit" runs

/** open(dir) → { page, seek(t), duration, size, errors, close() }. The 3D of kit/stage.js is computed but not drawn, unless
    draw: without a graphics card one frame takes seconds. passes: fewer of them, for a picture that is measured, not shown. */
export async function open(dir, { draw = false, passes = 0 } = {}) {
  dir = resolve(dir);
  if (!existsSync(join(dir, "index.html"))) throw new Error(`no index.html in ${dir}`);
  const server = await serve(dir);
  const size = rootSize(dir);
  let browser;
  const stop = async () => { await browser?.close().catch(() => {}); server.stop(); };
  try {
    browser = await chrome(dir, draw ? ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "darwin" ? ["--use-angle=metal"] : [])] : []);
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.evaluateOnNewDocument(listen);
    if (!draw) await page.evaluateOnNewDocument(() => { window.__kMeasure = true; });
    if (passes) await page.evaluateOnNewDocument((n) => { window.__kPasses = n; }, passes);
    await page.setViewport({ width: size.width, height: size.height });
    // The film has set its timeline, and everything the page asked for has been there for half a second since: on a slow
    // machine a page is busy longer than that before it asks for its first picture. Not its sounds and videos: Chrome reads
    // the start of a long track and keeps the line open, 15 s and more. seek() waits for the pictures of a video by itself.
    // Nor the page itself: goto() has waited for it, and Chrome sometimes never says that it is all there.
    const live = new Set(), rest = (ms) => new Promise((ok) => setTimeout(ok, ms)); let quiet = 0, set = false;
    page.on("request", (r) => { if (r.resourceType() !== "media" && !(r.isNavigationRequest() && r.frame() === page.mainFrame())) live.add(r); });
    for (const e of ["requestfinished", "requestfailed"]) page.on(e, (r) => { if (live.delete(r)) quiet = Date.now(); });
    await page.goto(server.url, { waitUntil: "domcontentloaded", timeout: 60000 });
    let from = quiet = Date.now(); const ready = () => page.evaluate(() => !!window.__player?.renderSeek && Object.keys(window.__timelines || {}).length > 0);
    for (;; await rest(50)) {
      if (!set && await ready()) { set = true; from = quiet = Date.now(); } // a page may be busy for a minute before it answers
      const still = live.size ? 0 : Date.now() - quiet;
      if (set && still >= 500) break;
      if (Date.now() - from > 60000 && (set || live.size)) throw new Error(`${dir}: still waiting for ${[...live].map((r) => r.url()).slice(0, 3).join(", ")} after 60 s`);
      if (set || still < 500) continue;
      if (errors.length) { await rest(2000); if (await ready()) continue; } // an error elsewhere in the page does not always stop the film
      if (errors.length || still > 30000) throw new Error(`the film of ${dir} never registered its timeline: ${errors.join("; ") || "nothing in window.__timelines after 30 s"}`);
    }
    const duration = await page.evaluate(() => window.__player.getDuration());
    const seek = (t) => page.evaluate(async (t) => { await window.__player.renderSeek(t); await window.__hfWaitForSeekCompletion?.(); }, t);
    return { page, seek, duration, size, errors, close: stop };
  } catch (e) { await stop(); throw e; }
}
