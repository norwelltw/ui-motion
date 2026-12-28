"""mix.py: the <audio> clips that sound.mjs wrote into index.html (start, volume, fades, ducking), summed into sound/mix.wav."""
import html
import json
import re
import subprocess
import wave

import numpy as np

SR, LEN = 48000, 15.0
out = np.zeros((int(SR * LEN), 2), np.float64)
for tag in re.findall(r"<audio\b[^>]*>", open("index.html").read()):
    a = {k: html.unescape(v) for k, v in re.findall(r'([\w-]+)="([^"]*)"', tag)}
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", a["src"], "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).reshape(-1, 2).astype(np.float64)
    start, dur = float(a["data-start"]), float(a["data-duration"])
    n = min(len(x), int(dur * SR), len(out) - int(start * SR))
    x = x[:n].copy()
    t = np.arange(n) / SR
    gain = np.full(n, float(a.get("data-volume", 1)))
    for lane in json.loads(a.get("data-automation", '{"lanes": []}'))["lanes"]:
        gain *= np.interp(t, [p["t"] for p in lane["points"]], [p["v"] for p in lane["points"]])
    fi, fo = float(a.get("data-fade-in", 0)), float(a.get("data-fade-out", 0))
    if fi:
        gain *= np.clip(t / fi, 0, 1)
    if fo:
        gain *= np.clip((dur - t) / fo, 0, 1)
    out[int(start * SR) :][:n] += x * gain[:, None]
peak = np.max(np.abs(out))
if peak > 0.98:
    out *= 0.98 / peak
with wave.open("sound/mix.wav", "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((out * 32767).astype("<i2").tobytes())
print("sound/mix.wav peak before limit", round(float(peak), 3))
