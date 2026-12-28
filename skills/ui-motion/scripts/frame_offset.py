"""Find timing lag between a full render and the reference, one source frame at a time.

    python3 frame_offset.py renders/copy.mp4 ref.mp4 25.0-26.0 27.3-28.8 ...

For each source frame n of the reference inside each window, takes our render at the middle of that frame
and finds which reference frame (n-4 .. n+4) it matches best (grey 96x54, mean squared error). Prints the
list of (matched - expected): a run of -1 means our act is one source frame late in the full render.
Snapshots can hide this (they seek one composition); measure on the rendered MP4.
"""
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from cuts import probe


def load(path, fps):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf", f"fps={fps},scale=96:54,format=gray",
                          "-f", "rawvideo", "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, 54, 96).astype(np.float32)


def main():
    if len(sys.argv) < 4:
        sys.exit("give our render, the reference and at least one window: frame_offset.py copy.mp4 ref.mp4 25.0-26.0")
    ours_p, ref_p, *wins = sys.argv[1:]
    of, rf = probe(ours_p)[0], probe(ref_p)[0]
    ours, ref = load(ours_p, of), load(ref_p, rf)
    unread = 0
    for w in wins:
        a, b = (float(x) for x in w.split("-"))
        lags = []
        for n in range(int(a * rf), int(b * rf)):
            k = int((n + 0.5) / rf * of)
            if k >= len(ours) or n + 5 > len(ref) or n < 4:
                continue
            err = [((ref[j] - ours[k]) ** 2).mean() for j in range(n - 4, n + 5)]
            if max(err) - min(err) > 0.05:  # a still picture matches every frame: it says nothing about time
                lags.append(int(np.argmin(err)) - 4)
        if not lags:
            unread += 1
            print(f"{w}: nothing read (outside one of the files, or nothing moves there)")
            continue
        med = float(np.median(lags))
        verdict = "late" if med <= -1 else ("early" if med >= 1 else "in sync")
        print(f"{w}: median {med:+.0f} source frame(s), {verdict}  {lags}")
    return 1 if unread else 0


if __name__ == "__main__":
    sys.exit(main())
