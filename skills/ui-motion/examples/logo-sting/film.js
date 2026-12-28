/* Orbe sting. The mark is a disc with a hole rolling inside its rim: the knob of a plugin.
   The point the knob drives writes a wave, faster and faster; the strike throws it off, it writes the name,
   comes home and hits the mark. Then the knob makes one last turn and clicks home.
   Everything is a pure function of t. */
const TAU = Math.PI * 2, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, u) => a + (b - a) * u, smooth = u => (u = clamp(u)) * u * (3 - 2 * u);
const out = u => (u = clamp(u)) === 1 ? 1 : 1 - Math.pow(2, -10 * u);
const inOut = u => (u = clamp(u)) < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
const SVG = "http://www.w3.org/2000/svg", $ = id => document.getElementById(id);
const make = (tag, parent, attrs) => { const n = document.createElementNS(SVG, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent.appendChild(n); return n; };
const INK = "#14110f", CREAM = "#f4efe6", ORANGE = "#ff5b2e";

/* ---------- times ---------- */
const WIND = 2.12, BACK = 2.30, STRIKE = 2.42;      // the knob stops, pulls back, strikes
const FLY = 2.68, WRITTEN = 3.30, LOCK = 3.50;      // the point lands on the o, ends the e, hits the mark
const TURN = 3.95, CLICK = 4.75;                    // the one last turn

/* ---------- geometry ---------- */
const HOLE = 0.56;                                  // hole radius / disc radius
const SPEED = 1500;                                 // wave speed px/s
const C0 = { x: 620, y: 540 }, R0 = 430, W0 = 52, DOT0 = 40;
const K = 0.86, S = (x, y) => [960 + (x - 960) * K, 540 + (y - 540) * K];
const CY = 580, r = 75, GX = 1;
const [m1x, m1y] = S(481, 525);
const C1 = { x: m1x, y: m1y }, R1 = 155 * K, W1 = 45 * K, THIN = 0.6 * W1, DOT1 = 21;

/* ---------- the knob: turns as a function of time ---------- */
function hermite(u, p0, p1, m0, m1) {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * m1;
}
const climb = t => 0.7 * t + 0.1406 * t * t * t * t;            // 0.7 → 4.8 turns a second
function rev(t) {
  if (t < 0) return 0.7 * t;
  if (t < 1.95) return climb(t);
  if (t < WIND) return hermite((t - 1.95) / (WIND - 1.95), climb(1.95), 3.86, 4.87 * (WIND - 1.95), 0);
  if (t < BACK) return 3.86 - 0.36 * smooth((t - WIND) / (BACK - WIND));      // pulled back to nine o'clock
  if (t < STRIKE) return 3.5 + 0.5 * Math.pow((t - BACK) / (STRIKE - BACK), 1.8);
  if (t < 2.70) { const u = (t - STRIKE) / 0.28; return 4 + 0.04 * Math.sin(Math.PI * 2 * u) * (1 - u); }
  if (t < TURN) return 4;
  if (t < 4.15) return 4 - 0.09 * smooth((t - TURN) / (4.15 - TURN));
  if (t < CLICK) return 3.91 + 1.09 * Math.pow((t - 4.15) / (CLICK - 4.15), 2.2);
  if (t < 4.98) { const u = (t - CLICK) / 0.23; return 5 + 0.028 * Math.sin(Math.PI * 2 * u) * (1 - u); }
  return 5;
}
const theta = t => TAU * rev(t);
/* what the knob writes: the height of the hole, travelling right */
const signal = t => Math.sin(theta(t));
const passes = [1, 2, 3].map(k => { let a = 0, b = WIND; for (let i = 0; i < 40; i++) { const c = (a + b) / 2; rev(c) < k ? (a = c) : (b = c); } return a; });

/* ---------- the word, drawn with one circle and one stem ---------- */
const P = (x, y) => S(x + GX, y);
const line = (x0, y0, x1, y1) => Array.from({ length: 25 }, (_, i) => P(lerp(x0, x1, i / 24), lerp(y0, y1, i / 24)));
const arc = (cx, cy, a0, a1) => Array.from({ length: 97 }, (_, i) => { const a = lerp(a0, a1, i / 96) * Math.PI / 180; return P(cx + r * Math.cos(a), cy + r * Math.sin(a)); });
const bez = (a, b, c, d) => Array.from({ length: 121 }, (_, i) => { const u = i / 120, v = 1 - u;
  return [0, 1].map(k => v * v * v * a[k] + 3 * v * v * u * b[k] + 3 * v * u * u * c[k] + u * u * u * d[k]); });
const toD = pts => "M" + pts.map(p => p[0].toFixed(2) + " " + p[1].toFixed(2)).join("L");

/* the head of the wave: where the point sits until the strike throws it */
const XL = C0.x + R0 + DOT0 + 10;
const O = arc(885, CY, 90, -270), RR = line(1040, CY + r, 1040, CY).concat(arc(1040 + r, CY, 180, 283));
const BB = arc(1198 + r, CY, 180, -180), BS = line(1198, CY, 1198, CY - 185);   // bowl first: a round, then its ascender rises
const E = line(1428, CY, 1578, CY).concat(arc(1503, CY, 0, -302));
const rEnd = RR[RR.length - 1], eEnd = E[E.length - 1];
const HOME = [C1.x, C1.y - R1 + 34];
/* one line, in the order the point runs it. A letter stays; a link is a wake that follows the point */
const PATH = [
  { pts: bez([XL, C0.y], [1560, 470], [1480, 130], [1010, 150]).concat(bez([1010, 150], [690, 170], [700, O[0][1] + 40], O[0]).slice(1)) },  // thrown off the knob, over the top
  { pts: O, keep: true },
  { pts: [O[O.length - 1], RR[0]] },
  { pts: RR, keep: true },
  { pts: bez(rEnd, [lerp(rEnd[0], BB[0][0], 0.65), rEnd[1] + 4], [BB[0][0], lerp(rEnd[1], BB[0][1], 0.35)], BB[0]) },
  { pts: BB, keep: true },
  { pts: BS, keep: true },
  { pts: bez(BS[BS.length - 1], [BS[0][0] + 40 * K, BS[BS.length - 1][1] - 60 * K], [E[0][0] - 30 * K, E[0][1] - 130 * K], E[0]) },
  { pts: E, keep: true },
  { pts: bez(eEnd, [eEnd[0] + 190, eEnd[1] - 120], [1560, -20], HOME) },                                        // home
];
let total = 0;
for (const s of PATH) {
  s.acc = [0];
  for (let i = 1; i < s.pts.length; i++) s.acc.push(s.acc[i - 1] + Math.hypot(s.pts[i][0] - s.pts[i - 1][0], s.pts[i][1] - s.pts[i - 1][1]));
  s.len = s.acc[s.acc.length - 1]; s.at = total; total += s.len;
}
const at = (s, d) => {
  if (d <= 0) return s.pts[0];
  if (d >= s.len) return s.pts[s.pts.length - 1];
  let i = 1; while (s.acc[i] < d) i++;
  const u = (d - s.acc[i - 1]) / (s.acc[i] - s.acc[i - 1] || 1);
  return [lerp(s.pts[i - 1][0], s.pts[i][0], u), lerp(s.pts[i - 1][1], s.pts[i][1], u)];
};
const slice = (s, a, b) => [at(s, a), ...s.pts.filter((_, i) => s.acc[i] > a && s.acc[i] < b), at(s, b)];
/* how far the point has run */
const D0 = PATH[1].at, D1 = PATH[9].at;
/* a lone stroke is not a letter: the b closes its bowl before its stem rises (run fast), and the e never shows as a dash. Its bar and its upper half
   close on the same point, so they are there at once and the point only has the lower half left to run */
const E0 = PATH[8].at, HALF = (130 + Math.PI * r) * K;
const FAST = [[PATH[6].at, PATH[6].len, 2], [E0, HALF, 8]];
const whole = d => d > E0 + 0.5 && d < E0 + HALF ? E0 + HALF : d;
const clock = d => FAST.reduce((c, [a, len, k]) => c - (1 - 1 / k) * clamp(d - a, 0, len), d);   // distance → writing effort
const unclock = c => { let lo = 0, hi = total; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; clock(m) < c ? (lo = m) : (hi = m); } return lo; };
function run(t) {
  if (t < FLY) return D0 * Math.pow(clamp((t - STRIKE) / (FLY - STRIKE)), 0.85);
  if (t < WRITTEN) { const u = (t - FLY) / (WRITTEN - FLY); return unclock(lerp(clock(D0), clock(D1), lerp(u, smooth(u), 0.45))); }
  return D1 + (total - D1) * Math.pow(clamp((t - WRITTEN) / (LOCK - WRITTEN)), 1.5);
}
/* the wake behind the point, in px of line: it keeps running after the point has arrived */
const WAKE = 260, FLING = 620;
/* the last wake is all taken in by the time the point hits */
const wakeAt = t => run(t) + WAKE * smooth((t - LOCK + 0.09) / 0.09);

/* ---------- static nodes ---------- */
const world = $("world"), ground = $("ground"), flood = $("flood"), wave = $("wave"), disc = $("disc"), links = $("links"), word = $("word"), dot = $("dot"), rod = $("rod"), pin = $("pin");
for (const s of PATH) s.node = make("path", s.keep ? word : links, {});
const comet = make("path", links, {});              // the thrown point's wake, one tapered shape
const show = (n, on) => (n.style.visibility = on ? "visible" : "hidden");
const step = kSpring(0.22, 0.3).ease, settle = kSpring(0.3, 0.22).ease, weight = kSpring(0.2, 0.45).ease;
const bump = (t, t0, d, h) => (t > t0 && t < t0 + d ? h * Math.sin(Math.PI * (t - t0) / d) : 0);
/* a hit: down and back, three half-swings */
const ring = (t, t0, d) => { const u = (t - t0) / d; return u > 0 && u < 1 ? Math.sin(Math.PI * 3 * u) * Math.pow(1 - u, 2) : 0; };

/* ---------- the camera ---------- */
const WORDCAM = { x: 1171, y: 540, z: 2.25 };
function camera(t) {
  if (t < STRIKE) {
    /* each turn hauls the frame a notch closer and tips it */
    const s = i => step(clamp((t - passes[i]) / 0.24));
    let z = 1 + 0.02 * t + 0.09 * s(0) + 0.15 * s(1) + 0.23 * s(2);
    let roll = -1.8 * s(0) - 2.8 * s(1) - 4 * s(2);
    const b = smooth((t - WIND) / (BACK - WIND)), k = Math.pow(clamp((t - BACK) / (STRIKE - BACK)), 2);
    z += -0.09 * b + 0.14 * k;
    roll = lerp(roll - 3 * b, 3, k);                 // wound back, then whipped over
    return { x: lerp(960, 885, clamp((z - 1) / 0.5)), y: 540, z, roll };
  }
  const a = camera(STRIKE - 1e-4), u = out((t - STRIKE) / 0.2);
  let x = lerp(a.x, 960, u), y = 540, z = lerp(a.z, 1, u), roll = lerp(a.roll, 0, u);
  /* to the word while it is written, then back out as the point runs home */
  const go = inOut((t - 2.64) / 0.28), back = inOut((t - 3.16) / (LOCK - 3.16));
  const q = go * (1 - back), drift = 1 + 0.03 * clamp((t - 2.8) / 0.4) * (1 - back);
  z = lerp(z, WORDCAM.z * drift, q);
  /* the centre follows the zoom, so that the word grows about its own place */
  const zk = q === 0 ? 0 : (1 - 1 / lerp(1, WORDCAM.z, q)) / (1 - 1 / WORDCAM.z);
  x = lerp(x, WORDCAM.x, zk); y = lerp(y, WORDCAM.y, zk);
  z *= 1 - 0.035 * ring(t, LOCK, 0.34);
  return { x, y, z, roll };
}

function draw(t) {
  const cam = camera(t);
  world.setAttribute("transform", `translate(960 540) rotate(${cam.roll.toFixed(3)}) scale(${cam.z.toFixed(5)}) translate(${(-cam.x).toFixed(2)} ${(-cam.y).toFixed(2)})`);

  /* the disc: knob, then mark. The strike throws it to its place */
  const m = t < STRIKE + 0.02 ? 0 : settle(clamp((t - STRIKE - 0.02) / 0.42));
  const kick = passes.reduce((a, p) => a + bump(t, p, 0.17, 0.035), 0);
  const hit = ring(t, LOCK, 0.4);
  const R = lerp(R0 * (1 + kick), R1, m) * (1 + 0.07 * hit);
  const th = theta(t);
  /* the hole makes the knob heavier on one side: the faster it turns, the harder the disc is thrown about */
  const sway = 40 * Math.pow(clamp(t / 1.95), 2) * (1 - smooth((t - WIND) / 0.14));
  const cx = lerp(C0.x, C1.x, m) - 26 * hit - sway * Math.cos(th), cy = lerp(C0.y, C1.y, m) + 16 * hit - sway * Math.sin(th);
  const hr = R * HOLE, e = R - hr;
  const circle = (x, y, q) => `M${x + q} ${y}a${q} ${q} 0 1 1 ${-2 * q} 0a${q} ${q} 0 1 1 ${2 * q} 0Z`;
  disc.setAttribute("d", circle(cx, cy, R) + circle(cx + e * Math.cos(th), cy + e * Math.sin(th), hr));

  /* the rod: from the middle of the hole straight across to the point, so that what turns is seen to write.
     It is there from the first frame and is pulled into the point by the strike */
  const hx = cx + e * Math.cos(th), hy = cy + e * Math.sin(th), pulled = smooth((t - BACK) / (STRIKE - BACK - 0.01)), rodOn = pulled < 1;
  show(rod, rodOn); show(pin, rodOn);
  if (rodOn) {
    const a = [lerp(hx, XL, pulled), lerp(hy, C0.y + e * Math.sin(th), pulled)];
    rod.setAttribute("d", toD([a, [XL, C0.y + e * Math.sin(th)]]));
    pin.setAttribute("cx", a[0].toFixed(2)); pin.setAttribute("cy", a[1].toFixed(2));
  }

  /* the cream bursts out of the hole and swallows the wave: cream on cream, no edge to cross.
     Held for each film frame, so its rim stays sharp under the motion blur */
  const tf = Math.ceil(t * 30 - 0.01) / 30, fu = clamp((tf - STRIKE) / 0.25);
  const done = fu >= 1;
  ground.setAttribute("fill", done ? CREAM : INK);
  flood.setAttribute("cx", C0.x + R0 * (1 - HOLE)); flood.setAttribute("cy", C0.y);
  flood.setAttribute("r", (R0 * HOLE + 1900 * (1 - Math.pow(1 - fu, 2))).toFixed(1));
  show(flood, fu > 0 && !done);

  /* the wave */
  show(wave, !done);
  if (!done) {
    const pts = [], x1 = 2500, n = Math.ceil((x1 - XL) / 4), tw = Math.min(t, STRIKE), amp = R0 * (1 - HOLE);
    for (let i = 0; i <= n; i++) { const x = lerp(XL, x1, i / n); pts.push([x, C0.y + amp * signal(tw - (x - XL) / SPEED - Math.max(0, t - STRIKE) * 0.6)]); }
    wave.setAttribute("d", toD(pts)); wave.setAttribute("stroke-width", W0);
  }

  /* the line the point runs */
  const d = whole(run(t)), dw = wakeAt(t);
  const w = t < LOCK ? THIN : lerp(THIN, W1, weight(clamp((t - LOCK) / 0.36)));
  for (const s of PATH) {
    const head = clamp(d - s.at, 0, s.len), tail = s.keep ? 0 : clamp(dw - (s === PATH[0] ? FLING : WAKE) - s.at, 0, s.len);
    const on = t > STRIKE && head - tail > 0.5;
    show(s.node, on);
    if (!on) continue;
    s.node.setAttribute("d", toD(slice(s, tail, head)));
    s.node.setAttribute("stroke-width", s.keep ? w.toFixed(3) : 13);
    if (s === PATH[0]) show(s.node, false);
  }
  { const fl = PATH[0], head = clamp(d, 0, fl.len), tail = clamp(Math.max(dw - FLING, fl.len * smooth((t - 2.56) / 0.15)), 0, head);   // gathered into the point as it lands
    const on = t > STRIKE && head - tail > 2;
    show(comet, on);
    if (on) {
      const n = 80, a = [], b = [];
      for (let i = 0; i <= n; i++) {
        const q = lerp(tail, head, i / n), p = at(fl, q), o = at(fl, q - 3), v = at(fl, q + 3);
        const dx = v[0] - o[0], dy = v[1] - o[1], l = Math.hypot(dx, dy) || 1;
        const h = lerp(1.5, 17, Math.pow(i / n, 1.6));          // half width: a hair at the tail, the point's size at the head
        a.push([p[0] - dy / l * h, p[1] + dx / l * h]); b.push([p[0] + dy / l * h, p[1] - dx / l * h]);
      }
      comet.setAttribute("d", toD(a.concat(b.reverse())) + "Z");
      comet.setAttribute("fill", ORANGE); comet.setAttribute("stroke", "none");
    } }

  /* the point: at the head of the wave, then at the head of the line, then sunk into the mark */
  let p, rad;
  if (t <= STRIKE) { p = [XL, C0.y + e * Math.sin(th)]; rad = DOT0 * (1 + 0.35 * passes.reduce((a, q) => a + bump(t, q, 0.14, 1), 0)); }
  else {
    const s = PATH.find(q => d <= q.at + q.len) || PATH[PATH.length - 1];
    p = at(s, d - s.at); rad = lerp(DOT0, DOT1, clamp(d / D0));
    if (t >= LOCK) p = [HOME[0] - 26 * hit, HOME[1] + 30 * clamp((t - LOCK) / 0.07) + 16 * hit];
    if (t >= LOCK) rad = DOT1 * (1 - smooth((t - LOCK) / 0.1));
  }
  dot.setAttribute("cx", p[0].toFixed(2)); dot.setAttribute("cy", p[1].toFixed(2)); dot.setAttribute("r", rad.toFixed(2));
  show(dot, t < LOCK + 0.1);
}

const CUES = [
  ["tick", passes[0], 0.8], ["tick", passes[1], 1.3], ["tick", passes[2], 1.8],
  ["riser", WIND, 0.7], ["switch", STRIKE, 0.55],
  ["impact", LOCK, 1],
  ["tick", 4.15, 0.7], ["switch", CLICK, 0.9],
];
