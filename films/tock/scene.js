/* Tock, 15 s. Every number of the set is a pure function of the time asked for, so the shutter of studio.js blurs what moves. */
const RED = "#d01507", COBALT = "#1531e6", GOLD = "#ffab00", WHITE = "#eeebe4", BLACK = "#0a0a0e", INK = "#5d7dff";
const look = { paper: COBALT, bands: null, face: "wall", key: { yaw: -74, pitch: 30, w: 30, h: 26, power: 2.7 }, dome: 0.45, fall: { x: 0, y: 2, z: -7, amount: 0.3 }, feet: [], mirror: 0.1, print: null };
const S = Stage.film({ camera: Studio.camera({ passes: (t) => (t > 2.3 && t < 3.1 ? 96 : 40), shutter: 180, look }) });

/* ---------- the times of the film */
const NOTCH = [0.3, 0.75, 1.13, 1.48, 1.8, 2.08];          // winding, 3 → 9
const LETGO = 2.35, CLUNK = 3.05;                          // the train of figures
const TICK = [3.4, 4.3, 5.2, 6.1, 7.9, 8.7, 9.5, 9.95, 10.3]; // 8 7 6 5 | 4 3 2 1 0
const DIVE = 6.45, SWAP = 7.0, OPEN = 7.65, RING = 10.9;
const STRIKE = (n) => Math.round(RING * 60) + Math.round(n * 60 / 14); // the frame of the bell's n-th strike after the first, 14 Hz
const APART = STRIKE(4) / 60;                              // the fifth: they come out
const LAND = [11.85, 11.97, 12.1, 12.22];                  // red, marigold, cobalt, white
const NAME = 12.3, PRICE = 12.42;

/* ---------- eases */
const clamp = (x) => Math.min(1, Math.max(0, x)), lerp = (a, b, p) => a + (b - a) * p;
const span = (t, a, b) => clamp((t - a) / (b - a));
const smooth = (p) => p * p * (3 - 2 * p), inOut = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2), out = (p) => 1 - (1 - p) ** 3, expo = (p) => (p >= 1 ? 1 : 1 - 2 ** (-9 * p));
const back = (p, c = 1.7) => (p <= 0 ? 0 : p >= 1 ? 1 : 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2);
const snap = (t, at, d = 0.1) => back((t - at) / d);       // a mechanism: 100 ms, a hair over, dead still
const bump = (t, at, d) => Math.sin(Math.PI * span(t, at, at + d));

/* ---------- print */
const type = (g, text, u, v, width, color) => {
  g.save(); g.font = "900 200px Archivo"; const m = g.measureText(text), k = width / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
  g.translate(u - width / 2, v); g.scale(k, -k); g.fillStyle = color; g.fillText(text, m.actualBoundingBoxLeft, 0); g.restore();
};
const wordOnWall = (id, text, u, v, width, color) => ({ id, plane: "wall", rect: [u - width / 2 - 0.5, v - width * 0.16, u + width / 2 + 0.5, v + width * 0.5], draw: (g) => type(g, text, u, v, width, color) });
const moved = (p, du, dv = 0) => ({ ...p, home: p.rect, rect: [p.rect[0] + du, p.rect[1] + dv, p.rect[2] + du, p.rect[3] + dv], draw: p.draw }); // the paper moves; its print is drawn once, where it was first
const PRINTS = {
  twist: wordOnWall("twist", "Twist", 0, 2.3, 11.4, INK),
  tick: wordOnWall("tick", "Tick", 0, 2.0, 12.8, INK),
  // "Ring" takes the colour of the object, strike by strike: red, marigold, blue, white (and stays white)
  rings: ["#f0200c", GOLD, "#2f55ff", WHITE].map((hex, i) => wordOnWall(`ring-${i}`, "Ring", 0, 5.15, 20.5, hex)),
  name: wordOnWall("name", "Tock", 0, 2.55, 19.5, BLACK),
};
/* The floor as a dial: the twelve figures, flat; `lit` is printed white. */
const dial = (lit) => ({ id: `dial-${lit}`, plane: "floor", rect: [-14, -9, 14, 9], draw: (g) => {
  for (let n = 0; n < 12; n++) { const a = (n / 12) * Math.PI * 2; type(g, String(n), Math.sin(a) * 5.1, Math.cos(a) * 5.1 - 0.98, n > 9 ? 2.35 : n === 1 ? 0.85 : 1.45, n === lit ? "#ffffff" : BLACK); }
} });

/* ---------- camera and light poses */
const C = (x, y, z, yaw, pitch, roll, high, lens, blur, focus) => ({ x, y, z, yaw, pitch, roll, high, lens, blur, focus });
const mixCam = (a, b, p) => { const o = {}; for (const k in a) o[k] = k === "high" ? a[k] * (b[k] / a[k]) ** p : lerp(a[k], b[k], p); return o; };
const L = (yaw, pitch, w, h, power, dome) => ({ yaw, pitch, w, h, power, dome });
const mixLight = (a, b, p) => { const o = {}; for (const k in a) o[k] = lerp(a[k], b[k], p); return o; };
const HERO = C(0, 2.13, 0, 0, 3.5, 0, 5.05, 85, 0.05, -1.7), MACRO = C(0.12, 1.62, 1.9, 13, 13, 7, 1.55, 80, 0.075, 0);
const SIDE = C(0, 2.7, 0, 0, 3, 0, 6.0, 85, 0.09, -1.7), CROWN = C(0, 3.6, 0, 0, 89.9, 0, 0.9, 85, 0.02, -0.5), ABOVE = C(0, 0, 0, 0, 89.9, 0, 10.5, 85, 0.03, -4);
const RINGCAM = C(0, 4.55, 0, 0, 4, 0, 11.2, 45, 0.1, 0), END = C(0, 2.6, 0, 0, 12, 0, 12.1, 70, 0.05, -1);
const L0 = L(-74, 30, 30, 26, 2.7, 0.45), LMACRO = L(-52, 30, 34, 26, 1.9, 0.8), LSIDE = L(-62, 30, 26, 22, 1.9, 0.8), LDIAL = L(-150, 72, 1.2, 1.2, 2.4, 0.36), LRING = L(-45, 40, 30, 30, 2.2, 0.7), LEND = L(-40, 42, 36, 30, 1.9, 0.9);

S.start(async () => {
  const { cam, tl } = S, STEP = Tock.STEP;
  const red = Tock.build(S, RED), blue = Tock.build(S, COBALT), gold = Tock.build(S, GOLD), white = Tock.build(S, WHITE, { collar: "#141417", ink: "#ffffff" });
  const all = [red, gold, blue, white];
  const stage = document.querySelector("canvas.stage"), rest = JSON.stringify(look), price = document.querySelector("#price");
  const set = (k, o) => Object.assign(k.root, { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, shown: 1, squash: 0 }, o);
  const turn = (k, deg) => { k.top.ry = deg; k.cap.y = 0; k.cap.ry = 0; };
  const view = (c, l) => { Object.assign(cam, c); const { dome, ...key } = l; Object.assign(look.key, key); look.dome = dome; };
  const feet = (list) => (look.feet = list.map(([k, hex]) => ({ at: k.root, hex })));

  /* 0 → 3.4: wound notch by notch against a spring, then let go. */
  function winding(t) {
    let n = 3, strain = 0, kick = 0;
    for (const at of NOTCH) {
      const q = smooth(span(t, at - 0.25, at)) ** 2;          // it sticks
      n += t < at ? 0.2 * q : 0.2 + 0.8 * snap(t, at, 0.09);  // then gives
      strain += t < at ? q : 1 - out(span(t, at, at + 0.09));
      kick += snap(t, at, 0.12);
    }
    const spin = out(span(t, LETGO, CLUNK));
    n += 12 * spin + 0.16 * bump(t, CLUNK, 0.12);
    const toMacro = inOut(span(t, LETGO + 0.02, CLUNK - 0.08));
    const held = { ...HERO, high: lerp(5.05, 4.72, smooth(span(t, 0, LETGO))), yaw: 0.45 * kick - 0.8 * strain };
    view(mixCam(held, MACRO, toMacro), mixLight(L0, LMACRO, toMacro));
    look.key.room = lerp(-74, -52, Math.round(toMacro * 4) / 4);
    const body = -18 - 2.2 * strain + 7 * Math.sin((t - LETGO) * 30) * Math.exp(-(t - LETGO) * 9) * (t > LETGO);
    set(red, { ry: lerp(body, 0, toMacro) }); turn(red, n * STEP - 2.2 * toMacro); red.cap.y = -0.045 * Math.min(1, strain);
    const gone = span(t, LETGO, LETGO + 0.26) ** 2;
    if (gone < 1) look.print = moved(PRINTS.twist, -26 * gone);
    feet([[red, RED]]);
  }

  /* 3.4 → 7.0: minute by minute, and each minute moves something else. */
  function minutes(t) {
    const n = 9 - snap(t, TICK[0]) - snap(t, TICK[1]) - snap(t, TICK[2]) - snap(t, TICK[3]);
    const away = inOut(span(t, 3.65, 4.22)), shade = snap(t, TICK[2]), orbit = snap(t, TICK[3]);
    const near = { ...MACRO, roll: 7 - 5.5 * snap(t, TICK[0]), yaw: 13 - 4 * snap(t, TICK[0]), high: 1.55 - 0.09 * span(t, CLUNK, 3.65) };
    const side = { ...SIDE, high: 6.0 - 0.2 * span(t, 4.22, DIVE), yaw: -7 * orbit, pitch: 3 + 4.5 * orbit };
    const c = mixCam(near, side, away), l = mixLight(LMACRO, LSIDE, away);
    l.yaw += 24 * shade; l.pitch += 6 * shade;                 // the third minute swings the shadow
    view(c, l);
    look.key.room = lerp(-52, -62, Math.round(away * 4) / 4);
    set(red, { x: 1.9 * away, z: 0.6 * away, ry: -34 * away }); turn(red, n * STEP - 2.2 * (1 - away));
    if (t >= TICK[1]) look.print = moved(PRINTS.tick, 24 * (1 - snap(t, TICK[1], 0.12)) - 0.3 * snap(t, TICK[2]) + 0.8 * snap(t, TICK[3]), -0.55 * orbit);
    feet([[red, RED]]);

    /* into the crown */
    const d = span(t, DIVE, SWAP);
    if (d > 0) {
      const p = inOut(d), to = { ...CROWN, x: 1.9, z: 0.6 };
      const c2 = mixCam(c, to, p); c2.high = c.high * (to.high / c.high) ** (d * d);
      view(c2, mixLight(l, LDIAL, p * p)); look.key.room = -60;
      red.root.s = lerp(1, 1.15, p); red.root.ry = lerp(-34, 180, p); turn(red, lerp(5 * STEP, 0, p)); red.cap.ry = lerp(0, -5 * STEP, p); // the collar comes to rest as a small copy of the dial: the bar is the hand, the same figure under it
    }
  }

  /* 7.0 → 10.9: from above, the crown is the hand of a clock and its shadow reaches the minute. */
  function above(t) {
    const n = 5 - snap(t, TICK[4]) - snap(t, TICK[5]) - snap(t, TICK[6]) - snap(t, TICK[7]) - snap(t, TICK[8]);
    const o = expo(span(t, SWAP, OPEN));
    const c = mixCam(CROWN, ABOVE, o);
    c.roll = -5 * snap(t, TICK[5]) + 5 * snap(t, TICK[6]);
    c.high *= (1 - 0.018 * span(t, OPEN, TICK[6])) * lerp(1, 0.91, snap(t, TICK[6])) * lerp(1, 0.94, snap(t, TICK[7])) * lerp(1, 0.94, snap(t, TICK[8]));
    /* the last three lean toward the minute they reach */
    const lean = snap(t, TICK[6]), aim = (60 - 30 * snap(t, TICK[7]) - 30 * snap(t, TICK[8])) * Math.PI / 180;
    c.x += 2.2 * lean * Math.sin(aim); c.z -= 2.2 * lean * Math.cos(aim);
    c.z += 0.4 * (1 - snap(t, TICK[4]));                       // the 5 is low: whole in the picture
    view(c, { ...LDIAL, yaw: -n * STEP });
    look.key.room = -60; look.paper = GOLD; look.face = "floor"; look.mirror = 0; look.fall.amount = 0;
    const lit = t >= TICK[8] ? 0 : t >= TICK[7] ? 1 : t >= TICK[6] ? 2 : t >= TICK[5] ? 3 : t >= TICK[4] ? 4 : 5;
    look.print = dial(lit);
    set(red, { s: 1.15, ry: 180 }); turn(red, 0); red.cap.ry = -n * STEP; red.hand(true);
    feet([[red, RED]]);
  }

  /* 10.9 → 15: black. The bell strikes at 14 Hz: the one Tock changes colour on each of the first four strikes, on the
     fifth the four are thrown out from behind one another; four landings, four bands. Colour and presence are decided by
     the frame, never by the pass: two states are never averaged in one picture. */
  function ring(t) {
    const frame = Math.round(t * 60);
    let n = 0; while (STRIKE(n + 1) <= frame) n++;           // strikes heard before this one, 0 → …
    const apart = span(t, APART, 11.72), px = back(apart, 1.2), pz = smooth(span(apart, 0.45, 1));
    const home = [-6.9, -2.3, 2.3, 6.9], turned = [16, 6, -6, -16], air = [1.15, 0.75, 1.0, 0.6];
    const from = [[-3.8, -2.6], [0, -5.0], [3.8, -2.6], [0, 2.0]];   // x, z: the white one in front hides the others
    const beat = (t - RING) * 14, swing = Math.cos(beat * Math.PI * 2);
    all.forEach((k, i) => {
      const at = LAND[i], fall = span(t, at - 0.17, at), up = out(span(t, APART, APART + 0.34));
      const live = 1 - smooth(span(t, 11.55, at - 0.05)), free = frame >= STRIKE(4) ? 1 : 0;
      const rz = lerp(7, 4, span(t, RING, 11.6)) * live * swing * (free && i % 2 ? -1 : 1);
      let y = air[i] * up * (1 - fall * fall) + 1.8 * Math.abs(Math.sin(rz * Math.PI / 180)); // rocking on the edge of the foot
      y += 0.42 * bump(t, at + 0.09, 0.2);                     // the little hop
      const q = 0.2 * bump(t, at, 0.09) + 0.07 * bump(t, at + 0.29, 0.07);
      const x = free ? lerp(from[i][0], home[i], px) : 0, z = free ? lerp(from[i][1], 1.2 - i * 0.02, pz) : from[3][1];
      set(k, { x, y, z, ry: turned[i] * (free ? px : 0), rz, s: 1.04, squash: q });
      turn(k, 0); k.cap.y = 0.16 * live * Math.abs(Math.sin(beat * Math.PI));   // the lid hops between two strikes
      k.foot.scale.set(1 + q * 0.5, 1, 1 + q * 0.5);
      if (!free) k.root.shown = i === n ? 1 : 0;
    });
    const to = inOut(span(t, 11.72, 12.55));
    const c = mixCam(RINGCAM, END, to), shake = (1 - span(t, RING, 11.6)) * (t >= RING);
    c.x += 0.09 * Math.sin((t - RING) * 83) * shake; c.y += 0.07 * Math.sin((t - RING) * 97) * shake;
    view(c, mixLight(LRING, LEND, to));
    look.key.room = lerp(-45, -40, Math.round(to)); look.mirror = 0.12; look.paper = BLACK;
    look.bands = { at: [-4.6, 0, 4.6], paper: [RED, GOLD, COBALT, WHITE], base: BLACK, fromX: home, fromZ: 1.2, grow: LAND.map((at) => 30 * out(span(t, at, at + 0.26))) };
    const f = Math.round(t * 60) / 60 + 1e-6;
    look.print = f < LAND[0] ? moved(PRINTS.rings[Math.min(n, 3)], 0.2 * Math.sin((t - RING) * 71) * shake, 0.14 * Math.sin((t - RING) * 89) * shake) : f >= NAME ? PRINTS.name : null;
    feet(all.map((k, i) => [k, [RED, GOLD, COBALT, WHITE][i]]).filter((_, i) => t >= LAND[i]));
  }

  S.frame((t) => {
    Object.assign(look, JSON.parse(rest));
    all.forEach((k) => { k.root.shown = 0; k.hand(); k.foot.scale.set(1, 1, 1); });
    const f = Math.round(t * 60) / 60 + 1e-6; // a cut belongs to the picture, not to a pass of its shutter
    (f < CLUNK ? winding : f < SWAP ? minutes : f < RING ? above : ring)(t);
    stage.setAttribute("aria-label", t < LETGO ? "Tock Twist" : t >= TICK[1] && t < DIVE ? "Tick" : t >= RING && t < LAND[0] ? "Ring" : t >= NAME ? "Tock" : ""); // the words printed on the paper, said for words.mjs
    price.style.opacity = t >= PRICE ? 1 : 0;
  });

  /* ---------- what is heard: each sound has its cause on screen */
  const cue = (kind, t, o) => kCue(tl, kind, t, o);
  cue("creak", 0.04, { gain: 0.6, x: 0.5 });
  NOTCH.forEach((t, i) => cue("notch", t, { gain: 0.7 + i * 0.06, x: 0.5 }));
  cue("whoosh", LETGO, { dur: 0.6, gain: 0.45 });
  cue("ratchet", LETGO + 0.04, { gain: 0.9 }); cue("notch", CLUNK, { gain: 1.2 });
  TICK.forEach((t, i) => cue("switch", t, { gain: i < 6 ? 0.9 : 1 + (i - 6) * 0.12, x: i < 1 || i > 3 ? 0.5 : 0.68 }));
  cue("whoosh", DIVE, { dur: 0.55, gain: 0.8 });
  cue("bell", RING, { gain: 1.2 });
  [["wood", 0.18], ["metal", 0.39], ["coin", 0.61], ["ceramic", 0.82]].forEach(([kind, x], i) => { cue(kind, LAND[i], { gain: 1.3, x }); cue("note", LAND[i] - (i === 3 ? 0.03 : 0), { gain: 0.9, step: i, x }); });
  cue("switch", NAME, { gain: 0.9, x: 0.5 });
  cue("tail", 12.6, { gain: 1.1 });
  tl.set({}, {}, 15);
  window.__timelines = { film: tl };
});
