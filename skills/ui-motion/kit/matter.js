/* matter.js - one material that transforms, drawn in WebGL2 and seekable frame by frame.

   Soft 3D volumes ("actors") melt into each other, change shape, drag behind their own speed and cast shadows on a wall.
   Words live in the same 3D space as ordinary HTML. Everything is a function of the timeline's time: no clock, no state.

   Needs gsap and kit/motion.js, kit/matter.css. Read references/matter.md first.
   index.html registers the timeline itself, last line of the F.start() callback: window.__timelines = { film: F.tl }.
   Units: 1 = 100 px at z = 0. x right, y down, z toward the viewer, (0, 0) = centre of the frame. */
window.Matter = (() => {
  const MAX = 22; // actors drawn at once
  const FOCAL = 24; // 2400 px, the same as `perspective` in matter.css
  const FIELD = 512; // side of a drawn shape's distance field
  const SPAN = 2.6; // units covered by that field: a drawn shape fits in -1.2..1.2
  const RAD = Math.PI / 180;

  const linear = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.pow(v / 255, 2.2));
  };
  const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

  /* ---------- tracks: one per property. A move that interrupts another starts from its value AND its speed: no jerk. */
  function tracks() {
    const all = new Map();
    let built = false;
    const value = (g, t) => {
      const u = t - g.t;
      if (g.d <= 0 || u >= g.d) return g.b;
      const x = u / g.d;
      return g.a + (g.b - g.a) * g.ease(x) + (g.v ? g.v * u * Math.exp(-u / 0.07) * (1 - x) : 0);
    };
    const build = () => {
      for (const [obj, props] of all) for (const key in props) {
        const list = props[key];
        list.sort((a, b) => a.t - b.t);
        list.base = obj[key];
        list.forEach((g, i) => {
          const prev = list[i - 1];
          const rel = typeof g.to === "string" ? parseFloat(g.to[0] + g.to.slice(2)) : null; // "+=360"
          g.a = prev ? value(prev, g.t) : list.base;
          g.b = rel === null ? g.to : g.a + rel;
          const moving = prev && g.d > 0 && prev.t < g.t && prev.t + prev.d > g.t + 0.012;
          g.v = moving ? (value(prev, g.t) - value(prev, g.t - 0.002)) / 0.002 : 0;
        });
      }
      built = true;
    };
    return {
      add(target, t, d, props, ease) {
        for (const obj of [].concat(target)) {
          if (!all.has(obj)) all.set(obj, {});
          const p = all.get(obj);
          for (const key in props) (p[key] = p[key] || []).push({ t, d, ease, to: props[key] });
        }
      },
      seek(t) {
        if (!built) build();
        for (const [obj, props] of all) for (const key in props) {
          const list = props[key];
          let i = list.length - 1;
          while (i >= 0 && list[i].t > t) i--;
          obj[key] = i < 0 ? list.base : value(list[i], t);
        }
      },
    };
  }

  /* ---------- drawn shapes: a 2D drawing becomes a distance field, then a solid */
  function field(draw) {
    const n = FIELD;
    const c = Object.assign(document.createElement("canvas"), { width: n, height: n });
    const g = c.getContext("2d", { willReadFrequently: true });
    g.translate(n / 2, n / 2);
    g.scale(n / SPAN, n / SPAN);
    g.fillStyle = g.strokeStyle = "#fff";
    g.lineCap = g.lineJoin = "round";
    draw(g);
    const r = kDistance(kCoverage(c), n, n).map((v) => (v * SPAN) / n);
    // A light blur removes the stairs left by the drawing's edge: without it, highlights show ridges.
    for (let k = 0; k < 3; k++) for (const [s, o] of [[1, n], [n, 1]]) {
      const q = Float32Array.from(r);
      for (let i = 0; i < n; i++) for (let j = 2; j < n - 2; j++) {
        const m = i * o + j * s;
        r[m] = (q[m - 2 * s] + q[m - s] + q[m] + q[m + s] + q[m + 2 * s]) / 5;
      }
    }
    return r;
  }
  // A drawn shape is a function (g) => draws in -1.2..1.2, an SVG path { path, box: 24 }, or a glyph { text, font }.
  const drawer = (shape) => {
    if (typeof shape === "function") return shape;
    if (shape.path) return (g) => {
      const b = shape.box || 24, k = 2.2 / b;
      g.scale(k, k); g.translate(-b / 2, -b / 2);
      const p = new Path2D(shape.path);
      if (shape.stroke) { g.lineWidth = shape.stroke; g.stroke(p); } else g.fill(p, shape.rule || "nonzero");
    };
    return (g) => { // text: scaled to fit the field, so a digit fills it and a word is flatter
      g.font = shape.font.replace(/\d+(\.\d+)?px/, "100px");
      g.textAlign = "center";
      const m = g.measureText(shape.text), w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      const k = 2.3 / Math.max(w, h);
      g.scale(k, k);
      g.fillText(shape.text, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    };
  };

  /* ---------- the renderer */
  const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;
  const FRAG = (solids) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
#define MAX ${MAX}
uniform vec2 uSize, uJitter; uniform float uWeight, uFocal, uCamZ, uNight, uShadow, uTime; uniform mat3 uCam; uniform vec3 uCamXY, uFloor; uniform int uCount;
uniform vec4 aPos[MAX], aKind[MAX], aBox[MAX], aSkin[MAX], aBound[MAX]; uniform mat3 aRot[MAX]; uniform vec3 aCol[MAX];
uniform sampler2DArray uFields; out vec4 o;
int near[MAX]; int nNear = 0;
float smax(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return max(a, b) + h*h*k*.25; }
float extrude(float d, float z, float h, float b) { vec2 w = vec2(d + b, abs(z) - h + b); return min(max(w.x, w.y), 0.) + length(max(w, 0.)) - b; }
float box2(vec2 p, vec3 d) { vec2 q = abs(p) - d.xy + d.z; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - d.z; }
${solids.map((s, i) => `float solid${i}(vec3 p) { ${s.glsl} }`).join("\n")}
float shape(float id, vec3 p, vec4 D, float bevel) { // D: half width, half height, corner, half depth
  if (id < .5) return length(p) - 1.;
  if (id < 1.5) return extrude(box2(p.xy, D.xyz), p.z, D.w, bevel);
  if (id < 2.5) return length(vec2(length(p.xy) - 1. + D.w, p.z)) - D.w;
  ${solids.map((s, i) => `if (id < ${i + 3}.5) return solid${i}(p);`).join("\n  ")}
  vec2 u = p.xy / ${SPAN.toFixed(1)} + .5; vec2 e = max(abs(p.xy) - ${(SPAN / 2 - 0.02).toFixed(2)}, 0.);
  return extrude(texture(uFields, vec3(clamp(u, .008, .992), id - ${solids.length + 3}.)).r + length(e), p.z, D.w, bevel);
}
float one(int i, vec3 p) {
  vec3 q = aRot[i] * (p - aPos[i].xyz); float m = aKind[i].z, d;
  if (m <= 0.) d = shape(aKind[i].x, q, aBox[i], aSkin[i].x); else if (m >= 1.) d = shape(aKind[i].y, q, aBox[i], aSkin[i].x);
  else d = mix(shape(aKind[i].x, q, aBox[i], aSkin[i].x), shape(aKind[i].y, q, aBox[i], aSkin[i].x), m);
  float w = aSkin[i].y; if (w > 0.) d += w * (sin(q.x*3.1 + uTime*7.) * sin(q.y*3.7 - uTime*6.1) + .5*sin(q.x*6.3 - uTime*9. + q.y*5.));
  return d * aPos[i].w;
}
float scene(vec3 p) {
  float d = 1e3;
  for (int j = 0; j < nNear; j++) {
    int i = near[j]; float s = length(p - aBound[i].xyz) - aBound[i].w; if (s > d + aKind[i].w) continue;
    float e = one(i, p), k = aKind[i].w; float h = max(k - abs(d - e), 0.) / k; d = min(d, e) - h*h*k*.25;
  }
  return d;
}
vec3 tint(vec3 p, out float matte) {
  float d = 1e3; vec3 c = vec3(1.); matte = 0.;
  for (int j = 0; j < nNear; j++) {
    int i = near[j]; float e = one(i, p), k = max(aKind[i].w, .004); float h = clamp(.5 + .5*(d - e)/k, 0., 1.);
    c = mix(c, aCol[i], h); matte = mix(matte, aSkin[i].z, h); d = mix(d, e, h);
  }
  return c;
}
vec3 normalAt(vec3 p, float e) { vec2 k = vec2(1., -1.); return normalize(k.xyy*scene(p + k.xyy*e) + k.yyx*scene(p + k.yyx*e) + k.yxy*scene(p + k.yxy*e) + k.xxx*scene(p + k.xxx*e)); }
bool hits(vec3 ro, vec3 rd, vec4 b, float m) { vec3 q = b.xyz - ro; float t = dot(q, rd); vec3 c = q - rd*t; float r = b.w + m; return dot(c, c) < r*r && t > -r; }
void gather(vec3 ro, vec3 rd, float m) { nNear = 0; for (int i = 0; i < uCount; i++) if (hits(ro, rd, aBound[i], m + aKind[i].w*.3)) { near[nNear] = i; nNear++; } }
void around(vec3 p, float m) { nNear = 0; for (int i = 0; i < uCount; i++) if (length(p - aBound[i].xyz) < aBound[i].w + m) { near[nNear] = i; nNear++; } }
float softbox(vec3 d, vec3 n, vec3 u, vec2 t, float f) { float w = dot(d, n); if (w <= 0.) return 0.; vec3 v = cross(n, u); vec2 q = abs(vec2(dot(d, u), dot(d, v)) / w) - t; return smoothstep(f, -f, max(q.x, q.y)); }
vec3 studio(vec3 d, float f) { // what the material reflects: a room, one key softbox, one strip
  vec3 day = mix(vec3(1.02, .985, .94), vec3(.50, .41, .36), smoothstep(-.75, .8, d.y)); day = mix(day, uFloor, .35 * smoothstep(.2, -.8, d.z));
  vec3 night = mix(vec3(.050, .040, .046), vec3(.012, .009, .010), smoothstep(-.6, .7, d.y));
  vec3 c = mix(day, night, uNight);
  c += mix(2.3, 3.4, uNight) * vec3(1., .985, .96) * softbox(d, normalize(vec3(-.55, -.72, .62)), normalize(vec3(.8, -.6, 0.)), vec2(.46, .24), f);
  c += mix(.9, 2.2, uNight) * mix(vec3(1.), vec3(1., .72, .52), uNight) * softbox(d, normalize(vec3(.93, -.05, .28)), normalize(vec3(0., 1., 0.)), vec2(.95, .10), f);
  c += mix(.0, 1.1, uNight) * vec3(1., .5, .32) * softbox(d, normalize(vec3(-.8, .55, -.1)), normalize(vec3(.5, .8, 0.)), vec2(.8, .16), f*1.5);
  return c;
}
float shade(vec3 p, vec3 l, float hard) { float r = 1., t = .06; for (int i = 0; i < 26; i++) { float h = scene(p + l*t); r = min(r, .5 + .5*h*hard/t); if (r < .0) break; t += clamp(h*.8, .05, .55); if (t > 7.) break; } r = max(r, 0.); return r*r*(3. - 2.*r); }
void main() {
  vec2 px = (vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) + uJitter - uSize*.5) / 100.;
  vec3 ro = uCamXY + vec3(0., 0., uFocal - uCamZ) * uCam, rd = normalize(vec3(px, -uFocal)) * uCam;
  float wall = rd.z < -1e-4 ? -ro.z / rd.z : 1e3; o = vec4(0.);
  gather(ro, rd, .06); float t = 1e3; bool hit = false;
  if (nNear > 0) {
    float far = 0.; for (int j = 0; j < nNear; j++) { vec4 b = aBound[near[j]]; float c = dot(b.xyz - ro, rd); t = min(t, c - b.w - .3); far = max(far, c + b.w + .3); }
    t = max(t, 0.); far = min(far, wall);
    for (int i = 0; i < 90; i++) { float h = scene(ro + rd*t); if (h < .0025) { hit = true; break; } t += h*.92; if (t > far) break; }
  }
  vec3 l = normalize(vec3(-.42, -.62, .92));
  if (hit) {
    vec3 p = ro + rd*t; float matte; vec3 c = tint(p, matte); vec3 n = normalAt(p, .006), v = -rd, r = reflect(rd, n);
    float ndv = clamp(dot(n, v), 0., 1.), fresnel = .04 + .96*pow(1. - ndv, 5.);
    float thin = clamp(1. + scene(p - n*.34)/.34, 0., 1.); // light through thin parts
    gather(p + n*.03, l, .5); float lit = shade(p + n*.03, l, 3.2); around(p, 1.);
    float ao = 1.; { float a = 0.; for (int i = 1; i < 5; i++) { float e = .11*float(i*i)*.55; a += (e - scene(p + n*e)) / (1. + 1.6*e); } ao = clamp(1. - .62*a, .18, 1.); float up = clamp((p.z + .05) / .9, 0., 1.); ao *= mix(mix(1., .62, clamp(-n.z*.5 + .5, 0., 1.)), 1., up); }
    float dif = clamp((dot(n, l) + .28) / 1.28, 0., 1.) * mix(.34, 1., lit);
    c = pow(c, vec3(1.12));
    vec3 amb = mix(mix(vec3(.60, .52, .48), vec3(.86, .85, .84), clamp(-n.y*.5 + .5, 0., 1.)), vec3(.055, .045, .05), uNight);
    vec3 col = c * (amb*ao*.74 + mix(.80, .95, uNight)*vec3(1., .97, .92)*dif);
    col += c*c*(.10 + .34*thin)*mix(1., .8, uNight)*vec3(1.05, .85, .75)*mix(.45, 1., lit) * (1. - matte*.7);
    float occ = mix(.35, 1., smoothstep(-.1, .35, scene(p + r*.45)*1.6 + .1));
    col += studio(r, mix(.05, .5, matte)) * mix(fresnel*1.15 + .040, fresnel*.35 + .010, matte)*occ*ao;
    col += uNight*pow(1. - ndv, 3.)*vec3(1., .42, .22)*.35*clamp(-n.y*.4 + .6, 0., 1.);
    col = col*(1. + col*.10)/(1. + col*.36)*1.22; o = vec4(pow(clamp(col, 0., 1.), vec3(1./2.2)), 1.);
  } else if (wall < 1e3 && uShadow > 0.) { // the wall at z = 0 is transparent: only the shadows and the colour bounce are drawn
    vec3 p = ro + rd*wall; gather(p, l, 4.2); float lit = 1., oc = 0.; if (nNear > 0) lit = shade(p + vec3(0., 0., .01), l, 1.7);
    around(p, 3.2); vec3 bounce = vec3(0.);
    if (nNear > 0) { float d1 = scene(p + vec3(0., 0., .12)), d2 = scene(p + vec3(0., 0., .7)); oc = .55*exp(-max(d1, 0.)*3.4) + .30*exp(-max(d2, 0.)*1.7); float m; bounce = tint(p + vec3(0., 0., .25), m); }
    float a = clamp(1. - lit, 0., 1.)*.36 + oc*.46; a = clamp(a*uShadow, 0., .85);
    vec3 c = mix(vec3(.17, .11, .09), pow(max(bounce, 0.), vec3(1./2.2))*.55, clamp(oc*1.2, 0., .75)); o = vec4(c*a, a);
  }
  o *= uWeight;
}`;
  const COPY = `#version 300 es
precision highp float; uniform sampler2D uSum; out vec4 o; void main() { o = texelFetch(uSum, ivec2(gl_FragCoord.xy), 0); }`;

  const mul = (A, B) => { const r = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push(A[i*3]*B[j] + A[i*3+1]*B[3+j] + A[i*3+2]*B[6+j]); return r; };
  const rotation = (x, y, z) => { // rotateX, rotateY, rotateZ in the CSS order, rows
    const [a, b, c, d, e, f] = [Math.cos(x*RAD), Math.sin(x*RAD), Math.cos(y*RAD), Math.sin(y*RAD), Math.cos(z*RAD), Math.sin(z*RAD)];
    return mul(mul([1,0,0, 0,a,-b, 0,b,a], [c,0,d, 0,1,0, -d,0,c]), [e,-f,0, f,e,0, 0,0,1]);
  };

  function renderer(canvas, W, H, shapes) {
    const names = Object.keys(shapes);
    const solids = names.filter((n) => shapes[n].glsl), drawn = names.filter((n) => !shapes[n].glsl);
    const id = { ball: 0, box: 1, ring: 2 };
    solids.forEach((n, i) => (id[n] = 3 + i));
    drawn.forEach((n, i) => (id[n] = 3 + solids.length + i));
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    if (!gl) throw Error("matter.js needs WebGL2: render with `npx hyperframes render --browser-gpu`");
    const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s)); return s; };
    if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) throw Error("matter.js needs float render targets");
    const program = (frag) => {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, frag));
      gl.bindAttribLocation(p, 0, "p");
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
      return p;
    };
    const copy = program(COPY), prog = program(FRAG(solids.map((n) => shapes[n])));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const U = {};
    for (let i = 0; i < gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(prog, i); U[a.name.replace("[0]", "")] = gl.getUniformLocation(prog, a.name); }
    canvas.width = W; canvas.height = H;
    gl.viewport(0, 0, W, H);
    // The shutter's samples add up here, then land on the canvas in one go.
    gl.activeTexture(gl.TEXTURE1);
    const sum = gl.createTexture(), target = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, sum);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, W, H);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sum, 0);
    gl.useProgram(copy);
    gl.uniform1i(gl.getUniformLocation(copy, "uSum"), 1);
    gl.useProgram(prog);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.R16F, FIELD, FIELD, Math.max(1, drawn.length));
    drawn.forEach((n, i) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, FIELD, FIELD, 1, gl.RED, gl.FLOAT, field(drawer(shapes[n]))));
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);

    const reach = (name, a) => name === "ball" || name === "ring" ? 1 : name === "box" ? Math.hypot(a.w, a.h, a.d) : shapes[name].glsl ? shapes[name].bound || 1.5 : Math.hypot(1.25, a.d);
    function sample({ actors, cam, t }, jitter, weight) {
      const live = actors.filter((a) => a.s > 0.004);
      if (live.length > MAX) console.warn(`matter.js: ${live.length} actors at ${t.toFixed(2)} s, only ${MAX} drawn`);
      const v = live.slice(0, MAX);
      const f4 = () => new Float32Array(MAX * 4), pos = f4(), kind = f4(), boxes = f4(), skin = f4(), bound = f4(), rot = new Float32Array(MAX * 9), col = new Float32Array(MAX * 3);
      v.forEach((a, i) => {
        const s = [a.s * a.sx, a.s * a.sy, a.s * a.sz], R = rotation(a.rx, a.ry, a.rz);
        if (!(a.from in id) || !(a.shape in id)) throw Error(`matter.js: unknown shape "${a.from in id ? a.shape : a.from}"`);
        pos.set([a.x, a.y, a.z, Math.min(...s)], i * 4);
        kind.set([id[a.from], id[a.shape], a.morph, Math.max(a.melt, 0.001)], i * 4);
        boxes.set([a.w, a.h, Math.min(a.r, a.w, a.h), a.d], i * 4);
        skin.set([Math.min(a.bevel, a.d), a.wobble, a.matte, 0], i * 4);
        for (let c = 0; c < 3; c++) for (let l = 0; l < 3; l++) rot[i * 9 + c * 3 + l] = R[c * 3 + l] / s[l];
        bound.set([a.x, a.y, a.z, Math.max(a.morph < 1 ? reach(a.from, a) : 0, a.morph > 0 ? reach(a.shape, a) : 0) * Math.max(...s) + a.wobble * 1.5 + 0.03], i * 4);
        col.set([a.cr, a.cg, a.cb], i * 3);
      });
      const R = rotation(cam.rx, cam.ry, cam.rz), view = new Float32Array(9);
      for (let c = 0; c < 3; c++) for (let l = 0; l < 3; l++) view[c * 3 + l] = R[l * 3 + c];
      gl.uniform2f(U.uSize, W, H); gl.uniform2f(U.uJitter, jitter[0], jitter[1]); gl.uniform1f(U.uWeight, weight);
      gl.uniform1f(U.uFocal, FOCAL); gl.uniform1f(U.uCamZ, cam.z); gl.uniform1f(U.uNight, cam.night); gl.uniform1f(U.uShadow, cam.shadow); gl.uniform1f(U.uTime, t);
      gl.uniformMatrix3fv(U.uCam, false, view); gl.uniform3f(U.uCamXY, cam.x, cam.y, 0); gl.uniform3f(U.uFloor, cam.fr, cam.fg, cam.fb); gl.uniform1i(U.uCount, v.length);
      gl.uniform4fv(U.aPos, pos); gl.uniform4fv(U.aKind, kind); gl.uniform4fv(U.aBox, boxes); gl.uniform4fv(U.aSkin, skin); gl.uniform4fv(U.aBound, bound); gl.uniformMatrix3fv(U.aRot, false, rot); gl.uniform3fv(U.aCol, col);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    return function draw(samples) { // the canvas is the mean of the samples; their jitter smooths the edges
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      samples.forEach((s, k) => sample(s, [((k * 0.618) % 1) - 0.5, (k + 0.5) / samples.length - 0.5], 1 / samples.length));
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(copy);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(prog);
      gl.finish();
    };
  }

  /* ---------- the film: actors, camera, words, colour floods, on one timeline */
  function film(o) {
    const root = document.querySelector(o.root || "[data-composition-id]");
    const W = +root.dataset.width, H = +root.dataset.height, LEN = +root.dataset.duration;
    const canvas = root.querySelector("canvas"), worlds = [...root.querySelectorAll(".m-world")];
    const floor = root.querySelector(".m-floor");
    canvas.style.width = W + "px"; canvas.style.height = H + "px";
    const tl = gsap.timeline({ paused: true }).to({}, { duration: LEN });

    const T = tracks(), actors = [], floods = [], glued = [], hooks = [], letters = {};
    const cam = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, night: 0, shadow: 1, fr: 0, fg: 0, fb: 0 };
    const idle = o.idle ?? 1, shutter = o.shutter ?? 200, fps = +root.dataset.fps || 30, lagTable = [];
    const curve = (e) => (typeof e === "function" ? e : gsap.parseEase(e));
    const props = (p) => { const { color, ...rest } = p; if (!color) return rest; const [cr, cg, cb] = linear(color); return { ...rest, cr, cg, cb }; };
    const isNight = (hex) => { const [r, g, b] = linear(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.12 ? 1 : 0; };
    const ground = (hex) => { const [fr, fg, fb] = linear(hex), n = isNight(hex); return { fr, fg, fb, night: n, shadow: n ? 0.5 : 1 }; };

    const F = {
      tl, cam, width: W, height: H, length: LEN,
      // A volume. shape: "ball", "box" (w, h, r, d = half width, half height, corner, half depth), "ring" (d = tube), or a name from `shapes`.
      actor(p = {}) {
        const a = { x: 0, y: 0, z: 1, s: 0, sx: 1, sy: 1, sz: 1, rx: 0, ry: 0, rz: 0, w: 1, h: 1, r: 0.3, d: 0.3, bevel: 0.12, melt: 0.02, matte: 0, wobble: 0, lag: 1, shape: "ball", from: "ball", morph: 0, ...props({ color: "#dc6432", ...p }) };
        a.shapes = [{ t: 0, d: 0, name: a.shape }];
        actors.push(a);
        return a;
      },
      set(a, t, p) { T.add(a, t, 0, props(p), null); return F; },
      to(a, t, d, p, ease = "power3.inOut") { T.add(a, t, d, props(p), curve(ease)); return F; },
      spring(a, t, d, bounce, p) { const s = kSpring(d, bounce); T.add(a, t, s.duration, props(p), curve(s.ease)); return F; },
      shape(a, t, d, name) { a.shapes.push({ t, d, name }); a.shapes.sort((x, y) => x.t - y.t); return F; },
      camera(t, d, p, ease = "sine.inOut") { T.add(cam, t, d, p, curve(ease)); return F; },
      // Flattened by an impact at t, then back on a spring.
      squash(a, t, f = 0.3) { F.to(a, t, 0.06, { sy: 1 - f, sx: 1 + f * 0.55, sz: 1 + f * 0.4 }, "power2.out"); return F.spring(a, t + 0.06, 0.42, 0.55, { sy: 1, sx: 1, sz: 1 }); },
      // A real jump: x at constant speed, y up then down. `top` is the highest y.
      hop(a, t, d, x, y, top) { F.to(a, t, d, { x }, "none"); F.to(a, t, d / 2, { y: top }, "power2.out"); return F.to(a, t + d / 2, d / 2, { y }, "power2.in"); },
      // Drops thrown from (x, y, z), slowed, then pulled back into the matter at `back`. Pass the drops: F.drops(8) once per film.
      drops(n, p) { return Array.from({ length: n }, () => F.actor({ melt: 0.45, ...p })); },
      splash(drops, t, { x = 0, y = 0, z = 1, reach = 4, size = 1, color, out = 0.42, home = 0.34, back } = {}) {
        const b = { x, y, z, ...back };
        drops.forEach((g, i) => {
          const a = 0.3 + (i / drops.length) * 6.2832 + 0.28 * Math.sin(i * 5.1), q = reach * (0.62 + 0.38 * Math.abs(Math.sin(i * 2.7 + 1)));
          F.set(g, t, { x, y, z, s: 0.3 * size, ...(color ? { color } : {}) });
          F.to(g, t + 0.001, out, { x: x + Math.cos(a) * q * 1.25, y: y + Math.sin(a) * q, z: z + 0.9 * Math.sin(i * 2.1), s: (0.17 + 0.18 * Math.abs(Math.sin(i * 3.3))) * size }, "power3.out");
          F.to(g, t + out + 0.001 + i * 0.015, home, { x: b.x, y: b.y, z: b.z, s: 0.02 }, "power2.in");
          F.set(g, t + out + home + 0.02 + i * 0.015, { s: 0 });
        });
        return F;
      },
      // The ground: its first colour, then paint that spills over the frame from a point (frame units, 0,0 = centre). Another seed, another outline.
      // ink: { "#line": hex } recolours each letter of a line when the edge of the flood reaches it.
      ground(hex) { floor.style.backgroundColor = hex; Object.assign(cam, ground(hex)); return F; },
      flood(hex, t, { x = 0, y = 0, d = 0.55, ink = {}, seed = 1 } = {}) {
        const el = floor.appendChild(Object.assign(document.createElement("div"), { className: "m-flood" })), v = { r: 0 }, spill = kSpill(seed);
        el.style.backgroundColor = hex;
        const max = Math.hypot(W / 2 + Math.abs(x) * 100, H / 2 + Math.abs(y) * 100) * 1.03;
        floods.push({ el, v, spill, x: W / 2 + x * 100, y: H / 2 + y * 100, max });
        for (const [sel, color] of Object.entries(ink)) letters[sel].forEach((s, i) => {
          const dx = F.letterX(sel, i) - x, dy = gsap.getProperty(sel, "y") / 100 - y, far = (Math.hypot(dx, dy) * 100) / spill.reach(Math.atan2(dy, dx));
          tl.set(s, { color }, t + d * (1 - Math.cbrt(1 - Math.min(1, far / max)))); // power2.out, read backwards
        });
        F.to(v, t, d, { r: 1 }, "power2.out");
        return F.to(cam, t, 0.2, ground(hex), "none");
      },
      // A line of type in the 3D world: one element, placed by its centre, split into letters.
      word(sel, { x = 0, y = 0, z = 0, size = 300, color = "#fff", split = true } = {}) {
        const el = document.querySelector(sel);
        gsap.set(el, { x: x * 100, y: y * 100, z: z * 100, xPercent: -50, yPercent: -50, fontSize: size, color, opacity: 0 });
        if (split) {
          const text = el.textContent;
          el.setAttribute("aria-label", text);
          el.textContent = "";
          letters[sel] = [...text].map((c) => el.appendChild(Object.assign(document.createElement("span"), { className: "m-letter", textContent: c === " " ? "\u00a0" : c })));
        } else letters[sel] = [el];
        return letters[sel];
      },
      // x of a letter's centre, in world units: where a ball lands on it.
      letterX(sel, i) { const el = document.querySelector(sel), s = letters[sel][i]; return (gsap.getProperty(el, "x") + s.offsetLeft + s.offsetWidth / 2 - el.offsetWidth / 2) / 100; },
      // Letters arrive one after the other on a spring. order: "first", "centre". from: { y, z, rx, scale }.
      enter(sel, t, { gap = 0.024, d = 0.6, bounce = 0.22, order = "first", from = {} } = {}) {
        const l = letters[sel], m = (l.length - 1) / 2, f = { y: 95, z: -260, rx: -75, scale: 0.72, ...from };
        tl.set(sel, { opacity: 1 }, Math.max(0, t - 0.02));
        l.forEach((s, i) => {
          const q = t + (order === "centre" ? Math.abs(i - m) : i) * gap;
          tl.fromTo(s, { yPercent: f.y, rotationX: f.rx, z: f.z, scale: f.scale }, { yPercent: 0, rotationX: 0, z: 0, scale: 1, immediateRender: true, ...kSpring(d, bounce) }, q);
          tl.fromTo(s, { opacity: 0 }, { opacity: 1, duration: 0.1, ease: "none", immediateRender: true }, q);
        });
        return F;
      },
      // Letters leave. x, y: common push in px; spread: px added outward per side; turn: degrees; scale; z.
      leave(sel, t, { gap = 0.01, d = 0.36, x = 0, y = 0, z = 0, spread = 0, turn = 0, scale = 1, order = "first", ease = "power3.in" } = {}) {
        const l = letters[sel], m = (l.length - 1) / 2;
        l.forEach((s, i) => {
          const q = t + (order === "centre" ? Math.abs(i - m) : i) * gap, k = (i - m) / (m || 1);
          tl.to(s, { x: x + spread * k, y, z, rotation: turn * (k || 0.3), scale, duration: d, ease }, q);
          tl.to(s, { opacity: 0, duration: 0.09, ease: "none" }, q + d - 0.09);
        });
        return F;
      },
      // HTML stuck on the front face of a volume: it follows its position and rotation. top: sits above a bar.
      glue(sel, a, { gap = 0.02, top = false } = {}) { glued.push({ el: document.querySelector(sel), i: actors.indexOf(a), gap, top }); return F; },
      // Called on every frame with (t, dry) after the tracks: edit actors in place (an orbit), or write text (a counter). dry: the lag pass, no DOM.
      frame(fn) { hooks.push(fn); return F; },
      cue: (kind, t, opt) => kCue(tl, kind, t, opt),
      // Where a point of the world falls on screen, in px: for a cursor or a flat label.
      screen(x, y, z = 0) {
        const p = [x - cam.x, y - cam.y, z], turn = (i, k, a) => { const c = Math.cos(a), s = Math.sin(a), u = p[i], v = p[k]; p[i] = u * c - v * s; p[k] = u * s + v * c; };
        turn(0, 1, cam.rz * RAD); turn(2, 0, cam.ry * RAD); turn(1, 2, cam.rx * RAD);
        const f = FOCAL / (FOCAL - p[2] - cam.z);
        return [W / 2 + p[0] * 100 * f, H / 2 + p[1] * 100 * f];
      },
    };

    // Lag: each volume trails its own speed, then trembles. Simulated once at 240 Hz, read back at any time, so seeking stays exact.
    const STEP = 1 / 240, N = Math.ceil(LEN / STEP) + 2;
    const copy = () => actors.map((a) => ({ ...a })), restore = (saved) => actors.forEach((a, i) => Object.assign(a, saved[i]));
    function simulate() {
      const w = 26, z = 0.3, st = actors.map(() => ({ x: 0, y: 0, u: 0, v: 0, px: null, py: 0, ps: 0 }));
      actors.forEach((_, i) => (lagTable[i] = new Float32Array(N * 2)));
      for (let n = 0; n < N; n++) {
        const t = Math.min(n * STEP, LEN - 0.001);
        T.seek(t);
        const saved = copy();
        hooks.forEach((fn) => fn(t, true));
        actors.forEach((a, i) => {
          const q = st[i];
          let vx = 0, vy = 0;
          if (q.px !== null && a.s > 0.01 && q.ps > 0.01) { vx = (a.x - q.px) / STEP; vy = (a.y - q.py) / STEP; if (Math.hypot(vx, vy) > 140) vx = vy = 0; } // a jump by set() is not a move
          q.px = a.x; q.py = a.y; q.ps = a.s;
          q.u += (w * w * (vx - q.x) - 2 * z * w * q.u) * STEP; q.v += (w * w * (vy - q.y) - 2 * z * w * q.v) * STEP;
          q.x += q.u * STEP; q.y += q.v * STEP;
          lagTable[i][n * 2] = q.x; lagTable[i][n * 2 + 1] = q.y;
        });
        restore(saved);
      }
    }
    // The state of the whole scene at t: tracks, hooks, shape in progress, lag, idle camera.
    function pose(t, dry) {
      T.seek(t);
      const saved = copy(), still = { ...cam };
      hooks.forEach((fn) => fn(t, dry));
      const n = t / STEP, i0 = Math.floor(n), q = n - i0, clamp = (v, m) => Math.max(-m, Math.min(m, v));
      actors.forEach((a, i) => {
        let c = 0;
        while (c + 1 < a.shapes.length && t >= a.shapes[c + 1].t) c++;
        const s = a.shapes[c], x = s.d ? Math.min(1, (t - s.t) / s.d) : 1;
        a.shape = s.name; a.from = x < 1 && c ? a.shapes[c - 1].name : s.name;
        a.morph = x >= 1 ? 0 : smooth(0, 1, x) * 0.5 + (1 - Math.pow(1 - x, 3)) * 0.5;
        const L = lagTable[i], vx = L[i0 * 2] * (1 - q) + L[i0 * 2 + 2] * q, vy = L[i0 * 2 + 1] * (1 - q) + L[i0 * 2 + 3] * q;
        if (a.shape === "ball" && a.from === "ball" && Math.abs(a.sx - 1) < 0.02) { // a ball stretches along its path
          const e = Math.min(0.55, Math.hypot(vx, vy) * 0.017) * a.lag;
          a.rz = Math.atan2(vy, vx) / RAD; a.sx = 1 + e; a.sy = 1 / Math.sqrt(1 + e); a.sz *= a.sy;
        } else { // anything else leans
          a.ry += clamp(vx * 1.1, 26) * a.lag; a.rx -= clamp(vy * 1.1, 26) * a.lag; a.rz += clamp(vx * 0.22, 8) * a.lag;
        }
      });
      cam.ry += idle * 1.5 * Math.sin(t * 1.45); cam.rx += idle * 1.1 * Math.sin(t * 1.9 + 1); cam.x += idle * 0.1 * Math.sin(t * 1.15 + 2); cam.rz += idle * 0.5 * Math.sin(t * 1.05);
      const state = { t, actors: copy(), cam: { ...cam } };
      Object.assign(cam, still);
      restore(saved);
      return state;
    }
    // Longest path on screen between two states, in px: how many samples the shutter needs.
    const travel = (p, q) => {
      const view = Math.hypot(p.cam.x - q.cam.x, p.cam.y - q.cam.y) * 100 + (Math.abs(p.cam.rx - q.cam.rx) + Math.abs(p.cam.ry - q.cam.ry) + Math.abs(p.cam.rz - q.cam.rz)) * RAD * 500 + Math.abs(p.cam.z - q.cam.z) * 40;
      return view + Math.max(0, ...p.actors.map((a, i) => {
        const b = q.actors[i], size = Math.max(a.s, b.s) * 100, turn = Math.abs(a.rx - b.rx) + Math.abs(a.ry - b.ry) + (a.shape === "ball" ? 0 : Math.abs(a.rz - b.rz));
        return a.s < 0.004 && b.s < 0.004 ? 0 : Math.hypot(a.x - b.x, a.y - b.y) * 100 + turn * RAD * size + Math.abs(a.s - b.s) * 100;
      }));
    };
    let draw = null;
    function paint() {
      if (!draw) return;
      const at = (t) => Math.min(Math.max(t, 0), LEN - 0.001), t = at(tl.time()), open = shutter / 360 / fps;
      const now = pose(t, false);
      const c = now.cam, css = `translateZ(${c.z * 100}px) rotateX(${c.rx}deg) rotateY(${c.ry}deg) rotateZ(${c.rz}deg) translate3d(${-c.x * 100}px,${-c.y * 100}px,0)`;
      worlds.forEach((w) => (w.style.transform = css));
      floods.forEach((f) => (f.el.style.clipPath = f.spill.path(f.v.r * f.max, f.x, f.y)));
      glued.forEach(({ el, i, gap, top }) => {
        const a = now.actors[i];
        el.style.transform = `translate3d(${a.x * 100}px,${a.y * 100}px,${a.z * 100}px) rotateX(${a.rx}deg) rotateY(${a.ry}deg) rotateZ(${a.rz}deg) translate3d(0,${top ? -a.h * a.s * 100 : 0}px,${((top ? 0.3 : a.d) * a.s + gap) * 100}px) scale(${a.sx},${a.sy})`;
      });
      // Real motion blur, inside the canvas: the frame is the mean of the poses the open shutter saw, centred on t.
      const n = tl.paused() ? Math.min(32, Math.max(8, Math.ceil(travel(pose(at(t - open / 2), true), pose(at(t + open / 2), true)) / 4))) : 2;
      draw(Array.from({ length: n }, (_, k) => pose(at(t + ((k + 0.5) / n - 0.5) * open), true)));
      T.seek(t); // floods read their radius from the tracks
    }
    // build(F) writes the film. It runs once the fonts are there: letters are measured to place things on them.
    F.start = (build) => (window.__matterReady = Promise.all([...document.fonts].map((f) => f.load())).then(() => {
      build(F);
      simulate();
      draw = window.__kMeasure ? () => { canvas.__kUndrawn = {}; } : renderer(canvas, W, H, o.shapes || {}); // the measuring scripts read the page, not the canvas
      tl.eventCallback("onUpdate", paint);
      paint();
    }));
    return F;
  }
  return { film, linear, smooth };
})();
