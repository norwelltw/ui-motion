#!/usr/bin/env python3
"""Take a filmed shot apart: the place, and what moves in it, so that words stand between the two.

    python3 scripts/matter.py clip.mp4 --from 12.4 --for 8 --out assets/ [--kind light|dark] [--fps 30] [--width 1920]

Writes back.mp4 (the place without what crosses it: for each pixel, its usual value over 4 s) and matter.mp4 (what crosses
it, alone: snow, rain, sparks, spray, dust on black; birds, leaves, smoke, passers-by against the light on white). Laid over
the place with mix-blend-mode screen (light) or multiply (dark), it gives the clip back: the script prints how closely, and
the lines of HTML. The camera must be still: a shot that moves is held first (references/footage.md, 4).
Needs numpy and ffmpeg.
"""
import argparse
import os
import subprocess
import sys

try:
    import numpy as np
except ImportError:
    sys.exit("matter: needs numpy (python3 -m pip install numpy)")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe

SPAN, SAMPLES, NOISE = 4.0, 17, 0.03  # seconds behind one background; pictures read for it; what is under this is grain, not matter


def reader(o, w, h, rate):
    size = w * h * 3
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", str(o.at), "-t", str(o.length), "-i", o.clip, "-map", "0:v:0", "-vf", f"fps={rate},scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], stdout=subprocess.PIPE)
    try:
        while len(raw := p.stdout.read(size)) == size:
            yield np.frombuffer(raw, np.uint8).reshape(h, w, 3)
    finally:
        p.stdout.close()
        p.wait()


def writer(path, w, h, rate):
    return subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(rate), "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv",
                             "-c:v", "libx264", "-crf", "14", "-preset", "fast", "-g", "30", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", path], stdin=subprocess.PIPE)


def places(o, w, h):
    """[(second, the place)]: one every SPAN / 2 seconds, from the pictures around it. Sets o.kind when it is not given."""
    step = SPAN / (SAMPLES - 1)
    shots = list(reader(o, w, h, 1 / step))
    if len(shots) < 5:
        sys.exit("matter: at least 1.5 s of clip is needed to tell the place from what crosses it")
    if not o.kind:
        few = np.stack([s[::4, ::4] for s in shots[::max(1, len(shots) // 9)]]).astype(np.float32)
        gap = few - np.median(few, axis=0)
        o.kind = "light" if gap.clip(0).sum() >= -gap.clip(None, 0).sum() else "dark"
    half, out = SAMPLES // 2, []
    for i in range(0, len(shots) + half - 1, half):
        near = shots[max(0, min(i, len(shots) - 1) - half):i + half + 1]
        rank = round((len(near) - 1) * (0.35 if o.kind == "light" else 0.65))  # a little under the middle where snow falls without a pause
        out.append((i * step, np.partition(np.stack(near), rank, axis=0)[rank].astype(np.float32) / 255))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clip")
    ap.add_argument("--from", dest="at", type=float, default=0)
    ap.add_argument("--for", dest="length", type=float, default=8)
    ap.add_argument("--out", default=".")
    ap.add_argument("--kind", choices=("light", "dark"))
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--width", type=int, default=1920)
    o = ap.parse_args()
    info = probe(o.clip)
    w = min(o.width, info["width"]) // 2 * 2
    h = round(w * info["height"] / info["width"] / 2) * 2
    keys = places(o, w, h)

    def place(t):
        i = min(int(t / (SPAN / 2)), len(keys) - 1)
        (a, one), (b, two) = keys[i], keys[min(i + 1, len(keys) - 1)]
        return one if b == a else one + (two - one) * min(1, (t - a) / (b - a))

    os.makedirs(o.out, exist_ok=True)
    files = [os.path.join(o.out, n) for n in ("back.mp4", "matter.mp4")]
    outs = [writer(f, w, h, o.fps) for f in files]
    n, share, off = 0, 0.0, 0.0
    for n, frame in enumerate(reader(o, w, h, o.fps), 1):
        f, back = np.asarray(frame, np.float32) / 255, place((n - 1) / o.fps)
        # the exact inverse of the blend: screen f = 1 - (1 - b)(1 - m), multiply f = b * m
        m = ((f - back) / np.maximum(1 - back, 0.02) if o.kind == "light" else (back - f) / np.maximum(back, 0.02)).clip(0, 1)
        m = ((m - NOISE) / (1 - NOISE)).clip(0)
        if n % 10 == 1:
            again = 1 - (1 - back) * (1 - m) if o.kind == "light" else back * (1 - m)
            share, off = share + float((m.max(axis=2) > 0.08).mean()), off + float(np.abs(again - f).mean()) * 255
        for p, x in zip(outs, (back, m if o.kind == "light" else 1 - m)):
            p.stdin.write((x * 255 + 0.5).astype(np.uint8).tobytes())
    for p in outs:
        p.stdin.close()
        if p.wait():
            sys.exit("matter: ffmpeg could not write")
    looks = (n + 9) // 10
    share, off, s = 100 * share / looks, off / looks, round(n / o.fps, 2)
    print(f"{s:g} s, {w}x{h}, {o.fps} fps. {o.kind} matter over {share:.1f} % of the picture; laid back over the place, {off:.1f} grey levels from the clip")
    if share > 30 or off > 6:
        print("  NOT A STILL PLACE: the camera moves, or everything does (water, a crowd). Hold the shot first (references/footage.md, 4), or keep the clip whole")
    blend = "screen" if o.kind == "light" else "multiply"
    print(f"""  <video class="clip" muted playsinline src="{files[0]}" data-start="0" data-duration="{s:g}" data-track-index="0"></video>
  the words
  <div style="position:absolute;inset:0;mix-blend-mode:{blend}" data-over-ok><video class="clip" muted playsinline src="{files[1]}" data-start="0" data-duration="{s:g}" data-track-index="2"></video></div>""")


if __name__ == "__main__":
    main()
