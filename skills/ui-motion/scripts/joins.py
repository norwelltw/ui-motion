#!/usr/bin/env python3
"""Look at each join of a film frame by frame. Needs only ffmpeg and ffprobe.

    python3 scripts/joins.py film.mp4 out/ --plan SHOTS.md            # the times of its `## Joins` table
    python3 scripts/joins.py film.mp4 out/ --at 2.0,4.0 [--before 0.1] [--after 0.5]

Writes out/join-<time>.jpg: EVERY frame from --before to --after around the join, left to right, 6 per row, and prints
which frame each row starts on and what must stay. Look at every cell: one frame of empty ground, one
element at full size too early or one word doubled is enough to break a join, and a sheet at 4 fps never shows it.
It also lists, over the whole film: the isolated frames, one frame unlike both its neighbours, which resemble each other (an
image that was not ready, a layer hidden for one frame); the blinks, a light that goes or comes for 2 to 6 frames and
returns; an end cut to an empty screen that lasts under 0.4 s. In a theatre all three are a broken file. Exit 1 if there is
one. A blink that is the idea itself (a bell, a shutter) has its times in the plan: `Blinks: 10.90-11.20 (the bell)`.
"""
import argparse
import os
import subprocess
import sys
from statistics import median

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from cuts import probe
from plan import rows, seconds, spans

COLS = 6


W, H, SHAKE = 96, 54, 1  # the frame looked at, and how many levels of 255 a picture shaken by a hand leaves its neighbours


def small(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", f"scale={W}:{H}:flags=area,format=gray", "-f", "rawvideo", "-"],
                         capture_output=True, check=True).stdout
    return [raw[i:i + W * H] for i in range(0, len(raw) - W * H + 1, W * H)]


def gap(a, b):
    return sum(abs(x - y) for x, y in zip(a, b)) / (W * H)


def beyond(a, b):
    """How far a is outside what each place of b holds one cell around it: a frame moved by a hand is not another frame."""
    far = 0
    for y in range(H):
        for x in range(W):
            near = [b[j * W + i] for j in range(max(0, y - 1), min(H, y + 2)) for i in range(max(0, x - 1), min(W, x + 2))]
            v = a[y * W + x]
            far += max(0, v - max(near), min(near) - v)
    return far / (W * H)


def isolated(f, fps):
    """A jump away and back, twice as large as what the picture does around it: a hand that shakes or a whip pan does it at every frame."""
    step, out = [gap(a, b) for a, b in zip(f, f[1:])], []
    for k in range(1, len(f) - 1):
        jump, around = min(step[k - 1], step[k]), step[max(0, k - 7):k - 1] + step[k + 1:k + 7]
        if jump > 3 and jump > 1.3 * gap(f[k - 1], f[k + 1]) and jump > 2 * (median(around) if around else 0) and min(max(beyond(f[k], n), beyond(n, f[k])) for n in (f[k - 1], f[k + 1])) > SHAKE:
            out.append(k / fps)
    return out


def blinks(f, fps):
    """The light of the whole frame leaves its level for 2 to 6 frames and comes back to it: [(second, frames)]."""
    level, out, k = [sum(x) / (W * H) for x in f], [], 1
    while k < len(f) - 2:
        for n in range(2, min(6, len(f) - 1 - k) + 1):
            a, b, run = level[k - 1], level[k + n], level[k:k + n]
            far = max(5, 0.25 * max(a, b, *run))
            if abs(a - b) < far / 2 and (min(run) - max(a, b) > far or min(a, b) - max(run) > far):
                out.append((k / fps, n))
                k += n
                break
        k += 1
    return out


def stub(f, fps):
    """Frames of an empty screen the film is cut to at its very end, when they are too few to be a choice; else 0."""
    n = 0
    while n < len(f) and max(f[-1 - n]) - min(f[-1 - n]) < 8:
        n += 1
    return n if 0 < n < min(len(f), 0.4 * fps) and gap(f[-1 - n], f[-n]) > 3 else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("out")
    ap.add_argument("--plan")
    ap.add_argument("--at", help="comma-separated times in seconds")
    ap.add_argument("--before", type=float, default=0.1)
    ap.add_argument("--after", type=float, default=0.5)
    ap.add_argument("--width", type=int, default=420)
    o = ap.parse_args()
    plan = open(o.plan, encoding="utf-8").read() if o.plan else ""
    if o.at:
        joins = [(float(t), "") for t in o.at.split(",")]
    elif o.plan:
        joins = [(seconds(r.get("at")), r.get("what stays", "")) for r in rows(plan, "Joins")]
        joins = [j for j in joins if j[0] is not None]
        if not joins:
            sys.exit(f"no join read in {o.plan}: it needs a `## Joins` table with an `At` column, or give --at")
    else:
        ap.error("give --plan or --at")
    fps, length = probe(o.video)
    late = [f"{t:g} s" for t, _ in joins if t >= length]
    if late:
        sys.exit(f"join at {', '.join(late)}: after the end of {o.video} ({length:.2f} s)")
    os.makedirs(o.out, exist_ok=True)
    for t, stays in joins:
        a, b = max(0, round((t - o.before) * fps)), round((t + o.after) * fps)
        n = b - a + 1
        path = os.path.join(o.out, f"join-{t:06.2f}.jpg")
        vf = f"select='between(n,{a},{b})',scale={o.width}:-2,tile={COLS}x{-(-n // COLS)}:padding=4:color=red"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", o.video, "-vf", vf, "-fps_mode", "vfr", "-frames:v", "1", "-q:v", "3", path], check=True)
        starts = ", ".join(f"{k / fps:.3f}" for k in range(a, b + 1, COLS))
        print(f"{path}: frames {a}-{b}, rows start at {starts} s" + (f"; must stay: {stays}" if stays else ""))
    f = small(o.video)
    odd, blink, end = isolated(f, fps), blinks(f, fps), stub(f, fps)
    meant = [t for t, n in blink if any(a - 0.02 <= t and t + n / fps <= b + 0.02 for a, b in spans(plan, "Blinks"))]
    blink = [x for x in blink if x[0] not in meant]
    print("isolated frames: " + (", ".join(f"{t:.3f} s" for t in odd) or "none"))
    if blink:
        print("blinks: " + ", ".join(f"{t:.3f} s ({n} frames)" for t, n in blink) + ". A light that goes, goes once; if it is the idea, the plan says so: `Blinks: 10.90-11.20 (the bell)`")
    if meant:
        print("meant, the plan names it: " + ", ".join(f"{t:.3f} s" for t in meant))
    if end:
        print(f"the film is cut to an empty screen for its last {end} frame(s): hold it 0.4 s or more, or end on the picture")
    return 1 if odd or blink or end else 0


if __name__ == "__main__":
    sys.exit(main())
