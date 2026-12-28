#!/usr/bin/env python3
"""Follow a surface through a filmed shot, so that words stay on it: a wall, a van, a page, the ground, a sign.

    python3 scripts/stick.py assets/plate.mp4 --at 3.2 --quad "410,300 980,340 980,470 410,455" --out assets/side.js [--from 2 --to 5] [--on "x,y x,y x,y x,y"]

--quad: the four corners of the place for the words at the second --at, from the top left, clockwise, in pixels of the clip.
They follow the perspective of the surface: its own edges (a sill, a stripe, a row of bricks) say where they go.
--on: the part of the picture that is followed, when the place itself is bare (paint, sky): more of the same surface.
Writes the four corners at every picture, in pixels of a film --width wide (1920), as STICK.side for kStick (kit/motion.js),
and side.jpg beside it: twelve pictures with the place drawn on them. Look at it: the place must not slide on the surface.
It stops where the surface is lost, says so, and exits 1. Run it on the plate the film plays, never on the clip it came from.
Needs opencv-python and ffprobe.
"""
import argparse
import json
import os
import re
import sys

try:
    import cv2
    import numpy as np
except ImportError:
    sys.exit("stick: needs OpenCV (python3 -m pip install opencv-python)")
np.seterr(all="ignore")  # numpy 2.0 on a Mac warns of a division by zero in products that have none
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe

FEWEST, LK = 14, dict(winSize=(21, 21), maxLevel=4, criteria=(3, 30, 0.01))  # points that must agree on one plane


def corners(text):
    n = [float(x) for x in re.findall(r"-?\d+(?:\.\d+)?", text)]
    if len(n) != 8:
        raise argparse.ArgumentTypeError("four corners, as x,y x,y x,y x,y")
    return np.float32(n).reshape(4, 2)


def move(H, pts):
    return cv2.perspectiveTransform(np.float32(pts).reshape(-1, 1, 2), H).reshape(-1, 2)


def points(img, quad):
    mask = np.zeros(img.shape, np.uint8)
    cv2.fillConvexPoly(mask, np.int32(np.clip(quad, -9000, 9000)), 255)
    p = cv2.goodFeaturesToTrack(img, 800, 0.004, 5, mask=mask)
    if p is None:
        return np.empty((0, 2), np.float32)
    # a point on a plain line slides along it: only those that are held both ways are kept, when there are enough
    p, e = p.reshape(-1, 2), cv2.cornerEigenValsAndVecs(img, 9, 3)
    a, b = e[p[:, 1].astype(int), p[:, 0].astype(int), :2].T
    both = np.minimum(a, b) > 0.06 * np.maximum(a, b)
    return p[both] if both.sum() >= 4 * FEWEST else p


def seen(a, b, p, guess=None):
    """Points of a found again in b, there and back; guess: where they should be."""
    if len(p) < FEWEST:
        return p[:0], p[:0]
    flags = 0 if guess is None else cv2.OPTFLOW_USE_INITIAL_FLOW
    q, ok, _ = cv2.calcOpticalFlowPyrLK(a, b, p.reshape(-1, 1, 2), None if guess is None else guess.reshape(-1, 1, 2).copy(), flags=flags, **LK)
    r, back, _ = cv2.calcOpticalFlowPyrLK(b, a, q, p.reshape(-1, 1, 2).copy(), flags=cv2.OPTFLOW_USE_INITIAL_FLOW, **LK)
    good = (ok.ravel() == 1) & (back.ravel() == 1) & (np.linalg.norm((r - p.reshape(-1, 1, 2)).reshape(-1, 2), axis=1) < 0.7)
    return p[good], q.reshape(-1, 2)[good]


def plane(p, q, limit, ends):
    """The movement of one plane that most of the points agree on, and the share that does; (None, 0) when there is none.
    ends: the corners of the place. Where hardly a point holds them, they go as the points do on the whole, without a tilt of their own."""
    if len(p) < FEWEST:
        return None, 0
    H, ok = cv2.findHomography(p, q, cv2.USAC_MAGSAC, limit, maxIters=4000, confidence=0.999)
    n = 0 if H is None else int(ok.sum())
    if n < FEWEST or n < 0.35 * len(p):
        return None, 0
    p, q = p[ok.ravel() == 1], q[ok.ravel() == 1]
    whole, _ = cv2.estimateAffine2D(p, q, method=cv2.LMEDS)
    if whole is None:
        return None, 0
    src, dst = np.vstack([p, ends]), np.vstack([q, ends @ whole[:, :2].T + whole[:, 2]])
    mid, z = src.mean(axis=0), 1 / max(1.0, float(src.std()))
    T = np.array([[z, 0, -z * mid[0]], [0, z, -z * mid[1]], [0, 0, 1]])
    a, b, x = move(T, src), move(T, dst), (T @ H @ np.linalg.inv(T)).ravel()
    x, pull = x / x[8], np.append(np.ones(n), np.ones(len(ends)))  # a corner weighs one point: nothing where the points are many
    for _ in range(12):  # Gauss-Newton on the eight numbers of the plane; a point that is off counts less
        h, one = x.reshape(3, 3), np.column_stack([a, np.ones(len(a))])
        u = one @ h.T
        at = u[:, :2] / u[:, 2:]
        off = at - b
        w = pull / (1 + (np.linalg.norm(off, axis=1) / (0.5 * limit * z)) ** 2)
        g, zero = one / u[:, 2:], np.zeros_like(one)
        J = np.vstack([np.hstack([g, zero, -g[:, :2] * at[:, :1]]), np.hstack([zero, g, -g[:, :2] * at[:, 1:]])])
        W = np.concatenate([w, w])
        x[:8] -= np.linalg.solve(J.T @ (J * W[:, None]) + 1e-9 * np.eye(8), J.T @ (W * off.T.ravel()))
    return np.linalg.inv(T) @ x.reshape(3, 3) @ T, n / len(ok)


def follow(frames, on, place, fps):
    """Where the plane of `on` goes, from the first picture to each of the next: a list of (3x3, share of points that agree)."""
    path = []
    was, H, size, alone = frames[0], np.eye(3), frames[0].shape[::-1], 0
    key, good = (was, H), (was, H)  # pictures where the plane is known: the one compared with, and the last that agreed
    for now in frames[1:]:
        step, share = plane(*seen(was, now, points(was, move(H, on))), 1.5, move(H, place))
        if step is None:
            break
        H, was, alone = step @ H, now, alone + 1
        # then a known picture is laid where it should be, and what is left is corrected: no drift while one is recognised
        for img, base in (key, good):
            rel = H @ np.linalg.inv(base)
            laid = cv2.warpPerspective(img, rel, size)
            there = cv2.erode(cv2.warpPerspective(np.full_like(img, 255), rel, size), np.ones((15, 15)))
            p = points(laid, move(H, on))
            p = p[there[p[:, 1].astype(int), p[:, 0].astype(int)] == 255]
            fix, held = plane(*seen(laid, now, p, p), 1.5, move(H, place))
            # a real drift is small: a large correction is another thing that looks alike (the next brick, somebody who passes)
            if fix is not None and np.abs(move(fix @ H, place) - move(H, place)).max() < 0.006 * size[0] * alone:
                H, share, alone = fix @ H, held, 0
                break
        H = H / H[2, 2]
        if alone > fps / 3:  # nothing known is recognised any more: what follows would be a guess
            break
        if not alone:
            good = (now, H)
            if not 0.5 < cv2.contourArea(move(H, place)) / max(1.0, cv2.contourArea(move(key[1], place))) < 2:
                key = good
        side = [np.linalg.norm(np.roll(q, -1, axis=0) - q, axis=1) for q in (move(H, place), place)]
        if (side[0] < side[1] / 4).any() or not cv2.isContourConvex(move(H, place)):  # too far, or seen from its edge
            break
        path.append((H, share))
    return path[:len(path) - alone] if alone else path  # the last ones, that no known picture confirms, are a guess


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clip")
    ap.add_argument("--at", type=float, required=True)
    ap.add_argument("--quad", type=corners, required=True)
    ap.add_argument("--on", type=corners)
    ap.add_argument("--from", dest="start", type=float, default=0)
    ap.add_argument("--to", dest="end", type=float, default=1e9)
    ap.add_argument("--width", type=int, default=1920)
    ap.add_argument("--out", default="stick.js")
    o = ap.parse_args()
    info = probe(o.clip)
    fps, name = info["fps"], re.sub(r"\W", "_", os.path.splitext(os.path.basename(o.out))[0])
    cap, look = cv2.VideoCapture(o.clip), []
    first, at = max(0, round(o.start * fps)), round(o.at * fps)
    n = 0
    while n <= round(o.end * fps) and (r := cap.read())[0]:
        if n >= first:
            look.append(cv2.cvtColor(r[1], cv2.COLOR_BGR2GRAY))
        n += 1
    k = at - first
    if not 0 <= k < len(look):
        sys.exit(f"stick: --at {o.at:g} is not between --from and --to, or after the end of the clip")
    near = o.quad.mean(axis=0) + (o.quad - o.quad.mean(axis=0)) * 2
    on = near if o.on is None else o.on
    if len(points(look[k], on)) < 2 * FEWEST:
        sys.exit("stick: nothing to hold on to in this place: give --on, a part of the same surface with edges, letters or grain in it")
    after, before = follow(look[k:], on, o.quad, fps), follow(look[k::-1], on, o.quad, fps)
    path = [H for H, _ in before[::-1]] + [np.eye(3)] + [H for H, _ in after]
    share = min([s for _, s in before + after] or [1])
    quads = np.array([move(H, o.quad) for H in path])
    start, z = first + k - len(before), o.width / look[0].shape[1]
    big = float(np.sqrt(max(cv2.contourArea(np.float32(q)) for q in quads) / cv2.contourArea(o.quad))) * z  # drawn at its largest: sharp all along
    w, h = (big * float(np.linalg.norm(o.quad[a] - o.quad[b]) + np.linalg.norm(o.quad[c] - o.quad[d])) / 2 for a, b, c, d in ((0, 1, 3, 2), (0, 3, 1, 2)))
    data = {"fps": round(fps, 4), "from": round(start / fps, 4), "w": round(w), "h": round(h), "q": [[round(float(v) * z, 2) for v in q.ravel()] for q in quads]}
    with open(o.out, "w", encoding="utf-8") as f:
        f.write(f"window.STICK = Object.assign(window.STICK || {{}}, {{ {name}: {json.dumps(data, separators=(',', ':'))} }});\n")
    cells = []
    for i in np.linspace(0, len(quads) - 1, 12).round().astype(int):
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(start + i))
        ok, img = cap.read()
        if ok:
            cv2.polylines(img, [np.int32(np.clip(quads[i], -9000, 9000))], True, (0, 0, 255), max(2, img.shape[1] // 480), cv2.LINE_AA)
            cells.append(cv2.resize(img, (640, round(640 * img.shape[0] / img.shape[1])), interpolation=cv2.INTER_AREA))
    cells += [np.zeros_like(cells[0])] * (-len(cells) % 4)
    sheet = os.path.splitext(o.out)[0] + ".jpg"
    cv2.imwrite(sheet, np.vstack([np.hstack(cells[i:i + 4]) for i in range(0, len(cells), 4)]))
    stop = start + len(quads) - 1
    print(f"{o.out}: STICK.{name}, {len(quads)} pictures from {start / fps:.2f} to {stop / fps:.2f} s, {100 * share:.0f} % of the points agree at the worst. Look at {sheet}")
    print(f"""  <script src="{o.out}"></script>, <p id="{name}">the words</p> beside the video, in the same wrapper, then kStick(tl, "#{name}", STICK.{name}, t);
  t: the second of the film that shows {start / fps:.2f} s of the clip. The words are set in a box of {w:.0f} x {h:.0f} px, laid on the place""")
    lost = [f"{'before' if s < 0 else 'after'} {t / fps:.2f} s" for s, t, gone in ((-1, start, len(before) < k), (1, stop, len(after) < len(look) - 1 - k)) if gone]
    if lost:
        print(f"  LOST {' and '.join(lost)}: there the surface leaves the picture, is hidden, blurs or is too small. End the words there, or give --on a larger part of it")
    return 1 if lost else 0


if __name__ == "__main__":
    sys.exit(main())
