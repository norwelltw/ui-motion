/* Halden Opera: the house is the chart. Every seat is a unit; every picture is a function of time. */
(() => {
const T = THREE, W = 1920, H = 1080, V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const rng = (seed) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const col = (h) => new T.Color(h);

/* ---------------- the count ---------------- */
const SEATS = 1600, SOLD = 1456, BEFORE = 1344, YOUNG = 364, NIGHTS = 200, ZC = -58, PITCH = 0.64;
const ROWS = 24, rowN = Array.from({ length: ROWS }, (_, i) => Math.round(56 + (i * 22) / (ROWS - 1)));
for (let d = SEATS - rowN.reduce((a, b) => a + b, 0), i = ROWS - 1; d; i--) { rowN[i] += Math.sign(d); d -= Math.sign(d); }
const rowR = (i) => 64 + 1.05 * i + (i >= 12 ? 1.5 : 0);
const rowY = (i) => 0.14 * i + 0.0016 * i * i;

function layout() {
  const seats = [], arms = [];
  rowN.forEach((n, i) => {
    const R = rowR(i), a = Math.round(n * 0.27), blocks = [a, n - 2 * a, a], total = n * PITCH + 2 * 1.25;
    let s = -total / 2;
    blocks.forEach((m, b) => {
      for (let k = 0; k < m; k++) {
        const phi = (s + (k + 0.5) * PITCH) / R;
        seats.push({ row: i, block: b, k, m, R, phi, x: R * Math.sin(phi), y: rowY(i), z: ZC + R * Math.cos(phi) });
        for (const e of k === m - 1 ? [0, 1] : [0]) {
          const p2 = (s + (k + e) * PITCH) / R;
          arms.push({ R, phi: p2, x: R * Math.sin(p2), y: rowY(i), z: ZC + R * Math.cos(p2), end: (k === 0 && !e) || e === 1 });
        }
      }
      s += m * PITCH + 1.25;
    });
  });
  if (seats.length !== SEATS) throw new Error("seats " + seats.length);
  return { seats, arms };
}

/* who is sold, late (the 112 over last year) and under 26 (groups of 2 to 5 side by side): exact, seeded */
function cast(seats) {
  const r = rng(7), N = seats.length;
  const hero = seats.findIndex((s) => s.row === 0 && s.block === 1 && s.k === Math.floor(s.m / 2));
  const near = (i) => seats[i].row === 0 && seats[i].block === 1;
  const order = seats.map((s, i) => ({ i, w: near(i) ? -9 : r() + 0.55 * (s.row / (ROWS - 1)) ** 2 + (s.block !== 1 ? 0.12 : 0) })).sort((a, b) => b.w - a.w);
  const state = seats.map(() => ({ sold: true, late: false, young: false, group: -1 }));
  order.slice(0, N - SOLD).forEach((o) => (state[o.i].sold = false));
  state.map((s, i) => i).filter((i) => state[i].sold && !near(i)).map((i) => [r(), i]).sort((a, b) => a[0] - b[0]).slice(0, SOLD - BEFORE).forEach(([, i]) => (state[i].late = true));
  const sizes = []; for (let left = YOUNG; left; ) { let n = 2 + Math.floor(r() * 4); if (n > left || left - n === 1) n = left <= 5 ? left : left - 2; sizes.push(n); left -= n; }
  const free = (i, row, block) => i >= 0 && i < N && seats[i].row === row && seats[i].block === block && state[i].sold && !state[i].young;
  const clear = (i, row, block) => !(i >= 0 && i < N && seats[i].row === row && seats[i].block === block && state[i].young);
  sizes.forEach((n, g) => {
    for (let tries = 0; ; tries++) {
      if (tries > 20000) throw new Error("groups");
      const i = Math.floor(r() * N), { row, block } = seats[i];
      if (![...Array(n).keys()].every((k) => free(i + k, row, block)) || !clear(i - 1, row, block) || !clear(i + n, row, block)) continue;
      for (let k = 0; k < n; k++) Object.assign(state[i + k], { young: true, group: g });
      break;
    }
  });
  const c = (f) => state.filter(f).length;
  if (c((s) => s.sold) !== SOLD || c((s) => s.young) !== YOUNG || c((s) => s.late) !== SOLD - BEFORE || sizes.some((n) => n < 2 || n > 5)) throw new Error("count");
  return { state, hero, groups: sizes.length };
}

/* ---------------- geometry ---------------- */
function merge(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g)), n = parts.reduce((a, g) => a + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; }
  const m = new T.BufferGeometry();
  m.setAttribute("position", new T.BufferAttribute(pos, 3)); m.setAttribute("normal", new T.BufferAttribute(nor, 3)); m.setAttribute("uv", new T.BufferAttribute(uv, 2));
  return m;
}
const rbox = (w, h, d, r, x = 0, y = 0, z = 0, seg = 2, rx = 0) => { const g = new T.RoundedBoxGeometry(w, h, d, seg, r); if (rx) g.rotateX(rx); g.translate(x, y, z); return g; };
const ball = (rx, ry, rz, x, y, z, ws = 16, hs = 12) => { const g = new T.SphereGeometry(1, ws, hs); g.scale(rx, ry, rz); g.translate(x, y, z); return g; };
const tube = (pts, r, seg = 12, rs = 10) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => V(...p))), seg, r, rs, false);
/* rings [y, halfWidth, halfDepth, zCentre] lofted with a soft-square section */
function loft(rings, seg = 22) {
  const pos = [], idx = [];
  rings.forEach(([y, rx, rz, zc = 0]) => {
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(Math.sign(c) * Math.abs(c) ** 0.8 * rx, y, zc + Math.sign(s) * Math.abs(s) ** 0.8 * rz);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < seg; k++) { const a = i * (seg + 1) + k, b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}
/* a padded, fluted velvet cushion: front face -z */
function fluted(w, h, d, flutes, depth, seg) {
  const g = new T.BoxGeometry(w, h, d, seg[0], seg[1], seg[2]), p = g.attributes.position, v = V(), c = V(), R = Math.min(w, h, d) * 0.48;
  const half = V(w / 2, h / 2, d / 2);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    c.set(T.MathUtils.clamp(v.x, -half.x + R, half.x - R), T.MathUtils.clamp(v.y, -half.y + R, half.y - R), T.MathUtils.clamp(v.z, -half.z + R, half.z - R));
    const dir = v.clone().sub(c).normalize(); v.copy(c).addScaledVector(dir, R);
    if (v.z < 0) {
      const u = (v.x / w + 0.5) * flutes, edge = Math.max(0, 1 - (Math.abs(v.x) / half.x) ** 6) * Math.max(0, 1 - (Math.abs(v.y) / half.y) ** 6);
      v.z -= (Math.abs(Math.sin(u * Math.PI)) ** 0.55 * depth - depth * 0.35) * edge + 0.022 * edge;
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const m = g.toNonIndexed(), mp = m.attributes.position; // smooth normals over the welded corners
  g.computeVertexNormals();
  const acc = new Map(), key = (i, a) => a.getX(i).toFixed(4) + "," + a.getY(i).toFixed(4) + "," + a.getZ(i).toFixed(4);
  for (let i = 0; i < p.count; i++) { const k = key(i, p); if (!acc.has(k)) acc.set(k, V()); acc.get(k).add(v.fromBufferAttribute(g.attributes.normal, i)); }
  const nor = new Float32Array(mp.count * 3);
  for (let i = 0; i < mp.count; i++) acc.get(key(i, mp)).clone().normalize().toArray(nor, i * 3);
  m.setAttribute("normal", new T.BufferAttribute(nor, 3));
  return m;
}

/* ---------------- textures ---------------- */
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
}
const nap = () => { const t = canvasTex(512, 512, (g, w, h) => { const r = rng(3), d = g.createImageData(w, h); for (let i = 0; i < w * h; i++) { const v = 90 + r() * 165; d.data.set([v, v, v, 255], i * 4); } g.putImageData(d, 0, 0); }, false); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(3, 3); return t; };
const glowTex = () => canvasTex(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.18, "rgba(255,255,255,.55)"); r.addColorStop(0.5, "rgba(255,255,255,.09)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });

/* emissive per instance, strongest on the edges so that a lit body keeps its volume */
function glowing(mat) {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = "attribute vec3 aglow; varying vec3 vGlow;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = aglow;");
    s.fragmentShader = "varying vec3 vGlow;\n" + s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nfloat fr = pow(1. - abs(dot(normal, normalize(vViewPosition))), 2.);\ntotalEmissiveRadiance += vGlow * (.11 + 1.9 * fr);");
  };
  return mat;
}

/* the city lights up row by row, from the near one to the far one, faster and faster */
const LIT = (j) => 12.95 + 1.08 * (1 - (1 - j / 19) ** 1.55);

/* ---------------- the house ---------------- */
function build(PM) {
  const scene = new T.Scene(), house = new T.Group(), far = new T.Group(); scene.add(house, far);
  const { seats, arms } = layout(), { state, hero, groups: nGroups } = cast(seats);
  const bump = nap();
  const velvet = new T.MeshPhysicalMaterial({ color: 0x8c0618, roughness: 0.82, sheen: 1, sheenColor: col(0xff3346), sheenRoughness: 0.38, bumpMap: bump, bumpScale: 0.6 });
  const velvetFar = new T.MeshPhysicalMaterial({ color: 0x9a0a1e, roughness: 0.8, sheen: 1, sheenColor: col(0xff3a4a), sheenRoughness: 0.45 });
  const wood = new T.MeshStandardMaterial({ color: 0x1c0b07, roughness: 0.52, metalness: 0.05 });
  const brass = new T.MeshStandardMaterial({ color: 0xd9a24a, roughness: 0.24, metalness: 1 });
  const dark = new T.MeshStandardMaterial({ color: 0x100509, roughness: 0.95 });
  {
    const room = new T.Scene(); room.background = col(0x0a0204);
    const lamp = (c, k, x, y, z, w, h) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: col(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
    lamp(0xffd9a0, 9, -6, 8, -4, 5, 2); lamp(0xff9a40, 5, 8, 3, 2, 1.5, 6); lamp(0xff4050, 2, 0, -2, 9, 14, 3); lamp(0x6070ff, 1.5, 0, 6, -9, 8, 1); lamp(0xffffff, 12, 2, 9, 3, 1.2, 1.2);
    const pm = new T.PMREMGenerator(PM); brass.envMap = pm.fromScene(room, 0.02).texture; brass.envMapIntensity = 1.3; pm.dispose();
  }

  const M = new T.Matrix4(), Q = new T.Quaternion(), UP = V(0, 1, 0), ONE = V(1, 1, 1);
  const place = (s, out = new T.Matrix4()) => out.compose(V(s.x, s.y, s.z), Q.setFromAxisAngle(UP, s.phi), ONE);
  const many = (geo, mat, n, shadow = true) => { const m = new T.InstancedMesh(geo, mat, n); m.castShadow = m.receiveShadow = shadow; m.frustumCulled = false; house.add(m); return m; };

  const vmat = (o) => { const m = new T.MeshPhysicalMaterial({ roughness: 0.82, sheen: 1, sheenRoughness: 0.34, bumpMap: bump, bumpScale: 0.6, ...o }); m.onBeforeCompile = (s) => {
    s.vertexShader = "attribute vec3 aglow; varying vec3 vGlow;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = aglow;");
    s.fragmentShader = "varying vec3 vGlow;\n" + s.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nfloat fr = pow(max(0., 1. - abs(dot(normal, normalize(vViewPosition)))), 3.);\ntotalEmissiveRadiance += vGlow * (.7 + 2.2 * fr) + diffuseColor.rgb * fr * .22;"); }; return m; };
  const seatV = vmat({ color: 0x9a0a1e, sheenColor: col(0xff3a4a) });
  const glowA = new T.InstancedBufferAttribute(new Float32Array(SEATS * 3), 3);
  const shellG = rbox(0.57, 0.75, 0.055, 0.025, 0, 0.775, 0.375, 1, 0.11);
  const plateG = rbox(0.11, 0.05, 0.012, 0.005, 0, 1.075, 0.222, 1, 0.11);
  const rearG = rbox(0.12, 0.055, 0.012, 0.005, 0, 1.05, 0.446, 1, 0.11);
  const lod = [[[16, 8, 3], [14, 8, 3]], [[7, 3, 1], [6, 3, 1]]].map(([bs, cs]) => {
    const b = fluted(0.53, 0.66, 0.15, 5, 0.032, bs); b.rotateX(0.11); b.translate(0, 0.79, 0.27);
    const c = fluted(0.52, 0.5, 0.13, 5, 0.02, cs); c.rotateX(Math.PI / 2); c.translate(0, 0, -0.25); // pivot at the back edge
    for (const g of [b, c]) g.setAttribute("aglow", glowA);
    return { backs: many(b, seatV, SEATS), cush: many(c, seatV, SEATS) };
  });
  const shells = many(shellG, wood, SEATS), plates = many(merge([plateG, rearG]), brass, SEATS);
  /* contact shadow under every seat */
  const blob = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 4, 32, 32, 32); r.addColorStop(0, "rgba(0,0,0,.85)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
  const blobG = new T.PlaneGeometry(0.86, 0.92); blobG.rotateX(-Math.PI / 2); blobG.translate(0, 0.012, 0.05);
  const blobs = many(blobG, new T.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }), SEATS, false);
  const armW = merge([rbox(0.075, 0.055, 0.5, 0.025, 0, 0.66, 0.06), rbox(0.045, 0.5, 0.4, 0.02, 0, 0.4, 0.13), rbox(0.05, 0.3, 0.06, 0.02, 0, 0.15, 0.13)]);
  const armB = ball(0.042, 0.033, 0.042, 0, 0.664, -0.195, 14, 10);
  const armsW = many(armW, wood, arms.length), armsB = many(armB, brass, arms.length);
  arms.forEach((a, i) => { place(a, M); armsW.setMatrixAt(i, M); armsB.setMatrixAt(i, M); });
  seats.forEach((s, i) => { place(s, M); blobs.setMatrixAt(i, M); if (i === hero) M.makeScale(0, 0, 0); for (const l of lod) l.backs.setMatrixAt(i, M); shells.setMatrixAt(i, M); plates.setMatrixAt(i, M); });

  /* people: five silhouettes, seated, facing -z */
  const zl = (y) => 0.1 + (y - 0.5) * 0.14;
  const torso = (w, d) => loft([[0.47, 0.001, 0.001, zl(0.47)], [0.49, 0.15 * w, 0.11 * d, zl(0.49)], [0.64, 0.135 * w, 0.095 * d, zl(0.64)], [0.82, 0.17 * w, 0.115 * d, zl(0.82)], [0.96, 0.215 * w, 0.12 * d, zl(0.96)], [1.055, 0.215 * w, 0.105 * d, zl(1.05)], [1.11, 0.15 * w, 0.085 * d, zl(1.1)], [1.15, 0.065, 0.06, zl(1.14)], [1.155, 0.001, 0.001, zl(1.15)]]);
  const limbs = (w) => {
    const g = [];
    for (const e of [-1, 1]) {
      g.push(tube([[e * 0.18 * w, 1.04, 0.17], [e * 0.228 * w, 0.9, 0.17], [e * 0.245 * w, 0.74, 0.11], [e * 0.19, 0.66, -0.01], [e * 0.07, 0.65, -0.1]], 0.052, 14, 10), ball(0.062, 0.062, 0.062, e * 0.175 * w, 1.035, 0.17, 12, 10));
      g.push(tube([[e * 0.09, 0.53, 0.14], [e * 0.11, 0.55, -0.1], [e * 0.12, 0.55, -0.3], [e * 0.12, 0.35, -0.34], [e * 0.12, 0.06, -0.35]], 0.068, 14, 8));
    }
    return g;
  };
  const skinG = () => merge([ball(0.092, 0.118, 0.103, 0, 1.3, 0.145, 20, 16), tube([[0, 1.11, 0.18], [0, 1.22, 0.16]], 0.042, 3, 10), ball(0.018, 0.028, 0.018, -0.092, 1.29, 0.15, 8, 6), ball(0.018, 0.028, 0.018, 0.092, 1.29, 0.15, 8, 6), ball(0.03, 0.022, 0.04, -0.05, 0.645, -0.13, 8, 6), ball(0.03, 0.022, 0.04, 0.05, 0.645, -0.13, 8, 6)]);
  const cap = (rx, ry, rz, y, z, tilt, cover = 0.56) => { const g = new T.SphereGeometry(1, 22, 14, 0, Math.PI * 2, 0, Math.PI * cover); g.scale(rx, ry, rz); g.rotateX(tilt); g.translate(0, y, z); return g; };
  const hairs = [
    () => cap(0.104, 0.128, 0.114, 1.312, 0.152, 0.55),
    () => merge([cap(0.104, 0.128, 0.115, 1.31, 0.152, 0.6), ball(0.055, 0.052, 0.055, 0, 1.39, 0.235)]),
    () => merge([cap(0.11, 0.135, 0.122, 1.31, 0.155, 0.5), loft([[1.02, 0.001, 0.001, 0.24], [1.05, 0.11, 0.035, 0.235], [1.18, 0.12, 0.065, 0.215], [1.32, 0.105, 0.075, 0.2], [1.38, 0.001, 0.001, 0.18]], 18)]),
    () => cap(0.099, 0.123, 0.109, 1.315, 0.15, 0.7, 0.48),
    () => merge([cap(0.122, 0.142, 0.128, 1.305, 0.16, 0.75, 0.66)]),
  ];
  const shape = [[1.0, 1.0], [0.9, 0.95], [0.92, 0.92], [1.1, 1.05], [0.95, 1.0]];
  const r = rng(11), pick = (a) => a[Math.floor(r() * a.length)];
  const who = seats.map((s, i) => ({ v: Math.floor(r() * 5), h: 0.95 + r() * 0.11, turn: (r() - 0.5) * 0.14, nod: (r() - 0.5) * 0.3, lean: (r() - 0.5) * 0.035,
    cloth: pick([0x141019, 0x141019, 0x1b2340, 0x2a2933, 0x431022, 0x8f8577, 0x3b1d4a, 0x7a5330, 0x22356e, 0xb9b2a8]), skin: pick([0xf0c4a2, 0xd9a47e, 0xb07450, 0x7b4a32, 0xe6b592, 0x55301f]), hair: pick([0x0e0a09, 0x0e0a09, 0x3a2114, 0x8a5a2a, 0xc9a266, 0x9a9691, 0x5a1f10]) }));
  const groups = [0, 1, 2, 3, 4].map((v) => {
    const ids = seats.map((s, i) => i).filter((i) => who[i].v === v), n = ids.length;
    const mk = (geo, mat) => { const m = many(geo, mat, n); const a = new T.InstancedBufferAttribute(new Float32Array(n * 3), 3); geo.setAttribute("aglow", a); return m; };
    return { ids,
      body: mk(merge([torso(...shape[v]), ...limbs(shape[v][0])]), glowing(new T.MeshPhysicalMaterial({ roughness: 0.7, sheen: 0.6, sheenColor: col(0x8a86a0), sheenRoughness: 0.5 }))),
      skin: mk(skinG(), glowing(new T.MeshStandardMaterial({ roughness: 0.55 }))),
      hair: mk(hairs[v](), glowing(new T.MeshStandardMaterial({ roughness: 0.62 }))) };
  });

  const NIL = new T.Matrix4().makeScale(0, 0, 0);
  const Qt = new T.Quaternion(), E = new T.Euler();
  /* the last picture only: backs of heads against the curtain, one in every seat sold */
  for (const g of groups) {
    g.ids.forEach((i, n) => {
      const s = seats[i], w = who[i];
      if (!state[i].sold) { for (const m of [g.body, g.skin, g.hair]) m.setMatrixAt(n, NIL); return; }
      place(s, M); M.multiply(new T.Matrix4().compose(V(w.lean, 0, 0), Qt.identity(), V(1, w.h, 1)));
      g.body.setMatrixAt(n, M); g.body.setColorAt(n, col(w.cloth));
      const head = M.clone().multiply(new T.Matrix4().makeTranslation(0, 1.18, 0.16)).multiply(new T.Matrix4().makeRotationFromEuler(E.set(w.nod * 0.25, w.turn * 3, w.nod * 0.15))).multiply(new T.Matrix4().makeTranslation(0, -1.18, -0.16));
      g.skin.setMatrixAt(n, head); g.hair.setMatrixAt(n, head); g.skin.setColorAt(n, col(w.skin)); g.hair.setColorAt(n, col(w.hair));
    });
  }
  const audience = (on) => groups.forEach((g) => { g.body.visible = g.skin.visible = g.hair.visible = on; });

  /* when each flap falls, and when each friend turns blue */
  const when = new Float32Array(SEATS).fill(1e9), turn = new Float32Array(SEATS).fill(1e9);
  {
    const h = seats[hero], jr = rng(17), dist = seats.map((s) => Math.hypot(s.x - h.x, (s.z - h.z) * 1.3)), far = Math.max(...dist);
    seats.forEach((s, i) => {
      if (!state[i].sold) return;
      if (state[i].late) return;
      if (i === hero) when[i] = 0.5;
      else if (s.row === 0 && s.block === 1) when[i] = 1.12 + (Math.abs(s.k - h.k) - 1) * 0.17 + (s.k > h.k ? 0.07 : 0);
      else when[i] = 2.15 + 3.75 * (dist[i] / far) ** 0.8 + jr() * 0.22;
    });
    /* the last 112: six land one by one, then the rest in a rush */
    seats.map((s, i) => [jr(), i]).filter(([, i]) => state[i].late).sort((a, b) => a[0] - b[0]).forEach(([, i], k, all) => (when[i] = k < 6 ? [7.9, 8.02, 8.13, 8.22, 8.3, 8.36][k] : 8.39 + 0.19 * ((k - 6) / (all.length - 7))));
    const gt0 = [...Array(nGroups)].map(() => jr());
    seats.forEach((s, i) => { if (state[i].young) turn[i] = 10.5 + 0.55 * (dist[i] / far) + 0.25 * gt0[state[i].group]; });
  }
  /* 0 up, 1 down: an accelerating fall and one small bounce */
  const fall = (t, t0) => { const p = (t - t0) / 0.17; if (p <= 0) return 0; if (p < 1) return p * p; const q = (p - 1) / 0.75; return q < 1 ? 1 - 0.09 * Math.sin(Math.PI * q) : 1; };
  const BLUE = [0.0, 0.5, 3.0], C = new T.Color(), R1 = new T.Matrix4();
  let last = "";
  /* f: { t, updim (how lit a folded seat stays), glow, blue (0|1), finale } */
  function flaps(f) {
    const key = [f.t, f.updim, f.glow, f.blue, f.finale].join();
    if (key === last) return; last = key;
    seats.forEach((s, i) => {
      const k = f.finale ? (state[i].sold ? 1 : 0) : fall(f.t, when[i]);
      place(s, M); M.multiply(R1.makeRotationX((1 - k) * 1.42).setPosition(0, 0.44, 0.22));
      for (const l of lod) l.cush.setMatrixAt(i, i === hero ? NIL : M);
      const b = f.finale ? 0 : f.blue * Math.max(0, Math.min(1, (f.t - turn[i]) / 0.18));
      const a = Math.min(1, k), u = f.updim;
      C.setRGB(u + (1.45 - u) * a, u + (1.0 - u) * a, u + (1.0 - u) * a);
      const n = f.finale || !state[i].late ? 0 : Math.max(0, Math.min(1, (f.t - 8.8) / 0.3)) * Math.max(0, Math.min(1, (10.25 - f.t) / 0.3)); // the 112 over last year, in gold while the two figures are read
      if (n) C.setRGB(C.r * (1 + 0.5 * n), C.g * (1 + 24 * n), C.b * (1 + 1.5 * n));
      if (b) C.setRGB(C.r * (1 - b) + 0.02 * b, C.g * (1 - b) + 70 * b, C.b * (1 - b) + 60 * b);
      for (const l of lod) { l.backs.setColorAt(i, C); l.cush.setColorAt(i, C); }
      const g = f.finale ? 0 : f.glow * a * (k > 0 && f.t - when[i] < 0.5 ? 1 + 2.2 * (1 - (f.t - when[i]) / 0.5) : 1);
      glowA.setXYZ(i, 0.2 * g * (1 - b) + BLUE[0] * b * 0.3 + 0.30 * n, 0.004 * g * (1 - b) + BLUE[1] * b * 0.3 + 0.13 * n, 0.012 * g * (1 - b) + BLUE[2] * b * 0.3);
      C.setScalar(f.finale ? 1 : u + (1 - u) * a); shells.setColorAt(i, C);
    });
    for (const l of lod) for (const m of [l.backs, l.cush]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }
    shells.instanceColor.needsUpdate = true; glowA.needsUpdate = true;
    const hk = f.finale ? 1 : fall(f.t, when[hero]);
    hcm.rotation.x = (1 - hk) * 1.3; hcm.material.emissive.setRGB(0.07 * hk, 0, 0.004 * hk); hv.emissive.setRGB(0, 0, 0);
  }
  const detail = (near) => lod.forEach((l, i) => (l.backs.visible = l.cush.visible = (i === 0) === near));

  /* the hero seat: seat 1 of the film, in close-up detail */
  const heroG = new T.Group(); house.add(heroG); place(seats[hero]).decompose(heroG.position, heroG.quaternion, heroG.scale);
  const hv = velvet.clone(); hv.bumpScale = 1.4;
  const hmesh = (g, m) => { const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = true; heroG.add(o); return o; };
  const hb = fluted(0.53, 0.66, 0.15, 5, 0.034, [160, 60, 10]); hb.rotateX(0.11); hb.translate(0, 0.79, 0.262); hmesh(hb, hv);
  const piping = (w, h, rr) => { const pts = []; for (const [cx, cy, a0] of [[w - rr, h - rr, 0], [-w + rr, h - rr, 1], [-w + rr, -h + rr, 2], [w - rr, -h + rr, 3]]) for (let k = 0; k <= 8; k++) { const a = ((a0 + k / 8) * Math.PI) / 2; pts.push(V(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 0)); } return new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 240, 0.0075, 10, true); };
  const pipe = piping(0.258, 0.325, 0.085); pipe.translate(0, 0, -0.052); pipe.rotateX(0.11); pipe.translate(0, 0.79, 0.262); hmesh(pipe, hv);
  const hc = fluted(0.52, 0.5, 0.13, 5, 0.022, [120, 50, 10]); hc.rotateX(Math.PI / 2); hc.translate(0, 0, -0.25);
  const hcm = hmesh(hc, hv.clone()); hcm.position.set(0, 0.44, 0.22); hcm.rotation.x = 1.3;
  const numberTex = canvasTex(512, 224, (g, w, h) => { g.fillStyle = "#d8a550"; g.fillRect(0, 0, w, h); for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(255,240,200,${0.04 + 0.08 * ((y * 7) % 11) / 11})`; g.fillRect(0, y, w, 1); } g.strokeStyle = "#5a3a12"; g.lineWidth = 6; g.strokeRect(18, 18, w - 36, h - 36); g.fillStyle = "#2a1703"; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "700 150px Bodoni"; g.fillText("1", w / 2, h / 2 + 8); });
  const plate = hmesh(rbox(0.17, 0.082, 0.016, 0.007), brass); plate.position.set(0, 1.015, 0.168); plate.rotation.x = 0.11;
  const face = hmesh(new T.PlaneGeometry(0.155, 0.068), new T.MeshStandardMaterial({ map: numberTex, roughness: 0.3, metalness: 0.75 })); face.position.set(0, 1.015, 0.1585); face.rotation.set(-0.11, Math.PI, 0);
  face.rotation.order = "YXZ";
  for (const g of [rbox(0.57, 0.75, 0.055, 0.025, 0, 0.775, 0.375, 3, 0.11)]) hmesh(g, wood);

  /* floor: a step for every row, with a small lamp at each aisle edge */
  const steps = [], lampPos = [];
  rowN.forEach((n, i) => {
    const R = rowR(i), y = rowY(i), r0 = R - 0.62, r1 = (i < ROWS - 1 ? rowR(i + 1) - 0.62 : R + 1.4), a = 0.36, seg = 90, pos = [], idx = [];
    const band = (ra, ya, rb, yb) => { const o = pos.length / 3; for (let k = 0; k <= seg; k++) { const p = -a + (2 * a * k) / seg; pos.push(ra * Math.sin(p), ya, ZC + ra * Math.cos(p), rb * Math.sin(p), yb, ZC + rb * Math.cos(p)); } for (let k = 0; k < seg; k++) { const j = o + k * 2; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); } };
    band(r0, y, r1, y); band(r0, i ? rowY(i - 1) : -0.5, r0, y);
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); g.setIndex(idx); g.computeVertexNormals(); steps.push(g);
    const aisle = Math.round(n * 0.27), total = n * PITCH + 2.5;
    for (const s of [-total / 2 + aisle * PITCH + 0.12, -total / 2 + aisle * PITCH + 1.13, total / 2 - aisle * PITCH - 0.12, total / 2 - aisle * PITCH - 1.13]) { const p = s / R; lampPos.push(V((R - 0.4) * Math.sin(p), y + 0.05, ZC + (R - 0.4) * Math.cos(p))); }
  });
  const carpet = new T.Mesh(merge(steps), new T.MeshStandardMaterial({ color: 0x2a0710, roughness: 0.92, side: T.DoubleSide })); carpet.receiveShadow = true; house.add(carpet);
  const lampMat = new T.MeshBasicMaterial({ color: col(0xffb04a).multiplyScalar(5) });
  const aisleL = new T.InstancedMesh(new T.SphereGeometry(0.035, 8, 6), lampMat, lampPos.length); lampPos.forEach((p, i) => aisleL.setMatrixAt(i, M.makeTranslation(p.x, p.y, p.z))); house.add(aisleL);

  /* the horseshoe: three tiers of boxes with their lamps */
  const Rb = rowR(ROWS - 1) + 11, pts = [];
  pts.push(V(-29, 0, -1), V(-31.5, 0, 12), V(-33, 0, 23));
  for (let k = 0; k <= 8; k++) { const p = -0.33 + (0.66 * k) / 8; pts.push(V(Rb * Math.sin(p), 0, ZC + Rb * Math.cos(p))); }
  pts.push(V(33, 0, 23), V(31.5, 0, 12), V(29, 0, -1));
  const curve = new T.CatmullRomCurve3(pts), LEN = curve.getLength(), arch = new T.Group(); house.add(arch);
  const ribbon = (off, y0, y1, mat) => { const seg = 260, pos = [], uv = [], idx = []; for (let k = 0; k <= seg; k++) { const u = k / seg, p = curve.getPointAt(u), t = curve.getTangentAt(u), nx = t.z, nz = -t.x; pos.push(p.x + nx * off, y0, p.z + nz * off, p.x + nx * off, y1, p.z + nz * off); uv.push(u * LEN, 0, u * LEN, 1); } for (let k = 0; k < seg; k++) { const j = k * 2; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); } const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); const m = new T.Mesh(g, mat); m.receiveShadow = true; arch.add(m); return m; };
  const inward = (u, off) => { const p = curve.getPointAt(u), t = curve.getTangentAt(u); let nx = t.z, nz = -t.x; if (nx * (0 - p.x) + nz * (15 - p.z) < 0) { nx = -nx; nz = -nz; } return V(p.x + nx * off, 0, p.z + nz * off); };
  const side = inward(0.5, 1).z < curve.getPointAt(0.5).z ? (curve.getTangentAt(0.5).x > 0 ? -1 : 1) : 1;
  const twoSided = (o) => Object.assign(o, { side: T.DoubleSide });
  const parapet = twoSided(new T.MeshPhysicalMaterial({ color: 0x5c0413, roughness: 0.8, sheen: 1, sheenColor: col(0xd6293f), sheenRoughness: 0.4 }));
  const recess = twoSided(new T.MeshStandardMaterial({ color: 0x1a0409, roughness: 1 }));
  ribbon(side * -1.6, 0, 27, recess);
  const sconces = [], glows = [];
  [9.6, 14, 18.4].forEach((y) => {
    ribbon(0, y, y + 1.15, parapet);
    for (const [dy, rad] of [[1.2, 0.09], [0.02, 0.06], [0.22, 0.025]]) { const rail = []; for (let k = 0; k <= 120; k++) { const p = inward(k / 120, 0.06); p.y = y + dy; rail.push(p); } const m = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(rail), 400, rad, 8), brass); arch.add(m); }
    for (let d = 1.4; d < LEN; d += 2.7) { const a = inward(d / LEN, 0.22); a.y = y + 0.66; sconces.push(a); glows.push([a.x, a.y, a.z, 1.7, 0xff9a36, 0.55]); const b = inward(d / LEN, -1.35); b.y = y + 2.3; glows.push([b.x, b.y, b.z, 3.2, 0xff5a20, 0.16]); }
  });
  const scMesh = new T.InstancedMesh(new T.SphereGeometry(0.11, 10, 8), new T.MeshBasicMaterial({ color: col(0xffc270).multiplyScalar(7) }), sconces.length); sconces.forEach((p, i) => scMesh.setMatrixAt(i, M.makeTranslation(p.x, p.y, p.z))); arch.add(scMesh);
  const cols = new T.InstancedMesh(new T.CylinderGeometry(0.11, 0.14, 3.4, 12), brass, 200); let nc = 0;
  for (let d = 2.75; d < LEN && nc < 200; d += 5.4) for (const y of [9.6, 14, 18.4]) { const p = inward(d / LEN, 0); cols.setMatrixAt(nc++, M.makeTranslation(p.x, y + 2.8, p.z)); }
  cols.count = nc; arch.add(cols);
  const gt = glowTex(), sprites = new T.Group(); house.add(sprites);
  for (const [x, y, z, s, c, o] of glows) { const sp = new T.Sprite(new T.SpriteMaterial({ map: gt, color: c, opacity: o, blending: T.AdditiveBlending, depthWrite: false, transparent: true })); sp.position.set(x, y, z); sp.scale.setScalar(s); sprites.add(sp); }

  /* chandelier */
  const chand = new T.Group(); house.add(chand); chand.position.set(0, 24.5, 22);
  const crystals = [], flames = [], cr = rng(5);
  [[4.6, 0, 44], [3.5, 0.9, 32], [2.3, 1.8, 22], [1.2, 2.8, 12]].forEach(([rad, y, n]) => {
    const ring = new T.Mesh(new T.TorusGeometry(rad, 0.09, 10, 90), brass); ring.rotation.x = Math.PI / 2; ring.position.y = y; chand.add(ring);
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; flames.push(V(rad * Math.cos(a), y + 0.22, rad * Math.sin(a))); for (let j = 1; j < 7; j++) { const a2 = a + (Math.PI / n) * (j % 2); crystals.push(V(rad * Math.cos(a2), y - j * 0.24 - 0.5 * Math.sin((k % 2) * 1.5), rad * Math.sin(a2))); } }
  });
  const crm = new T.InstancedMesh(new T.OctahedronGeometry(0.075), new T.MeshStandardMaterial({ color: 0xffe9c0, metalness: 1, roughness: 0.05, emissive: 0xffb860, emissiveIntensity: 0.5 }), crystals.length); crystals.forEach((p, i) => crm.setMatrixAt(i, M.makeScale(1, 1.7, 1).setPosition(p))); chand.add(crm);
  const flm = new T.InstancedMesh(new T.SphereGeometry(0.07, 8, 6), new T.MeshBasicMaterial({ color: col(0xffd398).multiplyScalar(9) }), flames.length); flames.forEach((p, i) => flm.setMatrixAt(i, M.makeTranslation(p.x, p.y, p.z))); chand.add(flm);

  /* the stage: curtain, arch of brass, boards, footlights */
  const stage = new T.Group(); house.add(stage);
  const curtain = (w, h, x, z) => { const g = new T.PlaneGeometry(w, h, 400, 60), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i), v = p.getY(i) / h + 0.5; p.setZ(i, Math.sin(u * 4.1 + Math.sin(u * 1.3) * 1.6) * 0.42 * (1.15 - v * 0.6) + Math.sin(u * 11) * 0.06); } g.computeVertexNormals(); const m = new T.Mesh(g, parapet); m.position.set(x, h / 2, z); stage.add(m); return m; };
  curtain(46, 20, 0, -7);
  const archLine = []; for (let k = 0; k <= 60; k++) { const a = Math.PI - (Math.PI * k) / 60; archLine.push(V(20 * Math.cos(a), 10 + 6 * Math.sin(a), -4.5)); }
  const full = [V(-20, -1, -4.5), ...archLine, V(20, -1, -4.5)];
  {
    const path = new T.CatmullRomCurve3(full, false, "catmullrom", 0.1), seg = 500;
    /* [inward, forward]: fillet, ovolo, cove, a great torus, cove, bead, fillet */
    const prof = [[-1.25, 0], [-1.22, 0.55], [-1.02, 0.6], [-0.98, 0.42]];
    const bead = (c, r, base, n = 9) => { for (let k = 0; k <= n; k++) { const a = Math.PI - (Math.PI * k) / n; prof.push([c + r * Math.cos(a), base + r * Math.sin(a)]); } };
    bead(-0.78, 0.2, 0.42); prof.push([-0.52, 0.32], [-0.42, 0.22], [-0.3, 0.3]); bead(0.08, 0.38, 0.5, 14); prof.push([0.52, 0.34], [0.62, 0.22], [0.76, 0.3]); bead(0.93, 0.16, 0.4); prof.push([1.14, 0.3], [1.16, 0]);
    const pos = [], cl = [], idx = [], n = prof.length, lo = col(0xffc766), hi = col(0x3a1c08), c = new T.Color();
    for (let k = 0; k <= seg; k++) { const u = k / seg, p = path.getPointAt(u), t = path.getTangentAt(u), nx = t.y, ny = -t.x; c.copy(lo).lerp(hi, clamp(p.y / 16.5) ** 1.1);
      for (const [a, z] of prof) { pos.push(p.x + nx * a, p.y + ny * a, p.z + z * 1.5); cl.push(c.r, c.g, c.b); }
      if (k) for (let j = 0; j < n - 1; j++) { const q = (k - 1) * n + j; idx.push(q, q + n, q + 1, q + 1, q + n, q + n + 1); } }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new T.Float32BufferAttribute(cl, 3)); g.setIndex(idx);
    const flat = g.toNonIndexed(); flat.computeVertexNormals();
    const gilt = new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.46, side: T.DoubleSide, envMap: brass.envMap, envMapIntensity: 0.45 });
    stage.add(new T.Mesh(flat, gilt));
    /* egg and dart: what a plaster frame catches the light with */
    const count = 150, eggs = new T.InstancedMesh(new T.SphereGeometry(1, 14, 10), new T.MeshStandardMaterial({ metalness: 0.75, roughness: 0.34, envMap: brass.envMap, envMapIntensity: 0.6 }), count), m4 = new T.Matrix4(), q = new T.Quaternion();
    for (let k = 0; k < count; k++) { const u = (k + 0.5) / count, p = path.getPointAt(u), t = path.getTangentAt(u); q.setFromAxisAngle(V(0, 0, 1), Math.atan2(t.y, t.x)); eggs.setMatrixAt(k, m4.compose(V(p.x - t.y * 0.45, p.y + t.x * 0.45, p.z + 0.5).set(p.x + t.y * -0.5, p.y - t.x * -0.5, p.z + 0.55), q, V(0.11, 0.17, 0.14))); eggs.setColorAt(k, c.copy(lo).lerp(hi, clamp(p.y / 16.5) ** 1.1)); }
    stage.add(eggs);
  }
  const footL = [-13, 0, 13].map((x) => { const l = new T.PointLight(0xffb45a, 0, 0, 1.3); l.position.set(x, 1.1, -1.2); scene.add(l); return l; });
  const boards = new T.Mesh(new T.BoxGeometry(46, 0.4, 8), wood); boards.position.set(0, 0.5, -4.6); stage.add(boards);
  const feet = new T.InstancedMesh(new T.SphereGeometry(0.14, 10, 8), new T.MeshBasicMaterial({ color: col(0xffc270).multiplyScalar(8) }), 41); for (let k = 0; k < 41; k++) { const x = -18 + k * 0.9; feet.setMatrixAt(k, M.makeTranslation(x, 0.82, -0.8)); } stage.add(feet);
  const ground = new T.Mesh(new T.PlaneGeometry(90, 90), dark); ground.rotation.x = -Math.PI / 2; ground.position.set(0, -0.55, 20); ground.receiveShadow = true; house.add(ground);

  /* the shaft of light over seat 1, and its dust */
  const hp = V(seats[hero].x, seats[hero].y, seats[hero].z);
  const beam = new T.Mesh(new T.CylinderGeometry(0.14, 0.95, 7, 64, 1, true), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { k: { value: 1 } },
    vertexShader: "varying vec3 n, p; varying float h; void main() { n = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); p = mv.xyz; h = uv.y; gl_Position = projectionMatrix * mv; }",
    fragmentShader: "uniform float k; varying vec3 n, p; varying float h; void main() { float f = pow(abs(dot(normalize(n), normalize(p))), 2.5); float a = f * smoothstep(0., .45, h) * (.25 + .75 * h) * .15 * k; gl_FragColor = vec4(vec3(1., .72, .46) * a, 1.); }" }));
  const bd = V(-1.2, 3.2, -0.6).normalize(); beam.quaternion.setFromUnitVectors(UP, bd); beam.position.copy(hp).add(V(0, 0.6, 0.15)).addScaledVector(bd, 3.3); house.add(beam);
  const dust = new T.Group(); house.add(dust); { const d = rng(31); for (let k = 0; k < 130; k++) { const sp = new T.Sprite(new T.SpriteMaterial({ map: gt, color: 0xffcf9a, opacity: 0.25 + d() * 0.5, blending: T.AdditiveBlending, depthWrite: false })); sp.position.copy(hp).add(V(0, 0.6, 0.1)).addScaledVector(bd, d() * 2.2 - 0.2).add(V((d() - 0.5) * 0.9, (d() - 0.5) * 0.5, (d() - 0.5) * 0.9)); sp.scale.setScalar(0.004 + d() ** 3 * 0.014); dust.add(sp); } }

  /* two hundred nights: the same house, every seat sold a point of light; house (9, 4) is the one we were in */
  const CELL = [66, 56], cells = [];
  {
    const pos = [], colr = [], cc = [], dl = [], hd = [], rw = [], fr = rng(99);
    const WARM = col(0xffa024).multiplyScalar(1.25), BL = col(0x00b4ff).multiplyScalar(1.5), EMPTY = col(0x1a0108);
    for (let j = 0; j < 20; j++) for (let i = 0; i < 10; i++) {
      const ox = (i - 4) * CELL[0], oz = j * CELL[1], own = i === 4 && j === 0;
      let kind;
      if (own) kind = state.map((s) => (s.young ? 2 : s.sold ? 1 : 0));
      else {
        const by = seats.map((s, k) => [fr() + 0.5 * (s.row / (ROWS - 1)) ** 2, k]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);
        kind = new Array(SEATS).fill(0); by.slice(0, SOLD).forEach((k) => (kind[k] = 1));
        by.slice(0, SOLD).map((k) => [fr(), k]).sort((a, b) => a[0] - b[0]).slice(0, YOUNG).forEach(([, k]) => (kind[k] = 2));
      }
      const d = own ? 0 : LIT(j) + Math.abs(i - 4.5) * 0.009 + fr() * 0.012; hd.push(d);
      cells.push([ox, oz + 21]);
      seats.forEach((s, k) => { const c = [EMPTY, WARM, BL][kind[k]]; pos.push(ox + s.x, s.y * 3.2, oz + s.z); colr.push(c.r, c.g, c.b); cc.push(ox, 0, oz + 21); dl.push(d); rw.push(s.row % 2 ? 0.34 : 1); });
    }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("c", new T.Float32BufferAttribute(colr, 3)); g.setAttribute("cc", new T.Float32BufferAttribute(cc, 3)); g.setAttribute("dl", new T.Float32BufferAttribute(dl, 1)); g.setAttribute("rw", new T.Float32BufferAttribute(rw, 1));
    const U = { f: { value: 1000 }, on: { value: 0 }, fold: { value: 0 }, mn: { value: 1.05 }, hz: { value: new T.Vector2(400, 1400) } };
    const HAZE = "mix(1., .46, smoothstep(hz.x, hz.y, -mv.z))";
    const m = new T.Points(g, new T.ShaderMaterial({ uniforms: U, depthWrite: false, transparent: true,
      vertexShader: "attribute vec3 c, cc; attribute float dl, rw; uniform float f, on, fold, mn; uniform vec2 hz; varying vec3 vc; varying float va; void main() { float rise = smoothstep(12.95, 13.7, on); vec4 mv = modelViewMatrix * vec4(mix(vec3(position.x, position.y * mix(.31, 1., rise), position.z), cc, fold), 1.); gl_Position = projectionMatrix * mv; gl_PointSize = max(.56 * f / -mv.z, mn); vec3 real = c.b > c.r ? vec3(0., .2, 1.05) : c.r < .05 ? c : vec3(.55, .0015, .006); real *= mix(1.3, .55, smoothstep(2., 30., position.z - cc.z + 21.)); real = mix(real, step(.05, c.r) * vec3(.95, .2, .022), smoothstep(110., 300., -mv.z)); vc = mix(real, vec3(1.25, .42, .04), smoothstep(0., .6, fold)) * mix(rw, 1., smoothstep(0., .4, fold)) * mix(" + HAZE + ", 1., fold); vc *= mix(2.1, 1., smoothstep(120., 520., -mv.z)); va = clamp((on - dl) / .09, 0., 1.); }",
      fragmentShader: "varying vec3 vc; varying float va; void main() { float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vc, va * smoothstep(1.25, .75, d)); }" }));
    m.frustumCulled = false; far.add(m);
    /* each house is a lit theatre: a pool on the ground around it, its wall lit from inside, its stage lights */
    const xs = seats.map((q) => q.x), zs = seats.map((q) => q.z), hw = Math.max(...xs) + 2, z0 = Math.min(...zs), z1 = Math.max(...zs);
    const am = Math.max(...seats.map((q) => Math.abs(Math.atan2(q.x, q.z - ZC)))) + 0.025, Rb = rowR(ROWS - 1) + 2.2, Rf = rowR(0) - 2.4;
    const instanced = (geo, fs, color) => {
      const ig = new T.InstancedBufferGeometry(); ig.index = geo.index; ig.setAttribute("position", geo.attributes.position); ig.setAttribute("uv", geo.attributes.uv);
      ig.setAttribute("o", new T.InstancedBufferAttribute(new Float32Array(cells.flatMap(([x, z]) => [x, 0, z - 21])), 3)); ig.setAttribute("dl", new T.InstancedBufferAttribute(new Float32Array(hd), 1)); ig.instanceCount = cells.length;
      const mesh = new T.Mesh(ig, new T.ShaderMaterial({ uniforms: { ...U, tint: { value: color } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
        vertexShader: "attribute vec3 o; attribute float dl; uniform float on, fold; uniform vec2 hz; varying vec2 v; varying float va; void main() { v = uv; vec4 mv = modelViewMatrix * vec4(position + o, 1.); gl_Position = projectionMatrix * mv; va = clamp((on - dl) / .16, 0., 1.) * (1. - smoothstep(0., .5, fold)) * " + HAZE + "; }",
        fragmentShader: "uniform vec3 tint; varying vec2 v; varying float va; void main() { " + fs + " gl_FragColor = vec4(tint * a * va, 1.); }" }));
      mesh.frustumCulled = false; far.add(mesh);
    };
    const pool = new T.PlaneGeometry(66, 48); pool.rotateX(-Math.PI / 2); pool.translate(0, -0.6, (z0 + z1) / 2);
    instanced(pool, "vec2 q = v * 2. - 1.; float a = exp(-dot(q, q) * 5.) * (1. - smoothstep(.7, 1., max(abs(q.x), abs(q.y))));", new T.Vector3(0.62, 0.2, 0.05));
    const wall = (pts, h) => { const p = [], uv = [], idx = []; pts.forEach(([x, z, y], k) => { p.push(x, y, z, x, y + h, z); uv.push(k / (pts.length - 1), 0, k / (pts.length - 1), 1); if (k) { const n = 2 * k - 2; idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2); } }); const q = new T.BufferGeometry(); q.setAttribute("position", new T.Float32BufferAttribute(p, 3)); q.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); q.setIndex(idx); return q; };
    const arc = []; for (let k = 0; k <= 48; k++) { const t = -am + (2 * am * k) / 48; arc.push([Rb * Math.sin(t), ZC + Rb * Math.cos(t), 11]); }
    const side = (d) => [[d * Rf * Math.sin(am), ZC + Rf * Math.cos(am), 0], [d * Rb * Math.sin(am), ZC + Rb * Math.cos(am), 11]];
    instanced(wall(arc.map(([x, z, y]) => [x, z, y + 1.6]), 2.4), "float a = .08 + smoothstep(.55, 1., v.y);", new T.Vector3(0.34, 0.14, 0.045));
    for (const w of [side(-1), side(1)]) instanced(wall(w, 3), "float a = .1 + .5 * smoothstep(.6, 1., v.y);", new T.Vector3(0.34, 0.14, 0.045));
    const front = []; for (let k = 0; k <= 16; k++) front.push([-hw * 0.55 + (hw * 1.1 * k) / 16, z0 - 3.2, 0]);
    instanced(wall(front, 1.5), "float a = 1. - .5 * v.y;", new T.Vector3(2.6, 1.35, 0.42));
  }

  /* lights */
  const hemi = new T.HemisphereLight(0x5a3a8c, 0x1a0306, 0.5); scene.add(hemi);
  const key = new T.DirectionalLight(0xffc489, 2); key.castShadow = true; key.shadow.mapSize.set(4096, 4096); key.shadow.bias = -0.0002; key.shadow.normalBias = 0.02; scene.add(key, key.target);
  const rim = new T.DirectionalLight(0xff3a52, 1.2); scene.add(rim, rim.target);
  const fill = new T.DirectionalLight(0x3b4cff, 0.5); scene.add(fill, fill.target);
  const spot = new T.SpotLight(0xffd2a0, 0, 14, 0.2, 0.7, 1.4); spot.position.copy(hp).add(V(0, 0.6, 0.15)).addScaledVector(bd, 5.5); spot.target.position.copy(hp).add(V(0, 0.62, 0.12)); spot.castShadow = true; spot.shadow.mapSize.set(2048, 2048); spot.shadow.bias = -0.0002; scene.add(spot, spot.target);
  const stageL = new T.PointLight(0xffa050, 0, 30, 1.2); stageL.position.set(0, 2.2, -1.5); scene.add(stageL);

  return { scene, footL, house, far, cells, seats, state, who, hero, hp, flaps, detail, audience, lod, when, key, rim, fill, hemi, spot, stageL, beam, dust, chand, stage, sprites, arch, feet, floor: [carpet, ground], nGroups, turn };
}

/* ---------------- the camera: exposures spread over lens, lamp and shutter, then developed ---------------- */
function lab(canvas, res) {
  const w = W * res, h = H * res;
  const r = new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  r.setPixelRatio(1); r.setSize(w, h, false); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
  const rt = (a, b, o = {}) => new T.WebGLRenderTarget(a, b, { type: T.HalfFloatType, depthBuffer: false, ...o });
  const one = rt(w, h, { depthBuffer: true }), sum = rt(w, h, { type: T.FloatType });
  const mips = [2, 4, 8, 16, 32, 64].map((d) => [rt(Math.ceil(w / d), Math.ceil(h / d)), rt(Math.ceil(w / d), Math.ceil(h / d))]);
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flat = new T.Scene(), eye = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); flat.add(quad); quad.frustumCulled = false;
  const sh = (fragmentShader, uniforms, o = {}) => new T.ShaderMaterial({ vertexShader: "varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: "varying vec2 v; " + fragmentShader, uniforms, depthTest: false, depthWrite: false, ...o });
  const add = sh("uniform sampler2D m; uniform float w; void main() { vec3 c = texture2D(m, v).rgb; if (!(c.r + c.g + c.b >= 0.)) c = vec3(0.); gl_FragColor = vec4(min(c, vec3(30.)) * w, 1.); }", { m: { value: one.texture }, w: { value: 1 } }, { blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, transparent: true });
  const down = sh("uniform sampler2D m; uniform vec2 px; uniform float th; void main() { vec3 c = (texture2D(m, v + px * vec2(-.7, -.7)).rgb + texture2D(m, v + px * vec2(.7, -.7)).rgb + texture2D(m, v + px * vec2(-.7, .7)).rgb + texture2D(m, v + px * vec2(.7, .7)).rgb) * .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(th, th * 2.5 + .001, l), 1.); }", { m: { value: null }, px: { value: new T.Vector2() }, th: { value: 0 } });
  const blur = sh("uniform sampler2D m; uniform vec2 d; void main() { float w[5] = float[](.227, .194, .122, .054, .016); vec3 c = texture2D(m, v).rgb * w[0]; for (int i = 1; i < 5; i++) c += (texture2D(m, v + d * float(i)).rgb + texture2D(m, v - d * float(i)).rgb) * w[i]; gl_FragColor = vec4(c, 1.); }", { m: { value: null }, d: { value: new T.Vector2() } });
  const dev = sh(`uniform sampler2D m, b0, b1, b2, b3, b4, b5; uniform float bloom, expo, vig, shade, top, edge, res; uniform vec4 pool;
    vec3 aces(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(m, v).rgb;
      c += bloom * (texture2D(b0, v).rgb * .22 + texture2D(b1, v).rgb * .2 + texture2D(b2, v).rgb * .18 + texture2D(b3, v).rgb * .16 + texture2D(b4, v).rgb * .14 + texture2D(b5, v).rgb * .12);
      c *= expo;
      vec2 q = v - .5; c *= 1. - vig * smoothstep(.25, .85, length(q * vec2(1., .9)));
      c *= 1. - shade * smoothstep(.62, .02, v.x) - top * smoothstep(edge, edge + .24, v.y);
      vec2 p = (vec2(v.x, 1. - v.y) - pool.xy) / vec2(pool.z, pool.z * 1.25); c *= 1. - pool.w * smoothstep(1.25, .45, length(p));
      c = aces(c); c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
      c += (hash(gl_FragCoord.xy / res) - .5) * .016 * (1. - .5 * c);
      gl_FragColor = vec4(c, 1.);
    }`, { m: { value: sum.texture }, bloom: { value: 1 }, expo: { value: 1 }, vig: { value: 0.4 }, shade: { value: 0 }, top: { value: 0 }, edge: { value: .45 }, res: { value: res }, pool: { value: new T.Vector4(0, 0, 1, 0) }, ...Object.fromEntries(mips.map((m, i) => ["b" + i, { value: m[0].texture }])) });
  const draw = (mat, target) => { quad.material = mat; r.setRenderTarget(target); r.render(flat, eye); };
  const halton = (i, b) => { let f = 1, x = 0; for (i += 1; i > 0; i = Math.floor(i / b)) { f /= b; x += f * (i % b); } return x; };

  const shoot = function (S, t, shutter, passes, pose) {
    const { scene, key } = S, pts = S.far.children[0].material.uniforms;
    r.setRenderTarget(sum); r.setClearColor(0, 1); r.clear();
    for (let k = 0; k < passes; k++) {
      const tk = Math.max(0, t + (halton(k, 11) - 0.5) * shutter), cam = pose(tk, (k + 0.5) / passes), fpx = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
      const pc = new T.PerspectiveCamera(cam.fov, w / h, cam.near, cam.far), from = V(...cam.from), at = V(...cam.at); pc.position.copy(from); pc.lookAt(at); pc.updateMatrixWorld();
      const right = V().setFromMatrixColumn(pc.matrixWorld, 0), up = V().setFromMatrixColumn(pc.matrixWorld, 1), focus = cam.focus || from.distanceTo(at);
      const q = Math.sqrt((k + 0.5) / passes) * cam.ap, a = k * 2.399963, dx = Math.cos(a) * q, dy = Math.sin(a) * q;
      pc.position.addScaledVector(right, dx).addScaledVector(up, dy); pc.updateMatrixWorld();
      pc.setViewOffset(w, h, cam.sx * res + (-dx * fpx) / focus + halton(k, 2) - 0.5, cam.sy * res + (dy * fpx) / focus + halton(k, 3) - 0.5, w, h);
      const home = key.position.clone(), q2 = Math.sqrt(halton(k, 5)) * cam.soft, a2 = halton(k, 7) * Math.PI * 2;
      key.position.set(home.x + Math.cos(a2) * q2, home.y + Math.sin(a2) * q2, home.z + Math.sin(a2 * 1.7) * q2 * 0.5);
      pts.f.value = fpx; pts.mn.value = 1.75 * res;
      r.setRenderTarget(one); r.setClearColor(col(0x050103), 1); r.clear(); r.render(scene, pc);
      key.position.copy(home);
      add.uniforms.w.value = 1 / passes; r.autoClear = false; draw(add, sum); r.autoClear = true;
    }
    const cam = pose(t, 0.5);
    let src = sum.texture, sw = w, sh2 = h;
    mips.forEach(([a, b], i) => {
      down.uniforms.m.value = src; down.uniforms.px.value.set(1 / sw, 1 / sh2); down.uniforms.th.value = i ? 0 : cam.th; draw(down, a);
      blur.uniforms.m.value = a.texture; blur.uniforms.d.value.set(1.3 / a.width, 0); draw(blur, b);
      blur.uniforms.m.value = b.texture; blur.uniforms.d.value.set(0, 1.3 / a.height); draw(blur, a);
      src = a.texture; sw = a.width; sh2 = a.height;
    });
    for (const u of ["bloom", "expo", "vig", "shade", "top", "edge"]) dev.uniforms[u].value = cam[u];
    dev.uniforms.pool.value.set(...cam.pool);
    draw(dev, null);
    r.getContext().finish();
  };
  return { shoot, renderer: r };
}

/* ---------------- the film: one camera, every number a function of time ---------------- */
const clamp = (x) => Math.max(0, Math.min(1, x)), ease = (x) => ((x = clamp(x)), x * x * (3 - 2 * x)), mix = (a, b, x) => a + (b - a) * x;

/* a camera that looks down at elev degrees from the stage side, and holds every point of pts inside rect */
function fit(pts, elev, fov, rect) {
  const e = (elev * Math.PI) / 180, dir = V(0, -Math.sin(e), Math.cos(e)), at = V(0, 0, 0);
  pts.forEach((p) => at.add(p)); at.divideScalar(pts.length);
  const pc = new T.PerspectiveCamera(fov, W / H, 0.5, 4000), v = V();
  let lo = 8, hi = 400, box;
  for (let n = 0; n < 24; n++) {
    const D = (lo + hi) / 2; pc.position.copy(at).addScaledVector(dir, -D); pc.lookAt(at); pc.updateMatrixWorld();
    box = [1e9, 1e9, -1e9, -1e9];
    for (const p of pts) { v.copy(p).project(pc); const x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H; box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]; }
    if (box[2] - box[0] > rect[2] - rect[0] || box[3] - box[1] > rect[3] - rect[1]) lo = D; else hi = D;
  }
  const from = at.clone().addScaledVector(dir, -hi);
  return { from: from.toArray(), at: at.toArray(), fov, sx: (box[0] + box[2]) / 2 - (rect[0] + rect[2]) / 2, sy: (box[1] + box[3]) / 2 - (rect[1] + rect[3]) / 2,
    fill: ((box[2] - box[0]) * (box[3] - box[1])) / ((rect[2] - rect[0]) * (rect[3] - rect[1])), box };
}
/* how much of the frame the fan itself covers: the narrowest of its front and back over the width */
function fitFill(pts, rect) {
  let best;
  for (let elev = 40; elev <= 76; elev += 2) for (let fov = 20; fov <= 46; fov += 2) {
    const c = fit(pts, elev, fov, rect), pc = new T.PerspectiveCamera(fov, W / H, 0.5, 4000), v = V();
    pc.position.set(...c.from); pc.lookAt(...c.at); pc.setViewOffset(W, H, c.sx, c.sy, W, H); pc.updateMatrixWorld();
    const span = (row) => { const xs = pts.filter((p, i) => p.row === row).map((p) => (v.copy(p).project(pc).x + 1) * W / 2); return Math.max(...xs) - Math.min(...xs); };
    const score = Math.min(span(0), span(23)) / W + (c.box[3] - c.box[1]) / H;
    if (!best || score > best.score) best = { ...c, elev, score };
  }
  return best;
}

function direct(S) {
  const { hp, seats, state } = S;
  const pts = []; for (const s of seats) for (const [dx, y] of [[-0.3, 0], [0.3, 0], [0, 1.12]]) { const p = V(s.x + dx, s.y + y, s.z); p.row = s.row; pts.push(p); }
  const WHOLE = fitFill(pts, [8, 72, W - 8, H - 8]);
  const LOW = fit(pts, 32, 30, [20, 600, W - 20, H - 6]);
  /* the city: all two hundred houses inside the frame, under the figure, seen from low enough to read its depth */
  const CITY = (() => {
    const xs = seats.map((q) => q.x), zs = seats.map((q) => q.z), hw = Math.max(...xs) + 3, z0 = Math.min(...zs) - 3.2, z1 = Math.max(...zs) + 3;
    const box = S.cells.flatMap(([x, z]) => [[x - hw, 0, z - 21 + z0], [x + hw, 0, z - 21 + z0], [x - hw * 0.8, 16, z - 21 + z1], [x + hw * 0.8, 16, z - 21 + z1]]);
    const rect = [100, 590, W - 100, H - 54], fov = 40, e = (12.5 * Math.PI) / 180, dir = [0, Math.sin(e), -Math.cos(e)];
    const at = [S.cells.reduce((a, c) => a + c[0], 0) / 200, 0, 532]; let D = 1200, sy = 0, sx = 0, b;
    const see = () => { const pc = new T.PerspectiveCamera(fov, W / H, 2, 9000), v = V(); pc.position.set(at[0], at[1] + dir[1] * D, at[2] + dir[2] * D); pc.lookAt(...at); pc.updateMatrixWorld(); b = [1e9, 1e9, -1e9, -1e9];
      for (const p of box) { v.set(...p).project(pc); const x = ((v.x + 1) / 2) * W, y = ((1 - v.y) / 2) * H; b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; } };
    let lo = 200, hi = 6000; for (let n = 0; n < 40; n++) { D = (lo + hi) / 2; see(); if (b[2] - b[0] > rect[2] - rect[0] || b[3] - b[1] > rect[3] - rect[1]) lo = D; else hi = D; }
    D = hi; see(); sx = (b[0] + b[2]) / 2 - W / 2; sy = (b[1] + b[3]) / 2 - (rect[1] + rect[3]) / 2;
    return { from: [at[0], dir[1] * D, at[2] + dir[2] * D], at, fov, sx, sy, D, box: [b[0] - sx, b[1] - sy, b[2] - sx, b[3] - sy] };
  })();
  const friend = (() => { const g = seats.map((s, i) => i).filter((i) => seats[i].row === 8 && seats[i].block === 1 && state[i].young); return seats[g[Math.floor(g.length / 2)]]; })();

  const base = { ap: 0, focus: 0, soft: 1, bloom: 0.9, expo: 1, vig: 0.4, shade: 0, top: 0, edge: 0.45, th: 0.9, sx: 0, sy: 0, near: 0.1, far: 400, pool: [0, 0, 1, 0],
    hemi: 0.6, key: 2, rim: 1.3, fill: 0.6, spot: 0, stageL: 0, kpos: [-18, 40, -6], kat: [0, 2, 19], reach: 34, updim: 0.07, glow: 0.7, blue: 0, fog: [200, 400] };
  const K = (t, o) => ({ ...base, t, ...o });
  const seat = { hemi: 0.3, key: 0.5, rim: 1.5, fill: 0.5, reach: 5, kpos: [hp.x - 8, hp.y + 12, hp.z - 8], kat: [hp.x, hp.y, hp.z + 2], spot: 38, updim: 1, glow: 0, ap: 0.036, soft: 0.25, shade: 0.55, bloom: 0.95, expo: 1.05, vig: 0.55, fov: 30 };
  const whole = { ...WHOLE, ap: 0.02, soft: 1.6, hemi: 0.75, key: 1.5, rim: 1.0, fill: 0.7, kpos: [-16, 46, 4], updim: 0.06, glow: 1.0, bloom: 0.7, th: 0.7, vig: 0.25, near: 1, pool: [0.22, 0.6, 0.5, 0.9] };
  const close = { from: [friend.x - 2.5, friend.y + 1.75, friend.z - 3.9], at: [friend.x + 0.2, friend.y + 1.62, friend.z], fov: 33, ap: 0.07, focus: 4.6, soft: 0.6, hemi: 0.5, key: 1.0, rim: 1.6, fill: 0.8, reach: 9, kpos: [friend.x - 10, friend.y + 14, friend.z - 12], kat: [friend.x, friend.y, friend.z + 3], blue: 1, glow: 0.6, updim: 0.06, top: 0.98, edge: 0.3, bloom: 0.8, th: 0.6, fog: [6.5, 13] };
  const low = { ...LOW, ap: 0.02, soft: 1.4, hemi: 0.6, key: 1.2, rim: 1.0, fill: 0.7, blue: 1, glow: 0.55, updim: 0.05, top: 0.96, edge: 0.32, bloom: 0.7, th: 0.6, vig: 0.25, near: 1 };
  const KEYS = [
    K(0, { ...seat, from: [hp.x - 0.78, 1.33, hp.z - 2.05], at: [hp.x + 0.55, 0.79, hp.z + 0.2], focus: 2.35 }),
    K(1.7, { ...seat, from: [hp.x - 0.95, 1.5, hp.z - 2.35], at: [hp.x + 0.5, 0.74, hp.z + 0.25], focus: 2.6, updim: 0.55 }),
    K(2.9, { from: [-10, 3.3, 1.2], at: [-2.5, 0.9, 10.5], fov: 36, ap: 0.07, focus: 9.5, hemi: 0.55, key: 1.6, rim: 1.6, fill: 0.7, reach: 16, kpos: [-18, 30, -2], kat: [-2, 1, 12], bloom: 0.9 }),
    K(4.4, { from: [9, 6.4, 1.5], at: [0, 1.6, 16], fov: 40, ap: 0.08, focus: 15, hemi: 0.6, key: 1.8, rim: 1.5, fill: 0.7, reach: 26, kpos: [-20, 32, 0], kat: [0, 3, 18] }),
    K(6.45, { ...whole }),
    K(9.4, { ...whole, from: WHOLE.from.map((v, i) => v + (WHOLE.at[i] - v) * 0.012) }),
    K(10.3, { ...whole, from: WHOLE.from.map((v, i) => v + (WHOLE.at[i] - v) * 0.016) }),
    K(11.05, { ...close }),
    K(11.55, { ...close, from: [close.from[0] + 0.7, close.from[1] + 0.1, close.from[2] + 0.25], at: [close.at[0] + 0.5, close.at[1], close.at[2]] }),
    K(12.25, { ...low }),
    K(12.55, { ...low, from: low.from.map((v, i) => v - (low.at[i] - v) * 0.02) }),
  ];
  for (const k of KEYS) k.focus = k.focus || V(...k.from).distanceTo(V(...k.at));
  const lerpKey = (a, b, x) => { const o = {}; for (const k in base) if (k !== "t") o[k] = Array.isArray(a[k]) ? a[k].map((v, i) => mix(v, b[k][i], x)) : mix(a[k], b[k], x); for (const k of ["from", "at"]) o[k] = a[k].map((v, i) => mix(v, b[k][i], x)); o.fov = mix(a.fov, b.fov, x); return o; };
  /* Hermite through the keys: the camera never stops between two of them */
  const along = (t) => {
    let i = 0; while (i < KEYS.length - 2 && t > KEYS[i + 1].t) i++;
    const a = KEYS[i], b = KEYS[i + 1], p = KEYS[Math.max(0, i - 1)], n = KEYS[Math.min(KEYS.length - 1, i + 2)], u = clamp((t - a.t) / (b.t - a.t)), o = lerpKey(a, b, ease(u));
    for (const k of ["from", "at"]) o[k] = a[k].map((v, j) => {
      const m = (x, y, z, tx, ty, tz) => { const d0 = (y - x) / (ty - tx || 1), d1 = (z - y) / (tz - ty || 1); return d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1); };
      const m0 = m(p[k][j], v, b[k][j], p.t, a.t, b.t) * (b.t - a.t), m1 = m(v, b[k][j], n[k][j], a.t, b.t, n.t) * (b.t - a.t), u2 = u * u, u3 = u2 * u;
      return v * (2 * u3 - 3 * u2 + 1) + m0 * (u3 - 2 * u2 + u) + b[k][j] * (-2 * u3 + 3 * u2) + m1 * (u3 - u2);
    });
    return o;
  };
  /* up and back: the distance grows by equal ratios, so the zoom reads as one speed; then it keeps creeping in */
  const pull = (t) => {
    const a = KEYS[KEYS.length - 1], x = ease((t - 12.55) / 1.6), A = V(...a.from).sub(V(...a.at)), B = V(...CITY.from).sub(V(...CITY.at)), Da = A.length(), Db = B.length(), D = Da * (Db / Da) ** x * (1 - 0.012 * clamp((t - 14.15) / 2.2));
    const dir = A.normalize().lerp(B.normalize(), ease(x * 1.3)).normalize(), k = clamp((D - Da) / (Db - Da)), at = a.at.map((v, i) => mix(v, CITY.at[i], k ** 1.7));
    return { ...a, focus: mix(D, Db * 0.86, x), at, from: at.map((v, i) => v + dir.getComponent(i) * D), fov: mix(a.fov, CITY.fov, x), sx: mix(a.sx, CITY.sx, x), sy: mix(a.sy, CITY.sy, x), ap: 0.7 * x, near: 2, far: 9000, bloom: mix(a.bloom, 0.3, x), th: mix(a.th, 0.75, x), vig: mix(a.vig, 0.12, x), top: mix(a.top, 0, ease(x * 7)), fog: [8000, 9000], expo: 1 };
  };
  const END = (t) => ({ ...base, from: [0, 9.6 - 0.2 * ease((t - 16.35) / 3.6), 36 - 1.0 * ease((t - 16.35) / 3.6)], at: [0, 5.8, 0], fov: 37, ap: 0.06, focus: 30, soft: 1.2, bloom: 0.3, th: 1.1, hemi: 0.35, key: 0.55, rim: 0.3, fill: 0.45, stageL: 230, kpos: [-10, 30, 50], kat: [0, 3, 10], updim: 1, glow: 0, expo: ease((t - 16.6) / 1.0) });

  const at = (t) => (t >= 16.35 ? END(t) : t > 12.55 ? pull(t) : along(t));
  return { at, CITY, END, WHOLE };
}

function apply(S, t, c, grid) {
  const { key, rim, fill, hemi, spot, stageL, beam, dust, chand, stage, sprites, arch, far, house, scene } = S;
  const finale = t >= 16.35, rows = t >= 2.3 && !finale;
  far.visible = grid; house.visible = !grid;
  chand.visible = false; stage.visible = arch.visible = sprites.visible = !rows; beam.visible = dust.visible = t < 2.3;
  if (beam.visible) beam.material.uniforms.k.value = 1 - ease((t - 1.5) / 0.8);
  hemi.intensity = c.hemi; key.intensity = c.key; rim.intensity = c.rim; fill.intensity = c.fill; spot.intensity = c.spot * (1 - ease((t - 1.7) / 1.2)); stageL.intensity = c.stageL;
  key.position.set(...c.kpos); key.target.position.set(...c.kat); rim.position.set(20, 22, 60); rim.target.position.set(0, 2, 20); fill.position.set(30, 14, -10); fill.target.position.set(0, 2, 20);
  const R = c.reach, cm = key.shadow.camera; cm.left = cm.bottom = -R; cm.right = cm.top = R; cm.near = 1; cm.far = 140; cm.updateProjectionMatrix(); key.target.updateMatrixWorld();
  if (!scene.fog) scene.fog = new T.Fog(0x050103, 200, 400);
  scene.fog.near = c.fog[0]; scene.fog.far = c.fog[1];
  S.floor.forEach((m) => (m.visible = !(t > 11.55 && t < 12.9)));
  if (!grid) {
    S.audience(finale); S.detail(t < 5.0 || (t > 9.9 && t < 11.6) || finale);
    S.flaps({ t: finale ? 0 : t, updim: c.updim, glow: c.glow, blue: c.blue, finale });
  }
  const u = far.children[0].material.uniforms; u.on.value = t; u.fold.value = ease((t - 15.95) / 0.4);
  S.footL.forEach((l) => (l.intensity = finale ? 90 : 0));
}

window.halden = { start(canvas, fx, passes, res, setText) {
  const lb = lab(canvas, res), S = build(lb.renderer), D = direct(S);
  /* the two hundred houses end as the footlights: they travel in the plane of the picture */
  const project = (c, p) => { const pc = new T.PerspectiveCamera(c.fov, W / H, 1, 5000); pc.position.set(...c.from); pc.lookAt(...c.at); pc.setViewOffset(W, H, c.sx || 0, c.sy || 0, W, H); pc.updateMatrixWorld(); const v = V(...p).project(pc); return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H]; };
  const C = D.at(16.3), from = S.cells.map(([x, z]) => { const p = project(C, [x, 0, z]), near = 1 - (z - 21) / (19 * 56); return [...p, near]; }).sort((a, b) => a[0] - b[0]);
  const END = D.END(17.4), to = from.map((_, i) => project(END, [-18 + Math.floor(i / 5) * 0.9 * (40 / 39), 0.82, -0.8]));
  const g = fx.getContext("2d");
  const lamps = (t) => {
    g.clearRect(0, 0, W, H); if (t < 16.1 || t > 17.8) return;
    g.globalCompositeOperation = "lighter";
    const where = (i, tt) => { const x = ease((tt - 16.35 - 0.2 * Math.abs(i / 199 - 0.5)) / 0.8); return [mix(from[i][0], to[i][0], x), mix(from[i][1], to[i][1], x) - Math.sin(Math.PI * x) * 30, x]; };
    const a = clamp((t - 16.1) / 0.25) * (1 - ease((t - 17.3) / 0.45));
    for (let i = 0; i < 200; i++) {
      const [x, y, k] = where(i, t), [px, py] = where(i, t - 1 / 60), r = mix(6 + 9 * from[i][2], 9, k);
      g.strokeStyle = `rgba(255,190,100,${0.55 * a})`; g.lineCap = "round"; g.lineWidth = r * 0.9; g.beginPath(); g.moveTo(px, py); g.lineTo(x + 0.01, y); g.stroke();
      const gr = g.createRadialGradient(x, y, 0, x, y, r * 2); gr.addColorStop(0, `rgba(255,236,200,${a})`); gr.addColorStop(0.3, `rgba(255,170,60,${0.5 * a})`); gr.addColorStop(1, "rgba(255,140,30,0)"); g.fillStyle = gr; g.fillRect(x - r * 2, y - r * 2, r * 4, r * 4);
    }
    g.globalCompositeOperation = "source-over";
  };
  const paint = (t, shutter = 1 / 120) => {
    const w = ease((t - 12.85) / 0.35);
    lb.shoot(S, t, shutter, passes, (tk, u) => { const c = D.at(tk); apply(S, tk, c, tk < 16.35 && u < ease((tk - 12.85) / 0.35)); return c; });
    S.feet.visible = true; lamps(t); setText(t, S);
  };
  /* counted on what the card draws, not on the plan: cushion matrices, instance colours, point colours */
  const count = (t) => {
    apply(S, t, D.at(t), false);
    let down = 0, blue = 0; const c = S.lod[0].cush, C = new T.Color(), M = new T.Matrix4();
    for (let i = 0; i < c.count; i++) { c.getMatrixAt(i, M); const e = M.elements; if (e[5] > 0.985 && Math.abs(e[15]) === 1 && Math.hypot(e[0], e[1], e[2]) > 0.5) down++; c.getColorAt(i, C); if (C.b > 3 * C.r) blue++; }
    const hero = S.when[S.hero] < t ? 1 : 0;
    const p = S.far.children[0].geometry.attributes.c; let lit = 0, young = 0; for (let i = 0; i < p.count; i++) { if (p.getX(i) > 0.3 || p.getZ(i) > 0.3) lit++; if (p.getZ(i) > 0.3) young++; }
    return { seats: S.seats.length, down: down + hero, up: S.seats.length - down - hero, blue, groups: S.nGroups, points: p.count, lit, young, houses: S.cells.length, city: D.CITY.box, fill: D.WHOLE };
  };
  count.late = (t) => { let n = 0; for (let i = 0; i < S.seats.length; i++) if (S.state[i].late && t >= S.when[i] + 0.15) n++; return n; };
  /* what the sound is cut to: every flap that lands and every friend that turns, with its place across the screen */
  const cues = () => {
    const P = new T.Vector3(), cam = new T.PerspectiveCamera(), pan = (i, t) => { const c = D.at(t); cam.fov = c.fov; cam.aspect = 16 / 9; cam.position.set(...c.from); cam.lookAt(...c.at); cam.updateMatrixWorld(); cam.updateProjectionMatrix(); const s = S.seats[i]; P.set(s.x, s.y, s.z).project(cam); return Math.round(Math.max(-1, Math.min(1, P.x)) * 100) / 100; };
    const flaps = [], turns = [];
    S.seats.forEach((s, i) => { if (S.state[i].sold) flaps.push([S.when[i] + 0.17, pan(i, S.when[i]), S.state[i].late ? 1 : 0]); if (S.state[i].young) turns.push([S.turn[i], pan(i, S.turn[i]), S.state[i].group]); });
    return { flaps: flaps.sort((a, b) => a[0] - b[0]), turns: turns.sort((a, b) => a[0] - b[0]) };
  };
  return { paint, count, cues, probe: (t) => JSON.stringify(D.at(t)) };
} };
})();
