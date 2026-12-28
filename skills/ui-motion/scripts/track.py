#!/usr/bin/env python3
"""Read a music track without hearing it, and find where it should enter under a film.

    python3 scripts/track.py track.mp3                                       # its shape: loudness by second, hits, gaps
    python3 scripts/track.py track.mp3 --length 12 --land 1.8,5.4,9.6 [--quiet 4.9-5.3]   # the five best entry points

A hit is a jump in level (the mean over 60 ms at least 4 dB over the 200 ms before it). An entry point scores by the hits
that fall within 60 ms after each --land time, by their strength, and by how low the track is over each --quiet span. Pass the
one you keep to `sound.mjs --music track.mp3 --music-at <entry> --music-land none`. Needs ffmpeg. It measures level, not
mood: choose the track by its description, then its entry with this.
"""
import argparse, array, math, subprocess, sys

HOP = 0.01  # seconds a window


def levels(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = array.array("f")
    x.frombytes(raw[: len(raw) // 4 * 4])
    w = int(16000 * HOP)
    return [10 * math.log10(sum(v * v for v in x[i:i + w]) / w + 1e-10) for i in range(0, len(x) - w + 1, w)]


def mean(db):
    return 10 * math.log10(sum(10 ** (v / 10) for v in db) / len(db)) if db else -100.0


def hits(db):
    """[(time, jump in dB)]: the strongest window of each run of jumps."""
    jump = [mean(db[i:i + 6]) - mean(db[max(0, i - 20):i]) if i >= 3 else 0.0 for i in range(len(db))]
    loud = mean(db) - 12
    out = []
    for i, j in enumerate(jump):
        if j >= 4 and mean(db[i:i + 6]) > loud and j == max(jump[max(0, i - 12):i + 13]):
            out.append((round(i * HOP, 2), round(j, 1)))
    return out


def entries(db, found, length, land, quiet, step=0.02):
    whole = mean(db)
    out = []
    for k in range(int(max(0.0, len(db) * HOP - length) / step) + 1):
        at, score, got = k * step, 0.0, []
        for t in land:
            near = [j for h, j in found if -0.01 <= h - (at + t) <= 0.06]
            score += min(max(near), 15) if near else -4
            got.append(max(near) if near else None)
        for a, b in quiet:
            score += min(12, whole - mean(db[int((at + a) / HOP):int((at + b) / HOP)]))
        out.append((score, round(at, 2), got))
    best = []
    for e in sorted(out, key=lambda e: -e[0]):
        if all(abs(e[1] - b[1]) > 0.3 for b in best):
            best.append(e)
        if len(best) == 5:
            break
    return best


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("track")
    ap.add_argument("--length", type=float, help="the film's length in seconds")
    ap.add_argument("--land", default="", help="film times a hit must fall on, by comma")
    ap.add_argument("--quiet", default="", help="film spans where the track should sink, a-b by comma")
    o = ap.parse_args()
    try:
        db = levels(o.track)
    except subprocess.CalledProcessError as e:
        sys.exit(f"track: ffmpeg cannot read {o.track}: {e.stderr.decode(errors='replace').strip()}")
    found, per = hits(db), round(1 / HOP)
    print(f"{o.track}: {len(db) * HOP:.1f} s, {mean(db):.1f} dB")
    if o.land:
        land = [float(t) for t in o.land.split(",")]
        quiet = [tuple(float(v) for v in q.split("-")) for q in o.quiet.split(",") if q]
        length = o.length or max(land) + 1
        if length > len(db) * HOP:
            sys.exit(f"track: {len(db) * HOP:.1f} s is shorter than the film ({length:g} s)")
        for score, at, got in entries(db, found, length, land, quiet):
            print(f"  enter at {at:6.2f} s  score {score:5.1f}  " + ", ".join(f"{t:g} s {'+%.0f dB' % g if g else 'no hit'}" for t, g in zip(land, got)))
        return
    top = max(mean(db[i:i + per]) for i in range(0, len(db), per))
    for i in range(0, len(db), per):
        m = mean(db[i:i + per])
        here = " ".join(f"{t:.2f}(+{j:.0f})" for t, j in found if i <= t / HOP < i + per)
        print(f"{i // per:4d} s {m:6.1f} " + "#" * max(0, round((m - top + 30) * 1.2)) + ("  " + here if here else ""))


if __name__ == "__main__":
    main()
