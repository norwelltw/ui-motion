/* film.js: the camera. Every frame is the mean of N renders, each with its own instant, point of the lens, pixel, and rays of light. */
(() => {
  const T = window.THREE, S = window.SCORE, K = window.Shade, G = window.Stage, U = K.U;
  const canvas = document.querySelector("#film canvas"), WIDTH = 1920, HEIGHT = 1080, FPS = 60, LEN = S.T.end, SHUTTER = 0.55;
  const r = new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  r.setPixelRatio(1); r.setSize(WIDTH, HEIGHT, false); r.outputColorSpace = T.LinearSRGBColorSpace; r.toneMapping = T.NoToneMapping; r.autoClear = true;
  const eye = new T.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 400), glassEye = new T.PerspectiveCamera(30, WIDTH / HEIGHT, 0.1, 400);
  const near = { minFilter: T.NearestFilter, magFilter: T.NearestFilter }, f32 = { type: T.FloatType, format: T.RedFormat, ...near };
  const one = new T.WebGLRenderTarget(WIDTH, HEIGHT, { type: T.HalfFloatType }), sum = new T.WebGLRenderTarget(WIDTH, HEIGHT, { type: T.FloatType, depthBuffer: false, ...near });
  const wet = new T.WebGLRenderTarget(WIDTH / 2, HEIGHT / 2, { type: T.HalfFloatType }), halo = new T.WebGLRenderTarget(WIDTH >> 2, HEIGHT >> 2, { type: T.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const kT = new T.WebGLRenderTarget(3072, 3072, f32), sT = new T.WebGLRenderTarget(2048, 2048, f32);
  const cube = (n, o) => { const c = new T.WebGLCubeRenderTarget(n, o); return { c, cam: new T.CubeCamera(0.05, 200, c) }; };
  const lampC = cube(1024, { type: T.FloatType, ...near }), seeBig = cube(1024, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }), seeSmall = cube(256, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter });
  const gT = new T.WebGLRenderTarget(2048, 2048, { type: T.HalfFloatType, depthBuffer: false }), bgT = new T.WebGLRenderTarget(WIDTH, HEIGHT, { type: T.HalfFloatType }), backT = new T.WebGLRenderTarget(WIDTH, HEIGHT, { type: T.FloatType, ...near });
  for (const c of [lampC.cam, seeBig.cam, seeSmall.cam]) c.children.forEach((k) => k.layers.enable(1));
  U.gD.value = gT.texture; U.kD.value = kT.texture; U.sD.value = sT.texture; U.lD.value = lampC.c.texture; U.uWet.value = wet.texture;
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flat = new T.Scene(), ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; flat.add(quad);
  const vs = "varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }", off = { depthTest: false, depthWrite: false };
  const add = new T.ShaderMaterial({ vertexShader: vs, uniforms: { m: { value: one.texture } }, fragmentShader: "uniform sampler2D m; varying vec2 v; void main() { gl_FragColor = vec4(clamp(texture2D(m, v).rgb, 0., 14.), 1.); }", ...off, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendEquation: T.AddEquation });
  const bright = new T.ShaderMaterial({ vertexShader: vs, uniforms: { m: { value: sum.texture }, n: { value: 1 } }, ...off, fragmentShader: "uniform sampler2D m; uniform float n; varying vec2 v; void main() { vec3 c = texture2D(m, v).rgb / n; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(1., 2.6, l), 1.); }" });
  const develop = new T.ShaderMaterial({ vertexShader: vs, uniforms: { m: { value: sum.texture }, h: { value: halo.texture }, n: { value: 1 }, seed: { value: 0 }, flatness: { value: 0 } }, ...off, fragmentShader: `uniform sampler2D m, h; uniform float n, seed, flatness; varying vec2 v;
    float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
    vec3 curve(vec3 x) { vec3 a = max(x - .72, 0.); return min(x, .72) + .28 * (1. - exp(-a / .28)); }
    void main() { vec3 c = texture2D(m, v).rgb / n, s = vec3(0.); vec2 px = 1. / vec2(480., 270.);
      for (int l = 0; l < 6; l++) for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) s += textureLod(h, v + vec2(x, y) * px * exp2(float(l)), float(l)).rgb * float((2 - x * x) * (2 - y * y)) / 16. * (l < 3 ? .5 : 1.);
      c += s * .055 * (1. - flatness); vec2 q = v - .5; c *= 1. - .20 * dot(q, q) * (1. - flatness);
      float l = max(c.r, max(c.g, c.b)); vec3 k = curve(c); if (l > .72) k = mix(k, c / l * curve(vec3(l)).x, .55);
      k = mix(12.92 * k, 1.055 * pow(max(k, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, k));
      k += (noise(gl_FragCoord.xy + seed * 5.588) - .5) * (.014 * (1. - flatness) + .004); gl_FragColor = vec4(k, 1.); }` });

  const halton = (i, b) => { let f = 1, o = 0; while (i > 0) { f /= b; o += f * (i % b); i = Math.floor(i / b); } return o; };
  const A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), sunCam = new T.OrthographicCamera(-1, 1, 1, -1, 1, 140); sunCam.layers.enable(1); eye.layers.enable(1); glassEye.layers.enable(1);
  function sun(target, M, dir, at, half) { // a depth map from one direction, over what the camera looks at
    sunCam.left = sunCam.bottom = -half; sunCam.right = sunCam.top = half; sunCam.up.set(0, Math.abs(dir.y) > 0.98 ? 0 : 1, Math.abs(dir.y) > 0.98 ? 1 : 0); sunCam.position.copy(at).addScaledVector(dir, 70); sunCam.lookAt(at); sunCam.updateProjectionMatrix(); sunCam.updateMatrixWorld();
    M.multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse); G.scene.overrideMaterial = K.depth; r.setRenderTarget(target); r.setClearColor(0xffffff, 1); G.glass.forEach((g) => g.list.forEach((m) => { m.visible = g.u < 0.35; })); r.clear(); r.render(G.scene, sunCam); G.scene.overrideMaterial = null; G.glass.forEach((g) => g.list.forEach((m) => { m.visible = true; }));
    if (target === kT && U.uStain.value) { r.setRenderTarget(gT); r.clear(); sunCam.layers.set(1); G.glass.forEach((g) => g.list.forEach((m) => { m.visible = g.u >= 0.35; m.material = g.tint; })); r.render(G.scene, sunCam); sunCam.layers.enable(0); G.glass.forEach((g) => g.list.forEach((m) => { m.visible = true; m.material = g.mat; })); }
  }
  const ground = G.scene.getObjectByName("ground"), cheap = (on) => G.glass.forEach((g) => { g.mat.uniforms.uCheap.value = on; });
  { const a = S.W.night, n = 6; for (let i = 0; i < n; i++) U.uNeo.value[i].set(S.mix(a.x0 + 0.8, a.x1 - 0.8, i / (n - 1)), 1.5, 0.75); }
  const FOCUS = [[0, 0], [4.5, 0], [5.2, 1.6], [6.2, 0], [10, 0], [10.6, 1.5], [12.4, 1.5], [13.2, 0], [17.4, 0], [18.2, 2.6], [20.8, 2.6], [21.4, 4], [22.9, 5.2], [24.2, 4.5], [25.6, 1], [33, 0.8]];
  const focusZ = (t) => { let i = 0; while (i < FOCUS.length - 2 && t >= FOCUS[i + 1][0]) i++; return S.mix(FOCUS[i][1], FOCUS[i + 1][1], S.smooth(S.seg(t, FOCUS[i][0], FOCUS[i + 1][0]))); };

  function pass(t, i, n) {
    const L = S.light(t), cam = S.camera(t), a = halton(i + 1, 2), b = halton(i + 1, 3), c = halton(i + 1, 5), d = halton(i + 1, 7);
    G.pose(t); G.scene.updateMatrixWorld();
    U.uTime.value = t; U.uPass.value = i; U.uFlat.value = L.flat; U.uNeoC.value.set(5.2, 0.62, 1.25).multiplyScalar(L.neon * L.night); U.uEdge.value = S.edges(t); const crystal = t >= S.T.glass && t < 7.4; U.uStain.value = crystal ? 1 : 0; const day = 1 - L.night; U.uDay.value = 0.012 + 0.988 * day; U.uGlass.value = S.glassy(t); U.uBall.value.copy(G.hero.position);
    // the key light, a disc in the sky; the sky, a dome
    const ph = 6.2832 * a, ra = 0.055 * Math.sqrt(b); A.set(...S.sunDir(t)).normalize(); B.set(0.8, 0, 0.6); C.crossVectors(A, B).normalize(); B.crossVectors(C, A); A.addScaledVector(B, ra * Math.cos(ph)).addScaledVector(C, ra * Math.sin(ph)).normalize(); U.kL.value.copy(A);
    const y = 0.06 + 0.94 * ((i + d) / n), q = Math.sqrt(1 - y * y), az = 6.2832 * ((i * 0.61803398875 + 0.13) % 1); U.sL.value.set(q * Math.cos(az), y, q * Math.sin(az));
    const low = S.sunDir(t)[1], kI = 2.35 * day * (1 + 1.25 * S.clamp((0.8 - low) / 0.53)), sI = 1.62 * day; U.kC.value.set(kI, kI * 0.972, kI * 0.925); U.sC.value.set(sI * 0.95, sI, sI * 1.06); U.uAmb.value.set(0.62, 0.62, 0.65).multiplyScalar(day).add(B.set(0.034, 0.050, 0.120).multiplyScalar(L.night));
    U.uLamp.value.copy(G.hero.position).add(B.set((a - 0.5), (b - 0.5), (c - 0.5)).multiplyScalar(S.R * 0.9)); const lp = L.lamp * 5.2; U.uLampC.value.set(lp, lp * 0.74, lp * 0.44);
    const at = C.set(cam.aim[0], 0, S.clamp(cam.aim[2], -2, 4)), glass = U.uGlass.value > 0;
    G.detail(false); cheap(1); ground.visible = false; G.hero.visible = !(L.lamp > 0 && L.night > 0.99);
    if (day > 0.001) { sun(kT, U.kM.value, U.kL.value, at, 23); sun(sT, U.sM.value, U.sL.value, at, 26); }
    if (L.lamp > 0) { G.hero.visible = false; G.scene.overrideMaterial = K.reach; r.setClearColor(0xffffff, 1); const k = lampC.cam; r.setClearColor(new T.Color(1e4, 1e4, 1e4), 1); k.position.copy(U.uLamp.value); k.update(r, G.scene); G.scene.overrideMaterial = null; }
    ground.visible = true; r.setClearColor(0x000000, 1);
    if (glass) { const w = t > 3.3 && t < 6.2 ? seeBig : seeSmall; G.hero.visible = false; if (w === seeBig ? i % 3 === 0 : i === 0) { w.cam.position.copy(G.hero.position); w.cam.update(r, G.scene); } K.marble.uniforms.uSee.value = w.c.texture; K.marble.uniforms.uPlane.value = 0.42; }
    G.hero.visible = true; G.detail(true); cheap(0);
    // the eye: a point of the lens, a point of the pixel, the plane of focus kept still
    A.set(...cam.eye); B.set(...cam.aim); eye.position.copy(A); eye.up.set(0, 1, 0); eye.fov = cam.fov; eye.lookAt(B); eye.updateProjectionMatrix(); eye.updateMatrixWorld();
    const fw = new T.Vector3(), rt = new T.Vector3(), up = new T.Vector3(); eye.matrixWorld.extractBasis(rt, up, fw); fw.negate(); const D = Math.max(1, (focusZ(t) - A.z) / fw.z);
    const lr = cam.lens * Math.sqrt((i + 0.5) / n), la = i * 2.39996323, dx = lr * Math.cos(la), dy = lr * Math.sin(la), pr = eye.projectionMatrix.elements;
    eye.position.addScaledVector(rt, dx).addScaledVector(up, dy); eye.updateMatrixWorld(); pr[8] = (-pr[0] * dx) / D + ((a - 0.5) * 2) / WIDTH; pr[9] = (-pr[5] * dy) / D + ((b - 0.5) * 2) / HEIGHT; eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    // the water: the same picture from under the floor
    if (t > 6.2 && t < 14.4) { const g = glassEye; g.matrixAutoUpdate = false; g.position.copy(eye.position); g.matrixWorld.copy(eye.matrixWorld).premultiply(new T.Matrix4().makeScale(1, -1, 1)); g.matrixWorldInverse.copy(g.matrixWorld).invert(); g.matrixWorldAutoUpdate = false; g.projectionMatrix.copy(eye.projectionMatrix); ground.visible = false; r.setClearColor(new T.Color(0.004, 0.007, 0.03).lerp(new T.Color(0.27, 0.72, 0.90), day), 1); r.setRenderTarget(wet); const gl = r.getContext(); G.scene.traverse((o) => { if (o.material) o.material.side = T.DoubleSide; }); U.uClip.value = 1; cheap(1); r.clear(); r.render(G.scene, g); cheap(0); U.uClip.value = 0; ground.visible = true; r.setClearColor(0x000000, 1); }
    if (crystal) { // the picture without the glass, then the far side of the glass
      eye.layers.set(0); r.setRenderTarget(bgT); r.clear(); r.render(G.scene, eye); eye.layers.set(1); G.scene.overrideMaterial = K.backs; r.setClearColor(0x000000, 0); r.setRenderTarget(backT); r.clear(); r.render(G.scene, eye); G.scene.overrideMaterial = null; r.setClearColor(0x000000, 1); eye.layers.enable(0);
      const vp = new T.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse); for (const g of G.glass) { const q = g.mat.uniforms; q.uBg.value = bgT.texture; q.uBack.value = backT.texture; q.uVP.value.copy(vp); } }
    r.setRenderTarget(one); r.clear(); r.render(G.scene, eye);
    quad.material = add; r.setRenderTarget(sum); r.autoClear = false; r.render(flat, ortho); r.autoClear = true;
  }
  function draw(t) {
    const f = Math.round(t * FPS), n = Math.round((window.__kPasses || window.POINT.passes) * (t > 3.45 && t < 6.1 ? 2.5 : t > 21.1 && t < 21.7 ? 2 : t > 7.2 && t < 9.8 ? 2 : 1)); // the glass, the kick, the polished floor of the night: more rays
    r.setRenderTarget(sum); r.setClearColor(0x000000, 0); r.clear();
    for (let i = 0; i < n; i++) pass(Math.min(LEN, t + (SHUTTER * ((i * 0.618034 + 0.5) % 1)) / FPS), i, n);
    bright.uniforms.n.value = develop.uniforms.n.value = n; develop.uniforms.seed.value = f % 64; develop.uniforms.flatness.value = S.light(t).flat;
    quad.material = bright; r.setRenderTarget(halo); r.render(flat, ortho); quad.material = develop; r.setRenderTarget(null); r.render(flat, ortho);
  }
  const tl = gsap.timeline({ paused: true }); tl.set({}, {}, LEN); let drawn = "", busy = false;
  const paint = () => { canvas.setAttribute("aria-label", S.reads(tl.time())); const f = Math.round(tl.time() * FPS), key = `${f} ${window.__kPasses || window.POINT.passes}`; if (busy || !loaded || window.__kMeasure || key === drawn) return; busy = true; try { draw(Math.min(tl.time(), LEN - 1 / FPS)); drawn = key; } finally { busy = false; } };
  tl.eventCallback("onUpdate", paint); window.__draw = (t) => { drawn = ""; draw(t); r.getContext().finish(); };
  window.__timelines = window.__timelines || {}; window.__timelines.film = tl; // at once: a player that opens the page looks for it before the crowd has loaded
  let loaded = false; const ready = () => { loaded = true; window.__ready = true; if (!window.__kMeasure) paint(); };
  window.POINT.crowd ? G.crowd(window.POINT.crowd).then(ready) : ready();
})();
