#!/usr/bin/env python3
"""Change the light of a filmed place: the day goes down on it, a lamp comes on in it, its lights go out.

    python3 scripts/relight.py assets/plate.mp4 assets/night.mp4 --hour 1.6=day 3.4=night --lamp 1210,640,380@3.8
    python3 scripts/relight.py assets/plate.mp4 assets/dark.mp4 --off 0,300,640,260@1.8 640,300,700,260@2.2

--hour: at this second of the film, this hour: day (as filmed), gold, dusk, night. From one to the next the light goes through
those between. The sky is cut out of the picture and takes the colours of the hour, with its clouds; the rest takes its light.
--lamp: x,y,reach@second, in pixels of the clip, and a colour if it is not a warm bulb (...@3.8,#cfe4ff). It gives back to
what is around it the colours it had by day: put it on the glass that shines, never in the air. It is worth nothing by day.
--off: x,y,width,height@second: the lights of that part of a night go out, and its shapes stay; the clouds keep theirs.
--sky: the lowest line of the sky, in pixels, when the cut goes too far down (white walls, water); none for a room.
Run it on a plate whose camera is still or held (references/footage.md): the lamps and the parts do not follow it.
Writes the film and, beside it, <out>.sky.jpg: the clip, the sky it cut (white) and the result at three moments. Look at it.
Exit 2 when an hour, a lamp or a part cannot be read. Needs opencv-python and ffmpeg. No sound in the file.
"""
import argparse
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

try:
    import cv2
    import numpy as np
except ImportError:
    sys.exit("relight: needs OpenCV (python3 -m pip install opencv-python)")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from motion_report import probe

# red, green, blue. ground: what the light of the day is multiplied by; colour: how much of it the eye keeps; sky, low: its top and its foot
HOURS = {
    "day": dict(ground=(1, 1, 1), colour=1, sky=(0, 0, 0), low=(0, 0, 0), new=0),
    "gold": dict(ground=(0.95, 0.70, 0.42), colour=1, sky=(118, 146, 184), low=(250, 190, 122), new=0.85),
    "dusk": dict(ground=(0.34, 0.25, 0.29), colour=0.8, sky=(52, 56, 98), low=(206, 122, 104), new=1),
    "night": dict(ground=(0.068, 0.100, 0.165), colour=0.45, sky=(9, 15, 33), low=(29, 43, 72), new=1),
}
NAMES = list(HOURS)
BLACK, LOST = 24, 70  # a place is lost when this share of it is under this grey (pace.py)


def smooth(a, b, x):
    u = np.clip((x - a) / (b - a), 0, 1)
    return u * u * (3 - 2 * u)


def linear(v):
    v = np.asarray(v, np.float32)
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4).astype(np.float32)


TABLE = linear(np.arange(256) / 255)  # grey level to light


def grey_of(light):
    return light[..., 0] * 0.07 + light[..., 1] * 0.72 + light[..., 2] * 0.21


def picture(light):
    light = np.clip(light, 0, None)
    light = np.where(light > 0.8, 0.8 + 0.2 * (1 - np.exp(-(light - 0.8) / 0.2)), light)  # a lamp burns softly
    return (np.where(light <= 0.0031308, light * 12.92, 1.055 * np.maximum(light, 1e-8) ** (1 / 2.4) - 0.055) * 255 + 0.5).astype(np.uint8)


def bgr(rgb):
    return linear(np.array(rgb[::-1], np.float32) / 255)


def hour(h):
    """The light of a moment between two hours: 0 is the day, 3 the night."""
    i = min(int(h), len(NAMES) - 2)
    a, b, u = HOURS[NAMES[i]], HOURS[NAMES[i + 1]], h - i
    a = dict(b, new=0) if not i else dict(a, sky=bgr(a["sky"]), low=bgr(a["low"]))  # the sky of the day is the filmed one
    if not i:
        a.update(ground=(1, 1, 1), colour=1, sky=bgr(b["sky"]), low=bgr(b["low"]))
    b = dict(b, sky=bgr(b["sky"]), low=bgr(b["low"]))
    return {k: (1 - u) * np.asarray(a[k], np.float32) + u * np.asarray(b[k], np.float32) for k in a}


def cut_sky(img, f, lowest):
    """(how much of each pixel is sky, the sky alone, the rest alone), the two in light. The sky is flat, bright, and comes from the top."""
    h, w = img.shape[:2]
    k = 4
    small = cv2.resize(img, (w // k, h // k), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    sh, sw = small.shape[:2]
    grey = small.mean(2)
    rough = np.sqrt(np.maximum(cv2.blur(grey * grey, (5, 5)) - cv2.blur(grey, (5, 5)) ** 2, 0))
    flat = ((rough < 0.02) & (grey > 0.4) & (small[..., 0] > small[..., 2] - 0.12)).astype(np.uint8)
    flat[int(lowest / k):] = 0
    _, parts = cv2.connectedComponents(flat, connectivity=4)
    sure = np.isin(parts, [p for p in np.unique(parts[:3]) if p])
    if sure.sum() < 0.01 * sure.size:
        return None

    def spread(mask, sigma):
        weight = cv2.GaussianBlur(mask.astype(np.float32), (0, 0), sigma)
        return cv2.GaussianBlur(small * mask[..., None], (0, 0), sigma) / np.maximum(weight, 1e-6)[..., None], weight

    for _ in range(8):  # the patches between branches and wires are not joined to the rest: they have its colour, near it
        clean, weight = spread(sure, 10)
        more = (np.abs(small - clean).max(2) < 0.05) & (weight > 0.02) & (np.arange(sh)[:, None] < lowest / k)
        if (more & ~sure).sum() < 1e-4 * sure.size:
            break
        sure |= more
    near, weight = spread(sure, 6)
    wide, _ = spread(sure, 40)
    clean = np.where(weight[..., None] > 0.02, near, wide)
    zone = cv2.GaussianBlur(cv2.dilate(sure.astype(np.float32), np.ones((9, 9))), (0, 0), 1.5)
    clean, zone = (cv2.resize(v, (w, h), interpolation=cv2.INTER_LINEAR) for v in (clean, zone))
    off, zone, clean = np.abs(img.astype(np.float32) / 255 - clean).max(2), np.clip(zone, 0, 1), linear(clean)
    sky = (1 - smooth(0.05, 0.12, off)) * zone
    # an edge is a mix of the two: the thing beside it says how much of each. Taken for the thing, it stays as a pale line in the night
    edge = np.clip(cv2.GaussianBlur(cv2.dilate((sky > 0.5).astype(np.float32), np.ones((9, 9))), (0, 0), 1), 0, 1)
    much = off ** 4 + 1e-6
    beside = cv2.GaussianBlur(f * much[..., None], (0, 0), 2.5) / cv2.GaussianBlur(much, (0, 0), 2.5)[..., None]
    way = beside - clean
    share = 1 - np.clip(((f - clean) * way).sum(2) / np.maximum((way * way).sum(2), 1e-3), 0, 1)
    sky = np.maximum(sky, share * edge * zone)
    mixed = np.clip(sky * 8, 0, 1)[..., None]
    return sky, clean, f * (1 - mixed) + beside * mixed


def cloud(img):
    """The sky of a night, which the lamps of a town light from far: what is smooth and joined to the top. It keeps its light."""
    h, w = img.shape[:2]
    grey = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
    small = cv2.resize(grey, (w // 4, h // 4), interpolation=cv2.INTER_AREA)
    rough = np.sqrt(np.maximum(cv2.blur(small * small, (5, 5)) - cv2.blur(small, (5, 5)) ** 2, 0))
    _, parts = cv2.connectedComponents((rough < 0.02).astype(np.uint8), connectivity=4)
    kept = np.isin(parts, [p for p in np.unique(parts[:3]) if p])
    count, parts = cv2.connectedComponents((~kept).astype(np.uint8), connectivity=8)
    peak = np.zeros(count, np.float32)
    np.maximum.at(peak, parts, small)
    kept |= peak[parts] < 0.5  # the edge of a cloud is rough too, but nothing shines in it
    kept = cv2.resize(cv2.GaussianBlur(cv2.dilate(kept.astype(np.float32), np.ones((5, 5))), (0, 0), 1), (w, h), interpolation=cv2.INTER_LINEAR)
    fine = cv2.GaussianBlur(np.abs(grey - cv2.GaussianBlur(grey, (0, 0), 5)), (0, 0), 1.5)
    return kept * (1 - smooth(0.015, 0.035, cv2.GaussianBlur(cv2.dilate(fine, np.ones((3, 3))), (0, 0), 1)))


def lit(img, t, h, lamps, offs, lowest, gx, gy):
    """(the picture under the light of this moment, the sky it cut)."""
    f = TABLE[img]
    shines = 1 - cloud(img) if lowest and any(t > at for *_, at in offs) else 1
    for x, y, w, hh, at in offs:
        gone = float(smooth(at, at + 0.12, t))
        if gone:
            edge = max(4.0, 0.06 * min(w, hh))
            part = smooth(-edge, edge, np.minimum(np.minimum(gx - x, x + w - gx), np.minimum(gy - y, y + hh - gy))) * gone * shines
            grey = grey_of(f)
            dead = (0.03 * grey / (grey + 0.10))[..., None] * np.float32([1.35, 1.0, 0.8])  # what is left of a lit thing: its shape
            f = f + (np.minimum(dead, f) - f) * part[..., None]
    if h <= 0:
        return (picture(f) if offs else img), None
    now = hour(h)
    found = cut_sky(img, f, lowest) if lowest else None
    sky, clean, things = found or (None, None, f)
    grey = grey_of(things)[..., None]
    out = (grey + (things - grey) * now["colour"]) * now["ground"][::-1]
    if h >= 0.02:
        strength = min(1.0, h / 2)
        for x, y, reach, at, colour in lamps:
            if t < at:
                continue
            u = t - at
            on = strength * min(1.0, 0.25 + u / 0.08) * (1 + 0.35 * np.exp(-u / 0.2))
            far = np.hypot(gx - x, gy - y) / reach
            out = out + things * colour * (0.95 * on * (1 - smooth(0.7, 1.6, far)) / (1 + (far / 0.35) ** 2))[..., None]
    if found:
        share = sky[..., None]
        foot = max(1.0, np.percentile(gy[sky > 0.5], 98)) if (sky > 0.5).any() else 1.0
        down = (np.clip(gy / foot, 0, 1) ** 1.7)[..., None]
        level = grey_of(clean)
        relief = np.clip(level / np.maximum(cv2.GaussianBlur(level, (0, 0), 60), 1e-3), 0.5, 1.6)[..., None]  # its clouds
        new = ((1 - down) * now["sky"] + down * now["low"]) * relief
        out = out * (1 - share) + (f * now["ground"][::-1] * (1 - now["new"]) + new * now["new"]) * share
    if h >= 0.02:
        for x, y, reach, at, colour in lamps:
            if t >= at:
                u, far = t - at, np.hypot(gx - x, gy - y) / reach
                on = strength * min(1.0, 0.25 + u / 0.08) * (1 + 0.35 * np.exp(-u / 0.2))
                out = out + colour * (on * (0.5 * np.exp(-(far / 0.09) ** 2) + 0.05 * np.exp(-far / 0.22)))[..., None] + (on * np.exp(-(far / 0.03) ** 2))[..., None]
    grain = np.random.default_rng(int(t * 1000)).normal(0, 1, img.shape[:2]).astype(np.float32)[..., None]  # a dark sky without it shows its steps
    return picture(np.maximum(out, 0) * (1 + 0.05 * min(1.0, h) * grain)), sky


def wrong(message):
    print(f"relight: {message}", file=sys.stderr)
    sys.exit(2)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("clip")
    ap.add_argument("out")
    ap.add_argument("--hour", nargs="+", default=[], metavar="SECOND=HOUR")
    ap.add_argument("--lamp", nargs="+", default=[], metavar="X,Y,REACH@SECOND")
    ap.add_argument("--off", nargs="+", default=[], metavar="X,Y,W,H@SECOND")
    ap.add_argument("--sky", default="", metavar="LINE")
    a = ap.parse_args()
    n = r"(-?[\d.]+)"
    hours, lamps, offs = [], [], []
    for p in a.hour:
        m = re.fullmatch(rf"{n}=({'|'.join(NAMES)})", p)
        hours.append((float(m[1]), NAMES.index(m[2])) if m else wrong(f"{p}: write second=hour, the hour one of {', '.join(NAMES)}"))
    for p in a.lamp:
        m = re.fullmatch(rf"{n},{n},{n}@{n}(?:,#([0-9a-fA-F]{{6}}))?", p)
        if not m or float(m[3]) <= 0:
            wrong(f"{p}: write x,y,reach@second, and a colour after it if you want one (1387,276,420@4.6,#ffd59a)")
        colour = bgr([int((m[5] or "ffc98a")[i:i + 2], 16) for i in (0, 2, 4)])
        lamps.append((float(m[1]), float(m[2]), float(m[3]), float(m[4]), colour / colour.max()))
    for p in a.off:
        m = re.fullmatch(rf"{n},{n},{n},{n}@{n}", p)
        offs.append(tuple(map(float, m.groups())) if m else wrong(f"{p}: write x,y,width,height@second"))
    if not hours and not offs:
        wrong("nothing to change: give --hour or --off")
    if lamps and not hours:
        wrong("a lamp shines in the dark: give the hour too (--hour 0=night)")
    if os.path.abspath(a.clip) == os.path.abspath(a.out):
        wrong("the clip would be written over: give another file")
    hours.sort()
    info = probe(a.clip)
    w, h, fps = info["width"], info["height"], info["fps"]
    if a.sky and a.sky != "none" and not a.sky.isdigit():
        wrong("--sky takes a line in pixels, or none")
    lowest = 0 if a.sky == "none" else int(a.sky or h)
    for x, y, *_ in lamps:
        if not (0 <= x < w and 0 <= y < h):
            wrong(f"the lamp at {x:g},{y:g} is outside the clip ({w}x{h})")

    def when(t):
        if not hours:
            return 0.0
        for (t0, h0), (t1, h1) in zip(hours, hours[1:]):
            if t0 <= t < t1:
                return h0 + (h1 - h0) * float(smooth(t0, t1, t))
        return float(hours[0][1] if t < hours[0][0] else hours[-1][1])

    cv2.setNumThreads(2)
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    reader = subprocess.Popen(["ffmpeg", "-v", "error", "-i", a.clip, "-an", "-vf", f"fps={fps},scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=bgr24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    ew, eh = w - w % 2, h - h % 2
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{ew}x{eh}", "-r", f"{fps:g}", "-i", "-",
                            "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-crf", "14", "-g", "15", "-color_primaries", "bt709",
                            "-color_trc", "bt709", "-colorspace", "bt709", "-color_range", "tv", "-movflags", "+faststart", a.out], stdin=subprocess.PIPE)
    last = info["duration"] - 1 / fps
    moments = [min(last, m) for m in ((hours[0][0] + hours[-1][0]) / 2 if hours else 0, hours[-1][0] if hours else last, last)]
    rows, count, skies, final, airy = [], 0, [], None, set()

    def work(job):
        i, img = job
        return i, img, *lit(img, i / fps, when(i / fps), lamps, offs, lowest, gx, gy)

    with ThreadPoolExecutor(4) as pool:
        more = True
        while more:
            batch = []
            while len(batch) < 8 and more:
                raw = reader.stdout.read(w * h * 3)
                more = len(raw) == w * h * 3
                if more:
                    batch.append((count + len(batch), np.frombuffer(raw, np.uint8).reshape(h, w, 3)))
            for i, img, made, sky in pool.map(work, batch):
                enc.stdin.write(made[:eh, :ew].tobytes())
                if sky is not None:
                    skies.append(float(sky.mean()))
                    airy |= {(x, y) for x, y, reach, *_ in lamps if sky[max(0, int(y - reach / 9)):int(y + reach / 9) + 1, max(0, int(x - reach / 9)):int(x + reach / 9) + 1].mean() > 0.95}
                while moments and i / fps >= moments[0] - 0.5 / fps:
                    moments.pop(0)
                    mask = np.zeros((h, w), np.uint8) if sky is None else (sky * 255).astype(np.uint8)
                    rows.append(np.hstack([cv2.resize(p, (640, round(640 * h / w)), interpolation=cv2.INTER_AREA) for p in (img, cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR), made)]))
                final = made
            count += len(batch)
    enc.stdin.close()
    if enc.wait() or reader.wait() or not count:
        sys.exit(f"relight: ffmpeg could not read {a.clip} or write {a.out}")
    sheet = os.path.splitext(a.out)[0] + ".sky.jpg"
    cv2.imwrite(sheet, np.vstack(rows))
    print(f"{a.out}: {count} pictures; sky: {100 * float(np.mean(skies)) if skies else 0:.0f} % of the picture; {sheet}: clip, sky, result")
    if hours and lowest and not skies:
        print("LOOK: no sky was found (flat, bright, from the top of the picture): a filmed one would stay in daylight. Check the sheet, or say --sky none")
    jump = max(range(1, len(skies)), key=lambda i: abs(skies[i] - skies[i - 1]), default=0)
    if jump and abs(skies[jump] - skies[jump - 1]) > 0.03:
        print(f"LOOK: the sky goes from {100 * skies[jump - 1]:.0f} to {100 * skies[jump]:.0f} % of the picture in one: something white is taken for it at times. Give its lowest line (--sky)")
    for x, y in sorted(airy):
        print(f"LOOK: the lamp at {x:g},{y:g} hangs in the sky: put it on the glass that shines")
    grey = cv2.cvtColor(cv2.resize(final, (160, 90), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
    if (grey < BLACK).mean() * 100 > LOST:
        print(f"LOOK: the last picture is black over {100 * (grey < BLACK).mean():.0f} % of its surface: the place is lost; stop at dusk, or give it a lamp")


if __name__ == "__main__":
    main()
