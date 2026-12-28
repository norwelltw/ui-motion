#!/usr/bin/env python3
"""Where a film goes quiet, and the shape of the whole. Needs ffmpeg and ffprobe.

    python3 scripts/pace.py film.mp4 [--plan SHOTS.md] [--json]

Activity of a frame: the share of pixels that visibly changed in the last 0.1 s, on a grey copy 320 px on its long
side. A pixel changed when it is more than 12 levels outside everything its 3 x 3 neighbourhood held before (or the
other way round). So encoding noise and a camera drifting under 1 px per 0.1 s (60 px/s at 1920) count for nothing,
and a cursor crossing a still ground counts. A frame is quiet under 0.03 % of the pixels; a quiet passage lasts
0.5 s or more. The plan's `Holds:` are chosen stillness: never quiet, and left out of the halves.
--plan also takes each line of `## Words`: from 0.5 s after it arrives to 0.2 s before it leaves, how many times
the activity rises again under it, and the longest quiet stretch.

Thresholds: 349 agency films of 6 to 130 s (median 35 s), measured with this code; percentiles 50 / 90 / 98.
    longest quiet passage inside a film       0.6 / 2.2 / 3.4 s    WARN from 2.2, FAIL from 3.4
    quiet passage that ends the film          1.0 / 2.9 / 5.7 s    WARN from 2.9, FAIL from 5.6
    quiet share of the film                     6 /  18 /  34 %    WARN over 18, FAIL over 34
    motion of the 2nd half / of the 1st       10th percentile 0.48 under 30 s, 0.61 from 30 s: WARN under 0.5, 0.6 (from 6 s)
    a rest followed by a peak                 88 % of films of 30-60 s have one, 60 % of 12-30 s: WARN from 30 s only
    beats all alike (spacing within 35 % and strength within 18 % of their mean, 5 beats or more): 5 % of films, WARN
    a line with nothing changing              WARN from 1.5 s (as plan.py), FAIL from 3.4 s
    longest time on one same picture          WARN from 3.8 s (film under 16 s), 6 s (under 40 s), 13 s: their 90th percentiles
The same picture: frames of 32 x 18, 4 a second, that stay within 15 levels of the first. A counter that runs, a hand-held
camera, leaves that fly are activity and yet the same picture: another frame, another light, another place is what counts.
    the event of a filmed shot (`Hinge:`)     WARN when under 25 % of a 32 x 18 thumbnail changes from 0.4 s before to 0.8 s after it
    what happens under the title (`Last:`)    the same measure: WARN under 25 %, FAIL under 10
    a filmed shot graded down to black        WARN when 70 % of the thumbnail is under 24 of 255 for more than 40 % of the film
    a filmed shot that stops under its grain  WARN from 0.3 s outside the holds: a clip that has run out, a time map that ends too soon
A WARN is a place to look at, not a verdict. Exit 1 on a FAIL.
"""
import argparse
import json
import os
import subprocess
import sys
from array import array
from itertools import groupby
from math import ceil
from operator import sub
from statistics import fmean, median, pstdev

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
import plan
from motion_report import probe

SIDE, LAG, LEVEL, MOVING, PASSAGE = 320, 0.1, 12, 0.03, 0.5
INSIDE, ENDING, SHARE, LINE = (2.2, 3.4), (2.9, 5.6), (18, 34), (plan.HELD, 3.4)
SMALL, LOOKS, ALIKE = (32, 18), 4, 15
SEEN, UNSEEN, OTHER = 25, 10, 20  # % of the thumbnail that must change at the event, under which nobody sees it, by how many levels
BLACK, COVERED, NIGHT = 24, 70, 40  # a level, % of the thumbnail under it, % of the film spent so
GRAIN, STOPPED = 0.5, 0.3  # levels, on cells so large that grain is averaged out of them; seconds (live shots of 32 films: 0.13 s at most)


# What changed between the frames [g] and [f], both ways round, as white on black. ffmpeg does the pixels.
CHANGED = ("[f]split=3[f1][f2][f3];[g]split=3[g1][g2][g3];[f2]dilation[fhi];[f3]erosion[flo];[g2]dilation[ghi];[g3]erosion[glo];"
           "[f1]split[fa][fb];[g1]split[ga][gb];[fa][ghi]blend=all_mode=subtract:shortest=1[a];[glo][fb]blend=all_mode=subtract:shortest=1[b];"
           "[ga][fhi]blend=all_mode=subtract:shortest=1[c];[flo][gb]blend=all_mode=subtract:shortest=1[d];"
           f"[a][b]blend=all_mode=lighten[ab];[c][d]blend=all_mode=lighten[cd];[ab][cd]blend=all_mode=lighten,lut=y='if(gt(val,{LEVEL}),255,0)'")


def activity(path):
    """(fps, % of the pixels that changed, one value per frame; above 30 fps the film is read at 30)."""
    info = probe(path)
    fps = 30 if info["fps"] > 31 else info["fps"]
    k = SIDE / max(info["width"], info["height"])
    w, h = (2 * round(info[x] * k / 2) for x in ("width", "height"))
    lag, out, clock = max(1, round(fps * LAG)), [], f"setpts=N/({fps}*TB)"
    graph = ("[0:v]" + (f"fps={fps}," if fps != info["fps"] else "") + f"scale={w}:{h}:flags=area,format=gray,split[now][then];"
             f"[now]trim=start_frame={lag},{clock}[f];[then]{clock}[g];{CHANGED}")
    with subprocess.Popen(["ffmpeg", "-v", "error", "-i", path, "-filter_complex", graph, "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "gray", "-"], stdout=subprocess.PIPE) as p:
        while len(raw := p.stdout.read(w * h)) == w * h:
            out.append(100 * (1 - raw.count(0) / len(raw)))
    if p.returncode or not out:
        sys.exit(f"pace: nothing measured on {path}")
    return fps, [out[0]] * (lag // 2) + out + [out[-1]] * (lag - lag // 2)  # a change sits in the middle of its lag


def runs(flags):
    """[(first index, index after the last)] of the True stretches."""
    out, i = [], 0
    for value, group in groupby(flags):
        j = i + sum(1 for _ in group)
        if value:
            out.append((i, j))
        i = j
    return out


def smooth(x, n):
    """The mean over n frames around each one."""
    x = [x[0]] * (n // 2) + x + [x[-1]] * (n - 1 - n // 2)
    return [sum(x[i:i + n]) / n for i in range(len(x) - n + 1)]


def percentile(x, q):
    x, at = sorted(x), (len(x) - 1) * q / 100
    i = min(int(at), len(x) - 2)
    return x[i] + (x[i + 1] - x[i]) * (at - i) if len(x) > 1 else x[0]


def grade(x, limits):
    return "FAIL" if x >= limits[1] else "WARN" if x >= limits[0] else "ok"


def thumbnails(path):
    """The film as pictures of 32 x 18, LOOKS a second."""
    size = 3 * SMALL[0] * SMALL[1]
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-an", "-vf", f"fps={LOOKS},scale={SMALL[0]}:{SMALL[1]}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         capture_output=True, check=True).stdout
    return [raw[i:i + size] for i in range(0, len(raw) - size + 1, size)]


def black(f):
    """% of the film spent with most of the picture black."""
    level = lambda p: (0.299 * r + 0.587 * g + 0.114 * b for r, g, b in zip(p[::3], p[1::3], p[2::3]))
    return 100 * sum(sum(y < BLACK for y in level(p)) > COVERED / 100 * len(p) / 3 for p in f) / max(1, len(f))


def one_picture(f, holds):
    """(first second, seconds) of the longest stretch that stays on one picture, the planned holds left out."""
    size, f = 3 * SMALL[0] * SMALL[1], [None if any(x <= i / LOOKS < y for x, y in holds) else p for i, p in enumerate(f)]
    at, best = 0, 0
    for i, first in enumerate(f):
        if len(f) - i <= best:
            break
        j = i
        while j < len(f) and first and f[j] and sum(map(abs, map(sub, first, f[j]))) < ALIKE * size:
            j += 1
        if j - i > best:
            at, best = i, j - i
    return at / LOOKS, best / LOOKS


def stops(path, fps, held):
    """(first second, last second) of each stretch where what was filmed does not move, whatever the grain over it does."""
    size = SMALL[0] * SMALL[1]
    raw = array("H", subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-an", "-vf", f"fps={fps},format=gray16le,scale={SMALL[0]}:{SMALL[1]}:flags=area", "-f", "rawvideo", "-pix_fmt", "gray16le", "-"],
                                    capture_output=True, check=True).stdout)
    f = [raw[i:i + size] for i in range(0, len(raw) - size + 1, size)]
    still = [sum(abs(x - y) > GRAIN * 257 for x, y in zip(a, b)) < size / 20 and not h for a, b, h in zip(f, f[1:], held)]
    return [(i / fps, (j + 1) / fps) for i, j in runs(still) if (j - i) / fps >= STOPPED - 1e-9]


def seen(path, at, end):
    """% of the thumbnail that is another colour after the event than before it; end = the second of the last frame."""
    def look(t):
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0, t):.3f}", "-i", path, "-an", "-frames:v", "1", "-vf", f"scale={SMALL[0]}:{SMALL[1]}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                             capture_output=True, check=True).stdout
        return list(zip(raw[::3], raw[1::3], raw[2::3]))
    pairs = list(zip(look(at - 0.4), look(min(at + 0.8, end))))
    return 100 * sum(sum(map(abs, map(sub, a, b))) > 3 * OTHER for a, b in pairs) / len(pairs) if pairs else None


def shape(a, held, fps):
    """Findings on the whole: halves, rest then peak, beats."""
    out, length, level = [], len(a) / fps, [(x / 100) ** 0.5 for x in a]  # the root keeps a full-frame wipe from drowning the rest
    half = len(a) // 2
    first, second = ([x for x, h in zip(level[s], held[s]) if not h] for s in (slice(half), slice(half, None)))
    if length >= 6 and first and second and fmean(first) > 0.005:  # shorter than any film measured: a sting ends on its hold
        r = fmean(second) / fmean(first)
        low = r < (0.6 if length >= 30 else 0.5)
        out.append(("WARN" if low else "ok", f"the second half moves {r:.2f} times as much as the first" + (": it goes quiet" if low else "")))

    s = smooth(level, max(1, round(fps * 0.3)))
    low, high = 0.5 * median(s), percentile(s, 80)
    calm = [x < low or h for x, h in zip(smooth(level, max(1, round(fps * 0.5))), held)]  # a planned hold is a rest too
    rest = next(((i, j) for i, j in runs(calm) if (j - i) / fps >= 0.4 and 0.15 < i / len(a) < 0.9
                 and max(s[j:j + round(2 * fps)], default=0) >= high > 0), None)
    if rest:
        out.append(("ok", f"a rest at {rest[0] / fps:.1f}-{rest[1] / fps:.1f} s, then a peak"))
    else:
        out.append(("WARN" if length >= 30 else "note", "no rest followed by a peak: give one moment of calm before the strongest beat"))

    near, mean = round(fps * 0.4), fmean(s)
    peaks = [i for i in range(1, len(s)) if s[i] - s[i - 1] > 1e-12 and s[i] > mean and s[i] >= max(s[max(0, i - near):i + near + 1]) - 1e-9]
    if len(peaks) >= 5:
        gaps, tops = [(j - i) / fps for i, j in zip(peaks, peaks[1:])], [s[i] for i in peaks]
        g, t = pstdev(gaps) / fmean(gaps), pstdev(tops) / fmean(tops)
        alike = g < 0.35 and t < 0.18
        out.append(("WARN" if alike else "ok", f"{len(peaks)} beats, one every {fmean(gaps):.1f} s: spacing varies {100 * g:.0f} %, strength {100 * t:.0f} %"
                    + (": all alike, make one longer and one stronger" if alike else "")))
    return out


def changes(level):
    """Separate changes in a curve: each time it climbs half again above the lowest point since the last one."""
    n, up, ref = 0, False, 0.0
    for x in level:
        if not up and x > max(1.5 * ref, (MOVING / 100) ** 0.5):
            n, up, ref = n + 1, True, x
        elif up and x < ref / 1.5:
            up, ref = False, x
        else:
            ref = max(ref, x) if up else min(ref, x)
    return n


def under(words, a, held, quiet, fps):
    """For each line of the plan held long enough to measure: changes under it, longest quiet stretch."""
    level, out = smooth([0 if h else (x / 100) ** 0.5 for x, h in zip(a, held)], max(1, round(fps * 0.2))), []
    for w in words:
        i, j = round((w["in"] + plan.SETTLE) * fps), min(len(a), round((w["out"] - 0.2) * fps))
        if j - i >= 0.3 * fps:
            out.append({"line": w["line"], "in": w["in"], "out": w["out"], "changes": changes(level[i:j]),
                        "still_s": round(max((y - x for x, y in runs(quiet[i:j])), default=0) / fps, 2)})
    return out


def report(path, text="", said=""):
    fps, a = activity(path)
    n, holds = len(a), plan.spans(text, "Holds")
    held = [any(round(x * fps) <= i < round(y * fps) for x, y in holds) for i in range(n)]
    quiet = [x < MOVING and not h for x, h in zip(a, held)]
    passages = [(i, j) for i, j in runs(quiet) if (j - i) / fps >= PASSAGE - 1e-9]
    share = 100 * sum(j - i for i, j in passages) / max(1, n - sum(held))
    findings = []
    if text and (wrong := plan.check(text, said)[0]):
        findings.append(("FAIL", f"the plan has {len(wrong)} error{'s' * (len(wrong) > 1)} (plan.py lists them), and the film was made on it. First: {wrong[0]}"))
    for i, j in passages:
        d, end = (j - i) / fps, j == n
        findings.append((grade(d, ENDING if end else INSIDE), f"quiet {i / fps:.1f}-{j / fps:.1f} s ({d:.1f} s)" + (", to the end" if end else "")))
    findings.append(("FAIL" if share > SHARE[1] else "WARN" if share > SHARE[0] else "ok", f"quiet {share:.0f} % of the film (agency films: 6 % in the middle, 18 % at the 90th percentile)"))
    findings += shape(a, held, fps)
    small = thumbnails(path)
    at, long = one_picture(small, holds)
    tight = n / fps >= 6 and long >= (3.8 if n / fps < 16 else 6 if n / fps < 40 else 13)
    findings.append(("WARN" if tight else "ok", f"the same picture for {long:g} s at most, from {at:g} s" + (": change the frame, the light or the place under it" if tight else "")))
    footage = plan.film_of(text) == "footage"
    if footage:
        night = black(small)
        findings.append(("WARN" if night > NIGHT else "ok", f"the picture is black over {COVERED} % of its surface for {night:.0f} % of the film" + (
            ": the place is lost on a projector or a phone. Bring its middle tones up (references/footage.md, §3)" if night > NIGHT else "")))
        findings += [("WARN", f"the shot stops from {x:.1f} to {y:.1f} s under its grain: the clip has run out, it is too dark to be seen moving, or it is a hold that the plan does not name") for x, y in stops(path, fps, held)]
    hinge = plan.seconds(plan.head(text, "Hinge")) if footage else None
    if hinge is not None and (part := seen(path, hinge, (n - 1.5) / fps)) is not None:
        findings.append(("WARN" if part < SEEN else "ok", f"the event at {hinge:g} s changes {part:.0f} % of a thumbnail" + (
            ": most people will not see it. Closer, or with the light, the colour or the whole frame in it (references/footage.md, §2)" if part < SEEN else "")))
    last = plan.seconds(plan.head(text, "Last")) if footage else None
    if last is not None and (part := seen(path, last, (n - 1.5) / fps)) is not None:
        findings.append(("FAIL" if part < UNSEEN else "WARN" if part < SEEN else "ok", f"what happens under the title at {last:g} s changes {part:.0f} % of a thumbnail" + (
            ": the film ends on a card. One of these: what was filmed goes on and does its next thing, the word that was taken comes back, the light of the whole shot turns; nothing is added or enlarged for it (references/footage.md, §2)" if part < SEEN else "")))
    lines = under(plan.words(text), a, held, quiet, fps)
    for w in lines:
        findings.append((grade(w["still_s"], LINE), f'"{w["line"]}" {w["in"]:g}-{w["out"]:g} s: {w["changes"]} change(s) under it, nothing moves for {w["still_s"]:g} s at most'))
    return {"fps": fps, "duration": round(n / fps, 3), "quiet": [[round(i / fps, 2), round(j / fps, 2)] for i, j in passages],
            "quiet_pct": round(share, 1), "lines": lines, "findings": [{"level": l, "what": w} for l, w in findings],
            "activity": [round(x, 3) for x in a]}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--plan", metavar="SHOTS.md")
    ap.add_argument("--json", action="store_true")
    o = ap.parse_args()
    try:
        r = report(o.video, open(o.plan, encoding="utf-8").read(), plan.voice_of(o.plan)) if o.plan else report(o.video)
    except FileNotFoundError as e:
        sys.exit(f"pace: {e.filename} not found")
    except subprocess.CalledProcessError as e:
        sys.exit(f"pace: {e.cmd[0]} failed on {o.video}: {e.stderr.strip() or 'no detail'}")
    count = {level: sum(f["level"] == level for f in r["findings"]) for level in ("FAIL", "WARN")}
    if o.json:
        print(json.dumps(r))
    else:
        step = r["fps"] / 2
        halves = [fmean(r["activity"][round(i * step):round((i + 1) * step)] or [0]) for i in range(ceil(len(r["activity"]) / step))]
        print(f"{o.video}: {r['duration']:g} s")
        print("  each half second (0 quiet, 9 the whole frame changes): " + "".join(str(0 if x < MOVING else max(1, min(9, round(9 * (x / 100) ** 0.5)))) for x in halves))
        for f in r["findings"]:
            print(f"  {f['level']:<4} {f['what']}")
        print(f"pace: {count['FAIL']} fail, {count['WARN']} warn")
    return 1 if count["FAIL"] else 0


if __name__ == "__main__":
    sys.exit(main())
