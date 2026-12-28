#!/usr/bin/env python3
"""Bring an HDR clip (HLG or PQ: what an iPhone films by default) to the colours of the film, BT.709.

    python3 scripts/sdr.py in.mov assets/clip.mp4 [--light 1.0]

Put as it is on a page, such a clip is grey and washed, or its lights burn. Here the light it stands for is worked out, a
white wall keeps its place, what is brighter (a lamp, the sun on water) is folded under white and keeps its colour, and
colours that BT.709 cannot hold lose saturation, not hue. --light: 1.2 for a clip filmed dark, 0.8 for one filmed bright.
Same pictures, same speed, same sound. A clip that is not HDR is left alone: nothing is written, exit 1. Needs ffmpeg and ffprobe.
"""
import argparse
import math
import os
import subprocess
import sys
import tempfile

HDR = {"arib-std-b67": "HLG", "smpte2084": "PQ"}
N, WHITE, KNEE = 33, 203.0, 0.55  # points a side of the table; nits of a white wall (ITU-R BT.2408); above this share of white, lights are folded
LUMA = (0.2627, 0.6780, 0.0593)
TO_709 = ((1.6605, -0.5876, -0.0728), (-0.1246, 1.1329, -0.0083), (-0.0182, -0.1006, 1.1187))


def transfer(path):
    """What the file says of its light: arib-std-b67, smpte2084, bt709, unknown."""
    return subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=color_transfer", "-of", "default=nw=1:nk=1", path], capture_output=True, text=True).stdout.strip()


def nits(rgb, kind):
    """The light on a screen of 1000 nits, for three signals between 0 and 1 (ITU-R BT.2100)."""
    if kind == "PQ":
        def eotf(v):
            p = v ** (1 / 78.84375)
            return 10000 * (max(p - 0.8359375, 0) / (18.8515625 - 18.6875 * p)) ** (1 / 0.1593017578125)
        return [eotf(v) for v in rgb]
    scene = [v * v / 3 if v <= 0.5 else (math.exp((v - 0.55991073) / 0.17883277) + 0.28466892) / 12 for v in rgb]
    y = sum(k * v for k, v in zip(LUMA, scene))
    return [1000 * y ** 0.2 * v for v in scene] if y > 0 else [0, 0, 0]


def fold(v, top):
    """Straight up to KNEE, then a curve that reaches 1 when the light is at its highest."""
    if v <= KNEE:
        return v
    x, m = (v - KNEE) / (1 - KNEE), (top - KNEE) / (1 - KNEE)
    return min(1.0, KNEE + (1 - KNEE) * x * (1 + x / (m * m)) / (1 + x))


def colour(rgb, kind, light=1.0):
    lit = [light * v / WHITE for v in nits(rgb, kind)]
    v = [sum(k * c for k, c in zip(row, lit)) for row in TO_709]
    y = max(1e-9, sum(k * c for k, c in zip(LUMA, lit)))
    if min(v) < 0:  # outside of BT.709: towards its own grey until it fits
        s = y / (y - min(v))
        v = [y + s * (c - y) for c in v]
    top, big = light * 1000 / WHITE, max(v)
    if big > 0:  # one factor for the three keeps the colour of a flame, a curve for each lets a lamp go white: some of both
        whole = fold(big, top) / big
        v = [0.6 * c * whole + 0.4 * fold(c, top) for c in v]
    return [min(1.0, max(0.0, c)) ** (1 / 2.2) for c in v]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clip")
    ap.add_argument("out")
    ap.add_argument("--light", type=float, default=1.0)
    o = ap.parse_args()
    kind = HDR.get(transfer(o.clip))
    if not kind:
        sys.exit(f"sdr: {o.clip} is not HDR, use it as it is")
    os.makedirs(os.path.dirname(os.path.abspath(o.out)), exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        with open(os.path.join(tmp, "to709.cube"), "w", encoding="ascii") as f:
            f.write(f"LUT_3D_SIZE {N}\n")
            for b in range(N):
                for g in range(N):
                    for r in range(N):
                        f.write("%.5f %.5f %.5f\n" % tuple(colour([c / (N - 1) for c in (r, g, b)], kind, o.light)))
        vf = "scale=in_color_matrix=bt2020:out_range=pc,format=gbrp10le,lut3d=to709.cube,setparams=color_primaries=bt709:color_trc=bt709,sidedata=mode=delete,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", os.path.abspath(o.clip), "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1", "-vf", vf, "-fps_mode", "passthrough",
                        "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-g", "30", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-c:a", "aac", "-b:a", "256k", os.path.abspath(o.out)], check=True, cwd=tmp)
    print(f"{o.out}: {kind} brought to BT.709. Look at a still at full size: skins, whites and lamps; --light if the whole is too dark or too bright")


if __name__ == "__main__":
    main()
