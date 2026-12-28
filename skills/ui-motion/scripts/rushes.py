#!/usr/bin/env python3
"""What happens in a clip, and when: the accidents a film can hinge on, and the places where words would hold.

    python3 scripts/rushes.py clip.mp4 [--sheet events.jpg] [--count 6] [--json]
    python3 scripts/rushes.py clip.mp4 --clean assets/clip.mp4    # without the pictures it repeats, at the same speed

Reads the clip ten times a second, small and grey, in 8 x 6 squares. An event is a square that suddenly changes far more
than it usually does: a log that breaks, a hand that lets go, a bird that takes off. The list gives its second, its place,
and whether the light rises or falls there; "everywhere" is a cut, a flash or the camera. The strongest come first.
Then, for each ninth of the frame, how busy it is over the whole clip (0 is a plain still wall): words hold on the calm
ones. It also says when the clip is HDR (sdr.py), and when the file repeats its own pictures (25 real ones a second in a 30 fps file: every movement
jerks), and how to take the copies out. --sheet draws one row per event, in the order of the list: 0.4 s before, on it, 0.6 s after. Look at the rows: the
script finds that something happened, only the eye says whether it is worth a film. Needs ffmpeg and ffprobe.
"""
import argparse
import json
import os
import shlex
import subprocess
import sys
import tempfile
from collections import Counter
from fractions import Fraction
from statistics import fmean, median

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe
from sdr import HDR, transfer

FPS, W, H, COLS, ROWS = 10, 96, 72, 8, 6
APART, STRONG, FLOOR = 0.8, 3.0, 2.0  # seconds between two events; times the usual change; the usual change is never read as less (grey levels)
CW, CH = W // COLS, H // ROWS
RATES = (12, 12.5, 15, 24000 / 1001, 24, 25, 30000 / 1001, 30, 48, 50, 60000 / 1001, 60)  # pictures a second that a camera or an editor writes


def frames(path, rate=f"fps={FPS},"):
    vf = f"{rate}scale={W}:{H}:flags=area,format=gray"
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-map", "0:v:0", "-vf", vf, "-fps_mode", "passthrough", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    return [raw[i:i + W * H] for i in range(0, len(raw) - W * H + 1, W * H)]


def squares(frame):
    """The pixels of each square, row by row."""
    return [b"".join(frame[(r * CH + y) * W + c * CW:(r * CH + y) * W + (c + 1) * CW] for y in range(CH)) for r in range(ROWS) for c in range(COLS)]


def copies(films):
    """(the pictures that repeat the one before, one every how many or None): films is every picture of the file."""
    change = [fmean(abs(a - b) for a, b in zip(p[::3], q[::3])) for p, q in zip(films, films[1:])]
    moving = sorted(change)[len(change) * 3 // 4] if change else 0
    if moving < 0.2:  # a still shot: nothing to repeat
        return [], None
    at = [i + 1 for i, c in enumerate(change) if c < 0.1 * moving]
    if len(at) < len(films) * 0.03:
        return [], None
    every, times = Counter(b - a for a, b in zip(at, at[1:])).most_common(1)[0] if len(at) > 1 else (0, 0)
    return at, every if every > 1 and times > 0.8 * (len(at) - 1) else None


def clean(path, twice, real, out):
    """The clip without the pictures numbered in twice, the others evenly spaced, real of them a second."""
    rate = str(Fraction(real).limit_denominator(1001))  # 24000/1001, not 23.976
    parts = ["+".join(f"eq(n,{i})" for i in twice[k:k + 40]) for k in range(0, len(twice), 40)]  # in brackets, 40 at a time: ffmpeg reads a sum by going down into it
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-map", "0:v:0", "-vf", f"select='not({'+'.join(f'({p})' for p in parts)})',setpts=N/({rate})/TB",
                    "-r", rate, "-c:v", "libx264", "-crf", "12", "-preset", "medium", out], check=True)


def place(squares_hit):
    if len(squares_hit) > COLS * ROWS * 0.6:
        return "everywhere"
    x, y = fmean(q % COLS for q in squares_hit) / (COLS - 1), fmean(q // COLS for q in squares_hit) / (ROWS - 1)
    v, h = ("top", "middle", "bottom")[min(2, int(y * 3))], ("left", "centre", "right")[min(2, int(x * 3))]
    return "centre" if (v, h) == ("middle", "centre") else f"{v} {h}"


def events(cut, count=6):
    """[{at, times, place, light}], the strongest first. cut: the squares of each frame."""
    change = [[fmean(abs(a - b) for a, b in zip(p, q)) for p, q in zip(now, before)] for before, now in zip(cut, cut[1:])]
    if not change:
        return []
    usual = [max(FLOOR, median(c[q] for c in change)) for q in range(COLS * ROWS)]
    score = [[c / u for c, u in zip(row, usual)] for row in change]
    best, out = [max(row) for row in score], []
    for i in sorted(range(len(best)), key=lambda i: -best[i]):
        if best[i] < STRONG or len(out) == count:
            break
        if any(abs(i - e["i"]) < APART * FPS for e in out):
            continue
        hit = [q for q, s in enumerate(score[i]) if s >= max(STRONG, best[i] / 2)]
        rise = fmean(fmean(cut[i + 1][q]) - fmean(cut[i][q]) for q in hit)
        out.append({"i": i, "at": round((i + 1) / FPS, 1), "times": round(best[i], 1), "place": place(hit), "light": "brighter" if rise > 4 else "darker" if rise < -4 else "same light"})
    return [{k: v for k, v in e.items() if k != "i"} for e in out]


def busy(films):
    """Nine numbers, top left to bottom right: detail (neighbours that differ) plus movement (instants that differ), in grey levels."""
    some, out = films[::max(1, len(films) // 40)], []
    for r in range(3):
        for c in range(3):
            at = [y * W + x for y in range(r * H // 3, (r + 1) * H // 3 - 1) for x in range(c * W // 3, (c + 1) * W // 3 - 1)]
            detail = fmean(fmean(abs(f[i] - f[i + 1]) + abs(f[i] - f[i + W]) for i in at) for f in some)
            moves = fmean(fmean(abs(f[i] - g[i]) for i in at) for f, g in zip(films[::5], films[1::5])) if len(films) > 1 else 0
            out.append(round(detail + moves, 1))
    return out


def sheet(path, found, length, out):
    with tempfile.TemporaryDirectory() as tmp:
        n = 0
        for e in found:
            for d in (-0.4, 0, 0.6):
                t = min(max(0, e["at"] + d), max(0, length - 0.1))
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.2f}", "-i", path, "-frames:v", "1", "-vf", "scale=560:-2", f"{tmp}/{n:03}.png"], check=True)
                n += 1
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f"{tmp}/%03d.png", "-vf", f"tile=3x{len(found)}:padding=6:color=white", "-frames:v", "1", out], check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clip")
    ap.add_argument("--sheet", metavar="JPG")
    ap.add_argument("--count", type=int, default=6)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--clean", metavar="MP4", help="write the clip without the pictures it repeats")
    o = ap.parse_args()
    if o.clean and os.path.abspath(o.clean) == os.path.abspath(o.clip):
        ap.error("--clean writes another file: the clip as it was given is kept")
    films, info = frames(o.clip), probe(o.clip)
    if len(films) < 3:
        sys.exit("rushes: the clip is too short to read")
    found, calm = events([squares(f) for f in films], o.count), busy(films)
    if o.sheet and found:
        sheet(o.clip, found, len(films) / FPS, o.sheet)
    every_one = frames(o.clip, "")
    twice, every = copies(every_one)
    real = info["fps"] * (1 - len(twice) / len(every_one))
    real = next((r for r in RATES if abs(real - r) < 0.015 * r), real)
    if o.clean:
        if not twice:
            sys.exit("rushes: no picture is repeated, nothing to take out")
        clean(o.clip, twice, real, o.clean)
        return print(f"{o.clean}: {len(twice)} repeated pictures taken out, {real:.4g} a second, at the same speed. Follow something that travels straight: it still jerks? The pictures were lost while filming: ask for the file as it was filmed")
    if o.json:
        return print(json.dumps({"seconds": len(films) / FPS, "events": found, "busy": calm, "copies": len(twice), "every": every}))
    print(f"{len(films) / FPS:.1f} s, {info['width']}x{info['height']}, {info['fps']:g} fps")
    if transfer(o.clip) in HDR:
        print("  HDR: its colours are false on a page. First of all: python3 scripts/sdr.py " + shlex.quote(os.path.abspath(o.clip)) + " assets/clip.mp4")
    if twice:
        print(f"  JERKS: {len(twice)} of its {len(every_one)} pictures repeat the one before, {real:.3g} real ones a second. " + (
            f'Take them out: -vf "decimate=cycle={every}" keeps its speed at {real:.3g} fps, "decimate=cycle={every},setpts=N/30/TB" -r 30 plays every picture once at 30 (x{30 / real:.2f})'
            if every else f"No regular step: python3 scripts/rushes.py {shlex.quote(os.path.abspath(o.clip))} --clean assets/clip.mp4 takes them out, at the same speed"))
    for e in found:
        print(f"  {e['at']:6.1f} s  {e['times']:5.1f} x its usual change  {e['place']}, {e['light']}")
    if not found:
        print("  no event: the clip is one even movement. The hinge of the film is made, not found (a stop, a change of speed, the light that goes)")
    print("busy: " + "  /  ".join(" ".join(f"{v:4.1f}" for v in calm[i:i + 3]) for i in (0, 3, 6)) + "   (top / middle / bottom, left to right; calmest: " + place_of(calm) + ")")


def place_of(calm):
    q = min(range(9), key=calm.__getitem__)
    return "centre" if q == 4 else f"{('top', 'middle', 'bottom')[q // 3]} {('left', 'centre', 'right')[q % 3]}"


if __name__ == "__main__":
    main()
