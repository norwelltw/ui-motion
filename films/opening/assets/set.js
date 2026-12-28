/* set.js: what stands on the set. Letters cut in the round, their dots as balls, the caret, the rods of the music, the crowd. */
window.Stage = (() => {
  const T = window.THREE, S = window.SCORE, K = window.Shade, L = window.LETTERS, { T: TM, W, R } = S;
  const DEPTH = 0.2, BEV = 0.028; // in em
  /* ---------- a glyph as a solid with a rounded edge, standing on y = 0, centred on z = 0, one unit an em */
  const solid = {};
  function glyph(c) {
    if (solid[c]) return solid[c];
    const loops = L.g[c].p.map((k) => { const p = new T.Path(); for (const s of k) s[0] === "M" ? p.moveTo(s[1], s[2]) : s[0] === "L" ? p.lineTo(s[1], s[2]) : s[0] === "Q" ? p.quadraticCurveTo(s[1], s[2], s[3], s[4]) : p.bezierCurveTo(...s.slice(1)); return p; });
    const info = loops.map((p) => { const pts = p.getPoints(8); return { p, pts, a: T.ShapeUtils.area(pts) }; });
    if (!info.length) return (solid[c] = null);
    const sign = Math.sign(info.reduce((m, o) => (Math.abs(o.a) > Math.abs(m.a) ? o : m)).a);
    const shapes = info.filter((o) => Math.sign(o.a) === sign).map((o) => { const s = new T.Shape(); s.curves = o.p.curves; return { s, o }; });
    const inside = (q, pts) => { let r = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if (pts[i].y > q.y !== pts[j].y > q.y && q.x < ((pts[j].x - pts[i].x) * (q.y - pts[i].y)) / (pts[j].y - pts[i].y) + pts[i].x) r = !r; return r; };
    for (const h of info) if (Math.sign(h.a) !== sign) (shapes.find((k) => inside(h.pts[0], k.o.pts)) || shapes[0]).s.holes.push(h.p);
    const g = new T.ExtrudeGeometry(shapes.map((k) => k.s), { depth: DEPTH - 2 * BEV, bevelEnabled: true, bevelThickness: BEV, bevelSize: BEV * 0.8, bevelOffset: -BEV * 0.8, bevelSegments: 5, curveSegments: 10 });
    g.translate(0, 0, -(DEPTH - 2 * BEV) / 2); 
    return (solid[c] = round(g));
  }
  // smooth the walls and the bevel, keep the face flat: normals averaged over neighbours under 40 degrees
  function round(g) {
    const p = g.attributes.position, n = p.count, map = new Map(), fn = new Float32Array(n * 3), a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
    for (let i = 0; i < n; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c); const area = b.length(); if (area > 0) b.divideScalar(area);
      for (let k = 0; k < 3; k++) { fn.set([b.x, b.y, b.z], (i + k) * 3); const key = `${Math.round(p.getX(i + k) * 2e4)},${Math.round(p.getY(i + k) * 2e4)},${Math.round(p.getZ(i + k) * 2e4)}`; (map.get(key) || map.set(key, []).get(key)).push([i + k, area]); }
    }
    const out = new Float32Array(n * 3), cos = Math.cos(0.72);
    for (const l of map.values()) for (const [i] of l) { let x = 0, y = 0, z = 0; const u = fn[i * 3], v = fn[i * 3 + 1], w = fn[i * 3 + 2];
      const cap = l.some(([j]) => Math.abs(fn[j * 3 + 2]) > 0.9999 && fn[j * 3 + 2] * w > cos); if (cap) { out.set([0, 0, Math.sign(w)], i * 3); continue; } // the face stays one flat plane
      for (const [j, ar] of l) { const d = u * fn[j * 3] + v * fn[j * 3 + 1] + w * fn[j * 3 + 2]; if (d > cos) { const k = Math.sqrt(ar); x += fn[j * 3] * k; y += fn[j * 3 + 1] * k; z += fn[j * 3 + 2] * k; } }
      const m = Math.hypot(x, y, z) || 1; out.set([x / m, y / m, z / m], i * 3); }
    g.setAttribute("normal", new T.BufferAttribute(out, 3)); g.deleteAttribute("uv"); return g;
  }
  const ball = new T.SphereGeometry(1, 64, 40), bead = new T.IcosahedronGeometry(1, 4);
  const INKS = { ink: K.lacquer(K.PAINT.ink), matte: K.lacquer(K.PAINT.ink, { rough: 0.3, coat: 0.35 }), cream: K.lacquer(K.PAINT.cream, { rough: 0.08 }), cobalt: K.lacquer(K.PAINT.cobalt) };
  const scene = new T.Scene(), letters = [], glass = [];
  // the outline of a glyph as a bent tube, a little inside the edge (d, in em); r = its radius
  const tubes = {};
  function outline(c, d, r) {
    const id = c + d + r; if (tubes[id]) return tubes[id]; const list = [];
    const loops = L.g[c].p.map((k) => { const p = new T.Path(); for (const s of k) s[0] === "M" ? p.moveTo(s[1], s[2]) : s[0] === "L" ? p.lineTo(s[1], s[2]) : s[0] === "Q" ? p.quadraticCurveTo(s[1], s[2], s[3], s[4]) : p.bezierCurveTo(...s.slice(1)); p.closePath(); return p; });
    const area = loops.map((p) => T.ShapeUtils.area(p.getPoints(8))), sign = Math.sign(area.reduce((m, a) => (Math.abs(a) > Math.abs(m) ? a : m), 0));
    loops.forEach((p) => { const n = Math.max(24, Math.round(p.getLength() / 0.018)); let q = p.getSpacedPoints(n).slice(0, n);
      q = q.map((o, i) => { const a = q[(i + n - 1) % n], b = q[(i + 1) % n], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return new T.Vector2(o.x - (sign * d * (b.y - a.y)) / l, o.y + (sign * d * (b.x - a.x)) / l); });
      for (let k = 0; k < (d ? 6 : 2); k++) q = q.map((o, i) => { const a = q[(i + n - 1) % n], b = q[(i + 1) % n]; return new T.Vector2(o.x * 0.5 + (a.x + b.x) * 0.25, o.y * 0.5 + (a.y + b.y) * 0.25); });
      list.push(new T.TubeGeometry(new T.CatmullRomCurve3(q.map((o) => new T.Vector3(o.x, o.y, 0)), true), n * 2, r, 10, true)); });
    return (tubes[id] = list); }
  const puff = {}, puffed = (c) => { if (!puff[c]) { const d = window.PUFFS[c], g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(d.v, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(d.n, 3)); g.setIndex(d.i); puff[c] = g; } return puff[c]; };
  const TINTS = [[0.93, 0.05, 0.03], [0.03, 0.13, 0.95], [1.0, 0.56, 0.02], [0.02, 0.60, 0.22], [1.0, 0.20, 0.46], [0.03, 0.13, 0.95], [1.0, 0.56, 0.02], [0.93, 0.05, 0.03]];
  const NEON = K.tube("#FF2E63"), VINYL = K.lacquer("#FFC21F", { rough: 0.10 }), SEAM = K.lacquer("#FFF3DC", { rough: 0.12 });
  /* ---------- the paper: a floor that curves up into a wall, one strip for the whole film */
  (() => {
    const Z0 = 40, Z1 = -15, r = 9, top = 46, prof = [[Z0, 0], [Z1, 0]]; for (let i = 1; i <= 24; i++) { const a = (i / 24) * Math.PI / 2; prof.push([Z1 - r * Math.sin(a), r * (1 - Math.cos(a))]); } prof.push([Z1 - r, top]);
    const X = [-90, 300], pos = [], nor = [], idx = [];
    prof.forEach(([z, y], i) => { const a = prof[Math.max(0, i - 1)], b = prof[Math.min(prof.length - 1, i + 1)]; let nz = b[1] - a[1], ny = -(b[0] - a[0]); if (i <= 1) { nz = 0; ny = 1; } const m = Math.hypot(nz, ny); X.forEach((x) => { pos.push(x, y, z); nor.push(0, ny / m, nz / m); }); });
    for (let i = 0; i < prof.length - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    K.ground.side = T.DoubleSide; const m = new T.Mesh(g, K.ground); m.frustumCulled = false; m.name = "ground"; scene.add(m);
  })();
  const paper = K.make(`varying vec3 vP, vN, vTint; void main() { vec3 n = normalize(vN), v = normalize(cameraPosition - vP); gl_FragColor = vec4(shade(vP, n, n, v, zone(vec2(vP.x, 0.)), .5, .16, 0.), 1.); }`);
  const block = (w, h, d, r = 0.06) => new T.RoundedBoxGeometry ? new T.RoundedBoxGeometry(w, h, d, 3, r) : new T.BoxGeometry(w, h, d);
  const step = new T.Mesh(new T.BoxGeometry(27, W.a.y, 4.4), paper); step.position.set(0, W.a.y / 2, W.a.z - 0.9); scene.add(step);

  /* ---------- the words */
  function word(w, mat, { dots = true } = {}) {
    w.g.forEach((o, i) => {
      const box = new T.Group(), geo = glyph(o.c), inner = new T.Group(); box.add(inner); inner.scale.setScalar(o.s); inner.position.set(-o.w / 2, 0, 0); box.position.set(o.x + o.w / 2, o.y, o.z);
      const m0 = mat; if (w === W.music) mat = K.lacquer(K.PAINT.cobalt);
      const kind = w.kind, blown = kind === "float" || kind === "glass"; if (kind === "glass") { mat = K.crystal(TINTS[i % TINTS.length]); mat.uniforms.uTop.value = o.s * (geo ? 0.86 : 0.3); }
      if (geo) inner.add(new T.Mesh(blown ? puffed(o.c) : geo, mat));
      if (kind === "neon") { if (geo) for (const t of outline(o.c, 0.040, 0.0125)) { const m = new T.Mesh(t, NEON); m.position.z = DEPTH / 2 + 0.030; inner.add(m); } for (const d of L.g[o.c].d) { const m = new T.Mesh(new T.TorusGeometry(d[2] * 0.66, 0.0125, 10, 60), NEON); m.position.set(d[0], d[1], DEPTH / 2 + 0.045); inner.add(m); } }
      if (kind === "float" && geo) for (const t of outline(o.c, 0, 0.0085)) inner.add(new T.Mesh(t, SEAM));
      if (dots) for (const d of L.g[o.c].d) { const hero = w === W.b && i === w.g.length - 1; if (hero) continue; const m = new T.Mesh(ball, mat); m.position.set(d[0], d[1], 0); m.scale.setScalar(d[2]); inner.add(m); }
      if (kind === "glass") { const g = { mat, tint: K.stained(TINTS[i % TINTS.length]), list: inner.children.slice(), u: 0 }; g.list.forEach((m) => m.layers.set(1)); glass.push(g); }
      let rod = null; if (w.rods) { rod = new T.Mesh(new T.CylinderGeometry(0.09, 0.09, 1, 20), K.lacquer(K.PAINT.cream, { rough: 0.1 })); scene.add(rod); }
      scene.add(box); letters.push({ o, w, i, box, inner, rod, mat }); mat = m0;
    });
  }
  word(W.a, INKS.ink); word(W.b, INKS.ink); word(W.glass, INKS.ink); word(W.night, INKS.ink); word(W.water, VINYL); word(W.music, INKS.cobalt); word(W.more, INKS.ink); word(W.stop, INKS.ink); word(W.tidy, INKS.ink); word(W.l1, INKS.matte); word(W.l2, INKS.matte);
  const caret = new T.Mesh(block(0.42, 1, 0.42), K.lacquer(K.PAINT.red, { rough: 0.06 })); scene.add(caret);
  const hero = new T.Mesh(ball, K.marble); hero.scale.setScalar(R); hero.name = "hero"; scene.add(hero);

  /* ---------- drops thrown by each touch on the water */
  const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const PER = 34, drops = new T.InstancedMesh(new T.IcosahedronGeometry(1, 3), K.lacquer("#DDEBFF", { rough: 0.02, coat: 1.6, glow: 0.10 }), PER * S.SKIPS.length); drops.frustumCulled = false; scene.add(drops);
  const M = new T.Matrix4(), Q = new T.Quaternion(), P3 = new T.Vector3(), S3 = new T.Vector3();
  const beads = { mesh: null, n: 0, frames: 0, data: null, t0: 0 };

  const KEYS = ["#FFC21F", K.PAINT.red, K.PAINT.cream, K.PAINT.green].map(K.col), COBALT = K.col(K.PAINT.cobalt);
  const hits = new Map(S.HITS.map((h) => [h.g, h.t]));
  let last = null, turn = new T.Quaternion(), turnT = -1;
  const TURN = (() => { // how the marble has rolled at each 1/240 s
    const list = []; const q = new T.Quaternion(), d = new T.Quaternion(), ax = new T.Vector3(); let p = S.marble(0);
    for (let i = 0; i <= (TM.end + 0.2) * 240; i++) { const n = S.marble(i / 240), dx = n[0] - p[0], dz = n[2] - p[2], l = Math.hypot(dx, dz); if (l > 1e-6) { ax.set(dz / l, 0, -dx / l); d.setFromAxisAngle(ax, l / R); q.premultiply(d); } list.push(q.clone()); p = n; }
    return list; })();

  const swell = (x, t) => { let h = 0; S.SKIPS.forEach((s, j) => { const a = t - s.t; if (a <= 0) return; const d = Math.hypot(x - s.x, 2), c = 3.6 * a, w = 0.9 + 0.45 * a; h += [0.34, 0.30, 0.24, 0.2][j] * Math.sin((d - c) * 2.6) * Math.exp(-(((d - c) / w) ** 2)) * Math.exp(-0.8 * a); }); return h; };
  function pose(t) {
    glass.forEach((g, i) => { g.u = S.seg(t, TM.glass + 0.07 * Math.abs(i - 3.2), TM.glass + 0.07 * Math.abs(i - 3.2) + 0.55); g.mat.uniforms.uG.value = g.u; g.tint.uniforms.uG.value = S.smooth(S.seg(g.u, 0.35, 1)); });
    VINYL.uniforms.uM.value.w = 0.24;
    NEON.uniforms.uOn.value = S.light(t).neon;
    for (const k of letters) {
      const { o, w, box, inner } = k, a = t - o.t + (w === W.l1 && k.i === w.g.length - 1 ? 1.45 : 0), up = w.air ? S.spring(a, 2.6, 9) : S.spring(a, 2.4, 15);
      let y = 0, gone = 1;
      if (w === W.more || w === W.stop || w === W.tidy) { const at = w === W.stop ? 22.36 + (w.g.length - 1 - k.i) * 0.06 : TM.tidy + (w === W.more ? 0.1 + k.i * 0.03 : 0.62 + k.i * 0.035); gone = 1 - S.smoother(S.seg(t, at, at + (w === W.stop ? 0.06 : 0.36))); }
      const on = a > 0 && (gone > 0.001 || (w === W.tidy && k.i === w.g.length - 1)); box.visible = on; if (k.rod) k.rod.visible = on; if (!on) continue;
      if (w.air) { const s = 0.7 + 0.3 * up, f = w === W.tidy ? 1 - gone : 0; box.scale.setScalar(s); box.position.y = o.y + (1 - s) * 1.6 - 6.5 * f * f; box.rotation.y = (1 - up) * 0.7; box.rotation.z = -0.35 * f * (k.i % 2 ? 1 : -1); } // typed at nearly full size; put away, they drop through the floor
      else { const H = o.s * 1.0 + o.y; y = -(1 - up * gone) * H; box.scale.set(1 + 0.10 * (1 - up), 1 + 0.12 * (up - 1), 1); box.position.y = o.y + y;
        if (hits.has(o)) { const u = t - hits.get(o), q = k.mat.uniforms; q.uCol.value.copy(u > 0 ? KEYS[k.i % KEYS.length] : COBALT); q.uM.value.w = u > 0 ? 0.42 * Math.exp(-6 * u) + (k.i % KEYS.length === 2 ? 0.13 : 0.02) : 0; }
        if (w === W.music) S.HITS.forEach((h, j) => { const far = Math.abs(j - k.i), u = t - h.t - far * 0.05; if (u > 0 && far < 4) box.position.y -= [0.62, 0.30, 0.15, 0.07][far] * Math.exp(-5.5 * u) * Math.sin(Math.min(u * 24, Math.PI) + Math.max(0, u * 24 - Math.PI) * 0.75); }); // the key goes down, its neighbours follow
        if (w === W.water) { const x = o.x + o.w / 2, h = swell(x, t); box.position.y += h + 0.05 * Math.sin(t * 2.1 + k.i * 0.9); box.rotation.z = -0.9 * (swell(x + 0.3, t) - swell(x - 0.3, t)) + 0.030 * Math.sin(t * 1.7 + k.i * 1.3); box.rotation.x = 0.05 * Math.sin(t * 1.9 + k.i * 0.7) + 0.35 * h; }
        if (w === W.b || w === W.a) { const u = t - TM.stop; if (u > 0) box.rotation.z = -0.02 * Math.exp(-5 * u) * Math.sin(u * 30) * (k.i / 4); } }
      if (w === W.l1 && k.i === w.g.length - 1) { // the full stop that was missing: it rolls in from the left, between the two lines
        const u = S.seg(t, TM.late - 1.45, TM.late), d = 1 - Math.pow(1 - u, 1.7), b = Math.max(0, t - TM.late); box.scale.setScalar(1); box.position.set(S.mix(S.CX - 21, o.x + o.w / 2, d), o.y + 0.10 * Math.exp(-9 * b) * Math.abs(Math.sin(b * 16)), S.mix(12.3, o.z, S.smoother(S.seg(d, 0.72, 1)))); }
      if (w === W.tidy && k.i === w.g.length - 1 && t > TM.tidy + 0.12) { // the full stop of the last order goes home first: it dots the i
        const d = L.g["."].d[0], v = S.seg(t, TM.tidy + 0.12, TM.idot), u = S.smoother(v), s = S.mix(1, R / (d[2] * o.s), u), b = Math.max(0, t - TM.idot), [ex, ey, ez] = S.iDot, px = S.mix(o.x + d[0] * o.s, ex, u), py = S.mix(o.y + d[1] * o.s, ey, u) + 3.0 * Math.sin(Math.PI * u) + 0.30 * Math.exp(-6 * b) * Math.abs(Math.sin(b * 11)) + S.jump(ex, ey, t), pz = S.mix(o.z, ez, u);
        box.visible = true; box.rotation.set(0, 0, 0); box.scale.setScalar(s); box.position.set(px - (d[0] * o.s - o.w / 2) * s, py - d[1] * o.s * s, pz); }
      if (k.rod) { const h = box.position.y + 0.3; k.rod.visible = h > 0; k.rod.scale.set(1, Math.max(0.01, h), 1); k.rod.position.set(o.x + o.w / 2, h / 2, o.z); }
      if (w === W.more && t > TM.kick) { const u = S.out(S.seg(t, TM.kick, TM.freeze - 0.02), 2.6), n = w.g.length, dr = 0; const e = [[-30, 21], [-40, 8], [-34, 1.5], [5, 28], [42, 2.0], [46, 13], [27, 28]][k.i % 7], fall = 1 - gone;
        box.position.x = S.mix(o.x + o.w / 2, S.CX + e[0], u); box.position.y = S.mix(o.y, e[1], u) - fall * 6 + dr; box.position.z = -7.5 * u; box.scale.setScalar(Math.max(0.001, gone)); box.rotation.set((rnd(k.i + 9) - 0.5) * 2.2 * u, (rnd(k.i + 4) - 0.5) * 2.4 * u, (rnd(k.i + 2) - 0.5) * 2.6 * u + dr); } else if (w === W.more) { box.position.x = o.x + o.w / 2; box.position.z = o.z; box.rotation.set(0, 0, 0); }
    }
    const c = S.caret(t), wait = W.l2.g[W.l2.g.length - 1].t + 0.45, blink = t > wait && t < TM.end - 0.36 ? (Math.floor((t - wait) / 0.3) % 2 ? 1 : 0) : 1; // the last line is typed: it waits for the next order
    caret.visible = blink > 0; caret.material.uniforms.uM.value.w = 0.85 * S.light(t).night;
    const sm = S.seg(c.h, 2.0, 1.0); c.lean += 0.13 * sm; // small lines, low on the picture: a thicker caret, straightened against the perspective
    const h = c.h * 0.98; caret.scale.set(c.h / 4 * (1.05 + 0.6 * sm), h, c.h / 4 * 1.05); caret.position.set(c.x + Math.sin(-c.lean) * h / 2, c.y + 0.02 + Math.cos(c.lean) * h / 2, c.z); caret.rotation.z = c.lean;
    // the marble rolls; it lands on the i showing its best side
    const m = S.marble(t); hero.position.set(...m); const at = (x) => TURN[Math.min(TURN.length - 1, Math.max(0, Math.round(x * 240)))]; const q = t < TM.dot - 0.5 ? at(t) : at(TM.dot - 0.5).clone().slerp(new T.Quaternion().setFromEuler(new T.Euler(-0.6, Math.PI, 0)).multiply(at(4.9)), S.smooth(S.seg(t, TM.dot - 0.5, TM.dot))); const mm = new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromEuler(new T.Euler(0.5, 0.2, 0.9)).multiply(q.clone().invert())); K.marble.uniforms.uTurn.value.setFromMatrix4(mm);
    S.SKIPS.forEach((s, j) => { const u = t - s.t, z = [1.6, 2.4, 3.2, 3.2][j]; K.U.uRing.value[j].set(s.x, z, s.t, [0.15, 0.13, 0.11, 0.09][j]);
      for (let i = 0; i < PER; i++) { const n = j * 97 + i, an = rnd(n) * 6.283, sp = 1.1 + 2.6 * rnd(n + 1), vy = 3.2 + 4.6 * rnd(n + 2), y = 0.05 + vy * u - 8.5 * u * u, r = u > 0 && y > 0 ? (0.03 + 0.055 * rnd(n + 3) ** 2) * (1 - S.smooth(S.seg(u, 0.30, 0.66))) : 0; P3.set(s.x + Math.cos(an) * (0.35 + sp * u) + 1.4 * u, Math.max(y, 0), z + Math.sin(an) * (0.35 + sp * u)); M.compose(P3, Q, S3.setScalar(r)); drops.setMatrixAt(j * PER + i, M); } });
    drops.instanceMatrix.needsUpdate = true; drops.visible = t > S.SKIPS[0].t && t < S.SKIPS[3].t + 1.5;
    if (beads.mesh) { const f = (t - beads.t0) * 60; beads.mesh.visible = f >= 0; if (f >= 0) { const i = Math.min(beads.frames - 1, Math.floor(f)), j = Math.min(beads.frames - 1, i + 1), k = f - Math.floor(f), d = beads.data, n = beads.n, e = beads.mesh.instanceMatrix.array;
      for (let b = 0; b < n; b++) { const p = (i * n + b) * 4, s = (j * n + b) * 4, r = d[p + 3] / 32767 * 0.5, o = b * 16; const live = r > 0; e[o] = e[o + 5] = e[o + 10] = live ? r : 0; e[o + 15] = 1; for (let a = 0; a < 3; a++) e[o + 12 + a] = ((d[p + a] * (1 - k) + d[s + a] * k) / 32767) * 32 + (a === 0 ? S.CX : 0); }
      beads.mesh.instanceMatrix.needsUpdate = true; } }
  }
  async function crowd(url) {
    const buf = await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open("GET", url); x.responseType = "arraybuffer"; x.onload = () => ok(x.response); x.onerror = no; x.send(); });
    const head = new Uint32Array(buf, 0, 4), n = (beads.n = head[0]); beads.frames = head[1]; beads.t0 = head[2] / 1000; const tint = new Uint8Array(buf, 16, n); beads.data = new Int16Array(buf, 16 + Math.ceil(n / 4) * 4, n * beads.frames * 4);
    const mesh = (beads.mesh = new T.InstancedMesh(bead, K.lacquer("#ffffff", { rough: 0.05 }), n)); mesh.frustumCulled = false; mesh.visible = false;
    const pal = ["red", "cobalt", "ink", "green"].map((k) => K.col(K.PAINT[k])); for (let i = 0; i < n; i++) mesh.setColorAt(i, pal[tint[i]]); scene.add(mesh);
  }
  const plain = new T.IcosahedronGeometry(1.02, 1), detail = (fine) => { if (beads.mesh) beads.mesh.geometry = fine ? bead : plain; }; // light and glass see simpler marbles
  return { glass, scene, pose, detail, hero, caret, letters, crowd, beads, INKS };
})();
