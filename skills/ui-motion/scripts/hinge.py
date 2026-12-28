#!/usr/bin/env python3
"""The moment a film turns on, large, beside what the plan says happens there. Needs ffmpeg and ffprobe.

    python3 scripts/hinge.py film.mp4 --plan SHOTS.md [-o hinge.jpg]    # the `Hinge:` line gives the time
    python3 scripts/hinge.py film.mp4 --at 4.8                          # any film: the contact, the switch, the catch

With a `Seen:` line in the plan, a second sheet, hinge-seen.jpg: one picture for each thing the words claim.

Twelve pictures, one every 0.1 s, four before the event and eight from it on. A plan says "the door pushes the word"; on the
film the word often moves by itself, a hand away from the door, and whoever made it still sees the push. So the pictures go
alone to somebody who has not read the plan, and what they say is laid beside the line printed here.
"""
import argparse
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe
from plan import claims, head, seconds

STEP, BEFORE, COUNT, COLUMNS, WIDTH = 0.1, 4, 12, 4, 640


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("film")
    ap.add_argument("--plan")
    ap.add_argument("--at", type=float)
    ap.add_argument("-o", "--out", default="hinge.jpg")
    a = ap.parse_args()
    for f in filter(None, (a.film, a.plan)):
        if not os.path.isfile(f):
            ap.error(f"no file {f}")
    text = open(a.plan, encoding="utf-8").read() if a.plan else ""
    at = a.at if a.at is not None else seconds(head(text, "Hinge"))
    if at is None:
        ap.error("no `Hinge:` line to read a time from: give the second with --at")
    length = probe(a.film)["duration"]
    if at >= length:
        ap.error(f"{at:g} s is after the end of the film ({length:g} s)")
    first = max(0, at - BEFORE * STEP)
    n = min(COUNT, int((length - first - 0.01) / STEP) + 1)
    # half a frame late: the picture on screen at each time, not the one before it
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{first + 0.004:.3f}", "-i", a.film, "-vf",
                    f"fps={1 / STEP:g}:round=up:start_time=0,scale={WIDTH}:-2,tile={COLUMNS}x{COUNT // COLUMNS}:padding=6:color=white",
                    "-frames:v", "1", "-q:v", "3", a.out], check=True)
    print(f"{a.out}: {n} pictures from {first:.1f} to {first + (n - 1) * STEP:.1f} s, one every {STEP:g} s, left to right; the event is at {at:g} s")
    print('Show it alone to somebody who has not read the plan: "What happens to the words or to the thing, and what does it to them?"')
    for key in ("Hinge", "Carried"):
        if head(text, key):
            print(f"  {key}: {head(text, key)}")
    shown = [(q, t) for q, t in claims(text) if t is not None and t < length]
    if shown:
        side = os.path.splitext(a.out)[0] + "-seen.jpg"
        cells = [x for _, t in shown for x in ("-ss", f"{t + 0.004:.3f}", "-t", "0.5", "-i", a.film)]
        each = "".join(f"[{i}:v]trim=end_frame=1,scale={WIDTH}:-2,setsar=1,pad=iw+6:ih+6:3:3:white[c{i}];" for i in range(len(shown)))
        joined = "".join(f"[c{i}]" for i in range(len(shown))) + (f"hstack=inputs={len(shown)}" if len(shown) > 1 else "null")
        subprocess.run(["ffmpeg", "-v", "error", "-y", *cells, "-filter_complex", each + joined, "-frames:v", "1", "-q:v", "3", side], check=True)
        print(f'{side}: {len(shown)} pictures, left to right. Show it alone: "Who and what is in each picture, how many, how big, and what is the largest thing in it?"')
        for q, t in shown:
            print(f'  {t:.1f} s  "{q}"')
        print("An answer that does not hold the words beside it: the film says something that it does not show.")
    print("What the plan says touches is seen touching, what it says acts is seen first. If their answer leaves out the cause, the film is changed, not the plan.")


if __name__ == "__main__":
    main()
