/* studio.js: a product photographed. One softbox, a seamless paper, lacquer and chrome that reflect the studio.
   A camera for kit/stage.js: load it after stage.js. Guide: references/stage.md, "A product photographed".

     const look = Studio.look({ paper: "#1531e6" });
     const S = Stage.film({ camera: Studio.camera({ look }) });
     S.start(async () => {
       const pot = S.turned([[0, 0], [1.2, 0], [1.2, 2], [0, 2.3]], { material: Studio.matter("enamel", "#d01507") });
       S.frame((t) => { look.feet = [{ at: pot, hex: "#d01507" }]; });
       window.__timelines = { film: S.tl };
     });

   Studio.matter(kind, hex)   enamel, chrome, metal, rubber, satin: the material of a volume, as { material } in its options.
   Studio.camera({ look, passes, shutter })
     passes    renders averaged for one frame: 40, or (t) => number to give a fast spin 96 and the rest 40
     shutter   degrees of exposure: 180 is half the interval between two frames
   look: read at every pass, so the film writes it when it wants.
     paper     the hex of the seamless paper, printed exactly
     face      "wall" or "floor": the face of the paper that is exposed to give that hex (floor: seen from above)
     key       { yaw, pitch, w, h, power, room }: the softbox, its centre and its size in degrees. room: the yaw of what shiny
               things reflect, when it must not turn with the lamp
     dome      the light of the whole room
     fall      { x, y, z, amount }: the paper darkens away from this point
     feet      [{ at: volume, hex }]: up to four volumes whose colour bounces on the paper at their foot
     mirror    the strength of the soft reflection in the floor, 0 for none
     bands     null, or { at: [x, x, x], paper: [four hex], grow: [four lengths], fromZ, base }: four papers side by side, cut
               at these x; grow: each one has only unrolled that far from z = fromZ, base is seen elsewhere
     print     null, or { id, plane: "wall" or "floor", rect: [u0, v0, u1, v1], draw(g), home }: printed on the paper itself, in
               units of the set: u is x, v is y on the wall and -z on the floor. Drawn once for each id. To slide the sheet,
               move rect and give home, the rect it was drawn in. */
window.Studio = (() => {
  const T = window.THREE, RAD = Math.PI / 180, GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const halton = (i, b) => { let f = 1, r = 0; for (i += 1; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };
  const hash = (n, s) => { const x = Math.sin(n * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x); };
  const toward = (yaw, pitch) => new T.Vector3(Math.sin(yaw * RAD) * Math.cos(pitch * RAD), Math.sin(pitch * RAD), Math.cos(yaw * RAD) * Math.cos(pitch * RAD));

  /* ---------- matters */
  const under = { value: new T.Color(0, 0, 0) }; // what the floor sends back up
  const MATTERS = {
    enamel: { roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.055, specularIntensity: 0.12, relief: 0.016 },
    chrome: { metalness: 1, roughness: 0.14, relief: 0.004 },
    metal: { metalness: 0.6, roughness: 0.3, relief: 0.006 },
    rubber: { roughness: 0.6 },
    satin: { roughness: 0.4 },
  };
  function matter(kind, hex) {
    const { relief = 0, ...p } = MATTERS[kind], m = new T.MeshPhysicalMaterial({ ...p, color: new T.Color(hex) });
    m.shadowSide = T.FrontSide; m.userData.kind = kind;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { under, relief: { value: relief } });
      s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 vObj; varying float vUp; void main() { vObj = position;")
        .replace("#include <project_vertex>", "#include <project_vertex>\n vUp = (modelMatrix * vec4(transformed, 1.)).y;");
      const bump = "vec3(noise3(vObj * 9.), noise3(vObj * 9. + 17.), noise3(vObj * 9. + 41.)) * relief";
      s.fragmentShader = s.fragmentShader.replace("void main() {", `varying vec3 vObj; varying float vUp; uniform vec3 under; uniform float relief;
        float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float noise3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z) - .5; }
        void main() {`)
        .replace("#include <clearcoat_normal_fragment_begin>", `normal = normalize(normal + ${bump});\n#include <clearcoat_normal_fragment_begin>\n#ifdef USE_CLEARCOAT\n clearcoatNormal = normalize(clearcoatNormal + ${bump});\n#endif`)
        .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
          irradiance = under * (.5 - .5 * inverseTransformDirection(geometryNormal, viewMatrix).y) * exp(-max(vUp, 0.) * .55) * PI;`) // the sky is the dome light, pass after pass; only the floor comes from here
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
          reflectedLight.directSpecular = vec3(0.); // highlights are the studio reflected, never a sampled point
          #ifdef USE_CLEARCOAT
            clearcoatSpecularDirect = vec3(0.);
          #endif
          float seen = clamp(directLight.color.g / max(directionalLights[1].color.g, 1e-4), 0., 1.); // 1 = the dome light of this pass reaches here
          reflectedLight.indirectSpecular *= mix(.5, 1.2, seen);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= mix(.6, 1.15, seen);
          #endif`);
    };
    m.customProgramCacheKey = () => "studio";
    return m;
  }

  const look = (o = {}) => ({ paper: "#e9e6df", bands: null, face: "wall", dome: 0.45, feet: [], mirror: 0.1, print: null, ...o,
    key: { yaw: -74, pitch: 30, w: 30, h: 26, power: 2.7, ...o.key }, fall: { x: 0, y: 2, z: -7, amount: 0.3, ...o.fall } });

  /* ---------- the camera: ctx is given by Stage.film */
  const camera = ({ look, passes = 40, shutter = 180 }) => (ctx) => {
    const { canvas, W, H, FPS, LEN, scene, eye, lens, cam, tl, pose } = ctx;
    const r = new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    r.setPixelRatio(1); r.setSize(W, H, false); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap;
    const one = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType }), sum = new T.WebGLRenderTarget(W, H, { type: T.FloatType, depthBuffer: false });
    const glass = new T.WebGLRenderTarget(W >> 1, H >> 1, { type: T.HalfFloatType });
    ctx.lights.forEach((l) => scene.remove(l));
    const key = new T.DirectionalLight(), dome = new T.DirectionalLight();
    [key, dome].forEach((l) => { l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0004; scene.add(l, l.target); });

    /* The sweep: floor, quarter round, wall. */
    const depth = 7, R = 2.2, profile = [[80, 0]];
    for (let k = 0; k <= 24; k++) { const a = (k / 24) * (Math.PI / 2); profile.push([-depth + R - Math.sin(a) * R, R - Math.cos(a) * R]); }
    profile.push([-depth, 90]);
    const g = new T.BufferGeometry(), v = [], ix = [];
    profile.forEach(([z, y], i) => { v.push(-120, y, z, 120, y, z); if (i) { const a = i * 2; ix.push(a - 2, a - 1, a, a, a - 1, a + 1); } });
    g.setAttribute("position", new T.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals();
    const blank = new T.CanvasTexture(Object.assign(document.createElement("canvas"), { width: 2, height: 2 }));
    const u = {
      band: { value: [0, 1, 2, 3].map(() => new T.Color()) }, bandAt: { value: new T.Vector3() }, bandOn: { value: 0 }, nominal: { value: 1 },
      grow: { value: new T.Vector4(99, 99, 99, 99) }, fromZ: { value: 0 }, base: { value: new T.Color() },
      print: { value: blank }, rect: { value: new T.Vector4(0, 0, 1, 1) }, wall: { value: 1 }, inked: { value: 0 },
      fallAt: { value: new T.Vector3() }, fall: { value: 0 }, foot: { value: [0, 1, 2, 3].map(() => new T.Vector3()) }, tint: { value: [0, 1, 2, 3].map(() => new T.Color(0, 0, 0)) },
      glass: { value: glass.texture }, mirror: { value: 0 }, jit: { value: new T.Vector2() }, res: { value: new T.Vector2(W, H) },
    };
    /* The paper: its hex goes back through the film curve, so that it prints exactly where the key and the dome both reach it. */
    const paper = new T.MeshLambertMaterial({ color: "#ffffff" }); paper.shadowSide = T.FrontSide;
    paper.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 at; void main() {").replace("#include <project_vertex>", "#include <project_vertex>\n at = (modelMatrix * vec4(transformed, 1.)).xyz;");
      s.fragmentShader = s.fragmentShader.replace("void main() {", `varying vec3 at; uniform sampler2D print, glass; uniform vec4 rect; uniform vec3 bandAt, band[4], tint[4], foot[4], fallAt; uniform vec4 grow; uniform float fromZ; uniform vec3 base; uniform float bandOn, nominal, wall, inked, fall, mirror; uniform vec2 jit, res;
        vec3 unfilm(vec3 y) { y = clamp(y, 0., .985); vec3 A = 2.51 - y * 2.43, B = .03 - y * .59; return (-B + sqrt(B * B + 4. * A * y * .14)) / (2. * A); }
        void main() {`)
        .replace("#include <opaque_fragment>", `vec3 col = band[0];
          if (bandOn > .5) col = at.x < bandAt.x ? band[0] : at.x < bandAt.y ? band[1] : at.x < bandAt.z ? band[2] : band[3];
          if (bandOn > .5) { int c = at.x < bandAt.x ? 0 : at.x < bandAt.y ? 1 : at.x < bandAt.z ? 2 : 3; // a band shot out from the foot of its object
            if (abs(at.z - at.y - fromZ) > grow[c]) col = base; }
          if (inked > .5) { vec2 q = (vec2(at.x, mix(-at.z, at.y, wall)) - rect.xy) / (rect.zw - rect.xy);
            vec4 p = texture2D(print, q); // read everywhere: inside an "if", the edge of the sheet picks the smallest mip and draws a line
            float in_ = step(0., q.x) * step(q.x, 1.) * step(0., q.y) * step(q.y, 1.) * (wall > .5 ? step(at.z, -4.) : step(at.y, .05)); col = mix(col, p.rgb, p.a * in_); }
          float shade = reflectedLight.directDiffuse.g / nominal;
          vec3 back = unfilm(col) * shade * (1. - fall * smoothstep(3., 17., length(at - fallAt)));
          for (int i = 0; i < 4; i++) { vec2 d = at.xz - foot[i].xy; back += tint[i] * foot[i].z * exp(-dot(d, d) / 7.) * exp(-at.y * 1.2) * .16; }
          if (mirror > 0. && at.y < .02) { vec4 m = texture2D(glass, gl_FragCoord.xy / res + jit); float near = 0.; for (int i = 0; i < 4; i++) near = max(near, foot[i].z * exp(-max(length(at.xz - foot[i].xy) - 1.6, 0.) * .7));
            back = mix(back, m.rgb, mirror * near * m.a); }
          gl_FragColor = vec4(back, 1.);`);
    };
    const floor = new T.Mesh(g, paper); floor.receiveShadow = true; floor.frustumCulled = false; scene.add(floor);

    const prints = new Map();
    const inked = (p) => {
      if (!prints.has(p.id)) {
        const [u0, v0, u1, v1] = p.home || p.rect, k = Math.min(4096 / (u1 - u0), 4096 / (v1 - v0));
        const c = Object.assign(document.createElement("canvas"), { width: Math.round((u1 - u0) * k), height: Math.round((v1 - v0) * k) }), q = c.getContext("2d");
        q.setTransform(k, 0, 0, -k, -u0 * k, v1 * k); p.draw(q);
        prints.set(p.id, Object.assign(new T.CanvasTexture(c), { colorSpace: T.SRGBColorSpace, anisotropy: 16 }));
      }
      return prints.get(p.id);
    };

    /* What shiny things reflect: a dim room, the floor in its colour, one tall gradient strip, one thin hard strip, black between, a soft roof. */
    const pmrem = new T.PMREMGenerator(r), rooms = new Map();
    const room = (hex, k) => {
      const id = `${hex} ${k.yaw.toFixed(0)} ${k.pitch.toFixed(0)}`;
      if (rooms.has(id)) return rooms.get(id).texture;
      const s = new T.Scene(), vs = "varying vec2 q; varying vec3 d; void main() { q = uv; d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }";
      s.add(new T.Mesh(new T.SphereGeometry(50, 48, 32), new T.ShaderMaterial({ side: T.BackSide, vertexShader: vs, uniforms: { f: { value: new T.Color(hex) } }, fragmentShader: "uniform vec3 f; varying vec3 d; void main() { float y = normalize(d).y; vec3 up = vec3(mix(.3, .12, smoothstep(0., .3, y)) + .22 * smoothstep(.35, .9, y)); gl_FragColor = vec4(mix(mix(f, vec3(dot(f, vec3(.3, .6, .1))), .6) * .5, up, smoothstep(-.06, .05, y)), 1.); }" })));
      const panel = (yaw, pitch, w, h, power, soft, grad, dist = 20) => {
        const p = new T.Mesh(new T.PlaneGeometry(w, h), new T.ShaderMaterial({ side: T.DoubleSide, transparent: true, depthWrite: false, vertexShader: vs, uniforms: { p: { value: power }, e: { value: soft }, f: { value: grad } }, fragmentShader: "uniform float p, e, f; varying vec2 q; void main() { vec2 d = min(q, 1. - q) * 2.; float a = smoothstep(0., e, d.x) * smoothstep(0., e, d.y); gl_FragColor = vec4(vec3(p * mix(1. - f, 1., q.y * q.y)), a); }" }));
        p.position.copy(toward(yaw, pitch)).multiplyScalar(dist); p.lookAt(0, 0, 0); s.add(p);
      };
      panel(k.yaw + 16, 14, 7.5, 30, 13, 0.75, 0.94);        // the tall strip, bright at the top, gone at the bottom
      panel(60, 10, 0.8, 30, 14, 0.08, 0.15);                 // the thin hard strip
      panel(34, 8, 8, 34, 0.004, 0.25, 0, 19.5);             // the black flag between them
      panel(k.yaw * 0.4, 58, 24, 9, 2.4, 0.8, 0.3, 22);      // the roof softbox
      panel(-128, 20, 4, 24, 3.5, 0.4, 0.4);                 // a rim, behind on the key side
      panel(152, 24, 14, 10, 1.1, 0.8, 0.3);                 // the far wall, for the chrome
      panel(-14, -3, 9, 1.6, 1.6, 0.7, 0);                  // a low white card in front, so that chrome has something light to show
      const made = pmrem.fromScene(s, 0.01); rooms.set(id, made);
      return made.texture;
    };

    const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flatScene = new T.Scene(), flatEye = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; flatScene.add(quad);
    const vertexShader = "varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }", off = { depthTest: false, depthWrite: false, toneMapped: false };
    const stack = new T.ShaderMaterial({ vertexShader, uniforms: { m: { value: one.texture } }, fragmentShader: "uniform sampler2D m; varying vec2 v; void main() { gl_FragColor = vec4(min(texture2D(m, v).rgb, 16.), 1.); }", blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, transparent: true, ...off });
    const develop = new T.ShaderMaterial({ vertexShader, uniforms: { m: { value: sum.texture }, n: { value: 1 } }, ...off, fragmentShader: `uniform sampler2D m; uniform float n; varying vec2 v;
      void main() { vec3 x = texture2D(m, v).rgb / n; vec3 c = clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.);
        c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
        gl_FragColor = vec4(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255., 1.); }` });

    /* One pass: the lights, the paper and its print, as the timeline has them now. */
    const spot = new T.Vector3();
    const dress = (ku, kv, du, dv) => {
      const L = look, k = L.key, papers = L.bands ? L.bands.paper : [L.paper, L.paper, L.paper, L.paper], yaw = k.yaw + (ku - 0.5) * k.w, pitch = k.pitch + (kv - 0.5) * k.h;
      const y = mix(0.04, 1, du), a = dv * Math.PI * 2, q = Math.sqrt(1 - y * y), from = new T.Vector3(Math.cos(a) * q, y, Math.sin(a) * q);
      const reach = Math.max(6, cam.high * 1.1);
      for (const [light, dir, power] of [[key, toward(yaw, pitch), k.power], [dome, from, L.dome]]) {
        light.target.position.set(cam.x, Math.max(0, cam.y * 0.5), cam.z); light.position.copy(light.target.position).addScaledVector(dir, 50); light.intensity = Math.PI * power; light.target.updateMatrixWorld();
        const s = light.shadow.camera; if (s.right !== reach) { s.left = s.bottom = -reach; s.right = s.top = reach; s.near = 1; s.far = 120; s.updateProjectionMatrix(); light.shadow.normalBias = reach * 0.002; }
      }
      const c = toward(k.yaw, k.pitch), onWall = L.face === "wall";
      u.nominal.value = k.power * Math.max(0.12, onWall ? c.z : c.y) + L.dome * (onWall ? 0.3 : 0.5);
      papers.forEach((hex, i) => u.band.value[i].set(hex)); u.bandOn.value = L.bands ? 1 : 0;
      if (L.bands) { u.bandAt.value.set(...L.bands.at); u.grow.value.set(...(L.bands.grow || [99, 99, 99, 99])); u.fromZ.value = L.bands.fromZ || 0; u.base.value.set(L.bands.base || "#000000"); }
      floor.position.z = L.face === "floor" ? -30 : 0; // seen from above, the quarter round must be out of the picture
      u.inked.value = L.print ? 1 : 0; if (L.print) { u.print.value = inked(L.print); u.rect.value.set(...L.print.rect); u.wall.value = L.print.plane === "wall" ? 1 : 0; }
      u.fallAt.value.set(L.fall.x, L.fall.y, L.fall.z); u.fall.value = L.fall.amount; u.mirror.value = L.mirror;
      u.foot.value.forEach((f, i) => { const t = L.feet[i]; f.set(0, 0, 0); u.tint.value[i].setRGB(0, 0, 0); if (!t) return; t.at.node.getWorldPosition(spot); f.set(spot.x, spot.z, Math.max(0, 1 - Math.max(0, spot.y) * 0.3)); u.tint.value[i].set(t.hex); });
      under.value.set(L.bands ? "#808080" : L.paper).multiplyScalar(0.34 * (k.power * c.y + L.dome * 0.5));
      scene.environment = room(L.bands ? "#3a3438" : L.paper, k.room === undefined ? k : { yaw: k.room, pitch: k.pitch });
    };
    const mix = (a, b, t) => a + (b - a) * t;

    return (t) => {
      const frame = Math.round(t * FPS), seed = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => hash(frame + 1, s));
      const draw = (k, base, s) => (halton(k, base) + seed[s]) % 1;
      const open = shutter / 360 / FPS, count = window.__kPasses || (!tl.paused() ? 4 : typeof passes === "function" ? passes(t) : passes); // playing: a draft
      develop.uniforms.n.value = count;
      r.setRenderTarget(sum); r.setClearColor(0, 0); r.clear();
      for (let k = 0; k < count; k++) {
        const at = Math.min(LEN - 1e-4, Math.max(0, t + ((k + seed[0]) / count - 0.5) * open));
        tl.time(at, true); pose(at, t); scene.updateMatrixWorld(true);
        dress(draw(k, 3, 1), draw(k, 5, 2), draw(k, 7, 3), draw(k, 11, 4));
        const q = Math.sqrt(draw(k, 13, 5)) * cam.blur, a = k * GOLDEN + seed[6] * 6.283, dx = Math.cos(a) * q, dy = Math.sin(a) * q, sharp = lens.far + cam.focus, P = eye.projectionMatrix.elements;
        eye.position.copy(lens.eye).addScaledVector(lens.right, dx).addScaledVector(lens.up, dy); eye.updateMatrixWorld(true);
        P[8] += (-P[0] * dx) / sharp + ((draw(k, 17, 7) - 0.5) * 2) / W; P[9] += (-P[5] * dy) / sharp + ((draw(k, 19, 8) - 0.5) * 2) / H;
        eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
        if (look.mirror > 0) { // the floor's reflection: the whole set upside down, without the paper
          floor.visible = false; scene.scale.y = -1; scene.updateMatrixWorld(true);
          r.setRenderTarget(glass); r.setClearColor(0, 0); r.clear(); r.render(scene, eye);
          floor.visible = true; scene.scale.y = 1; scene.updateMatrixWorld(true);
        }
        const s = Math.sqrt(draw(k, 23, 1)) * 0.012; u.jit.value.set(Math.cos(a * 3) * s * H / W, Math.sin(a * 3) * s);
        r.setRenderTarget(one); r.setClearColor(0, 1); r.clear(); r.render(scene, eye);
        r.setRenderTarget(sum); r.autoClear = false; quad.material = stack; r.render(flatScene, flatEye); r.autoClear = true;
      }
      tl.time(t, true); pose(Math.min(t, LEN - 1e-4), t);
      quad.material = develop; r.setRenderTarget(null); r.render(flatScene, flatEye);
    };
  };

  return { camera, look, matter, MATTERS };
})();
