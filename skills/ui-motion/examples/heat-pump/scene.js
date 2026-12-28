/* The coldest thing outside: the whole picture is one function of time, drawFilm(t). World units = frame pixels at camera x1. */
(function () {
  const W = 1920, H = 1080, TAU = Math.PI * 2, PI = Math.PI;
  const cv = document.getElementById("world");
  const g = cv.getContext("2d");

  /* ---------- maths ---------- */
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, u) => a + (b - a) * u;
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const io = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const sine = (u) => 0.5 - 0.5 * Math.cos(PI * u);
  const out = (u) => 1 - Math.pow(1 - u, 3);
  const back = (u) => { const c = 1.9; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };
  const boing = (t, a, d = 0.5) => (t < a ? 0 : Math.exp(-(t - a) / (d / 3)) * Math.cos((t - a) * 22)); // 1 at the hit, rings out
  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const mod = (a, n) => ((a % n) + n) % n;
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, u) => { const A = hex(a), B = hex(b); return "#" + A.map((v, i) => Math.round(lerp(v, B[i], clamp(u))).toString(16).padStart(2, "0")).join(""); };
  const rgba = (c, a) => `rgba(${hex(c).join(",")},${a})`;
  /* piecewise value: [[t, v], ...], eased between keys */
  function key(t, ks, ease = sine) {
    if (t <= ks[0][0]) return ks[0][1];
    for (let i = 1; i < ks.length; i++) if (t <= ks[i][0]) return lerp(ks[i - 1][1], ks[i][1], ease(seg(t, ks[i - 1][0], ks[i][0])));
    return ks[ks.length - 1][1];
  }

  /* ---------- brushes ---------- */
  const fill = (c) => { g.fillStyle = c; g.fill(); };
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2))); };
  const box = (x, y, w, h, c, r = 0) => { rr(x, y, w, h, r); fill(c); };
  const disc = (x, y, r, c) => { g.beginPath(); g.arc(x, y, Math.max(0, r), 0, TAU); fill(c); };
  const oval = (x, y, rx, ry, c, rot = 0) => { g.beginPath(); g.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), rot, 0, TAU); fill(c); };
  const poly = (pts, c) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); fill(c); };
  const smooth = (pts) => { // closed curve through the middles
    const n = pts.length; g.beginPath(); g.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
    g.closePath();
  };
  const blob = (pts, c) => { smooth(pts); fill(c); };
  const stroke = (pts, c, w, cap = "round") => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.strokeStyle = c; g.lineWidth = w; g.lineCap = cap; g.lineJoin = "round"; g.stroke(); };
  /* a brush stroke: thin at both ends, fat in the middle, along a quadratic */
  function brush(x0, y0, mx, my, x1, y1, w, c) {
    const L = [], R = [];
    for (let i = 0; i <= 12; i++) {
      const u = i / 12, v = 1 - u, x = v * v * x0 + 2 * v * u * mx + u * u * x1, y = v * v * y0 + 2 * v * u * my + u * u * y1;
      const dx = 2 * v * (mx - x0) + 2 * u * (x1 - mx), dy = 2 * v * (my - y0) + 2 * u * (y1 - my), d = Math.hypot(dx, dy) || 1, h = w * (0.18 + Math.sin(PI * u)) / 2;
      L.push([x - (dy / d) * h, y + (dx / d) * h]); R.push([x + (dy / d) * h, y - (dx / d) * h]);
    }
    poly(L.concat(R.reverse()), c);
  }
  const grad = (x0, y0, x1, y1, stops) => { const l = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([o, c]) => l.addColorStop(o, c)); return l; };
  const glow = (x, y, r, c, a) => { if (a <= 0 || r <= 0) return; const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, rgba(c, a)); q.addColorStop(1, rgba(c, 0)); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); };
  const save = (f) => { g.save(); f(); g.restore(); };
  /* a shape with a hand-cut edge: rectangle whose sides wobble */
  function cutRect(x, y, w, h, c, seed, j = 4) {
    const pts = [], n = 6;
    for (let i = 0; i < n; i++) pts.push([x + (w * i) / n, y + (rnd(seed + i) - 0.5) * j]);
    for (let i = 0; i < n; i++) pts.push([x + w + (rnd(seed + 20 + i) - 0.5) * j, y + (h * i) / n]);
    for (let i = 0; i < n; i++) pts.push([x + w - (w * i) / n, y + h + (rnd(seed + 40 + i) - 0.5) * j]);
    for (let i = 0; i < n; i++) pts.push([x + (rnd(seed + 60 + i) - 0.5) * j, y + h - (h * i) / n]);
    poly(pts, c);
  }

  const INK = "#10163a", CREAM = "#fbf0d8", ICE = "#bfe8fb", COLD = "#62bdee", COLD2 = "#2f76c4", HOT = "#ff5a33", HOT2 = "#c0253f", EMBER = "#ff8626", CORE = "#ffd65a", BOLT = "#ffe040";

  /* ---------- how warm the room is (0 cold, 1 warm) ---------- */
  const warmth = (t) => key(t, [[0, 0], [1.25, 0], [2.05, 1], [3.2, 1], [8, 0.25], [13, 0.06], [15.7, 0.06], [16.25, 0.32], [16.75, 0.55], [17.25, 0.76], [17.9, 1], [25, 1]]);

  /* ---------- camera: centre (x, y) and scale, zoom interpolated in log ---------- */
  const CAM = [
    [0, 928, 512, 1.38], [1.2, 958, 545, 1.0], [2.65, 945, 548, 1.05], [3.7, 505, 690, 2.75], [5.75, 508, 684, 2.85], [6.45, 392, 690, 4.2], [7.15, 394, 690, 4.35], [8.05, 420, 520, 1.5], [8.8, 418, 518, 1.54], [9.3, 512, 685, 2.7], [11.45, 514, 688, 2.82],
    [12.15, 556, 646, 2.95], [12.7, 556, 648, 2.7], [12.97, 558, 650, 2.7], [13.12, 566, 690, 3.75], [14.2, 562, 676, 3.85], [14.6, 562, 676, 3.88], [15.55, 1512, 588, 1.72], [17.9, 1522, 586, 1.76], [18.55, 730, 915, 3.7], [20.3, 722, 915, 3.85], [21.45, 950, 530, 1.02], [25, 920, 522, 1.07],
  ];
  function camera(t) {
    let i = 0; while (i < CAM.length - 2 && t > CAM[i + 1][0]) i++;
    const A = CAM[i], B = CAM[i + 1], u = seg(t, A[0], B[0]), big = Math.hypot(B[1] - A[1], B[2] - A[2]) > 60 || Math.abs(Math.log(B[3] / A[3])) > 0.3;
    const e = big ? io(u) : sine(u), s = Math.exp(lerp(Math.log(A[3]), Math.log(B[3]), e));
    /* travel with the apparent size so that the subject does not swim out */
    let q = e; if (Math.abs(B[3] - A[3]) > 0.4) q = (1 / A[3] - 1 / s) / (1 / A[3] - 1 / B[3]);
    q = lerp(q, e, 0.45);
    const c = { x: lerp(A[1], B[1], q), y: lerp(A[2], B[2], q), s };
    const k = boing(t, 13.0, 0.55); c.y += 9 * k; c.x += 4 * boing(t, 13.03, 0.4); // the press shakes the lens
    return c;
  }

  /* ---------- sky, hills, pines ---------- */
  function sky(t, c) {
    g.fillStyle = grad(0, 0, 0, 900, [[0, "#0a0f30"], [0.55, "#1a2860"], [1, "#4a68a8"]]); g.fillRect(-600, -500, 1470, 1400);
    for (let i = 0; i < 90; i++) { const s = 1 + rnd(i + 3) * rnd(i + 5) * 3, a = 0.5 + 0.4 * Math.sin(t * (1.5 + rnd(i) * 3) + i); disc(-100 + rnd(i + 11) * 960, -60 + rnd(i + 29) * 640, s, rgba("#fdf3d0", a)); }
    glow(822, 104, 200, "#fbeec4", 0.28); disc(822, 104, 48, "#fbeec4");
    disc(809, 93, 11, "#eedba6"); disc(838, 120, 13, "#eedba6"); disc(833, 82, 5, "#eedba6");
    const hill = (base, amp, seed, col) => { g.beginPath(); g.moveTo(-600, 1000); for (let x = -600; x <= 880; x += 20) g.lineTo(x, base - amp * (0.6 * Math.sin(x / 210 + seed) + 0.4 * Math.sin(x / 83 + seed * 3))); g.lineTo(880, 1000); g.closePath(); fill(col); };
    hill(690, 60, 1.3, "#2b3f7e"); hill(760, 40, 4.0, "#223266");
    /* a lit village far off */
    [[40, 56, 46], [106, 44, 34], [590, 50, 40], [650, 66, 54], [724, 40, 30]].forEach(([x, w, h], i) => {
      const y = 752 + 10 * Math.sin(i * 2);
      cutRect(x, y - h, w, h + 20, "#1a2452", i * 7, 3); poly([[x - 6, y - h], [x + w / 2, y - h - 28], [x + w + 6, y - h]], "#c9d8f0");
      box(x + w * 0.22, y - h + 12, 11, 14, "#ffc862"); if (i % 2) box(x + w * 0.62, y - h + 12, 11, 14, "#ffc862");
    });
    const fir = (x, y, h, col, cap) => { for (let k = 0; k < 4; k++) { const yy = y - h + k * h * 0.2, hw = h * (0.1 + k * 0.055); poly([[x, yy], [x + hw, yy + h * 0.3], [x + hw * 0.35, yy + h * 0.26], [x - hw * 0.35, yy + h * 0.27], [x - hw, yy + h * 0.3]], col); brush(x - hw * 0.7, yy + h * 0.23, x - hw * 0.25, yy + h * 0.1, x, yy + 3, h * 0.035, cap); } box(x - h * 0.025, y - h * 0.16, h * 0.05, h * 0.18, col); };
    fir(105, 840, 300, "#142050", "#9fb6df"); fir(2, 865, 210, "#111a45", "#8aa2d0"); fir(808, 850, 250, "#142050", "#9fb6df"); fir(-190, 850, 330, "#111a45", "#8aa2d0"); fir(505, 800, 130, "#1b2960", "#8aa2d0");
  }

  /* ---------- snowy ground, outside ---------- */
  function garden() {
    const top = [[-600, 866], [-300, 852], [0, 872], [170, 884], [430, 880], [700, 886], [800, 868], [862, 874]];
    g.beginPath(); g.moveTo(-600, 1500); top.forEach((p) => g.lineTo(p[0], p[1])); g.lineTo(862, 1500); g.closePath(); fill("#dce8f7");
    g.beginPath(); g.moveTo(-600, 1500); g.lineTo(-600, 930); g.bezierCurveTo(-200, 905, 180, 958, 420, 935); g.bezierCurveTo(600, 920, 750, 960, 862, 935); g.lineTo(862, 1500); g.closePath(); fill("#b9cdea");
    g.beginPath(); g.moveTo(-600, 1500); g.lineTo(-600, 1035); g.bezierCurveTo(-100, 1000, 300, 1070, 862, 1025); g.lineTo(862, 1500); g.closePath(); fill("#8fa9d6");
    for (let i = 0; i < 26; i++) { const x = -250 + rnd(i + 5) * 1080, y = 900 + rnd(i + 55) * 170; brush(x, y, x + 14, y - 4, x + 30 + rnd(i) * 26, y, 5, "#f4f8ff"); }
  }
  const TITLED = [[3.3, 11.85, 1310, 390], [11.85, 14.8, 860, 390], [18.2, 20.75, 980, 330], [21.1, 25, 700, 450]];
  function quiet(t, x, y) { // is this point of the world behind a line of type?
    const c = camera(t), sx = (x - c.x) * c.s + W / 2, sy = (y - c.y) * c.s + H / 2;
    return TITLED.some(([a, b, w, h]) => t >= a && t <= b && sx < w && sy < h);
  }
  function snowfall(t, front) {
    const n = front ? 46 : 110;
    for (let i = 0; i < n; i++) {
      const k = i + (front ? 500 : 0), sp = front ? 110 + rnd(k) * 90 : 38 + rnd(k) * 40, r = front ? 3 + rnd(k + 1) * 3.6 : 1.4 + rnd(k + 1) * 2.4;
      const y = mod(rnd(k + 2) * 1300 + t * sp, 1300) - 220, x = mod(rnd(k + 3) * 1500 + t * 16 + Math.sin(t * 1.3 + k) * 18, 1500) - 620;
      const thin = front ? 1 - seg(t, 21.0, 21.8) : 1;
      if (x < 852 && thin > 0 && !quiet(t, x, y)) disc(x, y, r * thin, rgba("#f4f8ff", front ? 0.92 : 0.6));
    }
  }

  /* ---------- the room ---------- */
  function room(t, w) {
    const wallC = mix("#2d2c5c", "#d9603f", w), dark = mix("#232249", "#b8452f", w), floor = mix("#1c1b3d", "#6d2a2c", w);
    box(958, -500, 1500, 1390, wallC);
    for (let i = 0; i < 16; i++) { const x = 1010 + i * 92; brush(x, -80, x + 7, 420, x - 2, 884, 9, rgba("#000000", 0.07)); }
    for (let i = 0; i < 60; i++) { const x = 1055 + (i % 10) * 92, y = 60 + Math.floor(i / 10) * 140 + (i % 2) * 70; if (y < 850) { brush(x - 9, y, x, y - 9, x + 9, y, 6, rgba("#ffffff", 0.07)); brush(x, y - 14, x + 3, y, x, y + 14, 5, rgba("#ffffff", 0.07)); } }
    /* floor */
    g.beginPath(); g.moveTo(958, 884); g.lineTo(2500, 874); g.lineTo(2500, 1500); g.lineTo(958, 1500); g.closePath(); fill(floor);
    for (let i = 0; i < 9; i++) brush(980 + i * 130, 912 + (i % 3) * 44, 1060 + i * 130, 908 + (i % 3) * 44, 1150 + i * 130, 912 + (i % 3) * 44, 4, rgba("#000000", 0.18));
    box(958, 866, 1500, 20, dark);
    if (t >= 20.6) return; // the last picture keeps only what counts
    /* a framed picture of summer, the only warm thing at first */
    save(() => { g.translate(1665, 290); g.rotate(0.025); cutRect(-86, -68, 172, 136, mix("#6a5a6e", "#f0c27b", w), 3); cutRect(-72, -54, 144, 108, mix("#4a5a8c", "#8fd0d8", w), 9, 2); disc(28, -20, 18, mix("#a89a80", "#ffd65a", w)); blob([[-72, 54], [-72, 20], [-30, 0], [10, 26], [44, 12], [72, 28], [72, 54]], mix("#2f4a5a", "#3f8a62", w)); });
    /* lamp */
    stroke([[1868, 884], [1862, 470]], mix("#14132e", "#4a1e22", w), 9);
    poly([[1810, 488], [1920, 484], [1892, 398], [1836, 400]], mix("#5c5478", "#ffd65a", w)); glow(1864, 490, 260, "#ffcf70", 0.4 * w);
  }
  function wall() {
    cutRect(852, -520, 112, 1900, "#6e3f55", 90, 3);
    for (let i = -6; i < 24; i++) { const y = i * 58; if (y > 1320) break; box(852, y, 112, 5, "#4f2a44"); box(890 + ((i & 1) ? 34 : 0), y + 5, 5, 53, "#4f2a44"); if (mod(i, 3) === 0) box(858, y + 12, 26, 34, "#83495c"); }
    box(958, -520, 9, 1900, "#3e2038"); box(848, -520, 8, 1900, "#8d5668");
  }

  /* ---------- glass pipes ---------- */
  function pipe(pts) {
    const path = () => { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length - 1; i++) g.arcTo(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 34); g.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]); };
    g.lineCap = "round"; g.lineJoin = "round";
    path(); g.strokeStyle = "#b4683f"; g.lineWidth = 40; g.stroke();
    path(); g.strokeStyle = "#e79a63"; g.lineWidth = 32; g.stroke();
    path(); g.strokeStyle = "#232a55"; g.lineWidth = 23; g.stroke();
    path(); g.strokeStyle = rgba("#9fc4ee", 0.2); g.lineWidth = 13; g.stroke();
  }
  const P_HOT = [[660, 600], [660, 468], [1070, 468], [1070, 750], [1180, 750]];
  const P_LOW = [[1280, 800], [1190, 860], [1190, 956], [250, 956], [250, 750], [300, 722]];
  const P_MID = [[470, 700], [548, 640], [610, 710], [640, 740]];

  /* a glass chamber (rounded), back and front */
  function tankBack(x, y, w, h) { box(x - w / 2 - 12, y - h / 2 - 12, w + 24, h + 24, "#b4683f", h); box(x - w / 2 - 5, y - h / 2 - 5, w + 10, h + 10, "#e79a63", h); box(x - w / 2, y - h / 2, w, h, "#1d2450", h); }
  function tankFront(x, y, w, h) {
    box(x - w / 2, y - h / 2, w, h, rgba("#a8d4ff", 0.1), h);
    brush(x - w * 0.36, y - h * 0.22, x - w * 0.26, y - h * 0.43, x + w * 0.02, y - h * 0.4, 7, rgba("#ffffff", 0.5));
    brush(x + w * 0.22, y + h * 0.4, x + w * 0.37, y + h * 0.32, x + w * 0.42, y + h * 0.12, 4, rgba("#ffffff", 0.3));
  }
  /* frost that creeps over the glass: it is colder than the air */
  function frost(x, y, w, h, a, seed) {
    if (a <= 0) return;
    for (let i = 0; i < 30; i++) {
      const u = i / 30 * TAU, k = clamp(a * 1.8 - rnd(i + seed) * 0.8), cx = x + Math.cos(u) * (w / 2 + 2) * (Math.abs(Math.cos(u)) > 0.7 ? 1 : 1.04), cy = y + Math.sin(u) * (h / 2 + 4);
      if (k <= 0) continue;
      const s = (6 + rnd(i + seed + 3) * 11) * out(k);
      for (let a2 = 0; a2 < 6; a2++) { const th = a2 * TAU / 6 + rnd(i) * 2; stroke([[cx, cy], [cx + Math.cos(th) * s, cy + Math.sin(th) * s]], rgba("#eef8ff", 0.92), 2.2); }
      disc(cx, cy, s * 0.28, "#eef8ff");
    }
  }

  /* ---------- the outdoor unit ---------- */
  function unitBody(t, open) {
    box(150, 884, 48, 26, "#2a2f55", 5); box(722, 884, 48, 26, "#2a2f55", 5);
    cutRect(128, 440, 668, 450, "#46619c", 40, 4);
    cutRect(148, 460, 628, 410, "#202a5c", 44, 3);
    cutRect(128, 440, 668, 16, "#6a86bf", 48, 3);
  }
  function unitSnow() {
    g.save(); g.translate(0, -100);
    blob([[112, 544], [130, 512], [200, 498], [300, 508], [380, 490], [500, 505], [590, 492], [700, 500], [790, 516], [812, 546], [740, 552], [600, 544], [450, 556], [300, 546], [190, 558]], "#eef4ff");
    brush(150, 540, 450, 564, 780, 536, 10, "#c3d5f0");
    g.restore();
  }
  function fan(t, x, y, r) {
    disc(x, y, r, "#18214c");
    save(() => { g.translate(x, y); g.rotate(t * 7); for (let i = 0; i < 4; i++) { g.rotate(TAU / 4); blob([[6, -8], [r * 0.55, -r * 0.45], [r * 0.9, -r * 0.12], [r * 0.6, r * 0.22], [10, 8]], "#54679f"); } disc(0, 0, r * 0.16, "#8ea3d2"); });
  }
  function unitFront(t, slide) {
    if (slide >= 1) return;
    save(() => {
      const k = io(slide), kx = Math.cos(k * PI * 0.62); // swings towards us on its left hinge
      g.translate(140, 667); g.transform(Math.max(0.001, kx), -0.16 * Math.sin(k * PI), 0, 1, 0, 0); g.translate(-140, -667);
      g.globalAlpha = 1 - seg(slide, 0.82, 1);
      cutRect(140, 452, 644, 430, "#5874ae", 52, 3); cutRect(160, 470, 604, 394, "#4b649f", 56, 3);
      fan(t, 345, 668, 165);
      for (let i = -6; i <= 6; i++) { const y = 668 + i * 27, hw = Math.sqrt(Math.max(0, 176 * 176 - (i * 27) ** 2)); box(345 - hw, y - 3, hw * 2, 6, "#8ea3d2", 3); }
      for (let i = 0; i < 11; i++) box(560, 510 + i * 31, 170, 11, "#31447a", 5);
      brush(170, 490, 180, 660, 172, 850, 8, rgba("#ffffff", 0.25));
    });
  }

  /* ---------- socket, cable, motor, piston ---------- */
  const CABLE = [[858, 596], [812, 600], [786, 560], [770, 520], [724, 512], [672, 520], [660, 545]];
  function along(pts, u) {
    const L = []; let tot = 0; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); L.push(d); tot += d; }
    let d = clamp(u) * tot; for (let i = 0; i < L.length; i++) { if (d <= L[i] || i === L.length - 1) { const k = L[i] ? d / L[i] : 0; return { x: lerp(pts[i][0], pts[i + 1][0], k), y: lerp(pts[i][1], pts[i + 1][1], k), a: Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]) }; } d -= L[i]; }
  }
  function cable() {
    stroke(CABLE, INK, 15); stroke(CABLE, "#ffc53a", 9);
    box(826, 566, 34, 62, "#f4ead2", 7); disc(843, 586, 4.5, INK); disc(843, 607, 4.5, INK);
  }
  const press = (t) => key(t, [[0, 0], [12.0, 0], [12.6, -0.08], [12.9, -0.12], [13.02, 1], [13.9, 1], [14.45, 0.55], [14.8, 0]], (u) => u * u * (3 - 2 * u));
  function compressorBack() { box(586, 574, 148, 214, "#b4683f", 34); box(593, 581, 134, 200, "#e79a63", 30); box(599, 587, 122, 188, "#1d2450", 26); }
  function compressorFront(t) {
    const p = press(t), py = 596 + p * 96;
    box(652, 562, 16, py - 562, "#9aa7c8"); cutRect(601, py, 118, 24, "#8592b8", 71, 2); box(603, py + 3, 114, 6, "#c6d0ea", 3);
    box(599, 587, 122, 188, rgba("#a8d4ff", 0.08), 26); brush(610, 620, 606, 700, 614, 752, 6, rgba("#ffffff", 0.35));
    /* the motor that drives it */
    const shake = t > 12.55 && t < 13.6 ? Math.sin(t * 90) * 1.6 : 0;
    cutRect(622 + shake, 528, 78, 52, "#3a4677", 75, 2); box(628 + shake, 535, 66, 8, "#8ea3d2", 4);
    disc(661 + shake, 560, 11, mix("#1c2348", BOLT, seg(t, 12.55, 12.75) * (1 - seg(t, 14.4, 15))));
    glow(661, 558, 70, BOLT, 0.55 * seg(t, 12.55, 12.75) * (1 - seg(t, 13.5, 14.5)));
  }
  /* radiator: fins behind the indoor chamber */
  function radiator(t, hotA) {
    for (let i = 0; i < 9; i++) { const x = 1122 + i * 38; cutRect(x, 650, 28, 208, mix("#8890b4", "#ffe3bd", hotA), 110 + i, 2); box(x + 3, 656, 7, 196, rgba("#ffffff", 0.3), 4); }
    box(1116, 858, 30, 26, "#2a2444", 5); box(1420, 858, 30, 26, "#2a2444", 5);
  }
  function valve(t) {
    const squeeze = seg(t, 18.6, 18.8) * (1 - seg(t, 19.25, 19.5));
    /* the throat: the pipe closes down to a slit */
    for (const sg of [-1, 1]) {
      const y = 956 + sg * 34;
      poly([[874, y + sg * 12], [946, y + sg * 12], [938, y], [918, 956 + sg * 9], [902, 956 + sg * 9], [882, y]], "#e4483a");
      poly([[884, y + sg * 6], [936, y + sg * 6], [916, 956 + sg * 14], [904, 956 + sg * 14]], "#b32d3c");
    }
    stroke([[910, 912], [910, 892]], "#9aa7c8", 10);
    save(() => { g.translate(910, 888); g.rotate(squeeze * 1.3); cutRect(-32, -9, 64, 18, "#e4483a", 134, 2); disc(0, 0, 7, CREAM); });
  }

  /* ---------- the units of heat ---------- */
  /* kind: 0 = taken from the air (ice rim), 1 = bought as electricity (yellow core) */
  function ember(x, y, r, t, i, kind, alpha = 1) {
    if (r <= 0.2 || alpha <= 0) return;
    save(() => {
      g.globalAlpha = alpha;
      glow(x, y, r * 2.8, EMBER, 0.42);
      const sway = Math.sin(t * 7 + i * 2.1) * 0.16;
      const flame = (q, dy, col) => {
        const tx = x + sway * q * 1.3 + q * 0.12, ty = y + dy - q * 1.62;
        g.beginPath(); g.moveTo(tx, ty);
        g.bezierCurveTo(x + q * (0.3 + sway), y + dy - q * 0.9, x + q * 1.12, y + dy - q * 0.55, x + q * 1.04, y + dy + q * 0.18);
        g.bezierCurveTo(x + q * 0.98, y + dy + q * 0.86, x + q * 0.46, y + dy + q * 1.1, x, y + dy + q * 1.1);
        g.bezierCurveTo(x - q * 0.52, y + dy + q * 1.1, x - q * 1.04, y + dy + q * 0.82, x - q * 1.04, y + dy + q * 0.12);
        g.bezierCurveTo(x - q * 1.04, y + dy - q * 0.42, x - q * 0.62, y + dy - q * 0.62, x - q * 0.55, y + dy - q * 1.08);
        g.bezierCurveTo(x - q * 0.2, y + dy - q * 0.86, x - q * 0.2, y + dy - q * 0.7, x - q * 0.06, y + dy - q * 0.6);
        g.bezierCurveTo(x - q * 0.02, y + dy - q * 1.0, x + q * 0.02, y + dy - q * 1.3, tx, ty);
        g.closePath(); fill(col);
      };
      flame(r * 1.22, -r * 0.02, kind ? "#fff0a0" : ICE);
      flame(r * 0.96, r * 0.08, kind ? "#ff9d1f" : "#ff7420");
      flame(r * 0.6, r * 0.36, kind ? "#fff6b8" : CORE);
      if (kind) bolt(x, y + r * 0.4, r * 0.52, "#d9621a");
    });
  }
  function bolt(x, y, r, c) { poly([[x + r * 0.22, y - r], [x - r * 0.62, y + r * 0.14], [x - r * 0.06, y + r * 0.14], [x - r * 0.26, y + r], [x + r * 0.62, y - r * 0.18], [x + r * 0.06, y - r * 0.18]], c); }
  function boltUnit(x, y, r, a = 0) {
    save(() => { g.translate(x, y); g.rotate(a); glow(0, 0, r * 2.8, BOLT, 0.5); bolt(0, 0, r * 1.55, INK); bolt(0, 0, r * 1.25, BOLT); brush(-r * 0.55, r * 0.02, -r * 0.2, -r * 0.45, r * 0.1, -r * 0.8, r * 0.16, "#fffbe0"); });
  }

  /* ---------- the refrigerant, a creature ---------- */
  function path3(t, a, b, pts) { return along(pts, io(seg(t, a, b))); }
  function creature(t) {
    /* where */
    let p = { x: 390, y: 722 }, stretch = 0, dir = 0, vis = 1;
    const go = (a, b, pts) => { const u = seg(t, a, b), q = path3(t, a, b, pts); p = q; dir = q.a; stretch = Math.sin(PI * clamp(u * 1.04)) ** 0.6; };
    if (t < 2.95) vis = 0;
    else if (t < 3.8) go(2.95, 3.8, [[250, 930], [250, 750], [300, 722], [390, 722]]);
    else if (t >= 11.5 && t < 12.2) go(11.5, 12.2, [[390, 722], [470, 700], [548, 640], [610, 710], [660, 742]]);
    else if (t >= 12.2 && t < 14.62) p = { x: 660, y: 742 };
    else if (t >= 14.62 && t < 15.55) go(14.62, 15.55, [[660, 740], [660, 468], [1070, 468], [1070, 750], [1270, 752]]);
    else if (t >= 15.55 && t < 18.0) p = { x: 1280, y: 752 };
    else if (t >= 18.0 && t < 18.65) go(18.0, 18.65, [[1280, 752], [1190, 860], [1190, 956], [948, 956]]);
    else if (t >= 18.65 && t < 19.22) { const u = seg(t, 18.65, 19.22); p = { x: lerp(948, 868, io(u)), y: 956 }; stretch = 1; dir = PI; }
    else if (t >= 19.22 && t < 20.35) p = { x: lerp(868, 780, out(seg(t, 19.22, 19.8))), y: 950 };
    else if (t >= 20.35 && t < 22.5) go(20.35, 22.5, [[780, 950], [250, 956], [250, 750], [300, 722], [390, 722]]);
    if (!vis) return null;
    /* how big, how hot, how much of a cloud */
    const r = key(t, [[3.3, 40], [9.3, 40], [9.55, 46], [10.0, 46], [10.2, 52], [10.6, 52], [11.15, 62], [11.5, 56], [12.2, 56], [12.95, 56], [13.08, 40], [14.62, 40], [15.6, 52], [15.9, 49], [16.4, 45], [16.9, 41], [17.4, 36], [18.0, 33], [19.22, 33], [19.45, 45], [20.2, 44], [20.6, 40], [22.5, 54], [25, 54]]);
    const hot = key(t, [[3.3, 0], [12.98, 0], [13.15, 1], [15.6, 1], [17.35, 0.45], [18.0, 0.3], [18.95, 0.25], [19.25, 0], [25, 0]]);
    const puff = key(t, [[3.3, 0], [9.3, 0], [10.0, 0.22], [10.7, 0.45], [11.1, 1], [12.2, 0.85], [12.95, 0.8], [13.05, 0.05], [14.62, 0.1], [15.6, 0.7], [16.4, 0.45], [17.4, 0], [25, 0]]);
    const lie = key(t, [[0, 0], [5.95, 0], [6.55, 1], [8.95, 1], [9.35, 0], [22.7, 0], [23.4, 1], [25, 1]], (u) => back(u));
    const shades = key(t, [[0, 0], [6.45, 0], [6.8, 1], [9.0, 1], [9.3, 0], [23.3, 0], [23.65, 1], [25, 1]], (u) => back(u));
    let mood = "calm";
    if (t >= 3.8 && t < 5.95) mood = "shiver";
    else if ((t >= 6.0 && t < 9.2) || t >= 22.8) mood = "bliss";
    else if (t >= 9.2 && t < 11.5) mood = "wow";
    else if (t >= 12.2 && t < 13.0) mood = "gulp";
    else if (t >= 13.0 && t < 14.62) mood = "strain";
    else if (t >= 15.55 && t < 18) mood = "give";
    else if (t >= 19.22 && t < 20.4) mood = "brr";
    const out1 = (cx, cy, hw, hh) => clamp((Math.max(Math.abs(p.x - cx) / hw, Math.abs(p.y - cy) / hh) - 0.55) / 0.6);
    let pipeness = Math.min(out1(390, 722, 116, 69), out1(660, 700, 80, 100), out1(1280, 752, 116, 65));
    if (t >= 19.22 && t < 20.5) pipeness = 1 - back(seg(t, 19.22, 19.6)) * (1 - seg(t, 20.2, 20.5)); // out of the pinch it opens up for a moment
    return { x: p.x, y: p.y, r, hot, puff, lie, shades, mood, stretch: pipeness, dir };
  }
  function drawCreature(t, c, held) {
    const { hot, puff, lie, stretch, dir, mood } = c;
    const r = lerp(c.r, 17, stretch);
    const tick = Math.floor(t * 10);
    const sh = (mood === "shiver" || mood === "brr") ? Math.sin(t * 55) * 1.8 : mood === "strain" ? Math.sin(t * 70) * 1.4 : 0;
    const flat = mood === "strain" ? 0.24 + 0.3 * Math.max(0, boing(t, 13.02, 0.6)) : mood === "gulp" ? -0.04 : 0;
    const breathe = Math.sin(t * 3.1) * 0.025 + 0.1 * boing(t, 3.8, 0.6) + 0.08 * (boing(t, 9.6, 0.4) + boing(t, 10.2, 0.4) + boing(t, 10.8, 0.4) + boing(t, 19.22, 0.6));
    const ramp = (cs) => { const k = clamp(hot) * (cs.length - 1), i = Math.min(cs.length - 2, Math.floor(k)); return mix(cs[i], cs[i + 1], k - i); };
    const body = ramp([COLD, "#c493e6", "#ff9a7a", HOT]);
    const shade = ramp([COLD2, "#8a5fc0", "#dd5f74", HOT2]);
    const lit = mix(body, "#ffffff", 0.55);
    save(() => {
      g.translate(c.x + sh, c.y);
      if (stretch > 0.001) { g.rotate(dir); g.scale(1 + stretch * 0.75, 1 - stretch * 0.12); g.rotate(-dir); }
      if (mood === "strain") g.translate(0, r * 0.3);
      g.rotate(-0.3 * lie);
      g.scale(1 + flat + breathe, 1 - flat - breathe);
      if (hot > 0.6) glow(0, 0, r * 2.7, "#ff7a3a", 0.55 * (hot - 0.6) / 0.4);
      const outline = (rad, dx, dy) => {
        const pts = [];
        for (let i = 0; i < 56; i++) {
          const a = i / 56 * TAU, up = Math.max(0, Math.cos(a + PI / 2 - 0.12));
          let q = rad * (1 + (1 - puff) * 0.42 * Math.pow(up, 14));
          q *= 1 + puff * (0.13 * Math.abs(Math.sin(a * 4 + t * 2.2)) - 0.03) + 0.014 * (rnd(tick * 31 + i) - 0.5);
          pts.push([dx + Math.cos(a) * q * 1.03, dy + Math.sin(a) * q * 0.97]);
        }
        return pts;
      };
      /* arms behind the head when it sunbathes */
      if (lie > 0.02) for (const s of [-1, 1]) { brush(s * r * 0.82, r * 0.18, s * r * 1.42, -r * 0.12 * lie, s * r * 0.55, -r * 0.62 * lie, r * 0.36, shade); }
      blob(outline(r, 0, 0), shade);
      save(() => { smooth(outline(r, 0, 0)); g.clip(); blob(outline(r * 0.93, -r * 0.09, -r * 0.11), body); oval(-r * 0.34, -r * 0.45, r * 0.34, r * 0.19, lit, -0.6); });
      /* what it carries, seen through it */
      held.forEach((h) => ember(h.x * r, h.y * r, h.r * r, t, h.i, h.kind, 0.96));
      /* face */
      const ey = r * 0.02, ex = r * 0.3, E = r * 0.13;
      const blink = mod(t + 0.4, 2.3) < 0.09;
      const F = held.length ? r * 0.2 : 0; // the face moves down when it is full
      g.save(); g.translate(0, F);
      if (mood === "bliss" || mood === "give") for (const s of [-1, 1]) brush(s * ex - E, ey, s * ex, ey - E * 1.5, s * ex + E, ey, r * 0.085, INK);
      else if (mood === "strain") for (const s of [-1, 1]) { brush(s * ex + s * E, ey - E, s * ex, ey - E * 0.2, s * ex - s * E * 0.7, ey, r * 0.085, INK); brush(s * ex - s * E * 0.7, ey, s * ex, ey + E * 0.2, s * ex + s * E, ey + E, r * 0.085, INK); }
      else if (blink) for (const s of [-1, 1]) brush(s * ex - E, ey, s * ex, ey + E * 0.3, s * ex + E, ey, r * 0.07, INK);
      else for (const s of [-1, 1]) { const big = mood === "gulp" || mood === "wow" ? 1.35 : 1; oval(s * ex, ey, E * 0.82 * big, E * 1.12 * big, INK); disc(s * ex + E * 0.26, ey - E * 0.42, E * 0.34 * big, "#ffffff"); if (mood === "gulp") oval(s * ex, ey, 0, 0, INK); }
      const my = r * 0.36;
      if (mood === "shiver" || mood === "brr") { const z = []; for (let i = 0; i <= 6; i++) z.push([-r * 0.2 + i * r * 0.067, my + (i % 2 ? -1 : 1) * r * 0.035]); stroke(z, INK, r * 0.05); }
      else if (mood === "wow") oval(0, my + r * 0.04, r * 0.11, r * 0.14, INK);
      else if (mood === "gulp") oval(0, my + r * 0.02, r * 0.06, r * 0.06, INK);
      else if (mood === "strain") { box(-r * 0.2, my - r * 0.07, r * 0.4, r * 0.15, "#fff4e0", r * 0.06); stroke([[-r * 0.2, my], [r * 0.2, my]], INK, r * 0.035); stroke([[0, my - r * 0.07], [0, my + r * 0.08]], INK, r * 0.03); }
      else if (mood === "bliss" || mood === "give") { blob([[-r * 0.22, my - r * 0.05], [0, my - r * 0.01], [r * 0.22, my - r * 0.05], [r * 0.13, my + r * 0.13], [0, my + r * 0.17], [-r * 0.13, my + r * 0.13]], INK); oval(0, my + r * 0.11, r * 0.09, r * 0.045, "#ff7d7d"); }
      else brush(-r * 0.13, my, 0, my + r * 0.1, r * 0.13, my, r * 0.065, INK);
      if (mood === "bliss" || mood === "give") for (const s of [-1, 1]) oval(s * r * 0.52, r * 0.24, r * 0.12, r * 0.07, rgba("#ff6f8a", 0.55));
      if (c.shades > 0.01) {
        const dy = -(1 - c.shades) * r * 1.6;
        save(() => {
          g.translate(0, dy);
          for (const s of [-1, 1]) { blob([[s * r * 0.08, -r * 0.16], [s * r * 0.36, -r * 0.2], [s * r * 0.62, -r * 0.15], [s * r * 0.56, r * 0.14], [s * r * 0.33, r * 0.22], [s * r * 0.12, r * 0.11]], INK); brush(s * r * 0.34 - r * 0.14, r * 0.02, s * r * 0.34 - r * 0.07, -r * 0.1, s * r * 0.34 + r * 0.08, -r * 0.11, r * 0.05, "#8fd8ff"); }
          stroke([[-r * 0.1, -r * 0.12], [0, -r * 0.16], [r * 0.1, -r * 0.12]], INK, r * 0.06);
          stroke([[-r * 0.6, -r * 0.13], [-r * 0.82, -r * 0.2]], INK, r * 0.05); stroke([[r * 0.6, -r * 0.13], [r * 0.82, -r * 0.2]], INK, r * 0.05);
        });
      }
      g.restore();
    });
  }
  /* what the creature holds at t: three from the air, then the fourth from the electricity; given back one by one */
  function heldAt(t) {
    const h = [], IN = [9.55, 10.15, 10.75], OUT = [15.75, 16.25, 16.75, 17.25];
    const slot = [[-0.46, -0.45], [0.08, -0.62], [0.55, -0.38], [-0.02, -0.3]];
    for (let i = 0; i < 4; i++) {
      const a = i < 3 ? IN[i] : 13.0;
      if (t >= a && t < OUT[i]) h.push({ i, kind: i === 3 ? 1 : 0, x: slot[i][0] * (i === 3 ? 1 : 1) + 0.03 * Math.sin(t * 4 + i * 2), y: slot[i][1] + 0.035 * Math.cos(t * 3.3 + i), r: 0.235 * (1 + 0.5 * Math.max(0, boing(t, a, 0.5))) });
    }
    return h;
  }

  /* ---------- the person, the cat ---------- */
  function person(t, w) {
    const sk = "#f0b08c", sk2 = "#c97f6a";
    const shiver = (1 - w) * (t < 1.3 || (t > 8 && t < 17) ? Math.sin(t * 46) * 2 : 0);
    const look = key(t, [[0, 0], [1.5, 0], [2.0, 1], [3.2, 1], [3.4, 0], [21.6, 0], [22.4, -1], [25, -1]]); // -1: out to the garden
    const toast = 0.55 * key(t, [[0, 0], [23.9, 0], [24.45, 1], [25, 1]], back);
    /* armchair */
    const ch = mix("#2f3566", "#2e6f73", w), ch2 = mix("#242955", "#1f5560", w);
    blob([[1520, 640], [1560, 540], [1700, 520], [1790, 560], [1815, 660], [1810, 860], [1525, 860]], ch2);
    g.save(); g.translate(shiver, 0);
    /* body in a knitted blanket */
    const slip = seg(t, 17.5, 18.2) * 40 + (t > 1.9 && t < 3.6 ? seg(t, 1.9, 2.4) * 34 : 0);
    blob([[1545, 850], [1550, 726 + slip * 0.6], [1590, 650 + slip], [1662, 630 + slip], [1730, 660 + slip], [1762, 740], [1772, 850]], mix("#6b4a86", "#e8a23c", w));
    for (let i = 0; i < 5; i++) brush(1560 + i * 3, 722 + i * 29 + slip * 0.4 * (1 - i / 5), 1650, 746 + i * 29 + slip * 0.3 * (1 - i / 5), 1752, 718 + i * 29, 8, mix("#8a66a6", "#c4572e", w));
    /* head */
    const hx = 1656 - 6 * Math.abs(look) * (look < 0 ? 1 : 0.4), hy = 582 - 4 * (w > 0.5 ? 1 : 0) + Math.sin(t * 2) * 1.5 + (1 - w) * 14;
    save(() => {
      g.translate(hx, hy); g.rotate(look < 0 ? 0.06 * look : (1 - w) * 0.12);
      box(-14, 30, 30, 30, sk2, 8);
      blob([[-42, -20], [-30, -46], [6, -54], [40, -36], [46, 4], [34, 38], [2, 50], [-30, 36], [-42, 6]], sk);
      /* grey bun and fringe */
      blob([[-46, -8], [-44, -44], [-10, -68], [32, -60], [54, -28], [50, 8], [38, -20], [14, -34], [-16, -30], [-34, -14]], "#d9d4e4"); disc(30, -62, 20, "#d9d4e4"); brush(16, -70, 34, -84, 46, -62, 7, "#b4adc8");
      /* face looks left, to the radiator and the garden */
      const fx = -8 - 8 * Math.abs(look), up = look > 0 ? -5 * look : 0;
      for (const s of [-1, 1]) { const x = fx + s * 14; if (w < 0.3) brush(x - 6, 0, x, 3, x + 6, 0, 3.5, INK); else if (toast > 0.4) brush(x - 6, 1, x, -6, x + 6, 1, 4, INK); else oval(x - 2, up, 3.6, 4.6, INK); }
      const raise = t > 1.7 && t < 3.4 ? seg(t, 1.7, 2.0) * 9 : 0;
      brush(fx - 22, -13, fx - 14, -18, fx - 5, -14, 4, "#8a84a0"); brush(fx + 7, -14 - raise, fx + 15, -20 - raise, fx + 24, -14 - raise * 0.5, 4, "#8a84a0");
      disc(fx - 5, 12, 5.5, sk2);
      if (w < 0.3) brush(fx - 12, 29, fx - 2, 24, fx + 8, 29, 3.6, INK);
      else if (t > 1.9 && t < 3.3) oval(fx - 2, 28, 5, 6, INK);
      else brush(fx - 13, 24, fx - 2, 34, fx + 10, 24, 4, INK);
    });
    /* hand and mug */
    const mx = lerp(1598, 1540, toast), my = lerp(728, 636, toast);
    brush(1668, 706, lerp(1640, 1610, toast), lerp(760, 730, toast), mx + 14, my + 8, 30, mix("#6b4a86", "#e8a23c", w));
    cutRect(mx - 22, my - 26, 44, 48, CREAM, 150, 2); g.strokeStyle = CREAM; g.lineWidth = 7; g.beginPath(); g.arc(mx + 24, my - 2, 12, -1.3, 1.3); g.stroke(); box(mx - 22, my - 12, 44, 8, "#e4483a");
    disc(mx + 10, my + 8, 11, sk);
    if (w > 0.5) for (let i = 0; i < 3; i++) { const y = my - 34 - mod(t * 24 + i * 22, 66); brush(mx - 8 + i * 8, y + 20, mx - 18 + i * 8 + Math.sin(t * 3 + i) * 8, y + 8, mx - 6 + i * 8, y - 6, 5, rgba("#ffffff", 0.35)); }
    g.restore();
    /* the arm of the chair, over the blanket */
    blob([[1500, 750], [1540, 726], [1574, 748], [1570, 880], [1508, 880]], ch); blob([[1766, 750], [1800, 724], [1836, 750], [1830, 880], [1772, 880]], ch); box(1528, 834, 280, 46, ch, 12);
  }
  function cat(t, w) {
    const x = 1462, y = 880, up = clamp((w - 0.35) / 0.5);
    const col = "#171533";
    const br = Math.sin(t * 2.3) * 2;
    blob([[x - 58, y], [x - 54, y - 30 - br], [x - 14, y - 46 - br - 8 * (1 - up)], [x + 30, y - 34], [x + 40, y]], col);
    stroke([[x + 30, y - 8], [x + 52, y - 4 - up * 22], [x + 44 + Math.sin(t * 3) * 7 * up, y - 16 - up * 44]], col, 12);
    const hx = x - 46, hy = y - 30 - up * 22;
    blob([[hx - 22, hy + 6], [hx - 20, hy - 14], [hx - 24, hy - 32], [hx - 8, hy - 21], [hx + 8, hy - 21], [hx + 23, hy - 32], [hx + 20, hy - 12], [hx + 22, hy + 6], [hx, hy + 18]], col);
    for (const s of [-1, 1]) if (up > 0.5) oval(hx + s * 8, hy - 3, 4, 5, "#ffd65a"); else brush(hx + s * 8 - 5, hy - 2, hx + s * 8, hy + 2, hx + s * 8 + 5, hy - 2, 2.6, "#8f88b8");
  }

  /* ---------- heat that hides in the cold air ---------- */
  function airHeat(t) {
    const a = seg(t, 7.2, 8.0) * (1 - seg(t, 11.5, 12.0));
    if (a <= 0) return;
    for (let i = 0; i < 84; i++) {
      const x = mod((i % 14) * 80 + rnd(i + 900) * 66 + t * (10 + rnd(i) * 14), 1120) - 270, y = 250 + Math.floor(i / 14) * 108 + rnd(i + 901) * 80 + Math.sin(t * 1.4 + i) * 9;
      if (x > 820 || quiet(t, x, y) || (Math.abs(x - 390) < 150 && Math.abs(y - 720) < 100)) continue;
      const k = out(clamp(a * 1.7 - rnd(i) * 0.7));
      if (k > 0) ember(x, y, (5.5 + rnd(i + 902) * 5) * k, t, i, 0, 0.55 + 0.3 * Math.sin(t * 3 + i * 1.7));
    }
  }

  /* ---------- flying units ---------- */
  const arcTo = (u, x0, y0, x1, y1, h) => ({ x: lerp(x0, x1, u), y: lerp(y0, y1, u) - Math.sin(PI * u) * h });
  const SLOT = [[1100, 512], [1196, 500], [1292, 512], [1500, 505]];
  function flying(t) {
    /* the promise, 0.3-3.4: one bolt goes in, four units come out */
    if (t < 1.12) { const u = seg(t, 0.3, 1.05), q = along(CABLE, u * u * 0.5 + u * 0.5); boltUnit(q.x, q.y, 52 * (1 - 0.55 * u) * (1 + 0.12 * Math.max(0, boing(t, 0.02, 0.5))), 0.15 * Math.sin(t * 20)); }
    for (let i = 0; i < 4; i++) {
      const a = 1.15 + i * 0.15, u = seg(t, a, a + 0.55);
      if (t >= a && t < 3.6) { const q = arcTo(out(u), 1200 + i * 45, 690, SLOT[i][0], SLOT[i][1], 90), fade = 1 - seg(t, 3.0, 3.55); ember(q.x, q.y + Math.sin(t * 3 + i) * 5 * u, 40 * back(clamp(u * 1.6)) * fade, t, i, i === 3 ? 1 : 0); }
    }
    /* three from the air, into the creature */
    const from = [[95, 590], [640, 520], [150, 800]];
    [9.55, 10.15, 10.75].forEach((b, i) => { const a = b - 0.55; if (t >= a && t < b) { const u = io(seg(t, a, b)), q = arcTo(u, from[i][0], from[i][1], 390 + [-18, 3, 22][i], 704, 30); ember(q.x, q.y, lerp(8, 13, u) * (1 + 0.2 * Math.sin(u * PI)), t, i, 0, seg(t, a, a + 0.15)); } });
    /* the bolt into the motor */
    if (t >= 12.0 && t < 12.7) { const u = seg(t, 12.0, 12.6), q = along(CABLE, u * u); boltUnit(q.x, q.y, 14 * (1 - 0.6 * seg(t, 12.6, 12.7)), 0.2 * Math.sin(t * 30)); }
    /* four out of the creature into the room */
    [15.75, 16.25, 16.75, 17.25].forEach((a, i) => {
      if (t < a) return;
      const u = seg(t, a, a + 0.6), q = arcTo(out(u), 1280, 725, SLOT[i][0], SLOT[i][1], 70);
      const line = io(seg(t, 21.7 + i * 0.12, 22.3 + i * 0.12));
      ember(q.x, q.y + Math.sin(t * 2.6 + i * 1.3) * 6 * u * (1 - line), lerp(12, 38 + 6 * line, back(u)) * (1 + 0.14 * Math.max(0, boing(t, 22.3 + i * 0.12, 0.5))), t, i, i === 3 ? 1 : 0);
    });
  }
  function labels(t) {
    /* the count, said as it is made: three from outside, then the one that is paid for; set like the titles */
    const end = t >= 21;
    const show = end ? [seg(t, 22.0, 22.3), seg(t, 22.36, 22.66)] : [seg(t, 16.85, 17.05) * (1 - seg(t, 17.98, 18.1)), seg(t, 17.28, 17.46) * (1 - seg(t, 17.98, 18.1))];
    [["3", "outside", 1196], ["1", "electricity", end ? 1500 : 1470]].forEach(([n, word, x], i) => {
      if (show[i] <= 0) return;
      save(() => {
        g.globalAlpha = show[i]; g.translate(0, (1 - out(show[i])) * 14); g.textAlign = "center";
        const say = (text, px, x, y, color) => { g.font = `800 ${px}px Fraunces`; g.fillStyle = "rgba(10, 14, 44, .6)"; g.fillText(text, x, y + px / 14); g.fillStyle = color; g.fillText(text, x, y); };
        const tint = i ? CORE : ICE;
        if (end) { say(n, 104, x, 340, tint); say(word, 62, x, 402, CREAM); return; }
        g.font = "800 46px Fraunces"; const a = g.measureText(n + " ").width, b = g.measureText(word).width;
        say(n, 46, x - b / 2 - 4, 624, tint); say(word, 46, x + a / 2, 624, CREAM);
      });
    });
  }

  /* it boils: a rolling surface that drops as the liquid turns to vapour, fat bubbles that rise and pop */
  function boil(t) {
    const a = seg(t, 9.4, 9.75) * (1 - seg(t, 11.35, 11.6));
    if (a <= 0) return;
    const heat = 0.35 + 0.22 * ((t > 9.55) + (t > 10.15) + (t > 10.75)), level = lerp(748, 776, seg(t, 9.55, 11.5));
    save(() => {
      rr(282, 657, 216, 126, 62); g.clip();
      const top = [];
      for (let i = 0; i <= 24; i++) { const x = 278 + i * 9.4; top.push([x, level + Math.sin(x * 0.11 + t * 19) * 7 * heat * a + Math.sin(x * 0.047 - t * 13) * 5 * heat * a]); }
      g.globalAlpha = 0.85 * a; poly(top.concat([[510, 800], [270, 800]]), COLD2); stroke(top, ICE, 4);
      for (let i = 0; i < 22; i++) {
        if (rnd(i + 90) > heat + 0.1) continue;
        const u = mod((t - 9.4) * (1.1 + rnd(i) * 0.9) + rnd(i + 5), 1), side = i % 2 ? 1 : -1;
        const x = 390 + side * (34 + rnd(i + 2) * 66) + Math.sin(u * 9 + i) * 5, y = level + 8 - u * (level - 668), r = (3 + rnd(i + 4) * 9) * (0.35 + u * 0.65);
        g.globalAlpha = a * (u > 0.86 ? (1 - u) / 0.14 : 1);
        disc(x, y, r, rgba(ICE, 0.35)); g.strokeStyle = CREAM; g.lineWidth = 2.2; g.beginPath(); g.arc(x, y, u > 0.86 ? r * 1.5 : r, 0, TAU); g.stroke(); disc(x - r * 0.35, y - r * 0.35, r * 0.22, "#ffffff");
      }
    });
  }

  /* steam and spray */
  function puffs(t) {
    if (t > 13.0 && t < 14.6) for (let i = 0; i < 14; i++) { const u = mod((t - 13) * 1.5 + rnd(i), 1); disc(660 + (rnd(i + 3) - 0.5) * 150 * (0.4 + u), 570 - u * 70, 7 * Math.sin(PI * u) + 1, rgba("#fff0e0", 0.55 * (1 - u))); }
    if (t >= 10.8 && t < 11.6) for (let i = 0; i < 16; i++) { const u = mod((t - 10.8) * 2 + rnd(i), 1); g.strokeStyle = rgba(ICE, 0.8 * (1 - u)); g.lineWidth = 2; g.beginPath(); g.arc(390 + (rnd(i + 7) - 0.5) * 190, 778 - u * 115, 2 + 6 * u, 0, TAU); g.stroke(); }
    if (t >= 19.2 && t < 20.3) { const u = seg(t, 19.2, 20.1); for (let i = 0; i < 26; i++) { const a = PI + (rnd(i + 60) - 0.5) * 2.2, d = 22 + out(u) * (40 + rnd(i + 61) * 110); const x = 866 + Math.cos(a) * d, y = 956 + Math.sin(a) * d * 0.7; disc(x, y, (2 + rnd(i) * 5) * (1 - u), ICE); } }
  }

  /* ---------- grain ---------- */
  const tile = document.createElement("canvas"); tile.width = tile.height = 320;
  { const q = tile.getContext("2d"), d = q.createImageData(320, 320); for (let i = 0; i < 320 * 320; i++) { const v = 128 + (rnd(i) - 0.5) * 230; d.data.set([v, v, v, 255], i * 4); } q.putImageData(d, 0, 0); }
  function grain(t) {
    const k = Math.floor(t * 10), ox = -Math.floor(rnd(k) * 320), oy = -Math.floor(rnd(k + 9) * 320);
    save(() => { g.globalAlpha = 0.22; g.globalCompositeOperation = "soft-light"; for (let x = ox; x < W; x += 320) for (let y = oy; y < H; y += 320) g.drawImage(tile, x, y); });
  }

  window.drawFilm = (t) => {
    const c = camera(t), w = warmth(t);
    document.getElementById("cam").style.transform = `scale(${c.s})`; // the canvas camera, readable by framing.mjs
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = INK; g.fillRect(0, 0, W, H);
    g.translate(W / 2, H / 2); g.scale(c.s, c.s); g.translate(-c.x, -c.y);
    const cr = creature(t), held = heldAt(t);
    sky(t, c); snowfall(t, false); garden();
    room(t, w);
    /* garden machine */
    const open = seg(t, 3.0, 3.75) * (1 - seg(t, 24.99, 25)); // the lid stays off once we know
    unitBody(t, open);
    save(() => { g.beginPath(); g.rect(150, 460, 626, 408); g.clip(); fan(t, 300, 640, 120); for (let i = 0; i < 20; i++) box(196 + i * 19, 520, 5, 300, rgba("#8ea3d2", 0.22), 2); });
    unitSnow();
    radiator(t, key(t, [[0, 0], [1.1, 0], [1.4, 1], [3.5, 0.6], [8, 0], [15.5, 0], [16.2, 1], [25, 1]]));
    pipe(P_HOT); pipe(P_LOW); pipe(P_MID);
    tankBack(390, 720, 232, 138); compressorBack(); tankBack(1280, 750, 232, 130);
    valve(t);
    const away = seg(t, 11.6, 12.3) * (1 - seg(t, 21.9, 22.5));
    if (away > 0) save(() => { rr(274, 651, 232, 138, 138); g.clip(); g.beginPath(); g.moveTo(260, 800); for (let x = 270; x <= 510; x += 20) g.lineTo(x, 790 - 24 * away + Math.sin(x / 34 + t * 3) * 3); g.lineTo(520, 800); g.closePath(); fill(COLD2); });
    if (cr) drawCreature(t, cr, held);
    boil(t);
    tankFront(390, 720, 232, 138); tankFront(1280, 750, 232, 130); compressorFront(t);
    frost(390, 720, 232, 138, seg(t, 4.7, 5.7) * (1 - 0.55 * seg(t, 11.6, 12.6)), 3);
    cable();
    airHeat(t);
    unitFront(t, seg(t, 2.85, 3.45));
    puffs(t);
    wall();
    /* the pipes and the valve go through the wall */
    pipe([[848, 468], [968, 468]]); pipe([[846, 956], [968, 956]]);
    const bulb = seg(t, 19.15, 19.35) * (1 - seg(t, 20.2, 20.5));
    if (bulb > 0) tankBack(778, 950, 96 + 90 * bulb, 70 + 38 * bulb);
    if (cr && cr.y > 930 && cr.x > 760 && cr.x < 1000) drawCreature(t, cr, held);
    if (bulb > 0) { tankFront(778, 950, 96 + 90 * bulb, 70 + 38 * bulb); frost(778, 950, 96 + 90 * bulb, 70 + 38 * bulb, seg(t, 19.25, 19.9) * bulb, 11); }
    valve(t);
    if (cr && cr.x > 838 && cr.x < 1000 && cr.y < 600) drawCreature(t, cr, held);
    stroke([[862, 596], [852, 597]], "#ffc53a", 9); box(826, 566, 34, 62, "#f4ead2", 7); disc(843, 586, 4.5, INK); disc(843, 607, 4.5, INK);
    if (t < 20.6) cat(t, w); person(t, w);
    glow(1280, 700, 620, "#ff9a4a", 0.22 * w);
    const dim = io(seg(t, 22.55, 23.2));
    if (dim > 0) box(-800, -600, 3600, 2400, rgba(INK, 0.34 * dim));
    glow(1196, 500, 260, "#ffb45a", 0.45 * dim); glow(1500, 500, 170, "#ffd65a", 0.35 * dim);
    flying(t);
    labels(t);
    snowfall(t, true);
    g.setTransform(1, 0, 0, 1, 0, 0);
    /* a pool of night under the line that sits among the small flames */
    const night = seg(t, 3.3, 3.8) * (1 - seg(t, 14.4, 14.75)) * (1 - seg(t, 7.4, 7.9) * (1 - seg(t, 9.1, 9.5)));
    if (night > 0) { save(() => { g.translate(400, 210); g.scale(1.9, 1); glow(0, 0, 300, INK, 0.82 * night); }); }
    grain(t);
  };
})();
