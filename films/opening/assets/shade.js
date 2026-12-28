/* shade.js: one light model for the whole set. A frame is the mean of N passes; each pass owns one direction of the key light, one direction
   of the sky (both with a depth map) and one point of the lamp inside the marble (with a cube of distances). The mean gives soft shadows,
   contact shadows and ambient occlusion without a baked texture. */
window.Shade = (() => {
  const T = window.THREE, S = window.SCORE, col = (h) => new T.Color(h), v3 = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
  const PAINT = { yellow: "#FFC21F", paper: "#FFF1D6", night: "#1C2FD8", water: "#8ADCF5", pink: "#FF9CC4", ink: "#17130F", cream: "#FFF3DC", cobalt: "#1F35F0", red: "#F2381A", green: "#0B9A62" };
  const U = {
    kM: { value: new T.Matrix4() }, sM: { value: new T.Matrix4() }, kD: { value: null }, sD: { value: null }, lD: { value: null }, uWet: { value: null },
    kL: { value: v3(0, 1, 0) }, kC: { value: v3(1, 1, 1) }, sL: { value: v3(0, 1, 0) }, sC: { value: v3(1, 1, 1) }, uAmb: { value: v3() },
    uBall: { value: v3() }, uLamp: { value: v3() }, uLampC: { value: v3() }, uFlat: { value: 0 }, uDay: { value: 1 }, uGlass: { value: 0 }, uTime: { value: 0 },
    uStain: { value: 0 }, gD: { value: null }, uClip: { value: 0 }, uPass: { value: 0 }, uNeo: { value: Array.from({ length: 6 }, () => v3()) }, uNeoC: { value: v3() },
    uZone: { value: S.ZONES.map((z) => col(PAINT[z[0]])) }, uEdge: { value: S.ZONES.map((z) => z[1]) }, uRing: { value: Array.from({ length: 5 }, () => new T.Vector4(0, 0, -1, 0)) }, uRes: { value: new T.Vector2(1920, 1080) },
  };
  const NZ = S.ZONES.length;
  const COMMON = `
    precision highp float; precision highp sampler2D;
    uniform mat4 kM, sM; uniform sampler2D kD, sD, uWet; uniform samplerCube lD; uniform vec3 kL, kC, sL, sC, uAmb, uBall, uLamp, uLampC; uniform float uFlat, uDay, uGlass, uTime, uStain, uClip, uPass; uniform sampler2D gD; uniform vec3 uNeo[6], uNeoC;
    uniform vec3 uZone[${NZ}]; uniform float uEdge[${NZ}]; uniform vec4 uRing[5]; uniform vec2 uRes;
    const float PI = 3.14159265, R = ${S.R.toFixed(3)};
    float open(sampler2D d, mat4 m, vec3 p, float bias) { vec3 c = (m * vec4(p, 1.)).xyz * .5 + .5; if (c.x < 0. || c.y < 0. || c.x > 1. || c.y > 1. || c.z > 1.) return 1.; return step(c.z - bias, texture2D(d, c.xy).r); }
    float seen(vec3 p) { vec3 d = p - uLamp; float l = length(d); return step(l - .06 - l * .012, textureCube(lD, d).r); }
    vec3 zone(vec2 p) { float x = p.x + .22 * p.y; vec3 c = uZone[0]; for (int i = 1; i < ${NZ}; i++) c = mix(c, uZone[i], smoothstep(-.012, .012, x - uEdge[i])); return c; }
    float wet(vec2 p) { float x = p.x + .22 * p.y; return step(uEdge[3], x) * step(x, uEdge[4]); }
    float box(vec3 r, vec3 c, vec3 u, vec3 w, vec2 h, float s) { vec3 n = cross(u, w); float k = dot(r, n); if (k < .02) return 0.; vec3 q = r * (dot(c, n) / k) - c; vec2 a = abs(vec2(dot(q, u), dot(q, w))) - h; float d = max(a.x, a.y); return 1. - smoothstep(-s, s, d); }
    vec3 studio(vec3 r, float s) { // what a polished thing sees above the floor: a big softbox overhead, a strip on the left, a dim room
      float top = box(r, vec3(-.35, 1., .35), normalize(vec3(1., .35, 0.)), normalize(vec3(-.12, .34, -1.)), vec2(.62, .34), .02 + s);
      float side = box(r, vec3(-1.1, .55, .7), normalize(vec3(.55, 0., .84)), vec3(0., 1., 0.), vec2(.13, .6), .02 + s);
      float back = box(r, vec3(1.2, .7, -.5), normalize(vec3(.38, 0., .92)), vec3(0., 1., 0.), vec2(.10, .55), .02 + s);
      return (vec3(.30, .30, .32) * (.35 + .65 * smoothstep(-.1, .9, r.y)) + vec3(5.2, 5., 4.7) * top + vec3(3.6, 3.7, 3.9) * side + vec3(1.8, 1.75, 1.7) * back) * uDay;
    }
    vec3 lampOn(vec3 p, vec3 n) { vec3 d = uLamp - p; float l2 = dot(d, d); float l = sqrt(l2); return uLampC * max(dot(n, d) / l, 0.) / (.9 + .75 * l + .03 * l2); }
    vec3 neonOn(vec3 p, vec3 n) { float s = 0.; if (uNeoC.x <= 0.) return vec3(0.); for (int i = 0; i < 6; i++) { vec3 d = uNeo[i] - p; float l2 = dot(d, d); s += max(dot(n, d) / sqrt(l2), 0.) / (1.2 + l2); } return uNeoC * s; }
    vec3 stain(vec3 p) { if (uStain < .5) return vec3(1.); vec2 u = (kM * vec4(p, 1.)).xy * .5 + .5; return texture2D(gD, u).rgb; } // the colour the light takes through the glass letters
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 floorLight(vec3 p) { return (kC * max(kL.y, 0.) * stain(p) + uAmb * 2.2) / PI + lampOn(p, vec3(0., 1., 0.)) + neonOn(p, vec3(0., 1., 0.)); }
    vec3 room(vec3 p, vec3 r, float s) { if (r.y > -.004) return studio(r, s); vec3 h = p + r * (p.y / -r.y); float far = smoothstep(60., 12., distance(h.xz, p.xz)); return mix(studio(vec3(r.x, .05, r.z), s), zone(h.xz) * floorLight(vec3(h.x, 0., h.z)), far); }
    vec3 shade(vec3 p, vec3 g, vec3 n, vec3 v, vec3 al, float rough, float coat, float metal) {
      if (uClip > .5 && p.y < 0.) discard;
      vec3 o = p + g * .035;
      float k = max(dot(n, kL), 0.), s = max(dot(n, sL), 0.);
      if (k > 0.) k *= open(kD, kM, o, .0006); if (s > 0.) s *= open(sD, sM, o, .0016);
      vec3 E = (kC * k * stain(o) + sC * s) / PI + uAmb * (.55 + .45 * n.y) / PI + neonOn(p, n);
      float lp = 0.; if (uLampC.x > 0.) { lp = seen(o + normalize(uLamp - p) * .02); E += lampOn(p, n) * lp; }
      E += zone(p.xz) * max(-n.y * .5 + .5, 0.) * exp(-p.y * .55) * .16 * (kC * kL.y / PI + uLampC * .02) * step(.02, p.y);
      vec3 c = al * E * (1. - metal);
      vec3 r = reflect(-v, n); float f = pow(1. - max(dot(n, v), 0.), 5.); vec3 F = mix(vec3(.04), al, metal); F = (F + (1. - F) * f) * coat;
      c += F * room(p, r, rough);
      if (lp > 0.) { vec3 h = normalize(normalize(uLamp - p) + v); float e = mix(420., 18., sqrt(rough)); c += lampOn(p, n) * lp * coat * .05 * (e + 2.) / 8. * pow(max(dot(n, h), 0.), e); }
      return mix(c, al, uFlat);
    }`;
  const VS = `varying vec3 vP, vN; varying vec3 vTint; ${""}
    void main() { mat4 m = modelMatrix; 
    #ifdef USE_INSTANCING
      m = modelMatrix * instanceMatrix;
    #endif
    #ifdef USE_INSTANCING_COLOR
      vTint = instanceColor;
    #else
      vTint = vec3(1.);
    #endif
      vec4 w = m * vec4(position, 1.); vP = w.xyz; vN = mat3(m) * normal; gl_Position = projectionMatrix * viewMatrix * w; }`;
  const make = (fs, own = {}, opt = {}) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader: COMMON + fs, uniforms: { ...U, ...own }, ...opt });
  const lacquer = (hex, { rough = 0.05, coat = 1, metal = 0, glow = 0 } = {}) => make(`uniform vec3 uCol; uniform vec4 uM; varying vec3 vP, vN, vTint;
    void main() { vec3 n = normalize(vN), v = normalize(cameraPosition - vP); vec3 al = uCol * vTint; gl_FragColor = vec4(shade(vP, n, n, v, al, uM.x, uM.y, uM.z) + al * uM.w, 1.); }`, { uCol: { value: col(hex) }, uM: { value: new T.Vector4(rough, coat, metal, glow) } });
  // the paper of the set, and the water of its fourth zone
  const RINGS = `
    float wave(vec2 p) { float h = 0.; for (int i = 0; i < 5; i++) { float a = uTime - uRing[i].z; if (uRing[i].z < 0. || a <= 0.) continue; float d = distance(p, uRing[i].xy), c = 3.6 * a, w = .5 + .45 * a;
        h += uRing[i].w * sin((d - c) * 6.2 / (1. + .35 * a)) * exp(-pow((d - c) / w, 2.)) * exp(-1.15 * a) * smoothstep(0., .5, d + a); }
      h += .0035 * sin(p.x * 1.7 + uTime * 1.3 + 2. * sin(p.y * .9)) + .003 * sin(p.y * 2.6 - uTime * 1.1 + p.x * .6) + .0045 * sin(p.x * 4.1 - p.y * 3.2 + uTime * 2.3); return h; }
    float caustic(vec2 p, float t) { // threads of light: where two cells of a drifting mosaic meet
      p += .34 * vec2(sin(p.y * 1.7 + t), cos(p.x * 1.5 - t * .8)); vec2 i = floor(p), f = fract(p); float a = 9., b = 9.;
      for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 g = vec2(x, y); vec2 o = .5 + .38 * sin(t * vec2(1., 1.23) + 6.2832 * vec2(hash(i + g), hash(i + g + 31.7))); float d = length(g + o - f); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
      return exp(-(b - a) * 8.5); }`;
  const ground = make(`${RINGS} varying vec3 vP, vN, vTint;
    void main() { vec3 n = normalize(vN), v = normalize(cameraPosition - vP), al = zone(vP.xz); float w = wet(vP.xz) * step(vP.y, .01);
      vec3 c;
      if (w > .5) {
        float e = .02; float h = wave(vP.xz), hx = wave(vP.xz + vec2(e, 0.)) - h, hz = wave(vP.xz + vec2(0., e)) - h; vec3 m = normalize(vec3(-hx / e, 1., -hz / e));
        float f = .02 + .98 * pow(1. - max(dot(m, v), 0.), 5.); vec2 q = gl_FragCoord.xy / uRes + vec2(m.x, m.z) * vec2(-.16, .20);
        vec3 d = refract(-v, m, 1. / 1.33); float D = 1.9, l = D / max(-d.y, .15); vec3 b = vP + d * l; // the bottom, seen through the moving surface
        vec2 g2 = abs(fract(b.xz / .62) - .5); float w2 = fwidth(b.x) + fwidth(b.z); float line = smoothstep(.455 - w2, .47 + w2, max(g2.x, g2.y)), tone = .90 + .16 * hash(floor(b.xz / .62));
        vec3 tile = mix(vec3(.10, .60, .74) * tone, vec3(.62, .90, .92), line * .55); float edge = wet(b.xz); tile = mix(vec3(.50, .86, .90), tile, edge);
        float sun = open(kD, kM, vec3(b.x, -D, b.z), .0010), dome = open(sD, sM, vec3(b.x, -D, b.z), .0020);
        float net = caustic(b.xz * .62, uTime * .9) + .55 * caustic(b.xz * 1.13 + 7.3, uTime * 1.2 + 4.);
        vec3 E = kC * max(kL.y, 0.) * sun * (.62 + 1.25 * net) / PI + sC * dome * .75 / PI + uAmb * .8 / PI + lampOn(b, vec3(0., 1., 0.)) * .7 + neonOn(b, vec3(0., 1., 0.)) * .5;
        vec3 k = tile * E * exp(-vec3(.34, .045, .030) * (l + D)) * (1. - f), hv = normalize(normalize(uLamp - vP) + v), hk = normalize(kL + v);
        c = k + texture2D(uWet, q).rgb * f + lampOn(vP, m) * 9. * pow(max(dot(m, hv), 0.), 700.) + kC * 26. * pow(max(dot(m, hk), 0.), 1400.);
        c = mix(c, al, uFlat);
      } else {
        c = shade(vP, n, n, v, al, .5, .16, 0.) * (1. + .62 * uDay * (1. - uFlat) * smoothstep(1., .2, n.y));
        c += al * kC * max(-dot(n, kL), 0.) * .58 / PI * (1. - uFlat); // paper lit from behind glows
        if (uDay < .99 && vP.y < .01 && vP.x + .22 * vP.z > uEdge[2] && vP.x + .22 * vP.z < uEdge[3]) { // at night the floor is polished: it keeps the neon
          float f = .10 + .90 * pow(1. - max(v.y, 0.), 5.); vec2 j = fract(vec2(hash(gl_FragCoord.xy), hash(gl_FragCoord.yx + 17.)) + uPass * vec2(.7548777, .5698403)) - .5; c += texture2D(uWet, gl_FragCoord.xy / uRes + j * vec2(.010, .045)).rgb * f * (1. - uDay); }
        // the light the glass gathers in its own shadow
        vec3 d = uBall - vP; float a = dot(d, kL), b = length(d - kL * a) / R; if (vP.y < .01 && uGlass > 0. && a > 0. && b < 1.2 && a * kL.y < 1.5) { float s = 1. - smoothstep(.9, 1.02, b); float g = exp(-b * b * 11.) * 3.4 + exp(-pow((b - .55) / .10, 2.)) * .22 + .26; c += al * kC * kL.y / PI * g * s * uGlass * uDay * (1. - uFlat) * exp(-max(a * kL.y * 2. - 1.2, 0.) * 1.2); }
      }
      gl_FragColor = vec4(c, 1.); }`);
  // the marble: ink, then glass with three ribbons, then a lamp
  const marble = make(`uniform samplerCube uSee; uniform mat3 uTurn; uniform float uPlane; varying vec3 vP, vN, vTint;
    vec3 around(vec3 p, vec3 r) { vec3 q = p; // the world seen from the marble, put back at its real distance: the floor, then the plane of the words
      float t = 1e3; if (r.y < -1e-3) t = p.y / -r.y; if (r.z < -1e-3 && p.z > uPlane) { float a = (uPlane - p.z) / r.z; vec3 h = p + r * a; if (h.y < 4.2) t = min(t, a); } t = min(t, 60.);
      return textureCube(uSee, (p + r * t - uBall) * vec3(1., 1., 1.)).rgb; }
    void main() {
      vec3 n = normalize(vN), v = normalize(cameraPosition - vP), al = vec3(${["r", "g", "b"].map((k) => col(PAINT.ink)[k].toFixed(5)).join(",")});
      vec3 ink = shade(vP, n, n, v, al, .03, 1., 0.);
      float front = 1.25 - 2.5 * uGlass, edge = n.y + .10 * sin(n.x * 5. + uTime * 7.) ; float g = smoothstep(front - .03, front + .03, edge);
      if (uGlass <= 0.) g = 0.; if (uGlass >= 1.) g = 1.;
      vec3 c = ink;
      if (g > 0.) {
        float ct = max(dot(n, v), 0.), F = .04 + .96 * pow(1. - ct, 5.);
        vec3 d = refract(-v, n, 1. / 1.5), rf = reflect(-v, n); float L = 2. * R * dot(-n, d); L = 2. * R * abs(dot(n, d));
        vec3 q = vP + d * L, m = normalize(q - uBall); vec3 e = refract(d, -m, 1.5); if (dot(e, e) < .01) e = reflect(d, -m);
        vec3 thru = around(q, e);
        // ribbons: a twist of three coloured blades around an axis that turns with the marble
        vec3 a = uTurn * (vP - uBall) / R, b = uTurn * d; vec3 acc = vec3(0.); float tr = 1.; float st = L / R / 36.;
        for (int i = 0; i < 36; i++) { vec3 s = a + b * st * (float(i) + .5); float rr = length(s.xz), an = atan(s.z, s.x) - s.y * 2.7; float w = smoothstep(.40, .30, rr) * smoothstep(.66, .46, abs(s.y)); 
          float k = mod(an / (2. * PI) * 3., 3.), f = abs(fract(k) - .5) * 2. * PI / 3. * max(rr, .08); float de = smoothstep(.066, .030, f) * w; 
          vec3 rc = k < 1. ? vec3(.93, .055, .018) : k < 2. ? vec3(1., .62, .03) : vec3(.92, .88, .80); float al2 = 1. - exp(-de * st * 26.); acc += tr * al2 * rc * (.50 + .75 * max(dot(n, kL) * .5 + .5, 0.)) * (uDay + .06); tr *= 1. - al2; }
        vec3 body = thru * tr * mix(vec3(1.), vec3(.93, .985, .97), min(L, 1.)) + acc;
        body += uLampC * .10 * (exp(-pow(length(cross(uBall - vP, -v)) / R, 2.) * 3.2) * 1.6 + .25) * (.35 + .65 * tr) + acc * uLampC * .16;
        vec3 gl = body * (1. - F) + F * mix(around(vP, rf), studio(rf, .01), step(0., rf.y)) + .5 * studio(rf, .01) * .04;
        gl += smoothstep(.06, .0, abs(edge - front)) * step(uGlass, .999) * vec3(1.6, 1.5, 1.3);
        c = mix(c, gl, g);
      }
      gl_FragColor = vec4(c, 1.); }`, { uSee: { value: null }, uTurn: { value: new T.Matrix3() }, uPlane: { value: 0.45 } });
  // a letter of coloured glass: what is behind it is read from the picture without it, bent on the way in and on the way out, a little more for the blue
  const crystal = (hex) => make(`uniform sampler2D uBg, uBack; uniform mat4 uVP; uniform vec3 uTint; uniform float uG, uCheap, uTop; varying vec3 vP, vN, vTint;
    vec3 world(vec3 q, vec3 r) { vec3 k = room(q, r, .03); if (uCheap > .5) return k; float t = 60.; if (r.y < -.02) t = min(t, q.y / -r.y); if (r.z < -.02) t = min(t, (q.z + 19.) / -r.z); t = clamp(t, .3, 60.);
      vec4 c = uVP * vec4(q + r * t, 1.); if (c.w <= 0.) return k; vec2 u = c.xy / c.w * .5 + .5, e = smoothstep(vec2(0.), vec2(.03), u) * smoothstep(vec2(0.), vec2(.03), 1. - u); return mix(k, texture2D(uBg, u).rgb, e.x * e.y); }
    void main() {
      vec3 n = normalize(vN), v = normalize(cameraPosition - vP); float line = vP.y + .06 * sin(vP.x * 2.1 + uTime * 6.) + .02 * sin(vP.x * 5.3 - uTime * 8.), front = mix(-.25, uTop + .25, uG); vec3 c;
      if (line > front) c = shade(vP, n, n, v, vec3(${["r", "g", "b"].map((k) => col(PAINT.ink)[k].toFixed(5)).join(",")}), .05, 1., 0.);
      else {
        vec4 b = texture2D(uBack, gl_FragCoord.xy / uRes); float L = uCheap > .5 ? .6 : clamp(b.w - distance(cameraPosition, vP), .03, 4.); vec3 m = uCheap > .5 ? -n : normalize(b.xyz), sig = -log(uTint); vec3 thru;
        for (int i = 0; i < 3; i++) { float eta = 1.47 + .035 * float(i); vec3 d = refract(-v, n, 1. / eta), e = refract(d, -m, eta); if (dot(e, e) < .01) e = reflect(d, -m); thru[i] = world(vP + d * L, e)[i]; }
        vec3 rf = reflect(-v, n); float F = .04 + .96 * pow(1. - max(dot(n, v), 0.), 5.);
        vec3 inner = uTint * (kC * (.30 + .70 * pow(max(dot(-v, kL) * .5 + .5, 0.), 2.)) + sC * .5) * .045 * (1. - exp(-L * 1.6)); // light held in the mass
        c = thru * exp(-sig * L * .62) + inner; c = c * (1. - F) + F * studio(rf, .02) + kC * 9. * pow(max(dot(rf, kL), 0.), 260.);
      }
      float hot = line - front; if (uG > .001 && uG < .999) c += (hot > 0. ? exp(-hot * 5.) : exp(hot * 2.2)) * vec3(1.5, .30, .03) + exp(-hot * hot * 90.) * vec3(4.2, 2.1, .7); // the edge that melts: white hot, then red on both sides
      gl_FragColor = vec4(c, 1.); }`, { uBg: { value: null }, uBack: { value: null }, uVP: { value: new T.Matrix4() }, uTint: { value: v3(...hex) }, uG: { value: 0 }, uCheap: { value: 0 }, uTop: { value: 3 } });
  const backs = new T.ShaderMaterial({ vertexShader: VS, fragmentShader: "precision highp float; varying vec3 vP, vN, vTint; void main() { gl_FragColor = vec4(normalize(vN), distance(vP, cameraPosition)); }", side: T.BackSide });
  const stained = (hex) => new T.ShaderMaterial({ vertexShader: VS, uniforms: { kL: U.kL, uTint: { value: v3(...hex) }, uG: { value: 0 } }, side: T.DoubleSide, depthTest: false, depthWrite: false, blending: T.CustomBlending, blendSrc: T.ZeroFactor, blendDst: T.SrcColorFactor, blendEquation: T.AddEquation,
    fragmentShader: "precision highp float; uniform vec3 kL, uTint; uniform float uG; varying vec3 vP, vN, vTint; void main() { float f = abs(dot(normalize(vN), kL)); gl_FragColor = vec4(pow(uTint, vec3(.46)) * mix(.45, 1.45, smoothstep(.25, .95, f)) * uG, 1.); }" });
  // a glass tube with a gas in it
  const tube = (hex) => make(`uniform vec3 uCol; uniform float uOn; varying vec3 vP, vN, vTint; void main() { vec3 n = normalize(vN), v = normalize(cameraPosition - vP); float k = max(dot(n, v), 0.); gl_FragColor = vec4(shade(vP, n, n, v, vec3(.94, .90, .92), .04, 1., 0.) * (1. - .8 * uOn) + vec3(.30, .28, .30) * uDay * (1. - uOn) + uOn * (uCol * (2.2 + 3.2 * k * k) + vec3(1.5, .9, 1.) * pow(k, 5.)), 1.); }`, { uCol: { value: col(hex) }, uOn: { value: 0 } });
  // casters: depth from a light, distance from the lamp
  const depth = new T.ShaderMaterial({ vertexShader: VS, fragmentShader: "precision highp float; varying vec3 vP, vN, vTint; void main() { gl_FragColor = vec4(gl_FragCoord.z, 0., 0., 1.); }", side: T.DoubleSide });
  const reach = new T.ShaderMaterial({ vertexShader: VS, uniforms: { uLamp: U.uLamp }, fragmentShader: "precision highp float; uniform vec3 uLamp; varying vec3 vP, vN, vTint; void main() { gl_FragColor = vec4(distance(vP, uLamp), 0., 0., 1.); }", side: T.DoubleSide });
  return { U, PAINT, col, v3, make, lacquer, crystal, backs, stained, tube, ground, marble, depth, reach, VS, COMMON };
})();
