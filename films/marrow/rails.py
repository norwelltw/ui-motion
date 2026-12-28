"""rails.py: the bed of sound of the film, computed here (no recording, no sample): wheels on rail joints, rumble,
a soft chord that warms at dawn, a three note chime on the name. Writes sound/bed.wav (16 s, 48 kHz, stereo)."""
import wave
import numpy as np

SR, LEN = 48000, 16.0
N = int(SR * LEN)
t = np.arange(N) / SR
rng = np.random.default_rng(14)
mix = np.zeros((N, 2))


def curve(points):
    x, y = zip(*points)
    return np.interp(t, x, y)


def band(sig, lo, hi):
    f = np.fft.rfft(sig)
    hz = np.fft.rfftfreq(len(sig), 1 / SR)
    f *= 1 / (1 + (lo / np.maximum(hz, 1e-3)) ** 4) / (1 + (hz / hi) ** 4)
    return np.fft.irfft(f, len(sig))


def put(sig, at, pan=0.0, gain=1.0):
    i = int(at * SR)
    if i >= N:
        return
    s = sig[: N - i] * gain
    mix[i : i + len(s), 0] += s * np.sqrt((1 - pan) / 2)
    mix[i : i + len(s), 1] += s * np.sqrt((1 + pan) / 2)


def wheel(bright=1.0):
    n = int(0.16 * SR)
    u = np.arange(n) / SR
    click = band(rng.standard_normal(n), 900, 5200) * np.exp(-u * 160) * 0.9 * bright
    ring = sum(a * np.sin(2 * np.pi * f * u + rng.random() * 6) * np.exp(-u * k) for f, a, k in ((1870, 0.11, 55), (3140, 0.06, 80), (640, 0.14, 45)))
    thump = np.sin(2 * np.pi * 112 * u) * np.exp(-u * 38) * 0.55
    return (click + ring * bright + thump) * np.minimum(1, u / 0.0015)


# the joints: two bogies, "ta-tac ... ta-tac", one figure a second on the 120 bpm grid of the cuts
level = curve([(0, 0.35), (2.3, 0.85), (2.49, 0.9), (2.5, 0.28), (4.99, 0.3), (5.0, 1.0), (6.99, 1.0), (7.0, 0.55), (7.8, 0.45), (8.9, 0.16),
               (9.0, 0.2), (10.4, 0.6), (11.99, 0.75), (12.0, 0.34), (14.0, 0.24), (16, 0.1)])
muffled = curve([(0, 0), (7.6, 0), (8.6, 1), (9.3, 1), (10.3, 0), (16, 0)])
for beat in np.arange(0.0, 15.5, 1.0):
    for k, off in enumerate((0.0, 0.11, 0.5, 0.61)):
        at = beat + off
        i = min(int(at * SR), N - 1)
        w = wheel(1.0 - 0.85 * muffled[i])
        if muffled[i] > 0.3:
            w = band(w, 40, 700)
        put(w, at, pan=(-0.25 if k < 2 else 0.25) + 0.3 * np.sin(at * 0.7), gain=0.42 * level[i] * (1.0 if k % 2 == 0 else 0.78))

# rumble of the car and air
rumble = band(np.cumsum(rng.standard_normal(N)) * 0.01, 35, 240)
rumble *= 0.16 / np.std(rumble)
air = band(rng.standard_normal(N), 500, 3500)
air *= 0.012 / np.std(air)
body = (rumble * 0.45 + air) * curve([(0, 0.5), (2.5, 0.8), (2.51, 0.4), (5, 0.45), (5.01, 0.9), (7, 0.9), (8.8, 0.35), (9.2, 0.3), (11, 0.6), (12.1, 0.3), (16, 0)])
mix += body[:, None]


# one soft chord, D minor by night, F major at dawn
def pad(notes, a, b, gain):
    env = np.clip((t - a) / 1.4, 0, 1) * np.clip((b - t) / 1.4, 0, 1)
    for j, m in enumerate(notes):
        f = 440 * 2 ** ((m - 69) / 12)
        for side, det in ((0, 0.9985), (1, 1.0015)):
            mix[:, side] += gain * env * (np.sin(2 * np.pi * f * det * t + j) + 0.25 * np.sin(4 * np.pi * f * det * t)) / len(notes)


pad((50, 57, 65, 69, 72), -0.6, 9.6, 0.085)
pad((53, 60, 65, 69, 76), 8.8, 17.0, 0.11)


def bell(midi, dur=2.6):
    u = np.arange(int(dur * SR)) / SR
    f = 440 * 2 ** ((midi - 69) / 12)
    s = sum(a * np.sin(2 * np.pi * f * r * u) * np.exp(-u * k) for r, a, k in ((1, 1.0, 1.9), (2.0, 0.35, 3.2), (2.76, 0.2, 4.5), (5.4, 0.08, 9)))
    return s * np.minimum(1, u / 0.004)


for at, m in ((12.0, 72), (12.5, 77), (13.0, 81)):
    put(bell(m), at, gain=0.2)

mix *= np.clip(t / 0.02, 0, 1)[:, None] * np.clip((LEN - t) / 0.7, 0, 1)[:, None]
mix *= 0.7 / np.max(np.abs(mix))
with wave.open("sound/bed.wav", "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype("<i2").tobytes())
print("sound/bed.wav")
