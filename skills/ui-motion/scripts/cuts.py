#!/usr/bin/env python3
"""Find the cuts of a reference video and write the skeleton of its shot list. Needs ffmpeg/ffprobe.

    python3 scripts/cuts.py ref.mp4                      # shot table (markdown) on stdout
    python3 scripts/cuts.py ref.mp4 --sheets out/        # + a strip of the 6 frames around each cut
                                                         #   and first/middle/last frame of each shot
    python3 scripts/cuts.py ref.mp4 --json               # machine-readable
    python3 scripts/cuts.py remake.mp4 --compare ref.mp4 # cut-by-cut timing gap between two videos;
                                                         #   exit 1 for a cut missing, added or over 3 frames off

Each frame is reduced to 64x36 grey; d = mean absolute change from the previous frame (0-255).
A hard cut is a frame whose d is >= MIN_CUT, >= RATIO x the median of the 16 frames around it,
and at least twice each neighbour (a whip or a strobe changes several frames in a row: not a cut).
"Events" are softer isolated spikes (flash, snap, stinger) worth a look on the strips.
Shot boundaries without a spike (a long dissolve, a camera move into the next idea) are not found:
add them by eye from the strips.
"""
import argparse, json, os, statistics as st, subprocess, sys

W, H = 64, 36
MIN_CUT, RATIO = 40.0, 6.0
MIN_EVENT = 15.0
SAME, FAR = 3, 30  # --compare: gap in frames under which two cuts are the same one, over which they are not related


def probe(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=r_frame_rate:format=duration", "-of", "json", path],
                         capture_output=True, text=True, check=True).stdout
    d = json.loads(out)
    n, m = d["streams"][0]["r_frame_rate"].split("/")
    return float(n) / float(m), float(d["format"]["duration"])


def diffs(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", f"scale={W}:{H}:flags=area,format=gray",
                          "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    s = W * H
    fr = [raw[i:i + s] for i in range(0, len(raw) - s + 1, s)]
    return [sum(abs(a - b) for a, b in zip(fr[i - 1], fr[i])) / s for i in range(1, len(fr))], len(fr)


def find(d):
    """Returns (cuts, events): lists of (frame, d). Frame k is the first frame of the new shot."""
    cuts, events = [], []
    for i, x in enumerate(d):
        if x < MIN_EVENT:
            continue
        around = d[max(0, i - 8):i] + d[i + 1:i + 9]
        med = st.median(around) if around else 0.0
        prev = d[i - 1] if i else 0.0
        nxt = d[i + 1] if i + 1 < len(d) else 0.0
        isolated = x >= 2 * prev and x >= 2 * nxt
        if x >= MIN_CUT and x >= RATIO * max(med, 1.0) and isolated:
            cuts.append((i + 1, round(x, 1)))
        elif isolated and x >= 3 * max(med, 1.0):
            events.append((i + 1, round(x, 1)))
    return cuts, events


def analyse(path):
    fps, dur = probe(path)
    d, n = diffs(path)
    cuts, events = find(d)
    starts = [0] + [c for c, _ in cuts]
    ends = [c for c, _ in cuts] + [n]
    shots = [{"shot": k + 1, "start_frame": a, "end_frame": b - 1, "start": round(a / fps, 3),
              "duration": round((b - a) / fps, 3)} for k, (a, b) in enumerate(zip(starts, ends))]
    return {"file": path, "fps": round(fps, 3), "frames": n, "duration": round(dur, 3),
            "cuts": [{"frame": f, "time": round(f / fps, 3), "d": x} for f, x in cuts],
            "events": [{"frame": f, "time": round(f / fps, 3), "d": x} for f, x in events],
            "shots": shots}


def frame_png(path, fps, frame, out):
    # half a frame early: ffmpeg gives the first frame at or after the time asked, and a rounded time may fall past it
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{max(0, frame - 0.5) / fps:.4f}", "-i", path, "-frames:v", "1",
                    "-vf", "scale=320:-2", out], check=True)


def tile(pngs, out):
    args = ["ffmpeg", "-v", "error", "-y"]
    for p in pngs:
        args += ["-i", p]
    lay = [("+".join(["w0"] * i) or "0") + "_0" for i in range(len(pngs))]   # xstack layout, one row: 0_0|w0_0|w0+w0_0 ...
    filt = "".join(f"[{i}:v]" for i in range(len(pngs))) + f"xstack=inputs={len(pngs)}:layout={'|'.join(lay)}:fill=black"
    if len(pngs) == 1:
        filt = "[0:v]null"
    subprocess.run(args + ["-filter_complex", filt, "-frames:v", "1", out], check=True)


def sheets(a, outdir):
    os.makedirs(outdir, exist_ok=True)
    tmp = os.path.join(outdir, "_f")
    os.makedirs(tmp, exist_ok=True)

    def strip(ks, name):
        pngs = [os.path.join(tmp, f"{k}.png") for k in ks]
        for k, p in zip(ks, pngs):
            frame_png(a["file"], a["fps"], k, p)
        tile(pngs, os.path.join(outdir, name))

    for c in a["cuts"] + a["events"]:
        f, kind = c["frame"], "cut" if c in a["cuts"] else "event"
        strip([k for k in range(f - 3, f + 3) if 0 <= k < a["frames"]], f"{kind}-{f:05d}.jpg")
    for s in a["shots"]:
        strip(sorted({s["start_frame"], (s["start_frame"] + s["end_frame"]) // 2, s["end_frame"]}), f"shot-{s['shot']:02d}.jpg")
    for p in os.listdir(tmp):
        os.remove(os.path.join(tmp, p))
    os.rmdir(tmp)


def table(a):
    print(f"# Shot list skeleton: {os.path.basename(a['file'])}\n")
    print(f"{a['duration']} s, {a['fps']} fps, {a['frames']} frames, {len(a['cuts'])} hard cuts, "
          f"{len(a['shots'])} shots, {len(a['shots']) / a['duration'] * 10:.1f} shots per 10 s.\n")
    print("| Shot | Start (s) | Frame | Length (s) | Cut d | What we see | Into next |")
    print("|---|---|---|---|---|---|---|")
    dmap = {c["frame"]: c["d"] for c in a["cuts"]}
    for s in a["shots"]:
        print(f"| {s['shot']} | {s['start']} | {s['start_frame']} | {s['duration']} | "
              f"{dmap.get(s['start_frame'], '')} |  |  |")
    if a["events"]:
        print("\nEvents (flash, snap, strobe; not cuts): " +
              ", ".join(f"{e['time']} s (f{e['frame']}, d {e['d']})" for e in a["events"]))


def compare(a, b):
    """a = remake, b = reference."""
    ca, cb = [c["time"] for c in a["cuts"]], [c["time"] for c in b["cuts"]]
    print(f"| Ref cut (s) | Remake cut (s) | Gap (frames at {b['fps']:g}) |")
    print("|---|---|---|")
    pairs, gaps = {}, []  # closest pairs first, each cut used once
    for g, i, j in sorted((abs(x - t) * b["fps"], i, j) for i, t in enumerate(cb) for j, x in enumerate(ca)):
        if g <= FAR and i not in pairs and j not in pairs.values():
            pairs[i] = j
    for i, t in enumerate(cb):
        if i in pairs:
            g = round((ca[pairs[i]] - t) * b["fps"])
            gaps.append(abs(g))
            print(f"| {t} | {ca[pairs[i]]} | {g:+d}{'' if abs(g) <= SAME else ' (off)'} |")
        else:
            print(f"| {t} | missing |  |")
    extra = [t for j, t in enumerate(ca) if j not in pairs.values()]
    print(f"\nMatched {len(gaps)}/{len(cb)} reference cuts; median gap {st.median(gaps) if gaps else '-'} frames; "
          f"extra cuts in the remake: {extra or 'none'}. Durations: ref {b['duration']} s, remake {a['duration']} s.")
    return 0 if len(gaps) == len(cb) and not extra and max(gaps, default=0) <= SAME else 1


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("video")
    p.add_argument("--sheets", metavar="DIR")
    p.add_argument("--json", action="store_true")
    p.add_argument("--compare", metavar="REF")
    o = p.parse_args()
    a = analyse(o.video)
    if o.compare:
        return compare(a, analyse(o.compare))
    if o.sheets:
        sheets(a, o.sheets)
    if o.json:
        print(json.dumps(a, indent=1))
    else:
        table(a)
    return 0


if __name__ == "__main__":
    sys.exit(main())
