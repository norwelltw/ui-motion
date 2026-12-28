/* voice.js - words on screen when they are said. Load after GSAP and kit/motion.js, with the file scripts/voice.mjs wrote:
     <script src="voice/words.js"></script><script src="assets/kit/voice.js"></script>
   Read references/voice.md first. Times come out in film time; the sound itself is placed by scripts/sound.mjs. */

const kBare = w => w.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");

/* The voice of the film: when things are said, in film time.
     const v = kVoice();
     v.at("orange")          when the word starts; v.at("the window", 2): the second time these words are said
     v.till("orange")        when it ends
     v.line(0)               { text, start, end } of a caption line; v.lines, v.words: all of them
     v.start, v.end          the first word and the end of the last
   A word that is not said is an error, with what is said: a cue never lands on nothing. */
function kVoice(data = window.kWords) {
  if (!data) throw new Error("kVoice: load voice/words.js first (node scripts/voice.mjs <project> …)");
  const film = w => ({ ...w, start: w.start + data.at, end: w.end + data.at });
  const words = data.words.map(film), lines = data.lines.map(film), said = words.map(w => kBare(w.text));
  const find = (text, n = 1, from = 0) => {
    const want = text.split(/\s+/).map(kBare).filter(Boolean);
    for (let i = from, k = 0; i + want.length <= said.length; i++) if (want.every((w, j) => w === said[i + j]) && ++k === n) return [i, i + want.length - 1];
    throw new Error(`kVoice: "${text}" is not said${n > 1 ? ` ${n} times` : ""}; what is: ${words.map(w => w.text).join(" ")}`);
  };
  return { words, lines, start: words[0].start, end: words[words.length - 1].end, find,
    at: (text, n) => words[find(text, n)[0]].start, till: (text, n) => words[find(text, n)[1]].end,
    line: i => lines[i < 0 ? lines.length + i : i] };
}

/* The words of an element, each in a span, nested <em>/<b> kept. */
function kWordSpans(el) {
  if (el.__words) return el.__words;
  const out = [];
  const walk = n => [...n.childNodes].forEach(c => {
    if (c.nodeType === 1) return walk(c);
    if (c.nodeType !== 3) return;
    const f = document.createDocumentFragment();
    c.textContent.split(/(\s+)/).forEach(tok => {
      if (!tok) return;
      if (/^\s+$/.test(tok)) { f.appendChild(document.createTextNode(tok)); return; }
      const s = document.createElement("span"); s.style.display = "inline-block"; s.textContent = tok; f.appendChild(s); out.push(s);
    });
    c.replaceWith(f);
  });
  walk(el);
  return el.__words = out;
}

/* Which said word each word on screen is: as many as possible, in order, as close together as possible, the first time they are
   said. -1: not said. */
function kSaid(shown, said, from = 0) {
  const best = shown.map(() => new Map()); let top = null;
  shown.forEach((w, i) => said.forEach((v, j) => {
    if (j < from || v !== w) return;
    let score = 1, prev = null;
    for (let a = 0; a < i; a++) for (const [b, x] of best[a]) if (b < j && x.score + 1 - Math.min(20, j - b - 1) * 0.02 > score + 1e-9) { score = x.score + 1 - Math.min(20, j - b - 1) * 0.02; prev = [a, b]; }
    best[i].set(j, { score, prev });
    if (!top || score > top.score + 1e-9) top = { score, at: [i, j] };
  }));
  const out = shown.map(() => -1);
  for (let at = top && top.at; at; at = best[at[0]].get(at[1]).prev) out[at[0]] = at[1];
  return out;
}

/* The text of an element said by the voice: each word comes (by: "show") or lights up from `dim` (by: "light") on the word spoken.
   The text on screen may be shorter than what is said ("400,000 homes"): a word that is not said comes with the one before it.
   from: the time, or the words, after which to look, when a word is said twice. lead: how much before the sound the picture is
   there (0.06 s: what the eye reads first, the ear confirms). move(tl, span, t): your own entrance for a word, instead of the rise.
   Returns the time the last word is said. */
function kSay(tl, el, { by = "show", from = 0, voice = kVoice(), lead = 0.06, dim = 0.28, y = 0.22, move = null } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  const spans = kWordSpans(el), after = typeof from === "string" ? voice.find(from)[0] : voice.words.findIndex(w => w.start >= from - 1e-6);
  const said = after < 0 ? spans.map(() => -1) : kSaid(spans.map(s => kBare(s.textContent)), voice.words.map(w => kBare(w.text)), after);
  let t = null, end = 0;
  const times = said.map(k => { if (k >= 0) { t = voice.words[k].start; end = voice.words[k].end; } return t; });
  if (t == null) throw new Error(`kSay: nothing of "${el.textContent.trim()}" is said${from ? ` after ${from}` : ""}`);
  const first = times.find(v => v != null);
  spans.forEach((s, i) => {
    const at = Math.max(0, (times[i] ?? first) - lead);
    if (move) return move(tl, s, at);
    if (by === "light") { tl.fromTo(s, { opacity: dim }, { opacity: 1, duration: 0.14, ease: "power2.out" }, at); return; }
    tl.fromTo(s, { opacity: 0 }, { opacity: 1, duration: 0.1, ease: "none" }, at);
    tl.fromTo(s, { y: `${y}em` }, { y: 0, ...kSpring(0.28, 0.1) }, at);
  });
  return end;
}

/* Captions: the lines of the voice in one element, one at a time, the word being said lit. The element gives the place, the face
   and the width; its lines are laid over each other, aligned as its text-align. on, off: opacity of the words said and to come. */
function kCaptions(tl, el, { voice = kVoice(), from = 0, to = Infinity, on = 1, off = 0.45, lead = 0.06 } = {}) {
  if (typeof el === "string") el = document.querySelector(el);
  el.style.display = "grid";
  const lines = voice.lines.filter(l => l.start >= from - 1e-6 && l.start < to);
  lines.forEach((l, i) => {
    const d = document.createElement("div"); d.style.gridArea = "1/1"; d.style.opacity = 0; d.textContent = l.text; el.appendChild(d);
    const next = lines[i + 1], out = next ? Math.min(l.end, next.start - lead) : l.end;
    tl.set(d, { opacity: 1 }, Math.max(0, l.start - lead));
    tl.set(d, { opacity: 0 }, out);
    if (off < on) kWordSpans(d).forEach((s, k) => tl.fromTo(s, { opacity: off }, { opacity: on, duration: 0.1, ease: "none" }, Math.max(0, voice.words[l.from + k].start - lead)));
  });
  return lines.length ? lines[lines.length - 1].end : from;
}
