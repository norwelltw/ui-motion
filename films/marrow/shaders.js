/* shaders.js: one light model for everything on the bed. Each pass of the camera takes one direction of the moon (or sun), one of the
   sky and one lit window, and marches a ray through the height of the duvet and the pillow and the boxes of the carriages towards it.
   The mean of the passes gives soft shadows, contact shadows, ambient occlusion and the warm pools that draw the folds. */
window.Shade = (() => {
  const T = window.THREE, W = window.World;
  const v3 = () => new T.Vector3(), col = () => new T.Color();
  const U = {
    hTex: { value: null }, pTex: { value: null },
    uKeyDir: { value: v3() }, uKeyCol: { value: col() }, uKeySize: { value: 0.03 }, uZen: { value: col() }, uHor: { value: col() }, uBounce: { value: col() },
    uCarP: { value: Array.from({ length: 8 }, () => new T.Vector4()) }, uCarD: { value: Array.from({ length: 8 }, () => new T.Vector4(1, 0, 0, 0)) }, uCars: { value: 0 },
    uWin: { value: col() }, uHeadP: { value: v3() }, uHeadD: { value: v3() }, uHead: { value: col() }, uPass: { value: 0 }, uFog: { value: 0.006 },
  };
  const COMMON = `
    #define R(a) (fract(sin(dot(gl_FragCoord.xy + vec2(uPass * 17.31 + a, uPass * 5.77), vec2(12.9898, 78.233))) * 43758.5453))
    uniform sampler2D hTex, pTex; uniform vec3 uKeyDir, uKeyCol, uZen, uHor, uBounce, uWin, uHeadP, uHeadD, uHead; uniform float uKeySize, uPass, uFog;
    uniform vec4 uCarP[8], uCarD[8]; uniform int uCars;
    vec4 bed(vec2 p) { return texture2D(hTex, (p - vec2(${W.X0}., ${W.Z0}.)) / vec2(${W.X1 - W.X0}., ${W.Z1 - W.Z0}.) * vec2(${2799 / 2800}, ${1999 / 2000}) + vec2(.5 / 2800., .5 / 2000.)); }
    vec2 pil(vec2 p) { vec2 q = (p - vec2(${W.PX - W.HX}., ${-W.HZ})) / vec2(${2 * W.HX}., ${2 * W.HZ}); if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) return vec2(1e3, -1e3); return texture2D(pTex, q).xy; }
    float march(vec3 p, vec3 d, float reach, float j) {
      float t = .035 + .05 * j, step_ = .07;
      for (int i = 0; i < 30; i++) {
        if (t > reach) break;
        vec3 q = p + d * t;
        if (q.y < bed(q.xz).a - .006) return 0.;
        vec2 k = pil(q.xz); if (q.y > k.x + .03 && q.y < k.y - .03) return 0.;
        t += step_ * (.7 + .6 * j); step_ *= 1.15;
      }
      return 1.;
    }
    float trains(vec3 p, vec3 d, float reach) { // the carriages as boxes: what they hide
      float v = 1.;
      for (int i = 0; i < 8; i++) {
        if (i >= uCars) break;
        vec3 c = uCarP[i].xyz, u = uCarD[i].xyz, s = normalize(vec3(-u.z, 0., u.x)), w = cross(s, u);
        vec3 o = p - c, lo = vec3(dot(o, u), dot(o, w), dot(o, s)), ld = vec3(dot(d, u), dot(d, w), dot(d, s));
        ld = sign(ld + 1e-6) * max(abs(ld), vec3(1e-4));
        for (int b = 0; b < 2; b++) {
          vec3 mn = b == 0 ? vec3(-uCarP[i].w, .27, -.45) : vec3(-uCarP[i].w + .25, .02, -.34), mx = b == 0 ? vec3(uCarP[i].w, 1.27, .45) : vec3(uCarP[i].w - .25, .27, .34);
          vec3 a = (mn - lo) / ld, z = (mx - lo) / ld, n = min(a, z), f = max(a, z);
          float t0 = max(max(n.x, n.y), n.z), t1 = min(min(f.x, f.y), f.z);
          if (t1 > max(t0, .012) && t0 < reach) v *= b == 0 ? 0. : .35;
        }
      }
      return v;
    }
    vec3 sky(vec3 d) { float y = clamp(d.y, 0., 1.); return mix(uHor, uZen, pow(y, .5)); }
    /* light arriving at p on a surface n: key, sky, windows, headlamp */
    vec3 arrive(vec3 p, vec3 n, vec3 from, float wrap, float jit) {
      vec3 sum = vec3(0.);
      vec3 jd = normalize(uKeyDir + uKeySize * (vec3(R(1.), R(2.), R(3.)) * 2. - 1.));
      float nl = max(0., (dot(n, jd) + wrap) / (1. + wrap));
      if (nl > 0.) sum += uKeyCol * nl * march(from, jd, 16., R(4.)) * trains(from, jd, 16.);
      // one direction of the sky
      float a = R(5.) * 6.2832, q = sqrt(R(6.)); vec3 t1 = normalize(cross(n, abs(n.x) < .9 ? vec3(1,0,0) : vec3(0,0,1))), t2 = cross(n, t1);
      vec3 d = normalize(t1 * cos(a) * q + t2 * sin(a) * q + n * sqrt(1. - q * q));
      float open_ = march(from, d, 4.5, R(7.)) * trains(from, d, 4.5);
      sum += open_ * (d.y > 0. ? sky(d) : uBounce) + (1. - open_) * uBounce * .25;
      // one lit window, chosen by what each could give
      vec3 pick = vec3(0.), dirP = vec3(0.); float total = 0., wp = 0., distP = 0., u0 = R(8.);
      for (int i = 0; i < 9; i++) {
        if (i > uCars) break;
        vec3 e, c; float g;
        if (i == uCars) { // the headlamp
          vec3 v = uHeadP - p; float d2 = dot(v, v); vec3 l = v / sqrt(d2);
          float cone = smoothstep(.72, .97, dot(-l, uHeadD));
          c = uHead * cone * max(0., (dot(n, l) + wrap) / (1. + wrap)) / (1. + d2 * .22); e = uHeadP;
        } else {
          if (uCarD[i].w <= 0.) continue;
          vec3 u = uCarD[i].xyz, s = normalize(vec3(-u.z, 0., u.x)), o = p - uCarP[i].xyz;
          float side = dot(o, s) >= 0. ? 1. : -1., x = (floor(R(9. + float(i)) * 7.) - 3. + (R(21. + float(i)) - .5) * .7) * .5;
          x = mix(x, clamp(dot(o, u), -1.75, 1.75), 0.);
          e = uCarP[i].xyz + u * x + s * side * .49 + vec3(0., .68 + .3 * R(33. + float(i)), 0.);
          vec3 v = e - p; float d2 = dot(v, v); vec3 l = v / sqrt(d2);
          float out_ = max(0., side * dot(-l, s)) ;
          c = uWin * uCarD[i].w * out_ * max(0., (dot(n, l) + wrap) / (1. + wrap)) / (d2 + .35);
        }
        g = dot(c, vec3(.3, .6, .1)); if (g <= 0.) continue;
        total += g;
        float pr = g / total; if (u0 < pr) { pick = c / g; dirP = e - from; u0 /= pr; } else u0 = (u0 - pr) / (1. - pr);
      }
      if (total > 0.) { float L = length(dirP); vec3 l = dirP / L; sum += pick * total * march(from, l, L - .05, R(10.)) * trains(from, l, L - .02); }
      return sum;
    }
    vec3 haze(vec3 c, vec3 p) { float k = 1. - exp(-max(length(p - cameraPosition) - 9., 0.) * uFog); return mix(c, uHor * 1.15, k); }
  `;

  const VS = `varying vec3 vP, vN; void main() {
    mat4 M = modelMatrix;
    #ifdef USE_INSTANCING
    M = M * instanceMatrix;
    #endif
    vec4 w = M * vec4(position, 1.); vP = w.xyz; vN = normalize(mat3(M) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
  const make = (vs, fs, extra = {}, o = {}) => new T.ShaderMaterial({ uniforms: { ...U, ...extra }, vertexShader: vs, fragmentShader: COMMON + fs, ...o });

  /* washed cotton: a weave one can count at close range, slubs, creases, two rows of stitches along every seam */
  const FABRIC = `
    float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)), dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + vec2(1, 1), vec2(127.1, 311.7)))) * 43758.5453); return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
    float weave(vec2 p, out vec2 grad) { // height of the threads and its slope, fading where a thread is thinner than a pixel
      const float K = 26.;
      vec2 q = p * K + vec2(vn(p * 2.3), vn(p * 2.3 + 9.)) * 1.3;
      vec2 c = floor(q), f = fract(q); float over = mod(c.x + c.y, 2.);
      float row = .7 + .6 * vn(vec2(floor(over > .5 ? q.y : q.x) * 7.1, dot(p, over > .5 ? vec2(1., 0.) : vec2(0., 1.)) * 1.6));
      vec2 s = sin(3.14159 * f), d = cos(3.14159 * f) * 3.14159;
      float h; if (over > .5) { h = s.y * (.6 + .4 * s.x) * row; grad = vec2(s.y * .4 * d.x, d.y * (.6 + .4 * s.x)) * row; }
      else { h = s.x * (.6 + .4 * s.y) * row; grad = vec2(d.x * (.6 + .4 * s.y), s.x * .4 * d.y) * row; }
      float fade = clamp(1.6 - max(fwidth(q.x), fwidth(q.y)) * 2.2, 0., 1.);
      grad *= fade; return mix(.55, h, fade);
    }
    float stitch(vec2 p, out vec2 grad) { // the quilting lines of World.seam, one thread each side
      float P = ${W.P}.;
      float h = 0.; grad = vec2(0.);
      vec2 a = vec2(p.x + 3.5, p.y); a -= floor(a / P + .5) * P;
      for (int axis = 0; axis < 2; axis++) {
        float d = axis == 0 ? a.x : a.y, along = axis == 0 ? p.y : p.x;
        d += .05 * (vn(vec2(along * .7, float(axis) * 9.)) - .5);
        float side = abs(d) - .085, u = fract(along / .19 + .13 * vn(vec2(along * 1.3, 2.)));
        float dash = smoothstep(.02, .14, u) * smoothstep(.92, .78, u), across = max(0., 1. - side * side / (.017 * .017));
        float t = dash * across; h = max(h, t);
        float g = -side / (.017 * .017) * sign(d) * dash * step(1e-4, across) * .012;
        if (axis == 0) grad.x += g; else grad.y += g;
        h -= .7 * exp(-side * side / .0006) * (1. - dash) * .6;
      }
      return h;
    }
  `;
  const cloth = () => make(VS, FABRIC + `
    varying vec3 vP, vN;
    void main() {
      vec4 b = bed(vP.xz); vec3 n = normalize(b.xyz);
      vec2 gw, gs; float w = weave(vP.xz, gw); float st = stitch(vP.xz + vec2(0.), gs);
      float crease = vn(vP.xz * 3.1) - .5, cx = vn((vP.xz + vec2(.04, 0.)) * 3.1) - .5, cz = vn((vP.xz + vec2(0., .04)) * 3.1) - .5;
      vec2 cr = vec2(cx - crease, cz - crease) / .04;
      float fx = vn((vP.xz + vec2(.012, 0.)) * 13.) - vn(vP.xz * 13.), fz = vn((vP.xz + vec2(0., .012)) * 13.) - vn(vP.xz * 13.);
      n = normalize(n - vec3(gw.x, 0., gw.y) * .11 - vec3(gs.x, 0., gs.y) * .45 - vec3(cr.x, 0., cr.y) * .022 - vec3(fx, 0., fz) * .2);
      vec3 p = vP; p.y = b.a; vec3 from = p + vec3(0., .012, 0.);
      vec3 V = normalize(cameraPosition - p);
      vec3 albedo = vec3(.80, .775, .73) * (.86 + .2 * w) * (.94 + .12 * vn(vP.xz * .9)) * (1. + .22 * st);
      vec3 light = arrive(p, n, from, .22, 0.);
      float fuzz = pow(1. - clamp(dot(n, V), 0., 1.), 3.);
      vec3 c = albedo * light * (1. + .9 * fuzz);
      gl_FragColor = vec4(haze(c, p), 1.);
    }`);

  const pillow = () => make(VS, FABRIC + `
    varying vec3 vP, vN;
    void main() {
      vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n;
      vec2 gw; float w = weave(vP.xz + vP.y * .7, gw);
      float fx = vn((vP.xz + vec2(.05, 0.)) * 3.) - vn(vP.xz * 3.), fz = vn((vP.xz + vec2(0., .05)) * 3.) - vn(vP.xz * 3.);
      n = normalize(n - vec3(gw.x, 0., gw.y) * .1 - vec3(fx, 0., fz) * .5);
      vec3 V = normalize(cameraPosition - vP);
      vec3 albedo = vec3(.84, .815, .77) * (.88 + .18 * w);
      vec3 light = arrive(vP, n, vP + n * .08, .3, 0.);
      // the windows seen through the down, from underneath
      vec3 glow = vec3(0.);
      for (int i = 0; i < 8; i++) { if (i >= uCars) break; vec3 c = uCarP[i].xyz; vec2 k = pil(c.xz); if (k.y < -100.) continue;
        vec3 o = vP - (c + vec3(0., .8, 0.)); o.x -= clamp(dot(o, uCarD[i].xyz), -1.7, 1.7); float d2 = dot(o, o); glow += uWin * uCarD[i].w * exp(-d2 * .34); }
      vec3 c = albedo * light * (1. + .7 * pow(1. - clamp(dot(n, V), 0., 1.), 3.)) + glow * vec3(.05, .022, .006);
      gl_FragColor = vec4(haze(c, vP), 1.);
    }`, {}, { side: T.DoubleSide });

  /* paint, metal, wood: the same light, plus what a polished thing reflects */
  const solid = (hex, { rough = 0.35, metal = 0, coat = 0.04, glow = 0, cloth: soft = 0 } = {}) => make(VS, `
    uniform vec3 base; uniform float rough, metal, coat, glow;
    varying vec3 vP, vN;
    vec3 room(vec3 r, float gloss) { // the night, the bed, the moon and two long soft lights of a model photographer
      vec3 c = r.y > 0. ? sky(r) * 1.3 : mix(uHor * .8, uBounce * 1.6, clamp(-r.y * 3., 0., 1.));
      float m = max(dot(r, uKeyDir), 0.); c += uKeyCol * (pow(m, mix(12., 220., gloss)) * mix(.5, 3., gloss));
      c += (uHor + uKeyCol * .25) * 1.5 * smoothstep(mix(.3, .06, gloss), 0., abs(r.y - .42)) * smoothstep(-.3, .6, r.z);
      c += uWin * .012 * smoothstep(.35, 0., abs(r.y + .1));
      return c;
    }
    void main() {
      vec3 n = normalize(vN); vec3 V = normalize(cameraPosition - vP); if (dot(n, V) < 0. && !gl_FrontFacing) n = -n;
      vec3 from = vP + n * .015;
      vec3 light = arrive(vP, n, from, .06, 0.);
      vec3 r = reflect(-V, n); r = normalize(r + rough * rough * (vec3(R(41.), R(42.), R(43.)) - .5) * 1.6);
      float f = coat + (1. - coat) * pow(1. - clamp(dot(n, V), 0., 1.), 5.);
      float open_ = march(from, r, 3., R(44.)) * trains(from, r, 3.);
      vec3 env = room(r, 1. - rough) * mix(.06, 1., open_);
      vec3 c = base * light * (1. - metal) + env * mix(vec3(f), base, metal) + metal * base * light * .12;
      c += base * glow;
      // what the lit cloth under the windows gives back to the skirt of the train, and a low soft card along the track
      float low_ = exp(-max(vP.y - bed(vP.xz).a - .2, 0.) * 2.2), face = max(0., dot(n, V));
      c += base * uWin * .16 * low_ * (1. - .6 * abs(n.y)) * (1. - metal);
      c += base * (uHor * 1.6 + uKeyCol * .22) * (.35 + .65 * face) * (1. - metal);
      gl_FragColor = vec4(haze(c, vP), 1.);
    }`, { base: { value: new T.Color(hex) }, rough: { value: rough }, metal: { value: metal }, coat: { value: coat }, glow: { value: glow } }, { side: T.DoubleSide });

  /* a window: behind the glass, a real little room (interior mapping), then the glass itself */
  const windows = () => make(`
    attribute vec4 aWin; varying vec4 vWin; varying vec3 vP, vN, vRay, vL;
    void main() { vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vWin = aWin; vL = position;
      vec3 eyeL = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz; vRay = position - eyeL; gl_Position = projectionMatrix * viewMatrix * w; }`, `
    uniform float lit; varying vec4 vWin; varying vec3 vP, vN, vRay, vL;
    float h1(float a) { return fract(sin(a * 91.7) * 4375.85); }
    void main() {
      float W_ = .39, H_ = .36, D = .42;
      vec3 r = normalize(vRay); float side = sign(vL.z);
      vec3 rd = vec3(r.x, r.y, -r.z * side); rd.z = max(rd.z, .02); // z: into the compartment
      vec3 o = vec3((vWin.x - .5) * W_, (vWin.y - .5) * H_, 0.);
      vec3 half_ = vec3(W_ * .66, H_ * .62, D);
      vec3 t3 = (vec3(sign(rd.x) * half_.x, sign(rd.y) * half_.y, D) - o) / rd;
      float t = min(min(t3.x, t3.y), t3.z); vec3 q = o + rd * t;
      float seed = vWin.z, side_ = vWin.w;
      vec3 lamp = vec3((h1(seed) > .5 ? .15 : -.15), .06, D - .03);
      vec3 col;
      vec3 wall = mix(vec3(.36, .17, .07), vec3(.30, .20, .12), h1(seed + 3.));
      if (t == t3.z) { col = wall * (.8 + .2 * step(.5, fract(q.x * 34.))); // panelled back wall
        if (abs(q.y + .0) < .006) col *= .4; }
      else if (t == t3.y) col = q.y < 0. ? vec3(.12, .05, .03) : vec3(.55, .4, .25);
      else col = wall * .7;
      // the berth: a plane at sheet height, and its front
      float yb = -.085, zf = .1; 
      if (rd.y < 0.) { float tb = (yb - o.y) / rd.y; vec3 b = o + rd * tb; if (tb > 0. && tb < t && b.z > zf && abs(b.x) < half_.x) { t = tb; q = b;
          float pil_ = smoothstep(.02, 0., length(vec2((b.x - lamp.x * .9) * 1.0, (b.z - D + .1) * 1.3)) - .075);
          col = mix(vec3(.82, .79, .72), vec3(.95, .93, .88), pil_) * (.9 + .1 * sin(b.x * 90. + sin(b.z * 40.) * 2.));
          if (b.x * sign(lamp.x) < -.02) col = mix(vec3(.07, .12, .2), vec3(.11, .18, .3), .5 + .5 * sin(b.x * 120. + b.z * 30.)); // the folded blanket
      } }
      { float tf = (zf - o.z) / rd.z; vec3 b = o + rd * tf; if (tf > 0. && tf < t && b.y < yb && abs(b.x) < half_.x) { t = tf; q = b; col = b.y > yb - .045 ? vec3(.7, .66, .58) : vec3(.2, .08, .04); } }
      // the pillow stands a little proud of the sheet
      { vec3 c0 = vec3(lamp.x * .95, yb + .012, D - .1), rr = vec3(.085, .036, .06), oo = (o - c0) / rr, dd = rd / rr; float A = dot(dd, dd), B = dot(oo, dd), C = dot(oo, oo) - 1., k = B * B - A * C;
        if (k > 0.) { float tp = (-B - sqrt(k)) / A; if (tp > 0. && tp < t) { t = tp; q = o + rd * tp; vec3 nn = normalize((q - c0) / rr / rr); col = vec3(.9, .87, .8) * (.55 + .45 * max(0., dot(nn, normalize(lamp - q)))); } } }
      float dl = length(q - lamp);
      vec3 room_ = col * (vec3(1., .66, .34) * (.16 / (dl * dl * 9. + .12)) + vec3(.5, .34, .2) * .35);
      // the little lamp itself
      { float tl_ = dot(lamp - o, rd); vec3 cl = o + rd * tl_; float d = length((cl - lamp) * vec3(1., 1.3, 1.)); if (tl_ > 0. && tl_ < t + .03) room_ += vec3(9., 5.2, 2.2) * smoothstep(.021, .015, d) + vec3(1., .55, .22) * exp(-d * d * 900.) * .6; }
      // curtains in front, gathered at the sides, and sometimes a blind half drawn
      vec2 f = vec2(vWin.x, vWin.y);
      float e = min(f.x, 1. - f.x), cw = .09 + .09 * h1(seed + side_ * .5) + .025 * sin(f.y * 3. + seed) - .05 * smoothstep(.55, .3, f.y);
      if (e < cw) { float fold = .55 + .45 * sin(e * 120. + seed * 7.); room_ = vec3(.45, .06, .03) * fold * (.7 + .8 * e / cw) + vec3(.12, .02, .0) * smoothstep(cw - .012, cw, e) * 4.; }
      float blind = h1(seed + 9.) > .6 ? .55 + .3 * h1(seed + 11.) : .97;
      if (f.y > blind) room_ = vec3(.8, .48, .2) * (.55 + .12 * step(.5, fract(f.y * 34.))) * (f.y < blind + .03 ? .4 : 1.);
      float power = lit * (.75 + .5 * h1(seed + 5.));
      vec3 n = normalize(vN), V = normalize(cameraPosition - vP); vec3 rf = reflect(-V, n);
      float fr = .04 + .96 * pow(1. - clamp(dot(n, V), 0., 1.), 5.);
      vec3 gl = (rf.y > 0. ? sky(rf) * 1.4 : uBounce * 2.) + (uHor + uKeyCol * .2) * 2.2 * smoothstep(.09, 0., abs(rf.y - .4)) + uKeyCol * pow(max(dot(rf, uKeyDir), 0.), 80.) * 2.;
      vec3 c = room_ * power + gl * (fr + .02) + vec3(.01, .014, .02);
      gl_FragColor = vec4(haze(c, vP), 1.);
    }`, { lit: { value: 1 } });

  /* the lamps of the train, seen */
  const lamp = (r, g, b) => new T.MeshBasicMaterial({ color: new T.Color(r, g, b) });

  const dome = () => make("varying vec3 d; void main() { d = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }",
    "varying vec3 d; void main() { vec3 n = normalize(d); vec3 c = sky(n); c = mix(uHor * 1.15, c, smoothstep(0., .22, n.y)); c += uKeyCol * pow(max(dot(n, uKeyDir), 0.), 60.) * .12; gl_FragColor = vec4(c, 1.); }", {}, { side: T.BackSide, depthWrite: false });

  return { U, cloth, pillow, solid, windows, lamp, dome };
})();
