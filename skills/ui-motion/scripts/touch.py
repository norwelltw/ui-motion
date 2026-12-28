#!/usr/bin/env python3
"""Where a filmed thing is at every picture, so that words give way when it reaches them: a lorry, a hand, a door, a ball.

    python3 scripts/touch.py assets/plate.mp4 --out assets/lorry.js [--from 2 --to 6] [--still 0.4] [--in "0,300 1920,1080"] [--front assets/lorry.webm]

A camera that stays, on a tripod or in a hand: the place is what remains through the clip, and what differs from it is the
thing. --still: a second at which it is not there yet, when it stays too long in one spot. --in: two corners, in pixels of the
clip; nothing is looked for outside: say it when leaves, water or somebody else move too. A camera that travels: give the thing already cut out, on a transparent video (front.webm of scripts/lift.py, or npx hyperframes
remove-background); it is read from its alpha.
Writes TOUCH.lorry for kTouch (kit/type.js), which knocks each letter over at the picture where the thing covers it, and lorry.jpg
beside it: twelve pictures, the thing outlined in red. Look at it: all of the thing, and nothing else. Too much: raise --low.
--front: the thing alone too, on a transparent video, picture for picture that of the stretch: plate, words, then this one, and
it walks before the letters. Look at lorry-front.jpg: the grey must be clean, the thing whole.
Run it on the file the film plays, never on the clip it came from. Needs opencv-python and ffmpeg.
"""
import argparse
import base64
import json
import os
import re
import subprocess
import sys

try:
    import cv2
    import numpy as np
except ImportError:
    sys.exit("touch: needs OpenCV (python3 -m pip install opencv-python)")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe

WIDE, GRID, MOVES, HAND = 480, 96, 0.45, 0.08  # pixels looked at, cells written, share of the picture that differs from the place when the camera moves, how far a hand drifts
TRAVELS = "touch: the camera moves, or most of the picture does: nothing stands still behind the thing. Hold the camera (references/footage.md, §4), or give the thing already cut out (scripts/lift.py)"


def frames(path, w, h, alpha):
    """Every picture, small: its colours, or its alpha."""
    form, size = ("gray", w * h) if alpha else ("bgr24", w * h * 3)
    cmd = ["ffmpeg", "-v", "error", *(["-c:v", "libvpx-vp9"] if alpha else []), "-i", path, "-map", "0:v:0", "-vf", ("alphaextract," if alpha else "") + f"scale={w}:{h}:flags=area", "-f", "rawvideo", "-pix_fmt", form, "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    while len(raw := p.stdout.read(size)) == size:
        yield np.frombuffer(raw, np.uint8).reshape((h, w) if alpha else (h, w, 3))
    p.stdout.close()
    p.wait()


def has_alpha(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name:stream_tags=alpha_mode", "-of", "json", path], capture_output=True, text=True)
    s = (json.loads(r.stdout or "{}").get("streams") or [{}])[0]
    return "1" in {str(v) for v in s.get("tags", {}).values()}


def whole(mask, least):
    """The thing without the grain around it nor the holes in it."""
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    mask = cv2.morphologyEx(cv2.morphologyEx(mask, cv2.MORPH_OPEN, k), cv2.MORPH_CLOSE, k, iterations=2)
    n, tag, stats, _ = cv2.connectedComponentsWithStats(mask)
    return np.isin(tag, [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] >= least]).astype(np.uint8)


def held(look, k):
    """For every picture, the move that lays it on picture k: a hand that breathes. Exits when the camera travels."""
    grey = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in look]
    p0 = cv2.goodFeaturesToTrack(grey[k], 700, 0.01, 7)
    moves = [None] * len(look)
    if p0 is None or len(p0) < 20:
        return [np.eye(2, 3)] * len(look)  # a bare wall: nothing says that the camera moved
    for order in (range(k, len(look)), range(k, -1, -1)):
        A = np.eye(2, 3)
        for i in order:
            guess = cv2.transform(p0, A).astype(np.float32)
            p, ok, _ = cv2.calcOpticalFlowPyrLK(grey[k], grey[i], p0, guess, winSize=(21, 21), maxLevel=3, flags=cv2.OPTFLOW_USE_INITIAL_FLOW)
            ok = ok.ravel() == 1
            B, good = cv2.estimateAffinePartial2D(p0[ok], p[ok], ransacReprojThreshold=2.0) if ok.sum() > 12 else (None, None)
            if B is None or good.sum() < 0.15 * len(p0) or np.abs(B[:, 2] + (B[:, :2] - np.eye(2)) @ [WIDE / 2, grey[k].shape[0] / 2]).max() > HAND * WIDE:
                sys.exit(TRAVELS)
            A = moves[i] = B
    return moves


def cut_out(clip, out, fps, W, H, first, masks, few, hand, low):
    """The thing on a transparent video: in the place its silhouette gives, what differs from the ground behind it, at full size."""
    z, cap, laid, (h, w) = W / WIDE, cv2.VideoCapture(clip), [], masks[0].shape
    full = lambda A: np.hstack([A[:, :2], A[:, 2:] * z + (z - 1) / 2 * (np.eye(2) - A[:, :2]) @ np.ones((2, 1))])
    turn = lambda img, A, inv: cv2.warpAffine(img, full(A), (W, H), flags=cv2.INTER_LINEAR | (cv2.WARP_INVERSE_MAP if inv else 0), borderMode=cv2.BORDER_REPLICATE)
    for i in [few[j] for j in np.linspace(0, len(few) - 1, min(15, len(few))).round().astype(int)]:
        cap.set(cv2.CAP_PROP_POS_FRAMES, i)
        laid.append(turn(cap.read()[1], hand[i], True))
    place = np.median(np.stack(laid), axis=0).astype(np.uint8)
    near = np.ones((round(1.5 * z) * 2 + 1,) * 2, np.uint8)
    top, under, round_ = cv2.dilate(place, near), cv2.erode(place, near), lambda px: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (px * 2 + 1,) * 2)
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgra", "-s", f"{W}x{H}", "-r", f"{fps:.6f}", "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p",
                          "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-crf", "18", "-b:v", "0", "-g", "30", "-auto-alt-ref", "0", "-row-mt", "1", "-deadline", "realtime", "-cpu-used", "5", out], stdin=subprocess.PIPE)
    cap.set(cv2.CAP_PROP_POS_FRAMES, first)
    cells = []
    for i, m in enumerate(masks):
        img, A = cap.read()[1], hand[first + i]
        big = cv2.GaussianBlur(cv2.resize(m * 255, (W, H), interpolation=cv2.INTER_CUBIC), (0, 0), z / 2)
        core, zone = cv2.erode((big > 127).astype(np.uint8), round_(round(1.5 * z))), cv2.dilate((big > 127).astype(np.uint8), round_(round(2 * z)))
        f = img.astype(np.int16)
        off = np.maximum(f - turn(top, A, False), turn(under, A, False).astype(np.int16) - f).max(axis=2).astype(np.float32)
        off = cv2.GaussianBlur(off, (0, 0), 1)
        far = float(np.median(off[core > 0])) if core.any() else 0  # how far from the ground the thing is: its shadow on it is much nearer
        a0, a1 = max(0.45 * low, 0.2 * far), max(1.25 * low, 0.45 * far)
        edge = np.clip((off - a0) / (a1 - a0), 0, 1) * zone
        # where the ground happens to have its colour, the thing is still whole; between two legs the ground is the ground
        s, e = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32), cv2.resize(edge, (w, h), interpolation=cv2.INTER_AREA)
        near_by = cv2.GaussianBlur(s * e[..., None], (0, 0), 4) / (cv2.GaussianBlur(e, (0, 0), 4)[..., None] + 1e-3)
        same = cv2.resize((np.abs(s - near_by).max(axis=2) < a0).astype(np.float32), (W, H)) * core
        a = cv2.GaussianBlur(np.maximum(edge, same).astype(np.float32), (0, 0), 0.8)
        p.stdin.write(np.dstack([img, np.uint8(a * 255)]).tobytes())
        if i in np.linspace(0, len(masks) - 1, 6).round():
            cells.append(cv2.resize((img * a[..., None] + 128 * (1 - a[..., None])).astype(np.uint8), (640, round(640 * H / W)), interpolation=cv2.INTER_AREA))
    p.stdin.close()
    if p.wait():
        sys.exit("touch: ffmpeg could not write the video (libvpx-vp9 is needed)")
    cells += [cells[-1]] * (6 - len(cells))
    cv2.imwrite(os.path.splitext(out)[0] + "-front.jpg", np.vstack([np.hstack(cells[:3]), np.hstack(cells[3:6])]))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clip")
    ap.add_argument("--out", default="touch.js")
    ap.add_argument("--from", dest="start", type=float, default=0)
    ap.add_argument("--to", dest="end", type=float, default=1e9)
    ap.add_argument("--still", type=float)
    ap.add_argument("--in", dest="inside")
    ap.add_argument("--low", type=float, default=26)
    ap.add_argument("--front")
    o = ap.parse_args()
    if not os.path.exists(o.clip):
        sys.exit(f"touch: {o.clip} not found")
    info, alpha = probe(o.clip), has_alpha(o.clip)
    fps, W, H = info["fps"], info["width"], info["height"]
    if alpha and o.front:
        sys.exit(f"touch: {o.clip} is already cut out: it is the --front")
    w, h = WIDE, round(WIDE * H / W)
    gw, gh = GRID, round(GRID * H / W)
    first, last = round(o.start * fps), round(o.end * fps)
    look = [f for i, f in enumerate(frames(o.clip, w, h, alpha)) if first <= i <= last or not alpha]
    kept = look if alpha else look[first:last + 1]
    if not kept:
        sys.exit("touch: no picture between --from and --to")
    if alpha:
        masks = [(f > 127).astype(np.uint8) for f in kept]
    else:
        k = len(look) // 2 if o.still is None else min(len(look) - 1, round(o.still * fps))
        some = [first + i for i in range(len(kept))] if o.still is not None else list(range(len(look)))
        hand = dict(zip(some := sorted({*some, k, *range(max(0, k - 2), min(len(look), k + 3))}), held([look[i] for i in some], some.index(k))))
        laid = lambda i: cv2.warpAffine(look[i], hand[i], (w, h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
        few = [some[j] for j in np.linspace(0, len(some) - 1, min(60, len(some))).round().astype(int)] if o.still is None else range(max(0, k - 2), min(len(look), k + 3))
        place = cv2.GaussianBlur(np.median(np.stack([laid(i) for i in few]), axis=0).astype(np.float32), (0, 0), 1)
        near = np.ones((5, 5), np.uint8)
        top, low, masks = cv2.dilate(place, near), cv2.erode(place, near), []
        for i in range(first, first + len(kept)):
            f = cv2.GaussianBlur(laid(i).astype(np.float32), (0, 0), 1)
            f -= np.median(f - place, axis=(0, 1))  # a light that breathes is not a thing
            m = (np.maximum(f - top, low - f).max(axis=2) > o.low).astype(np.uint8)  # an edge two pixels aside is not one either
            masks.append(cv2.warpAffine(m, hand[i], (w, h), flags=cv2.INTER_NEAREST))
        if np.median([m.mean() for m in masks]) > MOVES:
            sys.exit(TRAVELS)
    if o.inside:
        n = [float(v) for v in re.findall(r"-?\d+(?:\.\d+)?", o.inside)]
        if len(n) != 4:
            sys.exit('touch: --in takes two corners: "x,y x,y"')
        only = np.zeros((h, w), np.uint8)
        x0, y0, x1, y1 = (round(max(0, v) * w / W) for v in n)
        only[y0:y1, x0:x1] = 1
        masks = [m & only for m in masks]
    masks = [whole(m, 0.0008 * w * h) for m in masks]
    if not any(m.any() for m in masks):
        sys.exit("touch: nothing moves there: lower --low, or give --still, a second at which the thing is not in the picture")
    if o.front:
        cut_out(o.clip, o.front, fps, W, H, first, masks, list(few), hand, o.low)
    cells = np.stack([cv2.resize(m.astype(np.float32), (gw, gh), interpolation=cv2.INTER_AREA) >= 0.4 for m in masks])
    name = re.sub(r"\W", "_", os.path.splitext(os.path.basename(o.out))[0])
    data = {"fps": round(fps, 4), "from": round(first / fps, 4), "w": gw, "h": gh, "s": base64.b64encode(np.packbits(cells.ravel()).tobytes()).decode()}
    with open(o.out, "w", encoding="utf-8") as f:
        f.write(f"window.TOUCH = Object.assign(window.TOUCH || {{}}, {{ {name}: {json.dumps(data, separators=(',', ':'))} }});\n")
    seen = [i for i, m in enumerate(masks) if m.any()]
    tiles = []
    for i in np.linspace(seen[0], seen[-1], 12).round().astype(int):
        img = cv2.cvtColor(kept[i], cv2.COLOR_GRAY2BGR) if alpha else kept[i].copy()
        cv2.drawContours(img, cv2.findContours(masks[i], cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0], -1, (0, 0, 255), 2)
        cv2.putText(img, f"{(first + i) / fps:.2f}", (8, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
        tiles.append(img)
    sheet = os.path.splitext(o.out)[0] + ".jpg"
    cv2.imwrite(sheet, np.vstack([np.hstack(tiles[i:i + 4]) for i in range(0, 12, 4)]))
    print(f"{o.out}: TOUCH.{name}, {len(masks)} pictures, seen from {(first + seen[0]) / fps:.2f} to {(first + seen[-1]) / fps:.2f} s of the clip. Look at {sheet}: all of the thing, and nothing else")
    print(f'  <script src="{o.out}"></script>, then kTouch(tl, "#line", TOUCH.{name}, t, {{ plate: "#plate" }});   t: the second of the film that shows {first / fps:.2f} s of the clip')
    if o.front:
        print(f"  {o.front}: the thing alone, from {first / fps:.2f} s of the clip. Look at {os.path.splitext(o.front)[0]}-front.jpg")
    return 0


if __name__ == "__main__":
    sys.exit(main())
