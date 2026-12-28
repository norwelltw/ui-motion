// The timing editor of scripts/voice.mjs --edit: a page on this computer only (127.0.0.1), with the project's own HyperFrames
// preview behind the same address, so the page can seek the real film under the words. The film always loads the timing being
// edited, saved or not: its voice/words.js is answered from memory.
import { spawn } from "node:child_process";
import { createReadStream, readFileSync, statSync } from "node:fs";
import http from "node:http";
import { basename, join } from "node:path";
import { rootSize, serve } from "./page.mjs";
import { readVoice, recording, writeVoice } from "../voice.mjs";

const PAGE = new URL("./voice_editor.html", import.meta.url);

/** The timing the page sent, checked: numbers in order inside the recording, the same words as before. */
export function accept(old, sent) {
  if (!sent || !Array.isArray(sent.words) || sent.words.length !== old.words.length) throw new Error("not the words of this recording");
  const at = Number(sent.at); if (!(at >= 0)) throw new Error("the voice starts at 0 s or later");
  let last = 0;
  const words = old.words.map((w, i) => {
    const start = +Number(sent.words[i].start).toFixed(3), end = +Number(sent.words[i].end).toFixed(3);
    if (!(start >= last - 1e-6 && end > start && end <= old.duration + 0.01)) throw new Error(`"${w.text}" is out of order`);
    last = start;
    const heard = w.heard || [w.start, w.end]; // what the script found, kept to compare with
    return { text: w.text, start, end, ...(heard[0] === start && heard[1] === end ? {} : { heard }) };
  });
  return { ...old, at: +at.toFixed(3), words };
}

/** The page alone may talk to the server: not a site open in another tab, whatever the method, and the film behind it is only read. */
export function allowed({ method, headers: h }) {
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(h.host || "")) return false;
  if (h["sec-fetch-site"] && !["same-origin", "none"].includes(h["sec-fetch-site"])) return false;
  return method === "GET" || method === "HEAD" || (method === "POST" && h.origin === `http://${h.host}`);
}

export async function edit(dir, { open = true } = {}) {
  const film = await serve(dir), base = new URL(film.url);
  let now = readVoice(dir), shown = now;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1"), send = (code, type, body) => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
    res.setHeader("cross-origin-resource-policy", "same-origin");
    if (!allowed(req)) return send(403, "text/plain", "no");
    if (url.pathname === "/") return send(200, "text/html; charset=utf-8", readFileSync(PAGE, "utf8").replace("/*DATA*/null", () => JSON.stringify({ name: basename(dir), film: base.pathname + base.search, size: rootSize(dir), voice: now }).replaceAll("<", "\\u003c")));
    if (url.pathname === "/voice.wav") { const f = recording(dir); if (!f) return send(404, "text/plain", "no recording"); res.writeHead(200, { "content-type": "audio/wav", "content-length": statSync(f).size }); return createReadStream(f).pipe(res); }
    if (req.method === "POST" && (url.pathname === "/show" || url.pathname === "/save")) {
      let body = ""; req.on("data", (d) => { body += d; if (body.length > 4e6) req.destroy(); });
      return req.on("end", () => {
        try {
          const next = accept(now, JSON.parse(body));
          if (url.pathname === "/show") shown = next; else shown = now = writeVoice(dir, next);
          send(200, "application/json", JSON.stringify(shown));
        } catch (e) { send(400, "text/plain", e.message); }
      });
    }
    if (url.pathname.endsWith("/voice/words.js")) return send(200, "text/javascript; charset=utf-8", `window.kWords = ${JSON.stringify(shown)};`);
    if (req.method === "POST") return send(405, "text/plain", "the film is only read here");
    const up = http.request({ host: base.hostname, port: base.port, path: req.url, method: req.method, headers: { ...req.headers, host: base.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on("error", () => { if (!res.headersSent) send(502, "text/plain", "the film's preview does not answer"); else res.end(); });
    req.pipe(up);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const at = `http://127.0.0.1:${server.address().port}/`;
  console.log(`the timing of ${basename(dir)}: ${at}  (Ctrl+C ends it)`);
  if (open) spawn(process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open", [at], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  return { url: at, close: () => { server.close(); server.closeAllConnections?.(); film.stop(); } };
}
