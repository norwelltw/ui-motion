/* turns.js - the ways one picture becomes the next. Load after GSAP and kit/motion.js; read references/turns.md.
   A picture is a full-frame opaque wrapper (position: absolute; inset: 0), the two are siblings, and the wrapper belongs to
   the turn: animate inside it. Exactly `a` shows before t, exactly `b` after t + d; call them in a chain for a -> b -> c.
   Every frame is redrawn from nothing as a function of the turn's progress, once all the tweens of the seek have run.
   Each function returns the film time its sound belongs to, and marks it with kCue unless cue: false. */

/* ---------- pure parts (tests/turns.test.mjs) ---------- */

const kTurnClamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
/* Progress of p inside the window [from, to]. */
const kTurnSpan = (p, from, to) => kTurnClamp((p - from) / (to - from));
const kTurnOut = (u) => 1 - (1 - u) ** 3;
const kTurnSine = (u) => (1 - Math.cos(Math.PI * u)) / 2;

/* A move with a cruise: speeds up over the first `i`, holds its speed, brakes over the last `o`. */
function kTurnGlide(u, i = 0.3, o = 0.3) {
  const v = 1 / (1 - (i + o) / 2);
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < i) return (v * u * u) / (2 * i);
  if (u > 1 - o) return 1 - (v * (1 - u) ** 2) / (2 * o);
  return v * (u - i / 2);
}

/* A landing: fast to 1 + over, then back to 1. Both halves meet at rest speed. */
function kTurnLand(u, over = 0.03, at = 0.72) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < at) { const x = u / at; return (1 + over) * (x < 0.5 ? 8 * x ** 4 : 1 - (2 - 2 * x) ** 4 / 2); }
  const x = (u - at) / (1 - at);
  return 1 + over * (1 - x * x * (3 - 2 * x));
}

/* The scale at u of a zoom from 1 to S that looks like a constant speed. */
const kTurnZoom = (u, S) => Math.exp(Math.log(S) * u);

/* Where a point of a peeling sheet is seen from above. s: distance past the fold line (> 0: peeled), r: radius of the curl.
   Flat before the line, then round a cylinder, then flat again, upside down, going back over the sheet. */
const kTurnBend = (s, r) => (s <= 0 ? s : s < Math.PI * r ? r * Math.sin(s / r) : Math.PI * r - s);

/* When each tile of a wall starts, 0..1, by its distance from `from` ([0..1, 0..1] of the frame). Row by row. */
function kTurnOrder(cols, rows, from = [0, 0], ratio = 16 / 9) {
  const d = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) d.push(Math.hypot(((i + 0.5) / cols - from[0]) * ratio, (j + 0.5) / rows - from[1]));
  const lo = Math.min(...d), hi = Math.max(...d);
  return d.map((v) => (hi > lo ? (v - lo) / (hi - lo) : 0));
}

/* SVG path data, not a word: a move to two coordinates ("M10 20...", not "M5" nor "M-series"). */
const kTurnIsPath = (s) => /^\s*m[\s,]*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?(\s*,\s*|\s+|(?=[-+]))[-+]?\.?\d/i.test(s);

/* Coverage of a pixel between two fields: e from 0 (a) to 1 (b). swell thickens the middle of the change (px). */
const kTurnBlend = (da, db, e, swell = 0) => kTurnClamp(0.5 - ((1 - e) * da + e * db - 4 * e * (1 - e) * swell));

/* Two CSS values of the same shape ("rgb(..)", "12px", a shadow): every number in between. Different shapes: the nearer one. */
function kTurnMix(x, y, e) {
  const num = /-?\d*\.?\d+(e-?\d+)?/g, shape = (s) => s.replace(/rgba\(/g, "rgb(").replace(num, "#").replace(/(rgb\(#, #, #), #\)/g, "$1)");
  const four = (s) => s.replace(/rgb\(([^)]*)\)/g, (m, c) => `rgba(${c}, 1)`);
  if (x === "none" && y !== "none") x = y.replace(num, "0");
  if (y === "none" && x !== "none") y = x.replace(num, "0");
  if (shape(x) !== shape(y)) return e < 0.5 ? x : y;
  const a = four(x), b = four(y), to = b.match(num) || [];
  let i = 0;
  return a.replace(num, (m) => +(+m + (+to[i++] - +m) * e).toFixed(3));
}

/* ---------- the stage ---------- */

let kTurnId = 0;

/* The host as fx sees it: its size, and any element's box in its own pixels, whatever the page is scaled to. A host whose
   children are all absolute may have no width of its own: a ruler put inside gives the scale. */
function kTurnFrame(host) {
  const ruler = host.offsetWidth ? host : kTurnEl(host, "position:absolute;width:100px;height:1px");
  const { left, top } = host.getBoundingClientRect(), k = ruler.offsetWidth / ruler.getBoundingClientRect().width;
  if (ruler !== host) ruler.remove();
  return { host, left, top, k, W: host.offsetWidth, H: host.offsetHeight, rect: (el) => { const r = el.getBoundingClientRect(); return { x: (r.left - left) * k, y: (r.top - top) * k, w: r.width * k, h: r.height * k }; } };
}

/* One turn on the timeline: hides `b` until its time, then calls fx(p, stage) for 0 < p < 1. Styles written through
   stage.set are taken back before the next frame, and the stage's layer is gone at both ends. */
function kTurnRun(tl, a, b, t, d, fx) {
  const host = a.parentNode, kept = new Map(), own = [];
  let p = 0, layer = null, store = {};
  const set = (el, props) => {
    let old = kept.get(el);
    if (!old) kept.set(el, (old = {}));
    for (const k in props) { if (!(k in old)) old[k] = el.style[k]; el.style[k] = props[k]; }
  };
  const draw = () => {
    for (const [el, old] of kept) Object.assign(el.style, old);
    kept.clear();
    a.style.opacity = p < 1 ? 1 : 0;
    b.style.opacity = p > 0 ? 1 : 0;
    if (p <= 0 || p >= 1) { if (layer) { layer.remove(); own.splice(0).forEach((n) => n.remove()); layer = null; store = {}; } return; }
    if (!layer) {
      layer = kTurnEl(host, "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none");
      layer.className = "k-turn";
      layer.setAttribute("aria-hidden", "true");
      layer.setAttribute("data-layout-ignore", "");
    }
    set(a, { zIndex: 1 });
    set(b, { zIndex: 2 });
    set(layer, { zIndex: 3 });
    fx(p, {
      ...kTurnFrame(host), set, layer, store,
      /* an SVG of definitions outside the host, so a filter on the host may use it */
      defs: (markup) => { const s = kTurnSvg(document.body, "position:absolute;width:0;height:0;overflow:hidden"); s.innerHTML = markup; own.push(s); return s; },
    });
  };
  b.style.opacity = 0;
  tl.fromTo({ get p() { return p; }, set p(v) { p = v; queueMicrotask(draw); } }, { p: 0 }, { p: 1, duration: d, ease: "none", immediateRender: false }, t);
}

function kTurnEl(parent, css, tag = "div") {
  const el = document.createElement(tag);
  el.style.cssText = css;
  return parent.appendChild(el);
}

function kTurnSvg(parent, css, tag = "svg") {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  if (css) el.style.cssText = css;
  return parent.appendChild(el);
}

/* ---------- copies (kFold, kFlaps, the content of a kMatch) ----------
   A copy has no id: rules written for #x are widened to :is(#x, [data-k-of="x"]), which keeps their weight. */
const kTurnAliased = new Set(), kTurnSkip = /^(id|data-(start|duration|end|track-index|composition-id|composition-src|hf-id))$/;

function kTurnAlias(src) {
  const ids = [src, ...src.querySelectorAll("[id]")].map((n) => n.id).filter((id) => id && !kTurnAliased.has(id));
  if (!ids.length) return;
  ids.forEach((id) => kTurnAliased.add(id));
  const res = ids.map((id) => [new RegExp(`#${CSS.escape(id).replace(/\\/g, "\\\\")}(?![\\w-])`, "g"), `:is(#${CSS.escape(id)},[data-k-of="${id}"])`]);
  const walk = (rules) => {
    for (const r of rules) {
      if (r.selectorText) for (const [re, to] of res) if (re.test(r.selectorText)) r.selectorText = r.selectorText.replace(re, to);
      if (r.cssRules) walk(r.cssRules);
    }
  };
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch (e) { /* a sheet from another origin cannot name our ids */ } }
}

/* Makes dst look like src now: attributes, text and 2D canvas pixels. */
function kTurnSync(src, dst) {
  if (src.nodeType === 3) { if (dst.nodeValue !== src.nodeValue) dst.nodeValue = src.nodeValue; return; }
  if (src.nodeType !== 1) return;
  for (const { name, value } of src.attributes) if (!kTurnSkip.test(name) && dst.getAttribute(name) !== value) dst.setAttribute(name, value);
  for (const { name } of [...dst.attributes]) if (name !== "data-k-of" && !src.hasAttribute(name)) dst.removeAttribute(name);
  if (src.id) dst.setAttribute("data-k-of", src.id);
  if (src.childNodes.length !== dst.childNodes.length) dst.replaceChildren(...[...src.childNodes].map((c) => c.cloneNode(false)));
  src.childNodes.forEach((c, i) => {
    if (dst.childNodes[i].nodeName !== c.nodeName) dst.replaceChild(c.cloneNode(false), dst.childNodes[i]);
    kTurnSync(c, dst.childNodes[i]);
  });
  if (src.nodeName === "CANVAS" && src.width && src.height) dst.getContext("2d")?.drawImage(src, 0, 0);
}

function kTurnTwin(parent, src) {
  kTurnAlias(src);
  return parent.appendChild(src.cloneNode(false));
}

/* A window of w x h on a full picture, with its top left corner at (x, y) of the picture. */
function kTurnSlice(parent, st, src, x, y, w, h) {
  const win = kTurnEl(parent, `position:absolute;left:0;top:0;width:${w}px;height:${h}px;overflow:hidden`);
  const twin = kTurnTwin(win, src);
  return { win, draw: () => {
    kTurnSync(src, twin);
    Object.assign(twin.style, { position: "absolute", left: `${-x}px`, top: `${-y}px`, width: `${st.W}px`, height: `${st.H}px`, margin: 0, opacity: 1, visibility: "visible", zIndex: "auto", transform: "none", clipPath: "none", filter: "none" });
  } };
}

/* ---------- blur ---------- */

/* An SVG blur of (sx, sy) px. solid: the edges of the frame stay opaque. bloom: the highlights bleed. */
function kTurnBlur(st, key, sx, sy, { solid = true, bloom = 0 } = {}) {
  const s = (st.store[key] ||= { id: `k-turn-f${kTurnId++}` });
  if (!s.svg) s.svg = st.defs("");
  const glow = bloom > 0.01
    ? `<feComponentTransfer in="soft" result="hi"><feFuncR type="linear" slope="3" intercept="-2.1"/><feFuncG type="linear" slope="3" intercept="-2.1"/><feFuncB type="linear" slope="3" intercept="-2.1"/></feComponentTransfer>
       <feGaussianBlur in="hi" stdDeviation="${(14 + sx).toFixed(2)}" result="wide"/><feComponentTransfer in="wide" result="dim"><feFuncA type="linear" slope="${bloom.toFixed(3)}"/></feComponentTransfer>
       <feBlend mode="screen" in="dim" in2="soft"/>`
    : "";
  s.svg.innerHTML = `<filter id="${s.id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${st.W}" height="${st.H}" color-interpolation-filters="sRGB">
    <feGaussianBlur stdDeviation="${sx.toFixed(2)} ${sy.toFixed(2)}"/>${solid ? '<feComponentTransfer><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer>' : ""}<feOffset result="soft"/>${glow}</filter>`;
  if (!solid) s.svg.firstElementChild.setAttribute("x", -st.W), s.svg.firstElementChild.setAttribute("width", 3 * st.W);
  return `url(#${s.id})`;
}

/* The sound of a turn: its own kind, none (cue: false), or the one of the matter it is made of (cue: "paper"). */
function kTurnCue(tl, cue, kind, t, opt) { if (cue) kCue(tl, cue === true ? kind : cue, t, opt); }

/* ---------- kWhip ---------- */

/* WHIP PAN: both pictures on one strip, one move of the camera. The blur follows the true speed, the landing goes a touch
   past and settles. dir: where the pictures travel ("left": b comes from the right). shutter: seconds of exposure.
   Sound: a whoosh at top speed (t + 0.36 d). The pictures' parent is blurred as a whole: keep fixed overlays outside it. */
function kWhip(tl, a, b, t, d = 0.6, { dir = "left", over = 0.022, shutter = 1 / 55, cue = true } = {}) {
  const [vx, vy] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[dir];
  kTurnRun(tl, a, b, t, d, (p, st) => {
    const L = vx ? st.W : st.H, at = (u) => kTurnLand(u, over), f = at(p);
    const speed = (Math.abs(at(p + 0.004) - at(p - 0.004)) / 0.008 / d) * L;
    const past = Math.max(0, f - 1), k = 1 + 2 * past + (past ? 0.002 : 0);
    st.set(a, { transform: `translate(${vx * f * L}px,${vy * f * L}px)` });
    st.set(b, { transform: `translate(${vx * (Math.min(f, 1) - 1) * L - vx}px,${vy * (Math.min(f, 1) - 1) * L - vy}px) scale(${k})` });
    st.set(st.host, { overflow: "hidden" });
    const sigma = (speed * shutter) / Math.sqrt(12) * 1.6;
    if (sigma > 0.6) st.set(st.host, { filter: kTurnBlur(st, "whip", vx ? sigma : 0, vy ? sigma : 0) });
  });
  const hit = t + 0.36 * d;
  kTurnCue(tl, cue, "whoosh", hit, { dur: d, x: vx ? [vx < 0 ? 1 : 0, vx < 0 ? 0 : 1] : null });
  return hit;
}

/* ---------- the world around a travelling element (kMatch, kMorph) ---------- */

/* The two pictures of two elements: the children of their lowest common ancestor. */
function kTurnPlates(x, y) {
  const up = (el) => { const l = []; for (let n = el; n; n = n.parentNode) l.push(n); return l; };
  const ux = up(x), host = ux.find((n) => n.contains(y));
  return [ux[ux.indexOf(host) - 1], up(y)[up(y).indexOf(host) - 1]];
}

/* Everything in a picture that is not on the way to the element. */
function kTurnRest(el, plate) {
  const rest = [];
  for (let n = el; n !== plate; n = n.parentNode) for (const s of n.parentNode.children) if (s !== n && !/^(STYLE|SCRIPT)$/i.test(s.nodeName)) rest.push(s);
  return rest;
}

/* a's things leave from the element, b's ground opens from it, b's things arrive around it. (cx, cy): where it is now. */
function kTurnWorld(st, a, b, elA, elB, p, cx, cy) {
  const W = st.W, H = st.H, S = Math.min(W, H);
  const move = (el, plate, q, order, n, leaving) => {
    for (const [i, { node }] of order.entries()) {
      const r = st.rect(node), o = st.rect(leaving ? elA : elB);
      let dx = r.x + r.w / 2 - (o.x + o.w / 2), dy = r.y + r.h / 2 - (o.y + o.h / 2);
      const m = Math.hypot(dx, dy) || 1;
      dx /= m; dy /= m;
      const u = kTurnSpan(q, (i / n) * 0.45, (i / n) * 0.45 + 0.55);
      /* they are thrown out and shrink to nothing, or spring in from a little outside: no long fade */
      const e = leaving ? u * u * u : 1 - kTurnLand(u, 0.07), away = S * (leaving ? 0.5 : 0.12);
      st.set(node, { translate: `${dx * e * away}px ${dy * e * away}px`, scale: `${Math.max(0, 1 - (leaving ? 1 : 0.35) * e)}`, filter: `opacity(${leaving ? kTurnClamp((1 - u) * 5) : kTurnClamp(u * 16)})` });
    }
  };
  /* measured once per frame, before anything moves */
  const sorted = (el, plate) => {
    const o = st.rect(el);
    return kTurnRest(el, plate).map((node) => { const r = st.rect(node); return { node, far: Math.hypot(r.x + r.w / 2 - o.x - o.w / 2, r.y + r.h / 2 - o.y - o.h / 2) }; }).sort((i, j) => i.far - j.far);
  };
  const left = sorted(elA, a), come = sorted(elB, b);
  move(elA, a, kTurnSpan(p, 0, 0.42), left, left.length || 1, true);
  const g = kTurnGlide(kTurnSpan(p, 0.14, 0.66), 0.55, 0.35), pb = st.rect(b);
  const R = Math.max(...[[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => Math.hypot(x - cx, y - cy)));
  st.set(b, { clipPath: g >= 1 ? "none" : kSpill(1).path(g * (R + 2), cx - pb.x, cy - pb.y) });
  move(elB, b, kTurnSpan(p, 0.56, 1), come, come.length || 1, false);
}

/* ---------- kMatch ---------- */

/* Where an element is, seen as a box: centre, size on screen, rotation, scale. */
function kTurnPose(st, el, plate) {
  const cs = getComputedStyle(el), r = st.rect(el);
  let m = new DOMMatrix();
  for (let n = el; n && n !== plate; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.rotate !== "none") m = new DOMMatrix().rotate(parseFloat(s.rotate)).multiply(m);
    if (s.transform !== "none") m = new DOMMatrix(s.transform).multiply(m);
  }
  const extra = (x, y) => (cs.boxSizing === "border-box" ? 0 : parseFloat(cs[`padding${x}`]) + parseFloat(cs[`padding${y}`]) + parseFloat(cs[`border${x}Width`]) + parseFloat(cs[`border${y}Width`]));
  return { cx: r.x + r.w / 2, cy: r.y + r.h / 2, w: parseFloat(cs.width) + extra("Left", "Right") || el.offsetWidth, h: parseFloat(cs.height) + extra("Top", "Bottom") || el.offsetHeight, rot: (Math.atan2(m.b, m.a) * 180) / Math.PI, k: Math.hypot(m.a, m.b), cs };
}

/* The element's content in a box of its own size, without its box. */
function kTurnInside(parent, el) {
  const c = kTurnTwin(parent, el);
  kTurnSync(el, c);
  const cs = getComputedStyle(el);
  for (const k of ["font", "letterSpacing", "textTransform", "textAlign", "color", "display", "flexDirection", "alignItems", "justifyContent", "placeItems", "placeContent", "gap", "padding", "gridTemplateColumns"]) c.style[k] = cs[k];
  Object.assign(c.style, { position: "absolute", left: "50%", top: "50%", margin: 0, boxSizing: "border-box", width: cs.width, height: cs.height, background: "none", borderColor: "transparent", boxShadow: "none", transform: "none", translate: "-50% -50%", rotate: "none", scale: "1", visibility: "visible" });
  return c;
}

/* MATCH CUT: an element of a travels on an arc, resizing and restyling (radius, colour, border, shadow, turn) into the box of
   an element of b, while the rest of a leaves and b opens and arrives around it. At the end the real elB is there.
   Give boxes (their fill, border and contents travel); contents are copies, style them by their own class or id.
   arc: how far the path bows, as a share of its length (negative: the other side).
   Sound: a whoosh at mid flight; the returned time is the landing (t + 0.86 d). */
function kMatch(tl, elA, elB, t, d = 0.9, { arc = 0.22, cue = true } = {}) {
  const [a, b] = kTurnPlates(elA, elB);
  kTurnRun(tl, a, b, t, d, (p, st) => {
    const A = kTurnPose(st, elA, a), B = kTurnPose(st, elB, b);
    const u = kTurnSpan(p, 0.06, 0.9), m = kTurnGlide(u, 0.42, 0.5), size = kTurnGlide(u, 0.5, 0.42);
    const dx = B.cx - A.cx, dy = B.cy - A.cy, side = dx > 0 ? -1 : 1, bow = 4 * m * (1 - m) * arc * 0.5 * side;
    const cx = A.cx + dx * m - dy * bow, cy = A.cy + dy * m + dx * bow;
    const mix = (x, y, e = size) => x + (y - x) * e;
    const k = mix(A.k, B.k), w = mix(A.w, B.w), h = mix(A.h, B.h);
    kTurnWorld(st, a, b, elA, elB, p, cx, cy);
    st.set(elA, { visibility: "hidden" });
    st.set(elB, { visibility: "hidden" });
    const f = (st.store.fly ||= { el: kTurnEl(st.layer, "position:absolute;left:0;top:0;box-sizing:border-box;border-style:solid") });
    if (!f.a) {
      if (elA.childNodes.length) f.a = kTurnInside(f.el, elA);
      if (elB.childNodes.length) f.b = kTurnInside(f.el, elB);
      f.a ||= true;
    }
    const style = { width: `${w}px`, height: `${h}px`, transform: `translate(${cx - w / 2}px,${cy - h / 2}px) rotate(${mix(A.rot, B.rot, m)}deg) scale(${k})` };
    for (const key of ["backgroundColor", "backgroundImage", "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius", "borderTopWidth", "borderTopColor", "boxShadow"]) style[key] = kTurnMix(A.cs[key], B.cs[key], /Color|Image/.test(key) ? kTurnSine(kTurnSpan(u, 0.42, 0.68)) : size);
    style.borderWidth = style.borderTopWidth; style.borderColor = style.borderTopColor;
    delete style.borderTopWidth; delete style.borderTopColor;
    Object.assign(f.el.style, style);
    const inner = (c, pose, show) => { if (c && c !== true) Object.assign(c.style, { scale: `${Math.min(w / pose.w, h / pose.h)}`, opacity: show }); };
    inner(f.a, A, 1 - kTurnSpan(u, 0.08, 0.36));
    inner(f.b, B, kTurnSpan(u, 0.6, 0.9));
  });
  kTurnCue(tl, cue, "whoosh", t + 0.45 * d, { dur: 0.8 * d });
  return t + 0.86 * d;
}

/* ---------- kDive ---------- */

/* DIVE: the camera flies into a box of a; b is already in there, small, and becomes the frame. The zoom looks like a
   constant speed. into: an element or { x, y, w, h } in frame px. Pull OUT (a shrinks into a box of b): pass an element of
   b, or a box with out: true. The box's shape is kept by cropping b to it. Sound: a whoosh at mid flight. */
function kDive(tl, a, b, t, d = 1.1, { into, out = into.nodeType ? b.contains(into) : false, cue = true } = {}) {
  const [far, near] = out ? [b, a] : [a, b];
  kTurnRun(tl, a, b, t, d, (p, st) => {
    const { W, H } = st, r = into.nodeType ? st.rect(into) : into;
    const radius = into.nodeType ? parseFloat(getComputedStyle(into).borderTopLeftRadius) * (r.w / into.offsetWidth) || 0 : into.r || 0;
    /* b's place in the camera's space: the frame's shape, just covering the box, inside the frame */
    const k = Math.min(0.98, Math.max(r.w / W, r.h / H)), S = 1 / k; // a box as large as the frame still leaves a way in
    const cx = r.x + r.w / 2 - (W * k) / 2, cy = r.y + r.h / 2 - (H * k) / 2, x = kTurnClamp(cx, 0, W - W * k), y = kTurnClamp(cy, 0, H - H * k);
    const u = kTurnGlide(out ? 1 - p : p, 0.3, 0.34), s = kTurnZoom(u, S);
    const fx = (S * x) / (S - 1), fy = (S * y) / (S - 1), view = `translate(${fx * (1 - s)}px,${fy * (1 - s)}px) scale(${s})`;
    /* the window opens from the box's shape to the whole frame as the camera arrives */
    /* b starts centred in the box and slides to where the camera will end */
    const bx = cx + (x - cx) * u, by = cy + (y - cy) * u;
    const shut = 1 - u ** 3, inset = [(r.y - by) / k, (bx + W * k - r.x - r.w) / k, (by + H * k - r.y - r.h) / k, (r.x - bx) / k].map((v) => `${Math.max(0, v) * shut}px`);
    st.set(far, { transformOrigin: "0 0", transform: view, zIndex: 1 });
    st.set(near, {
      transformOrigin: "0 0", zIndex: 2, transform: `${view} translate(${bx}px,${by}px) scale(${k})`,
      clipPath: `inset(${inset.join(" ")} round ${(Math.min(radius, r.w / 2, r.h / 2) / k) * shut}px)`, filter: u < 0.2 ? `opacity(${u * 5})` : "none",
    });
    st.set(st.host, { overflow: "hidden" });
  });
  kTurnCue(tl, cue, "whoosh", t + 0.5 * d, { dur: d });
  return t + 0.5 * d;
}

/* ---------- kStencil ---------- */

/* The silhouette: what goes in the clipPath, its box, and the largest disc inside its ink (where the camera goes through). */
function kTurnShape(st, shape, font) {
  const probe = st.defs("");
  let node, draw;
  if (shape.nodeType || kTurnIsPath(shape)) {
    const paths = shape.nodeType ? (shape.matches("path") ? [shape] : [...shape.querySelectorAll("path")]) : [];
    if (shape.nodeType && !paths.length) throw new Error("kStencil: no <path> in the element given as shape");
    const data = shape.nodeType ? paths.map((n) => n.getAttribute("d")).join(" ") : shape;
    node = kTurnSvg(probe, "", "path");
    node.setAttribute("d", data);
    draw = (g) => g.fill(new Path2D(data));
  } else {
    node = kTurnSvg(probe, "", "text");
    node.textContent = shape;
    node.setAttribute("style", `font:${font};white-space:pre`);
    draw = (g) => { g.font = font; g.fillText(shape, 0, 0); };
  }
  const bb = node.getBBox(), res = 480 / Math.max(bb.width, bb.height), w = Math.ceil(bb.width * res) + 4, h = Math.ceil(bb.height * res) + 4;
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d");
  g.setTransform(res, 0, 0, res, 2 - bb.x * res, 2 - bb.y * res);
  draw(g);
  const field = kDistance(kCoverage(c), w, h);
  /* the deepest point, preferring the middle of the shape among the deep ones */
  const cx = w / 2, cy = h / 2, deep = -field.reduce((m, v) => Math.min(m, v), 0);
  let best = 0, score = Infinity;
  field.forEach((v, i) => { if (-v > deep * 0.8) { const s = Math.hypot((i % w) - cx, ((i / w) | 0) - cy); if (s < score) { score = s; best = i; } } });
  probe.innerHTML = "";
  return { node, bb, ix: bb.x + ((best % w) + 0.5 - 2) / res, iy: bb.y + (((best / w) | 0) + 0.5 - 2) / res, r: -field[best] / res };
}

/* STENCIL: b is seen through a silhouette that grows from a point, holds as a window, then the camera goes through it and b
   has the frame. shape: a word or letter (drawn in `font`, a CSS font shorthand at any size), SVG path data, or an SVG
   element (its paths: a brand's mark). from: [0..1, 0..1] where it appears. size: the window, as a share of the frame.
   hold: [start, end] of the window, as shares of d. Sound: an impact as it goes through (t + hold[1] d). */
function kStencil(tl, a, b, t, d = 1.6, { shape, from = [0.5, 0.5], size = 0.7, font = "900 200px sans-serif", hold = [0.26, 0.56], cue = true } = {}) {
  kTurnRun(tl, a, b, t, d, (p, st) => {
    const { W, H } = st;
    if (!st.store.shape) {
      const s = kTurnShape(st, shape, font), id = `k-turn-c${kTurnId++}`;
      const defs = st.defs(`<clipPath id="${id}" clipPathUnits="userSpaceOnUse"></clipPath>`);
      defs.firstChild.appendChild(s.node);
      st.store.shape = { ...s, id };
    }
    const { node, bb, ix, iy, r, id } = st.store.shape;
    const fit = Math.min((W * size) / bb.width, (H * size) / bb.height);
    const open = kTurnLand(kTurnSpan(p, 0, hold[0]), 0.08, 0.62), z = kTurnSpan(p, hold[1], 1);
    const go = kTurnGlide(z, 0.55, 0.2), aim = kTurnSine(Math.min(1, z * 1.6));
    const end = (Math.hypot(W, H) / 2 / r) * 1.06;
    const k = fit * open * (1 + 0.06 * kTurnSpan(p, hold[0], hold[1])) * kTurnZoom(go, Math.max(1, end / (fit * 1.06)));
    const px = bb.x + bb.width / 2 + (ix - bb.x - bb.width / 2) * aim, py = bb.y + bb.height / 2 + (iy - bb.y - bb.height / 2) * aim;
    const sx = W * (from[0] + (0.5 - from[0]) * aim), sy = H * (from[1] + (0.5 - from[1]) * aim);
    node.setAttribute("transform", `translate(${sx} ${sy}) scale(${Math.max(k, 1e-4)}) translate(${-px} ${-py})`);
    st.set(b, { clipPath: `url(#${id})` });
    st.set(a, { transform: `scale(${1 + 0.12 * kTurnSpan(p, 0, 1) ** 2})`, filter: `brightness(${1 - 0.45 * kTurnSpan(p, 0, hold[0])})` });
    st.set(st.host, { overflow: "hidden" });
  });
  const hit = t + hold[1] * d;
  kTurnCue(tl, cue, "impact", hit, { gain: 0.6 });
  return hit;
}

/* ---------- kFold ---------- */

/* FOLD: a folds away like a leaflet, in n panels, in perspective, each panel taking the light its own way; b was behind.
   axis: "x" panels side by side, folding to the left; "y" one above the other, folding to the top.
   Uses copies of a (no <video> or WebGL inside). Sound: a whoosh as the folds are fastest (t + 0.45 d). */
function kFold(tl, a, b, t, d = 1.1, { axis = "x", n = 4, cue = true } = {}) {
  kTurnRun(tl, a, b, t, d, (p, st) => {
    const { W, H } = st, x = axis === "x", L = x ? W : H, w = L / n;
    const s = (st.store.fold ||= (() => {
      st.layer.style.perspective = `${1.7 * Math.max(W, H)}px`;
      const shadow = kTurnEl(st.layer, `position:absolute;${x ? "top:0;height:100%;width:220px" : "left:0;width:100%;height:220px"};background:linear-gradient(${x ? 90 : 180}deg,rgba(0,0,0,.5),rgba(0,0,0,0))`);
      const panels = Array.from({ length: n }, (_, i) => {
        const slice = kTurnSlice(st.layer, st, a, x ? Math.round(i * w) : 0, x ? 0 : Math.round(i * w), x ? Math.ceil(w) + 1 : W, x ? H : Math.ceil(w) + 1);
        slice.win.style.transformOrigin = "0 0";
        slice.shade = kTurnEl(slice.win, "position:absolute;inset:0");
        slice.win.appendChild(slice.shade);
        return slice;
      });
      return { shadow, panels };
    })());
    const th = kTurnGlide(kTurnSpan(p, 0, 0.9), 0.45, 0.3) * 1.52, c = Math.cos(th), sin = Math.sin(th);
    const slide = kTurnSpan(p, 0.62, 1) ** 2 * (n * w * Math.cos(1.45) + 0.14 * L);
    s.panels.forEach((q, i) => {
      q.draw();
      q.win.appendChild(q.shade);
      const odd = i % 2, at = i * w * c - slide, z = odd ? -w * sin : 0, turn = ((odd ? -th : th) * 180) / Math.PI;
      q.win.style.transform = x ? `translate3d(${at}px,0,${z}px) rotateY(${turn}deg)` : `translate3d(0,${at}px,${z}px) rotateX(${-turn}deg)`;
      const deg = x ? 90 : 180;
      q.shade.style.background = odd
        ? `linear-gradient(${deg}deg,rgba(0,0,0,${0.3 * sin}),rgba(255,255,255,${0.2 * sin}))`
        : `linear-gradient(${deg}deg,rgba(0,0,0,${0.34 * sin}),rgba(0,0,0,${0.66 * sin}))`;
    });
    const edge = Math.max(0, n * w * c - slide) - 2;
    Object.assign(s.shadow.style, { [x ? "left" : "top"]: `${edge}px`, opacity: kTurnClamp(sin * 2) * (1 - kTurnSpan(p, 0.85, 1)) });
    st.set(a, { opacity: 0 });
    st.set(b, { transform: `scale(${1 + 0.09 * (1 - kTurnOut(p))})`, filter: `brightness(${0.62 + 0.38 * kTurnSine(p)})` });
    st.set(st.layer, { overflow: "hidden" });
    st.set(st.host, { overflow: "hidden" });
  });
  const hit = t + 0.45 * d;
  kTurnCue(tl, cue, "whoosh", hit, { dur: 0.8 * d });
  return hit;
}

/* ---------- kFlaps ---------- */

/* FLAPS: a wall of tiles that turn over in a wave from a point: a on the face, b on the back, with their thickness and light.
   Cells that have not started, or are done, show the real pictures (live, no seams). from: [0..1, 0..1] where the wave
   starts. thick: px. Uses copies (no <video> or WebGL inside). Sound: a rattle over the wave (cue "type" from t). */
function kFlaps(tl, a, b, t, d = 1.4, { cols, rows, from = [0, 0], thick = 22, edge = "#34343f", cue = true } = {}) {
  kTurnRun(tl, a, b, t, d, (p, st) => {
    const { W, H } = st, nx = cols || Math.round(W / 240), ny = rows || Math.round(H / 216);
    const s = (st.store.wall ||= (() => {
      st.layer.style.perspective = "2400px";
      return { order: kTurnOrder(nx, ny, from, W / H), tiles: [], back: kTurnSvg(st.layer, "position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible"), holes: null };
    })());
    s.holes ||= kTurnSvg(s.back, "", "path");
    let done = "", holes = "";
    s.order.forEach((o, i) => {
      const c = i % nx, r = (i / nx) | 0, x = Math.round((c * W) / nx), y = Math.round((r * H) / ny), w = Math.round(((c + 1) * W) / nx) - x, h = Math.round(((r + 1) * H) / ny) - y;
      const u = kTurnSpan(p, o * 0.56, o * 0.56 + 0.44), cell = `M${x} ${y}h${w}v${h}h${-w}z`;
      const turn = 180 * kTurnLand(u, 0, 0.76), lift = Math.sin(Math.PI * Math.min(1, u / 0.76));
      /* under a tile: a while it is nearly flat, the dark of the wall while it stands, b once it is nearly round, so
         that the slivers around a flat tile show the same picture as the tile */
      if (turn > 150 || u >= 0.76) done += cell;
      else if (turn > 30) holes += cell;
      let q = s.tiles[i];
      if (u <= 0 || u >= 0.76) { if (q) q.box.style.display = "none"; return; }
      if (!q) {
        const box = kTurnEl(st.layer, `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform-style:preserve-3d`);
        const face = (src) => {
          const slice = kTurnSlice(box, st, src, x, y, w, h);
          slice.win.style.backfaceVisibility = "hidden";
          slice.light = kTurnEl(slice.win, "position:absolute;inset:0");
          return slice;
        };
        const faces = [face(a), face(b)];
        const sides = [90, -90].map(() => kTurnEl(box, `position:absolute;top:0;height:${h}px;background:${edge};backface-visibility:hidden`));
        q = s.tiles[i] = { box, faces, sides };
      }
      /* the thickness comes with the turn: a tile at rest is flat, so no edge shows between tiles */
      const th = thick * kTurnClamp(Math.sin((turn * Math.PI) / 180) * 1.5);
      q.box.style.display = "";
      q.box.style.zIndex = 1 + Math.round(lift * 10);
      q.box.style.transform = `translateZ(${lift * w * 0.5 - th / 2}px) rotateY(${turn}deg)`;
      q.sides.forEach((side, j) => Object.assign(side.style, { left: `${(w - th) / 2}px`, width: `${th}px`, transform: `rotateY(${j ? -90 : 90}deg) translateZ(${w / 2}px)` }));
      q.faces.forEach((f, j) => {
        f.draw();
        f.win.appendChild(f.light);
        f.win.style.transform = `rotateY(${j * 180}deg) translateZ(${th / 2}px)`;
        const lit = Math.max(0, Math.sin((turn * Math.PI) / 180));
        f.light.style.background = j ? `rgba(255,255,255,${0.22 * lit})` : `rgba(0,0,0,${0.5 * lit})`;
      });
    });
    s.holes.setAttribute("d", holes);
    s.holes.setAttribute("fill", edge);
    st.set(b, { clipPath: `path("${done || "M0 0z"}")` });
    st.set(st.host, { overflow: "hidden" });
  });
  kTurnCue(tl, cue, "type", t + 0.05, { dur: d * 0.85 });
  return t;
}

/* ---------- kPeel ---------- */

/* The part of a polygon where nx x + ny y - c is >= 0 (keep = 1) or <= 0 (keep = -1). */
function kTurnCut(poly, nx, ny, c, keep) {
  const out = [], s = ([x, y]) => keep * (nx * x + ny * y - c);
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], u = s(p), v = s(q);
    if (u >= 0) out.push(p);
    if (u * v < 0) out.push([p[0] + ((q[0] - p[0]) * u) / (u - v), p[1] + ((q[1] - p[1]) * u) / (u - v)]);
  });
  return out;
}

/* PEEL: a is a sheet that lifts from a corner and comes off, with a curl, its back side, and the shadow it drops on b.
   corner: "br", "bl", "tr", "tl". back: the paper's back. curl: radius of the roll in px (0.07 of the diagonal by default).
   Sound: a whoosh as the sheet is pulled (t + 0.45 d). */
function kPeel(tl, a, b, t, d = 1.1, { corner = "br", back = "#f1ede4", curl, cue = true } = {}) {
  const sx = corner[1] === "r" ? 1 : -1, sy = corner[0] === "b" ? 1 : -1;
  kTurnRun(tl, a, b, t, d, (p, st) => {
    const { W, H } = st, u = kTurnGlide(p, 0.45, 0.2), diag = Math.hypot(W, H);
    const len = Math.hypot(1, 0.62 + 0.3 * u), nx = sx / len, ny = (sy * (0.62 + 0.3 * u)) / len;
    const r = (curl || 0.07 * diag) * (0.25 + 0.75 * kTurnSpan(u, 0, 0.3));
    const rect = [[0, 0], [W, 0], [W, H], [0, H]], along = rect.map(([x, y]) => nx * x + ny * y);
    const hi = Math.max(...along), lo = Math.min(...along), c = hi - u * (hi - lo + Math.PI * r * 0.6);
    const map = (poly) => poly.flatMap((q, i) => {
      const e = poly[(i + 1) % poly.length];
      return Array.from({ length: 40 }, (_, j) => {
        const x = q[0] + ((e[0] - q[0]) * j) / 40, y = q[1] + ((e[1] - q[1]) * j) / 40, s = nx * x + ny * y - c, m = kTurnBend(s, r) - s;
        return [x + nx * m, y + ny * m];
      });
    });
    const d2 = (poly) => (poly.length ? `M${poly.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z` : "M0 0Z");
    const s = (st.store.peel ||= (() => {
      const svg = kTurnSvg(st.layer, "position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden");
      const id = `k-turn-g${kTurnId++}`;
      svg.innerHTML = `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse"></linearGradient></defs><path fill="rgba(0,0,0,.42)" style="filter:blur(34px)"/><path fill="${back}"/><path fill="url(#${id})"/>`;
      return { grad: svg.querySelector("linearGradient"), paths: svg.querySelectorAll("path") };
    })());
    const stays = kTurnCut(rect, nx, ny, c + r, -1), flap = map(kTurnCut(rect, nx, ny, c + (Math.PI * r) / 2, 1));
    const lift = 26 + 0.06 * diag * Math.sin(Math.PI * u);
    s.paths[0].setAttribute("d", d2(flap.map(([x, y]) => [x - nx * lift * 0.5, y - ny * lift * 0.5 + lift * 0.45])));
    s.paths[1].setAttribute("d", d2(flap));
    s.paths[2].setAttribute("d", d2(flap));
    const at = (k) => ({ x: nx * (c + k), y: ny * (c + k) });
    const g0 = at(r), g1 = at(-2.4 * r);
    for (const [key, val] of [["x1", g0.x], ["y1", g0.y], ["x2", g1.x], ["y2", g1.y]]) s.grad.setAttribute(key, val);
    s.grad.innerHTML = [[0, "#000", 0.42], [0.09, "#000", 0.12], [0.2, "#fff", 0.75], [0.34, "#fff", 0], [0.42, "#000", 0.14], [0.6, "#000", 0.02], [1, "#000", 0.14]]
      .map(([o, col, op]) => `<stop offset="${o}" stop-color="${col}" stop-opacity="${op}"/>`).join("");
    st.set(a, { zIndex: 2, clipPath: `path("${d2(stays)}")` });
    st.set(b, { zIndex: 1, filter: `brightness(${0.72 + 0.28 * kTurnSine(p)})` });
    st.set(st.layer, { overflow: "hidden" });
  });
  const hit = t + 0.45 * d;
  kTurnCue(tl, cue, "whoosh", hit, { gain: 0.8, dur: 0.8 * d });
  return hit;
}

/* ---------- kKnock ---------- */

/* KNOCK: b arrives as a heavy body and hits a: a squashes and is thrown out, b takes its place, shakes, fills the frame.
   dir: where b travels ("left": it comes from the right). ground: the floor seen around the two cards.
   Sound: an impact at the contact, which is the returned time (t + 0.44 d). */
function kKnock(tl, a, b, t, d = 0.9, { dir = "left", ground = "#0d0d0f", cue = true } = {}) {
  const [vx, vy] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[dir], TC = 0.44;
  kTurnRun(tl, a, b, t, d, (p, st) => {
    const { W, H } = st, L = vx ? W : H, s0 = 0.64, since = (p - TC) * d;
    const room = kTurnGlide(kTurnSpan(p, 0, TC * 0.75), 0.4, 0.5);
    const ring = since > 0 ? Math.exp(-since / 0.07) * Math.cos(since * 42) : 0;
    const shake = since > 0 ? Math.exp(-since / 0.09) * Math.sin(since * 75) * L * 0.012 : 0;
    const squash = (k) => (vx ? `scale(${1 - k},${1 + k * 0.6})` : `scale(${1 + k * 0.6},${1 - k})`);
    /* b's centre, along the way it travels, from the middle of the frame */
    const q2 = kTurnSpan(p, TC, 0.76), ride = 1 - (1 - q2) ** 3;
    const bx = p < TC ? -L * (s0 + (1.2 - s0) * (1 - (p / TC) ** 1.8)) : -L * s0 * (1 - ride) + L * 0.018 * Math.sin(Math.PI * kTurnSpan(p, 0.66, 0.86));
    const sa = 1 - (1 - s0) * room, ax = since > 0 ? L * (s0 * ride + 0.8 * kTurnSpan(p, TC, 0.8) ** 2.6) : 0;
    const grow = kTurnGlide(kTurnSpan(p, 0.72, 1), 0.45, 0.4), sb = s0 + (1 - s0) * grow;
    const place = (along, across) => (vx ? `translate(${vx * along}px,${across}px)` : `translate(${across}px,${vy * along}px)`);
    const spin = 16 * kTurnSpan(p, TC, 0.85) * (vx || vy);
    /* a squash keeps the two edges that touch in contact */
    const flat = since > 0 ? 0.16 * Math.exp(-since / 0.08) : 0, wob = 0.11 * ring * (1 - grow);
    st.set(a, { transform: `${place(ax - (L * sa * flat) / 2 + shake, shake * 0.6)} rotate(${spin}deg) scale(${sa}) ${squash(flat)}`, borderRadius: `${48 * room}px`, overflow: "hidden", zIndex: 1, filter: `brightness(${1 - 0.25 * kTurnSpan(p, TC, 0.7)})` });
    st.set(b, { transform: `${place(bx + (L * sb * wob) / 2 + shake, -shake * 0.6)} scale(${sb}) ${squash(wob)}`, borderRadius: `${48 * (1 - grow)}px`, overflow: "hidden", boxShadow: `0 40px 90px rgba(0,0,0,${0.5 * (1 - grow)})`, zIndex: 2 });
    st.set(st.layer, { zIndex: 0, background: ground });
    st.set(st.host, { overflow: "hidden" });
  });
  const hit = t + TC * d;
  kTurnCue(tl, cue, "impact", hit);
  return hit;
}

/* ---------- kMorph ---------- */

/* How much the CSS transforms between an element and the host enlarge it: a push-in counts, the font size does not know. */
function kTurnScale(el, host) {
  let x = 1, y = 1;
  for (let n = el; n && n !== host; n = n.parentElement) {
    const cs = getComputedStyle(n), m = new DOMMatrix(cs.transform === "none" ? "" : cs.transform), [sx, sy = sx] = cs.scale === "none" ? [1] : cs.scale.split(" ").map(Number);
    x *= Math.hypot(m.a, m.b) * sx; y *= Math.hypot(m.c, m.d) * sy;
  }
  return [x || 1e-4, y || 1e-4];
}

/* Any CSS colour as [r, g, b, a], 0..255 and 0..1. */
function kTurnColor(css) {
  const g = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  g.fillStyle = css;
  g.fillRect(0, 0, 1, 1);
  const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data;
  return [r, gr, b, a / 255];
}

/* An SVG shape as a canvas path, in its own units. */
function kTurnPath(n) {
  const path = new Path2D(n.getAttribute("d") || ""), v = (k) => n[k].baseVal.value, tag = n.tagName;
  if (tag === "circle") path.arc(v("cx"), v("cy"), v("r"), 0, 2 * Math.PI);
  if (tag === "ellipse") path.ellipse(v("cx"), v("cy"), v("rx"), v("ry"), 0, 0, 2 * Math.PI);
  if (tag === "rect") path.roundRect(v("x"), v("y"), v("width"), v("height"), v("rx") || v("ry"));
  if (tag === "line") { path.moveTo(v("x1"), v("y1")); path.lineTo(v("x2"), v("y2")); }
  if (n.points) { [...n.points].forEach((q) => path.lineTo(q.x, q.y)); if (tag === "polygon") path.closePath(); }
  return path;
}

/* What an element shows now, in parts: one per letter of its text, or one for its SVG shapes or its box. box: where the ink
   is, in the host's pixels. color. id, w, h, draw(ctx): the same ink before any transform, its corner at 0, 0. */
function kTurnInk(st, el) {
  const plain = (color) => { if (/url\(|gradient/.test(color)) throw new Error(`kMorph: one plain colour, not ${color}`); return kTurnColor(color); };
  if (el.textContent.trim() && !el.matches("svg,svg *")) {
    const parts = [], walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange(), g = document.createElement("canvas").getContext("2d");
    for (let node; (node = walker.nextNode()); ) {
      const s = getComputedStyle(node.parentNode), [sx, sy] = kTurnScale(node.parentNode, st.host), color = plain(s.backgroundClip === "text" ? s.backgroundImage : s.webkitTextFillColor);
      const font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`, cased = { uppercase: "toUpperCase", lowercase: "toLowerCase" }[s.textTransform] || "toString";
      const stretch = { "50%": "ultra-condensed", "62.5%": "extra-condensed", "75%": "condensed", "87.5%": "semi-condensed", "112.5%": "semi-expanded", "125%": "expanded" }[s.fontStretch] || "normal";
      for (let i = 0, raw; i < node.length; i += raw.length) {
        raw = String.fromCodePoint(node.data.codePointAt(i));
        if (!raw.trim()) continue;
        range.setStart(node, i);
        range.setEnd(node, i + raw.length);
        g.font = font;
        g.fontStretch = stretch;
        const ch = raw[cased](), r = st.rect(range), m = g.measureText(ch), left = m.actualBoundingBoxLeft, up = m.actualBoundingBoxAscent, w = left + m.actualBoundingBoxRight, h = up + m.actualBoundingBoxDescent;
        const base = (r.h / sy - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
        parts.push({
          id: `${ch}|${font}|${stretch}`, w, h, color, zoom: Math.max(sx, sy),
          box: { x: r.x - left * sx, y: r.y + (base - up) * sy, w: w * sx, h: h * sy },
          draw: (c) => { c.font = font; c.fontStretch = stretch; c.fillText(ch, left, up); },
        });
      }
    }
    return parts;
  }
  const svg = el.matches("svg,svg *"), cs = getComputedStyle(el), box = st.rect(el), [sx, sy] = kTurnScale(el.ownerSVGElement || el, st.host), w = box.w / sx, h = box.h / sy, zoom = Math.max(sx, sy);
  if (!svg) {
    const round = Math.min(parseFloat(cs.borderTopLeftRadius) * (cs.borderTopLeftRadius.endsWith("%") ? w / 100 : 1), w / 2, h / 2), empty = kTurnColor(cs.backgroundColor)[3] === 0 && cs.backgroundImage !== "none";
    return [{ id: `box|${[w, h, round].map((v) => v.toFixed(2))}`, w, h, box, zoom, color: plain(empty ? cs.backgroundImage : cs.backgroundColor), draw: (c) => { c.beginPath(); c.roundRect(0, 0, w, h, round); c.fill(); } }];
  }
  const kinds = "path,circle,ellipse,rect,line,polyline,polygon";
  const shapes = (el.matches(kinds) ? [el] : [...el.querySelectorAll(kinds)]).filter((n) => !n.closest("defs,clipPath,mask,symbol")).map((n) => {
    const s = getComputedStyle(n), m = n.getScreenCTM(), f = (v, k) => +((v * st.k) / k).toFixed(3);
    return {
      s, path: kTurnPath(n), fill: s.fill !== "none", line: s.stroke !== "none" && parseFloat(s.strokeWidth) > 0, say: n.outerHTML,
      at: [f(m.a, sx), f(m.b, sy), f(m.c, sx), f(m.d, sy), +(((m.e - st.left) * st.k - box.x) / sx).toFixed(2), +(((m.f - st.top) * st.k - box.y) / sy).toFixed(2)],
    };
  }).filter((q) => q.fill || q.line);
  if (!shapes.length) throw new Error("kMorph: this SVG shows no shape with a fill or a stroke");
  return [{
    id: shapes.map((q) => `${q.say}|${q.at}|${q.s.strokeWidth}|${q.fill}|${q.line}`).join(), w, h, box, zoom, color: plain(shapes[0].fill ? shapes[0].s.fill : shapes[0].s.stroke),
    draw: (c) => shapes.forEach(({ s, path, fill, line, at }) => {
      c.save();
      c.transform(...at);
      Object.assign(c, { lineWidth: parseFloat(s.strokeWidth), lineCap: s.strokeLinecap, lineJoin: s.strokeLinejoin });
      if (fill) c.fill(path, s.fillRule);
      if (line) c.stroke(path);
      c.restore();
    }),
  }];
}

/* The distance field of a part before any transform, with room around it; one per letter, whatever moves later. */
function kTurnGlyph({ w, h, draw }, fine) {
  const pad = Math.ceil(Math.max(24, h * 0.2)), c = Object.assign(document.createElement("canvas"), { width: Math.ceil((w + 2 * pad) * fine) + 1, height: Math.ceil((h + 2 * pad) * fine) + 1 });
  const g = c.getContext("2d", { willReadFrequently: true });
  g.setTransform(fine, 0, 0, fine, pad * fine, pad * fine);
  draw(g);
  return { w: c.width, h: c.height, inkW: w, inkH: h, pad, fine, field: kDistance(kCoverage(c), c.width, c.height).map((v) => v / fine) };
}

/* MORPH: a word or a flat shape becomes another by its outline, letter into letter, left to right: distance fields, the
   shapes in between redrawn sharp at every frame, colour blended, each travelling from its place to the next. Real elements
   at both ends, which may move or grow meanwhile. Call it after document.fonts.ready. When the two sit in two pictures, b opens
   around the word and the rest changes as in kMatch. Plain colours, without rotation; an SVG counts as one shape, fills and
   strokes, in the colour of its first; words of close length read best. swell: how much the middle
   thickens (share of the height). Sound: a pop when the new shape is there (t + 0.8 d). */
function kMorph(tl, elA, elB, t, d = 0.9, { swell = 0.008, cue = true } = {}) {
  const [a, b] = kTurnPlates(elA, elB);
  [elA, elB].forEach((el) => kTurnInk(kTurnFrame(a.parentNode), el)); // what cannot be drawn is said now, not in the middle of the film
  kTurnRun(tl, a, b, t, d, (p, st) => {
    const A = kTurnInk(st, elA), B = kTurnInk(st, elB), n = Math.max(A.length, B.length), lag = 0.46 / Math.max(1, n - 1), fields = (st.store.fields ||= new Map());
    const field = (part) => {
      const fine = part.zoom > 1.25 ? Math.ceil(part.zoom) : 1, id = `${fine}|${part.id}`; // sharp under a close-up too
      if (!fields.has(id)) fields.set(id, kTurnGlyph(part, fine));
      return { ...fields.get(id), box: part.box, color: part.color };
    };
    const pairs = Array.from({ length: n }, (_, i) => [field(A[Math.floor((i * A.length) / n)]), field(B[Math.floor((i * B.length) / n)])]);
    const now = pairs.map(([A, B], i) => {
      const e = kTurnGlide(kTurnSpan(p, 0.06 + i * lag, 0.42 + i * lag), 0.4, 0.4), mix = (u, v) => u + (v - u) * e;
      return { A, B, e, pad: Math.round(mix(A.pad, B.pad)), box: { x: mix(A.box.x, B.box.x), y: mix(A.box.y, B.box.y), w: mix(A.box.w, B.box.w), h: mix(A.box.h, B.box.h) } };
    });
    const ox = Math.floor(Math.min(...now.map((q) => q.box.x - q.pad))), oy = Math.floor(Math.min(...now.map((q) => q.box.y - q.pad)));
    const W = Math.ceil(Math.max(...now.map((q) => q.box.x + q.box.w + q.pad))) - ox + 1, H = Math.ceil(Math.max(...now.map((q) => q.box.y + q.box.h + q.pad))) - oy + 1;
    if (a !== elA) kTurnWorld(st, a, b, elA, elB, p, ox + W / 2, oy + H / 2);
    st.set(elA, { visibility: "hidden" });
    st.set(elB, { visibility: "hidden" });
    const canvas = (st.store.canvas ||= kTurnEl(st.layer, "position:absolute", "canvas"));
    Object.assign(canvas, { width: W, height: H });
    Object.assign(canvas.style, { left: `${ox}px`, top: `${oy}px`, width: `${W}px`, height: `${H}px` });
    const g = canvas.getContext("2d"), img = g.createImageData(W, H);
    for (const { A, B, e, pad, box } of now) {
      const x0 = Math.floor(box.x - pad) - ox, y0 = Math.floor(box.y - pad) - oy, w = Math.ceil(box.w + 2 * pad) + 1, h = Math.ceil(box.h + 2 * pad) + 1;
      const sample = (F) => {
        const kx = F.inkW / box.w, ky = F.inkH / box.h, du = kx * F.fine, dv = ky * F.fine, scale = 1 / Math.sqrt(kx * ky);
        const u0 = (ox + x0 + 0.5 - box.x) * du + F.pad * F.fine - 0.5, v0 = (oy + y0 + 0.5 - box.y) * dv + F.pad * F.fine - 0.5;
        return (i, j) => {
          const u = u0 + i * du, v = v0 + j * dv, cu = kTurnClamp(u, 0, F.w - 1.001), cv = kTurnClamp(v, 0, F.h - 1.001), m = cu | 0, n = cv | 0, fu = cu - m, fv = cv - n, q = n * F.w + m;
          const top = F.field[q] + (F.field[q + 1] - F.field[q]) * fu, low = F.field[q + F.w] + (F.field[q + F.w + 1] - F.field[q + F.w]) * fu;
          return (top + (low - top) * fv + Math.hypot(u - cu, v - cv) / F.fine) * scale;
        };
      };
      const da = sample(A), db = sample(B), bulge = swell * box.h, [r, gr, bl, al] = A.color.map((v, i) => v + (B.color[i] - v) * e);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const cover = 255 * al * kTurnBlend(da(i, j), db(i, j), e, bulge), q = ((y0 + j) * W + x0 + i) * 4;
        if (cover > img.data[q + 3]) { img.data[q] = r; img.data[q + 1] = gr; img.data[q + 2] = bl; img.data[q + 3] = cover; }
      }
    }
    g.putImageData(img, 0, 0);
  });
  const hit = t + 0.8 * d;
  kTurnCue(tl, cue, "pop", hit);
  return hit;
}

/* ---------- kFocus ---------- */

/* RACK FOCUS: the lens leaves `near` for `far`, behind it: near softens, swells and drifts out past the lens (dir: the side
   it leaves by), far breathes and comes sharp, the highlights bloom. No crossfade.
   Sound: a pop as far comes into focus (t + 0.82 d). */
function kFocus(tl, near, far, t, d = 1.2, { dir = "left", blur = 34, bloom = 0.8, cue = true } = {}) {
  const [vx, vy] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[dir];
  kTurnRun(tl, near, far, t, d, (p, st) => {
    const { W, H } = st;
    const lose = kTurnSine(kTurnSpan(p, 0, 0.4)), leave = kTurnGlide(kTurnSpan(p, 0.18, 0.84), 0.55, 0.25), find = kTurnSine(kTurnSpan(p, 0.34, 0.88));
    const sn = blur * lose, sf = blur * 0.8 * (1 - find), glow = bloom * Math.sin(Math.PI * p);
    const breathe = 1 + 0.07 * (1 - kTurnGlide(kTurnSpan(p, 0.2, 1), 0.3, 0.6));
    const grow = 1 + Math.max(0.16 * kTurnSine(kTurnSpan(p, 0, 0.8)), (sn * 4.6) / H);
    /* all the way out, its scaled size and soft edge included */
    st.set(near, {
      zIndex: 2, transform: `translate(${vx * leave * ((W * (1 + grow)) / 2 + 4 * blur)}px,${vy * leave * ((H * (1 + grow)) / 2 + 4 * blur)}px) scale(${grow})`,
      filter: sn > 0.3 ? `${kTurnBlur(st, "near", sn, sn, { solid: false, bloom: glow })}` : "none",
    });
    st.set(far, { zIndex: 1, transform: `scale(${breathe})`, filter: sf > 0.3 ? kTurnBlur(st, "far", sf, sf, { bloom: glow }) : "none" });
    st.set(st.host, { overflow: "hidden" });
  });
  const hit = t + 0.82 * d;
  kTurnCue(tl, cue, "pop", hit);
  return hit;
}
