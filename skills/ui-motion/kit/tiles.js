/* tiles.js - a wall of modules cut from the brand's own shapes. Load after GSAP and kit/motion.js; read references/pattern.md.
   A module is a square of ground with one shape on it, turned by quarters. The wall is one <canvas>; every frame is drawn
   from the timeline's time alone, so seeking is exact. Call the moves in time order, before the timeline is registered.
   Every move returns the time it ends, except window(), which returns its px box. */

/* Shapes in a unit square, y down. quarter bulges to the top left at rot 0; each rot is 90° clockwise. */
const K_SHAPES = {
  solid: "M0 0H1V1H0Z",
  quarter: "M0 1A1 1 0 0 1 1 0V1Z",
  half: "M0 1A.5 .5 0 0 1 1 1Z",
  drops: "M0 0A.5 .5 0 0 1 0 1ZM.5 0A.5 .5 0 0 1 .5 1Z",
  leaf: "M0 0A1 1 0 0 1 1 1A1 1 0 0 1 0 0Z",
  tri: "M0 1L1 0V1Z",
  dot: "M.5 .14A.36 .36 0 1 1 .5 .86A.36 .36 0 1 1 .5 .14Z",
  bend: "M0 1A1 1 0 0 1 1 0V.5A.5 .5 0 0 0 .5 1Z",
  steps: "M0 1V.667H.333V.333H.667V0H1V1Z",
  stripes: "M0 0H.2V1H0ZM.4 0H.6V1H.4ZM.8 0H1V1H.8Z",
};

/* The composition, seeded: [{ c, r, n (cells per side), shape, bi, fi (indices in the palette), rot, flip }].
   The rules: a few 2x2 modules that never touch, placed first; the rest filled row by row in runs of 2-4 alike (the rhythm);
   a run of quarters may mirror one on two (they join into half discs and waves); a ground never repeats its left or upper
   neighbour; the palette's first colours weigh most. mirror: "x", "y" or "quad" folds the wall on its axes. */
function kCompose(cols, rows, { shapes = ["quarter", "half", "leaf", "drops", "solid", "dot"], colors = 4, seed = 1, big = 0.12, runs = 0.55, mirror = null } = {}) {
  const rnd = kRand(seed), fx = mirror === "x" || mirror === "quad", fy = mirror === "y" || mirror === "quad";
  const W = fx ? Math.ceil(cols / 2) : cols, H = fy ? Math.ceil(rows / 2) : rows;
  const cell = Array.from({ length: H }, () => Array(W).fill(null)), out = [];
  const pick = (n) => Math.floor(rnd() * n);
  const weighted = (skip) => {
    const list = [];
    for (let i = 0; i < colors; i++) if (!skip.includes(i)) for (let k = 0; k < colors - i; k++) list.push(i);
    return list.length ? list[pick(list.length)] : pick(colors);
  };
  const free = (c, r, n, margin) => {
    for (let y = r - margin; y < r + n + margin; y++) for (let x = c - margin; x < c + n + margin; x++) {
      const inside = x >= c && x < c + n && y >= r && y < r + n;
      if (inside ? x >= W || y >= H || cell[y][x] : cell[y]?.[x]?.n > 1) return false;
    }
    return true;
  };
  const put = (m) => {
    for (let y = m.r; y < m.r + m.n; y++) for (let x = m.c; x < m.c + m.n; x++) cell[y][x] = m;
    out.push(m);
  };
  const style = (c, r) => {
    const shape = shapes[pick(shapes.length)], bi = weighted([cell[r]?.[c - 1]?.bi, cell[r - 1]?.[c]?.bi]);
    return { shape, bi, fi: weighted([bi]), rot: shape === "solid" || shape === "dot" ? 0 : pick(4), flip: false };
  };
  // a module folded on an axis must not cross it: on an odd count the middle line holds only 1x1 modules
  const lim = (size, half, folded) => (folded ? Math.floor(size / 2) : half);
  for (let i = 0, want = Math.round((big * W * H) / 4); i < 400 && want > 0; i++) {
    const c = pick(Math.max(1, lim(cols, W, fx) - 1)), r = pick(Math.max(1, lim(rows, H, fy) - 1));
    if (c + 2 <= lim(cols, W, fx) && r + 2 <= lim(rows, H, fy) && free(c, r, 2, 1)) { put({ c, r, n: 2, ...style(c, r) }); want--; }
  }
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    if (cell[r][c]) continue;
    const s = style(c, r), len = rnd() < runs ? 2 + pick(3) : 1, alternate = s.shape === "quarter" && rnd() < 0.6;
    for (let k = 0; k < len && c + k < W && !cell[r][c + k]; k++) {
      put({ c: c + k, r, n: 1, ...s, ...(alternate && k % 2 ? { rot: (4 - s.rot) % 4, flip: true } : null) });
    }
  }
  const fold = (list, size, key, turn) => list.flatMap((m) => {
    const at = size - m[key] - m.n;
    return at === m[key] ? [m] : [m, { ...m, [key]: at, rot: (turn - m.rot + 4) % 4, flip: !m.flip }];
  });
  let all = out;
  if (fx) all = fold(all, cols, "c", 0);
  if (fy) all = fold(all, rows, "r", 2);
  return all;
}

/* The wall on a canvas (its width and height attributes are the drawing size; make cells square).
   colors: the palette, dominant first. shapes: names of K_SHAPES, or { d, box: [x, y, w, h] } cut from the brand's mark.
   dur: the film's length (default: data-duration of the root). Visible and whole at t = 0 unless build() is called.
     build(t, { from, spread, d })            a quarter disc uncovers each module as it turns into place, in a ring from `from` (px)
     clear(t, { from, spread, d })            the reverse
     turn(t, { from, spread, d, turns, where })  a wave of exact quarter turns; where(module) picks some
     paint(t, colors, { from, spread, d })    a front changes the palette: each module's new face sweeps over the old
     window(t, [c, r, w, h], { fill, close }) a slot opens on a flat colour, snapped to cells: put the words there
     spell(t, "24", { font, ink, ground, tone, area: [c, r, w, h], from, spread })  the wall writes a figure or a letter
     collapse(t, { x, y, cell, cells }, { d, spread })  the wall gathers into the mark; cells: rows of { shape, rot, bg, fg } */
function kWall(tl, canvas, { cols = 16, rows = 9, colors, shapes, seed = 1, big = 0.12, runs = 0.55, mirror = null, dur = null } = {}) {
  if (typeof canvas === "string") canvas = document.querySelector(canvas);
  if (!colors || colors.length < 2) throw new Error("kWall: give at least two colors");
  const g = canvas.getContext("2d"), W = canvas.width, H = canvas.height, cw = W / cols, ch = H / rows;
  dur ??= +document.querySelector("[data-composition-id]").dataset.duration;
  const names = (shapes || ["quarter", "half", "leaf", "drops", "solid", "dot"]).map((s, i) => (typeof s === "string" ? s : "custom" + i));
  const paths = {};
  const path = (name) => {
    if (paths[name]) return paths[name];
    const own = name.startsWith("custom") ? shapes[+name.slice(6)] : null;
    if (!own) return (paths[name] = new Path2D(K_SHAPES[name]));
    const [x, y, w, h] = own.box, p = new Path2D();
    p.addPath(new Path2D(own.d), new DOMMatrix([1 / w, 0, 0, 1 / h, -x / w, -y / h]));
    return (paths[name] = p);
  };
  const mods = kCompose(cols, rows, { shapes: names, colors: colors.length, seed, big, runs, mirror }).map((m) => {
    const first = { x: m.c * cw, y: m.r * ch, w: m.n * cw, h: m.n * ch, rot: m.rot, flip: m.flip, grow: 1, shape: m.shape, bg: colors[m.bi], fg: colors[m.fi] };
    return { ...m, first, last: first, track: [], z: 0 };
  });
  const windows = [], said = []; // what the wall spells, and from when: facts.mjs reads it on the canvas
  let called = 0;

  const state = (m, t) => {
    const [rec, p] = kAt(m.track, t);
    if (!rec) return m.first;
    if (p >= 1 - 1e-6) return rec.b; // the last frame of a move, whatever the rounding
    const e = rec.ease(p), s = { ...(p < 0.5 ? rec.a : rec.b) };
    for (const k of ["x", "y", "w", "h", "rot", "grow"]) s[k] = rec.a[k] + (rec.b[k] - rec.a[k]) * e;
    if (rec.wipe) Object.assign(s, rec.a, { to: rec.b, p: e });
    if (rec.reveal) Object.assign(s, { grow: 1, reveal: s.grow });
    return s;
  };
  // a new wave may reach a module before the last one did, which then never comes; a change of colour always finishes. Returns its end
  const push = (m, t0, d, change, { ease = kSpring(d, 0).ease, wipe = false, reveal = false, from = null } = {}) => {
    while (m.track.at(-1)?.t0 > t0) m.track.pop();
    const prev = m.track.at(-1);
    if (prev?.wipe) t0 = Math.max(t0, prev.t0 + prev.d);
    const a = from ? { ...m.last, ...from } : state(m, t0), b = { ...m.last, ...change };
    m.track.push({ t0, d, a, b, ease, wipe, reveal });
    m.last = b;
    return t0 + d;
  };
  const centre = (s) => [s.x + s.w / 2, s.y + s.h / 2];
  // delay of each module in a wave from a point: 0 at the nearest, spread at the farthest
  const wave = (list, from, spread) => {
    const dist = list.map((m) => Math.hypot(centre(m.last)[0] - from[0], centre(m.last)[1] - from[1]));
    const lo = Math.min(...dist), hi = Math.max(...dist);
    return dist.map((v) => ((v - lo) / (hi - lo || 1)) * spread);
  };
  // one move of the wall: fn(module, delay) pushes and returns an end; says: what can be read once it is over. Returns the last end
  const each = (t0, list, from, spread, fn, says = "") => {
    if (t0 < called) throw new Error("kWall: call the moves in time order");
    called = t0;
    const end = wave(list, from, spread).reduce((last, delay, i) => Math.max(last, fn(list[i], delay)), t0);
    if (says !== null) said.push({ t: t0, text: "" }, { t: end, text: says });
    draw(0);
    return end;
  };

  const tile = (s) => {
    const still = s.grow === 1;
    // neighbours share their edge to the pixel: no seam line in a wall at rest
    const x = still ? Math.round(s.x) : s.x + (s.w * (1 - s.grow)) / 2, y = still ? Math.round(s.y) : s.y + (s.h * (1 - s.grow)) / 2;
    const w = still ? Math.round(s.x + s.w) - x : s.w * s.grow, h = still ? Math.round(s.y + s.h) - y : s.h * s.grow;
    g.save();
    g.translate(x + w / 2, y + h / 2);
    g.scale(w, h);
    g.fillStyle = s.bg;
    g.fillRect(-0.5, -0.5, 1, 1);
    if (s.fg !== s.bg) {
      if (s.rot % 1) { g.beginPath(); g.rect(-0.5, -0.5, 1, 1); g.clip(); }
      g.rotate((s.rot * Math.PI) / 2);
      if (s.flip) g.scale(-1, 1);
      g.translate(-0.5, -0.5);
      g.fillStyle = s.fg;
      g.fill(path(s.shape));
    }
    g.restore();
  };
  // modules appear, leave and change colour under a quarter disc growing from their corner: the brand's curve, not a fade
  const sweep = (s, p, paint) => {
    g.save();
    g.beginPath();
    g.moveTo(s.x, s.y + s.h);
    g.arc(s.x, s.y + s.h, p * Math.hypot(s.w, s.h), -Math.PI / 2, 0);
    g.clip();
    paint();
    g.restore();
  };
  const draw = (t) => {
    g.clearRect(0, 0, W, H);
    for (const m of mods) {
      const s = state(m, t);
      if (s.grow <= 0.002 || s.reveal <= 0.002) continue;
      if (s.reveal < 1) { sweep(s, s.reveal, () => tile(s)); continue; }
      tile(s);
      if (s.to && s.p > 0) sweep(s, s.p, () => tile(s.to)); // no gap ever opens in the wall
    }
    for (const win of windows) {
      if (t < win.t0) continue;
      const out = win.close != null && t >= win.close, p = Math.min(1, out ? (t - win.close) / win.d : (t - win.t0) / win.d);
      const open = (q) => { const v = win.ease(Math.max(0, Math.min(1, q))); return out ? 1 - v : v; };
      const w = win.box.w * open(out ? p * 1.25 - 0.25 : p * 1.25), h = win.box.h * open(out ? p * 1.25 : p * 1.25 - 0.25); // a line first, then the slot
      if (w <= 0 || h <= 0) continue;
      g.fillStyle = win.fill;
      g.fillRect(win.box.x + (win.box.w - w) / 2, win.box.y + (win.box.h - h) / 2, w, Math.max(h, 2));
    }
    canvas.dataset.says = said.findLast((s) => t >= s.t)?.text || "";
  };

  const clock = { t: 0 };
  tl.fromTo(clock, { t: 0 }, { t: dur, duration: dur, ease: "none", onUpdate: () => draw(clock.t) }, 0);
  const box = (c, r, w, h) => ({ x: c * cw, y: r * ch, w: w * cw, h: h * ch });

  const grow = (t0, to, { from = [W / 2, H / 2], spread = 0.7, d = 0.5 } = {}) => {
    const sp = kSpring(d, 0);
    return each(t0, mods, from, spread, (m, delay) => {
      if (!to) return push(m, t0 + delay, d * 0.7, { grow: 0, rot: m.last.rot + 1 }, { ease: (p) => p * p, reveal: true });
      if (!m.track.length) m.first = { ...m.first, grow: 0 };
      return push(m, t0 + delay, sp.duration, { grow: 1 }, { ease: sp.ease, from: { grow: 0, rot: m.last.rot - 1 }, reveal: true });
    });
  };

  draw(0);
  return {
    canvas, mods, box, draw, state,
    build: (t0, o) => grow(t0, true, o),
    clear: (t0, o) => grow(t0, false, o),
    turn(t0, { from = [0, 0], spread = 0.6, d = 0.45, turns = 1, where = null, bounce = 0.18 } = {}) {
      const list = where ? mods.filter(where) : mods, sp = kSpring(d, bounce);
      return each(t0, list, from, spread, (m, delay) => push(m, t0 + delay, sp.duration, { rot: Math.round(m.last.rot) + turns }, { ease: sp.ease }));
    },
    paint(t0, next, { from = [0, H / 2], spread = 0.7, d = 0.35 } = {}) {
      const map = new Map(colors.map((c, i) => [c, next[i % next.length]]));
      colors = next;
      return each(t0, mods, from, spread, (m, delay) => push(m, t0 + delay, d, { bg: map.get(m.last.bg) ?? m.last.bg, fg: map.get(m.last.fg) ?? m.last.fg }, { wipe: true }), null); // the same figure, in other colours
    },
    window(t0, cells, { fill = colors[0], d = 0.55, close = null } = {}) {
      windows.push({ t0, d, close, fill, box: box(...cells), ease: kSpring(d, 0).ease });
      draw(0);
      return box(...cells);
    },
    spell(t0, text, { font = "900 100px sans-serif", stretch = "normal", ink = colors[1], ground = colors[0], tone = ground, area = [0, 0, cols, rows], from = [0, H / 2], spread = 0.6, d = 0.4 } = {}) {
      if (mods.some((m) => m.n > 1)) throw new Error("kWall.spell: the wall needs big: 0");
      const on = kGlyphCells(text, area, font, stretch), has = (c, r) => on.has(c + "," + r);
      return each(t0, mods, from, spread, (m, delay) => {
        let change = { bg: ground, fg: tone };
        if (has(m.c, m.r)) {
          const up = has(m.c, m.r - 1), down = has(m.c, m.r + 1), left = has(m.c - 1, m.r), right = has(m.c + 1, m.r);
          // an outer corner of the glyph is rounded with the quarter disc, turned to face it
          const corner = [!up && !left && down && right, !up && !right && down && left, !down && !right && up && left, !down && !left && up && right].indexOf(true);
          change = corner < 0 ? { shape: "solid", bg: ink, fg: ink, rot: 0, flip: false } : { shape: "quarter", bg: ground, fg: ink, rot: corner + 4 * Math.ceil((m.last.rot - corner) / 4), flip: false };
        }
        return push(m, t0 + delay, d, change, { wipe: true });
      }, text);
    },
    collapse(t0, mark, { d = 0.8, spread = 0.45 } = {}) {
      const side = mark.cell, rowsN = mark.cells.length, colsN = mark.cells[0].length;
      const mid = [mark.x + (colsN * side) / 2, mark.y + (rowsN * side) / 2], taken = new Map();
      mark.cells.forEach((row, r) => row.forEach((spec, c) => {
        if (!spec) return;
        const at = [mark.x + c * side, mark.y + r * side];
        const near = mods.filter((m) => !taken.has(m)).reduce((a, m) => {
          const v = Math.hypot(centre(m.last)[0] - at[0] - side / 2, centre(m.last)[1] - at[1] - side / 2);
          return !a || v < a[1] ? [m, v] : a;
        }, null)[0];
        taken.set(near, { spec, at });
      }));
      const end = each(t0, mods, mid, spread, (m, delay) => {
        const own = taken.get(m), start = t0 + spread - delay, sp = kSpring(d, 0.1); // the farthest leave first, all arrive together
        if (own) {
          const rot = own.spec.rot || 0;
          m.z = 1;
          return push(m, start, sp.duration, { x: own.at[0], y: own.at[1], w: side, h: side, grow: 1, shape: own.spec.shape, bg: own.spec.bg, fg: own.spec.fg, flip: !!own.spec.flip, rot: rot + 4 * Math.ceil((m.last.rot - rot) / 4 + 1) }, { ease: sp.ease });
        }
        return push(m, start, d * 0.75, { x: mid[0] - m.last.w / 2, y: mid[1] - m.last.h / 2, grow: 0, rot: m.last.rot + 2 }, { ease: (p) => p * p * p });
      });
      mods.sort((a, b) => a.z - b.z);
      draw(0);
      return end;
    },
  };
}

/* The cells of area [c, r, w, h] that a text covers by half or more, the text fitted and centred in it: a Set of "c,r". */
function kGlyphCells(text, [c0, r0, w, h], font, stretch = "normal") {
  const k = 8, cv = Object.assign(document.createElement("canvas"), { width: w * k, height: h * k }), g = cv.getContext("2d", { willReadFrequently: true });
  const set = () => { g.font = font; g.fontStretch = stretch; };
  set();
  const m = g.measureText(text), tw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, th = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const s = Math.min((w * k) / tw, (h * k) / th);
  g.translate((w * k - tw * s) / 2, (h * k - th * s) / 2);
  g.scale(s, s);
  g.fillText(text, m.actualBoundingBoxLeft, m.actualBoundingBoxAscent);
  const a = g.getImageData(0, 0, w * k, h * k).data, on = new Set();
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    let n = 0;
    for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) n += a[((r * k + y) * w * k + c * k + x) * 4 + 3] > 127;
    if (n >= (k * k) / 2) on.add(c0 + c + "," + (r0 + r));
  }
  return on;
}
