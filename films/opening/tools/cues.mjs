/* cues.mjs: every audible instant of the film, read from the partition, with its place on the screen (-1 left, 1 right). */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
const here = new URL("..", import.meta.url).pathname, lang = process.argv[2] || "en";
const w = { POINT_LANG: lang }; w.window = w; const ctx = vm.createContext(w);
for (const f of ["letters", "score"]) vm.runInContext(readFileSync(`${here}assets/${f}.js`, "utf8"), ctx);
const S = w.SCORE;
const seen = (p, t) => { // where a point is on the screen, and how far
  const c = S.camera(t), [px, py, pz] = c.eye, [ax, ay, az] = c.aim, fov = c.fov;
  const f = [ax - px, ay - py, az - pz], n = Math.hypot(...f), F = f.map((v) => v / n), d = p.map((v, i) => v - [px, py, pz][i]);
  const rt = [-F[2], 0, F[0]], m = Math.hypot(...rt), z = d[0] * F[0] + d[1] * F[1] + d[2] * F[2], x = (d[0] * rt[0] + d[2] * rt[2]) / m;
  return [x / (z * Math.tan((fov * Math.PI) / 360) * (16 / 9)), z];
};
const ev = [], add = (kind, t, p, more = {}) => { const [x, z] = p ? seen(p, t) : [0, 30]; ev.push({ kind, t: +t.toFixed(4), x: +x.toFixed(3), z: +z.toFixed(1), ...more }); };
for (const [k, o] of Object.entries(S.W)) if (k !== "name" && k !== "a") for (const g of o.g) if (g.c !== " ") add("key", g.t, [g.x, g.y, g.z], { word: k, c: g.c });
S.HITS.forEach((h, i) => add("hit", h.t, S.marble(h.t), { i }));
S.SKIPS.forEach((h, i) => add("skip", h.t, S.marble(h.t), { i }));
S.FINAL.forEach((h, i) => add("hop", h.t, S.marble(h.t), { i }));
const roll = []; for (let t = 0; t < S.T.end; t += 1 / 60) { const a = S.marble(t), b = S.marble(t + 1 / 60), p = a, q = b, [x, z] = seen(p, t); roll.push([+(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) * 60).toFixed(2), +p[1].toFixed(3), +x.toFixed(3), +z.toFixed(1)]); }
writeFileSync(process.argv[3] || `${here}tools/cues.json`, JSON.stringify({ T: S.T, ev, roll }));
console.log(ev.length, JSON.stringify(ev.filter((e) => e.kind !== "key"))); console.log(JSON.stringify(S.T));
