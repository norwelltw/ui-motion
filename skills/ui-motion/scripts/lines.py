#!/usr/bin/env python3
"""Every line of the plan as it stands on the finished film, to be read by eye. Needs ffmpeg and ffprobe.

    python3 scripts/lines.py film.mp4 --plan SHOTS.md [-o lines.jpg]

For a film that has no page for words.mjs to question: made by your own program, or in an editor. One row for each row of
`## Words`, three pictures: once the line has come (0.5 s), in its middle, and before it goes. Six rows a sheet. Give the sheet
to somebody who has not read the plan: "Write down every word of each picture, letter for letter; say which are cut, hidden,
doubled or half gone." Then lay the answer beside the lines printed here.
"""
import argparse
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe
from plan import SETTLE, words

ROWS, SIDE, LEAVES = 6, 640, 0.1  # lines on a sheet; px; s before a line goes


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("film")
    ap.add_argument("--plan", required=True)
    ap.add_argument("-o", "--out", default="lines.jpg")
    a = ap.parse_args()
    for f in (a.film, a.plan):
        if not os.path.isfile(f):
            ap.error(f"no file {f}")
    with open(a.plan, encoding="utf-8") as f:
        lines = words(f.read())
    if not lines:
        ap.error("the plan has no `## Words` table with In, Out and Line")
    end = probe(a.film)["duration"] - 0.05
    stem, ext = os.path.splitext(a.out)
    for k in range(0, len(lines), ROWS):
        some, out = lines[k:k + ROWS], a.out if k == 0 else f"{stem}-{k // ROWS + 1}{ext}"
        at = [max(0, min(end, t)) for w in some for t in (min(w["in"] + SETTLE, (w["in"] + w["out"]) / 2), (w["in"] + w["out"]) / 2, max(w["in"], w["out"] - LEAVES))]
        each = "".join(f"[{i}:v]trim=end_frame=1,scale={SIDE}:{SIDE}:force_original_aspect_ratio=decrease,setsar=1,pad=iw+6:ih+6:3:3:white[c{i}];" for i in range(len(at)))
        rows = "".join("".join(f"[c{i + j}]" for j in range(3)) + f"hstack=inputs=3[r{i // 3}];" for i in range(0, len(at), 3))
        whole = "".join(f"[r{i}]" for i in range(len(some))) + (f"vstack=inputs={len(some)}" if len(some) > 1 else "null")
        subprocess.run(["ffmpeg", "-v", "error", "-y", *(x for t in at for x in ("-ss", f"{t:.3f}", "-t", "0.5", "-i", a.film)),
                        "-filter_complex", each + rows + whole, "-frames:v", "1", "-q:v", "3", out], check=True)
        print(f"{out}: come, in its middle, before it goes")
        for i, w in enumerate(some):
            print(f'  {k + i + 1}  {w["in"]:.2f}-{w["out"]:.2f}  "{w["line"]}"')


if __name__ == "__main__":
    main()
