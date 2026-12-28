/* film.js: the shots, the light of the night, the camera that accumulates its passes, and the words. */
(() => {
  const T = window.THREE, W = window.World, Shade = window.Shade, U = Shade.U;
  const root = document.getElementById("film"), canvas = root.querySelector("canvas");
  const WIDTH = 1920, HEIGHT = 1080, FPS = 60, LEN = 15;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k;
  const ease = (k) => { k = clamp(k); return k * k * (3 - 2 * k); }, out = (k) => 1 - Math.pow(1 - clamp(k), 3);
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const r = new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  r.setPixelRatio(1); r.setSize(WIDTH, HEIGHT, false); r.outputColorSpace = T.LinearSRGBColorSpace;

  const scene = new T.Scene(), eye = new T.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 600);
  const mats = { cloth: Shade.cloth(), pillow: Shade.pillow(), piping: Shade.solid("#cfc8ba", { rough: 0.7, coat: 0.01 }), rail: Shade.solid("#b9b4ac", { rough: 0.25, metal: 0.9 }), wood: Shade.solid("#3a2a1e", { rough: 0.75, coat: 0.01 }) };
  const tx = W.build(scene, mats);
  U.hTex.value = tx.height; U.pTex.value = tx.pillow;
  const train = window.Train.build(scene, Shade);
  const dome = new T.Mesh(new T.SphereGeometry(300, 48, 24), Shade.dome()); dome.frustumCulled = false; scene.add(dome);

  /* ---------- the lights of one night: the moon, then the sun, in the same slot */
  const dir = (az, el) => V(Math.sin(az * Math.PI / 180) * Math.cos(el * Math.PI / 180), Math.sin(el * Math.PI / 180), Math.cos(az * Math.PI / 180) * Math.cos(el * Math.PI / 180));
  const SKIES = {
    night: { az: -128, el: 24, key: [0.24, 0.4, 0.85], zen: [0.006, 0.012, 0.045], hor: [0.03, 0.058, 0.16], bounce: [0.012, 0.02, 0.05], win: [5.4, 2.55, 0.8], expo: 1.0, fog: 0.006 },
    moon:  { az: -112, el: 22, key: [0.17, 0.3, 0.68], zen: [0.006, 0.013, 0.05], hor: [0.028, 0.056, 0.16], bounce: [0.008, 0.015, 0.042], win: [6.2, 2.9, 0.9], expo: 1.04, fog: 0.004 },
    blue:  { az: 112, el: 9, key: [0.3, 0.24, 0.5], zen: [0.022, 0.042, 0.14], hor: [0.16, 0.12, 0.24], bounce: [0.03, 0.03, 0.065], win: [4.6, 2.2, 0.7], expo: 1.02, fog: 0.007 },
    dawn:  { az: 104, el: 11, key: [3.0, 1.36, 0.58], zen: [0.035, 0.065, 0.21], hor: [0.42, 0.18, 0.18], bounce: [0.13, 0.08, 0.075], win: [3.0, 1.4, 0.45], expo: 0.95, fog: 0.006 },
    day:   { az: -74, el: 15, key: [2.7, 1.9, 1.2], zen: [0.16, 0.24, 0.48], hor: [0.8, 0.6, 0.48], bounce: [0.17, 0.14, 0.13], win: [4.2, 1.9, 0.5], expo: 0.74, fog: 0.003 },
  };
  const sun = (az, el) => U.uKeyDir.value.copy(dir(az, el)); // the hold: the low morning sun travels over the folds
  let expo = 1;
  function light(a, b = a, k = 0) {
    const A = SKIES[a], B = SKIES[b], m = (p) => (Array.isArray(A[p]) ? A[p].map((v, i) => mix(v, B[p][i], k)) : mix(A[p], B[p], k));
    U.uKeyDir.value.copy(dir(m("az"), m("el"))); U.uKeyCol.value.setRGB(...m("key")); U.uZen.value.setRGB(...m("zen")); U.uHor.value.setRGB(...m("hor"));
    U.uBounce.value.setRGB(...m("bounce")); U.uWin.value.setRGB(...m("win")); U.uFog.value = m("fog"); expo = m("expo");
    const w = m("win"); U.uHead.value.setRGB(w[0] * 1.7, w[1] * 2.1, w[2] * 3);
    train.mats.glass.uniforms.lit.value = 0.55 + 0.45 * Math.min(1, w[0] / 5);
  }

  /* ---------- the shots. u: seconds since the cut. Each returns the camera: eye, at, fov, lens (aperture), focus (a point). */
  const P = (x, up = 0, side = 0) => V(x, W.rideY(x) + up, W.pathZ(x) + side);
  const carMid = (head, i) => W.at(head - train.offs[i]);
  const along = (head, i) => W.at(head - train.offs[i] + 1).sub(W.at(head - train.offs[i] - 1)).normalize();
  const SHOTS = [
    { a: 0, b: 2.5, run(u) { // low in the folds: the night train comes over the hill towards us
      light("night"); const head = W.sOf(-14.4) + 3.5 * u; train.place(head, U, 1);
      const k = ease(u / 2.5), e = P(-5.3 + 0.5 * k, 1.85 - 0.3 * k, 3.6 - 0.2 * k), at = P(-12.2 + 0.9 * k, 0.6 + 0.2 * k, -0.45);
      return { eye: e, at, fov: 33, lens: 0.06, focus: W.at(clamp(head + 1.9, W.sOf(-13), W.sOf(-8.5))).add(V(0, 0.75, 0.4)) }; } },
    { a: 2.5, b: 5, run(u) { // from above: it is a bed, and a line of warm windows crosses it
      light("moon"); const head = W.sOf(-1.5) + 3.4 * u; train.place(head, U, 1);
      const k = out(u / 2.5), at = V(-7.5 + 2.4 * k, -0.4, -1.5);
      const e = V(-20 + 3 * k, 22 - 2.2 * k, 23 - 1.8 * k);
      return { eye: e, at, fov: 36, lens: 0.11, focus: P(-9, 0.6) }; } },
    { a: 5, b: 7, run(u) { // against the glass: berths, lamps, rivets; the bed streams past
      light("night", "moon", 0.6); const head = W.sOf(-9) + 2.6 * u; train.place(head, U, 1);
      const m = carMid(head, 2), f = along(head, 2), s = V(-f.z, 0, f.x).normalize();
      const x = -0.75 + 0.62 * u;
      const e = m.clone().addScaledVector(f, x + 0.85 - 0.12 * u).addScaledVector(s, 2.3).add(V(0, 1.22, 0)), at = m.clone().addScaledVector(f, x - 0.05).addScaledVector(s, 0.46).add(V(0, 0.93, 0));
      return { eye: e, at, fov: 31, lens: 0.035, focus: at }; } },
    { a: 7, b: 9, run(u) { // under the pillow, window after window
      light("moon"); const head = W.sOf(17) + 8.8 * u; train.place(head, U, 1);
      const k = ease(u / 2), e = V(-6.6 + 1.9 * k, W.rideY(0) + 3.3 - 0.5 * k, 9.6 - 1.4 * k), at = V(2.4 + 0.8 * k, W.rideY(3) + 1.5, -0.4);
      return { eye: e, at, fov: 33, lens: 0.06, focus: P(2.6, 0.9, 0.5) }; } },
    { a: 9, b: 12, run(u) { // the other side: the night turns, the train comes out
      light(u < 1.1 ? "blue" : "blue", "dawn", ease((u - 0.5) / 1.9)); const head = W.sOf(14.6) + 4.3 * u + 0.25 * u * u; train.place(head, U, 1);
      const k = ease(u / 3), e = V(27.5 - 1.2 * k, W.rideY(22) + 1.5 + 0.9 * k, 5.6 + 1.2 * k), at = V(16.8 + 2.0 * k, W.rideY(18) + 1.15, -0.2);
      return { eye: e, at, fov: 34, lens: 0.07, focus: W.at(clamp(head + 1.6, W.sOf(17.2), W.sOf(22.5))).add(V(0, 0.8, 0.3)) }; } },
    { a: 12, b: 15.001, run(u) { // morning: the whole train under the name
      light("dawn", "day", ease(u / 1.4)); sun(mix(104, -116, ease(u / 1.4)) + 90 * ease((u - 1.0) / 2.0), mix(11, 9, ease(u / 1.4)) + 3 * ease((u - 1.0) / 2.0)); train.mats.glass.uniforms.lit.value = 2.3; const head = W.sOf(45.2) + 0.75 * u; train.place(head, U, 1);
      const k = out(u / 4), c = V(W.at(head - train.offs[3]).x + 0.3, W.rideY(32), 0);
      const e = V(c.x - 1.2 + 1.2 * k, c.y + 15.5 - 1.2 * k, 41 - 2.6 * k), at = V(c.x, c.y + 0.4, -5.0);
      return { eye: e, at, fov: 26.4 - 2.2 * out(u / 4), lens: 0.09, focus: V(c.x, c.y + 0.6, 0.5) }; } },
  ];
  const shotAt = (t) => SHOTS.find((s) => t < s.b) || SHOTS[SHOTS.length - 1];

  /* ---------- the camera: the mean of `passes` renders, each with its own instant, point of the lens, pixel and ray of light */
  const one = new T.WebGLRenderTarget(WIDTH, HEIGHT, { type: T.HalfFloatType }), sum = new T.WebGLRenderTarget(WIDTH, HEIGHT, { type: T.FloatType, depthBuffer: false });
  const halo = new T.WebGLRenderTarget(WIDTH >> 2, HEIGHT >> 2, { type: T.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flat = new T.Scene(), ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; flat.add(quad);
  const vs = "varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }", off = { depthTest: false, depthWrite: false };
  const stack = new T.ShaderMaterial({ vertexShader: vs, uniforms: { m: { value: one.texture } }, fragmentShader: "uniform sampler2D m; varying vec2 v; void main() { vec3 c = texture2D(m, v).rgb; c = min(max(c, 0.), 30.); gl_FragColor = vec4(c, 1.); }", blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, transparent: true, ...off });
  const bright = new T.ShaderMaterial({ vertexShader: vs, uniforms: { m: { value: sum.texture }, n: { value: 1 } }, fragmentShader: "uniform sampler2D m; uniform float n; varying vec2 v; void main() { vec3 c = texture2D(m, v).rgb / n; gl_FragColor = vec4(min(c * smoothstep(1.1, 2.6, max(c.r, max(c.g, c.b))), 6.), 1.); }", ...off });
  const develop = new T.ShaderMaterial({ vertexShader: vs, uniforms: { m: { value: sum.texture }, h: { value: halo.texture }, n: { value: 1 }, expo: { value: 1 }, seed: { value: 0 } }, ...off, fragmentShader: `uniform sampler2D m, h; uniform float n, expo, seed; varying vec2 v;
    float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
    void main() {
      vec3 c = texture2D(m, v).rgb / n;
      vec3 s = vec3(0.); vec2 px = 1. / vec2(480., 270.);
      for (int l = 1; l < 6; l++) for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) s += textureLod(h, v + vec2(x, y) * px * exp2(float(l)), float(l)).rgb * float((2 - x * x) * (2 - y * y)) / 16.;
      c += s * .022;
      vec2 q = v - .5; c *= expo * (1. - .5 * dot(q, q));
      c = clamp(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0., 1.);
      c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
      float g = noise(gl_FragCoord.xy + seed * vec2(37., 17.)) + noise(gl_FragCoord.yx + seed * vec2(11., 53.)) - 1.;
      gl_FragColor = vec4(c + g * .011, 1.);
    }` });
  const halton = (i, b) => { let f = 1, q = 0; for (i += 1; i > 0; i = Math.floor(i / b)) { f /= b; q += f * (i % b); } return q; };
  const hash = (a) => { const x = Math.sin(a * 127.1) * 43758.5453; return x - Math.floor(x); };

  function draw(t) {
    const frame = Math.round(t * FPS), now = frame / FPS, shot = shotAt(now + 1e-6), n = window.__kMeasure && !window.__kManual ? 1 : window.__kPasses || window.NUIT.passes;
    const open = 0.5 / FPS, right = V(), up = V(), seed = hash(frame + 1);
    r.setRenderTarget(sum); r.setClearColor(0, 0); r.clear();
    for (let k = 0; k < n; k++) {
      const at = clamp(now + ((k + 0.5) / n - 0.5) * open, shot.a, shot.b - 1e-4);
      const c = shot.run(at - shot.a);
      U.uPass.value = k + (frame % 61) * 0.37;
      eye.fov = c.fov; eye.position.copy(c.eye); eye.lookAt(c.at); eye.updateMatrixWorld(true);
      const focus = -c.focus.clone().applyMatrix4(eye.matrixWorldInverse).z;
      right.setFromMatrixColumn(eye.matrixWorld, 0); up.setFromMatrixColumn(eye.matrixWorld, 1);
      // the aperture: a disc, visited along a spiral whose order owes nothing to time
      const kk = Math.floor(halton(k, 2) * n), rad = Math.sqrt((kk + 0.5) / n) * c.lens, th = kk * 2.39996 + seed * 6.283, dx = Math.cos(th) * rad, dy = Math.sin(th) * rad;
      eye.position.addScaledVector(right, dx).addScaledVector(up, dy); eye.updateMatrixWorld(true);
      eye.near = 0.1; eye.updateProjectionMatrix(); const M = eye.projectionMatrix.elements;
      M[8] += (-M[0] * dx) / focus + ((halton(k, 3) - 0.5) * 2) / WIDTH; M[9] += (-M[5] * dy) / focus + ((halton(k, 5) - 0.5) * 2) / HEIGHT;
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      r.setRenderTarget(one); r.setClearColor(0, 1); r.clear(); r.render(scene, eye);
      r.setRenderTarget(sum); r.autoClear = false; quad.material = stack; r.render(flat, ortho); r.autoClear = true;
    }
    bright.uniforms.n.value = develop.uniforms.n.value = n; develop.uniforms.expo.value = expo; develop.uniforms.seed.value = frame % 97;
    quad.material = bright; r.setRenderTarget(halo); r.render(flat, ortho);
    quad.material = develop; r.setRenderTarget(null); r.render(flat, ortho);
  }

  const tl = gsap.timeline({ paused: true });
  tl.set({}, {}, LEN);
  window.Words.build(tl);
  let drawn = -1, busy = false;
  const paint = () => {
    const f = Math.round(tl.time() * FPS), key = `${f} ${window.__kPasses || window.NUIT.passes}`;
    if (busy || window.__kManual || window.__kMeasure || key === drawn) return;
    busy = true; try { draw(Math.min(tl.time(), LEN - 1 / FPS)); drawn = key; } finally { busy = false; }
  };
  tl.eventCallback("onUpdate", paint);
  window.__draw = (t) => { drawn = -1; draw(t); };
  window.__timelines = { film: tl };
  paint();
})();
