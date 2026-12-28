/* units.js - hundreds to thousands of units on one <canvas> that take formations: figures that stay inside the film.
   Load after GSAP and kit/motion.js; read references/pattern.md. A unit means something ("1 dot = 1 box"): counts are exact,
   no unit is lost or doubled, a fraction is drawn as a part of a unit. Every frame is a function of the timeline's time.
   Call the moves in time order, before the timeline is registered; build them after document.fonts has loaded the fonts
   that U.text() writes with. */

/* How many units stand for each value at `per` a unit: [{ full, part }], part in 0..1. exact: a remainder is an error. */
function kCounts(values, per = 1, { exact = false } = {}) {
  return values.map((v) => {
    const n = v / per, full = Math.floor(n + 1e-9), part = n - full > 1e-9 ? n - full : 0;
    if (!(v >= 0)) throw new Error("kCounts: a value below zero cannot be counted: " + v);
    if (exact && part) throw new Error(`kCounts: ${v} is not a whole number of units of ${per}`);
    return { full, part };
  });
}

/* Which unit goes to which place: two lists of [x, y] of the same length, returns to[i] for from[i]. Both clouds are cut in
   halves along their longer side, again and again, and halves are matched: paths stay short and rarely cross. Deterministic. */
function kAssign(from, to) {
  if (from.length !== to.length) throw new Error(`kAssign: ${from.length} units for ${to.length} places`);
  const out = new Array(from.length);
  const rec = (A, B) => {
    if (A.length === 1) { out[A[0]] = B[0]; return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [list, pts] of [[A, from], [B, to]]) for (const i of list) {
      x0 = Math.min(x0, pts[i][0]); x1 = Math.max(x1, pts[i][0]); y0 = Math.min(y0, pts[i][1]); y1 = Math.max(y1, pts[i][1]);
    }
    const k = x1 - x0 >= y1 - y0 ? 0 : 1;
    A.sort((i, j) => from[i][k] - from[j][k] || from[i][1 - k] - from[j][1 - k] || i - j);
    B.sort((i, j) => to[i][k] - to[j][k] || to[i][1 - k] - to[j][1 - k] || i - j);
    const half = A.length >> 1;
    rec(A.slice(0, half), B.slice(0, half));
    rec(A.slice(half), B.slice(half));
  };
  if (from.length) rec(from.map((_, i) => i), to.map((_, i) => i));
  return out;
}

/* Exactly n points, evenly spread on a lattice, inside a shape: inside(x, y) in the box { x, y, w, h }.
   Returns { points, pitch }: size the units from the pitch. */
function kFill(n, inside, box) {
  const lattice = (p) => {
    const out = [], cols = Math.floor(box.w / p), rows = Math.floor(box.h / p), x0 = box.x + (box.w - cols * p) / 2 + p / 2, y0 = box.y + (box.h - rows * p) / 2 + p / 2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (inside(x0 + c * p, y0 + r * p)) out.push([x0 + c * p, y0 + r * p]);
    return out;
  };
  let lo = 0.5, hi = Math.max(box.w, box.h), best = null, pitch = lo;
  for (let i = 0; i < 40; i++) {
    const p = (lo + hi) / 2, pts = lattice(p);
    if (pts.length >= n) { if (!best || pts.length <= best.length) { best = pts; pitch = p; } lo = p; }
    else hi = p;
  }
  if (!best) throw new Error(`kFill: the shape holds fewer than ${n} units`);
  // the surplus is taken off the edges, evenly: a hole in the middle of a shape would show
  const extra = best.length - n, edge = best.flatMap(([x, y], i) => (inside(x - pitch, y) && inside(x + pitch, y) && inside(x, y - pitch) && inside(x, y + pitch) ? [] : [i]));
  const from = edge.length >= extra ? edge : best.map((_, i) => i), step = from.length / (extra || 1);
  const gone = new Set(Array.from({ length: extra }, (_, i) => from[Math.floor((i + 0.5) * step)]));
  return { points: best.filter((_, i) => !gone.has(i)), pitch };
}

/* n units on a canvas (width and height attributes = drawing size).
   shape: "dot", "square", "grain" (salt, sand, sugar: small lit crystals), { d, box } (the brand's mark) or { chars: "01" }. color: #rrggbb. dur: the film's length.

   Formations (each a list of places; a formation with fewer places than n leaves the others to fade out):
     U.grid(box, { cols, fill, size })          rows of units, fill = dot diameter over pitch
     U.text("3,600", box, { font, stretch })    the units write a figure or a word (all n of them)
     U.shape(pathOrImage, box, { d box })       an SVG path { d, box }, or an image/canvas used as a mask (map, silhouette)
                                                loose: 0 laid on a lattice, 1 poured (0.9 for "grain")
     U.image(img, box, { keep, fill, loose })   a picture made of the units: each has the place and the colour of what it covers.
                                                img: a loaded image, a canvas, a stopped <video>. keep([r, g, b, a]): which pixels count
     U.share(k, of, box, { cols, colors })      k of `of`: group 0 then group 1; n must split exactly
     U.bars(values, box, { per, cols, colors }) one stack per value, 1 unit = per; a remainder is a partial unit
     U.line(values, box, { max, area })         along a curve, or filling under it
     U.ring(cx, cy, r0, r1, { spin, parts })    a ring that turns at `spin` rad/s once reached, cut in `parts` arcs
     U.crowd(box)                               a loose, even crowd
     U.sow(cells)                               hidden, spread inside boxes [{ x, y, w, h, color }]: where a wall was
   Moves:
     U.set(t, f)                                be in f at t
     U.to(t, f, { d, spread, from, arc, bounce, keep })  go to f; from: [x, y] of the cause, the wave starts there;
                                                arc: bend of the paths; keep: a group keeps its own units
     U.wave(t, { from, speed, amp })            a swell crosses the units: what works behind a held figure
     U.box(f, group)                            px box of a formation or of one of its groups, for HTML labels */
function kUnits(tl, canvas, { n, size = 10, color = "#111111", shape = "dot", seed = 1, dur = null, shutter = 1 / 60 } = {}) {
  if (typeof canvas === "string") canvas = document.querySelector(canvas);
  if (!(n > 0 && Number.isInteger(n))) throw new Error("kUnits: n is a whole number of units, not " + n);
  const g = canvas.getContext("2d"), W = canvas.width, H = canvas.height, rnd = kRand(seed);
  dur ??= +document.querySelector("[data-composition-id]").dataset.duration;
  const rgb = (c) => {
    const h = c.replace("#", "").replace(/^(.)(.)(.)$/, "$1$1$2$2$3$3");
    if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error("kUnits: give colours as #rrggbb, not " + c);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const jit = Array.from({ length: n }, () => [rnd(), rnd(), rnd()]);
  const base = { x: W / 2, y: H / 2, s: size, c: rgb(color), a: 0, part: 1, g: 0 };
  const units = Array.from({ length: n }, () => ({ first: base, last: base, track: [] }));
  const waves = [], said = []; // what the units write, and from when: facts.mjs reads it on the canvas

  /* formations */
  const make = (places) => {
    if (places.length > n) throw new Error(`kUnits: the formation needs ${places.length} units, there are ${n}`);
    return places.map((p) => ({ s: size, a: 1, part: 1, g: 0, ...p, c: rgb(p.color ?? color) }));
  };
  const lattice = (count, box, cols, fill = 0.62) => {
    cols ??= Math.max(1, Math.round(Math.sqrt((count * box.w) / box.h)));
    const rows = Math.ceil(count / cols), p = Math.min(box.w / cols, box.h / rows), x0 = box.x + (box.w - cols * p) / 2 + p / 2, y0 = box.y + (box.h - rows * p) / 2 + p / 2;
    return Array.from({ length: count }, (_, i) => ({ x: x0 + (i % cols) * p, y: y0 + Math.floor(i / cols) * p, s: p * fill }));
  };
  const masked = (draw, box, { fill = 0.8, count = n, color: c, keep = (px) => px[3] > 127, own = false, loose = shape === "grain" ? 0.9 : 0 } = {}) => {
    const cv = Object.assign(document.createElement("canvas"), { width: Math.ceil(box.w), height: Math.ceil(box.h) }), m = cv.getContext("2d", { willReadFrequently: true });
    draw(m, cv.width, cv.height);
    const a = m.getImageData(0, 0, cv.width, cv.height).data;
    const px = (x, y) => { const i = ((y | 0) * cv.width + (x | 0)) * 4; return a.subarray(i, i + 4); }, inside = (x, y) => x >= 0 && y >= 0 && x < cv.width && y < cv.height && keep(px(x, y));
    const { points, pitch } = kFill(count, inside, { x: 0, y: 0, w: cv.width, h: cv.height });
    const mean = (x, y) => { // the colour of what the unit covers: nine points of it
      const seen = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [x + (i * pitch) / 3, y + (j * pitch) / 3])).filter(([u, v]) => inside(u, v)).map(([u, v]) => px(u, v));
      return "#" + [0, 1, 2].map((k) => Math.round(seen.reduce((s, p) => s + p[k], 0) / seen.length).toString(16).padStart(2, "0")).join("");
    };
    return make(points.map(([x, y], i) => {
      const [a, b, k] = jit[i].map((v) => (v - 0.5) * loose); // poured, not laid: off the lattice, no two of a size
      return { x: box.x + x + a * pitch, y: box.y + y + b * pitch, s: pitch * fill * (1 + k), color: own ? mean(x, y) : c };
    }));
  };
  const F = {
    grid: (box, { cols, fill, color: c, count = n } = {}) => make(lattice(count, box, cols, fill).map((p) => ({ ...p, color: c }))),
    text: (text, box, { font = "900 100px sans-serif", stretch = "normal", ...o } = {}) => Object.assign(masked((m, w, h) => {
      m.font = font; m.fontStretch = stretch;
      const t = m.measureText(text), tw = t.actualBoundingBoxLeft + t.actualBoundingBoxRight, th = t.actualBoundingBoxAscent + t.actualBoundingBoxDescent;
      const k = Math.min(w / tw, h / th);
      m.translate((w - tw * k) / 2, (h - th * k) / 2); m.scale(k, k);
      m.fillText(text, t.actualBoundingBoxLeft, t.actualBoundingBoxAscent);
    }, box, o), { text }),
    shape: (src, box, o) => masked((m, w, h) => {
      if (!src.d) return m.drawImage(src, 0, 0, w, h);
      const [x, y, bw, bh] = src.box, k = Math.min(w / bw, h / bh);
      m.translate((w - bw * k) / 2, (h - bh * k) / 2); m.scale(k, k); m.translate(-x, -y);
      m.fill(new Path2D(src.d));
    }, box, o),
    image: (img, box, o) => masked((m, w, h) => { // the picture covers the box
      const iw = img.videoWidth || img.naturalWidth || img.width, ih = img.videoHeight || img.naturalHeight || img.height, k = Math.max(w / iw, h / ih);
      m.drawImage(img, (w - iw * k) / 2, (h - ih * k) / 2, iw * k, ih * k);
    }, box, { fill: 1, ...o, own: true }),
    share(k, of, box, { cols, fill, colors = [color, "#bbbbbb"] } = {}) {
      const part = (n * k) / of;
      if (!(k >= 0 && k <= of) || Math.abs(part - Math.round(part)) > 1e-9) throw new Error(`kUnits.share: ${k} of ${of} is not a whole number of ${n} units`);
      return make(lattice(n, box, cols, fill).map((p, i) => ({ ...p, g: i < Math.round(part) ? 0 : 1, color: colors[i < Math.round(part) ? 0 : 1] })));
    },
    bars(values, box, { per = 1, cols = 10, gap = 0.6, fill = 0.8, colors = [color], exact = false } = {}) {
      const counts = kCounts(values, per, { exact }), slots = counts.map((c) => c.full + (c.part ? 1 : 0));
      const bw = box.w / (values.length + gap * (values.length - 1)), p = Math.min(bw / cols, box.h / Math.ceil(Math.max(...slots) / cols));
      return make(slots.flatMap((count, b) => Array.from({ length: count }, (_, i) => ({
        x: box.x + b * bw * (1 + gap) + (bw - cols * p) / 2 + ((i % cols) + 0.5) * p, y: box.y + box.h - (Math.floor(i / cols) + 0.5) * p,
        s: p * fill, g: b, color: colors[b % colors.length], part: i === counts[b].full ? counts[b].part : 1,
      }))));
    },
    line(values, box, { max = Math.max(...values), area = false, fill = 0.8, width = size } = {}) {
      const at = (x) => { const u = ((x - box.x) / box.w) * (values.length - 1), i = Math.max(0, Math.min(values.length - 2, Math.floor(u))), f = u - i; return box.y + box.h - ((values[i] + (values[i + 1] - values[i]) * f) / max) * box.h; };
      if (area) { const r = kFill(n, (x, y) => y >= at(x), box); return make(r.points.map(([x, y]) => ({ x, y, s: r.pitch * fill }))); }
      const pts = values.map((v, i) => [box.x + (i / (values.length - 1)) * box.w, box.y + box.h - (v / max) * box.h]), lens = [0];
      for (let i = 1; i < pts.length; i++) lens[i] = lens[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      return make(Array.from({ length: n }, (_, i) => {
        const l = (i / Math.max(1, n - 1)) * lens.at(-1), j = Math.max(1, lens.findIndex((v) => v >= l - 1e-6)), f = (l - lens[j - 1]) / (lens[j] - lens[j - 1] || 1);
        const dx = pts[j][0] - pts[j - 1][0], dy = pts[j][1] - pts[j - 1][1], h = (jit[i][2] - 0.5) * width * 2, m = Math.hypot(dx, dy) || 1;
        return { x: pts[j - 1][0] + dx * f - (dy / m) * h, y: pts[j - 1][1] + dy * f + (dx / m) * h };
      }));
    },
    ring(cx, cy, r0, r1, { spin = 0, fill = 0.7, color: c, count = n, parts = 1, gap = 0.3 } = {}) {
      const pitch = Math.sqrt((Math.PI * (r1 * r1 - r0 * r0)) / count), lanes = Math.max(1, Math.round((r1 - r0) / pitch));
      const radii = Array.from({ length: lanes }, (_, i) => r0 + ((i + 0.5) * (r1 - r0)) / lanes), sum = radii.reduce((a, b) => a + b, 0);
      let done = 0, acc = 0;
      return make(radii.flatMap((r, lane) => {
        acc += r;
        const m = Math.round((count * acc) / sum) - done; // the lanes' counts add up to count exactly
        done += m;
        return Array.from({ length: m }, (_, i) => {
          const u = ((i + (lane % 2) / 2) / m) * parts, k = Math.floor(u); // parts: the ring is cut in that many equal arcs
          const a = ((k + (parts > 1 ? gap / 2 + (u - k) * (1 - gap) : u - k)) / parts) * 2 * Math.PI - Math.PI / 2;
          return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, s: ((r1 - r0) / lanes) * fill, color: c, spin, ox: cx, oy: cy };
        });
      }));
    },
    crowd(box, { fill = 0.55, color: c, count = n } = {}) {
      const cols = Math.ceil(Math.sqrt((count * box.w) / box.h)), rows = Math.ceil(count / cols), w = box.w / cols, h = box.h / rows;
      return make(Array.from({ length: count }, (_, i) => { // cells taken evenly, so a partial grid leaves no empty last row
        const k = Math.floor((i * cols * rows) / count);
        return { x: box.x + ((k % cols) + 0.15 + 0.7 * jit[i][0]) * w, y: box.y + (Math.floor(k / cols) + 0.15 + 0.7 * jit[i][1]) * h, s: Math.min(w, h) * fill * (0.7 + 0.6 * jit[i][2]), color: c };
      }));
    },
    sow(cells, { s = size } = {}) {
      return make(Array.from({ length: n }, (_, i) => {
        const b = cells[i % cells.length];
        return { x: b.x + b.w * (0.1 + 0.8 * jit[i][0]), y: b.y + b.h * (0.1 + 0.8 * jit[i][1]), s, a: 0, color: b.color };
      }));
    },
  };

  /* state */
  const turned = (b, u) => { // a place on a turning ring, u seconds after the unit reached it (the ring eases into its speed)
    if (!b.spin || u <= 0) return [b.x, b.y];
    const a = b.spin * (u - (1 - Math.exp(-3 * u)) / 3), c = Math.cos(a), s = Math.sin(a), x = b.x - b.ox, y = b.y - b.oy;
    return [b.ox + x * c - y * s, b.oy + x * s + y * c];
  };
  const smooth = (p) => p * p * (3 - 2 * p);
  const where = (u, t) => {
    const [rec, p] = kAt(u.track, t);
    if (!rec) { const [x, y] = turned(u.first, t); return u.first.spin ? { ...u.first, x, y } : u.first; }
    const b = rec.b, [bx, by] = turned(b, t - rec.t0 - rec.d * 0.6);
    if (p >= 1) return b.spin ? { ...b, x: bx, y: by } : b;
    const e = rec.ease(p), q = smooth(p), a = rec.a, bend = Math.sin(Math.PI * Math.min(1, Math.max(0, e))) * rec.arc;
    return {
      x: a.x + (bx - a.x) * e - (by - a.y) * bend, y: a.y + (by - a.y) * e + (bx - a.x) * bend,
      s: a.s + (b.s - a.s) * q, a: a.a + (b.a - a.a) * (a.a < b.a ? Math.min(1, p * 4) : q * q), part: a.part + (b.part - a.part) * q,
      c: a.c.map((v, k) => v + (b.c[k] - v) * q), g: b.g,
    };
  };
  let called = 0;
  const inOrder = (t0) => { if (t0 < called) throw new Error("kUnits: call the moves in time order"); called = t0; };
  const push = (unit, t0, d, b, ease, arc) => {
    while (unit.track.at(-1)?.t0 > t0) unit.track.pop(); // a new wave reaches this unit before the last one did: it goes straight to b
    unit.track.push({ t0, d, a: where(unit, t0), b, ease, arc });
    unit.last = b;
  };

  /* drawing */
  const sprites = new Map();
  const sprite = (css) => {
    let s = sprites.get(css);
    if (s) return s;
    const S = 64, list = shape.chars ? [...shape.chars] : [null];
    s = list.map((ch) => {
      const cv = Object.assign(document.createElement("canvas"), { width: S, height: S }), m = cv.getContext("2d");
      m.fillStyle = css;
      if (ch != null) { m.font = `700 ${S * 0.95}px monospace`; m.textAlign = "center"; m.textBaseline = "middle"; m.fillText(ch, S / 2, S / 2); }
      else { const [x, y, w, h] = shape.box, k = S / Math.max(w, h); m.translate((S - w * k) / 2, (S - h * k) / 2); m.scale(k, k); m.translate(-x, -y); m.fill(new Path2D(shape.d)); }
      return cv;
    });
    sprites.set(css, s);
    return s;
  };
  /* twelve crystals: an outline that takes the unit's colour, and the light on its facets, laid over it */
  const crystals = shape === "grain" && Array.from({ length: 12 }, () => {
    const S = 64, cv = Object.assign(document.createElement("canvas"), { width: S, height: S }), m = cv.getContext("2d"), sides = 5 + Math.floor(rnd() * 3), turn = rnd() * 6.28;
    const pts = Array.from({ length: sides }, (_, i) => { const a = turn + ((i + rnd() * 0.5) / sides) * 2 * Math.PI, r = 0.36 + 0.14 * rnd(); return [Math.cos(a) * r, Math.sin(a) * r]; });
    const face = (list, light) => { m.fillStyle = light > 0 ? `rgba(255,255,255,${light * 0.6})` : `rgba(0,0,0,${-light * 0.45})`; m.beginPath(); list.forEach(([x, y]) => m.lineTo((x + 0.5) * S, (y + 0.5) * S)); m.closePath(); m.fill(); };
    pts.forEach((p, i) => { const q = pts[(i + 1) % sides]; face([[0, 0], p, q], Math.cos(Math.atan2(p[1] + q[1], p[0] + q[0]) + 0.75 * Math.PI)); });
    face(pts.map(([x, y]) => [x * 0.45, y * 0.45]), 0.5);
    return { pts, light: cv };
  });
  const css = (c) => `rgb(${c.map((v) => Math.round(v / 6) * 6).join(",")})`; // few distinct colours: units of one colour are one path
  const draw = (t) => {
    g.clearRect(0, 0, W, H);
    const batch = new Map(), put = (key, style) => batch.get(key) || (batch.set(key, { ...style, items: [] }), batch.get(key));
    const live = waves.filter((w) => t > w.t0);
    for (let i = 0; i < n; i++) {
      const u = units[i], s = where(u, t);
      if (s.a < 0.01 || s.s < 0.2) continue;
      let { x, y } = s, size = s.s;
      for (const w of live) {
        const d = (Math.hypot(x - w.from[0], y - w.from[1]) - (t - w.t0) * w.speed) / w.width;
        if (d > -1 && d < 1) { const k = Math.cos((d * Math.PI) / 2) ** 2; size *= 1 + w.amp * k; y -= w.lift * k; }
      }
      const prev = u.track.length ? where(u, t - shutter) : s, dx = s.x - prev.x, dy = s.y - prev.y, far = Math.hypot(dx, dy);
      const colour = css(s.c);
      if (far > size * 0.8 && s.part === 1) { // faster than its own size in a shutter: a streak, paler as it stretches
        const alpha = Math.round(s.a * Math.max(0.3, Math.min(1, (size * 2) / (far + size))) * 10) / 10, w = Math.round(size * 2) / 2;
        put(`s${colour}${alpha}/${w}`, { line: w, colour, alpha }).items.push([x, y, dx, dy]);
      } else {
        const alpha = Math.round(s.a * 20) / 20;
        put(`f${colour}${alpha}`, { colour, alpha }).items.push([x, y, size, s.part, i]);
      }
    }
    for (const b of batch.values()) {
      g.globalAlpha = b.alpha;
      if (b.line) {
        g.strokeStyle = b.colour; g.lineWidth = b.line; g.lineCap = shape === "square" ? "square" : "round";
        g.beginPath();
        for (const [x, y, dx, dy] of b.items) { g.moveTo(x - dx, y - dy); g.lineTo(x, y); }
        g.stroke();
        continue;
      }
      g.fillStyle = b.colour;
      if (crystals) {
        g.beginPath();
        for (const [x, y, s, , i] of b.items) { crystals[i % 12].pts.forEach(([u, v], k) => g[k ? "lineTo" : "moveTo"](x + u * s, y + v * s)); g.closePath(); }
        g.fill();
        for (const [x, y, s, , i] of b.items) g.drawImage(crystals[i % 12].light, x - s / 2, y - s / 2, s, s);
        continue;
      }
      if (typeof shape === "object") {
        const imgs = sprite(b.colour);
        for (const [x, y, s, , i] of b.items) g.drawImage(imgs[i % imgs.length], x - s / 2, y - s / 2, s, s);
        continue;
      }
      g.beginPath();
      for (const [x, y, s, part] of b.items) {
        if (shape === "square") g.rect(x - s / 2, y + s / 2 - s * part, s, s * part);
        else if (part < 1) { g.moveTo(x, y); g.arc(x, y, s / 2, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * part); g.closePath(); }
        else { g.moveTo(x + s / 2, y); g.arc(x, y, s / 2, 0, 2 * Math.PI); }
      }
      g.fill();
    }
    g.globalAlpha = 1;
    canvas.dataset.says = said.findLast((s) => t >= s.t)?.text || "";
  };

  const clock = { t: 0 };
  tl.fromTo(clock, { t: 0 }, { t: dur, duration: dur, ease: "none", onUpdate: () => draw(clock.t) }, 0);

  /* moves */
  const move = (t0, f, { d = 0.8, spread = 0.5, from = null, arc = 0.12, bounce = 0.1, keep = false }) => {
    inOrder(t0);
    const here = units.map((u) => { const [x, y] = turned(u.last, t0 - (u.track.at(-1)?.t0 ?? 0) - (u.track.at(-1)?.d ?? 0) * 0.6); return [x, y]; });
    const target = new Array(n).fill(null);
    const match = (who, places) => { // equal lists
      kAssign(who.map((i) => here[i]), places.map((p) => [p.x, p.y])).forEach((j, k) => (target[who[k]] = places[j]));
    };
    // more units than places: the ones farthest from the formation stay behind and fade
    const nearest = (who, places) => {
      if (who.length <= places.length) return who;
      const mx = places.reduce((a, p) => a + p.x, 0) / places.length, my = places.reduce((a, p) => a + p.y, 0) / places.length;
      const far = (i) => Math.hypot(here[i][0] - mx, here[i][1] - my);
      return [...who].sort((i, j) => far(i) - far(j) || i - j).slice(0, places.length);
    };
    let rest = units.map((_, i) => i), open = f;
    if (keep) {
      open = [];
      for (const group of new Set(f.map((p) => p.g))) {
        const places = f.filter((p) => p.g === group), who = nearest(rest.filter((i) => units[i].last.g === group), places);
        match(who, places.slice(0, who.length));
        open.push(...places.slice(who.length));
        const used = new Set(who);
        rest = rest.filter((i) => !used.has(i));
      }
    }
    const who = nearest(rest, open);
    match(who, open.slice(0, who.length));
    const origin = from || [here.reduce((a, p) => a + p[0], 0) / n, here.reduce((a, p) => a + p[1], 0) / n];
    const dist = here.map((p) => Math.hypot(p[0] - origin[0], p[1] - origin[1])), lo = Math.min(...dist), hi = Math.max(...dist);
    const sp = kSpring(d, bounce);
    let end = t0;
    units.forEach((u, i) => {
      const b = target[i] || { ...u.last, x: here[i][0], y: here[i][1], a: 0, spin: 0 };
      const delay = spread * (0.85 * ((dist[i] - lo) / (hi - lo || 1)) + 0.15 * jit[i][0]);
      push(u, t0 + delay, sp.duration, b, sp.ease, arc * (0.6 + 0.8 * jit[i][1]));
      end = Math.max(end, t0 + delay + sp.duration);
    });
    return end;
  };

  draw(0);
  return {
    ...F, canvas, units, draw, where,
    set(t, f) {
      inOrder(t);
      units.forEach((u, i) => {
        const b = f[i] || { ...u.last, a: 0 };
        if (t <= 0 && !u.track.length) u.first = u.last = b;
        else { push(u, t, 1e-6, b, () => 1, 0); u.track.at(-1).a = b; }
      });
      said.push({ t, text: f.text });
      draw(0);
      return t;
    },
    to(t0, f, o = {}) { const end = move(t0, f, o); said.push({ t: t0 }, { t: end, text: f.text }); draw(0); return end; },
    wave(t0, { from = [0, 0], speed = 2200, amp = 0.6, width = 180, lift = 6 } = {}) {
      waves.push({ t0, from, speed, amp, width, lift });
      return t0 + (Math.hypot(W, H) + width) / speed;
    },
    box(f, group = null) {
      const list = group == null ? f : f.filter((p) => p.g === group);
      const x0 = Math.min(...list.map((p) => p.x - p.s / 2)), y0 = Math.min(...list.map((p) => p.y - p.s / 2));
      return { x: x0, y: y0, w: Math.max(...list.map((p) => p.x + p.s / 2)) - x0, h: Math.max(...list.map((p) => p.y + p.s / 2)) - y0 };
    },
  };
}
