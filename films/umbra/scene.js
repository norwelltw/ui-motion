/* Umbra: a model town under one sun. Everything here is a function of t. */
window.Town = (() => {
  const T = THREE, RAD = Math.PI / 180, W = 1920, H = 1080;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
  const inOut = (k) => { k = clamp(k); return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
  const out = (k) => 1 - Math.pow(1 - clamp(k), 4);
  const back = (k) => { k = clamp(k); const c = 1.6; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
  const rnd = (i) => { const v = Math.sin(i * 127.1 + 31.7) * 43758.5453; return v - Math.floor(v); };
  let seed = 1; const R = () => rnd(seed++);

  /* ---------- the sun: lat 37.4 (Seville), July */
  const sunAt = (h) => {
    const phi = 37.4 * RAD, dec = 20 * RAD, a = (h - 12) * 15 * RAD;
    const se = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(a), el = Math.asin(se);
    const az = Math.atan2(-Math.sin(a) * Math.cos(dec), Math.cos(phi) * Math.sin(dec) - Math.sin(phi) * Math.cos(dec) * Math.cos(a));
    const town = az + 36 * RAD; // the town's grid sits off north, as old towns do
    return new T.Vector3(Math.sin(town) * Math.cos(el), Math.sin(el), -Math.cos(town) * Math.cos(el));
  };

  /* ---------- geometry with a colour a vertex */
  class Bag {
    constructor() { this.p = []; this.n = []; this.c = []; }
    add(geo, color, x = 0, y = 0, z = 0, ry = 0, rx = 0) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone(), m = new T.Matrix4().makeRotationFromEuler(new T.Euler(rx, ry, 0, "YXZ"));
      m.setPosition(x, y, z); g.applyMatrix4(m); g.computeVertexNormals();
      const c = new T.Color(color), P = g.attributes.position.array, N = g.attributes.normal.array;
      for (let i = 0; i < P.length; i += 3) { this.p.push(P[i], P[i + 1], P[i + 2]); this.n.push(N[i], N[i + 1], N[i + 2]); this.c.push(c.r, c.g, c.b); }
      return this;
    }
    box(w, h, d, color, x, y, z, ry = 0) { return this.add(new T.BoxGeometry(w, h, d), color, x, y + h / 2, z, ry); }
    cyl(r0, r1, h, color, x, y, z, n = 20) { return this.add(new T.CylinderGeometry(r1, r0, h, n), color, x, y + h / 2, z); }
    mesh(mat) {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(this.p, 3));
      g.setAttribute("normal", new T.Float32BufferAttribute(this.n, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(this.c, 3));
      return new T.Mesh(g, mat);
    }
  }

  let renderer, scene, camera, sunCam, depthRT, mat, depthMat, U;
  const SHADOW = 4096;
  const init = (canvas) => {
    renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1); renderer.setSize(W * 2, H * 2, false);
    renderer.outputColorSpace = T.LinearSRGBColorSpace;
    T.ColorManagement.enabled = false;
    scene = new T.Scene(); scene.background = new T.Color("#e9b48a");
    camera = new T.PerspectiveCamera(20, W / H, 1, 3000);
    sunCam = new T.OrthographicCamera(-70, 70, 70, -70, 1, 400);
    depthRT = new T.WebGLRenderTarget(SHADOW, SHADOW, { minFilter: T.NearestFilter, magFilter: T.NearestFilter });
    depthRT.depthTexture = new T.DepthTexture(SHADOW, SHADOW, T.UnsignedIntType);
    U = { sun: { value: new T.Vector3(0, 1, 0) }, map: { value: depthRT.depthTexture }, mtx: { value: new T.Matrix4() }, texel: { value: 1 / SHADOW }, soft: { value: 1.6 }, low: { value: 0 } };
    const vs = `attribute vec3 color; varying vec3 vC, vN, vW; void main() { vC = color; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
    const fs = `precision highp float; varying vec3 vC, vN, vW; uniform vec3 sun; uniform sampler2D map; uniform mat4 mtx; uniform float texel, soft, low;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float lit(vec3 p) {
        vec4 q = mtx * vec4(p, 1.); vec3 s = q.xyz / q.w * .5 + .5;
        if (s.x < 0. || s.x > 1. || s.y < 0. || s.y > 1.) return 1.;
        float a = 0., r = 6.2831 * h21(floor(p.xz * 40.) + p.y);
        for (int i = 0; i < 12; i++) { float f = float(i), k = sqrt((f + .5) / 12.) * soft, an = f * 2.39996 + r;
          a += step(s.z - .0007, texture2D(map, s.xy + vec2(cos(an), sin(an)) * k * texel).r); }
        return a / 12.;
      }
      void main() {
        vec3 n = normalize(vN); float nl = dot(n, sun);
        float f = smoothstep(.0, .06, nl) * lit(vW + n * .06);
        vec3 warm = vC * vec3(1.07, 1.0, .9) * (.80 + .30 * max(nl, 0.) + .10 * n.y);
        warm = mix(warm, warm * vec3(1.06, .86, .70), low);
        vec3 cool = vC * vec3(.20, .30, .66) + vec3(.035, .060, .17);
        cool *= .86 + .16 * n.y + .10 * max(0., n.x * .7 + n.z * .7);
        vec3 c = mix(cool, warm, f);
        float ao = vW.y < 1.1 && n.y < .5 ? .80 + .20 * vW.y / 1.1 : 1.;
        gl_FragColor = vec4(c * ao, 1.);
      }`;
    mat = new T.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: U, side: T.FrontSide });
    depthMat = new T.MeshBasicMaterial({ colorWrite: false, side: T.DoubleSide });
  };

  /* ---------- the town plan */
  const X = [-52, -40, -27, -13, 0, 13, 26, 39, 52], Z = [-48, -36, -23, -10, 3, 16, 29, 42];
  const widthX = (i) => (X[i] === -27 ? 10.5 : 4.4), widthZ = () => 4.4;
  const START = [-27, 29], DEST = [13, -23];
  const M_PER_U = 9;
  const boxes = [], trees = []; // what casts shade, for the route
  const segDist = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, k = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)); return Math.hypot(px - ax - k * dx, pz - az - k * dz); };

  const WALLS = ["#f2ddbc", "#f6ead2", "#e9b98a", "#f0cf9c", "#f8f1df", "#e59a72"], ROOFS = ["#c8623c", "#d4774a", "#b95436", "#e8d3b0"], INK = "#3a2b28";

  /* one house, around its own origin */
  function house(bag, w, h, d, wall, roof, flat) {
    bag.box(w, h, d, wall, 0, 0, 0);
    if (flat || R() < 0.45) { // a flat roof with its parapet and what people leave on it
      bag.box(w - 0.5, 0.06, d - 0.5, flat ? "#e9dcc4" : "#d9a57c", 0, h, 0);
      for (const [a, b, cw, cd] of [[0, d / 2 - 0.12, w, 0.24], [0, -d / 2 + 0.12, w, 0.24], [w / 2 - 0.12, 0, 0.24, d - 0.48], [-w / 2 + 0.12, 0, 0.24, d - 0.48]]) bag.box(cw, 0.32, cd, wall, a, h, b);
      if (R() < 0.8) bag.box(0.9, 0.7, 0.9, wall, (R() - 0.5) * (w - 2), h, (R() - 0.5) * (d - 2));
      if (R() < 0.5) bag.cyl(0.36, 0.36, 0.6, "#8d7c72", (R() - 0.5) * (w - 1.6), h + 0.06, (R() - 0.5) * (d - 1.6), 14);
    } else { // tiled roof, two slopes
      const along = w >= d, L = (along ? w : d) + 0.24, S = (along ? d : w) + 0.24, rise = Math.min(1.1, S * 0.24);
      const sh = new T.Shape().moveTo(-S / 2, 0).lineTo(S / 2, 0).lineTo(0, rise).closePath();
      const g = new T.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false }); g.translate(0, 0, -L / 2);
      bag.add(g, roof, 0, h, 0, along ? Math.PI / 2 : 0);
      for (let k = -L / 2 + 0.3; k < L / 2 - 0.2; k += 0.46) for (const s of [-1, 1]) { // ribs of tiles
        const len = Math.hypot(S / 2, rise), a = Math.atan2(rise, S / 2);
        const rib = new T.BoxGeometry(len * 0.96, 0.07, 0.13); rib.rotateZ(-s * a); rib.translate(s * S / 4, rise / 2 + 0.04, k);
        bag.add(rib, "#a94a2f", 0, h, 0, along ? Math.PI / 2 : 0);
      }
    }
    // windows and doors on the four sides
    const shutter = ["#3f6f6a", "#7a4a33", "#35507a", "#4a3b36"][Math.floor(R() * 4)];
    for (const [ax, sign] of [["x", 1], ["x", -1], ["z", 1], ["z", -1]]) {
      const span = ax === "x" ? d : w, n = Math.max(1, Math.floor(span / 1.35));
      for (let y = 0.35; y + 0.8 < h; y += 1.35) for (let i = 0; i < n; i++) {
        const u = -span / 2 + ((i + 0.5) * span) / n, door = y < 1 && R() < 0.3, hh = door ? 1.05 : 0.72, yy = door ? 0 : y;
        if (ax === "x") { bag.box(0.08, hh, 0.46, door ? shutter : INK, sign * (w / 2 + 0.02), yy, u); if (!door) bag.box(0.2, 0.08, 0.66, "#fbf4e6", sign * (w / 2 + 0.05), yy - 0.08, u); }
        else { bag.box(0.46, hh, 0.08, door ? shutter : INK, u, yy, sign * (d / 2 + 0.02)); if (!door) bag.box(0.66, 0.08, 0.2, "#fbf4e6", u, yy - 0.08, sign * (d / 2 + 0.05)); }
      }
    }
  }
  function building(group, x, z, w, h, d, o = {}) {
    const bag = new Bag();
    house(bag, w, h, d, o.wall || WALLS[Math.floor(R() * WALLS.length)], o.roof || ROOFS[Math.floor(R() * ROOFS.length)], o.flat);
    const m = bag.mesh(mat); m.position.set(x, 0, z); m.userData = { x, z, h, w, d }; group.add(m);
    return m;
  }
  function tree(group, x, z, s, kind) {
    const bag = new Bag();
    bag.cyl(0.14 * s, 0.1 * s, 1.1 * s, "#7a5640", 0, 0, 0, 8);
    const leaf = kind === "olive" ? ["#8e9b6e", "#a3ad7f"] : kind === "plane" ? ["#7f9a4a", "#93ad58"] : ["#4f7d46", "#629152"];
    for (const [a, b, c, r, k] of [[0, 1.55, 0, 0.82, 0], [0.45, 1.35, 0.2, 0.55, 1], [-0.42, 1.4, -0.25, 0.58, 1], [0.05, 2.0, -0.05, 0.5, 1]]) bag.add(new T.IcosahedronGeometry(r * s, 1), leaf[k], a * s, b * s, c * s, R() * 3);
    if (kind === "orange") for (let i = 0; i < 14; i++) { const a = R() * 6.28, e = R() * 1.2 + 0.1, r = 0.84 * s; bag.add(new T.IcosahedronGeometry(0.11 * s, 0), "#f7931e", Math.cos(a) * Math.cos(e) * r, 1.55 * s + Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r); }
    const m = bag.mesh(mat); m.position.set(x, 0, z); m.userData = { x, z, h: 2.4 * s, tree: true }; group.add(m);
    return m;
  }

  /* ---------- the town */
  let town;
  function buildTown() {
    town = new T.Group(); scene.add(town); seed = 7;
    for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) {
      const x0 = X[i] + widthX(i) / 2 + 0.9, x1 = X[i + 1] - widthX(i + 1) / 2 - 0.9, z0 = Z[j] + widthZ() / 2 + 0.9, z1 = Z[j + 1] - widthZ() / 2 - 0.9;
      const plaza = (X[i] === 13 && Z[j] === -36) || (X[i] === -13 && Z[j] === 3);
      if (plaza) { for (let k = 0; k < 7; k++) { const x = lerp(x0 + 1, x1 - 1, (k % 3) / 2), z = lerp(z0 + 1, z1 - 1, Math.floor(k / 3) / 2); add(tree(town, x, z, 1.15, "orange"), x, z, 1.15); } continue; }
      const nx = x1 - x0 > 7.5 ? 2 : 1, nz = z1 - z0 > 7 ? 2 : 1;
      const hero = X[i + 1] === -27 || X[i] === -27;
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const cw = (x1 - x0) / nx, cd = (z1 - z0) / nz, x = x0 + (a + 0.5) * cw, z = z0 + (b + 0.5) * cd;
        if (segDist(x, z, START[0], START[1], DEST[0], DEST[1]) < 6.4 && !(hero && z > 12)) continue; // the avenue
        const h = X[i + 1] === -27 && a === nx - 1 ? 5.6 + R() * 0.7 : X[i] === -27 && a === 0 ? 2.8 + R() * 1.2 : 3 + R() * 3.6;
        const w = cw - 0.25, d = cd - 0.25 - (R() < 0.3 ? 0.6 : 0);
        building(town, x, z, w, h, d);
        boxes.push([x - w / 2, x + w / 2, h, z - d / 2, z + d / 2]);
      }
    }
    // trees along the avenue and a few streets
    for (let k = 0.16; k < 0.9; k += 0.085) {
      const x = lerp(START[0], DEST[0], k), z = lerp(START[1], DEST[1], k), nxv = 0.81, nzv = 0.59;
      if (Z.some((v) => Math.abs(z - v) < 3) || X.some((v) => Math.abs(x - v) < 3)) continue;
      add(tree(town, x + nxv * 2.6, z + nzv * 2.6, 0.7, "orange"), x + nxv * 2.6, z + nzv * 2.6, 0.7);
    }
    for (const z of [-30, -4, 9, 22, 36]) { add(tree(town, -22.8, z, 0.95, "orange"), -22.8, z, 0.95); }
    for (const x of [-20, -7, 6, 19, 32]) for (const [dz, j] of [[1.3, 2], [-1.3, 5]]) add(tree(town, x + 2 * R(), Z[j] + dz, 0.65, "orange"), x, Z[j] + dz, 0.65);
    function add(m, x, z, s) { trees.push([x, 1.6 * s, z, 0.85 * s]); }
  }

  /* ---------- the ground, its pavements */
  let ground;
  function buildGround() {
    const bag = new Bag();
    bag.box(1000, 0.2, 1000, "#efc498", 0, -0.22, 0);
    for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) {
      const x0 = X[i] + widthX(i) / 2, x1 = X[i + 1] - widthX(i + 1) / 2, z0 = Z[j] + 2.2, z1 = Z[j + 1] - 2.2;
      bag.box(x1 - x0, 0.07, z1 - z0, "#f8e3c4", (x0 + x1) / 2, -0.02, (z0 + z1) / 2);
    }
    for (let z = -46; z < 44; z += 2.4) bag.box(0.22, 0.012, 1.2, "#fbeed6", -27, 0, z); // the line down the boulevard
    ground = bag.mesh(mat); scene.add(ground);
  }

  /* ---------- the walker: a small figure with a wide hat */
  let walker, legs;
  function buildWalker() {
    walker = new T.Group(); legs = [];
    const body = new Bag();
    body.add(new T.LatheGeometry([[0.001, 0], [0.34, 0], [0.27, 0.45], [0.2, 0.75], [0.001, 0.82]].map((p) => new T.Vector2(...p)), 24), "#ff4d1f", 0, 0.55, 0);
    body.add(new T.SphereGeometry(0.18, 20, 14), "#8a4f36", 0, 1.5, 0);
    body.cyl(0.42, 0.42, 0.06, "#fff3d6", 0, 1.6, 0, 28);
    body.cyl(0.21, 0.17, 0.2, "#fff3d6", 0, 1.64, 0, 24);
    body.box(0.2, 0.34, 0.34, "#22306b", -0.3, 0.72, -0.05);
    walker.add(body.mesh(mat));
    for (const s of [-1, 1]) { const g = new T.Group(); g.position.set(s * 0.12, 0.62, 0); const b = new Bag(); b.box(0.13, 0.6, 0.14, "#2a2350", 0, -0.62, 0); b.box(0.15, 0.09, 0.28, "#2a2350", 0, -0.62, 0.06); g.add(b.mesh(mat)); walker.add(g); legs.push(g); }
    scene.add(walker);
  }
  function placeWalker(x, z, dir, step, s) {
    walker.position.set(x, 0.05 + Math.abs(Math.sin(step * Math.PI)) * 0.08 * s, z); walker.rotation.y = dir; walker.scale.setScalar(s);
    legs[0].rotation.x = Math.sin(step * Math.PI) * 0.55; legs[1].rotation.x = -legs[0].rotation.x;
  }

  /* ---------- the destination pin */
  let pin;
  function buildPin() {
    const b = new Bag();
    b.add(new T.ConeGeometry(0.85, 2.4, 32), "#ff4d1f", 0, 1.2, 0, 0, Math.PI);
    b.add(new T.SphereGeometry(1.25, 40, 26), "#ff4d1f", 0, 2.9, 0);
    b.add(new T.SphereGeometry(0.5, 24, 16), "#fff6e4", 0, 3.95, 0);
    pin = b.mesh(mat); pin.position.set(DEST[0], 0, DEST[1]); scene.add(pin);
  }

  /* ---------- routes, computed against the same shade */
  function shaded(x, z, s) {
    const o = [x, 0.3, z], d = [s.x, s.y, s.z];
    for (const [x0, x1, h, z0, z1] of boxes) {
      let lo = 0, hi = 60; const mn = [x0, 0, z0], mx = [x1, h, z1]; let hit = true;
      for (let k = 0; k < 3; k++) { if (Math.abs(d[k]) < 1e-6) { if (o[k] < mn[k] || o[k] > mx[k]) { hit = false; break; } continue; } let a = (mn[k] - o[k]) / d[k], b = (mx[k] - o[k]) / d[k]; if (a > b) [a, b] = [b, a]; lo = Math.max(lo, a); hi = Math.min(hi, b); if (lo > hi) { hit = false; break; } }
      if (hit) return true;
    }
    for (const [cx, cy, cz, r] of trees) { const ox = cx - o[0], oy = cy - o[1], oz = cz - o[2], t = ox * d[0] + oy * d[1] + oz * d[2]; if (t > 0 && ox * ox + oy * oy + oz * oz - t * t < r * r) return true; }
    return false;
  }
  const nodes = [], edges = [];
  function buildGraph() {
    const node = (x, z) => { nodes.push([x, z]); edges.push([]); return nodes.length - 1; };
    const link = (a, b) => { const L = Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]); edges[a].push([b, L]); edges[b].push([a, L]); };
    const id = [];
    for (let i = 0; i < X.length; i++) { id[i] = []; for (let j = 0; j < Z.length; j++) { const ox = widthX(i) / 2 - (X[i] === -27 ? 1.6 : 0.6), oz = 1.6; id[i][j] = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => node(X[i] + a * ox, Z[j] + b * oz)); } }
    for (let i = 0; i < X.length; i++) for (let j = 0; j < Z.length; j++) {
      const c = id[i][j]; link(c[0], c[1]); link(c[1], c[2]); link(c[2], c[3]); link(c[3], c[0]);
      if (i < X.length - 1) { const n = id[i + 1][j]; link(c[1], n[0]); link(c[2], n[3]); }
      if (j < Z.length - 1) { const n = id[i][j + 1]; link(c[3], n[0]); link(c[2], n[1]); }
    }
    const near = (x, z) => nodes.reduce((best, p, k) => (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(nodes[best][0] - x, nodes[best][1] - z) ? k : best), 0);
    const a = node(START[0] + 2.8, START[1]), b = node(DEST[0] - 1.6, DEST[1] + 1.6);
    for (const k of [a, b]) { const p = nodes[k]; nodes.map((q, n) => [Math.hypot(q[0] - p[0], q[1] - p[1]), n]).filter(([d, n]) => n !== k && n < a && d < 8).sort((u, v) => u[0] - v[0]).slice(0, 3).forEach(([, n]) => link(k, n)); }
    let last = a;
    for (let i = 1; i < 9; i++) { const n = node(lerp(nodes[a][0], nodes[b][0], i / 9), lerp(nodes[a][1], nodes[b][1], i / 9)); link(last, n); last = n; }
    link(last, b);
    nodes.start = a; nodes.end = b;
  }
  function dijkstra(cost) {
    const n = nodes.length, dist = Array(n).fill(Infinity), prev = Array(n).fill(-1), done = Array(n).fill(false);
    dist[nodes.start] = 0;
    for (;;) {
      let u = -1; for (let k = 0; k < n; k++) if (!done[k] && dist[k] < Infinity && (u < 0 || dist[k] < dist[u])) u = k;
      if (u < 0 || u === nodes.end) break; done[u] = true;
      for (const [v, L] of edges[u]) { const d = dist[u] + cost(u, v, L); if (d < dist[v]) { dist[v] = d; prev[v] = u; } }
    }
    const path = []; for (let k = nodes.end; k >= 0; k = prev[k]) path.unshift(nodes[k]);
    return path;
  }
  const length = (p) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
  const offAxis = (a, b) => segDist((nodes[a][0] + nodes[b][0]) / 2, (nodes[a][1] + nodes[b][1]) / 2, START[0], START[1], DEST[0], DEST[1]); // the route stays on the screen of the phone
  function coolRoute(h) {
    const s = sunAt(h), memo = new Map();
    return dijkstra((a, b, L) => {
      const key = a < b ? a * 1e4 + b : b * 1e4 + a;
      if (!memo.has(key)) { const n = Math.max(2, Math.ceil(L / 1.4)); let lit = 0; for (let i = 0; i < n; i++) { const k = (i + 0.5) / n; if (!shaded(lerp(nodes[a][0], nodes[b][0], k), lerp(nodes[a][1], nodes[b][1], k), s)) lit++; } memo.set(key, L * (1 + (4 * lit) / n) * (1 + 0.2 * Math.max(0, offAxis(a, b) - 21))); }
      return memo.get(key);
    });
  }
  const sunShare = (path, h) => { const s = sunAt(h); let lit = 0, all = 0; for (let i = 1; i < path.length; i++) for (let k = 0; k < 10; k++) { const u = (k + 0.5) / 10, L = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]) / 10; all += L; if (!shaded(lerp(path[i - 1][0], path[i][0], u), lerp(path[i - 1][1], path[i][1], u), s)) lit += L; } return lit / all; };

  /* a ribbon on the ground, cut at `k` of its length */
  function ribbon(color, width, y, order) {
    const m = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial({ color, side: T.DoubleSide, depthTest: false, depthWrite: false, transparent: true }));
    m.renderOrder = order; m.frustumCulled = false; scene.add(m);
    let was = "";
    m.set = (path, k, w = width, dash = 0) => {
      m.visible = k > 0.001 && !!path; if (!m.visible) return;
      const key = `${path.id}|${k.toFixed(4)}|${w.toFixed(3)}`; if (key === was) return; was = key;
      const total = length(path) * k, pos = [];
      const quad = (ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, px = (-dz / L) * w / 2, pz = (dx / L) * w / 2; pos.push(ax + px, y, az + pz, bx + px, y, bz + pz, bx - px, y, bz - pz, ax + px, y, az + pz, bx - px, y, bz - pz, ax - px, y, az - pz); };
      const disc = (x, z) => { for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.2832, b = ((i + 1) / 16) * 6.2832; pos.push(x, y, z, x + Math.cos(a) * w / 2, y, z + Math.sin(a) * w / 2, x + Math.cos(b) * w / 2, y, z + Math.sin(b) * w / 2); } };
      let done = 0;
      for (let i = 1; i < path.length && done < total; i++) {
        const [ax, az] = path[i - 1], [bx, bz] = path[i], L = Math.hypot(bx - ax, bz - az); if (!L) continue;
        const u = Math.min(1, (total - done) / L);
        if (dash) for (let d = Math.floor(done / dash) * dash; d < done + L * u; d += dash) { const a = Math.max(0, (d - done) / L), b = Math.min(u, (d + dash * 0.55 - done) / L); if (b > a) quad(lerp(ax, bx, a), lerp(az, bz, a), lerp(ax, bx, b), lerp(az, bz, b)); }
        else { disc(ax, az); quad(ax, az, lerp(ax, bx, u), lerp(az, bz, u)); disc(lerp(ax, bx, u), lerp(az, bz, u)); }
        done += L;
      }
      m.geometry.dispose(); m.geometry = new T.BufferGeometry(); m.geometry.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    };
    return m;
  }
  const along = (path, k) => { let d = length(path) * clamp(k); for (let i = 1; i < path.length; i++) { const [ax, az] = path[i - 1], [bx, bz] = path[i], L = Math.hypot(bx - ax, bz - az); if (d <= L || i === path.length - 1) { const u = L ? d / L : 0; return [lerp(ax, bx, u), lerp(az, bz, u), Math.atan2(bx - ax, bz - az)]; } d -= L; } return [...path[0], 0]; };

  /* ---------- the three cities: one square each, buildings that rise */
  const cities = [];
  function cityGroup(cx, name, o) {
    const g = new T.Group(); g.position.set(cx, 0, 0); scene.add(g); seed = o.seed;
    const floor = new Bag();
    floor.cyl(17, 17, 0.05, o.floor, 0, -0.02, 0, 4); // replaced below by the square
    floor.p.length = floor.n.length = floor.c.length = 0;
    floor.box(150, 0.03, 90, o.floor, 0, 0, 0);
    for (let x = -30; x <= 30; x += 3) floor.box(0.08, 0.012, 60, o.line, x, 0.03, 0);
    for (let z = -30; z <= 30; z += 3) floor.box(60, 0.012, 0.08, o.line, 0, 0.031, z);
    const fm = floor.mesh(mat); g.add(fm); fm.userData.floor = true;
    for (let i = -4; i <= 4; i++) for (let j = -3; j <= 2; j++) {
      const x = i * 7.6 + (R() - 0.5), z = j * 7.6 - 1 + (R() - 0.5);
      if (Math.abs(x) < 12 && z > -9) continue;
      if (Math.abs(x) < 8 && z > -16) continue;
      building(g, x, z, 5.2 + R(), 2.6 + R() * (z < -8 ? 4.4 : 2.2), 5 + R(), { wall: o.walls[Math.floor(R() * o.walls.length)], roof: o.roofs[Math.floor(R() * o.roofs.length)], flat: o.flat });
    }
    for (const [x, z, s] of o.trees) tree(g, x, z, s, o.tree);
    const mark = new Bag(); o.landmark(mark);
    const m = mark.mesh(mat); m.userData = { x: 0, z: -6, mark: true }; g.add(m);
    cities.push(g); return g;
  }
  const arch = (w, h, thick, gap, gh) => { // a wall with a round opening
    const s = new T.Shape().moveTo(-w / 2, 0).lineTo(-gap / 2, 0).lineTo(-gap / 2, gh).absarc(0, gh, gap / 2, Math.PI, 0, true).lineTo(gap / 2, 0).lineTo(w / 2, 0).lineTo(w / 2, h).lineTo(-w / 2, h).closePath();
    const g = new T.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 32 }); g.translate(0, 0, -thick / 2); return g;
  };
  function buildCities() {
    cityGroup(300, "Seville", { seed: 41, floor: "#efc49a", line: "#e2ae82", walls: ["#f8efdc", "#f2c46f", "#e9a06c", "#fbf6ea"], roofs: ["#c25a35", "#d16f43"], tree: "orange",
      trees: [[-7.5, -2, 1.5], [-9, 3.5, 1.3], [7.5, -2, 1.5], [9, 3.5, 1.3], [-6, -9, 1.1], [6.5, -9, 1.1]],
      landmark: (b) => { // a bell tower
        b.box(4.6, 11, 4.6, "#e3a96a", 0, 0, -7); for (let y = 2; y < 10; y += 2.3) for (const x of [-1, 1]) b.box(0.6, 1.2, 0.1, "#5a3426", x, y, -4.66);
        b.box(5.2, 0.5, 5.2, "#fbf0da", 0, 11, -7); b.add(arch(3.8, 3.4, 3.8, 1.9, 1.6), "#f0d3a4", 0, 11.5, -7); b.box(4.3, 0.4, 4.3, "#fbf0da", 0, 14.9, -7);
        b.box(2.6, 2.2, 2.6, "#e3a96a", 0, 15.3, -7); b.box(3, 0.3, 3, "#fbf0da", 0, 17.5, -7); b.cyl(1.2, 0.5, 1.6, "#c25a35", 0, 17.8, -7, 4); b.cyl(0.12, 0.12, 1.2, "#8a6a30", 0, 19.3, -7, 8); b.add(new T.SphereGeometry(0.4, 16, 10), "#d9a63a", 0, 20.7, -7); } });
    cityGroup(600, "Athens", { seed: 57, floor: "#e8bd90", line: "#d9a97c", walls: ["#fbf7ee", "#f4ecdc", "#efe0c6", "#fbf7ee"], roofs: ["#c7673f"], flat: true, tree: "olive",
      trees: [[-8, 1, 1.4], [8, 1.5, 1.5], [-9.5, -5, 1.2], [9.5, -5, 1.2], [-11, 5, 1.1], [11, 6, 1.1]],
      landmark: (b) => { // a temple on its rock
        b.cyl(10.5, 8.2, 3.2, "#b98a66", 0, 0, -9, 9); b.box(12.6, 0.5, 7, "#f3e4c6", 0, 3.2, -9); b.box(12, 0.4, 6.4, "#f8ecd2", 0, 3.7, -9);
        for (let i = 0; i < 8; i++) for (const z of [-6.4, -11.6]) b.cyl(0.46, 0.38, 4.8, "#fbf1da", -5.25 + i * 1.5, 4.1, z, 14);
        for (const x of [-5.25, 5.25]) for (let k = 1; k < 4; k++) b.cyl(0.46, 0.38, 4.8, "#fbf1da", x, 4.1, -6.4 - k * 1.3, 14);
        b.box(12.2, 1, 6.4, "#f3e2c0", 0, 8.9, -9);
        const s = new T.Shape().moveTo(-6.3, 0).lineTo(6.3, 0).lineTo(0, 1.9).closePath(), g = new T.ExtrudeGeometry(s, { depth: 6.6, bevelEnabled: false }); g.translate(0, 0, -3.3); b.add(g, "#fbf1da", 0, 9.9, -9); } });
    cityGroup(900, "Montpellier", { seed: 73, floor: "#eccdA2", line: "#dcb489", walls: ["#f3dfb4", "#ecd09a", "#f7e8c6", "#e8c690"], roofs: ["#b9583a", "#cb6c45"], tree: "plane",
      trees: [[-7.5, -7, 1.9], [-8.5, -1.5, 1.8], [-10, 4.5, 1.6], [7.5, -7, 1.9], [8.5, -1.5, 1.8], [10, 4.5, 1.6]],
      landmark: (b) => { // the stone arch
        b.add(arch(9.6, 9, 3.6, 4.2, 4.4), "#efd7a6", 0, 0, -7); b.box(10.6, 0.6, 4.4, "#fbeccb", 0, 9, -7); b.box(9.2, 1.8, 3.4, "#efd7a6", 0, 9.6, -7); b.box(10, 0.45, 4, "#fbeccb", 0, 11.4, -7);
        for (const x of [-3.7, -2.7, 2.7, 3.7]) { b.cyl(0.3, 0.25, 6.6, "#fbeccb", x, 0.6, -4.95, 12); b.box(0.75, 0.6, 0.75, "#fbeccb", x, 0, -4.95); b.box(0.75, 0.35, 0.75, "#fbeccb", x, 7.2, -4.95); } } });
  }
  /* each building of a set rises with its distance from the middle. k 0..1 rising, f 0..1 sinking */
  const wave = (group, up, down) => group.children.forEach((m) => {
    if (m.userData.floor) return;
    const d = Math.hypot(m.userData.x, m.userData.z + 6) / 40, a = back(clamp((up - d * 0.5) / 0.5)), b = smooth(clamp((down - d * 0.4) / 0.6));
    m.scale.y = Math.max(0.001, a * (1 - b)); m.visible = a * (1 - b) > 0.002;
  });

  /* ---------- the name, in volume */
  const NAME = new T.Group();
  let letters = [];
  function buildName() {
    const S = () => new T.Shape(), U_ = S().moveTo(0, 10).lineTo(0, 4).absarc(4, 4, 4, Math.PI, 2 * Math.PI, false).lineTo(8, 10).lineTo(5.3, 10).lineTo(5.3, 4).absarc(4, 4, 1.3, 0, Math.PI, true).lineTo(2.7, 10).closePath();
    const M = S().moveTo(0, 0).lineTo(0, 10).lineTo(3.1, 10).lineTo(5, 6.2).lineTo(6.9, 10).lineTo(10, 10).lineTo(10, 0).lineTo(7.4, 0).lineTo(7.4, 5.4).lineTo(5, 1.2).lineTo(2.6, 5.4).lineTo(2.6, 0).closePath();
    const B = S().moveTo(0, 0).lineTo(0, 10).lineTo(4.6, 10).absarc(4.6, 7.4, 2.6, Math.PI / 2, -Math.PI / 2, true).lineTo(4.9, 4.8).absarc(4.9, 2.4, 2.4, Math.PI / 2, -Math.PI / 2, true).lineTo(0, 0);
    const hole = (s, x0, y0, x1, y1) => { const r = (y1 - y0) / 2, h = new T.Path().moveTo(x0, y0).lineTo(x1 - r, y0).absarc(x1 - r, y0 + r, r, -Math.PI / 2, Math.PI / 2, false).lineTo(x0, y1).closePath(); s.holes.push(h); };
    hole(B, 2.7, 2.1, 5.4, 3.9); hole(B, 2.7, 6.2, 5.2, 7.9);
    const Rr = S().moveTo(0, 0).lineTo(0, 10).lineTo(4.4, 10).absarc(4.4, 6.8, 3.2, Math.PI / 2, -0.9, true).lineTo(8, 0).lineTo(5, 0).lineTo(3.2, 3.6).lineTo(2.7, 3.6).lineTo(2.7, 0).closePath();
    hole(Rr, 2.7, 5.8, 5.2, 7.8);
    const A = S().moveTo(0, 0).lineTo(3.1, 10).lineTo(6.3, 10).lineTo(9.4, 0).lineTo(6.6, 0).lineTo(6, 2.1).lineTo(3.4, 2.1).lineTo(2.8, 0).closePath();
    A.holes.push(new T.Path().moveTo(4.05, 4.3).lineTo(5.35, 4.3).lineTo(4.7, 6.6).closePath());
    let x = 0; const list = [[U_, 8], [M, 10], [B, 7.3], [Rr, 8], [A, 9.4]], total = list.reduce((s, l) => s + l[1], 0) + 4 * 0.9;
    seed = 131;
    const roofs = [[[1.3, 7.5], [6.6, 4]], [[1.5, 8], [8.5, 2]], [[1.3, 1.2], [1.4, 8.6]], [[1.4, 8.8], [6, 1]], [[1.6, 1.2], [4.7, 8.6]]];
    const fronts = [[3.4, 4.6], [1.3, 8.7], [1.2, 3, 4.8], [1.3, 6.5], [1.4, 8]];
    letters = list.map(([shape, w], i) => {
      const g = new T.ExtrudeGeometry(shape, { depth: 6, bevelEnabled: false, curveSegments: 48 }); g.rotateX(-Math.PI / 2); g.translate(0, 0, 5);
      const b = new Bag(); b.add(g, "#ffedc9");
      for (const [rx, ry] of roofs[i]) { b.box(0.9, 0.55, 0.9, "#f6c98f", rx, 6, 5 - ry); b.box(0.7, 0.05, 0.7, "#c8623c", rx, 6.55, 5 - ry); }
      for (const u of fronts[i]) for (const yy of [0.7, 2.6, 4.4]) { b.box(0.7, 1.0, 0.1, "#3a2b28", u, yy, 5.03); b.box(0.95, 0.12, 0.24, "#fbf4e6", u, yy - 0.12, 5.08); }
      const m = b.mesh(mat); m.position.set(x - total / 2, 0, 0); x += w + 0.9; NAME.add(m); return m;
    });
    const floor = new Bag(); floor.box(400, 0.04, 400, "#f2a766", 0, -0.01, 0);
    for (let k = -90; k <= 90; k += 4.5) { floor.box(0.07, 0.012, 200, "#e8975a", k, 0.03, 0); floor.box(200, 0.012, 0.07, "#e8975a", 0, 0.031, k); }
    const fm = floor.mesh(mat); NAME.add(fm); NAME.userData.floor = fm;
    // houses far behind and aside, so that the letters stand in a town
    seed = 91;
    NAME.userData.back = [];
    for (const [x0, z0] of [[-31, -8], [-30, 0], [31, -9], [30, 0], [-21, -12], [-10, -12], [1, -13], [12, -12], [23, -12], [-32, 9], [33, 10]]) NAME.userData.back.push(building(NAME, x0, z0, 5 + R() * 1.6, 2 + R() * 2, 4.4 + R()));
    for (const [x0, z0, s] of [[-27, 16, 1.4], [28, 18, 1.5], [-31, 22, 1.1]]) NAME.userData.back.push(tree(NAME, x0, z0, s, "orange"));
    NAME.position.set(-300, 0, 0); scene.add(NAME);
  }

  /* ---------- camera and light */
  function look(c, sx = 960, sy = 540) {
    const fov = 20, dist = c.span / (2 * Math.tan((fov / 2) * RAD) * (W / H));
    const p = c.pitch * RAD, y = c.yaw * RAD;
    camera.fov = fov; camera.near = Math.max(1, dist - 250); camera.far = dist + 600;
    camera.position.set(c.x + Math.sin(y) * Math.cos(p) * dist, Math.sin(p) * dist, c.z + Math.cos(y) * Math.cos(p) * dist);
    camera.lookAt(c.x, 0, c.z);
    camera.setViewOffset(W, H, W / 2 - sx, H / 2 - sy, W, H);
    camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  }
  function light(s, cx, cz, reach, soft = 1.6, low = 0) {
    U.sun.value.copy(s); U.soft.value = soft; U.low.value = low;
    Object.assign(sunCam, { left: -reach, right: reach, top: reach, bottom: -reach }); sunCam.updateProjectionMatrix();
    sunCam.position.set(cx + s.x * 160, s.y * 160, cz + s.z * 160); sunCam.lookAt(cx, 0, cz); sunCam.updateMatrixWorld();
    U.mtx.value.multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse);
  }
  const flats = [];
  function render() {
    // shade: everything solid seen from the sun
    const hidden = flats.filter((m) => m.visible); hidden.forEach((m) => (m.visible = false));
    scene.overrideMaterial = depthMat; renderer.setRenderTarget(depthRT); renderer.clear(); renderer.render(scene, sunCam);
    scene.overrideMaterial = null; hidden.forEach((m) => (m.visible = true));
    renderer.setRenderTarget(null); renderer.render(scene, camera);
  }
  const screen = (x, y, z) => { const v = new T.Vector3(x, y, z).project(camera); return [(v.x * 0.5 + 0.5) * W, (0.5 - v.y * 0.5) * H]; };

  function build(canvas) {
    init(canvas); buildGround(); buildTown(); buildWalker(); buildPin(); buildGraph(); buildCities(); buildName();
  }
  return { boxes, build, render, look, light, screen, sunAt, ribbon, flats, along, coolRoute, dijkstra, length, sunShare, nodes, wave, placeWalker,
    get walker() { return walker; }, get pin() { return pin; }, get town() { return town; }, get ground() { return ground; }, get cities() { return cities; }, NAME, get letters() { return letters; },
    START, DEST, M_PER_U, lerp, clamp, smooth, inOut, out, back, scene: () => scene };
})();
