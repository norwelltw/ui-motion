#!/usr/bin/env python3
"""Bend the time of one filmed take: slow it, stop it, send it backwards, rush it, with no cut and no jump in its speed.

    python3 scripts/retime.py clip.mp4 assets/plate.mp4 --at 0=14.6 2.4=17 3.2=18.3 4=18.3 5=17.1 [--fps 30]

Each pair says "at this second of the film, this second of the clip". Between them the speed changes smoothly and never goes
past a pair: twice the same clip second is a stop, reached and left softly; a smaller one after it runs backwards. The
missing pictures are computed from the movement between the two real ones around them; pictures the clip repeats are dropped
first; over 1.3 times the speed, several moments are laid over each other, as a shutter does. No sound in the file.
Prints the speed of each stretch, and what to go and look at:
    computed pictures that may tear      the movement between the real ones could not be followed (hands, spray, a crowd)
    a stop reached in under 0.35 s       reads as a player that hangs, unless a hit falls on it
Exit 2 when a second is outside the clip. Needs opencv-python and ffmpeg. Read the clip as SDR (scripts/sdr.py first).
"""
import argparse
import os
import subprocess
import sys
import tempfile
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from threading import Lock

try:
    import cv2
    import numpy as np
except ImportError:
    sys.exit("retime: needs OpenCV (python3 -m pip install opencv-python)")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe

SAME, FAST, TORN, SOFT_STOP = 0.4, 1.3, 0.06, 0.35  # SAME: mean grey levels between two pictures that are one


def curve(film, clip):
    """The clip second of any film second: a cubic through the pairs that never goes past one (Fritsch and Carlson)."""
    h, d = np.diff(film), np.diff(clip) / np.diff(film)
    m = np.zeros(len(film))
    for i in range(1, len(d)):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (a + b) / (a / d[i - 1] + b / d[i])
    m[0], m[-1] = d[0], d[-1]
    if len(d) > 1:  # the ends keep the speed of their stretch, within what the cubic can take without turning back
        for end, near in ((0, 1), (-1, -2)):
            m[end] = np.clip(1.5 * d[end] - 0.5 * m[near], *sorted((0, 3 * d[end])))

    def at(t):
        t = float(np.clip(t, film[0], film[-1]))
        i = int(np.clip(np.searchsorted(film, t, "right") - 1, 0, len(d) - 1))
        u = (t - film[i]) / h[i]
        return float((1 + 2 * u) * (1 - u) ** 2 * clip[i] + u * (1 - u) ** 2 * h[i] * m[i]
                     + u * u * (3 - 2 * u) * clip[i + 1] + u * u * (u - 1) * h[i] * m[i + 1])
    return at


class Take:
    """The real pictures of a stretch of the clip, and any moment between them."""

    def __init__(self, path, first, last, info, folder):
        self.fps, w, h = info["fps"], info["width"], info["height"]
        self.start, self.folder, self.lock, self.kept = max(0.0, first - 2 / self.fps), folder, Lock(), {"picture": OrderedDict(), "flow": OrderedDict()}
        self.w, self.h = w, h
        p = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", f"{self.start:.6f}", "-t", f"{last - self.start + 3 / self.fps:.6f}", "-i", path, "-an",
                              "-vf", f"fps={self.fps},scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=bgr24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
        self.times, was, n = [], None, 0
        while len(raw := p.stdout.read(w * h * 3)) == w * h * 3:
            img = np.frombuffer(raw, np.uint8).reshape(h, w, 3)
            small = cv2.resize(img, (w // 4, h // 4), interpolation=cv2.INTER_AREA)
            if was is None or cv2.absdiff(small, was).mean() > SAME:
                cv2.imwrite(self.path(len(self.times)), img, [cv2.IMWRITE_JPEG_QUALITY, 98])
                self.times.append(self.start + n / self.fps)
                was = small
            n += 1
        if p.wait() or not self.times:
            sys.exit(f"retime: ffmpeg cannot read {path}")
        self.dropped = n - len(self.times)
        self.gx, self.gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))

    def path(self, i):
        return os.path.join(self.folder, f"{i:05d}.jpg")

    def once(self, kind, key, make, room):
        with self.lock:
            if key in self.kept[kind]:
                self.kept[kind].move_to_end(key)
                return self.kept[kind][key]
        made = make()
        with self.lock:
            self.kept[kind][key] = made
            while len(self.kept[kind]) > room:
                self.kept[kind].popitem(last=False)
        return made

    def picture(self, i):
        return self.once("picture", i, lambda: cv2.imread(self.path(i)), 12)

    def flow(self, i):
        """The movement from picture i to the next, the movement back, and the share of the picture where they disagree."""
        def make():
            size = (self.w // 2, self.h // 2)
            a, b = (cv2.cvtColor(cv2.resize(self.picture(k), size, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) for k in (i, i + 1))
            dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
            go, back = dis.calc(a, b, None), dis.calc(b, a, None)
            x, y = self.gx[:size[1], :size[0]], self.gy[:size[1], :size[0]]
            home = cv2.remap(back, x + go[..., 0], y + go[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            off = np.linalg.norm(go + home, axis=2) > 1 + 0.1 * np.linalg.norm(go, axis=2)
            return *(cv2.resize(f, (self.w, self.h)) * 2 for f in (go, back)), float(off.mean())
        return self.once("flow", i, make, 6)

    def at(self, t):
        """(the picture of this clip second, how much of it is a guess)."""
        i = int(np.clip(np.searchsorted(self.times, t, "right") - 1, 0, max(0, len(self.times) - 2)))
        if len(self.times) == 1:
            return self.picture(0).astype(np.float32), 0.0
        u = float(np.clip((t - self.times[i]) / (self.times[i + 1] - self.times[i]), 0, 1))
        if u < 0.04 or u > 0.96:
            return self.picture(i + (u > 0.5)).astype(np.float32), 0.0
        go, back, lost = self.flow(i)
        a, b = (cv2.remap(self.picture(k), self.gx - s * f[..., 0], self.gy - s * f[..., 1], cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
                for k, s, f in ((i, u, go), (i + 1, 1 - u, back)))
        return (1 - u) * a + u * b, lost


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clip")
    ap.add_argument("out")
    ap.add_argument("--at", nargs="+", required=True, metavar="FILM=CLIP")
    ap.add_argument("--fps", type=float, default=30)
    a = ap.parse_args()
    try:
        film, clip = np.array(sorted(tuple(map(float, p.split("="))) for p in a.at)).T
    except ValueError:
        sys.exit("retime: write each pair as film second=clip second, two at least (0=14.6 2.4=17)")
    if len(film) < 2 or film[0] or (np.diff(film) <= 0).any():
        sys.exit("retime: two pairs at least, the first at film second 0, each film second once")
    info = probe(a.clip)
    if clip.min() < 0 or clip.max() > info["duration"] - 0.5 / info["fps"]:
        print(f"retime: the clip runs from 0 to {info['duration']:.2f} s, the pairs ask for {clip.min():g} to {clip.max():g}", file=sys.stderr)
        sys.exit(2)
    if os.path.abspath(a.clip) == os.path.abspath(a.out):
        sys.exit("retime: the clip would be written over: give another file")
    when, step, count = curve(film, clip), 1 / a.fps, round(film[-1] * a.fps)

    with tempfile.TemporaryDirectory() as folder, ThreadPoolExecutor(4) as pool:
        take = Take(a.clip, clip.min(), clip.max(), info, folder)

        def render(n):
            t = n * step
            open_, shut = max(0, t - step / 4), min(film[-1], t + step / 4)  # half the time of a picture: what a shutter leaves open
            seen = [when(open_), when(shut)]
            rate = abs(seen[1] - seen[0]) / (shut - open_)
            many = 1 if rate <= FAST else min(33, 2 * int(np.ceil(abs(seen[1] - seen[0]) * take.fps * 3)) + 3)
            parts = [take.at(when(t) if many == 1 else seen[0] + (seen[1] - seen[0]) * k / (many - 1)) for k in range(many)]
            return np.clip(sum(p for p, _ in parts) / many + 0.5, 0, 255).astype(np.uint8), max(g for _, g in parts), rate

        os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
        w, h = take.w - take.w % 2, take.h - take.h % 2
        enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", f"{a.fps:g}", "-i", "-",
                                "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-crf", "14", "-g", "15", "-color_primaries", "bt709",
                                "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv", "-movflags", "+faststart", a.out], stdin=subprocess.PIPE)
        guess, speed = [], []
        for first in range(0, count, 8):
            for img, lost, rate in pool.map(render, range(first, min(count, first + 8))):
                enc.stdin.write(img[:h, :w].tobytes())
                guess.append(lost)
                speed.append(rate)
        enc.stdin.close()
        if enc.wait():
            sys.exit("retime: ffmpeg could not write the film")

    print(f"{a.out}: {count} pictures, {film[-1]:g} s" + (f"; {take.dropped} repeated pictures of the clip dropped" if take.dropped else ""))
    for i, (t0, t1) in enumerate(zip(film, film[1:])):
        here = speed[int(t0 * a.fps):max(int(t0 * a.fps) + 1, int(t1 * a.fps))]
        way = "stopped" if clip[i] == clip[i + 1] else f"{'back ' if clip[i + 1] < clip[i] else ''}{min(here):.2f} to {max(here):.2f} times the speed"
        print(f"  {t0:g} to {t1:g} s: {way}")
        if clip[i] == clip[i + 1] and i:
            slow = next((k for k in range(int(t0 * a.fps) - 1, 0, -1) if speed[k] > 0.7), 0)
            if t0 - slow * step < SOFT_STOP and any(s > 0.7 for s in speed[:int(t0 * a.fps)]):
                print(f"LOOK: the stop at {t0:g} s is reached in {t0 - slow * step:.2f} s ({SOFT_STOP} to be soft): move the pair before it earlier, or put a hit on it")
    torn = [n for n, g in enumerate(guess) if g > TORN]
    if torn:
        worst = sorted(sorted(torn, key=lambda n: -guess[n])[:5])
        print(f"LOOK: {len(torn)} computed pictures may tear, the worst at {', '.join(f'{n * step:.2f}' for n in worst)} s: look at them full size; a tear on the subject asks for a speed nearer 1, or another take")


if __name__ == "__main__":
    main()
