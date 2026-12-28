#!/usr/bin/env python3
"""Give an object that was not filmed the blacks, the whites, the colour and the softness of the shot it is put in.

    python3 scripts/settle.py assets/bell.png --plate assets/plate.mp4 --at 3.1 --box 1210,640,380 [--light 0.5]

An object cut out of a photograph, or rendered, has blacks deeper than the haze of a shot, whites and colours stronger than
anything in it, and edges twice as sharp: that is what "stuck on" means, and no shadow under it makes up for it. Here its black
becomes the darkest tone of the shot and its white the lightest, with their tint; its colour goes no further than the strongest
one filmed; it is brought to its size on the screen and blurred until its edges are as wide as those around it.
--box: x, y and width of the object in pixels of the plate. --light: the share of the light of the shot that falls there, 1 in
the sun, about 0.5 in the shade. Writes <name>.settled.png, that wide (lay it at its own size), and beside it
<name>.settled.jpg, before and after, in the shot. Look at that one. The side its light comes from, its shadow and its contact
with what it touches stay your work.
Needs opencv-python and ffmpeg. Exit 2 when the time or the box is out of the plate.
"""
import argparse
import math
import os
import subprocess
import sys

try:
    import cv2
    import numpy as np
except ImportError:
    sys.exit("settle: needs OpenCV (python3 -m pip install opencv-python)")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe

ENDS, STRONGEST, CLEAR, ENOUGH, SHARP = 1, 99.5, 40, 60, 90  # % of the frame taken for its black and its white; % of its colours; an edge; how many; the sharpest of them
WIDTHS = np.arange(0.3, 6, 0.02)
RISE = np.array([math.erf(1 / (w * math.sqrt(2))) for w in WIDTHS])  # what a step blurred by w keeps of its height over two pixels


def grey(img):
    return (img * np.float32([0.114, 0.587, 0.299])).sum(axis=-1)


def frames(path, at, n):
    size = probe(path)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{at:.3f}", "-i", path, "-an", "-frames:v", str(n), "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, size["height"], size["width"], 3).astype(np.float32)


def width_of_edges(img):
    """The blur, in pixels, of the sharpest edges of a picture; None when it has too few."""
    tone = grey(img.astype(np.float32))
    span = cv2.dilate(tone, np.ones((9, 9))) - cv2.erode(tone, np.ones((9, 9)))
    slope = np.hypot(cv2.Sobel(tone, cv2.CV_32F, 1, 0), cv2.Sobel(tone, cv2.CV_32F, 0, 1)) / 4
    edge = (slope >= cv2.dilate(slope, np.ones((3, 3))) - 1e-3) & (span > CLEAR)
    if edge.sum() < ENOUGH:
        return None
    return float(np.interp(-np.percentile(slope[edge] / span[edge], SHARP), -RISE, WIDTHS))


def colour(img, where):
    lab = cv2.cvtColor(np.clip(img, 0, 255).astype(np.float32) / 255, cv2.COLOR_BGR2LAB)
    return float(np.percentile(np.hypot(lab[..., 1], lab[..., 2])[where], STRONGEST))


def ends(img):
    """The mean colour of the darkest and of the lightest hundredth of a picture."""
    flat = img.reshape(-1, 3)
    tone = grey(flat)
    return [flat[pick].mean(axis=0) for pick in (tone <= np.percentile(tone, ENDS), tone >= np.percentile(tone, 100 - ENDS))]


def lay(shot, rgb, alpha, x, y):
    out, h, w = shot.copy(), *alpha.shape
    x0, y0, x1, y1 = max(0, x), max(0, y), min(shot.shape[1], x + w), min(shot.shape[0], y + h)
    a = alpha[y0 - y:y1 - y, x0 - x:x1 - x, None]
    out[y0:y1, x0:x1] = out[y0:y1, x0:x1] * (1 - a) + rgb[y0 - y:y1 - y, x0 - x:x1 - x] * a
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("thing", help="a PNG with a transparent ground")
    ap.add_argument("--plate", required=True)
    ap.add_argument("--at", type=float, required=True, help="a second of the plate at which the object is in it")
    ap.add_argument("--box", required=True, help="x,y,width of the object, in pixels of the plate")
    ap.add_argument("--light", type=float, default=1, help="the share of the light of the shot that falls there: 1 in the sun, about 0.5 in the shade")
    ap.add_argument("-o", "--out")
    o = ap.parse_args()
    for f in (o.thing, o.plate):
        if not os.path.isfile(f):
            ap.error(f"no file {f}")
    png = cv2.imread(o.thing, cv2.IMREAD_UNCHANGED)
    if png is None or png.ndim != 3 or png.shape[2] != 4:
        ap.error(f"{o.thing} has no transparent ground: cut the object out first (scripts/things.mjs)")
    size = probe(o.plate)
    try:
        x, y, w = (round(float(v)) for v in o.box.split(","))
    except ValueError:
        ap.error("--box is x,y,width")
    h = round(png.shape[0] * w / png.shape[1])
    if w < 8 or x + w <= 0 or y + h <= 0 or x + w / 2 > size["width"] or y + h / 2 > size["height"]:
        ap.error(f"the box {o.box} is out of a plate of {size['width']}x{size['height']}")
    if not 0 <= o.at < size["duration"]:
        ap.error(f"{o.at:g} s is not in the plate ({size['duration']:g} s)")

    shots = frames(o.plate, min(o.at, max(0, size["duration"] - 0.15)), 2)
    shot = shots[0]
    alpha = png[..., 3].astype(np.float32) / 255
    solid = png[..., :3].astype(np.float32) * alpha[..., None]
    how = cv2.INTER_AREA if w < png.shape[1] else cv2.INTER_CUBIC
    alpha, solid = np.clip(cv2.resize(alpha, (w, h), interpolation=how), 0, 1), cv2.resize(solid, (w, h), interpolation=how)
    plain = np.clip(solid / np.maximum(alpha, 1e-3)[..., None], 0, 255)
    there = alpha > 0.5
    if not there.any():
        ap.error(f"{o.thing} is empty")

    dark, light = ends(shot)
    rgb = dark + plain / 255 * (light - dark) * o.light
    most, had = colour(shot, np.ones(shot.shape[:2], bool)), colour(plain, there)
    now = colour(rgb, there)
    if now > most:
        tone = grey(rgb)[..., None]
        rgb = tone + (rgb - tone) * (most / now)

    # the edges around it say how far it is from the lens; the whole frame when there are too few
    near = shot[max(0, y - h):y + 2 * h, max(0, x - w):x + 2 * w]
    soft = width_of_edges(near) or width_of_edges(shot) or 0.5
    own = width_of_edges(lay(np.full((h + 16, w + 16, 3), 128, np.float32), plain, alpha, 8, 8)) or 0.4
    blur, a2 = math.sqrt(max(0, soft ** 2 - own ** 2)), alpha
    if blur > 0.2:
        body = cv2.GaussianBlur(rgb * alpha[..., None], (0, 0), blur)
        a2 = cv2.GaussianBlur(alpha, (0, 0), blur)
        rgb = body / np.maximum(a2, 1e-3)[..., None]
    rgb = np.clip(rgb, 0, 255)

    out = o.out or os.path.splitext(o.thing)[0] + ".settled.png"
    view = os.path.splitext(out)[0] + ".jpg"
    cv2.imwrite(out, np.dstack([rgb, a2 * 255]).round().astype(np.uint8))
    x0, y0, x1, y1 = max(0, x - w // 2), max(0, y - h // 2), min(size["width"], x + w + w // 2), min(size["height"], y + h + h // 2)
    pair = [lay(shot, *p, x, y)[y0:y1, x0:x1] for p in ((plain, alpha), (rgb, a2))]
    cv2.imwrite(view, np.hstack([pair[0], np.full((y1 - y0, 8, 3), 255, np.float32), pair[1]]).round().astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])

    print(f"{out}: {w}x{h}, for {x},{y}")
    print(f"  blacks at {grey(dark):.0f}, whites at {grey(dark + (light - dark) * o.light):.0f} of 255 (the shot goes from {grey(dark):.0f} to {grey(light):.0f})")
    print(f"  colour {had:.0f} -> {min(now, most):.0f} (the strongest in the shot: {most:.0f})")
    print(f"  edges {own:.1f} -> {max(own, soft):.1f} px wide")
    noise = float(np.median(np.abs(cv2.Laplacian(shots[-1] - shot, cv2.CV_32F)))) if len(shots) > 1 else 0
    if noise > 2:
        print("  the shot has a grain that moves: the grain of the film goes over this object too")
    if max(a2[0].max(), a2[-1].max(), a2[:, 0].max(), a2[:, -1].max()) > 0.1:
        print("  the object touches the edge of its picture and is cut there: leave some empty pixels around it")
    print(f"  look at {view}: before, after. Then its shadow and its light, from the side of the place")


if __name__ == "__main__":
    main()
