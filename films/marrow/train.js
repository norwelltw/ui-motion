/* train.js: the model train, built part by part: a locomotive and sleeping cars on two bogies each, coupled by bellows. */
window.Train = (() => {
  const T = window.THREE, W = window.World;
  const CARS = 7, LOCO = 3.9, CAR = 3.9, GAP = 0.26; // one locomotive, six sleepers

  const merge = (list) => { // non-indexed join of positions and normals (and aWin)
    const geos = list.map((g) => (g.index ? g.toNonIndexed() : g)); let n = 0; geos.forEach((g) => (n += g.attributes.position.count));
    const out = new T.BufferGeometry(), names = geos[0].attributes.aWin ? ["position", "normal", "aWin"] : ["position", "normal"];
    for (const name of names) { const size = geos[0].attributes[name].itemSize, a = new Float32Array(n * size); let o = 0;
      for (const g of geos) { a.set(g.attributes[name].array, o); o += g.attributes[name].array.length; } out.setAttribute(name, new T.BufferAttribute(a, size)); }
    return out;
  };
  const box = (w, h, d, x, y, z, r) => { const g = new T.RoundedBoxGeometry(w, h, d, 2, Math.min(r ?? 0.012, w / 2.2, h / 2.2, d / 2.2)); g.translate(x, y, z); return g; };
  const cyl = (r, len, x, y, z, axis = "z", seg = 28) => { const g = new T.CylinderGeometry(r, r, len, seg); if (axis === "z") g.rotateX(Math.PI / 2); if (axis === "x") g.rotateZ(Math.PI / 2); g.translate(x, y, z); return g; };
  const ball = (r, x, y, z) => { const g = new T.SphereGeometry(r, 8, 6); g.translate(x, y, z); return g; };
  const prism = (pts, depth, bevel) => { const s = new T.Shape(pts.map((p) => new T.Vector2(p[0], p[1])));
    const g = new T.ExtrudeGeometry(s, { depth: depth - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 5, curveSegments: 24 });
    g.translate(0, 0, -(depth - 2 * bevel) / 2); return g; };
  /* the section of a body, extruded along x: flat sides, turned-under bottom, rounded roof */
  const hull = (len, half, y0, y1, rise, x = 0) => {
    const s = new T.Shape(); s.moveTo(-half + 0.05, y0); s.lineTo(half - 0.05, y0); s.quadraticCurveTo(half, y0, half, y0 + 0.07); s.lineTo(half, y1);
    s.bezierCurveTo(half, y1 + rise * 0.8, half * 0.55, y1 + rise, 0, y1 + rise); s.bezierCurveTo(-half * 0.55, y1 + rise, -half, y1 + rise * 0.8, -half, y1);
    s.lineTo(-half, y0 + 0.07); s.quadraticCurveTo(-half, y0, -half + 0.05, y0);
    const g = new T.ExtrudeGeometry(s, { depth: len - 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelOffset: -0.03, bevelSegments: 4, curveSegments: 32 });
    g.translate(0, 0, -(len - 0.08) / 2); g.rotateY(Math.PI / 2); g.translate(x, 0, 0); return g;
  };
  const pane = (w, h, x, y, side, seed) => { // a window quad with its own 0..1 coordinates
    const g = new T.PlaneGeometry(w, h); if (side < 0) g.rotateY(Math.PI); g.translate(x, y, side * 0.4625);
    const p = g.attributes.position, a = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) a.set([(p.getX(i) - x) / w + 0.5, (p.getY(i) - y) / h + 0.5, seed, side], i * 4);
    g.setAttribute("aWin", new T.BufferAttribute(a, 4)); return g;
  };
  const frame = (parts, x, y, w, h, side) => { const z = side * 0.462, t = 0.022;
    parts.push(box(w + 2 * t, t, 0.022, x, y + h / 2 + t / 2, z), box(w + 2 * t, t * 1.4, 0.034, x, y - h / 2 - t * 0.7, z), box(t, h, 0.022, x - w / 2 - t / 2, y, z), box(t, h, 0.022, x + w / 2 + t / 2, y, z), box(w, 0.011, 0.016, x, y + h * 0.27, z)); };

  function bogie(dark, steel, x) {
    for (const s of [-1, 1]) {
      dark.push(box(0.92, 0.09, 0.05, x, 0.19, s * 0.34), box(0.2, 0.07, 0.04, x, 0.12, s * 0.362));
      for (const k of [-1, 1]) {
        const wx = x + k * 0.3;
        steel.push(cyl(0.13, 0.055, wx, 0.13, s * 0.27), cyl(0.152, 0.016, wx, 0.13, s * 0.238), cyl(0.05, 0.03, wx, 0.13, s * 0.372));
        dark.push(box(0.11, 0.075, 0.05, wx, 0.13, s * 0.37));
        for (let i = 0; i < 4; i++) steel.push(ball(0.009, wx + 0.085 * Math.cos(i * 1.571 + 0.78), 0.13 + 0.085 * Math.sin(i * 1.571 + 0.78), s * 0.3));
        dark.push(cyl(0.025, 0.11, x + k * 0.075, 0.175, s * 0.36, "y", 10));
      }
    }
    dark.push(box(0.2, 0.12, 0.6, x, 0.22, 0));
  }

  function sleeper(mats, k) {
    const g = new T.Group(), paint = [], cream = [], alu = [], steel = [], dark = [], glass = [], L = CAR;
    paint.push(hull(L, 0.46, 0.34, 1.12, 0.01));
    alu.push(hull(L - 0.04, 0.455, 1.1, 1.13, 0.19)); // the roof
    for (let i = -8; i <= 8; i++) alu.push(box(0.012, 0.012, 0.5, i * 0.22, 1.318, 0, 0.003));
    for (const x of [-1.2, 0, 1.2]) { alu.push(box(0.34, 0.05, 0.3, x, 1.34, 0, 0.02)); dark.push(box(0.22, 0.01, 0.2, x, 1.368, 0, 0.003)); }
    for (const s of [-1, 1]) {
      cream.push(box(L - 0.03, 0.05, 0.012, 0, 0.555, s * 0.462, 0.004), box(L - 0.03, 0.016, 0.012, 0, 0.505, s * 0.462, 0.004));
      alu.push(box(L - 0.05, 0.022, 0.016, 0, 1.105, s * 0.458, 0.004), box(L - 0.1, 0.018, 0.02, 0, 0.375, s * 0.462, 0.005));
      for (let i = 0; i < 6; i++) { const x = (i - 2.5) * 0.52; glass.push(pane(0.39, 0.36, x, 0.82, s, k * 13.1 + i * 3.7)); frame(alu, x, 0.82, 0.39, 0.36, s); }
      for (const e of [-1, 1]) { // doors
        const x = e * 1.74; dark.push(box(0.008, 0.68, 0.01, x - 0.15, 0.72, s * 0.461, 0.002), box(0.008, 0.68, 0.01, x + 0.15, 0.72, s * 0.461, 0.002));
        glass.push(pane(0.17, 0.26, x, 0.86, s, k * 7.3 + e)); frame(alu, x, 0.86, 0.17, 0.26, s);
        steel.push(cyl(0.008, 0.4, x - e * 0.185, 0.66, s * 0.485, "y", 8), cyl(0.008, 0.4, x + e * 0.165, 0.66, s * 0.485, "y", 8), box(0.3, 0.025, 0.09, x, 0.3, s * 0.45, 0.006));
      }
      for (let i = 0; i <= 36; i++) { const x = -1.89 + i * 0.105; alu.push(ball(0.0095, x, 0.43, s * 0.461), ball(0.0095, x, 1.065, s * 0.461)); }
      for (let i = 0; i < 7; i++) { const x = (i - 3) * 0.52; for (let j = 0; j < 7; j++) alu.push(ball(0.007, x - 0.015, 0.62 + j * 0.065, s * 0.461)); dark.push(box(0.004, 0.5, 0.006, x + 0.008, 0.82, s * 0.46, 0.001)); }
    }
    for (const x of [-1.3, 1.3]) bogie(dark, steel, x);
    dark.push(box(1.0, 0.16, 0.5, -0.15, 0.24, 0, 0.03), cyl(0.075, 0.7, 0.45, 0.24, 0.24, "x"), cyl(0.075, 0.7, 0.45, 0.24, -0.24, "x"), box(L - 0.3, 0.05, 0.7, 0, 0.32, 0));
    for (const e of [-1, 1]) { dark.push(box(0.2, 0.07, 0.1, e * (L / 2 + 0.05), 0.3, 0)); for (const s of [-1, 1]) steel.push(cyl(0.035, 0.09, e * (L / 2 + 0.03), 0.34, s * 0.3, "x", 14), cyl(0.065, 0.016, e * (L / 2 + 0.08), 0.34, s * 0.3, "x", 18)); }
    add(g, mats, { paint, cream, alu, steel, dark, glass });
    return g;
  }

  function loco(mats) {
    const g = new T.Group(), paint = [], cream = [], alu = [], steel = [], dark = [], glass = [], lamp = [], red = [];
    // a cab that leans forward: the side view, extruded and rounded
    const side = [[-1.95, 0.36], [1.78, 0.36], [2.0, 0.52], [2.02, 0.7], [1.66, 1.2], [1.42, 1.3], [-1.95, 1.3]];
    paint.push(prism(side, 0.92, 0.09));
    alu.push(hull(3.2, 0.4, 1.26, 1.29, 0.12, -0.3));
    for (const x of [-1.3, -0.35, 0.6]) { alu.push(cyl(0.2, 0.05, x, 1.41, 0, "y"), box(0.56, 0.04, 0.52, x, 1.39, 0, 0.015)); for (let i = -4; i <= 4; i++) dark.push(box(0.012, 0.008, 0.3 - Math.abs(i) * 0.02, x + i * 0.038, 1.438, 0, 0.002)); }
    const slant = Math.atan2(1.66 - 2.02, 1.2 - 0.7); // the windscreen lies on the sloping nose
    for (const s of [-1, 1]) { const w = new T.BoxGeometry(0.02, 0.34, 0.33); w.rotateZ(-slant); w.translate(1.852, 0.965, s * 0.19); dark.push(w);
      steel.push(cyl(0.006, 0.3, 1.88, 0.95, s * 0.19, "y", 6)); }
    for (const s of [-1, 1]) {
      cream.push(box(3.72, 0.05, 0.014, -0.08, 0.555, s * 0.46, 0.004), box(3.72, 0.016, 0.014, -0.08, 0.505, s * 0.46, 0.004));
      for (let i = 0; i < 4; i++) { const x = -1.35 + i * 0.6; dark.push(box(0.42, 0.3, 0.012, x, 0.9, s * 0.456)); for (let j = 0; j < 9; j++) alu.push(box(0.4, 0.012, 0.022, x, 0.775 + j * 0.031, s * 0.462, 0.003)); }
      glass.push(pane(0.24, 0.24, 1.32, 0.99, s, 99 + s)); frame(alu, 1.32, 0.99, 0.24, 0.24, s);
      for (let i = 0; i <= 33; i++) alu.push(ball(0.0095, -1.86 + i * 0.11, 0.43, s * 0.458));
      steel.push(cyl(0.008, 0.62, 1.04, 0.76, s * 0.482, "y", 8), cyl(0.008, 0.62, 1.14, 0.76, s * 0.482, "y", 8));
    }
    for (const s of [-1, 1]) { steel.push(cyl(0.07, 0.05, 2.02, 0.6, s * 0.27, "x")); lamp.push(cyl(0.048, 0.03, 2.045, 0.6, s * 0.27, "x")); red.push(cyl(0.025, 0.02, -1.96, 0.6, s * 0.3, "x", 12));
      steel.push(cyl(0.035, 0.12, 2.04, 0.36, s * 0.3, "x", 14), cyl(0.068, 0.018, 2.11, 0.36, s * 0.3, "x", 20)); }
    lamp.push(cyl(0.03, 0.03, 1.6, 1.265, 0, "x", 12));
    dark.push(prism([[1.66, 0.34], [2.06, 0.34], [2.12, 0.1], [1.8, 0.1]], 0.78, 0.02), box(3.5, 0.08, 0.72, -0.1, 0.32, 0));
    for (const x of [-1.2, 1.15]) bogie(dark, steel, x);
    dark.push(box(1.1, 0.18, 0.55, -0.05, 0.23, 0, 0.03));
    add(g, mats, { paint, cream, alu, steel, dark, glass, lamp, red });
    return g;
  }
  const add = (g, mats, parts) => { for (const [k, list] of Object.entries(parts)) { if (!list.length) continue; const m = new T.Mesh(merge(list), mats[k]); m.frustumCulled = false; g.add(m); } };

  function build(scene, Shade) {
    const mats = {
      paint: Shade.solid("#7a1420", { rough: 0.14, coat: 0.07 }), cream: Shade.solid("#d9c08c", { rough: 0.3, coat: 0.05 }),
      alu: Shade.solid("#a9abb0", { rough: 0.32, metal: 0.85 }), steel: Shade.solid("#c9ccd2", { rough: 0.22, metal: 0.95 }), dark: Shade.solid("#1b1c20", { rough: 0.45 }),
      glass: Shade.windows(), lamp: Shade.lamp(16, 11.5, 6), red: Shade.lamp(5, 0.15, 0.05),
    };
    const cars = [loco(mats), ...Array.from({ length: CARS - 1 }, (_, i) => sleeper(mats, i + 1))];
    const ends = cars.map((c) => { c.matrixAutoUpdate = false; scene.add(c); return [new T.Vector3(), new T.Vector3()]; });
    // bellows: ribbed sleeves stretched between two cars
    const ribs = merge(Array.from({ length: 7 }, (_, i) => box(0.022, 0.72 - (i % 2) * 0.07, 0.62 - (i % 2) * 0.07, (i - 3) / 7, 0, 0, 0.008)).concat(box(1, 0.5, 0.42, 0, 0, 0)));
    const bellows = Array.from({ length: CARS - 1 }, () => { const m = new T.Mesh(ribs, mats.dark); m.matrixAutoUpdate = false; m.frustumCulled = false; scene.add(m); return m; });
    const a = new T.Vector3(), b = new T.Vector3(), x = new T.Vector3(), y = new T.Vector3(), z = new T.Vector3(), c = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
    const basis = (m, dir, at) => { x.copy(dir).normalize(); z.crossVectors(x, UP).normalize(); y.crossVectors(z, x); m.makeBasis(x, y, z); m.setPosition(at); };
    const offs = [0]; for (let i = 1; i < CARS; i++) offs[i] = offs[i - 1] + (i === 1 ? LOCO : CAR) / 2 + GAP + CAR / 2;
    const head = new T.Vector3(), headDir = new T.Vector3();
    /* head: arc length of the middle of the locomotive. */
    function place(s, U, lit) {
      cars.forEach((car, i) => {
        const mid = s - offs[i], half = i ? 1.3 : 1.18;
        W.at(mid + half, a); W.at(mid - half, b);
        c.addVectors(a, b).multiplyScalar(0.5); headDir.subVectors(a, b).normalize(); basis(car.matrix, headDir, c); car.matrixWorldNeedsUpdate = true;
        const len = i ? CAR : LOCO;
        ends[i][0].copy(c).addScaledVector(headDir, len / 2); ends[i][1].copy(c).addScaledVector(headDir, -len / 2);
        U.uCarP.value[i].set(c.x, c.y, c.z, len / 2); U.uCarD.value[i].set(headDir.x, headDir.y, headDir.z, i ? lit : lit * 0.12);
        if (!i) { head.copy(c).addScaledVector(headDir, 2.12); head.y += 0.62; U.uHeadP.value.copy(head); U.uHeadD.value.copy(headDir).setY(headDir.y - 0.09).normalize(); }
      });
      bellows.forEach((m, i) => { a.copy(ends[i][1]); b.copy(ends[i + 1][0]); headDir.subVectors(a, b); const l = headDir.length(); c.addVectors(a, b).multiplyScalar(0.5); c.y += 0.72;
        basis(m.matrix, headDir, c); m.matrix.scale(x.set(l + 0.03, 1, 1)); m.matrixWorldNeedsUpdate = true; });
      U.uCars.value = CARS;
    }
    return { place, offs, mats, cars };
  }
  return { build, CARS };
})();
