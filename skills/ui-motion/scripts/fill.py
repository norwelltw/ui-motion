#!/usr/bin/env python3
"""How much of the frame a film uses: the share of the picture that is not its ground, twice a second.

    python3 scripts/fill.py film.mp4 [--plan SHOTS.md] [--json]

The ground is each frame's most common colour. A frame is "bare" when less than 6 % of it is anything else: a line of
text alone on a flat ground is about 4 to 8 %. A bare run of 1.5 s or more is listed: go closer, set the word larger, or give the
picture its second element. A film that fills its frame (45 % or more, median) and then holds 4 s or more under two
thirds of that is told so: one agency film in ten does it, most often a phone alone on a flat ground with its words far
away. The holds the plan names (`Holds:`) are left out of the runs.

It also reads the last frame, the one that stays, when it is a card on a flat ground: when some of its lines share the
vertical axis of the frame and another sits 1.5 to 15 % of the width beside it, that line is listed, unless its left or
right edge is also another line's. Needs ffmpeg.
"""
import argparse, json, os, statistics as st, subprocess, sys
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
import plan

FPS, W, H, BARE, NEAR = 2, 160, 90, 6.0, 30


def fills(path):
    """Per half second: percent of the pixels further than NEAR (0-255, on one channel) from the most common colour."""
    vf = f"fps={FPS},scale={W}:{H}:flags=area,format=rgb24"
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", vf, "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    size, out = W * H * 3, []
    for f in range(0, len(raw) - size + 1, size):
        px = Counter(zip(raw[f:f + size:3], raw[f + 1:f + size:3], raw[f + 2:f + size:3]))
        bins = Counter()
        for (r, g, b), n in px.items():
            bins[(r >> 4, g >> 4, b >> 4)] += n
        top = bins.most_common(1)[0][0]
        r0, g0, b0 = max(((c, n) for c, n in px.items() if (c[0] >> 4, c[1] >> 4, c[2] >> 4) == top), key=lambda x: x[1])[0]
        near = sum(n for (r, g, b), n in px.items() if abs(r - r0) <= NEAR and abs(g - g0) <= NEAR and abs(b - b0) <= NEAR)
        out.append(round(100 - 100 * near / (W * H), 1))
    return out


def end_off_axis(path):
    """Lines of the last frame beside the axis the others share, and on no common edge: [{top, off}], in percent of the height and of the width."""
    w, h, gap = 480, 270, 4
    raw = subprocess.run(["ffmpeg", "-v", "error", "-sseof", "-0.5", "-i", path, "-vf", f"scale={w}:{h}:flags=area,format=rgb24", "-f", "rawvideo", "-"],
                         capture_output=True, check=True).stdout[-w * h * 3:]
    if len(raw) < w * h * 3:
        return []
    px = list(zip(raw[::3], raw[1::3], raw[2::3]))
    r0, g0, b0 = Counter(px).most_common(1)[0][0]
    if sum(max(abs(r - r0), abs(g - g0), abs(b - b0)) <= NEAR for r, g, b in px) < 0.6 * w * h:
        return []  # a full picture, not a card on a flat ground
    lines = []  # [first row, last row, first column, last column]
    for y in range(h):
        x = [i for i, (r, g, b) in enumerate(px[y * w:(y + 1) * w]) if max(abs(r - r0), abs(g - g0), abs(b - b0)) > NEAR]
        if not x:
            continue
        if lines and y - lines[-1][1] <= gap:
            a, _, left, right = lines[-1]
            lines[-1] = [a, y, min(left, x[0]), max(right, x[-1])]
        else:
            lines.append([y, y, x[0], x[-1]])
    edge = lambda i, side: any(abs(lines[i][side] - o[side]) <= 0.01 * w for j, o in enumerate(lines) if j != i)
    off = [(100 * a / h, 0 if edge(i, 2) or edge(i, 3) else 100 * ((left + right + 1) / 2 / w - 0.5)) for i, (a, _, left, right) in enumerate(lines)]
    if not any(abs(o) <= 0.8 for _, o in off):
        return []
    return [{"top": round(t), "off": round(o, 1)} for t, o in off if 1.5 <= abs(o) <= 15]


def report(path, holds=()):
    v = fills(path)
    if not v:
        sys.exit(f"fill: no frame read in {path}")
    def runs(low, high, seconds):
        out, start = [], None
        for i, x in enumerate(v + [100.0]):
            t = i / FPS
            inside = low <= x < high and not any(a - 0.25 <= t <= b + 0.25 for a, b in holds)
            if inside and start is None:
                start = t
            elif not inside and start is not None:
                if t - start >= seconds:
                    out.append((start, t))
                start = None
        return out
    mid = st.median(v)
    return {"median": round(mid, 1), "bare_pct": round(100 * sum(x < BARE for x in v) / len(v), 1), "bare_runs": runs(0, BARE, 1.5),
            "thin_runs": runs(BARE, 0.65 * mid, 4) if mid >= 45 else [], "end_off_axis": end_off_axis(path), "by_half_second": v}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--plan", metavar="SHOTS.md")
    ap.add_argument("--json", action="store_true")
    o = ap.parse_args()
    r = report(o.video, plan.spans(open(o.plan, encoding="utf-8").read(), "Holds") if o.plan else ())
    if o.json:
        print(json.dumps(r))
        return
    print(f"{o.video}: the picture covers {r['median']} % of the frame (median), bare {r['bare_pct']} % of the time")
    print("  each half second: " + " ".join(f"{x:.0f}" for x in r["by_half_second"]))
    for a, b in r["bare_runs"]:
        print(f"  bare from {a:g} to {b:g} s")
    for a, b in r["thin_runs"]:
        print(f"  thin from {a:g} to {b:g} s: {st.mean(r['by_half_second'][int(a * FPS):int(b * FPS)]):.0f} % against {r['median']:.0f} % for the film: go closer, bring the words onto the object, or let the world of the film come in behind it")
    for x in r["end_off_axis"]:
        print(f"  last frame: the line at {x['top']} % of the height is {abs(x['off'])} % of the width {'right' if x['off'] > 0 else 'left'} of the axis the others share")


if __name__ == "__main__":
    main()
