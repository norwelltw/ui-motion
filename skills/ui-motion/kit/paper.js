/* paper.js - things that were not drawn by a program: photographs cut out with scissors, torn paper, print, a marker line.

   Each call returns a canvas with a transparent ground: lay it in the page, or give it to S.paper() of kit/stage.js, where it bends,
   casts a real shadow and moves on twos. Needs kit/motion.js (kRand, kDistance, kCoverage). Read references/paper.md first.
   The pictures come from scripts/things.mjs, which finds free ones, cuts them out and writes down their source. */
window.Paper = (() => {
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const sheet = (w, h) => Object.assign(document.createElement("canvas"), { width: Math.ceil(w), height: Math.ceil(h) });
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

  /** Smooth noise along a line: one value per `x`, -1..1, the same for the same seed. */
  function wobble(seed) {
    const rnd = kRand(seed), v = Array.from({ length: 256 }, () => rnd() * 2 - 1);
    return (x) => { const i = Math.floor(x), f = x - i, k = f * f * (3 - 2 * f); return v[i & 255] * (1 - k) + v[(i + 1) & 255] * k; };
  }

  /** load(url, max) → the picture on a canvas, trimmed to what is not transparent, `max` px at most on its long side. */
  async function load(url, max = 1600) {
    const img = new Image(); img.src = url;
    await img.decode().catch(() => { throw new Error(`paper.js: could not read ${url}`); });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = sheet(img.naturalWidth * k, img.naturalHeight * k), g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, c.width, c.height);
    const { data } = g.getImageData(0, 0, c.width, c.height); let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
    for (let y = 0, i = 3; y < c.height; y++) for (let x = 0; x < c.width; x++, i += 4) if (data[i] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) throw new Error(`paper.js: ${url} is empty`);
    const out = sheet(x1 - x0 + 1, y1 - y0 + 1); out.getContext("2d").drawImage(c, -x0, -y0);
    return out;
  }

  /** print(img, { how, ink, second, cell, angle, light }) → the picture as a press would give it, on nothing: the paper shows between the dots.
      how: "photo" (its own colours, a little harder), "mono" (one ink, continuous), "halftone" (one ink, dots), "riso" (two inks, dots, slightly out of register).
      cell: size of a dot in px of the picture. light: -1 darker .. 1 lighter. */
  function print(img, { how = "halftone", ink = "#17161a", second = "#ff4f2e", cell = 0, angle = 45, light = 0 } = {}) {
    const w = img.width, h = img.height, out = sheet(w, h), g = out.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const im = g.getImageData(0, 0, w, h), p = im.data, L = new Float32Array(w * h), seen = [];
    for (let i = 0; i < L.length; i++) { L[i] = (0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2]) / 255; if (p[i * 4 + 3] > 200 && i % 7 === 0) seen.push(L[i]); }
    seen.sort((a, b) => a - b); // the picture uses the whole range, whatever its exposure
    const lo = seen[Math.floor(seen.length * 0.02)] ?? 0, hi = Math.max(lo + 0.05, seen[Math.floor(seen.length * 0.98)] ?? 1);
    const tone = (i) => clamp((L[i] - lo) / (hi - lo)) ** Math.exp(-light * 0.9);
    if (how === "photo") {
      const k = 1 / (hi - lo);
      for (let i = 0; i < L.length; i++) { const t = tone(i), s = t * t * (3 - 2 * t) * 0.35 + t * 0.65; for (let c = 0; c < 3; c++) p[i * 4 + c] = clamp(s + ((p[i * 4 + c] / 255 - L[i]) * Math.min(k, 1.6))) * 255; }
      g.putImageData(im, 0, 0); return out;
    }
    const size = cell || Math.max(5, Math.round(Math.max(w, h) / 130)), A = rgb(ink), B = rgb(second);
    /* Round dots on a turned grid: the coverage of a dot follows the tone, its edge is one pixel soft. */
    const dots = (deg, dx, dy) => { const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
      return (x, y, dark) => { const u = ((x + dx) * c + (y + dy) * s) / size, v = ((y + dy) * c - (x + dx) * s) / size; return clamp((dark - (0.5 - 0.25 * (Math.cos(2 * Math.PI * u) + Math.cos(2 * Math.PI * v)))) * size * 0.55 + 0.5); }; };
    const one = dots(angle, 0, 0), two = dots(angle + 30, size * 0.35, -size * 0.25), off = Math.round(size * 0.3);
    const a = new Uint8Array(w * h); for (let i = 0; i < a.length; i++) a[i] = p[i * 4 + 3];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, d = 1 - tone(i);
      let k1, k2 = 0;
      if (how === "mono") k1 = d ** 1.15;
      else if (how === "riso") { const j = Math.min(h - 1, y + off) * w + Math.min(w - 1, x + off); k1 = one(x, y, clamp(d * 1.5 - 0.5)); k2 = two(x, y, clamp((1 - tone(a[j] ? j : i)) * 1.35)); }
      else k1 = one(x, y, d);
      const all = k1 + k2 * (1 - k1), n = all || 1; // the dark ink lies over the other one
      for (let c = 0; c < 3; c++) p[i * 4 + c] = (A[c] * k1 + B[c] * k2 * (1 - k1)) / n;
      p[i * 4 + 3] = a[i] * all;
    }
    g.putImageData(im, 0, 0); return out;
  }

  /** The outline of a field where it crosses zero (positive inside), as closed loops of points, longest first. */
  function loops(f, w, h) {
    const next = new Map(), at = (x, y) => f[y * w + x], key = (x, y, down) => (y * w + x) * 2 + down;
    const cut = (x, y, down) => { const a = at(x, y), b = down ? at(x, y + 1) : at(x + 1, y), k = a / (a - b); return down ? [x, y + k] : [x + k, y]; };
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
      const c = [at(x, y) > 0, at(x + 1, y) > 0, at(x + 1, y + 1) > 0, at(x, y + 1) > 0], e = [[x, y, 0], [x + 1, y, 1], [x, y + 1, 0], [x, y, 1]], ins = [], outs = [];
      for (let k = 0; k < 4; k++) if (c[k] !== c[(k + 1) % 4]) (c[k] ? outs : ins).push(e[k]);
      outs.forEach((o, k) => next.set(key(...o), { from: o, to: ins[k] }));
    }
    const all = [];
    while (next.size) { const [start] = next.keys(), loop = []; for (let k = start; next.has(k);) { const s = next.get(k); next.delete(k); loop.push(cut(...s.from)); k = key(...s.to); } if (loop.length > 8) all.push(loop); }
    return all.sort((a, b) => b.length - a.length);
  }
  const area = (p) => p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0) / 2;

  /** How far a torn edge strays, in widths of the border: long waves, now and then a bite, a little fuzz. inset: the printed layer, which lets go before the fibres. */
  const ragged = (seed) => { const a = wobble(seed), b = wobble(seed + 7), c = wobble(seed + 13);
    return (u, inset = 0) => a(u * 0.45) * 0.42 + b(u * 1.3) ** 3 * 0.55 + c(u * 5) * 0.07 - inset * (0.12 + 0.75 * Math.max(0, a(u * 0.3 + 90)) + 0.12 * Math.abs(c(u * 3 + 50))); };

  /** Fewer points, at most `eps` away from the line: the straight snips of a pair of scissors. */
  function snip(pts, eps) {
    const keep = new Uint8Array(pts.length), todo = [[0, pts.length - 1]]; keep[0] = keep[pts.length - 1] = 1;
    while (todo.length) {
      const [a, b] = todo.pop(), [x0, y0] = pts[a], dx = pts[b][0] - x0, dy = pts[b][1] - y0, l = Math.hypot(dx, dy); let far = 0, k = -1;
      for (let i = a + 1; i < b; i++) { const d = l > 1e-6 ? Math.abs((pts[i][0] - x0) * dy - (pts[i][1] - y0) * dx) / l : Math.hypot(pts[i][0] - x0, pts[i][1] - y0); if (d > far) { far = d; k = i; } }
      if (far > eps) { keep[k] = 1; todo.push([a, k], [k, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }

  /** Fibres and specks: what makes a white area read as paper once it is lit. */
  function grain(g, w, h, seed, much = 0.05) {
    const n = 256, t = sheet(n, n), q = t.getContext("2d"), im = q.createImageData(n, n), rnd = kRand(seed + 91);
    for (let i = 0; i < n * n; i++) { const v = rnd(); im.data[i * 4 + 3] = v > 0.5 ? (v - 0.5) * 2 * much * 255 : 0; }
    q.putImageData(im, 0, 0); q.strokeStyle = `rgba(0,0,0,${much * 0.9})`; q.lineWidth = 0.8;
    for (let i = 0; i < 60; i++) { const x = rnd() * n, y = rnd() * n, a = rnd() * 7; q.beginPath(); q.moveTo(x, y); q.quadraticCurveTo(x + 6 * Math.cos(a), y + 6 * Math.sin(a), x + 13 * Math.cos(a + 0.7), y + 13 * Math.sin(a + 0.7)); q.stroke(); }
    g.fillStyle = g.createPattern(t, "repeat"); g.fillRect(0, 0, w, h);
  }

  /** cut(img, { edge, border, paper, seed, holes }) → the picture on its piece of paper.
      edge: "scissors" (short straight snips), "torn" (white fibres), "clean" (the exact outline: no paper seen).
      border: the paper left around the thing, as a share of its long side. holes: also cut the inside of a handle. */
  function cut(img, { edge = "scissors", border = edge === "torn" ? 0.03 : 0.018, paper = "#fbf8f0", seed = 1, holes = false } = {}) {
    const long = Math.max(img.width, img.height), b = Math.max(2, border * long), m = Math.ceil(b * 2 + 4), w = img.width + 2 * m, h = img.height + 2 * m;
    const out = sheet(w, h), g = out.getContext("2d");
    if (edge === "clean") { g.drawImage(img, m, m); return Object.assign(out, { paper, text: img.text }); }
    // the outline is looked for on a small copy: a hand does not follow a hair
    const k = Math.min(1, 520 / Math.max(w, h)), sw = Math.ceil(w * k), sh = Math.ceil(h * k), small = sheet(sw, sh), q = small.getContext("2d", { willReadFrequently: true });
    q.drawImage(img, m * k, m * k, img.width * k, img.height * k);
    const d = kDistance(kCoverage(small), sw, sh), f = Float32Array.from(d, (v) => b * k - v), r = Math.max(1, Math.round(b * k * 0.7)), t = new Float32Array(f.length);
    for (const [step, along, across] of [[1, sw, sh], [sw, sh, sw]]) { // rounds the corners a blade cannot follow
      for (let y = 0; y < across; y++) for (let x = 0; x < along; x++) { let s = 0; for (let j = -r; j <= r; j++) s += f[(step === 1 ? y * sw : y) + clamp(x + j, 0, along - 1) * step]; t[(step === 1 ? y * sw : y) + x * step] = s / (2 * r + 1); }
      f.set(t);
    }
    for (let x = 0; x < sw; x++) f[x] = f[(sh - 1) * sw + x] = -1; for (let y = 0; y < sh; y++) f[y * sw] = f[y * sw + sw - 1] = -1;
    const found = loops(f, sw, sh); if (!found.length) throw new Error("paper.js: nothing to cut out in this picture");
    const way = Math.sign(area(found[0])), rnd = kRand(seed), tear = ragged(seed);
    const shape = (p, inset) => { // inset: how far inside the paper's edge the printed layer stops
      let run = 0;
      p.forEach(([x, y], i) => {
        const [ax, ay] = p[(i + p.length - 1) % p.length], [bx, by] = p[(i + 1) % p.length], l = Math.hypot(bx - ax, by - ay) || 1; run += Math.hypot(x - ax, y - ay);
        const e = edge === "torn" ? tear(run / (b * k), inset) * b * k : 0;
        const u = (x + way * ((by - ay) / l) * e) / k, v = (y - way * ((bx - ax) / l) * e) / k;
        i ? g.lineTo(u, v) : g.moveTo(u, v);
      });
      g.closePath();
    };
    const parts = found.filter((p) => Math.sign(area(p)) === way || holes).map((p) => (edge === "torn" ? p : snip([...p, p[0]], b * k * 0.16).slice(0, -1).map(([x, y]) => [x + (rnd() - 0.5) * b * k * 0.12, y + (rnd() - 0.5) * b * k * 0.12])));
    const region = (inset) => { g.beginPath(); parts.forEach((p) => shape(p, inset)); };
    region(0); g.fillStyle = paper; g.fill("evenodd");
    g.save(); region(0); g.clip("evenodd"); grain(g, w, h, seed); g.restore();
    g.save(); region(edge === "torn" ? 1 : 0); g.clip("evenodd"); g.drawImage(img, m, m); g.restore();
    return Object.assign(out, { paper, text: img.text });
  }

  /** strip(text, { font, px, ink, paper, pad, edge, seed }) → words printed on a piece of paper; without text, a piece of tape or a scrap of `w` × `h`.
      font: a CSS font without its size, "800 Archivo". px: height of a capital, in px of the canvas. */
  function strip(text, { font = "800 Archivo", px = 120, ink = "#17161a", paper = "#fbf8f0", pad = 0.42, edge = "scissors", seed = 1, stretch, w = 600, h = 120, line = 1.28 } = {}) {
    const probe = sheet(1, 1).getContext("2d"), set = (g, size) => { const f = font.match(/^((?:(?:normal|italic|oblique|bold|\d{3})\s+)*)(.+)$/); g.font = `${f[1]}${size}px ${/["',]/.test(f[2]) ? f[2] : `"${f[2]}"`}`; if (stretch) g.fontStretch = stretch; };
    const lines = String(text || "").split("\n"); set(probe, 100);
    const size = (px * 100) / probe.measureText("H").actualBoundingBoxAscent; set(probe, size);
    if (text) { w = Math.max(...lines.map((s) => probe.measureText(s).width)) + 2 * pad * px; h = px * (1 + 2 * pad + (lines.length - 1) * line); }
    const rnd = kRand(seed), sk = () => (rnd() - 0.5) * px * 0.12, tear = ragged(seed), m = Math.ceil(px * 0.2 + 6), face = sheet(w + 2 * m, h + 2 * m), g = face.getContext("2d");
    const p = [[m + sk(), m + sk()], [m + w + sk(), m + sk()], [m + w + sk(), m + h + sk()], [m + sk(), m + h + sk()]];
    const side = (inset) => { g.beginPath(); p.forEach(([x, y], i) => { // four sides: straight, or torn at both ends
      const [u, v] = p[(i + 1) % 4], n = edge === "torn" && i % 2 ? 40 : 1, l = Math.hypot(u - x, v - y), nx = (v - y) / l, ny = -(u - x) / l;
      for (let j = 0; j < n; j++) { const q = j / n, e = n > 1 && j ? tear(i * 50 + (q * l) / (px * 0.16), inset) * px * 0.16 : 0; const X = x + (u - x) * q + nx * e, Y = y + (v - y) * q + ny * e; i || j ? g.lineTo(X, Y) : g.moveTo(X, Y); }
    }); g.closePath(); };
    side(0); g.fillStyle = edge === "torn" ? "#fffdf8" : paper; g.fill();
    if (edge === "torn") { side(1); g.fillStyle = paper; g.fill(); }
    g.save(); side(0); g.clip(); grain(g, face.width, face.height, seed); g.restore();
    set(g, size); g.fillStyle = ink; lines.forEach((s, i) => g.fillText(s, m + pad * px, m + pad * px + px * (1 + i * line)));
    return Object.assign(face, { paper, text: text || "" });
  }

  /** split(face, { from, to, edge, seed }) → [left, right]: one paper in two, on two canvases of the same size as before, so that the halves start where the whole was.
      The print of the left half hides the white fibres of the right one: lay it above, and nothing shows until it opens.
      from, to: the ends of the line, as shares of the width and the height. edge: "torn" or "scissors". */
  function split(face, { from = [0.5, 0], to = [0.5, 1], edge = "torn", seed = 1 } = {}) {
    const w = face.width, h = face.height, x0 = from[0] * w, y0 = from[1] * h, dx = to[0] * w - x0, dy = to[1] * h - y0, l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l, far = 2 * (w + h), b = Math.max(w, h) * 0.02, tear = ragged(seed), n = edge === "torn" ? 160 : 5, rnd = kRand(seed);
    const line = (inset) => Array.from({ length: n + 1 }, (_, i) => { const q = i / n, e = edge === "torn" ? tear((q * l) / b, inset) * b : i % n ? (rnd() - 0.5) * b * 0.3 : 0; return [x0 + dx * q + nx * e, y0 + dy * q + ny * e]; });
    return [1, -1].map((side) => { // side 1: the side of the normal; its print hangs over the white fibres that the other half keeps
      const c = sheet(w, h), g = c.getContext("2d"), region = (pts) => { g.beginPath(); g.moveTo(x0 - (dx / l) * far, y0 - (dy / l) * far); pts.forEach((p) => g.lineTo(...p)); g.lineTo(x0 + dx + (dx / l) * far, y0 + dy + (dy / l) * far); g.lineTo(x0 + dx + ((dx / l) + nx * side) * far, y0 + dy + ((dy / l) + ny * side) * far); g.lineTo(x0 + (nx * side - dx / l) * far, y0 + (ny * side - dy / l) * far); g.closePath(); };
      g.save(); region(line(side > 0 ? 1 : 0)); g.clip(); g.drawImage(face, 0, 0);
      if (edge === "torn" && side < 0) { g.globalCompositeOperation = "source-atop"; g.fillStyle = "#fffdf8"; g.fillRect(0, 0, w, h); g.globalCompositeOperation = "source-over"; region(line(1)); g.clip(); g.drawImage(face, 0, 0); }
      g.restore(); return Object.assign(c, { paper: face.paper, text: face.text });
    });
  }

  /** hand(text, { face, size, seed, line }) → { d, words }: the text as the strokes of somebody who writes, in their order, for marker(), S.marker() or an SVG path.
      face: "note" (quick, upright), "letter" (round), "card" (formal). size: the height of a capital, px. "\n": the next line, `line` sizes lower. Needs kit/vendor/hands.js.
      words: [{ text, from, to }], the parts of draw(k) that write each. No letter comes twice the same. */
  function hand(text, { face = "letter", size = 120, seed = 1, line = 2.1 } = {}) {
    if (!window.HANDS?.[face]) throw new Error(window.HANDS ? `paper.js: no hand called "${face}" (${Object.keys(HANDS).join(", ")})` : "paper.js: Paper.hand() needs kit/vendor/hands.js");
    const read = (ch) => { const [adv, ...s] = HANDS[face][ch].split("|"); return [+adv, s.map((q) => q.split(" ").map((p) => p.split(",").map(Number)))]; };
    const tall = Math.max(...read("H")[1].flat().map((p) => p[1])), k = size / tall, rnd = kRand(seed), some = (a) => (rnd() * 2 - 1) * a, words = [], out = [];
    let x = 0, y = 0, long = 0, word = null;
    for (const ch of text.replace(/œ/g, "oe").replace(/Œ/g, "OE").replace(/[’‘]/g, "'").replace(/…/g, "...").replace(/[\u00a0\u202f]/g, " ")) {
      if (/\s/.test(ch)) { word = null; if (ch === "\n") { x = 0; y += size * line; } else x += read(" ")[0] * k * (1 + some(0.12)); continue; }
      if (!HANDS[face][ch]) throw new Error(`paper.js: the hand "${face}" has no "${ch}"`);
      if (!word) words.push((word = { text: "", from: long, to: long }));
      const [adv, strokes] = read(ch), big = k * (1 + some(0.035)), lean = some(0.03), up = some(0.018) * size;
      for (const s of strokes) {
        const q = s.map(([u, v]) => [x + (u + v * lean) * big, y + up - v * big]), n = q.length - 1, f = (p) => p.map((v) => v.toFixed(1)).join(" "), mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (n < 1) q.push([q[0][0] + size * 0.02, q[0][1] + size * 0.02]);
        let d = `M${f(q[0])}`;
        for (let i = 1; i < q.length; i++) {
          long += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
          if (i >= n) { d += `L${f(q[i])}`; continue; }
          const [a, b, c] = [q[i - 1], q[i], q[i + 1]], turn = Math.abs(((Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
          d += turn < 1.2 ? `L${f(mid(a, b))}Q${f(b)} ${f(mid(b, c))}` : `L${f(b)}`; // the points of the letter are joined by a curve, except where the pen turns back
        }
        out.push(d);
      }
      word.text += ch; word.to = long; x += adv * big;
    }
    return { d: out.join(""), words: words.map((w) => ({ text: w.text, from: w.from / long, to: w.to / long })) };
  }

  /** marker(d, { width, color, seed, shake, dry }) → { canvas, draw(k) }: a path drawn by a hand with a felt pen, from 0 to 1. d: an SVG path, in px.
      The hand slows down in the turns and presses harder there; it never follows the path exactly; the pen dries at the end of a stroke. */
  function marker(d, { width = 14, color = "#17161a", seed = 1, shake = 1, dry = 0.5 } = {}) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path"), strokes = []; path.setAttribute("d", d);
    const total = path.getTotalLength(), step = Math.max(1, width / 7), a = wobble(seed), b = wobble(seed + 3), c = wobble(seed + 5);
    let last = null, box = [Infinity, Infinity, -Infinity, -Infinity];
    for (let s = 0; s <= total; s += step) {
      const p = path.getPointAtLength(s);
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > step * 2) strokes.push([]); // the pen was lifted
      const x = p.x + a(s / (width * 9)) * width * 0.35 * shake, y = p.y + b(s / (width * 9)) * width * 0.35 * shake;
      strokes.at(-1).push([x, y]); last = p; box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
    }
    const m = width * 1.5, canvas = sheet(box[2] - box[0] + 2 * m, box[3] - box[1] + 2 * m), g = canvas.getContext("2d"), count = strokes.reduce((n, s) => n + s.length, 0), rnd = kRand(seed), hair = Array.from({ length: 9 }, () => [rnd() * 2 - 1, rnd()]);
    const turn = (s, i) => { const p = s[Math.max(0, i - 6)], q = s[i], r = s[Math.min(s.length - 1, i + 6)]; let v = Math.atan2(r[1] - q[1], r[0] - q[0]) - Math.atan2(q[1] - p[1], q[0] - p[0]); v = Math.abs(((v + 3 * Math.PI) % (2 * Math.PI)) - Math.PI); return Math.min(1, v); };
    const weight = strokes.map((s) => s.map((_, i) => width * (0.82 + 0.2 * turn(s, i) + 0.13 * c(i / 22)) * (s.length < 12 ? 1 : clamp(0.45 + i / 5) * clamp(0.35 + (s.length - 1 - i) / 9)))); // a dot is pressed, a line is thrown
    const draw = (k) => {
      g.clearRect(0, 0, canvas.width, canvas.height); g.save(); g.translate(m - box[0], m - box[1]); g.strokeStyle = color; g.lineCap = "round";
      let left = Math.round(clamp(k) * count);
      strokes.forEach((s, n) => {
        const end = Math.min(left, s.length); left -= end;
        for (let i = 1; i < end; i++) {
          g.lineWidth = weight[n][i]; g.globalCompositeOperation = "source-over"; g.beginPath(); g.moveTo(...s[i - 1]); g.lineTo(...s[i]); g.stroke();
        }
        g.globalCompositeOperation = "destination-out"; g.lineWidth = width * 0.05; // the paper shows between the hairs of a drying pen
        const from = Math.floor(s.length * (1 - 0.3 * dry));
        for (const [side, late] of hair) { const f = from + Math.floor(late * (s.length - from) * 0.7); g.beginPath(); for (let i = f; i < end; i++) { const [x, y] = s[i], [u, v] = s[i - 1] || s[i], l = Math.hypot(x - u, y - v) || 1, X = x - ((y - v) / l) * side * width * 0.42, Y = y + ((x - u) / l) * side * width * 0.42; i === f ? g.moveTo(X, Y) : g.lineTo(X, Y); } if (dry) g.stroke(); }
      });
      g.restore(); g.globalCompositeOperation = "source-over";
    };
    draw(1);
    return { canvas, draw, x: box[0] - m, y: box[1] - m };
  }

  return { load, print, cut, strip, split, hand, marker };
})();
