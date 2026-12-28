/* Marrow night train: the whole picture is one pure function of time, draw(t). */
(function () {
  const W = 1920, H = 1080, TAU = Math.PI * 2;
  const cv = document.getElementById("world");
  const g = cv.getContext("2d");

  /* ---------- maths ---------- */
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const lerp = (a, b, u) => a + (b - a) * u;
  const seg = (t, a, b) => clamp((t - a) / (b - a));
  const io = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
  const out = (u) => 1 - Math.pow(1 - u, 3);
  const sine = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
  const back = (u) => { const c = 1.5; return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2); };
  const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const mod = (a, n) => ((a % n) + n) % n;
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const mix = (a, b, u) => { const A = hex(a), B = hex(b); return "#" + A.map((v, i) => Math.round(lerp(v, B[i], clamp(u))).toString(16).padStart(2, "0")).join(""); };
  const rgba = (c, a) => `rgba(${hex(c).join(",")},${a})`;

  /* ---------- brushes ---------- */
  const fill = (c) => { g.fillStyle = c; g.fill(); };
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  const box = (x, y, w, h, c, r = 0) => { rr(x, y, w, h, r); fill(c); };
  const disc = (x, y, r, c) => { g.beginPath(); g.arc(x, y, r, 0, TAU); fill(c); };
  const oval = (x, y, rx, ry, c, rot = 0) => { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); fill(c); };
  const poly = (pts, c) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); fill(c); };
  const line = (pts, c, w, cap = "round") => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.strokeStyle = c; g.lineWidth = w; g.lineCap = cap; g.lineJoin = "round"; g.stroke(); };
  const grad = (y0, y1, stops) => { const l = g.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, c]) => l.addColorStop(o, c)); return l; };
  const glow = (x, y, r, c, a) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, rgba(c, a)); q.addColorStop(1, rgba(c, 0)); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); };
  const save = (f) => { g.save(); f(); g.restore(); };

  const INK = "#141a3e", CREAM = "#fbf1da", BUTTER = "#ffd98a", CORAL = "#ee6a4c", NAVY = "#1b2457";

  /* ---------- skies: k = 0 dusk, 1 night, 2 morning ---------- */
  const SKY = [["#4a3a7c", "#d9607a", "#ffab5e", "#ffd488"], ["#0b0f2e", "#18235a", "#2b3f86", "#4a5ea6"], ["#6fbccd", "#a5dbd8", "#f7e3bd", "#ffc99a"]];
  const skyCol = (k, i) => (k <= 1 ? mix(SKY[0][i], SKY[1][i], k) : mix(SKY[1][i], SKY[2][i], k - 1));
  function sky(x, y, w, h, k) {
    g.fillStyle = grad(y, y + h, [[0, skyCol(k, 0)], [0.42, skyCol(k, 1)], [0.72, skyCol(k, 2)], [1, skyCol(k, 3)]]);
    g.fillRect(x, y, w, h);
  }
  function stars(x, y, w, h, a, t, n = 150) {
    if (a <= 0) return;
    for (let i = 0; i < n; i++) {
      const s = 1.2 + rnd(i + 3) * rnd(i + 5) * 3.4, tw = 0.65 + 0.35 * Math.sin(t * (2 + rnd(i) * 3) + i);
      disc(x + rnd(i + 11) * w, y + rnd(i + 29) * h, s * (w / 1920 + 0.25) * 0.9, rgba("#fdf3d0", a * tw));
    }
  }
  function moon(x, y, r, a = 1) {
    save(() => {
      g.globalAlpha = a;
      glow(x, y, r * 3.2, "#fbeec4", 0.3);
      disc(x, y, r, "#fbeec4");
      [[-0.3, -0.25, 0.2], [0.28, 0.1, 0.27], [-0.12, 0.42, 0.13], [0.4, -0.4, 0.09]].forEach(([u, v, q]) => disc(x + u * r, y + v * r, q * r, "#efdca8"));
    });
  }
  /* a periodic ridge: period P, sum of harmonics */
  function ridge(base, amp, P, seed, off, c, x0 = 0, x1 = W, bottom = H) {
    g.beginPath(); g.moveTo(x0, bottom);
    const yAt = (x) => { const a = ((x + off) / P) * TAU; return base - amp * (0.55 * Math.sin(a + seed) + 0.3 * Math.sin(2 * a + seed * 2.7) + 0.15 * Math.sin(5 * a + seed * 5.1)); };
    for (let x = x0; x <= x1 + 12; x += 12) g.lineTo(x, yAt(x));
    g.lineTo(x1 + 12, bottom); g.closePath(); fill(c);
    return yAt;
  }
  function fir(x, y, h, c) {
    for (let k = 0; k < 3; k++) poly([[x, y - h + k * h * 0.22], [x + h * (0.17 + k * 0.06), y - h * 0.48 + k * h * 0.24], [x - h * (0.17 + k * 0.06), y - h * 0.48 + k * h * 0.24]], c);
    box(x - h * 0.03, y - h * 0.1, h * 0.06, h * 0.14, c);
  }

  /* ---------- the night country (screen space, scrolls with d) ---------- */
  function country(t, d, k, wideMoon = true) {
    sky(0, 0, W, H, k);
    const night = 1 - Math.abs(k - 1), morn = clamp(k - 1);
    stars(0, 0, W, 620, clamp(night * 1.5 - 0.3), t, 190);
    if (wideMoon) moon(1565, 250 + morn * 420, 150, clamp(1 - morn * 1.4));
    if (morn > 0) { glow(1500, 700 - morn * 190, 620, "#ffd27a", 0.7 * morn); disc(1500, 760 - morn * 210, 120, rgba("#fff0bd", morn)); }
    const c = (dusk, nig, mor) => (k <= 1 ? mix(dusk, nig, k) : mix(nig, mor, k - 1));
    ridge(575, 150, 1500, 1.3, d * 0.07, c("#9a4f82", "#27336f", "#8fb8c4"));
    ridge(665, 105, 1100, 4.2, d * 0.14, c("#6d3a6e", "#1f2a60", "#5f94a3"));
    const P = 2100, yA = ridge(755, 62, 700, 2.1, d * 0.3, c("#4b2a58", "#18214e", "#3d7280"));
    for (let i = 0; i < 46; i++) {
      const x = mod(rnd(i + 70) * P - d * 0.3, P) - 90;
      fir(x, yA(x) + 26, 52 + rnd(i + 8) * 52, c("#3c204c", "#111a3f", "#2e5c69"));
    }
    /* a village that slides past, windows lit */
    const vx = mod(1350 - d * 0.3, P) - 250;
    [[0, 66, 52], [72, 58, 40], [138, 72, 60], [260, 60, 44], [-84, 54, 38]].forEach(([dx, w, h], i) => {
      const x = vx + dx, y = yA(x) + 18;
      box(x, y - h, w, h, c("#321a44", "#0e1538", "#e9d3b0"));
      poly([[x - 7, y - h], [x + w / 2, y - h - 34], [x + w + 7, y - h]], c("#8d3f55", "#232c5e", "#b8523f"));
      if (morn < 0.6) { box(x + 12, y - h + 14, 13, 17, BUTTER); if (i % 2 === 0) box(x + w - 26, y - h + 14, 13, 17, BUTTER); }
    });
    box(vx + 196, yA(vx + 196) - 130, 34, 150, c("#321a44", "#0e1538", "#e9d3b0"));
    poly([[vx + 190, yA(vx + 196) - 130], [vx + 213, yA(vx + 196) - 208], [vx + 236, yA(vx + 196) - 130]], c("#8d3f55", "#232c5e", "#4f8f7c"));
    if (morn > 0) for (let i = 0; i < 7; i++) gull(mod(260 + i * 250 + t * (150 + i * 14), 2100) - 90, 150 + rnd(i + 4) * 300 + Math.sin(t * 2 + i) * 18, (0.8 + rnd(i) * 0.6) * morn, t, i);
    water(860, H - 860, c("#5e3c72", "#121b47", "#6aaab5"), c("#ffb27a", "#fbeec4", "#fff1c4"), 1565, t, d);
  }
  function water(y, h, c, shine, sx, t, d) {
    box(0, y, W, h, c);
    for (let i = 0; i < 90; i++) {
      const yy = y + 8 + rnd(i + 2) * (h - 14), far = (yy - y) / h;
      const inPath = i < 46;
      const x = inPath ? sx + (rnd(i + 40) - 0.5) * (110 + far * 240) + Math.sin(t * 2 + i) * 10 : mod(rnd(i + 90) * 2200 - d * (0.2 + far), 2200) - 140;
      box(x, yy, (20 + rnd(i) * 70) * (0.6 + far), 3 + far * 3, rgba(shine, inPath ? 0.55 : 0.2), 3);
    }
  }

  /* ---------- Lyon at dusk (screen space) ---------- */
  function basilica(x, y) {
    const C = "#f6dcc0", D = "#c98d86", R = "#8b4a66";
    /* the metal tower beside it */
    line([[x - 215, y + 30], [x - 180, y - 170], [x - 145, y + 30]], R, 9);
    for (let i = 0; i < 5; i++) { const u = i / 5, hw = 35 * (1 - u); line([[x - 180 - hw, y + 30 - u * 200], [x - 180 + hw * 0.8, y - 10 - u * 200]], R, 4); }
    line([[x - 180, y - 170], [x - 180, y - 215]], R, 5);
    box(x - 118, y - 70, 236, 110, C);
    poly([[x - 70, y - 70], [x, y - 122], [x + 70, y - 70]], C);
    line([[x - 118, y - 70], [x + 118, y - 70]], D, 8, "butt");
    [-128, -76, 76, 128].forEach((dx, i) => {
      const h = i === 0 || i === 3 ? 168 : 138, w = i === 0 || i === 3 ? 40 : 30;
      box(x + dx - w / 2, y - h, w, h + 40, C);
      box(x + dx - w / 2, y - h + 26, w, 6, D);
      g.beginPath(); g.ellipse(x + dx, y - h, w * 0.62, w * 0.75, 0, Math.PI, TAU); fill(R);
      line([[x + dx, y - h - w * 0.75], [x + dx, y - h - w * 0.75 - 20]], R, 4);
      box(x + dx - 5, y - h + 46, 10, 22, D, 5);
    });
    for (let i = -2; i <= 2; i++) box(x + i * 34 - 9, y - 44, 18, 46, D, 9);
    disc(x, y - 88, 13, D);
  }
  const HOUSE = ["#e9826a", "#f2a766", "#cf5c62", "#f5c98c", "#a94f70", "#f0d3a6"];
  function lyonRow(base, d, f, seed, sc, shade) {
    const P = 2600;
    let x = 0;
    for (let i = 0; x < P; i++) {
      const w = (100 + rnd(i + seed) * 80) * sc, h = (130 + rnd(i + seed + 40) * 110) * sc;
      const sx = mod(x - d * f, P) - 260;
      if (sx < W + 20) {
        const c = mix(HOUSE[(i + seed) % HOUSE.length], "#6b3a6c", shade);
        box(sx, base - h, w + 1, h, c);
        poly([[sx - 8, base - h], [sx + 14 * sc, base - h - 30 * sc], [sx + w - 14 * sc, base - h - 30 * sc], [sx + w + 8, base - h]], mix("#a8405a", "#4c2a58", shade));
        box(sx + w * 0.68, base - h - 52 * sc, 15 * sc, 26 * sc, mix("#a8405a", "#4c2a58", shade));
        const cols = Math.max(2, Math.floor(w / (42 * sc))), gap = w / cols;
        for (let a = 0; a < cols; a++) for (let b = 0; b < Math.floor(h / (54 * sc)); b++) {
          const lit = rnd(i * 31 + a * 7 + b + seed) > 0.6;
          box(sx + gap * a + gap / 2 - 8 * sc, base - h + 16 * sc + b * 52 * sc, 16 * sc, 30 * sc, lit ? "#ffe29a" : mix("#6d3457", "#392049", shade), 2);
          if (!lit) { box(sx + gap * a + gap / 2 - 14 * sc, base - h + 16 * sc + b * 52 * sc, 5 * sc, 30 * sc, mix("#f5d9b4", "#8a5a7c", shade)); box(sx + gap * a + gap / 2 + 9 * sc, base - h + 16 * sc + b * 52 * sc, 5 * sc, 30 * sc, mix("#f5d9b4", "#8a5a7c", shade)); }
        }
      }
      x += w;
    }
  }
  function lyon(t, d) {
    sky(0, 0, W, H, 0);
    stars(0, 0, W, 300, 0.5, t, 40);
    glow(1530, 540, 700, "#ffd27a", 0.55);
    disc(1530, 530 + t * 10, 205, "#ffe0a0");
    for (let i = 0; i < 5; i++) box(1310, 565 + i * 30 + t * 10, 440, 5 + i * 2.2, mix("#ff9d62", "#f07f66", i / 4), 3);
    /* clouds */
    [[1080, 150, 1], [1180, 330, 0.7], [160, 520, 0.8]].forEach(([x, y, s], i) => {
      const cx = mod(x - d * 0.02 - t * 9 + 400, 2500) - 300;
      [[0, 0, 210, 22], [50, -20, 110, 22], [-60, 18, 150, 18]].forEach(([dx, dy, w, h]) => box(cx + dx * s - (w * s) / 2, y + dy * s, w * s, h * s, rgba(i ? "#ffd0a0" : "#f58f86", 0.75), 20));
    });
    const hx = 1030 - d * 0.07;
    g.beginPath(); g.moveTo(hx - 1100, 800);
    g.bezierCurveTo(hx - 600, 760, hx - 520, 470, hx - 200, 448); g.bezierCurveTo(hx + 200, 420, hx + 420, 470, hx + 560, 560);
    g.bezierCurveTo(hx + 700, 640, hx + 900, 600, hx + 1200, 800); g.closePath(); fill("#7c3f6c");
    for (let i = 0; i < 60; i++) { const x = hx - 420 + rnd(i + 3) * 900; disc(x, 490 + rnd(i + 9) * 150 + Math.abs(x - hx) * 0.12, 16 + rnd(i) * 22, "#6d3662"); }
    basilica(hx + 60, 440);
    lyonRow(700, d, 0.16, 3, 0.78, 0.55);
    lyonRow(775, d, 0.3, 17, 1, 0.08);
    /* the Saône */
    box(0, 775, W, 130, grad(775, 905, [[0, "#a14d78"], [1, "#4f2d68"]]));
    for (let i = 0; i < 110; i++) {
      const yy = 782 + rnd(i + 2) * 118, sun = i < 45;
      const x = sun ? 1530 + (rnd(i + 40) - 0.5) * 380 + Math.sin(t * 2.4 + i) * 12 : mod(rnd(i + 90) * 2300 - d * 0.45, 2300) - 190;
      box(x, yy, 24 + rnd(i) * 80, 4, rgba(sun ? "#ffd995" : "#ffb78c", sun ? 0.85 : 0.35), 3);
    }
  }
  /* the platform the train leaves: it slides away */
  function platform(t, d) {
    const x = -d * 1.35;
    if (x < -2500) return;
    box(x - 100, 935, 2250, 26, "#f3d8b4");
    box(x - 100, 961, 2250, 130, "#38224f");
    for (let i = 0; i < 24; i++) box(x - 60 + i * 96, 940, 52, 8, "#c9908c", 3);
    [120].forEach((lx) => {
      line([[x + lx, 1085], [x + lx, 560]], INK, 14);
      line([[x + lx, 562], [x + lx + 52, 545]], INK, 10);
      glow(x + lx + 60, 570, 110, "#ffd98a", 0.55);
      poly([[x + lx + 34, 545], [x + lx + 86, 545], [x + lx + 74, 590], [x + lx + 46, 590]], BUTTER);
      box(x + lx + 30, 534, 60, 13, INK, 5);
    });
    save(() => { g.translate(x + 340, 1076); g.scale(0.82, 0.82); person(0, 0, t); });
  }
  /* someone on the platform, waving the train off (seen from behind) */
  function person(x, y, t) {
    const wave = Math.sin(t * 9) * 0.28;
    line([[x - 18, y - 6], [x - 14, y - 80]], "#221638", 24); line([[x + 22, y - 6], [x + 14, y - 80]], "#221638", 24);
    poly([[x - 46, y - 62], [x - 30, y - 186], [x + 30, y - 186], [x + 48, y - 62]], "#1d2b63");
    disc(x, y - 214, 30, "#e9a27e"); g.beginPath(); g.arc(x, y - 220, 33, Math.PI * 0.85, TAU * 1.08); fill("#2a1830");
    box(x - 30, y - 192, 60, 18, CORAL, 8); line([[x + 18, y - 180], [x + 44, y - 136]], CORAL, 16);
    line([[x - 30, y - 170], [x - 48, y - 112]], "#1d2b63", 22);
    const hx = x + 66 + wave * 70, hy = y - 248 + Math.abs(wave) * 20;
    line([[x + 28, y - 170], [x + 70, y - 188], [hx, hy]], "#1d2b63", 22); disc(hx + wave * 8, hy - 12, 14, "#e9a27e");
    box(x + 56, y - 66, 66, 62, "#a8405a", 12); line([[x + 74, y - 68], [x + 80, y - 84], [x + 98, y - 84], [x + 104, y - 68]], "#a8405a", 7);
  }

  /* ---------- Copenhagen (inside any rectangle, design size 1920 wide) ---------- */
  const DK = ["#d8503c", "#f2b43e", "#3c6fa8", "#f4e3c4", "#e4774a", "#2f7f79", "#b9473f"];
  function spire(x, base, h) {
    const CU = "#4f9c88", CU2 = "#3c7f70", G = "#f2c552";
    box(x - 46, base - h * 0.5, 92, h * 0.5, "#a8543f");
    box(x - 56, base - h * 0.52, 112, 14, "#f4e3c4");
    disc(x, base - h * 0.43, 24, "#f4e3c4"); line([[x, base - h * 0.43], [x, base - h * 0.43 - 16]], "#4a2b3a", 5); line([[x, base - h * 0.43], [x + 11, base - h * 0.43]], "#4a2b3a", 5);
    const dome = (y, rx, ry) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, Math.PI, TAU); fill(CU); box(x - rx - 6, y - 5, 2 * rx + 12, 9, CU2, 3); };
    dome(base - h * 0.52, 54, h * 0.11);
    for (let i = -1; i <= 1; i++) box(x + i * 22 - 5, base - h * 0.71, 10, h * 0.085, CU2);
    dome(base - h * 0.71, 34, h * 0.075);
    poly([[x - 9, base - h * 0.77], [x, base - h * 0.95], [x + 9, base - h * 0.77]], CU);
    disc(x, base - h * 0.955, 10, G); line([[x, base - h * 0.96], [x, base - h * 1.0]], G, 4);
  }
  function houses(base, d, f, sc, seed, t) {
    const P = 2560;
    let x = 0;
    for (let i = 0; x < P - 60; i++) {
      const w = (118 + rnd(i + seed) * 60) * sc, h = (170 + rnd(i + seed + 9) * 90) * sc;
      const sx = mod(x - d * f, P) - 300, c = DK[(i * 3 + seed) % DK.length], kind = (i + seed) % 3;
      box(sx, base - h, w - 3, h, c);
      const roof = "#7a3540", gh = 62 * sc;
      if (kind === 0) poly([[sx - 4, base - h], [sx + (w - 3) / 2, base - h - gh * 1.3], [sx + w + 1, base - h]], c);
      else if (kind === 1) [[0, 1], [0.14, 0.72], [0.28, 0.44]].forEach(([u, v], n) => box(sx + w * u, base - h - gh * (n + 1) * 0.36, w * (1 - 2 * u) - 3, gh * 0.4, c));
      else { g.beginPath(); g.ellipse(sx + (w - 3) / 2, base - h, (w - 3) / 2, gh, 0, Math.PI, TAU); fill(c); }
      if (kind === 0) line([[sx - 4, base - h], [sx + (w - 3) / 2, base - h - gh * 1.3], [sx + w + 1, base - h]], roof, 8 * sc);
      disc(sx + (w - 3) / 2, base - h - 16 * sc, 11 * sc, "#fbf1da"); disc(sx + (w - 3) / 2, base - h - 16 * sc, 6 * sc, "#2c3563");
      const cols = 3, gap = (w - 3) / cols;
      for (let a = 0; a < cols; a++) for (let b = 0; b < Math.floor(h / (56 * sc)); b++) {
        const wx = sx + gap * a + gap / 2 - 13 * sc, wy = base - h + 14 * sc + b * 54 * sc;
        box(wx, wy, 26 * sc, 36 * sc, "#fbf1da", 2); box(wx + 4 * sc, wy + 4 * sc, 18 * sc, 28 * sc, "#34406f");
        line([[wx + 13 * sc, wy + 3 * sc], [wx + 13 * sc, wy + 33 * sc]], "#fbf1da", 3 * sc, "butt");
        line([[wx + 3 * sc, wy + 16 * sc], [wx + 23 * sc, wy + 16 * sc]], "#fbf1da", 3 * sc, "butt");
      }
      x += w;
    }
  }
  function gull(x, y, s, t, i) {
    const f = Math.sin(t * 7 + i * 2) * 10 * s;
    g.beginPath(); g.moveTo(x - 26 * s, y - f); g.quadraticCurveTo(x - 12 * s, y - 12 * s - f * 0.3, x, y); g.quadraticCurveTo(x + 12 * s, y - 12 * s - f * 0.3, x + 26 * s, y - f);
    g.strokeStyle = "#2c3563"; g.lineWidth = 5 * s; g.lineCap = "round"; g.stroke();
  }
  function boat(x, y, s, t, c) {
    const bob = Math.sin(t * 2.2 + x * 0.01) * 4;
    save(() => {
      g.translate(x, y + bob); g.rotate(Math.sin(t * 1.7 + x) * 0.015); g.scale(s, s);
      line([[10, -10], [10, -230]], "#5a3040", 7);
      poly([[18, -212], [18, -60], [92, -60]], "#fbf1da"); poly([[2, -190], [2, -60], [-52, -60]], "#f2b43e");
      poly([[-96, -34], [106, -34], [74, 14], [-68, 14]], c); line([[-94, -32], [104, -32]], "#fbf1da", 8);
    });
  }
  function copenhagen(t, d, base, sc, gullY = 300) {
    sky(0, 0, W, H, 2);
    glow(1640, 190, 460, "#ffe7a8", 0.8); disc(1640, 190, 88, "#fff3c6");
    [[1230, 150, 1], [1800, 96, 0.8]].forEach(([x, y, s]) => {
      const cx = mod(x + t * 14, 2300) - 200;
      [[0, 0, 220, 30], [30, -24, 120, 34], [-50, 20, 160, 22]].forEach(([dx, dy, w, h]) => box(cx + dx - (w * s) / 2, y + dy, w * s, h * s, "rgba(255,250,235,.85)", 30));
    });
    spire(1745 - d * 0.02, base - 60, 450 * sc);
    spire(160 - d * 0.02, base - 60, 250 * sc);
    houses(base, d, 0.12, sc, 2, t);
    box(0, base, W, 34, "#d9b48e");
    for (let i = 0; i < 18; i++) box(mod(i * 130 - d * 0.12, 2340) - 200, base - 6, 20, 22, "#5a3040", 6);
    box(0, base + 34, W, H - base, grad(base + 34, H, [[0, "#5fa9b4"], [1, "#2f6e8b"]]));
    for (let i = 0; i < 120; i++) {
      const yy = base + 44 + rnd(i + 2) * (H - base - 50);
      box(mod(rnd(i + 90) * 2300 - d * 0.3 + Math.sin(t * 2 + i) * 14, 2300) - 190, yy, 20 + rnd(i) * 70, 5, rgba(i % 3 ? "#cdeee6" : DK[i % 7], i % 3 ? 0.5 : 0.75), 3);
    }
    [[220, 0.9, "#d8503c"], [590, 0.62, "#2c3563"], [1580, 0.8, "#2f7f79"]].forEach(([x, s, c]) => boat(x - d * 0.05, base + 34, s * sc, t, c));
    for (let i = 0; i < 6; i++) gull(mod(200 + i * 330 + t * (60 + i * 9), 2100) - 90, gullY + rnd(i + 4) * 120 + Math.sin(t * 1.6 + i) * 22, 0.7 + rnd(i) * 0.5, t, i);
  }

  /* ---------- the train (train space; the hero window is at HW) ---------- */
  const HW = { x: 968, y: 740, w: 256, h: 144, r: 40 };
  const RAIL = 940;
  function winShape(cx, cy, pad = 0, r = HW.r) { rr(cx - HW.w / 2 - pad, cy - HW.h / 2 - pad, HW.w + 2 * pad, HW.h + 2 * pad, Math.max(0, r + pad)); }
  function sideWindow(cx, i, t, morn) {
    winShape(cx, HW.y, 11); fill("#c9b79a");
    save(() => {
      winShape(cx, HW.y); g.clip();
      const L = cx - HW.w / 2, T = HW.y - HW.h / 2;
      box(L, T, HW.w, HW.h, mix(mix("#ffc870", "#ffe1a0", rnd(i + 5)), "#bfe0dc", morn));
      const kind = mod(i, 5), s = mix("#7a3b4e", "#4a5b86", morn);
      if (kind === 0) { disc(cx + 20, HW.y + 6, 28, s); box(cx - 26, HW.y + 30, 90, 60, s, 30); poly([[cx - 58, HW.y + 14], [cx - 22, HW.y + 4], [cx - 14, HW.y + 34], [cx - 50, HW.y + 44]], "#fbf1da"); }
      if (kind === 1) { line([[cx + 40, HW.y + 80], [cx + 40, HW.y - 6]], s, 8); poly([[cx + 12, HW.y + 6], [cx + 68, HW.y + 6], [cx + 54, HW.y - 34], [cx + 26, HW.y - 34]], "#fff2c4"); box(cx - 100, HW.y + 40, 90, 40, s, 14); }
      if (kind === 2) { /* up late with a hot drink */ disc(cx - 14, HW.y + 2, 27, s); box(cx - 56, HW.y + 26, 84, 66, s, 30); box(cx + 40, HW.y + 34, 28, 30, "#fbf1da", 6); line([[cx + 6, HW.y + 56], [cx + 42, HW.y + 52]], s, 14); line([[cx + 52, HW.y + 26], [cx + 56 + Math.sin(t * 3) * 6, HW.y + 4]], "#fbf1da", 4); }
      if (kind === 3) { box(L, T, HW.w, HW.h, mix("#3a3f78", "#bfe0dc", morn)); box(L, T, HW.w, HW.h * 0.72, mix("#d98a62", "#f4e3c4", morn)); line([[cx, T + HW.h * 0.72], [cx, T + HW.h * 0.9]], "#fbf1da", 5); disc(cx, T + HW.h * 0.92, 7, "#fbf1da"); }
      if (kind === 4) { disc(cx - 30, HW.y + 12, 26, s); disc(cx + 40, HW.y + 18, 24, s); box(cx - 66, HW.y + 34, 72, 50, s, 24); box(cx + 8, HW.y + 38, 66, 50, s, 24); }
      /* curtains */
      poly([[L, T], [L + 44, T], [L + 14, T + HW.h], [L, T + HW.h]], CORAL);
      poly([[L + HW.w, T], [L + HW.w - 44, T], [L + HW.w - 14, T + HW.h], [L + HW.w, T + HW.h]], CORAL);
    });
  }
  function bogie(x, d) {
    box(x - 90, 905, 180, 18, "#0d1130", 6);
    [-52, 52].forEach((o) => {
      disc(x + o, 920, 22, "#0d1130"); disc(x + o, 920, 13, "#8a8fb4");
      const a = d / 22; line([[x + o - Math.cos(a) * 11, 920 - Math.sin(a) * 11], [x + o + Math.cos(a) * 11, 920 + Math.sin(a) * 11]], "#0d1130", 4);
    });
  }
  /* The name painted on a car leaves with the zoom, and fades before the frame's edge could slice it. */
  function lettering(x, y, size, c) {
    save(() => {
      g.font = `850 ${size}px Archivo`; g.fontStretch = "expanded"; g.textAlign = "center"; g.textBaseline = "middle"; g.letterSpacing = size * 0.34 + "px";
      const m = g.getTransform(), half = g.measureText("MARROW").width / 2;
      const margin = Math.min(m.a * (x - half) + m.e, W - m.a * (x + half) - m.e, H - m.d * (y + size / 2) - m.f);
      g.globalAlpha = (1 - seg(m.a, 1.2, 1.7)) * seg(margin, 0, 40);
      g.fillStyle = c; g.fillText("MARROW", x + size * 0.17, y);
    });
  }
  function car(x0, t, d, morn, idx, hero) {
    const w = 896;
    box(x0 + 10, 608, w - 20, 40, "#59629a", [20, 20, 0, 0]);
    box(x0, 626, w, 280, "#1b2457", 26);
    box(x0 + 8, 634, w - 16, 16, "#2c3876", 8);
    box(x0, 838, w, 14, CREAM); box(x0, 856, w, 7, CORAL);
    box(x0, 884, w, 22, "#121842", [0, 0, 22, 22]);
    for (let i = 0; i < 3; i++) {
      const cx = x0 + 160 + i * 288;
      if (hero && i === 1) continue;
      sideWindow(cx, idx * 3 + i + 40, t, morn);
    }
    line([[x0 + 16, 660], [x0 + 16, 870]], "#3b4788", 4); line([[x0 + w - 16, 660], [x0 + w - 16, 870]], "#3b4788", 4);
    lettering(x0 + w / 2, 872, 27, CREAM);
    bogie(x0 + 150, d); bogie(x0 + w - 150, d);
    box(x0 + w - 2, 660, 30, 236, "#0d1130", 8);
  }
  function loco(x0, t, d, morn) {
    g.beginPath(); g.moveTo(x0, 608 + 20); g.quadraticCurveTo(x0, 608, x0 + 24, 608);
    g.lineTo(x0 + 190, 608); g.bezierCurveTo(x0 + 330, 612, x0 + 430, 750, x0 + 468, 838);
    g.quadraticCurveTo(x0 + 488, 906, x0 + 420, 906); g.lineTo(x0, 906); g.closePath(); fill("#1b2457");
    save(() => {
      g.clip();
      box(x0, 608, 500, 30, "#59629a"); box(x0, 838, 500, 14, CREAM); box(x0, 856, 500, 7, CORAL); box(x0, 884, 500, 22, "#121842");
    });
    poly([[x0 + 232, 652], [x0 + 300, 670], [x0 + 394, 772], [x0 + 262, 772]], "#8fd0d6");
    poly([[x0 + 266, 662], [x0 + 292, 669], [x0 + 340, 772], [x0 + 306, 772]], "rgba(255,255,255,.45)");
    winShape(x0 + 100, HW.y - 4, -20); fill("#ffd07c");
    disc(x0 + 116, 724, 22, "#4a2b50"); box(x0 + 82, 748, 70, 40, "#4a2b50", 18); box(x0 + 82, 784, 70, 12, "#1b2457");
    lettering(x0 + 170, 872, 27, CREAM);
    disc(x0 + 444, 866, 16, "#fff3c6");
    bogie(x0 + 120, d); bogie(x0 + 340, d);
  }
  function headlight(a) {
    if (a <= 0) return;
    const l = g.createLinearGradient(1884, 0, 2600, 0); l.addColorStop(0, `rgba(255,236,170,${0.6 * a})`); l.addColorStop(1, "rgba(255,236,170,0)");
    poly([[1884, 862], [2600, 770], [2600, 980], [1884, 874]], l);
  }
  function train(t, d, morn) {
    for (let k = -3; k <= 0; k++) car(520 + k * 920, t, d, morn, k, k === 0);
    loco(1440, t, d, morn);
  }
  /* where the bogies are, in train space: the brakes spark and hiss there */
  const WHEELS = [-2090, -1494, -1170, -574, -250, 346, 670, 1266, 1560, 1780];
  function braking(t) {
    const hard = seg(t, 0, 0.15) * (1 - seg(t, ARRIVED - 0.25, ARRIVED));
    if (hard > 0) WHEELS.forEach((x, w) => {
      for (let i = 0; i < 6; i++) {
        const u = mod(t * 5 + rnd(w * 7 + i), 1), px = x - 20 - u * (60 + rnd(i + w) * 90), py = 938 - Math.sin(u * Math.PI) * (8 + rnd(i * 3 + w) * 26);
        line([[px, py], [px + 24 * (1 - u), py + 3]], rgba(i % 2 ? "#ffd98a" : "#ff9d52", hard * (1 - u)), 5);
      }
    });
    const puff = seg(t, ARRIVED - 0.05, ARRIVED + 0.8);
    if (puff > 0 && puff < 1) WHEELS.forEach((x, w) => {
      for (let i = -1; i <= 1; i++) { /* the air let go of the brakes: a soft breath along the rail, no edge */
        const px = x + i * (30 + 90 * out(puff)), py = 936 - 14 * out(puff) * (1 + rnd(w + i)), r = 26 + 44 * out(puff);
        const s = g.createRadialGradient(px, py, 0, px, py, r); s.addColorStop(0, rgba("#fbf1da", 0.42 * (1 - puff))); s.addColorStop(1, rgba("#fbf1da", 0));
        g.save(); g.translate(0, py * 0.55); g.scale(1, 0.45); g.beginPath(); g.arc(px, py, r, 0, 7); g.fillStyle = s; g.fill(); g.restore();
      }
    });
  }
  function track(d) {
    box(-3600, RAIL - 4, 7600, 9, "#c9c2d8");
    for (let x = -3600 - mod(d, 60); x < 4000; x += 60) box(x, RAIL + 5, 34, 9, "#241a44");
  }
  function catenary(d) {
    const c = "rgba(36,24,68,.75)";
    for (let x = -3200 - mod(d, 780) + 300; x < 3600; x += 780) { line([[x, RAIL], [x, 566]], c, 11, "butt"); line([[x, 578], [x + 90, 578]], c, 6); }
    line([[-3600, 590], [4000, 590]], c, 3, "butt");
  }
  function viaduct(d, k) {
    const stone = k <= 1 ? mix("#4a3468", "#2b3570", k) : mix("#2b3570", "#c98f78", k - 1);
    g.beginPath(); g.rect(-3600, RAIL + 14, 7600, 1500);
    for (let x = -3600 - mod(d, 340); x < 4000; x += 340) {
      g.moveTo(x + 60, 1900); g.lineTo(x + 60, 1150); g.arc(x + 190, 1150, 130, Math.PI, TAU); g.lineTo(x + 320, 1900); g.closePath();
    }
    g.fillStyle = stone; g.fill("evenodd");
    box(-3600, RAIL + 14, 7600, 20, mix(stone, "#ffffff", 0.18));
  }

  /* ---------- the compartment (design 1920×1080, then shrunk into the hero window) ---------- */
  const IW = { x: 850, y: 96, w: 936, h: 600, r: 130 };
  function compartment(t) {
    const morningS = t > 10.45;                   // the second visit: the blind comes down, the day rises
    const day = seg(t, 10.45, 11.2), shut = io(seg(t, 10.45, 10.85));
    const lamp = morningS ? 0 : 1 - seg(t, 5.3, 5.38);
    const night = seg(t, 3.9, 5.9);
    const up = morningS ? seg(t, 11.6, 11.95) : 0; // the blind goes up
    const light = morningS ? 0.45 * day + 0.55 * out(up) : 0;
    /* waking: sit up, stretch with a yawn, then turn to the window */
    const sit = morningS ? io(seg(t, 11.65, 12.3)) : 0;
    const stretch = morningS ? io(seg(t, 12.0, 12.45)) * (1 - io(seg(t, 12.95, 13.3))) : 0;
    const look = morningS ? io(seg(t, 13.05, 13.35)) : 0;
    const wall = morningS ? mix("#2a2b63", "#f6e2bd", light) : mix("#2a2b63", "#a04f48", lamp);
    const wall2 = morningS ? mix("#232457", "#eed3aa", light) : mix("#232457", "#8f4343", lamp);
    box(0, 0, W, H, wall);
    for (let x = 30; x < W; x += 190) box(x, 0, 92, H, wall2);
    box(0, 0, W, 44, mix(wall2, "#000000", 0.25));
    box(0, 726, W, 22, mix(wall, "#2a1530", 0.35));
    /* window */
    rr(IW.x - 30, IW.y - 30, IW.w + 60, IW.h + 60, IW.r + 30); fill(morningS ? "#fdf4dd" : mix("#b9b3d6", "#f3d8ae", lamp));
    rr(IW.x - 12, IW.y - 12, IW.w + 24, IW.h + 24, IW.r + 12); fill("#c28a52");
    save(() => {
      rr(IW.x, IW.y, IW.w, IW.h, IW.r); g.clip();
      save(() => {
        if (morningS && shut >= 1) {
          g.translate(IW.x, IW.y - 40); g.scale(IW.w / 1920 * 1.12, IW.w / 1920 * 1.12); g.translate(-110, 0);
          copenhagen(t, 260 * out(seg(t, 11.6, 14.1)) + t * 8, 880, 1.45);
        } else {
          const d = 420 * t;
          g.translate(IW.x, IW.y - 130); g.scale(0.78, 0.78); g.translate(-520, 0);
          country(t, d, night, false);
          moon(lerp(1640, 900, sine(seg(t, 4.2, 7.2))), lerp(640, 330, out(seg(t, 4.2, 6.4))), 80, seg(t, 4.4, 4.9)); /* the moon passes */
        }
      });
      if (!morningS) for (let i = 0; i < 4; i++) { /* poles that whip past: speed */
        const x = IW.x + mod(IW.w + 300 - (t * 1500 + i * 520), 2080) - 150;
        box(x, IW.y, 16, IW.h, "rgba(10,12,36,.55)"); box(x - 26, IW.y + 70, 68, 9, "rgba(10,12,36,.55)");
      }
      if (morningS && up < 1) {
        const bh = (IW.h + 8) * (up > 0 ? 1 - back(up) : shut);
        if (bh > 0) {
          box(IW.x, IW.y, IW.w, bh, grad(IW.y, IW.y + IW.h, [[0, mix("#3b3470", "#e58a63", day)], [1, mix("#4d4188", "#f8bd74", day)]]));
          for (let yy = IW.y + bh - 40; yy > IW.y; yy -= 46) box(IW.x, yy, IW.w, 7, "rgba(122,53,64,.28)");
          box(IW.x, IW.y + bh - 16, IW.w, 18, "#a8405a");
          line([[IW.x + IW.w / 2, IW.y + bh], [IW.x + IW.w / 2, IW.y + bh + 54]], "#a8405a", 6); disc(IW.x + IW.w / 2, IW.y + bh + 66, 16, "#f2b43e");
        }
      }
      poly([[IW.x + 90, IW.y], [IW.x + 230, IW.y], [IW.x + 40, IW.y + IW.h], [IW.x - 100, IW.y + IW.h]], "rgba(255,255,255,.07)");
    });
    if (morningS && up > 0) { /* the day comes in */
      save(() => { g.globalCompositeOperation = "screen"; poly([[IW.x, IW.y + IW.h], [IW.x + IW.w, IW.y + IW.h], [IW.x + IW.w - 300, H], [IW.x - 520, H]], rgba("#ffe2a0", 0.34 * out(up))); });
    }
    if (!morningS && t > 5.45) save(() => { /* lit stations go by: their light crosses the wall */
      g.globalCompositeOperation = "screen";
      [5.55, 6.15, 6.75].forEach((a) => { const u = seg(t, a, a + 0.55); if (u > 0 && u < 1) { const x = lerp(W + 300, -700, u); poly([[x, 0], [x + 190, 0], [x - 130, H], [x - 320, H]], rgba("#ffd9a0", 0.2 * Math.sin(Math.PI * u))); } });
    });
    /* reading lamp, right of the window */
    g.translate(-34, 0); /* the lamp stands wholly in the frame */
    if (lamp > 0) { glow(1868, 520, 640, "#ffcf80", 0.55 * lamp); }
    line([[1920, 330], [1872, 360], [1866, 420]], "#c28a52", 12);
    poly([[1832, 414], [1900, 414], [1916, 482], [1816, 482]], lamp > 0.5 ? "#ffe6ac" : mix("#7b6f9c", "#d9a066", light));
    g.translate(34, 0);
    /* headboard */
    box(1780, 650, 220, 460, mix("#5a2c46", "#8a4a3c", morningS ? light : lamp), [90, 0, 0, 0]);
    /* mattress and frame */
    box(250, 880, 1700, 240, mix("#c9bede", "#fdf0d8", morningS ? light : lamp), [40, 0, 0, 0]);
    box(230, 990, 1720, 100, mix("#3c2152", "#6e3440", morningS ? light : lamp), [26, 0, 0, 0]);
    pillow(morningS ? light : lamp, sit);
    const lit = morningS ? light : lamp;
    sleeper(t, { sit, stretch, look, l: lit });
    const moonlit = morningS ? 0 : seg(t, 5.38, 5.9);
    if (moonlit > 0) save(() => { /* the moon goes left, its light crosses the bed to the right */
      const x = lerp(560, 1240, sine(seg(t, 5.3, 7.2)));
      g.globalCompositeOperation = "screen"; poly([[x + 250, IW.y + IW.h], [x + 470, IW.y + IW.h], [x + 250, H], [x - 40, H]], rgba("#9fb6ff", 0.17 * moonlit));
    });
    suitcase(morningS ? light : lamp);
    /* cup on a small shelf, steaming */
    box(430, 704, 130, 16, "#c28a52", 6);
    box(464, 646, 62, 58, "#f2b43e", [6, 6, 24, 24]); g.beginPath(); g.arc(530, 668, 17, -1.4, 1.4); g.strokeStyle = "#f2b43e"; g.lineWidth = 9; g.stroke();
    for (let i = 0; i < 2; i++) { g.beginPath(); const x = 482 + i * 28; g.moveTo(x, 634); g.bezierCurveTo(x - 20 + Math.sin(t * 3 + i) * 14, 600, x + 22, 588, x + Math.sin(t * 2 + i) * 16, 548); g.strokeStyle = "rgba(255,246,225,.45)"; g.lineWidth = 7; g.lineCap = "round"; g.stroke(); }
  }
  const P2 = (a, b, u) => [lerp(a[0], b[0], u), lerp(a[1], b[1], u)];
  const PJ = ["#3f5fae", "#31498e"];
  function skin(l) { return mix("#a8798e", "#eea985", l); }
  const breath = (t) => Math.sin(t * 2.4);
  /* two values of one shape: the shade is what the light (from dx, dy) does not reach */
  function lit(path, base, shade, dx, dy) {
    save(() => { path(); fill(shade); path(); g.clip(); g.translate(dx, dy); path(); fill(base); });
  }
  /* a stroke with pressure: from a to b through the bend m, r0 and r1 at the ends, swelling by `belly` */
  function taper(a, m, b, r0, r1, belly, c) {
    const N = 14, L = [], R = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, v = 1 - u, at = (k) => v * v * a[k] + 2 * u * v * m[k] + u * u * b[k], d = (k) => v * (m[k] - a[k]) + u * (b[k] - m[k]);
      const n = Math.hypot(d(0), d(1)) || 1, r = lerp(r0, r1, u) + belly * Math.sin(Math.PI * u), ox = (-d(1) / n) * r, oy = (d(0) / n) * r;
      L.push([at(0) + ox, at(1) + oy]); R.unshift([at(0) - ox, at(1) - oy]);
    }
    poly(L.concat(R), c); disc(a[0], a[1], r0, c); disc(b[0], b[1], r1, c);
  }
  const mid = (a, b, lift = 0) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + lift];
  /* a hand from the wrist along `ang`: palm, four fingers held together, a thumb */
  function hand(at, ang, l, side) {
    const c = skin(l), line2 = rgba("#7a3540", 0.45);
    save(() => {
      g.translate(at[0], at[1]); g.rotate(ang); g.scale(1, side);
      taper([10, -12], [28, -34], [40, -30], 10, 7, 1, c);
      const palm = () => { g.beginPath(); g.moveTo(-4, -18); g.bezierCurveTo(22, -24, 50, -20, 64, -10); g.bezierCurveTo(74, -2, 70, 12, 56, 17); g.bezierCurveTo(36, 24, 12, 21, -4, 17); g.closePath(); };
      lit(palm, c, mix(c, "#7a3540", 0.22), -3, -7);
      [-3, 8].forEach((y) => taper([46, y], [58, y], [68, y + 2], 1, 2, 0.6, line2));
    });
  }
  /* one arm: shoulder, elbow, hand. A sleeve thick at the shoulder, gathered at the elbow, thin at the cuff */
  function arm([s, e, h], c, l, side = 1) {
    const ang = Math.atan2(h[1] - e[1], h[0] - e[0]), w = [h[0] - Math.cos(ang) * 8, h[1] - Math.sin(ang) * 8];
    const shade = mix(c, "#120c30", 0.32);
    const sleeve = (dy, col, slim) => { taper(s, mid(s, e, dy), e, 42 - slim, 30 - slim, 3, col); taper(e, mid(e, w, dy), w, 30 - slim, 19 - slim * 0.6, 2, col); };
    sleeve(0, shade, 0);
    save(() => { g.translate(0, -5); sleeve(0, c, 7); });
    taper([lerp(e[0], s[0], 0.22), lerp(e[1], s[1], 0.22)], e, [lerp(e[0], w[0], 0.3), lerp(e[1], w[1], 0.3)], 1, 1, 4, shade); /* the fold in the crook */
    const cuff = [lerp(w[0], e[0], 0.14), lerp(w[1], e[1], 0.14)];
    taper(cuff, mid(cuff, w), w, 22, 21, 0, CREAM);
    hand(w, ang, l, side);
  }
  function face(t, { stretch, look, sit }, l, hair) {
    const yawn = stretch * seg(t, 12.2, 12.45), dx = -20 * look, ink = "#2a1830";
    [-40, 14].forEach((x, i) => {
      if (look > 0.5) { oval(x + dx - 4, 6, 8, 11, ink); disc(x + dx - 7, 2, 3, CREAM); taper([x + dx - 18, -4], [x + dx - 4, -14], [x + dx + 10, -4], 1.5, 2, 1.5, ink); }
      else if (stretch > 0.4) taper([x - 15, 12], [x, -10], [x + 15, 12], 1.5, 2, 3.5, ink); /* eyes squeezed in a smile */
      else { taper([x - 15, 3], [x, 21], [x + 15, 5], 1.5, 2, 3, ink); taper([x - 12, 10], [x - 16, 15], [x - 19, 17], 2.5, 0.5, 0, ink); }
      taper([x + dx - 16, -18 - 6 * sit], [x + dx - 2, -28 - 8 * sit], [x + dx + 14, -20 - 5 * sit + i], 1.5, 2.5, 2.5, hair);
    });
    oval(-52 + dx, 36, 18, 12, rgba("#ee6a4c", 0.5)); oval(34 + dx, 36, 18, 12, rgba("#ee6a4c", 0.5));
    taper([-13 + dx, 10], [-27 + dx * 1.5, 34], [-10 + dx, 33], 1, 2, 2, rgba("#7a3540", 0.65));
    if (yawn > 0.05) { oval(-12, 57, 15, 6 + 13 * yawn, "#7a2f40"); oval(-12, 57 + 8 * yawn, 9, 5 * yawn, "#e8786a"); }
    else taper([-30 + dx, 51], [-12 + dx, 66 + 6 * look], [6 + dx, 50], 1, 1.5, 3 + 1.5 * look, "#7a2f40");
  }
  function head(t, p, at, tilt) {
    const hair = mix("#1c1234", "#4a2334", p.l), shine = mix("#3a2c62", "#86464a", p.l), c = skin(p.l);
    save(() => {
      g.translate(at[0], at[1]); g.rotate(tilt);
      const back2 = () => { g.beginPath(); g.moveTo(-84, -4); g.bezierCurveTo(-92, -92, -10, -114, 42, -98); g.bezierCurveTo(52, -116, 96, -112, 108, -82); g.bezierCurveTo(122, -56, 108, -40, 98, -34); g.bezierCurveTo(116, 6, 108, 58, 82, 78); g.bezierCurveTo(64, 90, 40, 76, 40, 58); g.lineTo(-40, -20); g.closePath(); };
      lit(back2, hair, mix(hair, "#000000", 0.35), -6, -9);
      taper([58, -92], [92, -100], [102, -66], 1, 1.5, 4, shine);
      const skull = () => { g.beginPath(); g.moveTo(-76, -20); g.bezierCurveTo(-84, 34, -58, 78, -12, 88); g.bezierCurveTo(34, 90, 70, 58, 72, 6); g.bezierCurveTo(74, -70, -70, -84, -76, -20); g.closePath(); };
      lit(skull, c, mix(c, "#7a3540", 0.24), -9, -9);
      oval(66, 20, 13, 17, c); taper([64, 12], [74, 20], [65, 29], 1, 1, 1.5, rgba("#7a3540", 0.45));
      const fringe = () => { g.beginPath(); g.moveTo(-84, 2); g.bezierCurveTo(-92, -90, 30, -124, 82, -54); g.bezierCurveTo(96, -28, 88, 8, 76, 34); g.bezierCurveTo(68, 8, 62, -16, 40, -38); g.bezierCurveTo(22, -8, -26, 6, -58, -12); g.bezierCurveTo(-64, -6, -76, 0, -84, 2); g.closePath(); };
      lit(fringe, hair, mix(hair, "#000000", 0.3), -4, -10);
      taper([-60, -46], [-22, -92], [34, -82], 0.5, 1, 5, shine);
      taper([30, -52], [8, -18], [-30, -12], 1, 0.5, 2.5, shine);
      taper([66, -20], [88, 26], [62, 56], 4, 0.5, 3, hair); /* a lock that has slipped loose */
      face(t, p, p.l, hair);
    });
  }
  function pillow(l, sit) {
    const c = mix("#d6ccea", "#fff7e4", l), shade = mix("#a99ccb", "#eccfa4", l), dent = 14 * (1 - sit);
    const shape = () => {
      g.beginPath(); g.moveTo(1446, 862); g.bezierCurveTo(1450, 800, 1500, 792, 1540, 806 + dent); g.bezierCurveTo(1600, 830 + dent, 1660, 800 + dent, 1724, 792);
      g.bezierCurveTo(1786, 782, 1822, 812, 1806, 858); g.bezierCurveTo(1826, 908, 1786, 932, 1720, 926); g.bezierCurveTo(1620, 940, 1520, 938, 1472, 924); g.bezierCurveTo(1438, 910, 1444, 886, 1446, 862); g.closePath();
    };
    lit(shape, c, shade, -8, -14);
    taper([1700, 806], [1748, 824], [1796, 810], 0.5, 0.5, 4, shade);
    if (sit < 0.5) taper([1548, 860], [1630, 892], [1716, 850], 1, 1, 8, shade);
  }
  /* The sleeper, from lying on one side (sit 0) to sitting up. The duvet is part of the drawing: it covers the
     shoulder while they sleep and the lap once they are up. */
  function sleeper(t, p) {
    const { sit, stretch, look, l } = p, br = breath(t) * (1 - sit);
    const top = mix("#2a2f6a", PJ[0], l), far = mix("#232860", PJ[1], l);
    const at = P2([1596, 806 - 3 * br], [1556 + 22 * stretch, 500 - 10 * stretch], sit);
    const tilt = lerp(-0.3, 0.06, sit) + 0.17 * stretch - 0.16 * look;
    const hip = P2([1320, 1060], [1500, 930], sit), chest = P2([1340, 1000], [1540 + 14 * stretch, 660], sit);
    /* each arm: lying, resting in the lap, stretching */
    const pose = (lie, rest, high) => lie.map((q, i) => P2(P2(q, rest[i], sit), high[i], stretch));
    const bent = pose([[1500, 880], [1540, 920], [1560, 900]], [[1600, 652], [1668, 766], [1586, 800]], [[1606, 644], [1750, 570], [1656, 528]]);
    const reach = pose([[1442, 938], [1466, 924 - 2 * br], [1546, 882 - 3 * br]], [[1482, 652], [1424, 766], [1508, 800]], [[1480, 648], [1376, 586], [1348, 478]]);
    const [x, y] = chest, reachDown = Math.min(1, 110 / Math.hypot(x - at[0], y - at[1])); /* the neck stays with the head */
    if (sit > 0) { /* sitting up; asleep, the torso is all under the duvet */
      const torso = () => {
        g.beginPath(); g.moveTo(x - 20, y - 74); g.bezierCurveTo(x - 66, y - 62, x - 100, y - 38, x - 98, y + 8);
        g.bezierCurveTo(x - 90, y + 90, hip[0] - 66, hip[1] - 100, hip[0] - 90, hip[1]); g.lineTo(hip[0] + 100, hip[1]);
        g.bezierCurveTo(hip[0] + 72, hip[1] - 110, x + 88, y + 90, x + 98, y + 8);
        g.bezierCurveTo(x + 100, y - 40, x + 64, y - 62, x + 20, y - 74); g.closePath();
      };
      taper([lerp(at[0], x, reachDown), lerp(at[1], y, reachDown)], [lerp(at[0], x, reachDown / 2), lerp(at[1], y, reachDown / 2)], [at[0], at[1] + 50], 25, 22, 0, mix(skin(l), "#7a3540", 0.25));
      lit(torso, top, mix(top, "#120c30", 0.3), -26, -10);
      taper([x - 2, y - 30], [x - 14, y + 60], [hip[0] - 4, hip[1] - 40], 3, 2, 1, rgba("#fbf1da", 0.55));
      [0, 1, 2].forEach((i) => disc(x + 8 - i * 9, y + 6 + i * 44, 6, CREAM));
      taper([x - 66, y + 44], [x - 28, y + 76], [x - 4, y + 72], 0.5, 0.5, 4, mix(top, "#120c30", 0.3));
      poly([[x - 20, y - 76], [x - 1, y - 40], [x - 44, y - 34]], CREAM); poly([[x + 20, y - 76], [x + 1, y - 40], [x + 44, y - 34]], CREAM);
    }
    if (sit > 0.3) arm(bent, far, l, -1); /* the hand goes behind the head to stretch */
    duvet(t, sit, l);
    if (sit <= 0.5) { /* asleep, the hand is under the cheek: the head is drawn over it */
      arm(reach, top, l, -1);
      const tucked = 1 - seg(sit, 0, 0.3); /* and the elbow stays under the duvet */
      if (tucked > 0) save(() => { g.beginPath(); g.rect(1300, 820, 190 * tucked, 260); g.clip(); duvet(t, sit, l); });
    }
    head(t, p, at, tilt);
    if (sit > 0.5) arm(reach, top, l, 1);
  }
  /* the duvet follows the body under it: feet, knees, hip, waist, shoulder */
  function duvet(t, sit, l) {
    const br = breath(t) * 11 * (1 - sit), k = 1 - sit;
    const c = mix("#4d3b86", "#eea93a", l), c2 = mix("#5f4a9a", "#f6c155", l), edge = mix("#b9aed4", "#fdf0d8", l), shade = mix("#2c1f5c", "#c9702f", l);
    const sh = [lerp(1418, 1330, sit), lerp(806 - br, 790, sit)], end = [lerp(1486, 1700, sit), lerp(936, 872, sit)];
    const crest = () => {
      g.bezierCurveTo(276, 838, 318, 816, 372, 822);                                     /* feet */
      g.bezierCurveTo(470, 850, 520, 880, 640, 866);
      g.bezierCurveTo(720, 846, 760, 786, 850, 790);                                     /* knees */
      g.bezierCurveTo(930, 794, 950, 820, 1020, 802 - 30 * sit);
      g.bezierCurveTo(1080, 778 - 40 * sit, 1150, lerp(782, 712, sit), 1190, lerp(808, 716, sit)); /* hip */
      g.bezierCurveTo(1240, lerp(842, 730, sit), 1270, lerp(846 - br * 0.5, 760, sit), 1300, lerp(836 - br * 0.6, 776, sit)); /* waist */
      g.bezierCurveTo(1340, lerp(806 - br, 790, sit), 1370, sh[1] - 10 * k, sh[0], sh[1]); /* shoulder */
    };
    const shape = () => {
      g.beginPath(); g.moveTo(250, 1090); g.lineTo(262, 930); crest();
      g.bezierCurveTo(lerp(1470, 1500, sit), lerp(814 - br, 812, sit), lerp(1510, 1640, sit), lerp(870, 850, sit), end[0], end[1]);
      g.bezierCurveTo(lerp(1490, 1760, sit), lerp(990, 900, sit), lerp(1500, 1780, sit), 1030, lerp(1510, 1790, sit), 1090); g.closePath();
    };
    shape(); fill(c);
    save(() => {
      shape(); g.clip();
      for (let x = 100; x < 2100; x += 150) line([[x, 760], [x - 330, 1100]], rgba(c2, 0.55), 52, "butt");
      for (let x = 160; x < 2100; x += 150) line([[x - 330, 760], [x, 1100]], rgba("#ee6a4c", 0.45), 9, "butt");
      /* the light comes from the right: a broad shade on the far side of each rise, then a few creases */
      [[[640, 866], [600, 960], [430, 1110], 62], [[1030, 802 - 30 * sit], [1010, 940], [820, 1110], 80], [[1302, lerp(836 - br * 0.6, 776, sit)], [1290, 950], [1140, 1110], 58]]
        .forEach(([a, m, b, w]) => taper(a, m, b, 1, w * 0.6, w * 0.5, rgba(shade, 0.3)));
      [[[850, 804], [830, 880], [736, 938], 6], [[1176, 800], [1140, 880], [1066, 930], 7], [[1398, sh[1] + 30], [1360, 896], [1286, 936], 6]]
        .forEach(([a, m, b, w]) => taper(a, m, b, 0.5, 0.5, w, rgba(shade, 0.45)));
    });
    g.beginPath(); g.moveTo(262, 930); crest(); g.strokeStyle = rgba("#fff2cf", 0.25 + 0.35 * l); g.lineWidth = 5; g.stroke(); /* the lamp's light on the ridge */
    taper(sh, [lerp(1500, 1530, sit), lerp(820 - br, 812, sit)], end, 8, 12, 9, edge); /* the sheet turned back */
  }
  function suitcase(l) {
    box(70, 850, 250, 250, mix("#4a2a58", "#b5493f", l), 30);
    line([[140, 850], [146, 804], [244, 804], [250, 850]], mix("#2c1a40", "#5a2c36", l), 18);
    [118, 252].forEach((x) => box(x, 850, 22, 240, mix("#2c1a40", "#7a3540", l)));
    disc(196, 930, 36, mix("#6a5a96", "#f4e3c4", l)); disc(208, 922, 30, mix("#4a2a58", "#b5493f", l));
  }

  /* ---------- camera ---------- */
  const Z = (W / HW.w) * 1.05;
  const CAM = [
    /* t, scale, anchor x, anchor y (screen position of the hero window) */
    [0.0, 1.14, 880, 748], [1.6, 1.0, 990, 740], [2.55, 1.04, 968, 738],
    [3.8, Z, 960, 540], [6.55, Z * 1.05, 960, 540],
    [8.15, 0.74, 830, 776], [10.45, 0.69, 900, 780],
    [11.5, Z, 960, 540], [13.4, Z * 1.05, 960, 540],
    [14.5, 0.66, 900, 842], [18.0, 0.575, 935, 834],
  ];
  function camera(t) {
    let i = 0; while (i < CAM.length - 2 && t > CAM[i + 1][0]) i++;
    const [ta, sa, xa, ya] = CAM[i], [tb, sb, xb, yb] = CAM[i + 1];
    const u = seg(t, ta, tb), big = Math.abs(Math.log(sb / sa)) > 1;
    const e = big ? io(u) : sine(u);
    const s = Math.exp(lerp(Math.log(sa), Math.log(sb), e));
    /* the anchor travels with the apparent size, so a zoom never swims */
    const q = big ? (sb > sa ? out(e) : 1 - out(1 - e)) : e;
    return { s, x: lerp(xa, xb, q), y: lerp(ya, yb, q) };
  }
  /* the train brakes into the platform (constant deceleration, then a short rock), waits, and leaves */
  const ARRIVED = 1.15;
  const arrival = (t) => (t < ARRIVED ? -1150 * (1 - t / ARRIVED) ** 2 : 12 * Math.sin((t - ARRIVED) * 15) * Math.exp((ARRIVED - t) * 7));
  const distance = (t) => { const a = Math.max(0, t - 1.5), R = 1.0, V = 1100; return a < R ? (V * a * a) / (2 * R) : V * (a - R / 2); };

  /* ---------- the mark: the window itself, with a moon ---------- */
  const MARK = { x: 206, y: 148, w: 156, h: 104 };
  /* pad: the width of the window's frame; u: how far it has become the mark */
  function mark(x, y, w, h, pad, u) {
    const r = Math.min(w, h) * 0.32;
    rr(x - w / 2 - pad, y - h / 2 - pad, w + 2 * pad, h + 2 * pad, r + pad); fill(mix("#e7cfa4", NAVY, u));
    rr(x - w / 2, y - h / 2, w, h, r); fill("#ffd98a");
    const R = h * 0.33 * back(seg(u, 0.3, 1));
    if (R > 0) { disc(x - w * 0.04, y, R, NAVY); disc(x - w * 0.04 + R * 0.55, y - R * 0.36, R * 0.88, "#ffd98a"); disc(x + w * 0.23, y + h * 0.17, R * 0.14, NAVY); disc(x + w * 0.29, y - h * 0.2, R * 0.1, NAVY); }
  }
  /* the last event: a gull lands on the mark, which gives under it */
  const LANDS = 16.7;
  const dip = (t) => (t < LANDS ? 0 : 9 * Math.sin((t - LANDS) * 16) * Math.exp((LANDS - t) * 6));
  function perched(t) {
    const u = seg(t, 15.9, LANDS);
    if (u <= 0) return;
    const e = out(u), x = (1 - e) * (1 - e) * 2020 + 2 * e * (1 - e) * 900 + e * e * (MARK.x + 4);
    const y = (1 - e) * (1 - e) * 40 + 2 * e * (1 - e) * -60 + e * e * (MARK.y - MARK.h / 2 - 14) + dip(t);
    const flap = u < 1 ? Math.sin(t * 22) * (1 - seg(u, 0.85, 1)) : 0, turned = seg(t, 17.3, 17.4);
    save(() => {
      g.translate(x, y); g.scale(u < 1 ? -1 : lerp(-1, 1, turned) || 1, 1);
      line([[-6, -16], [-8, 0]], "#e4774a", 5); line([[10, -16], [12, 0]], "#e4774a", 5);
      poly([[-30, -34], [-62, -44], [-34, -18]], "#2c3563");
      oval(0, -30, 36, 21, "#fffaf0"); disc(26, -52, 16, "#fffaf0");
      poly([[38, -56], [62, -50], [39, -45]], "#f2a02e"); disc(31, -56, 3.5, "#141a3e");
      if (u < 1) poly([[-18, -36], [18, -36], [-14, -36 - 62 * flap]], "#8a93b8");
      else oval(-8, -32, 25, 12, "#8a93b8", -0.14);
    });
  }

  /* ---------- grain ---------- */
  const noise = document.createElement("canvas"); noise.width = noise.height = 320;
  (function () {
    const c = noise.getContext("2d"), im = c.createImageData(320, 320);
    let s = 9;
    for (let i = 0; i < im.data.length; i += 4) { s = (s * 16807) % 2147483647; const v = s % 256; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    c.putImageData(im, 0, 0);
  })();
  const pat = g.createPattern(noise, "repeat");
  function grain(t) {
    save(() => {
      const f = Math.floor(t * 10);
      g.globalCompositeOperation = "soft-light"; g.globalAlpha = 0.3;
      g.translate(-mod(f * 97, 320), -mod(f * 53, 320));
      g.fillStyle = pat; g.fillRect(0, 0, W + 320, H + 320);
    });
  }

  /* ---------- the frame ---------- */
  const LIFT = 14.55;
  window.drawFilm = function (t) {
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    const c = camera(t), d = distance(t);
    const world = t < 5.3 ? "lyon" : t < 12.2 ? "night" : "cph";
    const k = world === "night" ? 1 + io(seg(t, 10.3, 11.35)) : world === "cph" ? 2 : 0;
    const covered = c.s > Z * 0.985;
    const roll = 46 * Math.max(0, t - 15.05);
    const shift = roll + arrival(t); /* where the train is along its rails, against the frame it is followed in */
    const toWorld = () => { g.translate(c.x, c.y); g.scale(c.s, c.s); g.translate(-HW.x, -HW.y); };
    const toTrain = () => { toWorld(); g.translate(shift, 0); };
    if (!covered) {
      /* the far picture breathes with the zoom, much less than the train */
      save(() => {
        const bs = Math.pow(clamp(c.s, 0.6, 8), 0.16), over = c.s < 1 ? 1 : bs;
        g.translate(960, 620); g.scale(over, over); g.translate(-960, -620);
        if (world === "lyon") lyon(t, d);
        else if (world === "night") country(t, d, k);
        else copenhagen(t, 120 * t, lerp(800, 850, seg(c.s, 0.6, 1)), lerp(1.12, 0.8, seg(t, 13.2, 14.4)), lerp(300, 560, io(seg(t, 13.4, 14.3))));
      });
      save(() => {
        toWorld();
        if (world !== "lyon") viaduct(d, world === "night" ? k : 2);
        else { box(-3600, RAIL + 12, 7600, 900, "#2c1c47"); }
        if (world !== "cph") catenary(d);
        track(d);
        g.translate(shift, 0);
        if (world === "night") headlight(clamp(2 - k));
        else if (world === "lyon") headlight(0.6);
        train(t, d + shift, clamp(k - 1));
        if (world === "lyon") braking(t);
      });
      if (world === "lyon") save(() => { toWorld(); platform(t, d); });
    }
    /* the hero window holds the whole compartment, until the daylight fills it */
    if (t < LIFT) save(() => {
      toTrain();
      const r = HW.r * (1 - seg(Math.log(c.s), Math.log(3.5), Math.log(Z * 0.97)));
      if (!covered) { winShape(HW.x, HW.y, 11, r); fill("#e7cfa4"); }
      winShape(HW.x, HW.y, 0, r); g.clip();
      g.translate(HW.x - HW.w / 2, HW.y - HW.h / 2); g.scale(HW.w / W, HW.h / H);
      compartment(t);
      const far = 1 - seg(Math.log(c.s), Math.log(1), Math.log(3.2));
      if (far > 0) box(0, 0, W, H, rgba("#ffb65c", far * lerp(0.24, 0.16, seg(t, 9.4, 9.8))));
      box(0, 0, W, H, rgba("#ffd98a", io(seg(t, 14.15, LIFT))));
    });
    /* the lit window takes the moon, lifts into the empty sky and is the mark */
    if (t >= LIFT) {
      const u = io(seg(t, LIFT, 15.1)), s0 = c.s;
      const from = { x: c.x + shift * s0, y: c.y, w: HW.w * s0, h: HW.h * s0 };
      const bz = (a, b, m) => (1 - u) * (1 - u) * a + 2 * u * (1 - u) * b + u * u * m;
      save(() => { toTrain(); sideWindow(HW.x, 4, t, 1); });
      mark(bz(from.x, 420, MARK.x), bz(from.y, 560, MARK.y) + dip(t), lerp(from.w, MARK.w, u), lerp(from.h, MARK.h, u), lerp(11 * s0, 14, u), seg(t, LIFT, 15.0));
      perched(t);
    }
    /* the route in the sky */
    const ra = seg(t, 7.6, 8.1) * (1 - seg(t, 10.4, 10.65));
    if (ra > 0) save(() => {
      g.globalAlpha = ra;
      const A = [190, 500], B = [1330, 440], Q = [760, 318];
      const at = (u) => [(1 - u) * (1 - u) * A[0] + 2 * u * (1 - u) * Q[0] + u * u * B[0], (1 - u) * (1 - u) * A[1] + 2 * u * (1 - u) * Q[1] + u * u * B[1]];
      const draw = out(seg(t, 7.6, 8.5)), go = sine(seg(t, 8.2, 10.55));
      for (let i = 0; i <= 52 * draw; i++) { const p = at(i / 52); disc(p[0], p[1], 8, i / 52 <= go ? BUTTER : "rgba(251,241,218,.45)"); }
      [A, B].forEach((p, i) => { glow(p[0], p[1], 54, "#ffd98a", 0.8); disc(p[0], p[1], 15, BUTTER); });
      const p = at(go); glow(p[0], p[1], 80, "#ee6a4c", 0.9); /* the sleeper's window, on its way */
      box(p[0] - 39, p[1] - 27, 78, 54, CORAL, 19); box(p[0] - 31, p[1] - 19, 62, 38, BUTTER, 12);
      disc(p[0] + 8, p[1] + 3, 9, NAVY); box(p[0] - 20, p[1] + 6, 30, 11, NAVY, 5);
    });
    grain(t);
  };
})();
