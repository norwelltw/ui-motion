#!/usr/bin/env python3
"""The seconds of a film that show an enlarged picture: soft beside the other shots. Needs ffmpeg and ffprobe.

    python3 scripts/soft.py film.mp4 [--json]

For films made of footage, on the finished file: a crop hidden inside a plate shows in no number of the page. Four pictures
a second, cut into tiles of 64 px. In each tile that has a texture, the detail between a quarter and a half of the full
resolution is divided by the detail between a sixteenth and an eighth; the value of a picture is the middle one of its
tiles, so that a line of sharp letters over a soft shot does not save it. The film is compared with itself: its sharp
level is the middle of its best quarter.
Measured on two clips enlarged 1.5 / 2 / 2.6 / 3.5 times: 75 / 54 / 34 / 17 % of the value at full size, on average.
    0.5 s or more under 40 % of the sharp level     WARN   (about 2.3 times)
    0.5 s or more under 25 %                         FAIL   (about 3 times)
A pan that blurs everything for less than 0.5 s does not count. A shot out of focus on purpose is listed too: look at it.
Exit 1 on a FAIL, or when there was nothing to measure.
"""
import argparse
import array
import json
import os
import subprocess
import sys
from itertools import groupby
from statistics import median

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe

RATE, TILE, TEXTURE, SPREAD, LONG = 4, 64, 2 * 257, 0.08, 0.5  # TEXTURE: 2 levels of 255, on 16 bits
WARN, FAIL, POOR = 0.40, 0.25, 0.2


def detail(path):
    """One value per picture, None where too little of it has a texture."""
    info = probe(path)
    w, h = (info[k] - info[k] % 16 for k in ("width", "height"))
    gw, gh = max(1, w // TILE), max(1, h // TILE)
    band = f"blend=all_mode=difference,scale={gw}:{gh}:flags=area"
    graph = (f"[0:v]fps={RATE},crop={w}:{h},format=gray16le,split=4[a][b][c][d];"
             + "".join(f"[{x}]scale={w // k}:{h // k}:flags=lanczos,scale={w}:{h}:flags=lanczos[{x}{k}];" for x, k in (("a", 2), ("b", 4), ("c", 8), ("d", 16)))
             + f"[a2][b4]{band}[fine];[c8][d16]{band}[coarse];[fine][coarse]vstack")
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-an", "-filter_complex", graph, "-f", "rawvideo", "-pix_fmt", "gray16le", "-"], capture_output=True)
    if r.returncode or not r.stdout:
        sys.exit(f"soft: nothing measured on {path}: {r.stderr.decode(errors='replace').strip() or 'no picture'}")
    v, n, out = array.array("H", r.stdout), gw * gh, []
    for i in range(0, len(v) - 2 * n + 1, 2 * n):
        q = [f / c for f, c in zip(v[i:i + n], v[i + n:i + 2 * n]) if c > TEXTURE]
        out.append(median(q) if len(q) >= max(1, SPREAD * n) else None)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--json", action="store_true")
    o = ap.parse_args()
    if not os.path.exists(o.video):
        sys.exit(f"soft: {o.video} not found")
    v = detail(o.video)
    seen = sorted((x for x in v if x is not None), reverse=True)
    sharp = median(seen[:max(1, len(seen) // 4)]) if seen else 0
    found, i = [], 0
    for low, group in groupby(x is not None and x < WARN * sharp for x in v):
        j = i + len(list(group))
        if low and (j - i) / RATE >= LONG:
            share = median(v[i:j]) / sharp
            found.append({"level": "FAIL" if share < FAIL else "WARN", "from": i / RATE, "to": j / RATE, "share": round(share, 2)})
        i = j
    if o.json:
        print(json.dumps({"sharp": round(sharp, 3), "detail": [x and round(x, 3) for x in v], "soft": found}))
    elif not seen:
        print("soft: no texture to measure in this film: is there footage in it?")
    else:
        for f in found:
            print(f"{f['level']} {f['from']:.1f}-{f['to']:.1f} s: {100 * f['share']:.0f} % of the detail of the sharpest shots: a crop too tight? Take a closer moment of the clip, or show it smaller")
        if sharp < POOR:
            print(f"WARN no shot has fine detail ({sharp:.2f}, a sharp clip has 0.4 to 1.2): an enlarged clip, or one out of focus")
        elif not found:
            print("ok   no shot is much softer than the others")
    return 1 if not seen or any(f["level"] == "FAIL" for f in found) else 0


if __name__ == "__main__":
    sys.exit(main())
