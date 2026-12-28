/* type.js - moves for words that act (kinetic type). Load after GSAP and kit/motion.js. Read references/type.md first:
   it says which move goes with which meaning. Same rules as motion.js: called once while the timeline is built, measured
   once, every frame is a function of time. The text stays written in the HTML. Every function returns the time it ends. */

/* The letters of an element, each in its own box, spaces kept. Safe to call twice. The word stays readable by a screen reader. */
function kLetters(el) {
  if (typeof el === "string") el = document.querySelector(el);
  if (el.__letters) return el.__letters;
  const out = [], text = el.textContent.trim();
  const walk = (n) => [...n.childNodes].forEach((c) => {
    if (c.nodeType === 1) return walk(c);
    if (c.nodeType !== 3) return;
    const f = document.createDocumentFragment();
    for (const word of c.textContent.replace(/\s+/g, " ").split(/( )/)) {
      if (!word) continue;
      if (word === " ") { f.appendChild(document.createTextNode(" ")); continue; }
      const w = document.createElement("span");       // a word never breaks between two letters
      w.style.cssText = "display:inline-block;white-space:nowrap";
      for (const ch of word) { const s = document.createElement("span"); s.style.cssText = "display:inline-block"; s.textContent = ch; w.appendChild(s); out.push(s); }
      f.appendChild(w);
    }
    c.replaceWith(f);
  });
  walk(el);
  el.setAttribute("aria-label", text);
  return (el.__letters = out);
}

/* Order of a stagger: "first", "last", "centre", "edges", or a function (i, n) => rank. */
function kOrder(n, from = "first") {
  const m = (n - 1) / 2, f = { first: (i) => i, last: (i) => n - 1 - i, centre: (i) => Math.abs(i - m), edges: (i) => m - Math.abs(i - m) };
  return Array.from({ length: n }, (_, i) => (typeof from === "function" ? from(i, n) : f[from](i)));
}

/* A real fall of `h` px, then smaller and smaller bounces: { duration, ease, hits } (hits: seconds of each contact, for the
   sound and the squash). g: 9000 px/s2 is a heavy word, 4000 a light one. e: speed kept at each contact (0 = no bounce). */
function kFall(h, { g = 9000, e = 0.32, bounces = 2 } = {}) {
  const t0 = Math.sqrt((2 * h) / g), arcs = [], hits = [t0];
  let t = t0, v = g * t0;
  for (let i = 0; i < bounces && e > 0; i++) { v *= e; arcs.push({ t, d: (2 * v) / g, v }); t += (2 * v) / g; hits.push(t); }
  const duration = t;
  return { duration, hits, ease: (p) => {
    const s = p * duration;
    if (p >= 1) return 1;
    if (s <= t0) return (s / t0) ** 2;
    const a = arcs.find((q) => s < q.t + q.d);
    return a ? 1 - (a.v * (s - a.t) - (g * (s - a.t) ** 2) / 2) / h : 1;
  } };
}

/* DROP: letters (or whole words: pass by: "word") fall from above, hit the line, flatten, bounce. Heavy, final, funny. */
function kDrop(tl, el, t0, { h = 900, g = 9000, e = 0.32, gap = 0.035, from = "first", by = "letter", squash = 0.22, cue = true } = {}) {
  const l = by === "word" ? [...new Set(kLetters(el).map((s) => s.parentElement))] : kLetters(el);
  const fall = kFall(h, { g, e }), rank = kOrder(l.length, from);
  let end = t0;
  l.forEach((s, i) => {
    const t = t0 + rank[i] * gap, hit = t + fall.hits[0];
    tl.set(s, { transformOrigin: "50% 85%" }, 0);
    tl.fromTo(s, { y: -h }, { y: 0, duration: fall.duration, ease: fall.ease }, t);
    tl.fromTo(s, { opacity: 0 }, { opacity: 1, duration: 0.05, ease: "none" }, t);
    tl.to(s, { scaleY: 1 - squash, scaleX: 1 + squash * 0.6, duration: 0.05, ease: "power2.out" }, hit);
    tl.to(s, { scaleY: 1, scaleX: 1, ...kSpring(0.28, 0.4) }, hit + 0.05);
    end = Math.max(end, t + fall.duration);
  });
  if (cue) kCue(tl, "impact", t0 + fall.hits[0], { gain: 0.8 });
  return end;
}

/* SHOVE: `b` comes in from a side and knocks `a` out of the frame at the instant they touch: a leaves at b's speed.
   Both must already sit where they rest (same place, or a where b lands). dir: 1 = b travels to the right. */
function kShove(tl, a, b, t0, { dir = 1, d = 0.5, spin = 14, cue = true } = {}) {
  if (typeof a === "string") a = document.querySelector(a);
  if (typeof b === "string") b = document.querySelector(b);
  const W = document.querySelector("[data-composition-id]").offsetWidth, sp = kSpring(d, 0.12);
  const start = -dir * (W * 0.5 + b.offsetWidth * 0.75), reach = -dir * (a.offsetWidth / 2 + b.offsetWidth / 2); // b's x when edges touch
  let p = 0;
  while (p < 1 && dir * (start * (1 - sp.ease(p)) - reach) < 0) p += 1 / 500;
  const hit = t0 + p * sp.duration, v = Math.abs(start * (sp.ease(p + 0.004) - sp.ease(p)) / (0.004 * sp.duration)); // px/s at the contact
  const out = W * 0.5 + a.offsetWidth * 0.8, life = Math.min(0.6, Math.max(0.18, out / Math.max(v, 1)));
  tl.fromTo(b, { x: start, opacity: 1 }, { x: 0, ...sp }, t0);
  tl.to(a, { x: dir * out, rotation: dir * spin, duration: life, ease: "power1.out" }, hit);
  tl.set(a, { opacity: 0 }, hit + life);
  if (cue) kCue(tl, "impact", hit, { gain: 0.7 });
  return t0 + sp.duration;
}

/* GROW / THIN / WIDEN: variable-font axes as the acting. axes: { wght: 900, wdth: 125 }, only those the font has
   (Archivo: wght 100-900, wdth 62-125; Geist, Sora: wght). A wave when gap > 0. The line reflows from its own alignment. */
function kVary(tl, el, t0, axes, { from = null, d = 0.5, bounce = 0.15, gap = 0.02, order = "first" } = {}) {
  const l = kLetters(el), rank = kOrder(l.length, order), sp = kSpring(d, bounce);
  const css = (o) => Object.entries(o).map(([k, v]) => `"${k}" ${v}`).join(", ");
  l.forEach((s, i) => {
    const to = { fontVariationSettings: css(axes), ...sp };
    from ? tl.fromTo(s, { fontVariationSettings: css(from) }, to, t0 + rank[i] * gap) : tl.to(s, to, t0 + rank[i] * gap);
  });
  return t0 + Math.max(...rank) * gap + sp.duration;
}

/* SCATTER: each letter flies off on its own ballistic arc from a point (an impact, a click). back: seconds before they are
   pulled home (null: they are gone). at: [x, y] of the blow inside the element, 0..1. */
function kScatter(tl, el, t0, { at = [0.5, 1], power = 1400, g = 3600, life = 0.9, back = null, seed = 1 } = {}) {
  const l = kLetters(el), box = l[0].closest("[aria-label]"), w = box.offsetWidth, h = box.offsetHeight;
  let end = t0;
  l.forEach((s, i) => {
    const [cx, cy] = kSet(s, [0.5, 0.5], box), rnd = (k) => { const v = Math.sin(i * 127.1 + seed * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); };
    const dx = cx - at[0] * w, dy = cy - at[1] * h - h * 0.4, n = Math.hypot(dx, dy) || 1, v = power * (0.7 + 0.6 * rnd(1));
    const vx = (dx / n) * v, vy = (dy / n) * v - power * 0.35, turn = (rnd(2) - 0.5) * 900;
    const o = { u: 0 }, put = () => gsap.set(s, { x: vx * o.u, y: vy * o.u + (g * o.u * o.u) / 2, rotation: turn * o.u });
    tl.to(o, { u: life, duration: life, ease: "none", onUpdate: put }, t0);
    if (back != null) tl.to(o, { u: 0, ...kSpring(0.6, 0), onUpdate: put }, t0 + life + back + i * 0.012);
    else tl.to(s, { opacity: 0, duration: 0.12, ease: "none" }, t0 + life - 0.12);
    end = Math.max(end, t0 + life + (back != null ? back + i * 0.012 + kSpring(0.6, 0).duration : 0));
  });
  return end;
}

/* TOUCH: a filmed thing (a lorry, a hand, a door) knocks the letters of a line over, each at the picture where it reaches it
   and not before, the way it goes; they hop, turn, and lie on the ground, in the picture. track: what scripts/touch.py wrote
   (TOUCH.lorry). t0: the second of the film that shows its first picture. plate: the <video> it was read from, in the same
   wrapper as the line. The line stands where the thing will pass, and has been read by then; from: the second it is on the
   screen. floor: the ground, in px of the film from the top (the line's own by default); top: true, a ground seen from above,
   where letters slide. What it never reaches stays standing. A line that nothing reaches is an error, with the way to go.
   el.touched: [{ letter, t }], in order. Over the plate alone, the letters are in front of the thing; to have it pass before
   them, lay it over them cut out (touch.py --front). */
function kTouch(tl, el, track, t0 = 0, { plate, from = t0, floor = null, top = false, g = 5200, power = 1, bounce = 0.3, cue = "wood", seed = 1 } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  if (typeof plate === "string") plate = document.querySelector(plate);
  const l = kLetters(el), film = document.querySelector("[data-composition-id]").getBoundingClientRect(), P = plate.getBoundingClientRect(), { w, h, fps } = track;
  const bits = Uint8Array.from(atob(track.s), (c) => c.charCodeAt(0)), n = Math.floor((bits.length * 8) / (w * h)), cw = P.width / w, ch = P.height / h;
  const on = (f, x, y) => { const i = (f * h + y) * w + x; return bits[i >> 3] & (128 >> (i & 7)); };
  const cells = (f, x0, y0, x1, y1) => { // the cells of the thing whose middle is in a box of the screen, and how many it could hold
    const a = Math.max(0, Math.round((x0 - P.left) / cw)), b = Math.min(w, Math.max(a + 1, Math.round((x1 - P.left) / cw))), c = Math.max(0, Math.round((y0 - P.top) / ch)), d = Math.min(h, Math.max(c + 1, Math.round((y1 - P.top) / ch)));
    let k = 0, x = 0, y = 0; for (let j = c; j < d; j++) for (let i = a; i < b; i++) if (on(f, i, j)) { k++; x += i + 0.5; y += j + 0.5; }
    return { k, of: Math.max(1, (b - a) * (d - c)), x: P.left + (x / k) * cw, y: P.top + (y / k) * ch };
  };
  const pen = document.createElement("canvas").getContext("2d"), first = Math.max(0, Math.ceil((from - t0) * fps - 1e-6)), hits = [];
  const ink = l.map((s) => { // the drawn part of each letter, on the screen: its middle and its halves
    const cs = getComputedStyle(s), r = s.getBoundingClientRect(), z = r.height / s.offsetHeight; pen.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const m = pen.measureText(s.textContent), base = (s.offsetHeight - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
    const up = m.actualBoundingBoxAscent, down = m.actualBoundingBoxDescent;
    return { s, z, x: r.left + r.width / 2, y: r.top + (base + (down - up) / 2) * z, a: r.width / 2, b: ((up + down) / 2) * z, base: r.top + base * z, oy: base + (down - up) / 2 };
  });
  const ground = floor == null ? Math.max(...ink.map((q) => q.base)) : film.top + (floor * film.height) / document.querySelector("[data-composition-id]").offsetHeight;
  ink.forEach((q, i) => {
    const over = (f) => { const c = cells(f, q.x - q.a * 0.8, q.y - q.b * 0.9, q.x + q.a * 0.8, q.y + q.b * 0.9); return c.k / c.of > 0.12; };
    let f = first; while (f < n && !over(f)) f++;
    if (f >= n) return;
    if (f === first) throw new Error(`kTouch: "${q.s.textContent}" of "${el.getAttribute("aria-label")}" is already under the thing at ${from.toFixed(2)} s: it cannot be seen to be touched. Show the line sooner, or move it to where the thing has not come yet`);
    const R = 3 * Math.max(q.a, q.b), near = (k) => cells(Math.max(0, k), q.x - R, q.y - R, q.x + R, q.y + R), c = near(f), was = near(f - 4), seen = was.k ? 4 : 0;
    const go = seen ? [((c.x - was.x) * fps) / seen, ((c.y - was.y) * fps) / seen] : [0, 0], push = [q.x - c.x, q.y - c.y], len = Math.hypot(...push) || 1, speed = Math.min(1700, Math.max(420, 1.6 * Math.hypot(...go))), v = Math.hypot(...go) || 1;
    const rnd = (k) => { const u = Math.sin(i * 127.1 + seed * 311.7 + k * 74.7) * 43758.5453; return u - Math.floor(u); };
    hits.push({ ...q, i, t: t0 + f / fps, rnd, ux: (0.7 * go[0]) / v + (0.5 * push[0]) / len, uy: (0.7 * go[1]) / v + (0.5 * push[1]) / len, speed: speed * power * (0.8 + 0.4 * rnd(1)) });
  });
  if (!hits.length) {
    let best = { d: Infinity };
    for (let f = first; f < n; f++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(f, x, y)) for (const q of ink) { const X = P.left + (x + 0.5) * cw - q.x, Y = P.top + (y + 0.5) * ch - q.y, d = Math.hypot(Math.max(0, Math.abs(X) - q.a), Math.max(0, Math.abs(Y) - q.b)); if (d < best.d) best = { d, X, Y, f }; }
    const k = document.querySelector("[data-composition-id]").offsetWidth / film.width, way = Math.abs(best.X) > Math.abs(best.Y) ? (best.X > 0 ? "right" : "left") : best.Y > 0 ? "bottom" : "top";
    throw new Error(`kTouch: nothing touches "${el.getAttribute("aria-label")}": at the nearest, at ${(t0 + best.f / fps).toFixed(2)} s, the thing is ${Math.round(best.d * k)} px away, towards the ${way}. Move the line there`);
  }
  hits.sort((a, b) => a.t - b.t || a.i - b.i);
  let end = t0, rung = -1;
  for (const q of hits) {
    const { s, z, rnd } = q, tau = 0.3, D = 1.6, side = q.ux < 0 ? -1 : 1, wide = Math.max(q.a, q.b), M = film.width * 0.03;
    const turn = top ? side * (40 + 100 * rnd(2)) : side * ((rnd(2) < 0.55 ? 90 : 180) - 8 * rnd(3)), far = 1 - Math.exp(-D / tau);
    const kept = (at, lo, hi, k) => (at < lo ? lo + rnd(k) * 0.18 * (hi - lo) : at > hi ? hi - rnd(k) * 0.18 * (hi - lo) : at); // it stays in the picture, and not all against its edge
    const dx = kept(q.x + q.ux * q.speed * tau, film.left + M + wide, film.right - M - wide, 4) - q.x;
    const dy = top ? kept(q.y + q.uy * q.speed * tau, film.top + M + wide, film.bottom - M - wide, 5) - q.y : 0;
    const rest = (r) => { const c = Math.abs(Math.cos((r * Math.PI) / 180)), k = Math.abs(Math.sin((r * Math.PI) / 180)); return ground - (q.b * c + q.a * k) - q.y; }; // as low as it can be, turned so
    let up = -(0.32 + 0.25 * rnd(6)) * q.speed; const arcs = [], low = rest(turn); // a hop, then smaller ones, each on the ground
    for (let at = 0, y = 0, k = 0; k < 4 && !top; k++) { const d = (-up + Math.sqrt(Math.max(0, up * up + 2 * g * (low - y)))) / g; arcs.push({ at, y, up, d }); at += d; y = low; up = -(up + g * d) * bounce; }
    const o = { u: 0 }, put = () => {
      const p = (1 - Math.exp(-o.u / tau)) / far, r = turn * p; let y = dy * p;
      if (!top) { const a = arcs.find((k) => o.u < k.at + k.d), u = a && o.u - a.at; y = o.u ? Math.min(a ? a.y + a.up * u + (g * u * u) / 2 : low, rest(r)) : 0; }
      gsap.set(s, { x: (dx * p) / z, y: y / z, rotation: r });
    };
    tl.set(s, { transformOrigin: `50% ${q.oy}px` }, 0);
    tl.to(o, { u: D, duration: D, ease: "none", onUpdate: put }, q.t);
    if (cue && q.t - rung > 0.07) { kCue(tl, cue, q.t, { gain: 0.8, x: s }); rung = q.t; }
    end = Math.max(end, q.t + D);
  }
  el.touched = hits.map((q) => ({ letter: q.s.textContent, t: +q.t.toFixed(3) }));
  return end;
}

/* BECOME: phrase `a` turns into phrase `b`: the letters they share travel to their new place and size, the others leave and
   arrive. Both are laid out where they rest, on top of each other or apart, in the same parent. */
function kBecome(tl, a, b, t0, { d = 0.65, bounce = 0.08, gap = 0.012 } = {}) {
  if (typeof a === "string") a = document.querySelector(a);
  if (typeof b === "string") b = document.querySelector(b);
  const A = kLetters(a), B = kLetters(b), root = document.querySelector("[data-composition-id]");
  const key = (s) => s.textContent.toLowerCase(), n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1)); // longest common run, in order: letters never cross
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = key(A[i]) === key(B[j]) ? 1 + L[i + 1][j + 1] : Math.max(L[i + 1][j], L[i][j + 1]);
  const pair = new Map();
  for (let i = 0, j = 0; i < n && j < m;) key(A[i]) === key(B[j]) && L[i][j] === 1 + L[i + 1][j + 1] ? pair.set(j++, i++) : L[i + 1][j] >= L[i][j + 1] ? i++ : j++;
  const used = new Set(pair.values()), px = (el) => parseFloat(getComputedStyle(el).fontSize), color = (el) => getComputedStyle(el).color;
  tl.set(b, { opacity: 0 }, 0).set(b, { opacity: 1 }, t0);
  A.forEach((s, i) => used.has(i) ? tl.set(s, { opacity: 0 }, t0) : tl.to(s, { opacity: 0, yPercent: -40, duration: 0.16, ease: "power2.in" }, t0 + i * gap * 0.5));
  let end = t0;
  B.forEach((s, j) => {
    const sp = kSpring(d, bounce), t = t0 + j * gap;
    if (pair.has(j)) {
      const q = A[pair.get(j)], [x0, y0] = kSet(q, [0.5, 0.5], root), [x1, y1] = kSet(s, [0.5, 0.5], root);
      tl.fromTo(s, { x: x0 - x1, y: y0 - y1, scale: px(q) / px(s), color: color(q) }, { x: 0, y: 0, scale: 1, color: color(s), ...sp, immediateRender: false }, t);
      if (t > t0) tl.set(s, { x: x0 - x1, y: y0 - y1, scale: px(q) / px(s), color: color(q) }, t0);
    } else tl.fromTo(s, { opacity: 0, yPercent: 60 }, { opacity: 1, yPercent: 0, ...kSpring(d * 0.8, bounce) }, t + 0.1);
    end = Math.max(end, t + sp.duration);
  });
  return end;
}

/* SWAP: one word of a sentence rolls through options, and the sentence re-centres as the width changes.
   HTML: Built for <span id="who">designers</span>.  kSwap(tl, "#who", ["founders", "everyone"], [1.2, 2]) */
function kSwap(tl, el, words, times, { d = 0.45, bounce = 0.12, cue = true } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const all = [el.textContent.trim(), ...words], h = el.offsetHeight;
  el.textContent = "";
  el.style.cssText += ";display:inline-block;position:relative;white-space:nowrap;vertical-align:baseline;clip-path:inset(-.06em -1em -.14em -1em)";
  const boxes = all.map((w, i) => { const s = document.createElement("span"); s.textContent = w; s.style.cssText = `display:inline-block;${i ? "position:absolute;left:0;top:0" : ""}`; el.appendChild(s); return s; });
  const widths = boxes.map((s) => s.getBoundingClientRect().width / (el.getBoundingClientRect().width / el.offsetWidth || 1));
  gsap.set(el, { width: widths[0] });
  gsap.set(boxes.slice(1), { y: h * 1.2, opacity: 0 });
  times.forEach((t, i) => {
    const sp = kSpring(d, bounce);
    tl.to(boxes[i], { y: -h * 1.2, duration: d * 0.6, ease: "power2.in" }, t).set(boxes[i], { opacity: 0 }, t + d * 0.6);
    tl.set(boxes[i + 1], { opacity: 1 }, t + 0.06).to(boxes[i + 1], { y: 0, ...sp }, t + 0.06);
    tl.to(el, { width: widths[i + 1], ...kSpring(d, 0) }, t);
    if (cue) kCue(tl, "tick", t + 0.1);
  });
  return times.at(-1) + 0.06 + kSpring(d, bounce).duration;
}

/* RIDE: letters travel along an SVG path (a road, an orbit, a wave), upright to the curve. path: a <path> drawn in frame px
   (it may be invisible). from, to: where the middle of the text is on it, 0..1, beyond the ends allowed. */
function kRide(tl, el, path, t0, d, { from = -0.2, to = 1.2, ease = "none" } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  if (typeof path === "string") path = document.querySelector(path);
  const text = el.textContent.trim(), l = kLetters(el), box = el.getBoundingClientRect(), len = path.getTotalLength(), size = parseFloat(getComputedStyle(el).fontSize);
  const mid = l.map((s) => kSet(s, [0.5, 0.5], el)[0] - el.offsetWidth / 2), N = 400;
  const at = Array.from({ length: N + 1 }, (_, i) => { const p = path.getPointAtLength((i / N) * len), q = path.getPointAtLength(Math.min(len, (i / N) * len + 1)), r = path.getPointAtLength(Math.max(0, (i / N) * len - 1)); return [p.x, p.y, Math.atan2(q.y - r.y, q.x - r.x)]; });
  const spot = (u) => { // past the ends the text goes on straight
    const k = Math.min(N, Math.max(0, u * N)), i = Math.min(N - 1, Math.floor(k)), f = k - i, a = at[i], b = at[i + 1];
    const turn = Math.atan2(Math.sin(b[2] - a[2]), Math.cos(b[2] - a[2])), extra = (u < 0 ? u : u > 1 ? u - 1 : 0) * len, r = a[2] + turn * f;
    return [a[0] + (b[0] - a[0]) * f + Math.cos(r) * extra, a[1] + (b[1] - a[1]) * f + Math.sin(r) * extra, r];
  };
  el.style.cssText += ";position:absolute;left:0;top:0;width:0;height:0;margin:0";
  l.forEach((s) => { s.parentElement.style.position = "static"; s.style.cssText += ";position:absolute;left:0;top:0"; });
  el.setAttribute("aria-label", text);
  const o = { u: from }, put = () => l.forEach((s, i) => { const [x, y, r] = spot(o.u + mid[i] / len); s.style.transform = `translate(-50%,-50%) translate(${x + Math.sin(r) * size * 0.3}px,${y - Math.cos(r) * size * 0.3}px) rotate(${r}rad)`; });
  put();
  tl.to(o, { u: to, duration: d, ease, onUpdate: put }, t0);
  return t0 + d;
}

/* The hole of a letter (o, e, a, p, 0, 8…): its centre and its outline, in px from the letter box's top left. */
function kCounter(s) {
  const cs = getComputedStyle(s), size = parseFloat(cs.fontSize), n = 512, k = n / (size * 1.6);
  const c = Object.assign(document.createElement("canvas"), { width: n, height: n }), g = c.getContext("2d", { willReadFrequently: true });
  g.scale(k, k);
  g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  if (cs.fontStretch !== "100%") g.fontStretch = { "125%": "expanded", "75%": "condensed" }[cs.fontStretch] || "normal";
  g.textBaseline = "alphabetic";
  const m = g.measureText(s.textContent), base = (s.offsetHeight - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
  const x0 = size * 0.2;
  g.fillText(s.textContent, x0, base);
  const a = g.getImageData(0, 0, n, n).data, ink = (i) => a[i * 4 + 3] > 128, seen = new Uint8Array(n * n);
  const flood = (start) => { const q = [start], area = []; seen[start] = 1; while (q.length) { const i = q.pop(); area.push(i); const x = i % n, y = (i - x) / n; for (const [u, v] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) if (u >= 0 && v >= 0 && u < n && v < n && !seen[v * n + u] && !ink(v * n + u)) { seen[v * n + u] = 1; q.push(v * n + u); } } return area; };
  flood(0);
  let hole = [];
  for (let i = 0; i < n * n; i++) if (!ink(i) && !seen[i]) { const f = flood(i); if (f.length > hole.length) hole = f; }
  if (hole.length < 48) throw new Error(`kCounter: "${s.textContent}" has no hole in this font`);
  const cx = hole.reduce((t, i) => t + (i % n), 0) / hole.length + 0.5, cy = hole.reduce((t, i) => t + Math.floor(i / n), 0) / hole.length + 0.5, N = 144;
  // the edge is read between the pixels (bilinear alpha): the hole fills the frame at the end of the dive, a pixel step would show
  const alpha = (x, y) => { x -= 0.5; y -= 0.5; const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, q = (p, r) => a[(r * n + p) * 4 + 3]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v; };
  const edge = Array.from({ length: N }, (_, i) => { const r = (i / N) * 2 * Math.PI, c = Math.cos(r), s = Math.sin(r); let d = 0; while (alpha(cx + c * d, cy + s * d) < 150) d += 0.1; d += 0.6; return [(c * d) / k, (s * d) / k]; });
  return { x: cx / k - x0, y: cy / k, edge };
}

/* THROUGH: the camera dives into the hole of a letter; the next scene is seen inside it, then fills the frame.
   letter: index in the word (spaces not counted). next: the next scene, full frame, above the word in the HTML. */
function kThrough(tl, el, letter, next, t0, d = 0.9, { ease = "power2.inOut", cue = true } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  if (typeof next === "string") next = document.querySelector(next);
  const root = document.querySelector("[data-composition-id]"), W = root.offsetWidth, H = root.offsetHeight;
  const s = kLetters(el)[letter], hole = kCounter(s), [lx, ly] = kSet(s, [0, 0], root), [ex, ey] = kSet(el, [0, 0], root);
  const X = lx + hole.x, Y = ly + hole.y, zoom = (Math.hypot(W, H) / 2 / Math.min(...hole.edge.map((p) => Math.hypot(...p)))) * 1.15;
  const o = { p: 0 };
  gsap.set(next, { clipPath: "circle(0px at 0 0)" });
  tl.set(el, { transformOrigin: `${X - ex}px ${Y - ey}px` }, 0);
  tl.to(o, { p: 1, duration: d, ease, onUpdate: () => {
    const k = Math.exp(Math.log(zoom) * o.p), c = 1 - Math.pow(1 - o.p, 3), x = X + (W / 2 - X) * c, y = Y + (H / 2 - Y) * c;
    gsap.set(el, { x: x - X, y: y - Y, scale: k });
    next.style.clipPath = o.p <= 0 ? "circle(0px at 0 0)" : o.p >= 1 ? "none" : `polygon(${hole.edge.map(([u, v]) => `${(x + u * k).toFixed(1)}px ${(y + v * k).toFixed(1)}px`).join(",")})`;
  } }, t0);
  tl.fromTo(next.firstElementChild || next, { scale: 0.7 }, { scale: 1, duration: d * 1.2, ease: "power2.out" }, t0);
  tl.set(el, { opacity: 0 }, t0 + d);
  if (cue) kCue(tl, "whoosh", t0 + d * 0.5);
  return t0 + d;
}

/* Where a box really is: its centre on the page and how its content is turned and scaled (2D), all its parents counted. */
function kPlace(el) {
  let m = new DOMMatrix();
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.transform !== "none") m = new DOMMatrix(s.transform).multiply(m);
    if (s.scale !== "none") { const [x, y = x] = s.scale.split(" ").map(Number); m = new DOMMatrix([x, 0, 0, y, 0, 0]).multiply(m); }
    if (s.rotate !== "none") m = new DOMMatrix().rotate(parseFloat(s.rotate)).multiply(m);
  }
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, a: m.a, b: m.b, c: m.c, d: m.d };
}

/* The deepest point of a letter's ink, in px of its box, and the radius of ink around it. */
function kDeep(s) {
  const cs = getComputedStyle(s), size = parseFloat(cs.fontSize), n = 260, k = 150 / size, c = Object.assign(document.createElement("canvas"), { width: n, height: n }), g = c.getContext("2d", { willReadFrequently: true });
  g.font = `${cs.fontStyle} ${cs.fontWeight} 150px ${cs.fontFamily}`; const wide = parseFloat((cs.fontVariationSettings.match(/"wdth" ([\d.]+)/) || [0, cs.fontStretch])[1]), names = { 62.5: "extra-condensed", 75: "condensed", 87.5: "semi-condensed", 100: "normal", 112.5: "semi-expanded", 125: "expanded" };
  g.fontStretch = names[Object.keys(names).reduce((m, v) => (Math.abs(v - wide) < Math.abs(m - wide) ? v : m))]; // a canvas knows the widths by name
  g.fillText(s.textContent, 30, 190);
  const a = g.getImageData(0, 0, n, n).data, ink = (x, y) => a[((y | 0) * n + (x | 0)) * 4 + 3] > 128, rays = Array.from({ length: 24 }, (_, i) => [Math.cos((i * Math.PI) / 12), Math.sin((i * Math.PI) / 12)]);
  let best = { r: 0 };
  for (let y = 2; y < n - 2; y += 2) for (let x = 2; x < n - 2; x += 2) if (ink(x, y)) {
    let r = Infinity; for (const [u, v] of rays) { let d = 1; while (d < r && ink(x + u * d, y + v * d)) d += 1; r = Math.min(r, d); if (r <= best.r) break; }
    if (r > best.r) best = { x, y, r };
  }
  if (!best.r) throw new Error(`kDeep: "${s.textContent}" has no ink`);
  return { x: (best.x - 30) / k, y: (best.y - 190) / k, r: (best.r - 1) / k }; // from the left of the box, and from the baseline
}

/* INSIDE: a film, a photograph or a whole scene seen through the letters of a word, whatever the letters do: every move of this
   file on the word (kDrop, kVary, kShove, kScatter...) carries the window with it. el: the word, set large and heavy; plate: the
   box that holds the <video> (position: absolute, over the word's place, behind nothing that hides it). The letters keep their
   place in the page and lose their ink. Flat moves only (no rotateX, rotateY, no mask on the letters). Once per plate. */
function kInside(tl, el, plate) {
  if (typeof el === "string") el = document.querySelector(el);
  if (typeof plate === "string") plate = document.querySelector(plate);
  if (plate.__inside) return plate.__inside;
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), clip = document.createElementNS(NS, "clipPath"), id = `k-inside-${document.querySelectorAll("[data-k-inside]").length}`;
  svg.setAttribute("data-k-inside", ""); svg.setAttribute("aria-hidden", "true"); svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
  clip.id = id; clip.setAttribute("clipPathUnits", "userSpaceOnUse"); svg.appendChild(clip); plate.before(svg);
  const letters = kLetters(el).map((s) => {
    const cs = getComputedStyle(s), t = document.createElementNS(NS, "text"), dot = document.createElement("i");
    t.textContent = s.textContent; for (const k of ["fontFamily", "fontSize", "fontWeight", "fontStretch", "fontStyle", "fontFeatureSettings", "fontVariationSettings", "fontKerning"]) t.style[k] = cs[k];
    clip.appendChild(t);
    dot.style.cssText = "display:inline-block;width:0;height:0"; s.appendChild(dot); // an empty box sits on the baseline
    const p = kPlace(s), q = kPlace(dot), det = p.a * p.d - p.b * p.c, base = (p.a * (q.y - p.y) - p.b * (q.x - p.x)) / det; dot.remove();
    return { s, t, base }; // the baseline, from the middle of the box
  });
  el.style.color = "transparent"; el.style.webkitTextFillColor = "transparent"; el.setAttribute("data-layout-ignore", ""); // the ink is the plate's: the check would say the word is hidden
  const state = plate.__inside = { full: () => false, letters, paint() {
    if (state.full()) { plate.style.clipPath = "none"; return; }
    const w = kPlace(plate), box = plate.getBoundingClientRect(), W = plate.offsetWidth, H = plate.offsetHeight, inv = new DOMMatrix([w.a, w.b, w.c, w.d, 0, 0]).inverse();
    for (const { s, t, base } of letters) {
      const cs = getComputedStyle(s); let seen = cs.visibility !== "hidden"; for (let n = s; seen && n && n !== document.body; n = n.parentElement) seen = +getComputedStyle(n).opacity >= 0.5;
      t.style.display = seen && box.width ? "" : "none"; if (!seen) continue;
      const p = kPlace(s), m = inv.multiply(new DOMMatrix([p.a, p.b, p.c, p.d, p.x - w.x, p.y - w.y])), x = -parseFloat(cs.width) / 2;
      if (t.style.fontVariationSettings !== cs.fontVariationSettings) t.style.fontVariationSettings = cs.fontVariationSettings;
      if (t.style.fontWeight !== cs.fontWeight) t.style.fontWeight = cs.fontWeight;
      t.setAttribute("transform", `matrix(${[m.a, m.b, m.c, m.d, m.e + W / 2 + m.a * x + m.c * base, m.f + H / 2 + m.b * x + m.d * base].map((v) => v.toFixed(4)).join(" ")})`);
    }
    plate.style.clipPath = `url(#${id})`;
  } };
  const was = tl.eventCallback("onUpdate");
  tl.eventCallback("onUpdate", (...a) => { if (was) was(...a); state.paint(); }); // after every tween of the frame
  state.paint();
  return state;
}

/* OPEN: the camera goes into the ink of one letter until what is inside has the whole frame; back: true, the reverse: the film
   fills the frame, and draws back into the word. letter: index in the word (spaces not counted), the one with the widest stroke. */
function kOpen(tl, el, letter, plate, t0, d = 1.2, { back = false, ease = "power2.inOut", cue = true } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const inside = kInside(tl, el, plate), root = document.querySelector("[data-composition-id]"), W = root.offsetWidth, H = root.offsetHeight;
  const { s, base } = inside.letters[letter], deep = kDeep(s), [lx, ly] = kSet(s, [0, 0.5], root), [ex, ey] = kSet(el, [0, 0], root);
  const X = lx + deep.x, Y = ly + base + deep.y, zoom = (Math.hypot(W, H) / 2 / deep.r) * 1.06, o = { p: back ? 1 : 0 };
  tl.set(el, { transformOrigin: `${X - ex}px ${Y - ey}px` }, 0);
  const pose = () => { const k = Math.exp(Math.log(zoom) * o.p), c = 1 - Math.pow(1 - o.p, 3); gsap.set(el, { x: (W / 2 - X) * c, y: (H / 2 - Y) * c, scale: k }); };
  const was = inside.full; inside.full = () => was() || o.p >= 1;
  tl.fromTo(o, { p: back ? 1 : 0 }, { p: back ? 0 : 1, duration: d, ease, immediateRender: back, onUpdate: pose, onStart: pose }, t0);
  if (back) pose();
  inside.paint();
  if (cue) kCue(tl, "whoosh", t0 + d * 0.5, { dur: d });
  return t0 + d;
}

/* A copy of a line, for show: no id, hidden from screen readers, allowed to bleed, and it keeps the look the id gave it. */
function kCopy(el) {
  const c = el.cloneNode(true), s = getComputedStyle(el);
  for (const k of ["font", "fontVariationSettings", "letterSpacing", "textTransform", "whiteSpace", "color"]) c.style[k] = s[k];
  c.removeAttribute("id"); c.setAttribute("aria-hidden", "true"); c.setAttribute("data-frame-ok", "");
  return c;
}

/* ECHO: rows of the same word above and below it, each a little later than the one before (a crowd, insistence, a refrain).
   The copies are aria-hidden and marked data-frame-ok: they may bleed. They collapse back into the word at `out`. */
function kEcho(tl, el, t0, { rows = 3, gap = 0.92, lag = 0.05, dim = 0.55, out = null } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const h = el.offsetHeight * gap, copies = [];
  for (let i = 1; i <= rows; i++) for (const side of [-1, 1]) {
    const c = kCopy(el);
    c.style.cssText += `;position:absolute;left:${el.offsetLeft}px;top:${el.offsetTop}px;width:${el.offsetWidth}px;margin:0`;
    el.before(c);
    copies.push({ c, i, side });
  }
  copies.forEach(({ c, i, side }) => {
    gsap.set(c, { opacity: 0 });
    tl.set(c, { opacity: Math.pow(dim, i) }, t0 + i * lag);
    tl.fromTo(c, { y: 0 }, { y: side * i * h, ...kSpring(0.45, 0.18), immediateRender: false }, t0 + i * lag);
    if (out != null) tl.to(c, { y: 0, duration: 0.28, ease: "power3.in" }, out + (rows - i) * lag).set(c, { opacity: 0 }, out + (rows - i) * lag + 0.28);
  });
  return t0 + rows * lag + kSpring(0.45, 0.18).duration;
}

/* FIT: the size at which a line takes `share` of the stage's width (0.6 to 0.9 for a word alone). Call it after the fonts, before kLetters. Returns px. */
function kFit(el, share = 0.8) {
  if (typeof el === "string") el = document.querySelector(el);
  const stage = el.closest("[data-composition-id]") || document.body;
  Object.assign(el.style, { whiteSpace: "nowrap", width: "max-content" });
  const size = parseFloat(getComputedStyle(el).fontSize) * share * stage.clientWidth / el.offsetWidth;
  el.style.fontSize = size + "px";
  return size;
}

/* Distance covered at t by something whose speed goes through `keys` ([[seconds, px per second], ...], straight lines between
   them, constant before and after). A formula, not a sum: exact in any order of frames. */
function kTravel(keys) {
  const at = [0];
  for (let i = 1; i < keys.length; i++) at[i] = at[i - 1] + (keys[i][0] - keys[i - 1][0]) * (keys[i][1] + keys[i - 1][1]) / 2;
  return (t) => {
    let i = keys.findIndex(([k]) => k > t) - 1;
    if (i < -1) i = keys.length - 1;                                      // after the last key
    if (i < 0) return (t - keys[0][0]) * keys[0][1];                      // before the first
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1] || [t0 + 1, v0], u = t - t0;
    return at[i] + u * v0 + (u * u * (v1 - v0)) / (2 * (t1 - t0));
  };
}

/* BELT: a sentence that cannot stop, on an endless belt between t0 and t1. `speed`: px per second, or keys in film time
   ([[2, 500], [4, 2600], [4.2, 0]]: it races, then dies). Copies fill the frame; they are aria-hidden and may bleed. */
function kBelt(tl, el, t0, t1, { speed = 900, gap = 0.35 } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const stage = el.closest("[data-composition-id]") || document.body;
  Object.assign(el.style, { whiteSpace: "nowrap", width: "max-content" });
  const period = el.offsetWidth + gap * parseFloat(getComputedStyle(el).fontSize), n = Math.ceil(stage.clientWidth / period) + 1;
  const all = [el];
  for (let i = 1; i <= n; i++) all.push(el.parentElement.appendChild(kCopy(el)));
  all.forEach((e) => { e.setAttribute("data-frame-ok", ""); Object.assign(e.style, { position: "absolute", left: "0", top: el.offsetTop + "px", margin: "0" }); });
  const run = kTravel(Array.isArray(speed) ? speed : [[t0, speed]]), clock = { t: t0 };
  const place = () => { const x = -((((run(clock.t) - run(t0)) % period) + period) % period); all.forEach((e, i) => gsap.set(e, { x: x + i * period })); };
  place();
  tl.set(all, { opacity: 0 }, 0).set(all, { opacity: 1 }, t0).to(clock, { t: t1, duration: t1 - t0, ease: "none", onUpdate: place }, t0).set(all, { opacity: 0 }, t1);
  return t1;
}
