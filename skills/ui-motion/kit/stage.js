/* stage.js - a photo studio in the page: real volumes, real light, a real lens, seekable frame by frame.

   A film frame is not drawn once but `passes` times, and averaged. Each pass moves the lamp inside its softbox, picks another
   piece of sky, another point of the lens and another instant of the open shutter. The mean has what a single WebGL pass
   lacks: soft shadows that tighten at the contact, ambient occlusion, depth of field, motion blur and clean edges.

   Needs gsap, kit/motion.js, kit/vendor/three.min.js; kit/vendor/cannon.min.js only for S.fall(). Read references/stage.md first.
   Units: the frame is 9 high at the point the camera looks at. x right, y up, z toward the viewer, y = 0 is the floor. Angles in degrees. */
window.Stage = (() => {
  const T = window.THREE, RAD = Math.PI / 180, GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const mix = (a, b, k) => a + (b - a) * k;
  const halton = (i, base) => { let f = 1, r = 0; for (i += 1; i > 0; i = Math.floor(i / base)) { f /= base; r += f * (i % base); } return r; };

  /* ---------- tone: exact under the knee, then a soft shoulder. The ground goes through the inverse, so its hex comes out untouched. */
  const KNEE = 0.72;
  const toneBack = (y) => (y <= KNEE ? y : KNEE - (1 - KNEE) * Math.log(1 - (Math.min(y, 0.996) - KNEE) / (1 - KNEE)));
  /** "italic 800 Archivo" + 200 → "italic 800 200px Archivo", what a canvas wants. */
  const sized = (font = "800 Archivo", px) => { const m = font.match(/^((?:(?:normal|italic|oblique|bold|\d{3})\s+)*)(.+)$/); return `${m[1]}${px}px ${/^["']/.test(m[2]) || m[2].includes(",") ? m[2] : `"${m[2]}"`}`; };
  const WALLS = new T.Color(0.75, 0.75, 0.75);
  const flat = (hex) => { const c = new T.Color(hex); return new T.Color(toneBack(c.r), toneBack(c.g), toneBack(c.b)); };

  /* ---------- shapes: anything a canvas can draw becomes a distance field, and the field becomes a relief */

  /** field(draw, w, h, detail): `draw(ctx)` paints a w × h shape (its own units, y down); → distances in those units on a grid, positive inside. */
  function field(draw, w, h, detail) {
    const OVER = 4, cell = Math.max(w, h) / detail, nx = Math.ceil(w / cell) + 5, ny = Math.ceil(h / cell) + 5;
    const canvas = Object.assign(document.createElement("canvas"), { width: nx * OVER, height: ny * OVER });
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.setTransform(OVER / cell, 0, 0, OVER / cell, 2.5 * OVER, 2.5 * OVER);
    draw(g);
    const W = nx * OVER, fine = kDistance(kCoverage(canvas), W, ny * OVER), d = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let sum = 0;
      for (let y = 0; y < OVER; y++) for (let x = 0; x < OVER; x++) sum += fine[(j * OVER + y) * W + i * OVER + x];
      d[j * nx + i] = (-sum / (OVER * OVER) / OVER) * cell;
    }
    return { d, nx, ny, cell, x: -(2.5 - 0.5) * cell - w / 2, y: (2.5 - 0.5) * cell + h / 2, w, h };
  }

  /** The field b, centred on the grid of a: what a morph needs to go from one to the other. */
  function onGrid(a, b) {
    const d = new Float32Array(a.d.length), cx = a.x + ((a.nx - 1) / 2) * a.cell, cy = a.y - ((a.ny - 1) / 2) * a.cell, bx = b.x + ((b.nx - 1) / 2) * b.cell, by = b.y - ((b.ny - 1) / 2) * b.cell;
    for (let j = 0; j < a.ny; j++) for (let i = 0; i < a.nx; i++) {
      const u = (a.x + i * a.cell - cx + bx - b.x) / b.cell, v = (b.y - (a.y - j * a.cell - cy + by)) / b.cell;
      const x = clamp(u, 0, b.nx - 1.001), y = clamp(v, 0, b.ny - 1.001), p = Math.floor(x), q = Math.floor(y), k = q * b.nx + p, fx = x - p, fy = y - q;
      d[j * a.nx + i] = mix(mix(b.d[k], b.d[k + 1], fx), mix(b.d[k + b.nx], b.d[k + b.nx + 1], fx), fy) - Math.hypot(u - x, v - y) * b.cell;
    }
    return { ...a, d };
  }

  /** relief(field, { depth, bevel, puff }): front, back and side of the shape. The edge rises on a quarter circle of radius `bevel`,
      or, with `puff`, over the whole width of the stroke, like a balloon. */
  function relief(F, { depth, bevel = 0, puff = false }) {
    const { d, nx, ny, cell } = F, deep = d.reduce((m, v) => Math.max(m, v), 0);
    const reach = puff ? deep * 1.02 : Math.min(bevel, deep), lift = puff ? depth / 2 : Math.min(reach, depth / 2), base = depth / 2 - lift;
    const pos = [], nor = [], uv = [], idx = [], front = [], side = [], seen = new Map(); // front: how far inside the flat front a point is, for the picture laid on it
    const at = (i, j) => d[clamp(j, 0, ny - 1) * nx + clamp(i, 0, nx - 1)];
    const slope = (i, j) => { const gx = at(i + 1, j) - at(i - 1, j), gy = at(i, j + 1) - at(i, j - 1), l = Math.hypot(gx, gy) || 1; return [gx / l, -gy / l]; };
    // One vertex on the front, its twin on the back; the field gives the height and the normal, so the shading is smooth at any grid.
    const vertex = (x, y, dist, gx, gy) => {
      const u = reach > 0 ? clamp(1 - dist / reach) : 0, up = Math.sqrt(1 - u * u), l = Math.hypot(u, up), z = base + lift * up;
      const px = F.x + x * cell, py = F.y - y * cell, n = pos.length / 3; side[n] = [-gx, -gy];
      for (const s of [1, -1]) { pos.push(px, py, z * s); nor.push((-gx * u) / l, (-gy * u) / l, (up / l) * s); uv.push(px / F.w + 0.5, py / F.h + 0.5); front.push(s < 0 ? -1 : puff ? dist : dist - reach); }
      return n;
    };
    const node = (i, j) => { const k = j * nx + i; if (!seen.has(k)) seen.set(k, vertex(i, j, d[k], ...slope(i, j))); return seen.get(k); };
    const cross = (i, j, p, q) => { // where the outline cuts the edge (i, j) → (p, q) of the grid
      const k = `${Math.min(j * nx + i, q * nx + p)},${Math.max(j * nx + i, q * nx + p)}`;
      if (!seen.has(k)) { const a = at(i, j), t = a / (a - at(p, q)), s0 = slope(i, j), s1 = slope(p, q); seen.set(k, vertex(mix(i, p, t), mix(j, q, t), 0, mix(s0[0], s1[0], t), mix(s0[1], s1[1], t))); }
      return seen.get(k);
    };
    const wall = (a, b) => { // the straight side between the two bevels
      const n = pos.length / 3;
      for (const v of [a, b]) for (const s of [0, 1]) {
        const [sx, sy] = side[v], l = Math.hypot(sx, sy) || 1;
        pos.push(pos[(v + s) * 3], pos[(v + s) * 3 + 1], pos[(v + s) * 3 + 2]); nor.push(sx / l, sy / l, 0); uv.push(0, 0); front.push(-1);
      }
      idx.push(n, n + 1, n + 2, n + 2, n + 1, n + 3);
    };
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const ring = [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]], poly = [], cut = [];
      ring.forEach(([x, y], k) => {
        const [p, q] = ring[(k + 1) % 4], here = at(x, y) > 0;
        if (here) poly.push(node(x, y));
        if (here !== at(p, q) > 0) { const c = cross(x, y, p, q); poly.push(c); cut.push(here ? [c, "out"] : [c, "in"]); }
      });
      for (let k = 2; k < poly.length; k++) idx.push(poly[0], poly[k - 1], poly[k], poly[0] + 1, poly[k] + 1, poly[k - 1] + 1);
      if (cut.length && base > 1e-4) for (let k = 0; k < cut.length; k++) if (cut[k][1] === "out") wall(cut[k][0], cut[(k + 1) % cut.length][0]);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setAttribute("inset", new T.Float32BufferAttribute(front, 1)); g.setIndex(idx);
    return g;
  }

  /** A rounded rectangle with thickness (a card, a phone, a screen): exact, unlike a relief. Front face: uv 0..1 over the whole face. */
  function slab(w, h, d, r, bevel) {
    r = Math.min(r, w / 2, h / 2); bevel = Math.min(bevel, r, d / 2);
    const N = 14, B = 6, pos = [], nor = [], uv = [], idx = [], loop = 4 * (N + 1);
    const ring = (inset, z, nz) => {
      const q = Math.sqrt(1 - nz * nz);
      for (let c = 0; c < 4; c++) for (let i = 0; i <= N; i++) {
        const a = (c + i / N) * (Math.PI / 2), x = Math.cos(a), y = Math.sin(a), sx = c === 0 || c === 3 ? 1 : -1, sy = c < 2 ? 1 : -1;
        const px = sx * (w / 2 - r) + x * (r - inset), py = sy * (h / 2 - r) + y * (r - inset);
        pos.push(px, py, z); nor.push(x * q, y * q, nz); uv.push(px / w + 0.5, py / h + 0.5);
      }
    };
    for (let k = 0; k <= B; k++) { const a = (k / B) * (Math.PI / 2); ring(bevel * (1 - Math.sin(a)), d / 2 - bevel * (1 - Math.cos(a)), Math.cos(a)); }
    for (let k = B; k >= 0; k--) { const a = (k / B) * (Math.PI / 2); ring(bevel * (1 - Math.sin(a)), -d / 2 + bevel * (1 - Math.cos(a)), -Math.cos(a)); }
    const rings = 2 * (B + 1);
    for (let k = 0; k < rings - 1; k++) for (let i = 0; i < loop; i++) { const a = k * loop + i, b = k * loop + ((i + 1) % loop); idx.push(a, a + loop, b, b, a + loop, b + loop); }
    for (let i = 1; i < loop - 1; i++) { idx.push(0, i, i + 1); const e = (rings - 1) * loop; idx.push(e, e + i + 1, e + i); }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  /* ---------- light. key: the share of the lamp, the rest is sky. size: its width. on: how strongly it hits the volumes. lamp, front, strips, sky: what they reflect.
     glow: what spills around anything brighter than white (a "lamp", a highlight). */
  const LIGHTS = {
    studio: { yaw: -42, pitch: 44, size: 0.2, key: 0.66, lamp: 7, sky: ["#ffffff", "#8b919c"], front: 0.9, strips: 4 },   // a large softbox, two strips of light at the sides
    sun: { yaw: -52, pitch: 34, size: 0.035, key: 0.74, lamp: 26, sky: ["#cfe2ff", "#fff1dc"], front: 0.8, strips: 0 },     // long shadows with an edge
    overcast: { yaw: -20, pitch: 70, size: 0.8, key: 0.3, lamp: 2.4, sky: ["#ffffff", "#e6e9ee"], front: 0.9, strips: 0.6 }, // everything readable, nothing dramatic
    night: { yaw: 48, pitch: 30, size: 0.16, key: 0.86, on: 0.6, lamp: 12, sky: ["#1b2233", "#0b0d14"], front: 0.015, strips: 7, glow: 0.5 }, // rims and highlights on a dark ground
  };

  /* ---------- matters */
  const MATTERS = {
    matte: { roughness: 0.85 },
    satin: { roughness: 0.42 },
    gloss: { roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.04 },
    rubber: { roughness: 0.62, sheen: 0.6, sheenRoughness: 0.5 },
    metal: { metalness: 1, roughness: 0.3 },
    chrome: { metalness: 1, roughness: 0.05 },
    glass: { transmission: 1, roughness: 0.02, thickness: 1.6, ior: 1.5, dispersion: 2 },
    frost: { transmission: 1, roughness: 0.42, thickness: 1, ior: 1.4 },
    jelly: { transmission: 0.92, roughness: 0.16, thickness: 1.6, ior: 1.36, clearcoat: 1, clearcoatRoughness: 0.03 },
  };
  // Highlights come from the reflected studio, never from the sampled lamp; a corner the sky does not reach does not reflect it either.
  // The colour of the floor climbs on the foot of the volumes and fades with height: flat faces get the gradient a real set gives them.
  const lampAt = { value: new T.Vector3() }, lampTo = { value: new T.Vector3(0, 1, 0) }, gain = { value: 1 }, keep = { value: 0.1 };
  // Lamps that each light one place of the set, S.pool(): with S.light.dark under 1, the rest of the room is in the dark. pools: x, y, z, reach; lit: on, and whether the height counts.
  const POOLS = 24, pools = { value: Array.from({ length: POOLS }, () => new T.Vector4()) }, poolsOn = { value: Array.from({ length: POOLS }, () => new T.Vector2()) }, dark = { value: 1 };
  const POOLED = `uniform vec4 pools[${POOLS}]; uniform vec2 poolsOn[${POOLS}]; uniform float dark;
    float pooled(vec3 p) { float l = 0.; for (int i = 0; i < ${POOLS}; i++) l += poolsOn[i].x * smoothstep(1., .4, length((p - pools[i].xyz) * vec3(1., poolsOn[i].y, 1.)) / max(pools[i].w, 1e-3)); return mix(min(l, 1.), 1., dark); }`;
  const DITHER = "interleavedGradientNoise( gl_FragCoord.xy )", CHUNK = T.ShaderChunk; // another grain in each pass (the radius says which), so the mean has none
  CHUNK.shadowmap_pars_fragment = CHUNK.shadowmap_pars_fragment.replaceAll(DITHER, "interleavedGradientNoise( gl_FragCoord.xy + 5.588238 * floor( fract( shadowRadius ) * 1e3 ) )");

  /** A colour, a picture or the floor, exactly as given, that only a shadow darkens. `code` sets vec3 c (and float a, with `see`) from the varyings at (world), st (uv) and front (under 0: not the flat front of the volume). */
  const exact = (uniforms, code, see = false) => {
    const m = new T.ShadowMaterial({ side: T.DoubleSide }); m.depthWrite = !see;
    m.transparent = false; if (see) { m.blending = T.CustomBlending; m.blendSrc = T.SrcAlphaFactor; m.blendDst = T.OneMinusSrcAlphaFactor; } // counts as opaque, so that glass shows it
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms, { lampTo, gain, keep, pools, poolsOn, dark });
      s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 at, facing; varying vec2 st; attribute float inset; varying float front; void main() { st = uv; front = inset; at = (modelMatrix * vec4(position, 1.)).xyz; facing = mat3(modelMatrix) * normal;");
      s.fragmentShader = s.fragmentShader.replace("void main() {", `varying vec3 at, facing; varying vec2 st; varying float front; uniform vec3 lampTo; uniform float gain, keep; ${POOLED}
        vec3 toneBack(vec3 y) { float k = ${KNEE}; return mix(y, k - (1. - k) * log(1. - (min(y, .996) - k) / (1. - k)), step(k, y)); }
        ${Object.entries(uniforms).map(([k, u]) => `uniform ${u.value.isTexture ? "sampler2D" : u.value.isVector3 || u.value.isColor ? "vec3" : "float"} ${k};`).join(" ")}
        void main() {`)
        .replace(/gl_FragColor = vec4\( color, opacity[^;]*;/, `vec3 c; float a = 1.; ${code} gl_FragColor = vec4(c * (keep + (1. - keep) * gain * (dot(facing, lampTo) > .02 ? getShadowMask() : 1.)) * pooled(at), a);`);
    };
    m.customProgramCacheKey = () => code;
    return m;
  };
  const patch = (m) => {
    m.shadowSide = T.FrontSide; // the default (back faces) lets light in where a round volume touches the floor
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { lampAt, pools, poolsOn, dark });
      s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 vSpot; void main() {")
        .replace("#include <project_vertex>", `#include <project_vertex>
        vec4 vSet = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          vSet = instanceMatrix * vSet;
        #endif
        vSpot = (modelMatrix * vSet).xyz;`);
      s.fragmentShader = s.fragmentShader.replace("void main() {", `varying vec3 vSpot; ${POOLED} uniform vec3 lampAt; void main() {`)
        .replace("#include <lights_fragment_maps>", `vec3 bounced = irradiance; radiance = clearcoatRadiance = vec3(0.); // the bounce lights matte things; shiny ones already reflect that floor
        #include <lights_fragment_maps>
        irradiance = bounced; // the sky is sampled with its shadows, pass after pass: not twice`)
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        reflectedLight.directSpecular = vec3(0.);
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect = vec3(0.);
        #endif
        #ifdef USE_SHEEN
          sheenSpecularDirect = vec3(0.);
        #endif
        reflectedLight.indirectDiffuse *= mix(1.35, .5, smoothstep(0., 5., vSpot.y));
        #if NUM_DIR_LIGHTS > 0
          float seen = clamp(directLight.color.g / max(directionalLights[0].color.g, 1e-4), 0., 1.);
          vec3 lamp = vSpot - lampAt;
          reflectedLight.directDiffuse *= clamp(dot(lampAt, lampAt) / dot(lamp, lamp), .5, 1.6);
          reflectedLight.indirectDiffuse += material.diffuseContribution * material.diffuseContribution * (1. - seen) * .3; // light that bounces inside a hollow takes its colour
          reflectedLight.indirectSpecular *= mix(.45, 1.1, seen) * (1. + .7 * metalnessFactor);
        #endif`)
        .replace("#include <transmission_fragment>", `#include <transmission_fragment>
        #ifdef USE_TRANSMISSION
          totalDiffuse *= mix(1., .4, pow(1. - abs(dot(normal, normalize(vViewPosition))), 3.)); // glass is seen by its dark edge
        #endif`)
        .replace("#include <opaque_fragment>", `outgoingLight *= pooled(vSpot);
        #include <opaque_fragment>`);
    };
    return m;
  };
  /** The colours that make a matter `hex`: what S.paint() has to change. */
  function coats(kind, hex) {
    const c = new T.Color(hex), p = MATTERS[kind] || {};
    if (kind === "ink") return { ink: flat(hex) };
    if (kind === "lamp") return { color: c.multiplyScalar(2.2) };
    if (kind === "jelly") return { attenuationColor: c, color: c.clone().lerp(new T.Color("#ffffff"), 0.6), emissive: c.clone().multiplyScalar(0.12) };
    if (p.transmission) return { attenuationColor: c };
    return p.sheen ? { color: c, sheenColor: c.clone() } : { color: c };
  }
  function matter(kind, hex) {
    const coat = coats(kind, hex), p = MATTERS[kind];
    let m;
    if (kind === "ink") m = Object.assign(exact({ ink: { value: coat.ink } }, "c = ink;"), coat); // the exact colour, without relief
    else if (kind === "lamp") m = new T.MeshBasicMaterial(coat); // a source of light, seen
    else if (!p) throw new Error(`stage.js: no matter called "${kind}" (${Object.keys(MATTERS).join(", ")}, ink, lamp)`);
    else m = patch(new T.MeshPhysicalMaterial({ ...p, ...coat, ...(p.transmission && { attenuationDistance: kind === "jelly" ? 1.8 : 2.4 }) }));
    m.userData.kind = kind;
    return m;
  }

  /* ---------- a thing on the set: plain numbers, tweened like any object */
  class Actor {
    constructor(node, o = {}) {
      Object.assign(this, { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, squash: 0, curl: 0, axis: 0, shown: 1, on: null, held: null, node, box: null, hull: null, slot: null, mirror: false });
      for (const k of ["x", "y", "z", "rx", "ry", "rz", "s", "curl", "axis", "on"]) if (k in o) this[k] = o[k];
    }
    get material() { return this.node.material; }
  }

  /** Stage.film({ passes, light, ground }) → S. See references/stage.md for every call. */
  function film(o = {}) {
    const root = document.querySelector("[data-composition-id]"), canvas = root.querySelector("canvas.stage") || root.querySelector("canvas");
    const W = +root.dataset.width, H = +root.dataset.height, FPS = +(root.dataset.fps || 30), LEN = +root.dataset.duration, ASPECT = W / H;
    const { passes = 64, shutter = 180, on = 0 } = o, light = { dark: 1, ...LIGHTS[o.light || "studio"], ...o.lamp }, spots = [];
    const tl = gsap.timeline({ paused: true });
    const scene = new T.Scene(), eye = new T.PerspectiveCamera(), sun = new T.DirectionalLight(), bounce = new T.HemisphereLight();
    scene.add(sun, sun.target, bounce);
    const cam = { x: 0, y: 2.6, z: 0, yaw: 0, pitch: 12, roll: 0, high: 9, lens: 50, blur: 0, focus: 0 };
    const actors = [], hooks = [], pins = [], falls = [], floods = [], batches = [];
    let ground = o.ground || "#eeeae2", floor = null;

    const add = (node, a, parent) => { (parent ? parent.node : scene).add(node); node.traverse((n) => { if (n.isMesh) { n.castShadow = !(n.material.isMeshBasicMaterial && !a.shade); n.receiveShadow = true; } }); };
    const actor = (geometry, a, hull) => {
      const mesh = new T.Mesh(geometry, a.material || matter(a.matter || "satin", a.color || "#ffffff")), it = new Actor(mesh, a);
      geometry.computeBoundingBox(); it.box = geometry.boundingBox; it.hull = hull || null; it.mirror = a.mirror ?? ["chrome", "metal"].includes(a.matter);
      if (a.y === undefined && !a.in) it.y = stand(it);
      actors.push(it); add(mesh, a, a.in); mesh.matrixAutoUpdate = false;
      return it;
    };
    /* Height at which a turned volume touches the floor. */
    const stand = (it) => {
      const e = new T.Matrix4().makeRotationFromEuler(new T.Euler(it.rx * RAD, it.ry * RAD, it.rz * RAD, "YXZ")).elements, p = it.node.geometry.attributes.position;
      let low = Infinity;
      for (let i = 0; i < p.count; i++) low = Math.min(low, e[1] * p.getX(i) + e[5] * p.getY(i) + e[9] * p.getZ(i));
      return -low * it.s;
    };
    const boxHull = (w, h, d) => [{ x: 0, y: 0, z: 0, hx: w / 2, hy: h / 2, hz: d / 2 }];

    /* What a source can be: { text, font }, { path, box } (an SVG path and its viewBox side or [w, h]), { draw, w, h }. */
    const fields = new Map();
    function trace(src, detail) {
      const key = src.draw ? null : JSON.stringify([src, detail]);
      if (key && fields.has(key)) return fields.get(key);
      let F;
      if (src.text !== undefined) {
        const g = document.createElement("canvas").getContext("2d"), prep = (c) => { c.font = /\d(px|em)/.test(src.font) ? src.font : sized(src.font, 200); if (src.stretch) c.fontStretch = src.stretch; };
        prep(g);
        const m = g.measureText(src.text), l = m.actualBoundingBoxLeft, w = l + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
        F = field((c) => { prep(c); c.fillText(src.text, l, m.actualBoundingBoxAscent); }, w, h, detail);
        Object.assign(F, { left: -l, up: m.actualBoundingBoxAscent });
      } else if (src.path) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
        p.setAttribute("d", src.path); svg.append(p); svg.style.cssText = "position:absolute;visibility:hidden"; document.body.append(svg);
        const b = p.getBBox(); svg.remove();
        F = field((c) => { c.translate(-b.x, -b.y); c.fill(new Path2D(src.path), src.rule || "nonzero"); }, b.width, b.height, detail);
        if (src.of) { const [x, y, w, h] = src.of; F = { ...F, x: F.x + b.x + b.width / 2 - x - w / 2, y: F.y - b.y - b.height / 2 + y + h / 2, w, h }; }
      } else F = field(src.draw, src.w, src.h, detail);
      if (key) fields.set(key, F);
      return F;
    }
    const scaled = (F, k) => ({ ...F, d: F.d.map((v) => v * k), cell: F.cell * k, x: F.x * k, y: F.y * k, w: F.w * k, h: F.h * k });
    /* Solid boxes that follow the shape, one or more per slice: a U can catch a ball. */
    function slices(F, depth, n = 7) {
      const out = [], band = F.h / n;
      for (let k = 0; k < n; k++) {
        const j = clamp(Math.round((F.y - (F.h / 2 - (k + 0.5) * band)) / F.cell), 0, F.ny - 1);
        for (let i = 0, from = -1; i <= F.nx; i++) {
          const inside = i < F.nx && F.d[j * F.nx + i] > 0;
          if (inside && from < 0) from = i;
          if (!inside && from >= 0) { const a = F.x + from * F.cell, b = F.x + (i - 1) * F.cell; if (b - a > F.cell) out.push({ x: (a + b) / 2, y: F.h / 2 - (k + 0.5) * band, z: 0, hx: (b - a) / 2, hy: band / 2, hz: depth / 2 }); from = -1; }
        }
      }
      return out;
    }

    /* ---------- one frame */
    const euler = new T.Euler(0, 0, 0, "YXZ"), quat = new T.Quaternion(), quat2 = new T.Quaternion(), vPos = new T.Vector3(), vScale = new T.Vector3(), m4 = new T.Matrix4();
    function place(a, t) {
      const n = (a.on && a.held) || a; // on twos: the numbers of the last step
      quat.setFromEuler(euler.set(n.rx * RAD, n.ry * RAD, n.rz * RAD, "YXZ"));
      vPos.set(n.x, n.y, n.z);
      if (a.fall) a.fall(n.at ?? t, vPos, quat);
      const q = n.squash, low = a.box ? a.box.min.y * n.s : 0; // pressed against its own base
      vPos.y += low * q; vScale.set(n.s * (1 + q * 0.5), n.s * (1 - q), n.s * (1 + q * 0.5));
      if (a.slot && !n.shown) vScale.setScalar(0);
      m4.compose(vPos, quat, vScale); if (a.node) a.node.visible = n.shown > 0;
      a.bend?.(n);
      if (a.slot) a.slot.mesh.setMatrixAt(a.slot.i, m4); else { a.node.matrix.copy(m4); a.node.matrixWorldNeedsUpdate = true; }
    }
    const lens = { eye: new T.Vector3(), look: new T.Vector3(), right: new T.Vector3(), up: new T.Vector3(), back: new T.Vector3(), far: 1 };
    function aim() {
      const half = Math.atan(12 / cam.lens), yaw = cam.yaw * RAD, pitch = cam.pitch * RAD; // 24 mm high sensor
      lens.far = cam.high / 2 / Math.tan(half);
      lens.back.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      lens.look.set(cam.x, cam.y, cam.z); lens.eye.copy(lens.look).addScaledVector(lens.back, lens.far);
      eye.up.set(0, 1, 0); eye.position.copy(lens.eye); eye.lookAt(lens.look); eye.rotateZ(cam.roll * RAD);
      eye.fov = (2 * half) / RAD; eye.aspect = ASPECT; eye.near = Math.max(0.05, lens.far * 0.02); eye.far = lens.far + 160;
      eye.updateMatrix(); eye.updateProjectionMatrix();
      lens.right.setFromMatrixColumn(eye.matrix, 0); lens.up.setFromMatrixColumn(eye.matrix, 1);
      eye.updateMatrixWorld(true);
    }
    /* On twos: a hand moves the thing, takes a picture, moves it again. The numbers of each step are read once on the timeline; where a thing
       moved since the step before, it is a hair out of place, as a hand leaves it. The camera and everything without `on` keep every frame. */
    const steps = new Map(), NUMBERS = ["x", "y", "z", "rx", "ry", "rz", "s", "squash", "curl", "axis", "shown"];
    function stepped(f, k) {
      const key = `${f} ${k}`; if (steps.has(key)) return steps.get(key);
      const before = k > 0 ? stepped(f, k - 1) : null, at = Math.min(LEN - 1e-4, k / f), now = new Map(); tl.time(at, true); hooks.forEach((fn) => fn(at));
      actors.forEach((a, i) => { if (a.on !== f) return;
        const n = { at }, was = before?.get(a), rnd = kRand(k * 977 + i * 31 + 5); for (const q of NUMBERS) n[q] = a[q];
        n.raw = { ...n }; if (was && NUMBERS.some((q) => Math.abs(was.raw[q] - n[q]) > 1e-3)) { n.rz += (rnd() - 0.5) * 1.1; n.x += (rnd() - 0.5) * 0.025; n.y += rnd() * 0.012; }
        now.set(a, n); });
      steps.set(key, now); return now;
    }
    function hold(frame) { // frame: the instant of the picture, the same for all its passes
      const rates = new Set(actors.map((a) => a.on).filter(Boolean)); if (!rates.size) return;
      const now = tl.time(); for (const f of rates) { const list = stepped(f, Math.floor(frame * f + 1e-3)); for (const [a, n] of list) a.held = n; }
      tl.time(now, true);
    }
    function pose(t, frame = t) {
      hold(frame);
      hooks.forEach((fn) => fn(t));
      dark.value = light.dark; spots.forEach((l, i) => { pools.value[i].set(l.x, l.y ?? 0, l.z, l.r); poolsOn.value[i].set(l.on, l.y == null ? 0 : 1); });
      actors.forEach((a) => place(a, t));
      batches.forEach((b) => { b.instanceMatrix.needsUpdate = true; });
      aim();
    }

    /* What is written on the set and in the frame at this instant, morphs included: facts.mjs reads it on the canvas. */
    function written() {
      const inFrame = (a) => { a.node.updateWorldMatrix(true, false); a.node.getWorldPosition(vPos); const [x, y] = S.screen(vPos.x, vPos.y, vPos.z); return vPos.y > -0.2 && x > 0 && x < W && y > 0 && y < H; }; // the floor hides what is still under it
      const now = (l) => l.morphs?.findLast((m) => m.k > 0.5)?.text ?? l.char;
      return actors.filter((a) => a.text && a.shown && a.s > 0.05 && (a.letters || [a]).some(inFrame)).map((a) => {
        const by = new Map(a.letters?.map((l) => [l.i, l.shown && l.s > 0.05 ? now(l) : ""]));
        return [...a.text].map((ch, i) => by.get(i) ?? ch).join("");
      }).join("\n");
    }

    let paint = () => {};
    /* A picture laid on a thing w wide and h high: whole, as large as it covers it. view: [x, y, zoom], the point of the picture that is in the middle (0..1, from the top left), and how close. */
    const texture = (face) => (face.isTexture ? face : Object.assign(new T.CanvasTexture(face), { colorSpace: T.SRGBColorSpace, anisotropy: 16 }));
    function covering(face, w, h, view = [0.5, 0.5, 1]) {
      const map = texture(face), [x, y, zoom = 1] = view, i = map.image, k = i.width / i.height / (w / h);
      return exact({ map: { value: map }, fit: { value: new T.Vector3(Math.min(1, 1 / k) / zoom, Math.min(1, k) / zoom, 0) }, mid: { value: new T.Vector3(x, 1 - y, 0) } },
        "if (front < 0.) discard; c = toneBack(texture2D(map, mid.xy + (st - .5) * fit.xy).rgb);");
    }

    const S = {
      THREE: T, scene, cam, tl, light, W, H,
      matter,
      /* ----- volumes. Common options: x y z rx ry rz s, color, matter, in (a parent actor). They stand centred on their own origin. */
      box: (w, h, d, a = {}) => { const r = a.round ?? Math.min(w, h, d) * 0.08; return actor(new T.RoundedBoxGeometry(w, h, d, 5, Math.min(r, Math.min(w, h, d) / 2 - 1e-4)), a, boxHull(w, h, d)); },
      ball: (r, a = {}) => actor(new T.SphereGeometry(r, 96, 64), a, [{ r }]),
      pill: (r, len, a = {}) => actor(new T.CapsuleGeometry(r, len, 24, 64), a, boxHull(r * 1.7, len + r * 1.7, r * 1.7)),
      ring: (r, thick, a = {}) => actor(new T.TorusGeometry(r, thick, 48, 128), a, boxHull(2 * (r + thick), 2 * (r + thick), 2 * thick)),
      /* A turned volume: profile [[radius, y], …] from bottom to top (a cup, a coin, a cone, a lamp). */
      turned: (profile, a = {}) => { const top = Math.max(...profile.map((p) => p[1])), low = Math.min(...profile.map((p) => p[1])), r = Math.max(...profile.map((p) => p[0])); return actor(new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y - (top + low) / 2)), 96), a, boxHull(r * 1.6, top - low, r * 1.6)); },
      /* A card, a tile, a screen: w × h × d with round corners. face: a texture from S.shot() or a canvas, unlit and exact, laid on the front. */
      card(w, h, a = {}) {
        const d = a.depth ?? 0.12, r = a.round ?? 0.3, it = actor(slab(w, h, d, r, a.bevel ?? Math.min(0.03, d / 3)), a, boxHull(w, h, d));
        if (a.face) S.face(it, a.face, w - 2 * (a.rim ?? 0), h - 2 * (a.rim ?? 0), Math.max(0.001, r - (a.rim ?? 0)), d / 2 + 0.004, { under: a.color, shine: a.shine });
        return it;
      },
      face(it, face, w, h, r, z, o = {}) {
        const map = texture(face);
        const under = { value: new T.Color(o.under || "#ffffff") }, mesh = new T.Mesh(new T.ShapeGeometry(rounded(w, h, r), 14), exact({ map: { value: map }, under }, "vec4 p = texture2D(map, st); c = toneBack(mix(under, p.rgb, p.a));")), p = mesh.geometry.attributes;
        for (let i = 0; i < p.uv.count; i++) p.uv.setXY(i, p.position.getX(i) / w + 0.5, p.position.getY(i) / h + 0.5);
        mesh.position.z = z; mesh.receiveShadow = true; it.node.add(mesh);
        if (o.shine) { // the glass in front: black, it only adds what it reflects
          const glass = new T.Mesh(mesh.geometry, patch(new T.MeshPhysicalMaterial({ color: "#000000", roughness: 0.06, transparent: true, opacity: o.shine, blending: T.AdditiveBlending, depthWrite: false })));
          glass.position.z = z + 0.003; it.node.add(glass);
        }
        return it;
      },
      /* A volume cut from a shape: { path } or { draw, w, h }. size: its height. depth, bevel, puff (a balloon).
         { path, of: [x, y, w, h] }: a piece of a larger thing (its box, in the units of the path). `size` is then the height of the whole, and the piece stands where it was in it.
         face: a picture or S.clip() on its flat front, unlit and exact; its sides keep `color`. A piece shows its part of the picture. view: [x, y, zoom], see covering(). */
      solid(src, a = {}) {
        const F = trace(src, a.detail || 150), k = (a.size || 3) / F.h, G = scaled(F, k), depth = a.depth ?? 0.8, shape = relief(G, { depth, bevel: a.bevel ?? 0.08, puff: a.puff });
        const it = Object.assign(actor(shape, a, slices(G, depth)), { field: G, depth, cut: a, piece: !!src.of });
        if (a.face) { const top = it.top = new T.Mesh(shape, covering(a.face, G.w, G.h, a.view)); top.position.z = 0.004; top.receiveShadow = true; it.node.add(top); }
        return it;
      },
      /* A picture or S.clip() worn by a round thing of radius r (a jar, a tin, a cup), as its label: h high, over `arc` degrees, turned toward the viewer. y: its middle. */
      wrap(it, face, { r, h, arc = 160, y = 0, view } = {}) {
        const open = arc * RAD, g = new T.CylinderGeometry(r + 0.012, r + 0.012, h, 96, 1, true, -open / 2, open), label = new T.Mesh(g, covering(face, r * open, h, view));
        label.position.y = y; label.receiveShadow = true; it.node.add(label);
        return it;
      },
      /* A word in volume, one actor per letter in `letters`. size: height of a capital. font: a CSS font without its size, "800 Archivo". */
      word(text, a = {}) {
        const font = sized(a.font || "800 Archivo", 200), g = document.createElement("canvas").getContext("2d");
        g.font = font; if (a.stretch) g.fontStretch = a.stretch;
        const k = (a.size || 2) / g.measureText("H").actualBoundingBoxAscent, depth = a.depth ?? 0.6, whole = g.measureText(text).width, node = new T.Group(), it = new Actor(node, a);
        node.matrixAutoUpdate = false; actors.push(it); (a.in ? a.in.node : scene).add(node);
        it.letters = [...text].flatMap((ch, i) => {
          if (!ch.trim()) return [];
          const F = trace({ text: ch, font, stretch: a.stretch }, a.detail || 110), G = scaled(F, k), pen = g.measureText(text.slice(0, i + 1)).width - g.measureText(ch).width + (a.gap || 0) * i * (1 / k);
          const l = actor(relief(G, { depth, bevel: a.bevel ?? 0.06, puff: a.puff }), { ...a, x: (pen + F.left + F.w / 2 - whole / 2) * k, y: (F.up - F.h / 2) * k, z: 0, rx: 0, ry: 0, rz: 0, s: 1, in: it }, slices(G, depth));
          return [Object.assign(l, { char: ch, i, field: G, depth, cut: a, em: k, font: { font, stretch: a.stretch } })];
        });
        it.width = whole * k; it.text = text;
        if (a.y === undefined && !a.in) it.y = -Math.min(0, ...it.letters.map((l) => l.y + l.box.min.y)) * it.s; // the baseline, or the deepest descender
        return it;
      },
      /* n copies of one volume, drawn at once: make(i) gives each one's numbers and colour. → actors, to tween, stagger or drop like the others. */
      many(n, first, make) {
        const { kind } = first.material.userData;
        if (first.material.isShadowMaterial) throw new Error("stage.js: S.many() does not copy a print, nor the matter \"ink\": take \"matte\"");
        const mesh = new T.InstancedMesh(first.node.geometry, first.node.material.clone(), n);
        mesh.material.color?.set("#ffffff"); if (!mesh.material.isMeshBasicMaterial) patch(mesh.material);
        mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; batches.push(mesh); scene.add(mesh);
        first.node.removeFromParent(); actors.splice(actors.indexOf(first), 1);
        const base = first.material.color, tint = (hex) => (hex ? coats(kind, hex).color || new T.Color(hex) : base).clone();
        return Array.from({ length: n }, (_, i) => {
          const p = make(i), it = Object.assign(new Actor(null, p), { box: first.box, hull: first.hull, slot: { mesh, i, kind, tint: tint(p.color) } });
          mesh.setColorAt(i, it.slot.tint); actors.push(it);
          return it;
        });
      },
      /* A volume from solid() or word() that turns into another shape between t and t + d. src as in solid(), size: height of the result.
         A letter keeps its font and its size: S.morph(word.letters[1], { text: "4" }, …). In film order. A `face` stays where it is while the outline changes around it. */
      morph(it, src, t, d, { size, ease = "power3.inOut", detail = 130 } = {}) {
        if (!it.field || it.piece) throw new Error("stage.js: S.morph() works on a whole volume from S.solid() or a letter of S.word()");
        const last = it.morphs?.at(-1), from = last ? last.field : it.field, next = trace({ ...(src.text !== undefined && it.font), ...src }, detail);
        const to = scaled(next, size ? size / next.h : src.text !== undefined && it.em ? it.em : from.h / next.h);
        const side = Math.max(from.w, from.h, to.w, to.h) * 1.06, cell = side / detail, n = detail + 5, half = ((n - 1) / 2) * cell;
        const grid = { d: new Float32Array(n * n), nx: n, ny: n, cell, x: -half, y: half }, a = onGrid(grid, from).d, b = onGrid(grid, to).d;
        const step = { t, field: to, text: src.text || "", k: 0, made: new Map() }, cut = { bevel: 0.08, ...it.cut, depth: it.depth };
        step.at = (k) => {
          k = Math.round(k * 400) / 400;
          if (!step.made.has(k)) {
            if (step.made.size > 60) { const [old, g] = step.made.entries().next().value; g.dispose(); step.made.delete(old); }
            step.made.set(k, relief({ ...grid, w: it.field.w, h: it.field.h, d: a.map((v, i) => mix(v, b[i], k)) }, cut));
          }
          return step.made.get(k);
        };
        if (!last) {
          const first = it.node.geometry; it.morphs = [];
          hooks.push((now) => { const m = it.morphs.findLast((q) => now > q.t); it.node.geometry = m ? m.at(m.k) : first; if (it.top) it.top.geometry = it.node.geometry; });
        }
        it.morphs.push(step);
        tl.fromTo(step, { k: 0 }, { k: 1, duration: d, ease }, t);
        return it;
      },
      /* Exact type or a picture laid flat on the set: on the floor by default (rx -90), under the volumes and their shadows.
         src: { text, font, color, size: height of a capital } or a texture from shot(), with w: its width. */
      print(src, a = {}) {
        let map = src, w = a.w, h;
        if (src.isTexture) h = (w * src.image.height) / src.image.width;
        else {
          const PX = 400, c = document.createElement("canvas"), g = c.getContext("2d"), prep = () => { g.font = sized(src.font, PX); if (src.stretch) g.fontStretch = src.stretch; };
          prep(); const m = g.measureText(src.text), k = (src.size || 1) / g.measureText("H").actualBoundingBoxAscent;
          c.width = Math.ceil(m.width) + 40; c.height = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) + 40;
          prep(); g.fillStyle = src.color || "#000000"; g.fillText(src.text, 20, 20 + m.actualBoundingBoxAscent);
          map = Object.assign(new T.CanvasTexture(c), { colorSpace: T.SRGBColorSpace, anisotropy: 16 }); w = c.width * k; h = c.height * k;
        }
        const it = actor(new T.PlaneGeometry(w, h), { rx: -90, y: 0.006, ...a, material: exact({ map: { value: map } }, "vec4 p = texture2D(map, st); c = toneBack(p.rgb); a = p.a;", true) });
        it.node.castShadow = false; it.node.renderOrder = a.in ? 1 : -1; // on the floor: before what stands on it; on a thing: after it
        it.text = src.text;
        return it;
      },
      /* A piece of paper: a canvas from kit/paper.js, h high (or w wide). Several canvases of one size: another one every second step, a thing that is cut out again and again. It stands on the floor; rx: -90 lays it down. curl: degrees it bends over its length, its ends
         toward the viewer (negative: away), around a line turned by `axis` (0: left and right ends, 90: top and bottom). hold: the part that stays flat, -1..1 along that length. */
      paper(faces, a = {}) {
        faces = [].concat(faces); const [face] = faces, W0 = face.width, H0 = face.height, w = a.w ?? (a.h ?? 4) * (W0 / H0), h = w * (H0 / W0), back = a.back || face.paper || "#fbf8f0";
        const layer = (paint) => { const c = Object.assign(document.createElement("canvas"), { width: W0, height: H0 }), g = c.getContext("2d"), fill = (how, color) => { g.globalCompositeOperation = how; g.fillStyle = color; g.fillRect(0, 0, W0, H0); }; paint(g, fill); return Object.assign(new T.CanvasTexture(c), { anisotropy: 16 }); };
        const skins = faces.map((f) => ({ // the colours run past the edge, the edge itself is a mask: no dark rim
          map: Object.assign(layer((g, fill) => { fill("source-over", back); g.drawImage(f, 0, 0); }), { colorSpace: T.SRGBColorSpace }),
          alphaMap: layer((g, fill) => { g.drawImage(f, 0, 0); fill("source-in", "#fff"); fill("destination-over", "#000"); }) }));
        const { map, alphaMap } = skins[0], thin = { alphaMap, alphaTest: 0.5, roughness: 0.9 };
        const front = patch(new T.MeshPhysicalMaterial({ ...thin, map })); front.shadowSide = T.DoubleSide; front.userData.kind = "matte";
        const N = 44, flat = new T.PlaneGeometry(w, h, N, N), it = actor(flat, { ...a, y: a.y ?? (a.rx === -90 ? 0.012 : undefined), material: front }, boxHull(w * 0.9, h * 0.9, 0.05));
        const other = new T.Mesh(flat, patch(new T.MeshPhysicalMaterial({ ...thin, color: back, side: T.BackSide }))); other.receiveShadow = true; it.node.add(other);
        const p = flat.attributes.position, m = flat.attributes.normal, rest = p.array.slice(), keepFlat = a.hold ?? 0; let was = "0";
        it.bend = ({ curl, axis, at }) => {
          if (skins.length > 1 && it.on) { const skin = skins[Math.floor(Math.round((at ?? 0) * it.on) / 2) % skins.length]; Object.assign(front, skin); other.material.alphaMap = skin.alphaMap; }
          const key = curl ? `${curl.toFixed(2)} ${axis.toFixed(1)}` : "0"; if (key === was) return; was = key;
          const ca = Math.cos(axis * RAD), sa = Math.sin(axis * RAD), long = Math.abs(w * ca) + Math.abs(h * sa), k = (curl * RAD) / long, u0 = (keepFlat * long) / 2;
          for (let i = 0; i < p.count; i++) {
            const x = rest[i * 3], y = rest[i * 3 + 1], u = x * ca + y * sa, v = -x * sa + y * ca, s = u - u0, q = curl ? u0 + Math.sin(k * s) / k : u, z = curl ? (1 - Math.cos(k * s)) / k : 0;
            p.setXYZ(i, q * ca - v * sa, q * sa + v * ca, z); m.setXYZ(i, -Math.sin(k * s) * ca, -Math.sin(k * s) * sa, Math.cos(k * s));
          }
          p.needsUpdate = m.needsUpdate = true;
        };
        flat.boundingSphere = new T.Sphere(new T.Vector3(), Math.hypot(w, h)); it.text = face.text; it.w = w; it.h = h;
        return it;
      },
      /* A line drawn by hand with a felt pen, w wide, lying on the floor or `in` a paper: tween `.drawn` from 0 to 1. d, pen: see Paper.marker(). */
      marker(d, { pen, ...a } = {}) {
        const line = Paper.marker(d, pen), map = Object.assign(new T.CanvasTexture(line.canvas), { colorSpace: T.SRGBColorSpace, anisotropy: 16 }); map.image = line.canvas;
        const it = S.print(map, { ...(a.in && { rx: 0, y: 0, z: 0.02 }), w: 4, ...a }); it.drawn = a.drawn ?? 1; let was = 1;
        hooks.push(() => { const k = Math.round(it.drawn * 240) / 240; if (k !== was) { line.draw((was = k)); map.needsUpdate = true; } });
        return it;
      },
      /* A phone, 4.4 high by default. face: S.shot() of a 390 × 844 element. */
      phone(a = {}) {
        const h = a.size || 4.4, w = h * 0.486, d = h * 0.052, body = S.card(w, h, { ...a, face: null, depth: d, round: h * 0.078, bevel: d * 0.36, color: a.color || "#2a2b2e", matter: a.matter || "metal" });
        const glass = new T.Mesh(slab(w * 0.965, h * 0.984, 0.012, h * 0.07, 0.004), matter("gloss", "#050506")); glass.position.z = d / 2 + 0.002; body.node.add(glass);
        if (a.face) S.face(body, a.face, w * 0.93, h * 0.966, h * 0.062, d / 2 + 0.012, { shine: a.shine ?? 0.7 });
        const isle = new T.Mesh(slab(w * 0.27, h * 0.034, 0.004, h * 0.017, 0.001), matter("ink", "#000000")); isle.position.set(0, h * 0.448, d / 2 + 0.016); body.node.add(isle);
        [[-1, 0.2, 0.05], [-1, 0.11, 0.085], [1, 0.13, 0.12]].forEach(([side, y, len]) => { const b = new T.Mesh(new T.RoundedBoxGeometry(0.03, h * len, d * 0.34, 3, 0.012), body.node.material); b.position.set((side * w) / 2, h * y, 0); b.castShadow = true; body.node.add(b); });
        return body;
      },
      /* A texture made from an element of the page, at `scale` px per CSS px; await it inside build(). Hide the element with class "stage-src". */
      async shot(sel, scale = 2) {
        const el = typeof sel === "string" ? document.querySelector(sel) : sel, w = el.offsetWidth, h = el.offsetHeight, copy = el.cloneNode(true);
        copy.style.cssText += ";position:static;visibility:visible;transform:none;margin:0"; copy.classList.remove("stage-src");
        const inline = async (css, base) => { for (const [whole, , url] of [...css.matchAll(/url\((["']?)(?!data:)([^"')]+)\1\)/g)]) css = css.replace(whole, `url(${await data(new URL(url, base)).catch(() => (console.warn(`stage.js: S.shot() could not read ${url}`), "data:,"))})`); return css; };
        const rules = async (sheet) => { try { return [...sheet.cssRules].map((r) => r.cssText).join("\n"); } catch { const r = await fetch(sheet.href).catch(() => null); return r?.ok ? r.text() : ""; } }; // the browser hides the rules of another site's sheet
        let css = "";
        for (const sheet of document.styleSheets) css += await inline(await rules(sheet), sheet.href || location.href);
        for (const img of copy.querySelectorAll("img")) img.src = await data(new URL(img.getAttribute("src"), location.href));
        const page = document.createElement("div"); page.setAttribute("xmlns", "http://www.w3.org/1999/xhtml"); page.className = document.body.className;
        const style = document.createElement("style"); style.textContent = css; page.append(style, copy);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">${new XMLSerializer().serializeToString(page)}</foreignObject></svg>`;
        const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); await img.decode();
        const c = Object.assign(document.createElement("canvas"), { width: w * scale, height: h * scale }); c.getContext("2d").drawImage(img, 0, 0);
        return Object.assign(new T.CanvasTexture(c), { colorSpace: T.SRGBColorSpace, anisotropy: 16 });
      },
      /* A clip that was filmed, as a texture for `face`, print() or phone(): the picture of the moment, whatever is asked first. src: "assets/clip/%04d.jpg" (from 0001) and n,
         or a list of addresses. at: the second of the film at which it starts; before, its first picture; after, its last. */
      async clip(src, n, { fps = FPS, at = 0 } = Array.isArray(src) && n || {}) {
        const urls = Array.isArray(src) ? src : Array.from({ length: n }, (_, k) => src.replace(/%0?(\d*)d/, (_, w) => String(k + 1).padStart(+w || 0, "0")));
        const shots = await Promise.all(urls.map((url) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(`stage.js: no picture at ${url}`)); i.src = url; })));
        const map = Object.assign(new T.Texture(shots[0]), { colorSpace: T.SRGBColorSpace, anisotropy: 16, needsUpdate: true }); let was = 0;
        hooks.push((t) => { const k = clamp(Math.round((t - at) * fps), 0, shots.length - 1); if (k !== was) { map.image = shots[(was = k)]; map.needsUpdate = true; } });
        return map;
      },
      /* A lamp over one place, that lights r around it: tween its `on`. Without `y` it lights what stands there from floor to top; with it, a ball of light (a window
         in a wall, a shelf). It is seen once S.light.dark is under 1 (the light left everywhere else). */
      pool(a = {}) {
        if (spots.length === POOLS) throw new Error(`stage.js: ${POOLS} lamps at most`);
        const it = { x: 0, z: 0, r: 3, on: 1, ...a }; spots.push(it); return it;
      },
      /* ----- moves that plain tweens do not give */
      /* Another colour for volumes, words or copies from many(), in any matter. */
      paint(its, t, d, hex, ease = "power2.inOut") {
        const to = (color, c) => tl.to(color, { r: c.r, g: c.g, b: c.b, duration: d, ease }, t);
        for (const it of [].concat(its).flatMap((a) => a.letters || a)) {
          if (it.slot) {
            const { mesh, i, kind, tint } = it.slot;
            to(tint, coats(kind, hex).color || new T.Color(hex));
            hooks.push(() => { mesh.setColorAt(i, tint); mesh.instanceColor.needsUpdate = true; });
          } else {
            const { kind } = it.material.userData;
            if (it.material.isShadowMaterial && !kind) throw new Error("stage.js: S.paint() changes a matter; a print keeps its colour");
            for (const [k, c] of Object.entries(coats(kind, hex))) to(it.material[k], c);
          }
        }
        return S;
      },
      /* A colour that spreads over the set from a point of the floor. */
      flood: (hex, t, { x = 0, z = 0, d = 0.6, ease = "power2.in", seed = 1 } = {}) => { const f = { hex, t, x, z, d, r: 0, spill: kSpill(seed) }; floods.push(f); floods.sort((p, q) => p.t - q.t); tl.fromTo(f, { r: 0 }, { r: 1, duration: d, ease }, t); return S; },
      /* Gravity. The volumes leave the pose the timeline gives them at t (each after its `delay`), fall, hit each other and rest. Computed once.
         until + back: from there they fly back to the pose of the timeline, in `back` seconds. v, spin: a function of i or [x, y, z].
         walls: [x min, x max, z min, z max]. against: volumes that the timeline moves (or leaves there) and that the others hit: a word that rises through a pile.
         cue: the sound of the landings, the matter that falls ("coin", "wood", "glass"…): each heard where it lands, a soft one softly, three a second at most. */
      fall(its, t, p = {}) { falls.push({ its: [].concat(its), t, g: 32, bounce: 0.28, grip: 0.45, d: 4, gap: 0, until: Infinity, back: 0.9, floor: 0, walls: null, against: [], ...p }); return S; },
      hop: (it, t, d, { x, z, top = 2 } = {}) => { const y = it.y; tl.to(it, { ...(x !== undefined && { x }), ...(z !== undefined && { z }), duration: d, ease: "none" }, t).to(it, { y: `+=${top}`, duration: d / 2, ease: "power2.out" }, t).to(it, { y: `-=${top}`, duration: d / 2, ease: "power2.in" }, t + d / 2); return S; },
      frame: (fn) => { hooks.push(fn); return S; },
      /* px of a point of the set; pin() keeps an element of the page there. */
      screen(x, y, z) { vPos.set(x, y, z).applyMatrix4(eye.matrixWorldInverse).applyMatrix4(eye.projectionMatrix); return [(vPos.x / 2 + 0.5) * W, (0.5 - vPos.y / 2) * H]; },
      pin: (sel, it, { x = 0, y = 0, z = 0 } = {}) => { pins.push({ el: document.querySelector(sel), it, x, y, z }); return S; },
      cue: (kind, t, opt) => kCue(tl, kind, t, opt),
    };
    const rounded = (w, h, r) => { const s = new T.Shape(), x = w / 2, y = h / 2; return s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0).lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2).lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI).lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, 1.5 * Math.PI); };
    const data = async (url) => { const got = await fetch(url); if (!got.ok) throw new Error(`stage.js: ${got.status} for ${url}`); const b = await got.blob(); return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(b); }); };

    /* ---------- gravity, computed once at 240 Hz and read back at any time */
    const holder = (it) => (it.node?.parent?.isGroup || it.node?.parent?.isMesh ? it.node.parent : null);
    /* Where the timeline puts a volume, on the set. */
    function where(it, t, pos, rot) {
      const up = it.slot ? null : holder(it);
      if (up) place(actors.find((a) => a.node === up), t);
      quat.setFromEuler(euler.set(it.rx * RAD, it.ry * RAD, it.rz * RAD, "YXZ")); vPos.set(it.x, it.y, it.z);
      if (it.fall) it.fall(t, vPos, quat); // it may still lie where an earlier fall left it
      rot.set(quat.x, quat.y, quat.z, quat.w);
      if (up) { up.updateMatrixWorld(true); vPos.applyMatrix4(up.matrixWorld); up.getWorldQuaternion(quat2).multiply(quat); rot.set(quat2.x, quat2.y, quat2.z, quat2.w); }
      pos.set(vPos.x, vPos.y, vPos.z);
    }
    function drop(F) {
      const C = window.CANNON; if (!C) throw new Error("stage.js: S.fall() needs kit/vendor/cannon.min.js");
      const world = new C.World({ gravity: new C.Vec3(0, -F.g, 0), allowSleep: true }), skin = new C.Material(); world.solver.iterations = 24; world.broadphase = new C.SAPBroadphase(world);
      world.addContactMaterial(new C.ContactMaterial(skin, skin, { friction: F.grip, restitution: F.bounce, contactEquationStiffness: 1e8, contactEquationRelaxation: 4 }));
      const plane = (x, y, z, ax, ang) => { const b = new C.Body({ mass: 0, material: skin, shape: new C.Plane() }); b.position.set(x, y, z); b.quaternion.setFromAxisAngle(new C.Vec3(...ax), ang); world.addBody(b); };
      plane(0, F.floor, 0, [1, 0, 0], -Math.PI / 2);
      if (F.walls) { const [x0, x1, z0, z1] = F.walls; plane(x0, 0, 0, [0, 1, 0], Math.PI / 2); plane(x1, 0, 0, [0, 1, 0], -Math.PI / 2); plane(0, 0, z0, [0, 1, 0], 0); plane(0, 0, z1, [0, 1, 0], Math.PI); }
      const three = (v, i) => (typeof v === "function" ? v(i) : v) || [0, 0, 0], HZ = 240, starts = F.its.map((_, i) => Math.round((typeof F.gap === "function" ? F.gap(i) : i * F.gap) * HZ));
      const n = Math.ceil(clamp(F.d * HZ + Math.max(0, ...starts), 1, Math.max(1, (Math.min(LEN, F.until + F.back) - F.t) * HZ))); // d after the last one leaves, or until nobody looks
      const solid = (it, o) => { const b = new C.Body({ material: skin, ...o }); for (const h of it.hull) if (h.r) b.addShape(new C.Sphere(h.r * it.s)); else b.addShape(new C.Box(new C.Vec3(h.hx * it.s, h.hy * it.s, h.hz * it.s)), new C.Vec3(h.x * it.s, h.y * it.s, h.z * it.s)); return b; };
      const at = (t) => { tl.time(t, true); hooks.forEach((fn) => fn(t)); };
      at(F.t);
      const bodies = F.its.map((it, i) => {
        const b = solid(it, { mass: 1, sleepSpeedLimit: 0.25, sleepTimeLimit: 0.25 }); where(it, F.t, b.position, b.quaternion);
        return { it, b, start: starts[i], log: new Float32Array((n + 1) * 7), v: three(F.v, i), spin: three(F.spin, i) };
      });
      const movers = F.against.map((it) => { const b = solid(it, { type: C.Body.KINEMATIC, mass: 0, allowSleep: false }); where(it, F.t, b.position, b.quaternion); world.addBody(b); return { it, b, to: new C.Vec3() }; });
      for (let k = 0; k <= n; k++) {
        for (const q of bodies) {
          if (k === q.start) { q.b.velocity.set(...q.v); q.b.angularVelocity.set(...q.spin); world.addBody(q.b); }
          q.log.set([q.b.position.x, q.b.position.y, q.b.position.z, q.b.quaternion.x, q.b.quaternion.y, q.b.quaternion.z, q.b.quaternion.w], k * 7);
        }
        if (movers.length) { at(F.t + (k + 1) / HZ); for (const m of movers) { where(m.it, F.t + (k + 1) / HZ, m.to, m.b.quaternion); m.to.vsub(m.b.position, m.b.velocity); m.b.velocity.scale(HZ, m.b.velocity); } }
        world.step(1 / HZ);
      }
      const ease = gsap.parseEase("power3.inOut"), spot = new T.Vector3(), turn = new T.Quaternion(), back = new T.Matrix4();
      for (const q of bodies) {
        const older = q.it.fall, up = q.it.slot ? null : holder(q.it);
        q.it.fall = (t, p, r) => {
          if (older) older(t, p, r);
          if ((t - F.t) * HZ < q.start) return;
          const f = clamp((t - F.t) * HZ, 0, n), i = Math.min(n - 1, Math.floor(f)), k = f - i, l = q.log, a = i * 7, b = a + 7;
          spot.set(mix(l[a], l[b], k), mix(l[a + 1], l[b + 1], k), mix(l[a + 2], l[b + 2], k)); turn.set(l[a + 3], l[a + 4], l[a + 5], l[a + 6]);
          if (up) { up.updateWorldMatrix(true, false); spot.applyMatrix4(back.copy(up.matrixWorld).invert()); turn.premultiply(up.getWorldQuaternion(quat2).invert()); }
          const home = ease(clamp((t - F.until) / F.back)); p.lerp(spot, 1 - home); r.slerp(turn, 1 - home);
        };
      }
      if (!F.cue) return;
      let last = -1; // first contacts only, 0.34 s apart at least: a rain is a patter, not a wall of noise
      const hits = bodies.map(({ log, start }) => { for (let k = start + 2; k < n; k++) if (log[k * 7 + 1] >= log[(k - 1) * 7 + 1] && log[(k - 1) * 7 + 1] < log[(k - 2) * 7 + 1]) return { t: F.t + (k - 1) / HZ, v: (log[(k - 2) * 7 + 1] - log[(k - 1) * 7 + 1]) * HZ, at: log.slice((k - 1) * 7, (k - 1) * 7 + 3) }; return null; }).filter((h) => h && h.t < LEN).sort((p, q) => p.t - q.t);
      const hardest = Math.max(...hits.map((h) => h.v));
      for (const h of hits) if (h.t - last >= 0.34) kCue(tl, F.cue, (last = h.t), { gain: Math.max(0.4, h.v / hardest), x: () => S.screen(...h.at)[0] / W });
    }

    /* ---------- the camera itself: `passes` renders, averaged */
    function renderer() {
      const r = new T.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
      r.setPixelRatio(1); r.setSize(W, H, false); r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.autoClear = true;
      const deep = r.extensions.has("EXT_color_buffer_float") && r.extensions.has("EXT_float_blend");
      const one = new T.WebGLRenderTarget(W, H, { type: T.HalfFloatType, samples: 0 }), sum = new T.WebGLRenderTarget(W, H, { type: deep ? T.FloatType : T.HalfFloatType, depthBuffer: false });
      sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004;

      const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flatScene = new T.Scene(), flatEye = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); quad.frustumCulled = false; flatScene.add(quad);
      const vertexShader = "varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }", off = { depthTest: false, depthWrite: false, toneMapped: false };
      const stack = new T.ShaderMaterial({ vertexShader, uniforms: { m: { value: one.texture } }, fragmentShader: "uniform sampler2D m; varying vec2 v; void main() { gl_FragColor = vec4(min(texture2D(m, v).rgb, 24.), 1.); }", blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, transparent: true, ...off });
      const halo = light.glow ? new T.WebGLRenderTarget(W >> 2, H >> 2, { type: T.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }) : null;
      const bright = new T.ShaderMaterial({ vertexShader, uniforms: { m: { value: sum.texture }, n: { value: 1 } }, ...off, fragmentShader: "uniform sampler2D m; uniform float n; varying vec2 v; void main() { vec3 c = texture2D(m, v).rgb / n; gl_FragColor = vec4(min(c * smoothstep(1., 2., max(c.r, max(c.g, c.b))), 2.5), 1.); }" });
      const develop = new T.ShaderMaterial({ vertexShader, uniforms: { m: { value: sum.texture }, n: { value: 1 }, h: { value: halo?.texture || null }, glow: { value: light.glow || 0 } }, ...off, fragmentShader: `uniform sampler2D m, h; uniform float n, glow; varying vec2 v;
        vec3 spill() { vec3 s = vec3(0.); vec2 px = 1. / vec2(textureSize(h, 0)); // wider and wider rings of the same light, each smoothed by a tent
          for (int l = 1; l < 7; l++) for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) s += textureLod(h, v + vec2(x, y) * px * exp2(float(l)), float(l)).rgb * float((2 - x * x) * (2 - y * y)) / float(16 * l);
          return s / 2.45; }
        vec3 tone(vec3 x) { float k = ${KNEE}; return mix(x, k + (1. - k) * (1. - exp(-(x - k) / (1. - k))), step(k, x)); }
        float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
        void main() { vec3 c = texture2D(m, v).rgb / n; if (glow > 0.) c += spill() * glow; c = tone(max(c, 0.)); c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c)); gl_FragColor = vec4(c + (noise(gl_FragCoord.xy) - .5) / 255., 1.); }` });

      /* The set: a floor that turns up into a wall far behind, in one colour. Only light that is missing shows on it. */
      const depthZ = o.wall ?? 26, R = 7, profile = [[70, 0]]; // [z, y]
      for (let k = 0; k <= 16; k++) { const a = (k / 16) * (Math.PI / 2); profile.push([-depthZ + R - Math.sin(a) * R, R - Math.cos(a) * R]); }
      profile.push([-depthZ, 90]);
      const g = new T.BufferGeometry(), v = [], ix = [];
      profile.forEach(([z, y], i) => { v.push(-120, y, z, 120, y, z); if (i) { const a = i * 2; ix.push(a - 2, a - 1, a, a, a - 1, a + 1); } });
      g.setAttribute("position", new T.Float32BufferAttribute(v, 3)); g.setIndex(ix); g.computeVertexNormals(); g.setAttribute("uv", new T.Float32BufferAttribute(new Float32Array(v.length), 2));
      const look = { hexA: { value: new T.Color() }, hexB: { value: new T.Color() }, spot: { value: new T.Vector3() }, tide: { value: new T.Vector3() }, calm: { value: new T.Vector3() } };
      const cloth = exact(look, `vec2 to = at.xz - spot.xy; float w = atan(to.y, to.x), rim = spot.z / calm.x * (1. + ${kSpill(1).waves.map(([n, k], i) => `${k.toFixed(3)} * sin(${n}. * w + ${["tide.x", "tide.y", "tide.z", "calm.y"][i]})`).join(" + ")});
        c = mix(hexA, hexB, smoothstep(rim, rim - .03, length(to)));`);
      keep.value = o.keep ?? 0.1;
      floor = new T.Mesh(g, cloth); floor.receiveShadow = true; floor.renderOrder = -2; floor.frustumCulled = false; if (o.floor !== false) scene.add(floor);

      /* What shiny things see: a sky, the ground in its colour of the moment softened by the white walls, the lamp's softbox and two strips. */
      const pmrem = new T.PMREMGenerator(r), rooms = new Map(); let yaw0 = light.yaw, pitch0 = light.pitch; // where the lamp is reflected: once per frame
      const toward = (yaw, pitch) => new T.Vector3(Math.sin(yaw * RAD) * Math.cos(pitch * RAD), Math.sin(pitch * RAD), Math.cos(yaw * RAD) * Math.cos(pitch * RAD));
      const walls = WALLS.clone().multiplyScalar(light.front), pale = (c) => c.lerp(walls, 0.55); // a studio has white walls: gold stays gold on a red floor
      const room = (tint) => {
        const step = [tint.r, tint.g, tint.b].map((x) => Math.round(x * 24) / 24), key = [...step, yaw0, pitch0].join(), c = new T.Color(...step); // built from the rounded colour: the same whichever frame asks first
        if (rooms.has(key)) return rooms.get(key).texture;
        if (rooms.size > 24) { const [old, r0] = rooms.entries().next().value; r0.dispose(); rooms.delete(old); } // a lamp that moves makes one for each frame
        const s = new T.Scene(), top = new T.Color(light.sky[0]), rim = new T.Color(light.sky[1]);
        s.add(new T.Mesh(new T.SphereGeometry(50, 48, 32), new T.ShaderMaterial({ side: T.BackSide, uniforms: { a: { value: top }, b: { value: rim }, c: { value: pale(c) } }, vertexShader: "varying vec3 d; void main() { d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }", fragmentShader: "uniform vec3 a, b, c; varying vec3 d; void main() { float y = normalize(d).y; gl_FragColor = vec4(y > 0. ? mix(b, a, pow(y, .6)) * .55 : mix(b * .55, c * .8, smoothstep(0., -.12, y)), 1.); }" })));
        const panel = (yaw, pitch, w, h, power) => { const p = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(power, power, power), side: T.DoubleSide })); p.position.copy(toward(yaw, pitch)).multiplyScalar(20); p.lookAt(0, 0, 0); s.add(p); };
        const w = 4 + light.size * 34; panel(yaw0, pitch0, w, w * 0.8, light.lamp);
        panel(12, 20, 30, 18, light.front); // what a flat face turned to the camera reflects
        if (light.strips) { panel(yaw0 + 125, 22, 3.4, 26, light.strips); panel(yaw0 - 70, 8, 2.2, 22, light.strips * 0.6); }
        const made = pmrem.fromScene(s, 0.012); rooms.set(key, made);
        return made.texture;
      };

      /* The plan of the passes: which ones are the lamp, which are a piece of sky. Shuffled against time and lens, so nothing correlates. */
      const lampDir = new T.Vector3(), side = new T.Vector3(), over = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
      /* The lamp where the timeline has it: S.light.yaw and pitch can be tweened, the shadows turn. */
      const aim = () => { lampDir.copy(toward(light.yaw, light.pitch)); lampAt.value.copy(lampDir).multiplyScalar(26); side.crossVectors(lampDir, UP).normalize(); over.crossVectors(side, lampDir); };
      const plan = (n) => {
        const lamps = Math.max(1, Math.round(n * 0.4)), sky = n - lamps, order = [...Array(n).keys()].sort((a, b) => halton(a, 3) - halton(b, 3)), list = [];
        for (let k = 0; k < lamps; k++) { const q = Math.sqrt((k + 0.5) / lamps) * light.size, a = k * GOLDEN; list.push({ soft: light.size * 0.5, u: Math.cos(a) * q, v: Math.sin(a) * q, share: (sky ? light.key : 1) / lamps }); }
        let total = 0; const from = list.length;
        for (let k = 0; k < sky; k++) { const y = mix(0.16, 1, (k + 0.5) / sky), a = k * GOLDEN + 0.7, q = Math.sqrt(1 - y * y); list.push({ dir: new T.Vector3(Math.cos(a) * q, y, Math.sin(a) * q), share: y, soft: 0.2 }); total += y; }
        for (let k = from; k < n; k++) list[k].share *= (1 - light.key) / total;
        return order.map((k) => list[k]);
      };
      const plans = new Map();

      /* The floor and its colour at this instant. */
      const dress = (at) => {
        const done = floods.filter((f) => f.r >= 1), now = floods.find((f) => f.r > 0 && f.r < 1 && f.t <= at), base = done.length ? done[done.length - 1].hex : ground;
        look.hexA.value.copy(flat(base)); look.hexB.value.copy(flat(now ? now.hex : base));
        look.spot.value.set(now ? now.x : 0, now ? now.z : 0, now ? now.r * (cam.high * ASPECT * 1.5 + Math.hypot(now.x - cam.x, now.z - cam.z)) : -1);
        const { waves, low } = (now || floods[0] || { spill: kSpill(1) }).spill; look.tide.value.set(waves[0][2], waves[1][2], waves[2][2]); look.calm.value.set(low, waves[3][2], 0);
        const tint = new T.Color(base).lerp(new T.Color(now ? now.hex : base), now ? now.r : 0);
        scene.background = look.hexA.value; scene.environment = room(tint);
        bounce.groundColor.copy(tint).lerp(WALLS, 0.6); bounce.color.copy(tint).multiplyScalar(0.15).addScalar(0.12); bounce.intensity = 0.6 * Math.PI; // the floor, and the white walls of the studio
      };
      /* One lamp, from `dir`. A floor in full light receives `share`. */
      const lit = (dir, share) => {
        const reach = Math.max(6, cam.high * ASPECT * 0.72), s = sun.shadow.camera;
        sun.target.position.set(cam.x, Math.max(0, cam.y * 0.5), cam.z); sun.position.copy(sun.target.position).addScaledVector(dir, 60);
        sun.intensity = ((light.on ?? 1) * Math.PI * share) / Math.max(dir.y, 0.05); gain.value = share; lampTo.value.copy(dir);
        if (s.right !== reach) { s.left = s.bottom = -reach; s.right = s.top = reach; s.near = 1; s.far = 140; s.updateProjectionMatrix(); sun.shadow.normalBias = reach * 0.0022; }
        sun.target.updateMatrixWorld();
      };
      /* Polished volumes reflect the others, not only the studio: one look around from each, once per frame. */
      const around = new T.CubeCamera(0.05, 120, new T.WebGLCubeRenderTarget(256, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }));
      const reflect = () => actors.filter((a) => a.mirror && !a.slot).forEach((a, i, all) => {
        if (!i) { pale(look.hexA.value); pale(look.hexB.value); all.forEach((m) => { m.material.envMap = null; }); } // the ground until the next dress(), and no mirror shows the frame before
        scene.background = scene.environment; if (!a.shown) return; a.node.visible = false; a.node.getWorldPosition(around.position);
        around.update(r, scene); a.node.visible = true;
        a.view = pmrem.fromCubemap(around.renderTarget.texture, a.view || null); a.material.envMap = a.view.texture;
      });

      const s2 = sun.shadow.camera, clear = []; scene.traverse((m) => { if (m.material?.transmission) clear.push(m); });
      return (t, n) => {
        if (!plans.has(n)) plans.set(n, plan(n));
        tl.time(t, true); pose(clamp(t, 0, LEN - 1e-4)); yaw0 = +light.yaw.toFixed(1); pitch0 = +light.pitch.toFixed(1); dress(t); aim(); lit(lampDir, 1);
        sun.shadow.radius = Math.round((light.size * 0.5) / (s2.right / 1024)) + 0.0005; reflect(); // nothing left from the frame rendered before
        const open = shutter / 360 / FPS, lamps = plans.get(n), P = eye.projectionMatrix.elements;
        r.setRenderTarget(sum); r.setClearColor(0, 1); r.clear();
        for (let k = 0; k < n; k++) {
          const at = clamp(t + ((k + 0.5) / n - 0.5) * open, 0, LEN - 1e-4);
          tl.time(at, true); pose(at, t);
          dress(at); aim(); lit(lamps[k].dir || lampDir.clone().addScaledVector(side, lamps[k].u).addScaledVector(over, lamps[k].v).normalize(), lamps[k].share * n);
          sun.shadow.radius = Math.round(lamps[k].soft / (s2.right / 1024)) + 0.0005 + (k % 97) / 1000; // the copies of a shadow melt into one another
          clear.forEach((m) => { m.castShadow = k % 5 < 2; }); // light goes through glass
          // the lens and the pixel of this pass
          const q = Math.sqrt(halton(k, 2)) * cam.blur, a = k * GOLDEN, dx = Math.cos(a) * q, dy = Math.sin(a) * q, sharp = lens.far + cam.focus;
          eye.position.copy(lens.eye).addScaledVector(lens.right, dx).addScaledVector(lens.up, dy); eye.updateMatrixWorld(true);
          P[8] += (-P[0] * dx) / sharp + ((halton(k, 5) - 0.5) * 2) / W; P[9] += (-P[5] * dy) / sharp + ((halton(k, 7) - 0.5) * 2) / H;
          eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
          r.setRenderTarget(one); r.render(scene, eye);
          r.setRenderTarget(sum); r.autoClear = false; quad.material = stack; r.render(flatScene, flatEye); r.autoClear = true;
        }
        tl.time(t, true); pose(clamp(t, 0, LEN - 1e-4));
        bright.uniforms.n.value = develop.uniforms.n.value = n;
        if (halo) { quad.material = bright; r.setRenderTarget(halo); r.render(flatScene, flatEye); }
        quad.material = develop; r.setRenderTarget(null); r.render(flatScene, flatEye);
      };
    }

    /** S.start(async (S) => { … }): the film. Its last line registers the timeline: window.__timelines = { film: S.tl }. */
    S.start = (build) => (window.__stageReady = Promise.all([...document.fonts].map((f) => f.load())).then(() => build(S)).then(() => {
      tl.set({}, {}, LEN); // as long as the film, even when only gravity moves
      actors.forEach((a) => { a.on ??= on; });
      falls.sort((p, q) => p.t - q.t).forEach(drop);
      const draw = window.__kMeasure ? null : o.camera ? o.camera({ canvas, W, H, FPS, LEN, scene, eye, lens, cam, tl, pose, lights: [sun, bounce] }) : renderer(); // the measuring scripts read the page, not the canvas
      let busy = false;
      paint = () => {
        if (busy) return; // the passes move the timeline themselves
        busy = true;
        try {
          const t = tl.time();
          if (draw) draw(t, tl.paused() ? window.__kPasses || passes : 4); else { pose(t); canvas.dataset.says = written(); canvas.__kUndrawn = { scale: 1 / cam.high }; }
          pins.forEach(({ el, it, x, y, z }) => { const m = it ? it.node.matrixWorld : m4.identity(); vPos.set(x, y, z).applyMatrix4(m); const [px, py] = S.screen(vPos.x, vPos.y, vPos.z); gsap.set(el, { x: px, y: py }); });
        } finally { busy = false; } // an error in one frame does not freeze the next ones
      };
      tl.eventCallback("onUpdate", paint);
      paint();
    }));
    return S;
  }
  return { film, LIGHTS, MATTERS };
})();
