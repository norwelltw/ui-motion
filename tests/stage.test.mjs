// kit/stage.js rests on names inside the bundled three.js: a new three.js that renames one would dull the light without an error.
// Also its pure parts: tone, fonts, the solids cut from a drawing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const kit = (f) => readFileSync(new URL(`../skills/ui-motion/kit/${f}`, import.meta.url), "utf8");
const src = kit("stage.js"), END = "return { film, LIGHTS, MATTERS };";
assert.ok(src.includes(END));
const ctx = vm.createContext({ console, performance, document: {}, navigator: {}, gsap: { registerPlugin() {}, registerEase() {} } });
vm.runInContext("var window = globalThis, self = globalThis;", ctx);
vm.runInContext(kit("vendor/three.min.js"), ctx);
vm.runInContext(kit("motion.js"), ctx);
const { THREE, inner: { LIGHTS, MATTERS, KNEE, toneBack, sized, exact, matter, coats, onGrid, relief, slab } } = vm.runInContext(
  `${src.replace(END, "return { LIGHTS, MATTERS, KNEE, toneBack, sized, exact, matter, coats, onGrid, relief, slab };")}\n;({ THREE, inner: window.Stage })`, ctx);

const near = (got, want, eps, what = "") => assert.ok(Math.abs(got - want) < eps, `${what} ${got}, not ${want}`);
const full = (code) => code.replace(/^[ \t]*#include +<([\w.]+)>/gm, (_, name) => { assert.ok(THREE.ShaderChunk[name], `no chunk ${name}`); return full(THREE.ShaderChunk[name]); });

test("the materials find every place where they change three.js", () => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical, s = { vertexShader, fragmentShader, uniforms: {} };
  matter("satin", "#ff0000").onBeforeCompile(s);
  for (const mark of ["varying vec3 vSpot; void main", "vSpot = (modelMatrix"]) assert.ok(s.vertexShader.includes(mark), mark);
  for (const mark of ["uniform vec3 lampAt; void main", "vec3 bounced = irradiance", "reflectedLight.directSpecular = vec3(0.)", "glass is seen by its dark edge", "outgoingLight *= pooled(vSpot)"]) assert.ok(s.fragmentShader.includes(mark), mark);
});

test("three.js still declares the variables that the light uses", () => {
  const code = full(THREE.ShaderLib.physical.fragmentShader);
  for (const name of ["vec3 irradiance", "vec3 radiance", "vec3 clearcoatRadiance", "vec3 clearcoatSpecularDirect", "vec3 sheenSpecularDirect", "vec3 directSpecular", "vec3 indirectSpecular",
    "vec3 indirectDiffuse", "vec3 diffuseContribution", "DirectionalLight directionalLight;", "IncidentLight directLight", "float metalnessFactor", "vec3 totalDiffuse", "vec3 vViewPosition"]) assert.ok(code.includes(name), name);
});

test("a flat colour is darkened by shadows only, and each pass has its own grain", () => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.shadow, s = { vertexShader, fragmentShader, uniforms: {} };
  exact({ ink: { value: new THREE.Color("#336699") } }, "c = ink;").onBeforeCompile(s);
  assert.ok(/varying vec2 st;.* void main/.test(s.vertexShader));
  assert.ok(s.fragmentShader.includes("uniform vec3 ink;") && s.fragmentShader.includes("c = ink;") && !s.fragmentShader.includes("vec4( color, opacity"));
  assert.ok(THREE.ShaderChunk.shadowmap_pars_fragment.includes("fract( shadowRadius )"));
  assert.ok(s.fragmentShader.includes("* pooled(at)"), "a lamp that goes out darkens the pictures and the floor too");
});

test("a ground colour comes out of the tone curve as it went in", () => {
  const tone = (x) => (x <= KNEE ? x : KNEE + (1 - KNEE) * (1 - Math.exp(-(x - KNEE) / (1 - KNEE))));
  assert.ok(src.includes("k + (1. - k) * (1. - exp(-(x - k) / (1. - k)))"), "the shader has this curve");
  for (let y = 0; y <= 0.996; y += 0.012) near(tone(toneBack(y)), y, 1e-9);
});

test("lights and matters are complete", () => {
  for (const [name, l] of Object.entries(LIGHTS)) for (const k of ["yaw", "pitch", "size", "key", "lamp", "sky", "front", "strips"]) assert.ok(k in l, `${name} has no ${k}`);
  for (const kind of [...Object.keys(MATTERS), "ink", "lamp"]) assert.ok(matter(kind, "#3366ff").isMaterial, kind);
  assert.throws(() => matter("velvet", "#000000"), /no matter called "velvet"/);
});

test("each matter knows which of its colours to change for another", () => {
  const same = (a, b, what) => { for (const c of "rgb") near(a[c], b[c], 1e-9, what); };
  for (const kind of [...Object.keys(MATTERS), "ink", "lamp"]) {
    const m = matter(kind, "#ff0000"), blue = matter(kind, "#0000ff"), coat = Object.entries(coats(kind, "#0000ff"));
    assert.ok(coat.length, kind);
    for (const [k, c] of coat) same(c, blue[k], `${kind}.${k}`);
    assert.ok(coat.some(([k, c]) => Math.abs(c.r - m[k].r) > 0.1), `${kind} would not change`);
    for (const k of ["color", "ink", "attenuationColor", "sheenColor", "emissive"]) if (m[k] && !coat.some(([q]) => q === k)) same(m[k], blue[k], `${kind}.${k} left behind`);
  }
});

test("a CSS font takes its size in the right place", () => {
  assert.equal(sized("800 Archivo", 200), '800 200px "Archivo"');
  assert.equal(sized("italic 800 Archivo Narrow", 90), 'italic 800 90px "Archivo Narrow"');
  assert.equal(sized(undefined, 90), '800 90px "Archivo"', "the default font of S.word()");
  assert.equal(sized('700 "Space Grotesk", sans-serif', 40), '700 40px "Space Grotesk", sans-serif');
});

/** Volume by the divergence theorem: right only when the surface is closed and every face looks outward. */
const volume = (g) => {
  const p = g.attributes.position.array, i = g.index.array;
  let v = 0;
  for (let k = 0; k < i.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((n) => p.subarray(i[k + n] * 3, i[k + n] * 3 + 3));
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return v;
};
const disc = (r, n = 81, cell = 0.05) => {
  const half = ((n - 1) * cell) / 2, d = Float32Array.from({ length: n * n }, (_, k) => r - Math.hypot((k % n) * cell - half, Math.floor(k / n) * cell - half));
  return { d, nx: n, ny: n, cell, x: -half, y: half, w: 2 * half, h: 2 * half };
};

test("a card is a closed solid of the right volume", () => {
  near(volume(slab(4, 2, 0.5, 0.3, 0)), (4 * 2 - (4 - Math.PI) * 0.09) * 0.5, 0.01);
  assert.ok(volume(slab(4, 2, 0.5, 0.3, 0.1)) < volume(slab(4, 2, 0.5, 0.3, 0)));
});

test("a drawing becomes a closed solid: flat, bevelled or inflated", () => {
  const F = disc(1.5), area = Math.PI * 1.5 ** 2;
  near(volume(relief(F, { depth: 0.6 })), area * 0.6, 0.05, "flat");
  const bevelled = volume(relief(F, { depth: 0.6, bevel: 0.2 }));
  assert.ok(bevelled < area * 0.6 && bevelled > area * 0.6 * 0.9, `bevelled ${bevelled}`);
  near(volume(relief(F, { depth: 3, puff: true })), (4 / 3) * Math.PI * 1.5 ** 3, 0.4, "a disc inflated by its diameter is a ball");
});

test("a morph reads the target on the grid of the source", () => {
  const a = disc(1.5), b = disc(1, 61), g = onGrid(a, b);
  assert.equal(g.d.length, a.d.length);
  near(g.d[40 * 81 + 40], 1, 0.03, "its centre");
});
