/* world.js: the bed. One height function for the duvet, the line the train follows on it, the pillow and its tunnel, the rails.
   Everything is computed here; no model, no picture. Units: a carriage is 4 long. x: the way of the train, y: up, z: to the viewer. */
window.World = (() => {
  const T = window.THREE;
  const X0 = -56, X1 = 56, Z0 = -48, Z1 = 32, NX = 2800, NZ = 2000, P = 7;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k;
  const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
  const hash = (i, j) => { let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    return mix(mix(hash(i, j), hash(i + 1, j), u), mix(hash(i, j + 1), hash(i + 1, j + 1), u), v) * 2 - 1; };

  /* ---------- the line: it winds before the pillow, runs straight under and after it */
  const pathZ = (x) => (x >= 1 ? 0 : 6.2 * Math.sin((x - 1) * 0.135) * smooth(1, -12, x));
  const seam = (x, z) => { // the quilting: distance to the nearest seam in each direction, seams wander a little
    const a = x + 3.5 + 0.55 * noise(x * 0.09 + 7, z * 0.13), b = z + 0.55 * noise(x * 0.12, z * 0.09 + 3) * smooth(0.5, 3.5, Math.abs(z));
    return [a - Math.round(a / P) * P, b - Math.round(b / P) * P];
  };
  function cloth(x, z) {
    let h = 1.25 * noise(x * 0.075 + 11, z * 0.095 + 5) + 0.55 * noise(x * 0.17 + z * 0.06, z * 0.2 - x * 0.05 + 9);
    // long folds: a rounded back and a tighter side, as a heavy cloth that was pushed
    const fold = (cx, cz, ang, amp, w, len) => { const c = Math.cos(ang), s = Math.sin(ang), dx = x - cx, dz = z - cz, al = dx * c + dz * s;
      const ac = -dx * s + dz * c + 1.1 * noise(al * 0.16 + cx, cz), e = Math.exp(-Math.pow(al / len, 4));
      return e * amp * Math.exp(-Math.pow(Math.abs(ac) / (ac > 0 ? w : w * 0.55), 1.7)); };
    h += fold(-17, -10, 0.45, 2.6, 2.6, 13) + fold(-33, 9, -0.6, 2.2, 2.4, 11) + fold(-4, 12, 0.15, 1.7, 2.0, 12) + fold(-9, -19, -0.3, 3.0, 3.2, 15)
      + fold(27, -12, 0.3, 2.4, 2.7, 14) + fold(38, 13, -0.2, 1.8, 2.2, 13) + fold(10, -27, 0.1, 3.4, 4, 24) + fold(-30, -27, 0.55, 3.0, 3.5, 17) + fold(40, -28, -0.45, 3.2, 3.6, 17)
      + fold(-20, 3.5, 1.15, 1.2, 1.1, 4) + fold(33, 5.5, 0.75, 0.9, 0.9, 4.5) + fold(-41, -6, -1.1, 1.6, 1.4, 6);
    const [du, dv] = seam(x, z), su = Math.abs(Math.sin((Math.PI * du) / P)), sv = Math.abs(Math.sin((Math.PI * dv) / P));
    h += 1.15 * Math.pow(su * sv + 1e-5, 0.34) * (0.85 + 0.3 * noise(x * 0.11 + 31, z * 0.11));
    // gathers where the thread pulls the cloth in, and the small creases of washed cotton
    const g = (d, along) => Math.exp(-Math.abs(d) / 0.62) * smooth(0.02, 0.3, Math.abs(d)) * (noise(along * 2.1, d * 0.55) + 0.5 * noise(along * 4.7, d * 1.2));
    h += 0.085 * (g(du, z) + g(dv, x));
    h -= 0.07 * (Math.exp(-du * du / 0.012) + Math.exp(-dv * dv / 0.012));
    const q = 1 - Math.abs(noise(x * 0.62 + z * 0.21, z * 0.33 - x * 0.1));
    h += 0.11 * q * q * q * smooth(-0.1, 0.7, noise(x * 0.21 + 50, z * 0.21)) + 0.018 * noise(x * 1.9, z * 1.7);
    return h;
  }
  // the bed of the rails: the cloth averaged along the line, so that the train does not shake
  const RS = 0.25, ride = new Float32Array(Math.round((X1 - X0) / RS) + 1);
  { const raw = ride.map((_, i) => { const x = X0 + i * RS; return cloth(x, pathZ(x)); });
    for (let i = 0; i < ride.length; i++) { let s = 0, w = 0; for (let k = -22; k <= 22; k++) { const e = Math.exp(-k * k / 150); s += e * raw[clamp(i + k, 0, ride.length - 1)]; w += e; } ride[i] = 0.6 + (s / w - 0.6) * 0.42 + 0.22; } }
  const rideY = (x) => { const f = clamp((x - X0) / RS, 0, ride.length - 1.001), i = Math.floor(f); return mix(ride[i], ride[i + 1], f - i); };
  const slope = (x) => (pathZ(x + 0.05) - pathZ(x - 0.05)) / 0.1;
  const away = (x, z) => Math.abs(z - pathZ(x)) / Math.hypot(1, slope(x));
  function height(x, z) { // the train's own weight presses its way into the duvet
    const k = 1 - smooth(0.62, 3.6, away(x, z)), c = cloth(x, z);
    return k > 0 ? mix(c, rideY(x) - 0.1 + 0.012 * noise(x * 5, z * 5), k) : c;
  }

  /* arc length of the line: s -> x */
  const AS = 0.1, arc = [0];
  for (let x = X0 + AS; x <= X1 + 1e-6; x += AS) arc.push(arc[arc.length - 1] + Math.hypot(AS, pathZ(x) - pathZ(x - AS), rideY(x) - rideY(x - AS)));
  const sOf = (x) => { const f = clamp((x - X0) / AS, 0, arc.length - 1.001), i = Math.floor(f); return mix(arc[i], arc[i + 1], f - i); };
  const at = (s, out = new T.Vector3()) => { let a = 0, b = arc.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (arc[m] < s) a = m; else b = m; }
    const x = X0 + (a + clamp((s - arc[a]) / (arc[b] - arc[a] || 1))) * AS; return out.set(x, rideY(x), pathZ(x)); };

  /* ---------- the pillow: a top and an underside; the underside arches over the line */
  const PX = 10, HX = 7, HZ = 12.5;
  function pillow(x, z) { // → [underside, top] or null
    let u = (x - PX) / HX, v = z / HZ;
    if (Math.abs(u) > 1.0001 || Math.abs(v) > 1.0001) return null;
    u = clamp(u, -1, 1); v = clamp(v, -1, 1);
    const g = height(x, z), d = Math.abs(z), arch = d < 1.9 ? rideY(x) + 2.35 * Math.pow(Math.max(0, 1 - Math.pow(d / 1.9, 2.6)), 0.55) : -9;
    const low = Math.max(g - 0.05, arch);
    const body = Math.pow(Math.max(0, (1 - Math.pow(Math.abs(u), 3.2)) * (1 - Math.pow(Math.abs(v), 3.6))), 0.5);
    const crease = 0.22 * noise(x * 0.45 + 3, z * 0.38) + 0.1 * noise(x * 1.2, z * 1.1) * (1 - body * 0.6)
      + 0.2 * Math.pow(1 - Math.abs(noise((x + z) * 0.33, (x - z) * 0.12)), 3) * (1 - body * 0.75);
    const thick = 4.1 * body * (1 - 0.07 * Math.exp(-(u * u + v * v) * 5)) + crease * Math.min(1, body * 3);
    const lip = 0.75 * Math.sqrt(clamp((1 - Math.abs(u)) * 7)) * Math.sqrt(clamp((1 - Math.abs(v)) * 7));
    let top = Math.max(g - 0.05 + thick, low + lip);
    return [low, Math.max(top, low)];
  }

  function textures() {
    const h = new Float32Array(NX * NZ), dx = (X1 - X0) / (NX - 1), dz = (Z1 - Z0) / (NZ - 1);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) h[j * NX + i] = height(X0 + i * dx, Z0 + j * dz);
    const data = new Uint16Array(NX * NZ * 4), half = T.DataUtils.toHalfFloat, n = new T.Vector3();
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const k = j * NX + i, a = h[j * NX + Math.max(0, i - 1)], b = h[j * NX + Math.min(NX - 1, i + 1)], c = h[Math.max(0, j - 1) * NX + i], d = h[Math.min(NZ - 1, j + 1) * NX + i];
      n.set((a - b) / (2 * dx), 1, (c - d) / (2 * dz)).normalize();
      data[k * 4] = half(n.x); data[k * 4 + 1] = half(n.y); data[k * 4 + 2] = half(n.z); data[k * 4 + 3] = half(h[k]);
    }
    const tex = (d, w, hh, fmt) => { const t = new T.DataTexture(d, w, hh, fmt, T.HalfFloatType); t.magFilter = t.minFilter = T.LinearFilter; t.needsUpdate = true; return t; };
    const PW = 448, PH = 768, pd = new Uint16Array(PW * PH * 4);
    for (let j = 0; j < PH; j++) for (let i = 0; i < PW; i++) { const p = pillow(PX - HX + (i / (PW - 1)) * 2 * HX, -HZ + (j / (PH - 1)) * 2 * HZ), k = (j * PW + i) * 4; pd[k] = half(p[0]); pd[k + 1] = half(p[1]); }
    return { height: tex(data, NX, NZ, T.RGBAFormat), pillow: tex(pd, PW, PH, T.RGBAFormat) };
  }

  const grid = (nu, nv, point) => { // a surface from point(u, v) → [x, y, z]
    const pos = new Float32Array((nu + 1) * (nv + 1) * 3), idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pos.set(point(i / nu, j / nv), (j * (nu + 1) + i) * 3);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g;
  };

  function build(scene, mats) {
    const tx = textures();
    const TX = 14, TZ = 10, wx = (X1 - X0) / TX, wz = (Z1 - Z0) / TZ;
    for (let j = 0; j < TZ; j++) for (let i = 0; i < TX; i++)
      scene.add(new T.Mesh(grid(80, 80, (u, v) => { const x = X0 + (i + u) * wx, z = Z0 + (j + v) * wz; return [x, height(x, z), z]; }), mats.cloth));
    // the pillow, finer towards its edges
    const edge = (k) => Math.sin((k * 2 - 1) * Math.PI / 2);
    const side = (top) => grid(260, 420, (u, v) => { const a = edge(u), b = edge(v), x = PX + a * HX, z = b * HZ, p = pillow(x, z); return [x, p[top ? 1 : 0], z]; });
    for (const top of [1, 0]) { const g = side(top); if (!top) g.index.array.reverse(); g.computeVertexNormals(); const m = new T.Mesh(g, mats.pillow); m.frustumCulled = false; scene.add(m); }
    // the piping round the pillow: it draws the mouth of the tunnel
    const rim = [];
    for (let e = 0; e < 4; e++) for (let k = 0; k < 160; k++) {
      const q = edge(k / 160), [a, b] = [[q, 1], [1, -q], [-q, -1], [-1, q]][e], x = PX + a * HX, z = b * HZ, p = pillow(x, z);
      rim.push(new T.Vector3(x, (p[0] + p[1]) / 2 + 0.04, z));
    }
    const pipe = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(rim, true, "centripetal"), 1600, 0.11, 10, true), mats.piping);
    pipe.frustumCulled = false; scene.add(pipe);

    // rails and sleepers, a model track laid on the cloth
    const total = arc[arc.length - 1], p = new T.Vector3(), q = new T.Vector3();
    const frame = (s) => { at(s, p); at(s + 0.05, q); const t = q.clone().sub(p).normalize(), r = new T.Vector3(-t.z, 0, t.x).normalize(); return { p: p.clone(), t, r }; };
    const profile = [[-0.035, -0.07], [-0.035, -0.05], [-0.01, -0.04], [-0.01, -0.018], [-0.024, -0.012], [-0.024, 0], [0.024, 0], [0.024, -0.012], [0.01, -0.018], [0.01, -0.04], [0.035, -0.05], [0.035, -0.07]];
    const N = 1400;
    for (const off of [-0.27, 0.27]) for (let e = 0; e < profile.length - 1; e++) {
      const g = grid(N, 1, (u, v) => { const f = frame(u * (total - 0.2)), c = profile[e + v]; return [f.p.x + f.r.x * (off + c[0]), f.p.y + c[1], f.p.z + f.r.z * (off + c[0])]; });
      g.computeVertexNormals(); const m = new T.Mesh(g, mats.rail); m.frustumCulled = false; scene.add(m);
    }
    const n = Math.floor(total / 0.34), sl = new T.InstancedMesh(new T.BoxGeometry(0.12, 0.06, 0.92), mats.wood, n), m4 = new T.Matrix4(), qu = new T.Quaternion(), one = new T.Vector3(1, 1, 1);
    for (let i = 0; i < n; i++) { const f = frame(i * 0.34); qu.setFromRotationMatrix(new T.Matrix4().makeBasis(f.t, new T.Vector3().crossVectors(f.r, f.t).normalize(), f.r));
      m4.compose(f.p.setY(f.p.y - 0.09), qu, one); sl.setMatrixAt(i, m4); }
    sl.frustumCulled = false; scene.add(sl);
    return tx;
  }

  return { build, at, sOf, rideY, pathZ, height, pillow, X0, X1, Z0, Z1, P, PX, HX, HZ };
})();
