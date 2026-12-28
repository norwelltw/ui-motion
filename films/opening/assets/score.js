/* score.js: the partition. Every time, every word, the path of the marble, of the caret and of the camera: pure functions of t (seconds).
   Shared by the page and by tools/crowd.mjs, which computes the crowd of marbles. 120 beats a minute: one beat = 0.5 s. */
(function (root) {
  const L = root.LETTERS, LANG = root.POINT_LANG || "en";
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, u) => a + (b - a) * u;
  const smooth = (u) => { u = clamp(u); return u * u * (3 - 2 * u); }, smoother = (u) => { u = clamp(u); return u * u * u * (u * (6 * u - 15) + 10); };
  const seg = (t, a, b) => clamp((t - a) / (b - a)), out = (u, p = 3) => 1 - Math.pow(1 - clamp(u), p);
  const spring = (t, f = 3.2, d = 7) => (t <= 0 ? 0 : 1 - Math.exp(-d * t) * Math.cos(2 * Math.PI * f * t)); // 0 -> 1, passes it, settles

  const R = 0.54;                                             // the marble is the full stop of a line set at 4 units an em
  const T = { stop: 1.75, glass: 4.0, dark: 7.0, day: 10.5, music: 13.5, more: 18.0, kick: 21.17, freeze: 21.5, tidy: 24.0, idot: 25.5, dot: 27.0, late: 30.0, end: 31.6 };
  const WORDS = {
    fr: { a: "Fais-moi", b: "un film.", glass: "En verre.", night: "La nuit.", water: "De l’eau.", music: "En musique.", more: "Encore !", stop: "Stop.", tidy: "Range-moi ça.", name: "ui-motion", l1: "Tu écris. Il filme.", l2: "Skill pour Claude Code." },
    en: { a: "Make me", b: "a film.", glass: "In glass.", night: "At night.", water: "On water.", music: "With music.", more: "More!", stop: "Stop.", tidy: "Now tidy up.", name: "ui-motion", l1: "You type. It films.", l2: "A skill for Claude Code." },
  }[LANG];

  /* ---------- the words: one entry a glyph, with its place and the instant it is typed */
  function set(str, { x, y = 0, z = 0, s = 4, align = "left", at = 0, step = 0.085, last = null, ...rest }) {
    const g = []; let pen = 0, prev = "";
    for (const c of str) {
      const m = L.g[c] || L.g[" "]; pen += (L.k[prev + c] || 0) * s;
      if (c === " " || c === " ") { pen += 0.27 * s; prev = c; continue; }
      g.push({ c, x: pen, w: m.a * s }); pen += m.a * s; prev = c;
    }
    const x0 = align === "center" ? x - pen / 2 : x;
    g.forEach((o, i) => { o.x += x0; o.y = y; o.z = z; o.s = s; o.t = at + i * step; });
    if (last !== null) g[g.length - 1].t = last;
    return { str, g, x0, x1: x0 + pen, y, z, s, ...rest };
  }
  const W = {};
  W.a = set(WORDS.a, { x: 0, y: 4.05, z: -2.6, align: "center", at: -1, step: 0.02, ink: "ink" });
  W.b = set(WORDS.b, { x: 0, align: "center", at: 0.1, step: 0.11, last: 0.86, ink: "ink" });
  W.glass = set(WORDS.glass, { x: 23.5, s: 3.5, at: 2.45, step: 0.09, last: 3.3, kind: "glass" });
  W.night = set(WORDS.night, { x: 63, at: 6.15, step: 0.105, last: T.dark, kind: "neon" });
  W.water = set(WORDS.water, { x: W.night.x1 + 14, y: -0.34, at: 9.35, step: 0.1, last: 10.25, kind: "float" });
  W.music = set(WORDS.music, { x: W.water.x1 + 14, y: 1.9, at: 12.2, step: 0.1, last: 13.3, ink: "cobalt", rods: true });
  W.more = set(WORDS.more, { x: W.music.x1 + 17, at: 17.05, step: 0.115, last: T.more, ink: "ink" });
  const CX = (W.more.x0 + W.more.x1) / 2;
  W.stop = set(WORDS.stop, { x: CX, y: 2.6, z: 5.2, s: 3.6, align: "center", at: 21.15, step: 0.07, last: T.freeze, ink: "cobalt", air: true });
  W.tidy = set(WORDS.tidy, { x: CX, y: 2.9, z: 5.2, s: 2.12, align: "center", at: 22.75, step: 0.075, last: T.tidy, ink: "cobalt", air: true });
  W.name = set(WORDS.name, { x: CX, y: 0, z: 0, s: 4, align: "center", at: 99 });
  W.l1 = set(WORDS.l1, { x: CX - 0.25, y: /[gjpqy]/.test(WORDS.l1) ? 0.42 : 0.02, z: 9.9, s: 1.84, align: "center", at: 27.55, step: 0.06, last: T.late, ink: "ink" }); // its full stop comes late, rolling
  W.l2 = set(WORDS.l2, { x: CX - 0.05, y: 0.25, z: 15.0, s: 1.14, align: "center", at: 28.7, step: 0.035, ink: "ink" });
  const ZONES = [["yellow", -1e3], ["paper", 21.5], ["night", W.glass.x1 + 8], ["water", W.water.x0 - 6], ["pink", W.water.x1 + 6], ["yellow", W.more.x0 - 9]];
  const WATER = [ZONES[3][1], ZONES[4][1]];

  /* ---------- the marble */
  const dotOf = (w, i) => { const g = w.g[i < 0 ? w.g.length + i : i], d = L.g[g.c].d[0]; return [g.x + d[0] * g.s, g.y + d[1] * g.s, g.z]; };
  const top = (g) => ({ E: 0.778, n: 0.647, m: 0.647, u: 0.64, s: 0.647, i: 0.94, q: 0.647, e: 0.647, ".": 0.25, W: 0.77, t: 0.8, h: 0.8, c: 0.647 }[g.c] || 0.65) * g.s + g.y;
  const p0 = dotOf(W.b, -1), cx = (W.glass.x0 + W.glass.x1) / 2, NZ = 2.7, GZ = 8;
  const BEATS = [0, 0.5, 1, 1.25, 1.5, 2, 2.5, 2.75, 3, 3.5]; // the rhythm the marble plays on the letters
  const keys = W.music.g.slice(0, BEATS.length);
  const HITS = keys.map((g, i) => ({ t: T.music + BEATS[i], x: g.c === "." || g.c === "i" ? g.x + L.g[g.c].d[0][0] * g.s : g.x + g.w * 0.5, y: top(g) + R, g }));
  const SKIPS = [{ t: 10.5, x: WATER[0] + 2.4 }, { t: 11.25, x: W.water.x0 + 6 }, { t: 11.9, x: W.water.x0 + 13.4 }, { t: 12.45, x: W.water.x1 - 1.6 }];
  const HX = CX + 2.2, HZ = 3.0;
  const hop = (t, a, b, h) => { const u = seg(t, a.t, b.t); return [mix(a.x, b.x, u), mix(a.y, b.y, u) + 4 * h * u * (1 - u), mix(a.z, b.z, u)]; };
  const nameDot = (() => { const i = W.name.g.map((g) => g.c).lastIndexOf("i"); return dotOf(W.name, i); })();
  const end0 = [CX + 17.2, R, 2.4];
  const FINAL = [{ t: 26.1, x: end0[0], y: R, z: end0[2] }, ...(() => { const g = W.name.g, n = g[g.length - 1], o = g[g.length - 2]; return [{ t: 26.5, x: n.x + n.w * 0.55, y: 0.647 * 4 + R, z: 0 }, { t: 26.75, x: o.x + o.w * 0.5, y: 0.66 * 4 + R, z: 0 }]; })(), { t: T.dot, x: nameDot[0], y: nameDot[1], z: nameDot[2] }];
  const iDot = dotOf(W.name, WORDS.name.indexOf("i")), lastDot = W.l1.g[W.l1.g.length - 1];
  const jump = (x, y, t) => { const g = t - T.late - (Math.abs(x - lastDot.x) + y) / 34; return g > 0 ? (0.10 + 0.10 * y) * Math.exp(-3 * g) * Math.sin(Math.min(Math.PI, g * 11)) : 0; }; // the last full stop lands: the name jumps, letter after letter
  const FROZEN = [HX, 6.7, HZ];
  function marble(t) {
    if (t < T.stop) return [p0[0], R, p0[2]];
    if (t < 3.8) { const u = seg(t, T.stop, 3.8); return [mix(p0[0], cx, 1 - Math.pow(1 - u, 2.1)), R, GZ * smooth(u)]; }
    if (t < 5.35) return [cx + 0.05 * (t - 3.8), R, GZ];
    if (t < 10.0) { // off again, behind the letters of the night: catches up with them, then rolls evenly
      const K = [[5.35, cx + 0.0775, 0.3], [6.35, W.night.x0 - 11.5, 22], [7.0, W.night.x0 - 0.6, 13], [8.6, W.night.x0 + 15.5, 8.6], [10, WATER[0] + 0.2, 6.6]]; let i = 0; while (i < 3 && t >= K[i + 1][0]) i++;
      const [a, xa, va] = K[i], [b, xb, vb] = K[i + 1], h = b - a, u = (t - a) / h, u2 = u * u, u3 = u2 * u;
      const x = (2 * u3 - 3 * u2 + 1) * xa + (u3 - 2 * u2 + u) * h * va + (3 * u2 - 2 * u3) * xb + (u3 - u2) * h * vb; return [x, R, mix(GZ, NZ, smooth(seg(x, cx + 5, W.night.x0 - 4)))]; }
    const A = marble(9.9999);
    if (t < SKIPS[0].t) { const u = seg(t, 10, SKIPS[0].t); return [mix(A[0], SKIPS[0].x, u), R + 4 * 0.5 * u * (1 - u), mix(NZ, 1.6, smooth(u))]; }
    const S = SKIPS.map((s, i) => ({ ...s, y: R * 0.55, z: mix(1.6, 3.2, Math.min(1, i / 2)) }));
    for (let i = 0; i < 3; i++) if (t < S[i + 1].t) return hop(t, S[i], S[i + 1], [2.1, 1.35, 0.8][i]);
    const H = HITS.map((h) => ({ ...h, z: 0 }));
    if (t < H[0].t) return hop(t, S[3], H[0], 3.6);
    for (let i = 0; i < H.length - 1; i++) if (t < H[i + 1].t) return hop(t, H[i], H[i + 1], (H[i + 1].t - H[i].t) > 0.3 ? 1.5 : 0.75);
    const land = { t: T.more, x: HX, y: R, z: HZ }, last = H[H.length - 1];
    if (t < T.more) return hop(t, last, land, 4.6);
    if (t < T.kick) { const u = ((t - T.more) / 0.5) % 1; return [HX, R + 4 * 1.25 * u * (1 - u), HZ]; }
    const K = (() => { const u = ((T.kick - T.more) / 0.5) % 1; return R + 5 * u * (1 - u); })();
    if (t < T.freeze) return [HX, mix(K, FROZEN[1], out(seg(t, T.kick, T.freeze), 1.7)), HZ];
    if (t < T.tidy) return FROZEN.slice();
    if (t < FINAL[0].t) { const u = seg(t, T.tidy + 0.15, FINAL[0].t), f = smooth(u); return [mix(FROZEN[0], end0[0], f), Math.max(R, FROZEN[1] - 30 * Math.pow(Math.max(0, t - T.tidy - 0.15), 2)) , mix(HZ, end0[2], f)]; }
    for (let i = 0; i < 3; i++) if (t < FINAL[i + 1].t) return hop(t, FINAL[i], FINAL[i + 1], [2.2, 0.8, 1.0][i]);
    const b = t - T.dot; return [nameDot[0], nameDot[1] + 0.34 * Math.exp(-6 * b) * Math.abs(Math.sin(b * 11)) + jump(nameDot[0], nameDot[1], t), nameDot[2]];
  }

  /* ---------- the caret: it types, runs ahead, leans when it hurries. One stop for each word */
  const TRACK = [];
  for (const k of ["b", "glass", "night", "water", "music", "more", "stop", "tidy", "l1", "l2"]) {
    if (k === "l1") TRACK.push({ k: "name", t: 26.2, x: W.name.x1 + 0.9, x0: W.name.x1 + 0.9, y: 0, z: 0, h: 4 });
    const w = W[k]; w.g.forEach((g, i) => g.t !== T.late && TRACK.push({ t: g.t, x: g.x + g.w + 0.42, y: w.air ? w.y : 0, z: w.z, h: w.s, k, first: i === 0, x0: w.x0 - 0.3 }));
  }
  function caret(t) {
    let i = -1; while (i + 1 < TRACK.length && TRACK[i + 1].t <= t) i++;
    if (i < 0) { const n = TRACK[0]; return { x: n.x0 + 0.1, y: 0, z: n.z, h: n.h, lean: 0, still: 1 }; }
    const c = { ...TRACK[i] }, n = TRACK[i + 1];
    let r = { x: c.x, y: c.y, z: c.z, h: c.h, lean: 0, still: t - c.t };
    const prev = i > 0 && TRACK[i - 1].k === c.k ? TRACK[i - 1].x : c.x0, k = out(seg(t, c.t, c.t + 0.07), 2); r.x = mix(prev, c.x, k); r.lean = -0.10 * (1 - k);
    if (!n || n.k !== c.k) { // the word is typed: act, then travel to the next one
      if (c.k === "b") c.x = t < T.stop ? c.x : p0[0] - R - 0.36;
      const go = c.k === "b" ? T.stop + 0.16 : c.k === "tidy" ? T.tidy + 0.5 : c.k === "stop" ? 22.35 : c.k === "more" ? 20.3 : c.k === "night" ? 7.75 : c.k === "name" ? T.dot + 0.05 : c.t + 0.42;
      if (!n) return r; const to = { x: n.x0, y: n.y, z: n.z, h: n.h, t: n.t };
      if (c.k === "b") { // hops back over the full stop, comes down between it and the last letter, and squeezes it out
        const a = smooth(seg(t, 1.2, 1.56)), b = Math.pow(seg(t, 1.6, T.stop), 2.2); r.x = mix(r.x, p0[0] - R - 0.36, smooth(seg(t, 1.24, 1.66))); r.y = 2.3 * a * (1 - b); r.lean = 0.16 * Math.sin(Math.PI * seg(t, 1.2, T.stop)) - 0.10 * Math.exp(-7 * Math.max(0, t - T.stop)) * Math.sin(Math.max(0, t - T.stop) * 30); }
      const u = seg(t, go, to.t - 0.04), m = smoother(u);
      if (u > 0) { const v = 30 * u * u * (1 - u) * (1 - u) / 1.875; r = { x: mix(c.x, to.x, m), y: mix(c.y, to.y, m) + (c.k === "more" ? 3.4 * Math.sin(Math.PI * u) : 0), z: mix(c.z, to.z, m) + (c.k === "b" ? -0.95 * Math.sin(Math.PI * u) : 0), h: mix(c.h, to.h, m), lean: -0.32 * v * Math.sign(to.x - c.x) * Math.min(1, Math.abs(to.x - c.x) / 8), still: u < 1 ? 0 : t - to.t }; }
    }
    return r;
  }

  /* ---------- the camera: eye, aim, focal, what it focuses on (m: the marble, else a z plane) */
  const wide = (w, x) => (LANG === "fr" ? [0, 1] : [(w.x1 - w.x0 - x) / 2, (w.x1 - w.x0) / x]), [nd, nk] = wide(W.night, 20.3), [wd, wk] = wide(W.water, 21.7); // framed on the French words: a longer one moves the camera to its middle, and back
  const mx = (W.music.x0 + W.music.x1) / 2, C = [
    [0.0, [0, 3.62, 31], [0, 3.62, 0], 28, 0.0], [0.92, [0, 3.62, 30.2], [0, 3.62, 0], 28, 0.0],
    [1.62, [16.6, 1.25, 9.6], [8.6, 2.5, -1.2], 34, 0.05], [2.2, [21.5, 1.6, 13.5], [19.5, 2.0, 0], 33, 0.05],
    [3.3, [cx - 0.6, 4.6, 27.3], [cx + 0.7, 1.35, 0], 31, 0.04], [4.55, [cx + 1.6, 5.6, 25.0], [cx + 0.5, 0.95, 0], 31, 0.04], [5.3, [cx + 3.6, 4.3, 22.6], [cx + 0.9, 1.05, 0], 31, 0.04], [5.95, [cx + 7.0, 2.5, 22.5], [cx + 8.6, 1.9, 0.5], 31, 0.045],
    [6.6, [W.night.x0 + 1.5 + nd, 2.3, 26 * nk], [W.night.x0 + 5.0 + nd, 2.1, 0], 31, 0.045], [7.3, [W.night.x0 + 8.8 + nd, 2.0, 27.5 * nk], [W.night.x0 + 10.3 + nd, 2.0, 0], 31, 0.045],
    [8.6, [W.night.x0 + 11.4 + nd, 1.7, 25 * nk], [W.night.x0 + 10.4 + nd, 2.0, 0], 31, 0.045], [9.5, [W.night.x1 + 7, 2.6, 23], [W.night.x1 + 10.5, 1.8, 0], 31, 0.045], [10.5, [W.water.x0 + 8.4 + wd, 3.6, 27 * wk], [W.water.x0 + 10.3 + wd, 1.25, 0], 31, 0.04],
    [11.75, [W.water.x0 + 10.4 + wd, 4.6, 25.5 * wk], [W.water.x0 + 10.0 + wd, 0.95, 0], 31, 0.04], [12.75, [W.water.x1 + 9, 3.8, 24.5], [W.water.x1 + 13.5, 2.9, 0], 32, 0.04],
    [13.35, [mx - 9.0, 2.8, 37.5], [mx - 0.6, 3.9, 0], 31, 0.04], [14.5, [mx - 17.5, 1.3, 29.5], [mx - 1.9, 4.3, 0], 34, 0.045], [15.7, [mx + 3.0, 1.0, 35.0], [mx + 0.4, 4.4, 0], 33.5, 0.045], [17.0, [mx + 18.0, 3.6, 32.0], [mx + 2.6, 3.9, 0], 34, 0.04],
    [17.75, [CX - 5, 4.2, 26], [CX - 2, 3.2, 0], 32, 0.04], [19.2, [CX + 0.6, 3.4, 25.5], [CX + 0.5, 2.8, 0], 31, 0.04], [20.9, [CX + 2.6, 2.4, 21.5], [CX, 3.2, 0], 33, 0.045],
    [21.5, [CX - 1.0, 3.3, 23.5], [CX, 3.9, 1], 33, 0.05], [22.7, [CX - 10, 3.0, 23], [CX - 1.0, 3.9, 3], 33, 0.06], [24.0, [CX - 3.6, 3.4, 28.5], [CX, 3.9, 3], 32, 0.05],
    [25.5, [CX + 4.2, 5.2, 29.5], [CX + 1.2, 2.6, 0], 32, 0.03], [26.8, [CX + 2.0, 6.4, 32.5], [CX + 1.0, 1.75, 0.4], 30, 0.03], [27.95, [CX + 0.6, 10.6, 36.4], [CX + 0.45, 0.45, 3.9], 30, 0.03], [31.7, [CX + 0.1, 10.3, 35.0], [CX + 0.45, 0.45, 3.9], 30, 0.03],
  ];
  const flat = C.map((k) => [...k[1], ...k[2], k[3], k[4]]), CT = C.map((k) => k[0]);
  const slope = flat.map((v, i) => v.map((_, j) => { // slopes that never overshoot (Fritsch-Carlson)
    if (i === 0 || i === flat.length - 1) return 0;
    const h0 = CT[i] - CT[i - 1], h1 = CT[i + 1] - CT[i], d0 = (flat[i][j] - flat[i - 1][j]) / h0, d1 = (flat[i + 1][j] - flat[i][j]) / h1;
    return d0 * d1 <= 0 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1); }));
  function camera(t) {
    let i = 0; while (i < CT.length - 2 && t >= CT[i + 1]) i++;
    const h = CT[i + 1] - CT[i], u = clamp((t - CT[i]) / h), u2 = u * u, u3 = u2 * u;
    const v = flat[i].map((a, j) => (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * h * slope[i][j] + (-2 * u3 + 3 * u2) * flat[i + 1][j] + (u3 - u2) * h * slope[i + 1][j]);
    const shake = Math.exp(-Math.max(0, t - T.kick) * 14) * (t > T.kick ? 1 : 0) * 0.25 + Math.exp(-Math.max(0, t - T.dot) * 12) * (t > T.dot ? 1 : 0) * 0.08;
    return { eye: [v[0], v[1] + shake * Math.sin(t * 90), v[2]], aim: [v[3], v[4], v[5]], fov: v[6], lens: v[7] };
  }

  /* ---------- the light: day, the switch, night, and day again on the first beat of the music */
  function light(t) {
    const night = t < T.dark ? 0 : t < T.day ? smooth(seg(t, T.dark, T.dark + 0.07)) : 1 - smooth(seg(t, T.day, T.day + 0.30));
    const neon = t < T.dark ? 0 : 0.35 * smooth(seg(t, T.dark + 0.07, T.dark + 0.10)) * (1 - smooth(seg(t, T.dark + 0.15, T.dark + 0.18))) + out(seg(t, T.dark + 0.25, T.dark + 0.5), 2);
    const lamp = t < T.dark ? 0 : t < T.day ? out(seg(t, T.dark + 0.5, T.dark + 1.1), 2) : 1 - smooth(seg(t, T.day, T.day + 0.20));
    return { flat: 1 - smooth(seg(t, 0.92, 1.5)), night, lamp, neon };
  }
  const glassy = (t) => seg(t, T.glass, T.glass + 0.55) * (1 - seg(t, T.dot + 0.12, T.dot + 0.55)); // glass for the whole trip, a full stop again once home
  const sunDir = (t) => { const u = smoother(seg(t, 3.35, 4.7)) * (t < 7.2 ? 1 : 0), a = [-0.52, 0.80, 0.50], b = [-0.30, 0.27, -0.86]; return a.map((v, i) => mix(v, b[i], u)); }; // the sun goes round behind the glass
  const edges = (t) => ZONES.map((z, i) => z[1] - (i === 5 ? 26 * out(seg(t, T.kick, T.kick + 0.6), 2) : 0)); // the kick pushes the yellow out of the frame
  /* what can be read on the screen at t: the words typed, not yet erased */
  const GONE = { a: 2.3, b: 2.5, glass: 6.0, night: 9.1, water: 12.4, music: 17.2, more: T.kick, stop: 22.36, tidy: T.tidy + 0.62 };
  const reads = (t) => { const o = []; for (const k of ["a", "b", "glass", "night", "water", "music", "more", "stop", "tidy", "name", "l1", "l2"]) { const w = W[k]; if (t >= (GONE[k] ?? 1e9)) continue; if (k === "name") { if (t > 26.2) o.push(w.str); continue; }
      const n = w.g.filter((g) => t >= g.t).length; if (n === w.g.length) o.push(w.str); else if (n) o.push(w.str.slice(0, [...w.str].reduce((m, c, i) => (m.n < n ? { n: m.n + (c === " " || c === "\u00a0" ? 0 : 1), i: i + 1 } : m), { n: 0, i: 0 }).i)); } return o.join(" "); };
  const api = { reads, sunDir, edges, E: 4, R, T, W, ZONES, WATER, HITS, SKIPS, CX, HX, HZ, FROZEN, FINAL, nameDot, iDot, jump, marble, caret, camera, light, glassy, clamp, mix, smooth, smoother, seg, out, spring, NZ };
  root.SCORE = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
