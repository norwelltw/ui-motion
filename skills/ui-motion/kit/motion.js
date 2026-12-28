/* ui-motion kit helpers. Load after GSAP: <script src="assets/kit/motion.js"></script>.
   Everything here runs once, before the timeline is built, and only adds tweens to the timeline you pass:
   seekable, deterministic, no onUpdate on layout. */

/* Where an element sits in set coordinates (the layout inside the camera), from its offset chain.
   Transforms are ignored, so the answer does not depend on the camera or on gsap.set states.
   at = [0..1, 0..1]: which point of the box (default its centre). Use it for aim(), click targets and the cursor. */
function kSet(el, at = [0.5, 0.5], root = document.getElementById("cam")) {
  if (typeof el === "string") el = document.querySelector(el);
  if (!(el instanceof HTMLElement)) throw new Error("kSet: give it an HTML element; wrap an <svg> or SVG shape in a <div> and pass the div");
  let x = 0, y = 0, n = el;
  while (n && n !== root) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
  return [x + el.offsetWidth * at[0], y + el.offsetHeight * at[1]];
}

/* A spring as a GSAP ease, computed in closed form, so every frame is a pure function of time (seekable).
   Two ways to set it, as in Motion (motion.dev):
     kSpring(.5, .12)                          visualDuration (s) and bounce (0 = no overshoot, .3 = lively)
     kSpring({ stiffness: 200, damping: 40, mass: 1 })
   Returns { ease, duration }: spread it into the tween, tl.to(el, { x: 0, ...kSpring(.5, .12) }, t).
   duration is the time the spring takes to settle within 0.1 % of the move (longer than visualDuration
   when it bounces); the eye reads the move as done at about visualDuration.
   Presets by role are in references/measured.md ("Springs by role"). */
function kSpring(a = 0.5, bounce = 0.15) {
  let k, c, m = 1;
  if (typeof a === "object") ({ stiffness: k = 100, damping: c = 10, mass: m = 1 } = a);
  else {
    const root = (2 * Math.PI) / (a * 1.2);                  // Motion's visualDuration -> stiffness
    k = root * root;
    c = 2 * Math.min(1, Math.max(0.05, 1 - bounce)) * Math.sqrt(k);
  }
  const w = Math.sqrt(k / m), z = Math.min(1, c / (2 * Math.sqrt(k * m)));
  const wd = w * Math.sqrt(1 - z * z);
  const x = z < 1
    ? t => 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t))
    : t => 1 - Math.exp(-w * t) * (1 + w * t);
  let T = 0;                                                  // last time the curve is off by more than 0.1 %
  for (let t = 0; t < 6; t += 1 / 240) if (Math.abs(1 - x(t)) > 1e-3) T = t;
  const duration = Math.round((T + 1 / 240) * 1000) / 1000;
  return { duration, ease: p => (p >= 1 ? 1 : x(p * duration)) };
}

/* A label that stays with its thing while the camera moves: it lives outside the camera, at one size, and stands beside its
   thing at every frame. target: an element, or a function that gives the point { x, y } (and w, h if it has a size) in px of
   the film: what a camera drawn in a canvas knows. side: top, bottom, left, right. keep: px left free along the edges, as
   { bottom: 180 } for the caption's band: the label slides along the band, it never enters it. It goes when its thing leaves
   the frame. tl: the timeline that moves the camera. The label's own arrival (opacity, scale) stays yours to animate. */
function kPin(tl, el, target, { side = "top", gap = 16, keep = {} } = {}) {
  [el] = kEls(el); if (typeof target === "string") target = document.querySelector(target);
  const film = el.closest("[data-composition-id]"), hold = document.createElement("div"), was = tl.eventCallback("onUpdate");
  hold.style.cssText = "position:absolute;left:0;top:0;width:max-content;will-change:transform";
  film.append(hold); hold.append(el); el.style.position = "relative"; el.style.inset = "auto";
  const between = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  const put = () => {
    const W = film.offsetWidth, H = film.offsetHeight, f = film.getBoundingClientRect(), k = f.width / W, m = 0.04 * Math.min(W, H);
    let { x, y, w = 0, h = 0 } = typeof target === "function" ? target() : {};
    if (typeof target !== "function") { const r = target.getBoundingClientRect(); [w, h] = [r.width / k, r.height / k]; [x, y] = [(r.left - f.left) / k + w / 2, (r.top - f.top) / k + h / 2]; }
    const a = el.offsetWidth, b = el.offsetHeight, out = Math.max(-x, x - W, -y, y - H, 0);
    const left = x + ({ left: -w / 2 - gap - a, right: w / 2 + gap }[side] ?? -a / 2), top = y + ({ top: -h / 2 - gap - b, bottom: h / 2 + gap }[side] ?? -b / 2);
    hold.style.transform = `translate(${between(left, Math.max(m, keep.left || 0), W - Math.max(m, keep.right || 0) - a)}px, ${between(top, Math.max(m, keep.top || 0), H - Math.max(m, keep.bottom || 0) - b)}px)`;
    hold.style.opacity = Math.max(0, 1 - out / 40);
  };
  tl.eventCallback("onUpdate", (...args) => { if (was) was(...args); put(); }); // after every tween of the frame
  put();
}

/* Words on a surface of a filmed shot: el is laid on the place that scripts/stick.py followed, at every picture of the clip,
   and is hidden before and after. track: what it wrote (STICK.side). t0: the second of the film that shows the first picture
   of the track. el stands beside the video, in the same wrapper, and is laid out in a box of track.w x track.h px. Its ink
   is yours: in the light of the surface (mix-blend-mode: multiply for a dark paint, soft-light or overlay for a pale one). */
function kStick(tl, el, track, t0 = 0) {
  [el] = kEls(el);
  const { q, fps, w, h } = track, o = { n: -t0 * fps }; // counted from the start of the film: hidden before, wherever one comes from
  Object.assign(el.style, { position: "absolute", inset: "0 auto auto 0", margin: 0, boxSizing: "border-box", width: `${w}px`, height: `${h}px`, transformOrigin: "0 0" });
  const put = () => {
    const c = q[Math.floor(o.n + 1e-3)];
    el.style.visibility = c ? "visible" : "hidden"; if (!c) return;
    const [x0, y0, x1, y1, x2, y2, x3, y3] = c, dx = x0 - x1 + x2 - x3, dy = y0 - y1 + y2 - y3, d = (x1 - x2) * (y3 - y2) - (x3 - x2) * (y1 - y2);
    const g = (dx * (y3 - y2) - (x3 - x2) * dy) / d, k = ((x1 - x2) * dy - dx * (y1 - y2)) / d; // the plane that carries a square onto the four corners
    el.style.transform = `matrix3d(${[(x1 - x0 + g * x1) / w, (y1 - y0 + g * y1) / w, 0, g / w, (x3 - x0 + k * x3) / h, (y3 - y0 + k * y3) / h, 0, k / h, 0, 0, 1, 0, x0, y0, 0, 1].map((v) => +v.toFixed(9))})`;
  };
  put(); tl.to(o, { n: q.length, duration: t0 + q.length / fps, ease: "none", onUpdate: put }, 0);
}

/* Sound cue: marks the moment a sound belongs to, on the timeline that shows it. Nothing plays here;
   `node scripts/sound.mjs <project>` reads every cue from the running film (sub-compositions included, in film
   time) and writes the <audio> clips so each sound peaks just after its picture. Call it where the visible
   cause happens: the cursor press, the notification landing, a cut. kType and kWrite add their own "type" cue.
   Kinds: click, tap, key, type (dur = typing span), pop, tick, notify, whoosh (dur = the move), riser, impact, note (step);
   what touches: wood, metal, glass, ceramic, stone, paper, book, cloth, coin, drop, splash, shatter, crack, tear, switch, door;
   a place, for dur seconds: rain, window, wind, birds, river, sea, cafe, street, steam, fire, night. All in references/sound.md.
   gain: 0-1 against the kind's own level. x: where it is heard: 0 left edge, 1 right edge, [from, to] for a move, or the
   element that causes it, or its selector (followed on screen), or a function that
   gives it at that time. step: how high a note is, on the scale of the music. level: for a sound that lasts, a function
   that gives its loudness, 0 to 1, at the moment shown: the water that runs as fast as it is drawn. Returns t. */
function kCue(tl, kind, t, { dur = 0, gain = 1, x = null, step = 0, level = null } = {}) {
  (window.__kCues = window.__kCues || []).push({ tl, kind, t, dur, gain, step, level, x: typeof x === "string" ? document.querySelector(x) : x });
  return t;
}

/* Typing: the text stays written in the HTML (editable); this reveals it one character at a time in a single
   text node, so the caret always sits right after the last character, spaces keep their width even in a flex box,
   and `hyperframes check` reads words, not letters (one span per letter would count each letter as a word). cps: seconds per character (0.022-0.045).
   data-ph="…" on the element: a placeholder shown until the first character. blur: when the caret goes.
   cue: true marks a `type` sound for the span, false none, a number is its gain (1.5 = louder). */
function kType(tl, el, t0, { cps = 0.035, caret = true, blur = null, cue = true } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const chars = [...el.textContent]; el.textContent = "";
  if (el.dataset.ph) { const ph = document.createElement("span"); ph.className = "ph"; ph.textContent = el.dataset.ph; el.appendChild(ph); tl.set(ph, { display: "none" }, t0); }
  const out = document.createElement("span"); out.style.whiteSpace = "pre-wrap"; el.appendChild(out);
  let bar = null;
  if (caret) { bar = document.createElement("i"); bar.className = "k-caret"; el.appendChild(bar); gsap.set(bar, { opacity: 0 }); tl.set(bar, { opacity: 1 }, t0); }
  const o = { n: 0 }; // character i lands at t0 + (i + 1) * cps, as a function of time (seek-safe, like kCount)
  tl.to(o, { n: chars.length, duration: chars.length * cps, ease: "none", onUpdate: () => (out.textContent = chars.slice(0, Math.floor(o.n + 1e-6)).join("")) }, t0);
  if (bar && blur != null) tl.set(bar, { opacity: 0 }, blur);
  if (cue && chars.length > 1) kCue(tl, "type", t0 + cps, { dur: (chars.length - 1) * cps, gain: cue === true ? 1 : cue, x: el });
  return t0 + chars.length * cps; // when the last character lands
}

/* Narration typing (titles, statements, step bars): each character pops in (scale .3 → 1, rises `rise` px) and
   arrives in the accent, then turns to its own colour, so the eye follows the write head. Nested <b>/<em> keep
   their style (a keyword in the accent stays in the accent). The text stays in the HTML; characters keep their
   final place from frame 0, so centred text never re-centres while it types.
   shown: characters already written at t0 (typing that continues across a cut: give the count visible at the cut).
   Returns the time the last character lands. */
function kWrite(tl, el, t0, { cps = 0.03, shown = 0, rise = 10, pop = 0.3, trail = "accent", lag = 0.06, cue = true } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const chars = [];
  const walk = (n) => [...n.childNodes].forEach((c) => {
    if (c.nodeType === 3) {
      const f = document.createDocumentFragment();
      [...c.textContent].forEach((ch) => { const s = document.createElement("span"); s.textContent = ch; s.style.cssText = "display:inline-block;white-space:pre"; f.appendChild(s); chars.push(s); });
      c.replaceWith(f);
    } else if (c.nodeType === 1) walk(c);
  });
  walk(el);
  const tc = trail ? kColor(trail) : null;
  chars.forEach((s, i) => {
    if (i < shown) return;
    const t = t0 + (i - shown) * cps;
    tl.fromTo(s, { opacity: 0, scale: pop, y: rise }, { opacity: 1, scale: 1, y: 0, duration: 0.1, ease: "back.out(2)" }, t);
    const cs = getComputedStyle(s);
    if (tc && s.textContent.trim() && !/text/.test(cs.webkitBackgroundClip || cs.backgroundClip || "")) {
      tl.set(s, { color: tc }, t);
      tl.to(s, { color: cs.color, duration: 0.12, ease: "none" }, t + lag);
    }
  });
  if (cue && chars.length - shown > 1) kCue(tl, "type", t0, { dur: (chars.length - shown - 1) * cps, gain: cue === true ? 0.6 : cue, x: el });
  return t0 + (chars.length - shown) * cps;
}

/* The first figure of a text, read and printed in the text's own format: thousands sign, decimal sign, decimals,
   currency and unit are kept. kNum("€1,240.50") -> { value: 1240.5, print: v => "€…" }; "96 000", "96,000", "12,5 %" work. */
function kNum(text) {
  const m = text.match(/[-\u2212]?\d+(?:[ \u00a0\u202f]\d{3}(?!\d)|[.,'\u2019]\d+)*/);
  if (!m) throw new Error("kNum: no figure in \"" + text + "\"");
  const raw = m[0], grouped = raw.match(/^[-\u2212]?[1-9]\d{0,2}(?:([ \u00a0\u202f.,'\u2019])\d{3})(?:\1\d{3})*(?:([.,])(\d+))?$/);
  const group = grouped ? grouped[1] : "", tail = grouped ? grouped[2] && [0, grouped[2], grouped[3]] : raw.match(/([.,])(\d+)$/);
  const point = tail ? tail[1] : "", decimals = tail ? tail[2].length : 0;
  const plain = (group ? raw.split(group).join("") : raw).replace("\u2212", "-").replace(point || ".", ".");
  const print = (v, d = decimals) => {
    const [i, f] = Math.abs(v).toFixed(d).split("."), sign = v < 0 && +Math.abs(v).toFixed(d) ? (raw[0] === "\u2212" ? "\u2212" : "-") : "";
    return text.replace(raw, () => sign + (group ? i.replace(/\B(?=(\d{3})+$)/g, group) : i) + (f ? (point || ".") + f : ""));
  };
  return { value: parseFloat(plain), decimals, print };
}

/* A number that counts to its value. The final text stays in the HTML and gives the format ("48 260 €", "€1,240", "14.2%"). */
function kCount(tl, el, t0, dur, { from = null, ease = "power3.out" } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const { value: to, print } = kNum(el.textContent);
  if (from == null) from = to * 0.6;   // frame 0 is the thumbnail: never "0 €"
  const o = { v: from }; el.textContent = print(from);
  el.style.fontVariantNumeric = "tabular-nums";
  tl.to(o, { v: to, duration: dur, ease, onUpdate: () => (el.textContent = print(o.v)) }, t0);
}

/* A line chart drawn left to right with stroke-dashoffset (measured once with getTotalLength, before the timeline). */
function kDraw(tl, path, t0, dur, ease = "power2.inOut") {
  if (typeof path === "string") path = document.querySelector(path);
  const L = path.getTotalLength();
  gsap.set(path, { strokeDasharray: L, strokeDashoffset: L });
  tl.to(path, { strokeDashoffset: 0, duration: dur, ease }, t0);
}

/* A kit colour as a value GSAP can tween, read from kit.css + brand.css: kColor("accent"), kColor("ok-bg"),
   kColor("accent", .1) for a translucent ring. Use it for every colour a tween sets, never a hex: the film then follows the brand. */
function kColor(name, alpha) {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--k-" + name).trim();
  if (!v) throw new Error("kColor: no --k-" + name + " (is kit.css linked before this script runs?)");
  const ref = v.match(/^var\(\s*--k-([\w-]+)\s*(?:,[^)]*)?\)$/);   // an alias token (--k-btn-bg: var(--k-ink)): follow it, a tween cannot read var()
  if (ref) return kColor(ref[1], alpha);
  if (alpha == null) return v;
  let r, g, b, m = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    const h = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
    [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
  } else if ((m = v.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i))) {
    [r, g, b] = [m[1], m[2], m[3]].map(Number);
  } else throw new Error("kColor: cannot add alpha to " + v);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* Elements from a selector, an element, a NodeList or an array, as an array. */
function kEls(x) {
  if (typeof x === "string") return [...document.querySelectorAll(x)];
  if (x instanceof Element) return [x];
  return [...x];
}

/* A CSS cubic-bezier as a GSAP ease, no plugin (GSAP's CustomEase also ships with HyperFrames, but this needs no extra script).
   Bisection on x, 40 steps: a pure function of progress, so seeking is exact.  kBezier(.16, 1, .3, 1) */
function kBezier(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  return p => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let lo = 0, hi = 1, t = p;
    for (let i = 0; i < 40; i++) {
      t = (lo + hi) / 2;
      const x = ((ax * t + bx) * t + cx) * t;
      if (x < p) lo = t; else hi = t;
    }
    return ((ay * t + by) * t + cy) * t;
  };
}

/* Curves by role (values measured on motion.dev, see references/measured.md "Curves by role"). Position, size and
   layout belong to kSpring; these are for what a spring does badly: opacity, colour, a clip reveal, a crossing.
     kCurve.arrive    .16,1,.3,1   fast start, long soft landing: a clip reveal, a hover, an element that arrives
     kCurve.standard  .25,0,0,1    neutral in-out for a short opacity or colour change
     kCurve.cross     .65,0,.35,1  symmetric: a move that crosses the frame and stops (a wipe, a slide between two views)
   kRole.press / hover: 0.14 s, kCurve.arrive.  kRole.color: 0.14 s, kCurve.standard (0.12-0.16 s is the band).
   kRole.fade: opacity 0.22 s, kCurve.standard.  Spread them: tl.to(btn, { scale: .94, ...kRole.press }, t). */
const kCurve = { arrive: kBezier(.16, 1, .3, 1), standard: kBezier(.25, 0, 0, 1), cross: kBezier(.65, 0, .35, 1) };
const kRole = {
  press: { duration: 0.14, ease: kCurve.arrive }, hover: { duration: 0.14, ease: kCurve.arrive },
  color: { duration: 0.14, ease: kCurve.standard }, fade: { duration: 0.22, ease: kCurve.standard },
};

/* Follow ease: the exponential catch-up of a value chasing a moving target, 1 - exp(-t/tau), rescaled so that
   the tween ends exactly on its target at `duration`. Small tau = tight follow (motion.dev: .045 s for a rotation
   that tracks the pointer, .1 s for a zoom). Use it for a cursor or a camera that follows a point, one short tween per
   target change: tl.to(cursor, { x, y, ...kFollow(.09, .35) }, t). Returns { ease, duration } like kSpring.
   tau must be well under duration (duration >= 3 tau) or the curve is nearly linear. */
function kFollow(tau = 0.1, duration = 0.4) {
  const n = 1 - Math.exp(-duration / tau);
  return { duration, ease: p => (p >= 1 ? 1 : (1 - Math.exp(-(p * duration) / tau)) / n) };
}

/* Rows that arrive one after another: y 16 -> 0 (spring .45/.1, a list row's rhythm), opacity 0 -> 1 (short curve),
   each row index * gap later (0.04 s: the eye reads a wave, not a queue). from: "last" runs the order backwards,
   which is how a list closes. leave: true plays the exit instead (0 -> y, 1 -> 0, 0.2 s, no spring: an exit is never
   bouncy), so leave + from "last" closes a list from its bottom row. Returns the time the last row has settled. */
function kRows(tl, els, t0, { y = 16, spring = [0.45, 0.1], gap = 0.04, from = "first", leave = false } = {}) {
  const rows = kEls(els), n = rows.length, sp = kSpring(...spring);
  let end = t0;
  rows.forEach((r, i) => {
    const k = from === "last" ? n - 1 - i : i, t = t0 + k * gap;
    if (leave) {
      tl.to(r, { y, duration: 0.2, ease: kCurve.standard }, t);
      tl.to(r, { opacity: 0, duration: 0.2, ease: kCurve.standard }, t);
      end = Math.max(end, t + 0.2);
    } else {
      tl.fromTo(r, { y }, { y: 0, ...sp }, t);
      tl.fromTo(r, { opacity: 0 }, { opacity: 1, ...kRole.fade }, t);
      end = Math.max(end, t + sp.duration);
    }
  });
  return end;
}

/* The rows that were not chosen step back: opacity to 0.25 (still readable, clearly not the subject), 0.2 s.
   Give the elements to dim, not the chosen one. */
function kDim(tl, els, t0, { to = 0.25, dur = 0.2 } = {}) {
  kEls(els).forEach(e => tl.to(e, { opacity: to, duration: dur, ease: kCurve.standard }, t0));
}

/* Masked text reveal: the text stays written in the HTML (editable); it is split into words (by: "word") or
   lines (by: "line", lines are measured once, here, before the timeline) and each word rises from below its own
   cache (overflow clipped by clip-path, so the baseline and the line boxes do not move) with a spring.
   spring [.5, .1]: a title word settles in ~.5 s with a hint of overshoot, which the cache hides.
   gap 0.05 s between words (0.09 s between lines): fast enough that a 6-word title is in within .5 s.
   from: "last" reverses the order. Nested <em>/<b> keep their style. The clip extends 0.1 em below and 0.04 em above
   so descenders and accents are not cut, and starts the word at 115 % so it is fully hidden. Returns the time the last word settles. */
function kMask(tl, el, t0, { by = "word", spring = [0.5, 0.1], gap = null, from = "first", rise = 115 } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const words = [];
  const walk = n => [...n.childNodes].forEach(c => {
    if (c.nodeType === 3) {
      const f = document.createDocumentFragment();
      c.textContent.split(/(\s+)/).forEach(tok => {
        if (!tok) return;
        if (/^\s+$/.test(tok)) { f.appendChild(document.createTextNode(tok)); return; }
        const o = document.createElement("span"), i = document.createElement("span");
        o.style.cssText = "display:inline-block;clip-path:inset(-.04em -.12em -.1em -.12em)";
        i.style.cssText = "display:inline-block;will-change:transform"; i.textContent = tok; i.setAttribute("data-layout-allow-overflow", "");
        o.appendChild(i); f.appendChild(o); words.push({ o, i });
      });
      c.replaceWith(f);
    } else if (c.nodeType === 1) walk(c);
  });
  walk(el);
  let rank = words.map((_, i) => i), step = gap == null ? 0.05 : gap;
  if (by === "line") {                                            // one measure, before the timeline
    const tops = [];
    rank = words.map(w => { const t = w.o.offsetTop; let k = tops.findIndex(v => Math.abs(v - t) < 3); if (k < 0) { tops.push(t); k = tops.length - 1; } return k; });
    if (gap == null) step = 0.09;
  }
  const last = Math.max(...rank), sp = kSpring(...spring);
  let end = t0;
  words.forEach((w, i) => {
    const t = t0 + (from === "last" ? last - rank[i] : rank[i]) * step;
    tl.fromTo(w.i, { yPercent: rise }, { yPercent: 0, ...sp }, t);
    end = Math.max(end, t + sp.duration);
  });
  return end;
}

/* Blur-in: blur 4 px -> 0, opacity 0 -> 1, a short rise (8 px, spring) together. The blur and the fade are curves
   (0.45 s and 0.3 s), the rise is a spring: position = spring, opacity and filter = curve. 4 px is the most that still
   reads as "focus pulling" at 1080p; more looks like a smear. el may be several elements: gap seconds between them.
   Returns the time the last one has settled. */
function kBlurIn(tl, el, t0, { blur = 4, y = 8, dur = 0.45, gap = 0, spring = [0.45, 0] } = {}) {
  const sp = kSpring(...spring);
  let end = t0;
  kEls(el).forEach((e, i) => {
    const t = t0 + i * gap;
    tl.fromTo(e, { filter: `blur(${blur}px)` }, { filter: "blur(0px)", duration: dur, ease: kCurve.arrive }, t);
    tl.fromTo(e, { opacity: 0 }, { opacity: 1, duration: dur * 0.66, ease: kCurve.standard }, t);
    if (y) tl.fromTo(e, { y }, { y: 0, ...sp }, t);
    end = Math.max(end, t + Math.max(dur, y ? sp.duration : 0));
  });
  return end;
}

/* Rolling counter: the text is one whole, readable number on every frame, formatted like the final value, interpolated
   from `from` to the target on the spring (never columns of digits, never two values at once).
   The final number stays written in the HTML (editable), as kCount: "48 260 €", "12,5 %", "€1,240" all work; the thousands
   space, decimal comma and symbols are kept as written. Durations "mm:ss" and m'ss" are interpolated in whole seconds and
   re-printed in the same format (never "49:99"); for them `from` is written like the display: 5207 = 52:07.
   to: a number to print instead, in the HTML text's own format.
   from: the number it starts from (default 60 % of the final; frame 0 is the thumbnail, never 0). spring [1.2, 0] is the
   counter's measured value. Digits are tabular
   (font-variant-numeric) so the width does not jump. Returns the settle time.
   Chained on one element (2 -> 3, then 3 -> 2): every call reads the text written in the HTML, only the first sets the
   text shown before it, and a later call without `from` starts from the previous call's end. */
function kRoll(tl, el, t0, { from = null, to = null, spring = [1.2, 0] } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const first = el.dataset.kRollText == null;
  if (first) el.dataset.kRollText = el.textContent;
  let final = el.dataset.kRollText;
  const prev = first ? null : +el.dataset.kRollEnd;
  const dur = final.match(/(\d+):(\d{2})/) || final.match(/(\d+)'(\d{2})"/);
  let fmt, end, start;
  if (dur) {                                                     // duration: whole seconds, same layout as the target
    const w = dur[1].length, sepc = dur[0].includes(":") ? ":" : "'", tail = sepc === ":" ? "" : '"';
    end = (+dur[1]) * 60 + (+dur[2]);
    start = from == null ? (prev ?? Math.round(end * 1.1)) : Math.floor(from / 100) * 60 + (from % 100);
    fmt = v => { const s = Math.round(v), m = Math.floor(s / 60); return final.replace(dur[0], String(m).padStart(w, "0") + sepc + String(s % 60).padStart(2, "0") + tail); };
  } else {
    const num = kNum(final);
    end = to ?? num.value;
    start = from ?? prev ?? end * 0.6;
    fmt = num.print;
    final = fmt(end);
  }
  el.setAttribute("aria-label", final);
  el.style.fontVariantNumeric = "tabular-nums";
  const sp = kSpring(...spring), o = { v: start };
  el.dataset.kRollEnd = end;
  if (first) el.textContent = fmt(start);
  tl.to(o, { v: end, duration: sp.duration, ease: sp.ease, onUpdate: () => (el.textContent = fmt(o.v)) }, t0);
  return t0 + sp.duration;
}

/* ---------- shared by the canvas kits (tiles, units, turns, stage, matter) ---------- */

/* Seeded random numbers (mulberry32): kRand(7)() -> [0, 1). Same seed, same sequence, on every machine. */
function kRand(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* The outline of a spill of paint, not a disc: { reach(angle), path(r, x, y), waves, low }. reach is 1 where the paint is the furthest behind, up to 2.2 where it
   runs ahead, so that a frame inside the radius r is covered when the spill is r. path: a clip-path. waves, low: the same outline for a shader (stage.js). */
function kSpill(seed = 1) {
  const rnd = kRand(seed), waves = [2, 3, 5, 9].map((n, i) => [n, [0.16, 0.13, 0.07, 0.035][i], rnd() * 6.283]);
  const raw = (a) => waves.reduce((s, [n, k, p]) => s + k * Math.sin(n * a + p), 1);
  const turn = Array.from({ length: 120 }, (_, i) => (i / 120) * 6.2832), low = Math.min(...turn.map(raw)), reach = (a) => raw(a) / low;
  const path = (r, x, y) => (r <= 0 ? "circle(0px at 0 0)" : `polygon(${turn.map((a) => `${(x + Math.cos(a) * reach(a) * r).toFixed(1)}px ${(y + Math.sin(a) * reach(a) * r).toFixed(1)}px`).join(",")})`);
  return { reach, path, waves, low };
}

/* The record that rules an item at t, and how far into it: [record | null, 0..1]. Records: { t0, d, ... } in time order. */
function kAt(track, t) {
  let i = track.length - 1;
  while (i >= 0 && track[i].t0 > t) i--;
  return i < 0 ? [null, 0] : [track[i], Math.min(1, (t - track[i].t0) / track[i].d)];
}

/* Signed distance to the edge of a shape, in px, negative inside, from its coverage (0..1 per pixel). Exact Euclidean
   transform (Felzenszwalb), seeded with the coverage of the edge pixels so that the edge keeps its subpixel place. */
function kDistance(alpha, w, h) {
  const n = Math.max(w, h), f = new Float64Array(n), z = new Float64Array(n + 1), v = new Int32Array(n);
  const pass = (g, start, step, len) => {
    for (let q = 0; q < len; q++) f[q] = g[start + q * step];
    let k = 0, s;
    v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      do { s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k])); } while (s <= z[k] && --k >= 0);
      v[++k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    for (let q = 0, j = 0; q < len; q++) { while (z[j + 1] < q) j++; g[start + q * step] = (q - v[j]) ** 2 + f[v[j]]; }
  };
  const [out, inn] = [false, true].map((inside) => {
    const g = new Float64Array(w * h);
    for (let i = 0; i < g.length; i++) {
      const a = inside ? 1 - alpha[i] : alpha[i];
      g[i] = a >= 1 ? 0 : a <= 0 ? 1e12 : Math.max(0, 0.5 - a) ** 2;
    }
    for (let x = 0; x < w; x++) pass(g, x, w, h);
    for (let y = 0; y < h; y++) pass(g, y * w, 1, w);
    return g;
  });
  return Float32Array.from(out, (o, i) => Math.sqrt(o) - Math.sqrt(inn[i]));
}

/* The coverage of a canvas, for kDistance. */
function kCoverage(canvas) {
  const { width: w, height: h } = canvas, px = canvas.getContext("2d").getImageData(0, 0, w, h).data;
  return Float32Array.from({ length: w * h }, (_, i) => px[i * 4 + 3] / 255);
}
