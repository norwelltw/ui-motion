// Lets a check read the words a film writes on a 2D canvas as it reads the page's: which, where, how big, and whether a
// shape drawn later covers them. Runs in the page before its scripts; the film has nothing to declare.
// Seen: fillText and strokeText, also through a canvas copied on another with drawImage, under clip() and any transform.
// Hidden by: what is filled over them, and a picture laid over the whole canvas, where it is opaque.
// Not seen: letters filled as paths, WebGL, and words under a picture smaller than the canvas. `data-text-ok` on the canvas skips its words; data-text-ok="rush" only that
// one, data-text-ok="/^.$/" the lines this pattern matches (letters thrown as particles).

/** To be given to page.evaluateOnNewDocument. In the page, __kWritten() → the lines on screen now, one per run of text:
 *  { text, where, canvas, op, blur, over, cut, letters: [{ text, l, t, r, b, cx, cy, px, turn, sx, sy, skew }] }, in the page's
 *  pixels. over: a later shape hides part of it; cut: a clip does. A word hidden whole is not there. */
export function listen() {
  const pads = new WeakMap(); // canvas → { words, clip, saved }
  const pad = (c) => pads.get(c) || (pads.set(c, { words: [], clip: [], saved: [] }), pads.get(c));
  const paints = new WeakMap(); // gradient or pattern → [the lowest alpha in it, the highest]
  const alpha = (css, end = 1) => { if (typeof css !== "string") return (paints.get(css) || [1, 1])[end]; const m = css.match(/(?:^rgba\(.*,|\/)\s*([\d.]+)(%?)\s*\)$/); return m ? m[1] / (m[2] ? 100 : 1) : 1; };
  const at = (m, x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
  const spots = ({ quad: [p, q, r, s] }) => [0.03, 0.27, 0.5, 0.73, 0.97].flatMap((u) => [0.12, 0.5, 0.88].map((v) => [0, 1].map((i) => (p[i] * (1 - u) + q[i] * u) * (1 - v) + (s[i] * (1 - u) + r[i] * u) * v)));
  const GRID = 48; // a clip is kept as the cells of a grid it lets through: its path may change after
  const lets = (c, [x, y], clip) => clip.every((cells) => { const i = Math.floor((x / c.width) * GRID), j = Math.floor((y / c.height) * GRID); return i < 0 || j < 0 || i >= GRID || j >= GRID || cells[j * GRID + i]; });
  const add = (c, w) => {
    const { clip, words } = pad(c), through = spots(w).filter((p) => lets(c, p, clip)).length;
    if (!through || w.op < 0.02) return;
    if (through < 15) w = { ...w, cut: true };
    // the same word again in the same place (an outline and its fill, the passes of a motion blur) is one word
    const twin = words.find((o) => o.text === w.text && Math.hypot(o.quad[0][0] - w.quad[0][0], o.quad[0][1] - w.quad[0][1]) < 0.12 * w.px);
    if (twin) twin.op = Math.min(1, twin.op + w.op); else words.push(w);
  };
  /* a shape is drawn, or a part is cleared: what lies under it is hidden, whole or in part. The part of a word out of the canvas does not count. */
  const hide = (c, inside) => {
    const p = pad(c);
    if (p.words.length) p.words = p.words.filter((w) => {
      const on = spots(w).filter(([x, y]) => x >= 0 && y >= 0 && x <= c.width && y <= c.height), n = on.filter((q) => lets(c, q, p.clip) && inside(...q)).length;
      if (n) w.over = Math.max(w.over || 0, n / on.length);
      return n < on.length;
    });
  };
  const own = Object.getOwnPropertyDescriptors(OffscreenCanvasRenderingContext2D.prototype), sheet = () => new OffscreenCanvas(GRID, GRID).getContext("2d", { willReadFrequently: true });
  let pen = sheet(); // a small canvas of our own, used without what is added below
  const small = (k, ...v) => own[k].value.apply(pen, v);
  /* The alpha of a picture in each cell of the grid, once `draw` has put it there; null for one from another site, that cannot be read. */
  const cover = (draw) => {
    small("setTransform", 1, 0, 0, 1, 0, 0); small("clearRect", 0, 0, GRID, GRID);
    try { draw(); return small("getImageData", 0, 0, GRID, GRID).data.filter((_, i) => i % 4 === 3); } catch { pen = sheet(); return null; }
  };
  const stop = CanvasGradient.prototype.addColorStop;
  CanvasGradient.prototype.addColorStop = function (at, css) {
    stop.call(this, at, css);
    pen.fillStyle = css; // the canvas writes any colour as #rrggbb or rgba()
    const a = alpha(pen.fillStyle), [low, high] = paints.get(this) || [1, 0];
    paints.set(this, [Math.min(low, a), Math.max(high, a)]);
  };
  for (const C of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) {
    const P = C.prototype, pattern = P.createPattern, was = Object.fromEntries(["fillText", "strokeText", "clearRect", "fillRect", "fill", "drawImage", "clip", "save", "restore", "reset"].map((k) => [k, P[k]]));
    const box = (g, x, y, w, h) => { const m = g.getTransform().inverse(); return (px, py) => { const [u, v] = at(m, px, py); return u >= Math.min(x, x + w) && u <= Math.max(x, x + w) && v >= Math.min(y, y + h) && v <= Math.max(y, y + h); }; };
    const solid = (g) => g.globalAlpha * alpha(g.fillStyle, 0) > 0.5 && g.globalCompositeOperation === "source-over";
    for (const k of ["fillText", "strokeText"]) P[k] = function (text, x, y, ...rest) {
      const q = this.measureText(text), m = this.getTransform(), size = parseFloat(this.font.match(/([\d.]+)px/)?.[1] || 0);
      const l = x - q.actualBoundingBoxLeft, r = x + q.actualBoundingBoxRight, t = y - q.actualBoundingBoxAscent, b = y + q.actualBoundingBoxDescent;
      if (/\S/.test(text) && r > l) add(this.canvas, {
        text: String(text), quad: [[l, t], [r, t], [r, b], [l, b]].map((p) => at(m, ...p)), mid: at(m, (l + r) / 2, y - 0.35 * size), px: size * Math.hypot(m.c, m.d), m: [m.a, m.b, m.c, m.d],
        op: this.globalAlpha * alpha(k === "fillText" ? this.fillStyle : this.strokeStyle), blur: parseFloat(this.filter.match?.(/blur\(([\d.]+)px/)?.[1] || 0),
      });
      return was[k].call(this, text, x, y, ...rest);
    };
    P.clearRect = function (x, y, w, h) { hide(this.canvas, box(this, x, y, w, h)); return was.clearRect.call(this, x, y, w, h); };
    P.fillRect = function (x, y, w, h) { if (solid(this)) hide(this.canvas, box(this, x, y, w, h)); return was.fillRect.call(this, x, y, w, h); };
    P.fill = function (...a) { if (solid(this)) hide(this.canvas, (x, y) => this.isPointInPath(...(a[0] instanceof Path2D ? [a[0], x, y] : [x, y]), a.find((v) => typeof v === "string") || "nonzero")); return was.fill.apply(this, a); };
    P.clip = function (...a) {
      const c = this.canvas, cells = new Uint8Array(GRID * GRID);
      for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) cells[j * GRID + i] = this.isPointInPath(...(a[0] instanceof Path2D ? [a[0]] : []), ((i + 0.5) / GRID) * c.width, ((j + 0.5) / GRID) * c.height);
      pad(c).clip = [...pad(c).clip, cells];
      return was.clip.apply(this, a);
    };
    P.save = function () { const p = pad(this.canvas); p.saved.push(p.clip); return was.save.call(this); };
    P.restore = function () { const p = pad(this.canvas); if (p.saved.length) p.clip = p.saved.pop(); return was.restore.call(this); };
    if (was.reset) P.reset = function () { pads.delete(this.canvas); return was.reset.call(this); };
    P.createPattern = function (src, ...a) {
      const p = pattern.call(this, src, ...a), cells = p && cover(() => small("drawImage", src, 0, 0, GRID, GRID));
      if (p) paints.set(p, cells ? [Math.min(...cells) / 255, Math.max(...cells) / 255] : [0, 1]);
      return p;
    };
    P.drawImage = function (src, ...a) {
      const from = pads.get(src), copied = [], c = this.canvas, W = src.naturalWidth || src.videoWidth || src.width, H = src.naturalHeight || src.videoHeight || src.height;
      if (from?.words.length) {
        const [sx, sy, sw, sh, dx, dy, dw, dh] = a.length > 4 ? a : [0, 0, W, H, a[0], a[1], a[2] ?? W, a[3] ?? H], m = this.getTransform(), kx = dw / sw, ky = dh / sh;
        const to = ([x, y]) => at(m, dx + (x - sx) * kx, dy + (y - sy) * ky);
        for (const w of from.words) {
          const [a1, b1, c1, d1] = w.m, n = [m.a * kx * a1 + m.c * ky * b1, m.b * kx * a1 + m.d * ky * b1, m.a * kx * c1 + m.c * ky * d1, m.b * kx * c1 + m.d * ky * d1];
          if (w.mid[0] >= sx && w.mid[0] <= sx + sw && w.mid[1] >= sy && w.mid[1] <= sy + sh) copied.push({ ...w, quad: w.quad.map(to), mid: to(w.mid), m: n, px: (w.px * Math.hypot(n[2], n[3])) / (Math.hypot(c1, d1) || 1), op: w.op * this.globalAlpha });
        }
      }
      if (pad(c).words.length && this.globalCompositeOperation === "source-over" && this.globalAlpha > 0.5) {
        const [x, y, w, h] = a.length > 4 ? a.slice(4) : [a[0], a[1], a[2] ?? W, a[3] ?? H], over = box(this, x, y, w, h), m = this.getTransform(), kx = GRID / c.width, ky = GRID / c.height;
        if ([[1, 1], [c.width - 1, 1], [c.width - 1, c.height - 1], [1, c.height - 1]].every((p) => over(...p))) {
          const cells = cover(() => { small("setTransform", m.a * kx, m.b * ky, m.c * kx, m.d * ky, m.e * kx, m.f * ky); small("drawImage", src, ...a); });
          if (cells) hide(c, (px, py) => this.globalAlpha * cells[Math.min(GRID - 1, Math.floor(py * ky)) * GRID + Math.min(GRID - 1, Math.floor(px * kx))] > 127);
        }
      }
      for (const w of copied) add(c, w);
      return was.drawImage.call(this, src, ...a);
    };
  }
  for (const side of ["width", "height"]) { // setting a canvas's size empties it
    const p = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side);
    Object.defineProperty(HTMLCanvasElement.prototype, side, { ...p, set(v) { pads.delete(this); p.set.call(this, v); } });
  }

  window.__kWritten = () => [...document.querySelectorAll("canvas")].flatMap((canvas) => {
    const words = pads.get(canvas)?.words || [], ok = canvas.closest("[data-text-ok]")?.dataset.textOk, r = canvas.getBoundingClientRect();
    let op = 1;
    for (let e = canvas; e instanceof Element; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === "none" || s.visibility === "hidden") return []; op *= +s.opacity; }
    if (!words.length || ok === "" || op < 0.02 || !r.width) return [];
    const kx = r.width / canvas.width, ky = r.height / canvas.height, lines = [];
    for (const w of words) {
      const xs = w.quad.map((p) => r.left + p[0] * kx), ys = w.quad.map((p) => r.top + p[1] * ky), [a, b, c, d] = [w.m[0] * kx, w.m[1] * ky, w.m[2] * kx, w.m[3] * ky], sx = Math.hypot(a, b), sy = Math.hypot(c, d);
      const q = { text: w.text.trim(), l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys), cx: r.left + w.mid[0] * kx, cy: r.top + w.mid[1] * ky, px: w.px * ky, turn: Math.atan2(b, a), sx, sy, skew: Math.abs((a * c + b * d) / (sx * sy || 1)) };
      // letters written one by one are one line: each begins where the one before ends
      const line = lines.at(-1), before = line?.letters.at(-1), gap = before ? q.l - before.r : 0;
      const flat = { op: w.op * op, blur: w.blur * ky, over: w.over || 0, cut: !!w.cut };
      if (before && (q.text.length < 2 || before.text.length < 2) && Math.abs(q.px - before.px) < 0.35 * q.px && Math.abs(q.cy - before.cy) < 0.5 * q.px && gap > -0.35 * q.px && gap < 0.7 * q.px) {
        line.letters.push(q);
        line.text += (gap > 0.17 * q.px ? " " : "") + q.text;
        line.op = Math.min(line.op, flat.op); line.blur = Math.max(line.blur, flat.blur); line.over = Math.max(line.over, flat.over); line.cut ||= flat.cut;
      } else lines.push({ text: q.text, where: `canvas${canvas.id ? "#" + canvas.id : ""}`, canvas, letters: [q], ...flat });
    }
    const such = ok?.match(/^\/(.+)\/$/), skip = such ? new RegExp(such[1]) : { test: (text) => text === ok };
    return lines.filter((l) => !skip.test(l.text));
  });
}
