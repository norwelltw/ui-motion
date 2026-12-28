#!/usr/bin/env python3
"""The film's sound, cut to what the picture does: sound/seats.json (node render.mjs cues sound/seats.json) and the
takes of assets/sound/ (see CREDITS.md). Writes the film's stereo 48 kHz mix.   python3 sound/sound.py mix.wav
"""
import json, sys, wave, glob, os
import numpy as np

SR = 48000
here = os.path.dirname(os.path.abspath(__file__))
cues = json.load(open(os.path.join(here, "seats.json")))
N = int(round(SR * cues["duration"]))
takes = os.path.join(here, "..", "assets", "sound")
rng = np.random.default_rng(12)


def film(s):
    """Story seconds to film seconds: the film runs slower while a figure is read (STRETCH in index.html)."""
    u = [min(1.0, max(0.0, (s - a) / (b - a))) for a, b, _ in cues["stretch"]]
    return s + sum(more * v * v * (3 - 2 * v) for v, (_, _, more) in zip(u, cues["stretch"]))


def load(name):
    w = wave.open(os.path.join(takes, name + ".wav"))
    x = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(np.float64) / 32768
    return x.reshape(-1, w.getnchannels()).T


def names(prefix):
    return sorted(os.path.basename(p)[:-4] for p in glob.glob(os.path.join(takes, prefix + "*.wav")))


def band(x, lo=0.0, hi=24000.0, order=2):
    """Zero-phase soft band-pass in the frequency domain."""
    n = x.shape[-1] + SR // 4
    f = np.fft.rfftfreq(n, 1 / SR)
    g = 1 / np.sqrt(1 + (f / hi) ** (2 * order))
    if lo:
        g = g / np.sqrt(1 + (lo / np.maximum(f, 1e-3)) ** (2 * order))
    return np.fft.irfft(np.fft.rfft(x, n) * g, n)[..., : x.shape[-1]]


def pitch(x, r):
    n = int(len(x) / r)
    return np.interp(np.arange(n) * r, np.arange(len(x)), x)


def put(bus, x, t, gain=1.0, pan=0.0):
    i = int(round(t * SR))
    if i >= N:
        return
    if x.ndim == 1:
        a = (pan + 1) * np.pi / 4
        x = np.stack([x * np.cos(a), x * np.sin(a)])
    n = min(x.shape[1], N - i)
    bus[:, i : i + n] += gain * x[:, :n]


def env(points):
    t, v = zip(*[(film(s), g) for s, g in points])
    return np.interp(np.arange(N) / SR, t, v)


def reverb(x, secs, wet, seed):
    n = int(secs * SR)
    r = np.random.default_rng(seed)
    ir = r.standard_normal((2, n)) * np.exp(-np.arange(n) / SR * 6.9 / secs)
    ir = band(ir, 180, 4500)
    ir[:, : int(0.018 * SR)] = 0
    ir /= np.sqrt((ir**2).sum(axis=1, keepdims=True))
    m = x.shape[1] + n
    y = np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[:, : x.shape[1]]
    return x + wet * y


body = [load(n)[0] for n in names("wood_")]
seat = [load(n)[0] for n in names("seat-")] + [load(n)[0] for n in names("chair-")]


def flap(soft=False):
    """One flap: a wooden seat hitting its stop, with the hinge of a real theatre chair; never the same twice."""
    b = pitch(body[rng.integers(len(body))], rng.uniform(0.68, 1.12))
    s = pitch(seat[rng.integers(len(seat))], rng.uniform(0.82, 1.2))
    n = int((0.11 if soft else 0.3) * SR)
    y = np.zeros(n)
    y[: min(n, len(b))] += b[:n] * 0.75
    y[: min(n, len(s))] += s[:n] * rng.uniform(0.3, 0.6)
    y *= np.exp(-np.arange(n) / SR / (0.03 if soft else 0.09))
    return band(y, 90, rng.uniform(3200, 7000))


clacks, notes, air = (np.zeros((2, N)) for _ in range(3))

# the flaps of the 84 %: one, then neighbours, then so many that it is applause
first = [f for f in cues["flaps"] if not f[2]]
late = [f for f in cues["flaps"] if f[2]]
times = np.array([f[0] for f in first])
pool = [flap(soft=True) for _ in range(160)]
for k, (t, pan, _) in enumerate(first):
    if k == 0:
        hero = flap()
        put(clacks, hero, t, 0.95, pan * 0.3)
        put(clacks, band(pitch(body[2], 0.55), 60, 900), t, 0.45)
        continue
    if t < 2.2:
        put(clacks, flap(), t, 0.34 + 0.012 * min(k, 14), pan * 0.6)
        continue
    near = np.searchsorted(times, t + 0.05) - np.searchsorted(times, t - 0.05)
    x = pool[rng.integers(len(pool))]
    put(clacks, pitch(x, rng.uniform(0.9, 1.12)), t + rng.uniform(-0.012, 0.012), 0.62 / max(1, near) ** 0.42 * rng.uniform(0.55, 1), pan * 0.8 + rng.uniform(-0.15, 0.15))

# the last 112: six you can count, then the rush
for k, (t, pan, _) in enumerate(late):
    if k < 6:
        put(clacks, flap(), t, 0.82, pan * 0.7)
    else:
        put(clacks, flap(soft=True), t + rng.uniform(-0.008, 0.008), 0.2, pan * 0.8 + rng.uniform(-0.1, 0.1))

clacks = reverb(clacks, 1.3, 0.55, 1)

# the friends turn blue: a rising mallet note each time a few more groups have turned
seen, order = set(), []
for t, pan, g in cues["turns"]:
    if g not in seen:
        seen.add(g)
        order.append((t, pan))
scale = [293.66, 329.63, 369.99, 440.0, 493.88]
ladder = [f * 2**o for o in range(3) for f in scale][:14]
t0, t1 = order[0][0], order[-1][0]
steps = len(ladder)
for k, f in enumerate(ladder):
    a, b = t0 + (t1 - t0) * k / steps, t0 + (t1 - t0) * (k + 1) / steps
    here_now = [p for t, p in order if a <= t < b] or [0.0]
    n = int(1.1 * SR)
    s = np.arange(n) / SR
    y = sum(g * np.sin(2 * np.pi * f * h * s) * np.exp(-s / d) for h, g, d in ((1, 1.0, 0.38), (3.99, 0.22, 0.07), (9.2, 0.06, 0.025)))
    y *= np.minimum(1, s / 0.004)
    put(notes, y, a, 0.055 + 0.03 * min(1, len(here_now) / 12), float(np.mean(here_now)) * 0.6 + (-0.2 if k % 2 else 0.2))
# the 112 turn gold: one chord of the same mallet, spread like the seats, that rings while the figure is read
for k, f in enumerate((293.66, 440.0, 587.33, 739.99)):
    n = int(2.6 * SR)
    s = np.arange(n) / SR
    y = sum(g * np.sin(2 * np.pi * f * h * s) * np.exp(-s / d) for h, g, d in ((1, 1.0, 0.95), (3.99, 0.16, 0.12)))
    put(notes, y * np.minimum(1, s / 0.006), film(8.84) + 0.055 * k, 0.055, (-0.5, 0.45, -0.15, 0.6)[k])
notes = reverb(notes, 1.8, 0.7, 2)

# the 200 houses: an orchestra tuning that opens as they light
tune = load("tuning")
tune = tune / np.abs(tune).max()
dark, bright = band(tune, 60, 900), band(tune, 60, 9000)
n = tune.shape[1]
s = np.arange(n) / SR
start = film(11.2)
opening = np.clip((s - 0.4) / 2.2, 0, 1)
tune = dark * (1 - opening) + bright * opening
i0 = int(start * SR)
tune = tune[:, : N - i0]
swell = env([(0, 0), (11.2, 0), (12.4, 0.3), (13.4, 0.85), (14.6, 1.6), (15.7, 1.5), (16.9, 0.35), (17.4, 0), (20, 0)])
put(air, tune * swell[i0 : i0 + tune.shape[1]], start, 1.0)

# the hush: the room, and one breath as the name comes up
room = load("room")
room = room / np.sqrt((room**2).mean())
put(air, room[:, : int(3.6 * SR)] * np.interp(np.arange(int(3.6 * SR)) / SR, [0, 0.8, 2.8, 3.6], [0, 1, 1, 0]), film(16.4), 0.006)
breath = load("inhale")
breath = breath / np.abs(breath).max()
put(air, breath * np.minimum(1, (breath.shape[1] - np.arange(breath.shape[1])) / (0.8 * SR)), film(16.95), 0.16)

mix = clacks + notes + air
# the silence before the last 112 is a true one: nothing at all
mix *= env([(0, 1), (6.2, 1), (6.3, 0), (7.9, 0), (7.93, 1), (19.3, 1), (20, 0)])
mix = band(mix, 35)
mix[:, int(film(6.3) * SR) : int(film(7.9) * SR)] = 0
peak = np.abs(mix).max()
mix = np.tanh(mix / peak * 1.6) / np.tanh(1.6) * 0.7

w = wave.open(sys.argv[1], "wb")
w.setnchannels(2)
w.setsampwidth(2)
w.setframerate(SR)
w.writeframes((mix.T * 32767).astype("<i2").tobytes())
w.close()
print("mix", sys.argv[1], "peak before", round(float(peak), 2))
