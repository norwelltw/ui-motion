#!/usr/bin/env python3
"""Lift what stands before a plain ground out of a filmed shot, whatever the camera does, so that words pass behind it.

    python3 scripts/lift.py assets/plate.mp4 --out assets/front.webm [--from 2 --to 6] [--low 14 --high 40]

A plain ground: a sky, a stretch of water, a wall, snow, the dark. At every picture its colours are worked out as if nothing
stood before it, and what differs from it is the subject: a bird, a branch, a boat, a mast, a hand. For people before any
ground: npx hyperframes remove-background plate.mp4 -o assets/front.webm.
Writes a video with a transparent ground, picture for picture that of the plate, and front.jpg beside it: the subject over a
flat grey, to be looked at. In the page: the plate, the words, then front.webm, same size, same data-start.
--low: under this distance from the ground (grey levels) all is ground; --high: over it all is subject; between the two it is
half seen, as a wing that moves or a thin branch. Ground left in it: raise --low. Subject eaten: lower --high.
Needs opencv-python and ffmpeg (libvpx-vp9).
"""
import argparse
import os
import subprocess
import sys

try:
    import cv2
    import numpy as np
except ImportError:
    sys.exit("lift: needs OpenCV (python3 -m pip install opencv-python)")
np.seterr(all="ignore")  # numpy 2.0 on a Mac warns of a division by zero in products that have none
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe

SMALL = (160, 90)
X, Y = (v.ravel() for v in np.meshgrid(np.linspace(-1, 1, SMALL[0]), np.linspace(-1, 1, SMALL[1])))
TERMS = np.stack([X ** i * Y ** j for i in range(4) for j in range(4 - i)], axis=1)  # ten numbers a colour: a gradient, never a thing


def ground(img, was):
    """The plain ground of a picture: the ten numbers of each colour, and the share of the picture that follows them."""
    small = cv2.resize(img, SMALL, interpolation=cv2.INTER_AREA).astype(np.float64)
    edge = np.sqrt(sum(cv2.Sobel(small, cv2.CV_64F, *d) ** 2 for d in ((1, 0), (0, 1))).sum(axis=2)).ravel()
    flat, px = 1 / (1 + (edge / (np.median(edge) + 1)) ** 2), small.reshape(-1, 3)
    w = flat if was is None else flat / (1 + (np.linalg.norm(px - TERMS @ was, axis=1) / 10) ** 2) ** 2
    for _ in range(12):
        c = np.linalg.solve(TERMS.T @ (TERMS * w[:, None]) + 1e-6 * np.eye(10), TERMS.T @ (px * w[:, None]))
        off = np.linalg.norm(px - TERMS @ c, axis=1)
        w = flat / (1 + (off / max(3.0, 1.5 * np.median(off))) ** 2) ** 2
    return c, float((off < 12).mean())


def lifted(img, coef, low, high):
    """(colours of the subject alone, how much of it there is) for each pixel."""
    back = cv2.resize((TERMS @ coef).reshape(SMALL[1], SMALL[0], 3).astype(np.float32), img.shape[1::-1], interpolation=cv2.INTER_CUBIC)
    full = img.astype(np.float32)
    far = np.sqrt(((cv2.GaussianBlur(full, (0, 0), 0.8) - back) ** 2).sum(axis=2))  # the grain of the clip is not a thing
    a = np.clip((far - low) / (high - low), 0, 1)
    a = a * a * (3 - 2 * a)
    n, label, stat, _ = cv2.connectedComponentsWithStats((a > 0.1).astype(np.uint8), connectivity=8)
    a[(stat[:, cv2.CC_STAT_AREA] < 4e-5 * a.size)[label]] = 0  # specks
    own = back + (full - back) / np.maximum(a, 0.2)[..., None]  # without the ground that shines through: no halo over a letter
    return np.where(a[..., None] > 0, np.clip(own, 0, 255), full).astype(np.uint8), (a * 255 + 0.5).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clip")
    ap.add_argument("--out", default="front.webm")
    ap.add_argument("--from", dest="start", type=float, default=0)
    ap.add_argument("--to", dest="end", type=float, default=1e9)
    ap.add_argument("--low", type=float, default=14)
    ap.add_argument("--high", type=float, default=40)
    o = ap.parse_args()
    fps, cap = probe(o.clip)["fps"], cv2.VideoCapture(o.clip)
    first, last, n, out, coef, plain, cells = round(o.start * fps), round(o.end * fps), 0, None, None, [], []
    while n < last:
        ok, img = cap.read()
        if not ok:
            break
        n += 1
        if n <= first:
            continue
        if out is None:
            h, w = img.shape[:2]
            out = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra", "-s", f"{w}x{h}", "-r", f"{fps:.6f}", "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p",
                                    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-crf", "18", "-b:v", "0", "-g", "30", "-auto-alt-ref", "0", "-row-mt", "1", "-deadline", "realtime", "-cpu-used", "5", o.out], stdin=subprocess.PIPE)
        now, share = ground(img, coef)
        coef = now if coef is None else 0.5 * coef + 0.5 * now
        plain.append(share)
        own, a = lifted(img, coef, o.low, o.high)
        out.stdin.write(np.dstack([own, a]).tobytes())
        k = a[..., None] / 255
        cells.append(cv2.resize((own * k + 128 * (1 - k)).astype(np.uint8), (640, round(640 * h / w)), interpolation=cv2.INTER_AREA))
    if out is None:
        sys.exit("lift: no picture between --from and --to")
    out.stdin.close()
    if out.wait():
        sys.exit("lift: ffmpeg could not write the video (libvpx-vp9 is needed)")
    sheet, pick = os.path.splitext(o.out)[0] + ".jpg", [cells[i] for i in np.linspace(0, len(cells) - 1, 6).round().astype(int)]
    cv2.imwrite(sheet, np.vstack([np.hstack(pick[:3]), np.hstack(pick[3:])]))
    share = float(np.median(plain))
    print(f"{o.out}: {len(cells)} pictures from {first / fps:.2f} s, plain ground over {100 * share:.0f} % of the frame. Look at {sheet}: the grey must be clean, the subject whole")
    if share < 0.35:
        print("  NOT A PLAIN GROUND: what is lifted here is most of the picture. Another stretch, or words that stand in front")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
