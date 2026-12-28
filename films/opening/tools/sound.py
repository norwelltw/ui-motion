"""sound.py [out.wav]: the whole sound of the film, drawn from what is on the screen.
Every noise has a visible cause: tools/cues.json (the partition) and assets/crowd.bin (the marbles). Kit recordings (CC0) + tones made here + one track."""
import json, os, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt, fftconvolve
HERE = os.path.dirname(os.path.abspath(__file__)); KIT = os.path.join(HERE, "../../../skills/ui-motion/kit/sounds"); SR = 48000
D = json.load(open(HERE + "/cues.json")); T = D["T"]; EV = D["ev"]; ROLL = np.array(D["roll"]); rng = np.random.default_rng(11); LEN = T["end"]; N = int(LEN * SR)
db = lambda g: 10 ** (g / 20)
def load(f, ch=1, a=0, d=None):
    c = ["ffmpeg", "-v", "error"] + (["-ss", str(a)] if a else []) + ["-i", f] + (["-t", str(d)] if d else []) + ["-ac", str(ch), "-ar", str(SR), "-f", "f32le", "-"]
    x = np.frombuffer(subprocess.run(c, capture_output=True, stdin=subprocess.DEVNULL, check=True).stdout, np.float32).astype(float); return x.reshape(-1, ch) if ch > 1 else x
_c = {}
def kit(n, pitch=0.0, dur=None): # a recording, moved by semitones
    if n not in _c: _c[n] = load(f"{KIT}/{n}.ogg")
    x = _c[n]
    if pitch: k = 2 ** (pitch / 12); x = np.interp(np.arange(0, len(x) - 1, k), np.arange(len(x)), x)
    if dur and len(x) > dur * SR: x = x[:int(dur * SR)].copy(); f = int(.02 * SR); x[-f:] *= np.linspace(1, 0, f)
    return x
def band(x, lo=None, hi=None, o=2):
    if lo: x = sosfilt(butter(o, lo, "high", fs=SR, output="sos"), x, axis=0)
    if hi: x = sosfilt(butter(o, hi, "low", fs=SR, output="sos"), x, axis=0)
    return x
class Bus:
    def __init__(s): s.x = np.zeros((N + 6 * SR, 2))
    def put(s, x, t, g=0.0, pan=0.0, far=0.0): # pan -1..1, far 0..1 dulls
        if far > 0: x = band(x, hi=16000 * (1 - far) + 1400 * far, o=1)
        i = int(round(t * SR)); p = (np.clip(pan, -1, 1) * .75 + 1) * np.pi / 4; y = np.stack([x * np.cos(p), x * np.sin(p)], 1) * db(g) * 1.414 if x.ndim == 1 else x * db(g)
        if i < 0: y = y[-i:]; i = 0
        n = min(len(y), len(s.x) - i); s.x[i:i + n] += y[:n]
def tone(f, d, parts, attack=.002): # struck bar or glass: each partial (ratio, level, decay)
    t = np.arange(int(d * SR)) / SR; y = sum(a * np.exp(-t / k) * np.sin(2 * np.pi * f * r * t + p) for (r, a, k), p in zip(parts, rng.uniform(0, 6.28, len(parts))) if f * r < 20000); m = int(attack * SR); y[:m] *= np.linspace(0, 1, m); f = int(.02 * SR); y[-f:] *= np.linspace(1, 0, f); return y / np.abs(y).max()
MARIMBA = [(1, 1, .34), (3.93, .32, .09), (9.6, .12, .03)]; VIBES = [(1, 1, .9), (4, .30, .35), (10.1, .10, .08)]; GLASS = [(1, 1, .45), (2.32, .55, .28), (4.25, .35, .16), (6.63, .2, .10), (9.4, .12, .05)]
note = lambda s: 440 * 2 ** ((["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"].index(s[:-1]) + 12 * (int(s[-1]) + 1) - 69) / 12)
def room(seconds, lo, hi, seed): # a room as decaying noise, the ends darker than the start
    r = np.random.default_rng(seed); n = int(seconds * 1.4 * SR); t = np.arange(n) / SR; x = r.standard_normal((n, 2)) * np.exp(-6.9 * t / seconds)[:, None]; x = band(x, lo, hi); a = band(x, None, hi * .3); k = np.clip(t / seconds, 0, 1)[:, None]; x = x * (1 - k) + a * k * 1.5; m = int(.004 * SR); x[:m] *= np.linspace(0, 1, m)[:, None]; return x / np.sqrt((x ** 2).sum(0).mean())
def wet(x, ir): return np.stack([fftconvolve(x[:, c], ir[:, c])[:len(x)] for c in (0, 1)], 1)
def env(pts): # level in dB along the film
    a = np.array(pts); return db(np.interp(np.arange(N + 6 * SR) / SR, a[:, 0], a[:, 1]))[:, None]
day, dark, notes, sfx, air = Bus(), Bus(), Bus(), Bus(), Bus()

# ---------- the caret types: a wooden key; the letter that stands up behind it adds its weight
SCALE = [0, 2, 4, 7, 9]
last = {}
for e in EV:
    if e["kind"] != "key": continue
    w, t, far = e["word"], e["t"], float(np.clip((e["z"] - 14) / 40, 0, .5)); n = last[w] = last.get(w, -1) + 1; b = dark if w in ("night", "water") else day; pan = e["x"] * .8
    if w in ("l1", "l2"):
        b.put(kit("wood", 9 + rng.uniform(-1.5, 1.5), .05), t, (-20 if w == "l1" else -23) + rng.uniform(-2, 2), pan, .3); continue
    loud = -11 if w == "b" else -15 if w in ("glass", "night", "water") else -13 if w in ("stop", "tidy") else -14
    stop = e["c"] in ".!"
    b.put(kit("wood", rng.uniform(-1.5, 1.5) + (3 if stop else 0)), t, loud + (2 if stop else 0) + rng.uniform(-1, 1), pan, far)
    b.put(kit(["book", "book-2"][n % 2], -3 + rng.uniform(-1, 1) - (2 if w == "b" else 0)), t + .012, loud - 5, pan, far + .2)
    if w in ("glass", "night", "water", "b"): b.put(tone(note("D4") * 2 ** ((SCALE[n % 5] + 12 * (n // 5)) / 12) / (2 if w != "b" else 1), .5, MARIMBA), t, loud - 7, pan, far)

# ---------- the caret hops back and squeezes the full stop out
def swish(d, lo, hi, peak=.5):
    n = int(d * SR); t = np.linspace(0, 1, n); x = rng.standard_normal(n); a = band(x, lo, hi); e = np.where(t < peak, (t / peak) ** 2, ((1 - t) / (1 - peak)) ** 1.6); y = a * e; return y / np.abs(y).max()
day.put(swish(.36, 500, 3500, .4), 1.2, -27, .5)
day.put(kit("book-3", -4), T["stop"] - .004, -5, .1); day.put(kit("drop-3", 5), T["stop"] + .004, -6, .1)
n = int(.13 * SR); t_ = np.arange(n) / SR; day.put(np.sin(2 * np.pi * np.cumsum(260 + 900 * (t_ / .13) ** 1.5) / SR) * np.exp(-t_ / .05) * np.minimum(1, t_ / .003), T["stop"] + .006, -11, .1)

# ---------- the marble rolls: grain of the paper, one turn heard as a slow beat; bright once it is glass
tt = np.arange(N) / SR; fr = np.arange(len(ROLL)) / 60; sp, hy, px, pz = (np.interp(tt, fr, ROLL[:, k]) for k in range(4)); floor = np.clip(1 - (hy - .56) * 12, 0, 1); floor[(tt > 10) & (tt < 13.6)] = 0; floor[(tt > 13.5) & (tt < 24.55)] = 0
ang = np.cumsum(sp / .54) / SR; beat = 1 + .35 * np.sin(ang) + .2 * np.sin(2 * ang + 1); near = np.clip(16 / np.maximum(pz, 5), .35, 1.8)
lev = np.clip(sp / 16, 0, 1.5) ** 1.15 * floor * beat * near; lev = sosfiltfilt(butter(1, 30, fs=SR, output="sos"), lev)
g = rng.standard_normal(N); low = band(g, 90, 420) * 2.2 + band(g, 420, 1500) * .5; hard = band(g, 900, 5200) * .8 + band(rng.standard_normal(N) * (rng.random(N) < .004) * 9, 1800, 9000); isglass = np.clip((tt - T["glass"]) / .5, 0, 1)
r = (low * (1 - .55 * isglass) + hard * (.12 + .75 * isglass)) * lev * db(-24); r = np.tanh(r / db(-13)) * db(-13); p = (np.clip(px, -1, 1) * .75 + 1) * np.pi / 4; roll = np.stack([r * np.cos(p), r * np.sin(p)], 1); night = np.clip((tt - 6.9) / .2, 0, 1)[:, None]; day.x[:N] += roll * (1 - night); dark.x[:N] += roll * night

# ---------- it turns to glass, from the bottom up
for k in range(26):
    u = k / 25; day.put(tone(note("D5") * 2 ** ((SCALE[k % 5] + 12 * (k // 5) * .5) / 12), .5, GLASS), T["glass"] + .72 * u ** .9, -32 + 9 * u, (1 if k % 2 else -1) * u * .8)
day.put(swish(.62, 2500, 9000, .85), T["glass"], -28); day.put(kit("glass", 2), T["glass"] + .55, -10); day.put(tone(note("D6"), 1.6, GLASS), T["glass"] + .55, -14); day.put(tone(note("A6"), 1.4, GLASS), T["glass"] + .56, -21, .3)

# ---------- the switch, the lamp that catches, the night
sfx.put(kit("switch", -5), T["dark"], -5, .1); sfx.put(kit("door-2", -5), T["dark"] + .003, -8); dark.put(kit("metal", -12, .3), T["dark"], -22, .1)
dark.put(kit("buzz", 5, .10), T["dark"] + .07, -17); dark.put(kit("glass-3", 7), T["dark"] + .07, -17); dark.put(kit("glass-3", 4), T["dark"] + .25, -13); dark.put(kit("buzz", 5, .22), T["dark"] + .25, -18); dark.put(tone(note("D4"), 1.6, VIBES), T["dark"] + .27, -17); dark.put(tone(note("A4"), 1.4, VIBES), T["dark"] + .31, -21, .3)
h = sum(a * np.sin(2 * np.pi * 73.42 * k * tt + k) for k, a in ((1, 1), (2, .8), (3, .25), (4, .3), (6, .12), (8, .06))); h *= np.interp(tt, [7.3, 7.7, 9.2, 10.2, 10.45, 10.5], [0, 1.5, 1.2, .6, .5, 0]) * (1 + .08 * np.sin(2 * np.pi * 7.3 * tt)); air.x[:N] += (h / 2.4 * db(-31))[:, None]
c = load(f"{KIT}/night.ogg", 2); c = np.concatenate([c, c]); c = c[:int(3.3 * SR)]; c /= np.sqrt((c ** 2).mean()); s = np.interp(np.arange(len(c)) / SR, [0, .7, 2.2, 3.1, 3.25, 3.3], [0, 1, .8, .5, .4, 0]); air.put(c * s[:, None], 7.25, -37)
c = load(f"{KIT}/river.ogg", 2)[:int(4.4 * SR)]; c = band(c, 200, 5200); c /= np.sqrt((c ** 2).mean()); s = np.interp(np.arange(len(c)) / SR, [0, .9, 1.0, 1.3, 3.2, 4.2], [0, .3, 1.4, 1.2, .7, 0]); air.put(c * s[:, None], 9.5, -40)

# ---------- the water: each touch higher, lighter than the one before
for e, nt, g in zip([e for e in EV if e["kind"] == "skip"], ["D5", "F#5", "A5", "D6"], [0, -2, -4, -1]):
    x = e["x"] * .8; dark.put(kit("splash" if e["i"] % 2 == 0 else "splash-2", -2 + 2 * e["i"]), e["t"], -9 + g, x); dark.put(kit("drop-2", -3 + 2 * e["i"]), e["t"], -11 + g, x); dark.put(tone(note(nt), 1.8, GLASS), e["t"], -14 + g, x); dark.put(tone(note(nt) / 2, 1.2, VIBES), e["t"], -20 + g, x)
    for k in range(9): dark.put(kit("drop-3", rng.uniform(4, 14)), e["t"] + .22 + .5 * rng.random() ** .7, -31 + g + rng.uniform(-5, 2), x + rng.uniform(-.3, .3))

# ---------- the first touch brings the sun back: a wide bright chord, the vinyl letters squeak as the wave lifts them
for nt, dl, g in (("D4", 0, -14), ("A4", .02, -15), ("D5", .04, -16), ("F#5", .06, -17), ("A5", .08, -19)): notes.put(tone(note(nt), 2.2, VIBES), T["day"] + dl, g, -.3 + dl * 8)
sfx.put(kit("switch", 3), T["day"] - .002, -10, -.2); sfx.put(swish(.5, 1500, 9000, .25), T["day"], -24)
for k, (dt, x) in enumerate(((.42, -.5), (.80, -.1), (1.22, .2), (1.66, .5))): n = int(.16 * SR); u = np.linspace(0, 1, n); f = 520 + 90 * k + 160 * np.sin(np.pi * u); y = np.sign(np.sin(2 * np.pi * np.cumsum(f) / SR)) * (.6 + .4 * rng.standard_normal(n)); sfx.put(band(y, 500, 3000) * np.sin(np.pi * u) ** 2, T["day"] + dt, -36, x)

# ---------- up in the air, towards the music
n = int(1.05 * SR); u = np.linspace(0, 1, n); x = rng.standard_normal(n); r = sum(band(x, f, f * 2.2) * np.exp(-((u - c) / .22) ** 2) for f, c in ((400, .1), (900, .4), (2000, .7), (4500, 1.0))); r *= u ** 2.2; dark.put(r / np.abs(r).max(), 12.45, -15)

# ---------- the letters of "With music." are the keys of an instrument
for e, nt in zip([e for e in EV if e["kind"] == "hit"], ["D5", "F#5", "A5", "B5", "D6", "C#6", "A5", "B5", "C#6", "E6"]):
    x = e["x"] * .8; notes.put(tone(note(nt), 1.3, VIBES), e["t"], -14, x); notes.put(tone(note(nt) * 2, .5, GLASS), e["t"], -22, x); notes.put(kit("glass-3", 3), e["t"], -16, x)

# ---------- one marble, four, sixteen... every contact with the floor is a small glass click, heard from its own place
raw = open(HERE + "/../assets/crowd.bin", "rb").read(); NB, NF, t0 = np.frombuffer(raw[:12], np.uint32); t0 = t0 / 1000; P = np.frombuffer(raw[16 + int(np.ceil(NB / 4)) * 4:], np.int16).reshape(NF, NB, 4)
CLICK = [np.concatenate([kit(k, s, .06), np.zeros(10)]) for k in ("glass-3", "glass-2") for s in (4, 6, 8, 11, 14)]; CLICK = [c / np.sqrt((c ** 2).sum()) for c in CLICK]
beads = np.zeros((N + SR, 2))
def click(t, x, g, k):
    i = int(t * SR); c = CLICK[k % len(CLICK)]; p = (np.clip(x, -1, 1) * .8 + 1) * np.pi / 4
    if 0 <= i < N: beads[i:i + len(c), 0] += c * g * np.cos(p); beads[i:i + len(c), 1] += c * g * np.sin(p)
Y = P[:, :, 1] / 32767 * 32; X = P[:, :, 0] / 32767 * 32; live = P[:, :, 3] > 0; kf = int(round((T["kick"] - t0) * 60)); hits = 0
v = np.diff(Y[:kf + 1], axis=0) * 60; hit = (v[:-1] < -1.0) & (v[1:] > v[:-1] + 1.5) & live[1:kf]
for f, i in zip(*np.nonzero(hit)): click(t0 + (f + 1 + rng.random()) / 60, X[f, i] / 13, min(1, -v[f, i] / 9) * rng.uniform(.5, 1), int(rng.integers(10))); hits += 1
born = np.argmax(live, axis=0)
for i in range(NB):
    if born[i] <= kf: click(t0 + born[i] / 60 + rng.random() * .05, X[born[i], i] / 13, .5, int(rng.integers(5, 10)))
home = Y[-1], X[-1]; a = int((T["tidy"] - t0) * 60); arr = np.abs(P[a:, :, :3].astype(int) - P[int((26.45 - t0) * 60), :, :3]).max(2) < 90; first = np.argmax(arr, axis=0); w = X[-1]; lo, hi = w.min(), w.max()
for i in range(NB): # sent home: a rain that climbs along the name, and stops
    if first[i] > 0: t = T["tidy"] + (first[i] + rng.random()) / 60; click(t, w[i] / 13, .55, int(np.clip((w[i] - lo) / (hi - lo) * 5, 0, 4)) + 5 * int(rng.integers(2)))
print("contacts", hits, "arrivals", int((first > 0).sum()))
# many clicks at once would drown the film: the loudness of the crowd follows the root of its number
e = np.sqrt(np.convolve((beads ** 2).sum(1), np.ones(2400) / 2400, "same") + 1e-12); beads *= (np.minimum(1, (.05 / e) ** .6))[:, None]; sfx.x[:len(beads)] += beads * db(4)
for k in range(7): # each beat of "More!", the big marble lands harder
    t = T["more"] + .5 * k; pp = .2; day.put(kit("glass", -3 + k), t, -13 + .6 * k, pp); day.put(kit("book-3", -5), t, -14 + .8 * k, pp); [sfx.put(kit("drop", rng.uniform(-2, 9)), t + .012 * j + .02, -21 + k * .4, rng.uniform(-.6, .6)) for j in range(min(3 + k * 2, 12))]
n = int(1.67 * SR); u = np.linspace(0, 1, n); f = 147 * 2 ** (2.0 * u ** 1.6); y = np.sin(2 * np.pi * np.cumsum(f) / SR) + .5 * np.sin(2 * np.pi * np.cumsum(f * 1.5) / SR) + .6 * band(rng.standard_normal(n), 1500, 8000) * u; sfx.put(y * u ** 2.4 / 2, T["kick"] - 1.67, -17)

# ---------- the kick, and everything stops
n = int(.6 * SR); t_ = np.arange(n) / SR; boom = np.sin(2 * np.pi * np.cumsum(44 + 95 * np.exp(-t_ / .045)) / SR) * np.exp(-t_ / .16); sfx.put(boom, T["kick"], -5); sfx.put(kit("door-2", -7), T["kick"], -6); sfx.put(swish(.34, 700, 9000, .12), T["kick"], -9); sfx.put(kit("shatter-2", 3), T["kick"] + .01, -16)
cut = int(T["freeze"] * SR); f = int(.006 * SR); sfx.x[cut - f:cut] *= np.linspace(1, 0, f)[:, None]; sfx.x[cut:cut + int(2.4 * SR)] = 0
sfx.put(kit("switch", -2), T["freeze"], -6); sfx.put(kit("wood-2", -4), T["freeze"], -5)
sh = sum(tone(note(k) * 2, 2.6, [(1, 1, 1.3), (1.004, 1, 1.3)], .5) for k in ("D6", "A6", "E7")); air.put(sh / 3, T["freeze"] + .08, -39) # what hangs in the air
for k in range(5): day.put(kit("wood", 5 - k), 22.36 + .06 * k, -15, .1 - .05 * k)

# ---------- everything home, then three hops to the dot of the i
sfx.put(kit("switch", 2), T["tidy"], -12)
day.put(kit("wood-2", 3), T["idot"], -11, -.5); notes.put(tone(note("A4"), 1.4, VIBES), T["idot"], -15, -.5)  # the first i gets its dot
for e, nt, g in zip([e for e in EV if e["kind"] == "hop"], ["E5", "G5", "B5", "D6"], [-5, -4, -4, -1]):
    x = np.clip(e["x"], -1, 1) * .8; notes.put(tone(note(nt), 2.4 if nt == "D6" else 1.2, VIBES), e["t"], -9 + g, x); notes.put(tone(note(nt) * 2, .9, GLASS), e["t"], -18 + g, x); notes.put(kit("glass-3", 2), e["t"], -14 + g, x)
for nt, dl, g in (("G4", 0, -13), ("D5", .03, -15), ("F#5", .06, -17), ("A5", .09, -18)): notes.put(tone(note(nt), 2.8, VIBES), T["dot"] + dl, g, .2)
# one is late: it rolls in, climbs, clicks into place
n = int(1.45 * SR); u = np.linspace(0, 1, n); y = band(rng.standard_normal(n), 250, 2600) * (.55 + .45 * np.sin(2 * np.pi * np.cumsum(11 * (1 - u) + 2) / SR)) * np.interp(u, [0, .1, .85, 1], [0, 1, .5, .15]); sfx.put(y / np.abs(y).max(), T["late"] - 1.45, -15, -.6)  # the late full stop rolls in
sfx.put(kit("wood-2", 0), T["late"], -7, .1); sfx.put(kit("glass-3", 7), T["late"] + .01, -15, .1); notes.put(tone(note("D6"), 1.0, GLASS), T["late"], -13, .1)
for nt, dl, g in (("D3", 0, -13), ("D4", 0, -13), ("A4", .03, -14), ("D5", .06, -15), ("F#5", .09, -16), ("A5", .12, -18)): notes.put(tone(note(nt), 2.6, VIBES), T["late"] + dl, g, -.2 + dl * 3)  # the melody asked, this answers
for i in range(9): sfx.put(kit("glass-3" if i % 2 else "wood-2", 10 + rng.uniform(-1, 1), .05), T["late"] + .05 + i * .035, -27 - i, .5 - i * .12)  # the name jumps, from right to left

# ---------- the track: "Life is a Dream", Michael Ramir C. It waits for the word, dies on "Stop.", comes back when all is put away
TRACK = HERE + "/music/life-is-a-dream.mp3"; ONE = 8.104; m = load(TRACK, 2); mus = np.zeros((N + 6 * SR, 2))
def cutin(src, at, d, fi=.003, fo=.004, g=1.0): a = int(src * SR); x = m[a:a + int(d * SR)].copy() * g; k = int(fi * SR); x[:k] *= np.linspace(0, 1, k)[:, None]; k = int(fo * SR); x[-k:] *= np.linspace(1, 0, k)[:, None]; i = int(at * SR); mus[i:i + len(x)] += x
cutin(ONE - .5, T["music"] - .5, .5, fi=.25, g=.7); cutin(ONE, T["music"], T["freeze"] - T["music"]); cutin(ONE + 16 - (T["dot"] - T["tidy"]), T["tidy"], T["dot"] - T["tidy"]); cutin(ONE + 16, T["dot"], .46, fo=.12)
mus *= db(-3.2)
ROOM, HALL, LONG = room(.45, 250, 7000, 1), room(1.9, 180, 5200, 2), room(3.2, 160, 4200, 3)
tail = np.zeros_like(mus); a, b = int((T["freeze"] - .30) * SR), int(T["freeze"] * SR); tail[a:b] = mus[a:b] * np.linspace(0, 1, b - a)[:, None]; end = np.zeros_like(mus); a, b = int(T["dot"] * SR), int((T["dot"] + .46) * SR); end[a:b] = mus[a:b]
back = np.zeros_like(mus); w = wet(tail, HALL) * db(-23); w[:int(T["freeze"] * SR)] = 0; back += w; back += wet(end, LONG) * db(-17)
duck = np.ones(N + 6 * SR); 
for e in EV:
    if e["kind"] in ("hit", "hop"): i = int(e["t"] * SR); k = np.arange(int(.35 * SR)) / SR; duck[i:i + len(k)] *= 1 - .22 * np.exp(-k / .11)
fol = day.x + wet(day.x, ROOM) * db(-15); ngt = dark.x + wet(dark.x, HALL) * db(-13); s = sfx.x + wet(sfx.x, ROOM) * db(-17); nts = notes.x + wet(notes.x, HALL) * db(-15)
e = np.ones((len(fol), 1)); i = int(T["music"] * SR); ngt[i:i + int(.12 * SR)] *= np.linspace(1, .25, int(.12 * SR))[:, None]; ngt[i + int(.12 * SR):] *= .25
mix = mus * duck[:, None] + back + fol * db(3) + ngt * db(3) + s + nts + air.x * db(3)
mix = band(mix[:N], 28)
if "peaks" in sys.argv:
    p = np.abs(mix).max(1); q = p.copy()
    for _ in range(14): i = int(np.argmax(q)); print(round(i / SR, 3), round(20 * np.log10(q[i]), 1)); q[max(0, i - 4800):i + 4800] = 0
k = int(.35 * SR); mix[-k:] *= np.linspace(1, 0, k)[:, None] ** 1.5
out = sys.argv[1] if len(sys.argv) > 1 else HERE + "/mix.wav"; pk = np.abs(mix).max(); print("peak before", round(20 * np.log10(pk), 1), "dB"); mix *= min(1, db(-1) / pk)
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "pcm_s24le", out], input=mix.astype(np.float32).tobytes(), check=True)
for nme, z in (("mus", mus * duck[:, None]), ("foley", fol * db(3)), ("night", ngt * db(3)), ("sfx", s), ("notes", nts), ("air", air.x * db(3)), ("MIX", mix)):
    print(f"{nme:6s}", " ".join(f"{20 * np.log10(np.sqrt((z[int(a * SR):int((a + 1) * SR)] ** 2).mean()) + 1e-6):4.0f}" for a in range(int(LEN))))
