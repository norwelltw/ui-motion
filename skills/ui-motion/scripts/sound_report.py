#!/usr/bin/env python3
"""Check a rendered film's sound against the cues it was built from (sound/cues.json, written by sound.mjs).

    python3 sound_report.py out.mp4 [project/sound/cues.json] [--json]

Reads the render's loudness and onsets with `npx hyperframes audio --json`, and its own 5 ms RMS envelope
(windows labelled at their start, as sound.mjs measures the files; the CLI's envelope uses longer windows and
reads every attack 20-30 ms early). Checks:
  sync      a struck cue's attack lands 0 to +45 ms after its picture (fail: > 10 ms early or > 60 ms late);
            a swell's (whoosh, riser) loudest point -30 to +80 ms; a whoosh inside a riser's build is found
            by cross-correlating its own file with the mix (the riser is the loudest thing there). The attack is read on the 5 ms envelope as
            sound.mjs reads the file: the foot of the first hit within 6 dB of the loudest, where it first
            comes within 20 dB of it (a click's release or an impact's pre-rumble is not the attack)
  heard     each struck cue rises at least 3 dB over what plays just before it, on the whole or over 250 Hz alone
            (warn when only the bass does: a phone plays nothing under 250 Hz); typing, the median peak of its
            keys 3 dB over the bed's loud parts (90th percentile where no effect plays, in the 3 s before and during).
            "covered": what was measured there is another sound, and the cue's own file is not found in the mix
  orphans   a strong attack with no cue near it: a sound with no cause on screen (films without music)
  voice     (films with voice/words.js) the voice's own file is found in the mix, on its time (fail: over 40 ms off), and
            stands over the rest between 300 and 3400 Hz, phrase by phrase (fail under 6 dB, warn under 10; needs numpy)
  silence   a silence the plan names falls at least 12 dB under the 1.5 s before it: sound.mjs cuts the music there,
            not an effect or a place that runs over it
  density   at most 4 struck sounds in any 1 s
  balance   stereo width, share of the energy under 120 Hz and over 5 kHz: warn outside where nine in ten of 322
            professional motion films sit
  loudness  integrated -17 to -13 LUFS after scripts/master_audio.py (within 1 LU of --target when it is given: -23 for
            European television, -24 for American), true peak <= -1 dBTP, no clipping
Exit 1 when a check fails. It measures, it does not listen: say so when you deliver.
"""
import argparse, array, json, math, os, shlex, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # python3 -I leaves it out
from master_audio import measure  # one measure of loudness, whatever version of HyperFrames is installed

EARLY, LATE, GOOD = -0.010, 0.060, 0.045
LUFS = (-17.0, -13.0)  # master_audio.py aims at -14 with music, -16 without; 1 LU of slack
TP_MAX = -1.0
# 5th to 95th percentile of 322 professional motion films, each measured by balance() below
USUAL = {"width": (0.12, 0.75, "nearly mono: give the cues their place (kCue x)", "very wide: it may thin out on one speaker"),
         "low": (0.07, 0.78, "no weight: put an impact under the biggest moment", "all bass: thinner impacts, or a bed with more middle"),
         "high": (0.0005, 0.046, "dull: nothing over 5 kHz", "harsh: too much over 5 kHz, turn the brightest cues down, then master_audio.py --soften 3")}
HOP = 0.005  # s: the windows of envelope(), window i starts at i * HOP


def analyse(video):
    r = subprocess.run(["npx", "--yes", "hyperframes", "audio", video, "--json"], capture_output=True, text=True)
    for line in reversed((r.stdout or "").strip().splitlines()):
        try:
            d = json.loads(line)
            return d["items"][0]
        except (ValueError, KeyError, IndexError):
            continue
    sys.exit(f"`hyperframes audio` gave no result for {video}:\n{r.stderr[-800:]}")


def envelope(video, above=0):
    """The mix in dB, 5 ms windows; above: only what is over that frequency (Hz)."""
    cut = ["-af", f"highpass=f={above},highpass=f={above}"] if above else []
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", video, "-vn", "-ac", "1", "-ar", "48000", *cut, "-f", "f32le", "-"],
                         capture_output=True).stdout
    x = array.array("f")
    x.frombytes(raw[: len(raw) // 4 * 4])
    w, vals = 240, []
    for i in range(0, len(x) - w + 1, w):
        seg = x[i:i + w]
        vals.append(10 * math.log10(sum(v * v for v in seg) / w + 1e-12))
    return vals


def balance(video):
    """The mix as a whole, over its first minute: stereo width (side over mid), share of the energy under 120 Hz and over 5 kHz."""
    def rms(pan, *cut):
        f = ",".join([f"pan=mono|c0={pan}", *cut, "astats=measure_perchannel=none:measure_overall=RMS_level"])
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-t", "60", "-i", video, "-vn", "-af", "aformat=channel_layouts=stereo," + f, "-f", "null", "-"],
                           capture_output=True, text=True).stderr
        v = r.rsplit("RMS level dB:", 1)[-1].split()[0] if "RMS level dB:" in r else "-inf"
        return 10 ** (float(v) / 20) if v != "-inf" else 0.0
    mid = rms("0.5*c0+0.5*c1") or 1e-9
    return {"width": rms("0.5*c0-0.5*c1") / mid, "low": (rms("0.5*c0+0.5*c1", "lowpass=f=120", "lowpass=f=120") / mid) ** 2,
            "high": (rms("0.5*c0+0.5*c1", "highpass=f=5000", "highpass=f=5000") / mid) ** 2}


def env_at(env, t0, t1):
    return env[max(0, int(t0 / HOP)):max(0, int(t1 / HOP))] or [-120.0]


def by_file(video, project, c):
    """Where the cue's own file plays in the render: its samples from the planned media start (a take clamped at
    the film's start skips its head), cross-correlated with the mix within 0.2 s of its planned start.
    Returns (lag s, normalised correlation), or None without numpy."""
    try:
        import numpy as np
    except ImportError:
        return None
    sr = 8000
    def dec(f, ss, d=None):
        cmd = ["ffmpeg", "-v", "error", "-ss", str(max(0.0, ss))] + (["-t", str(d)] if d else []) + ["-i", f, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"]
        return np.frombuffer(subprocess.run(cmd, capture_output=True).stdout, dtype=np.float32).astype(np.float64)
    f = dec(os.path.join(project, c["file"]), c.get("mediaStart", 0.0))[: int(0.5 * sr)]
    s0 = max(0.0, c["start"] - 0.2)  # the mix cannot be read before 0: the window starts there
    m = dec(video, s0, len(f) / sr + 0.4)
    if len(f) < sr // 50 or len(m) <= len(f):
        return None
    win = np.lib.stride_tricks.sliding_window_view(m, len(f))
    ncc = win @ f / (np.linalg.norm(win, axis=1) * np.linalg.norm(f) + 1e-12)
    # a held note matches itself at every period: of the lags as good as the best, the one nearest the plan
    k = min(np.flatnonzero(ncc >= 0.9 * ncc.max()), key=lambda i: abs(s0 + i / sr - c["start"])) if ncc.max() > 0 else 0
    return s0 + k / sr - c["start"], float(ncc[k])


def spoken(video, project, voice):
    """How far the voice stands over everything else, phrase by phrase, in the band that carries the words: its own file is
    fitted to the mix by half seconds, what is left is the rest. Returns (delay s, [(from, to, dB), ...]), or None without numpy."""
    try:
        import numpy as np
    except ImportError:
        return None
    sr = 8000
    def dec(f):
        cmd = ["ffmpeg", "-v", "error", "-i", f, "-vn", "-ac", "1", "-ar", str(sr), "-af", "highpass=f=300,highpass=f=300,lowpass=f=3400", "-f", "f32le", "-"]
        return np.frombuffer(subprocess.run(cmd, capture_output=True).stdout, dtype=np.float32).astype(np.float64)
    mix, own = dec(video), dec(os.path.join(project, voice["file"]))
    at = int(voice["at"] * sr)
    v = np.zeros(len(mix) + sr)
    v[at:at + len(own)] = own[: max(0, len(v) - at)]
    n = 1 << int(np.ceil(np.log2(len(v) + sr)))
    x = np.fft.irfft(np.fft.rfft(mix, n) * np.conj(np.fft.rfft(v, n)), n)
    lags = np.concatenate([np.arange(0, sr // 2), np.arange(-sr // 2, 0)])
    late = int(lags[np.argmax(x[lags])])
    v = np.roll(v, late)[: len(mix)]
    rows = []
    for a, b in voice["speech"]:
        over, i, end = [], int(a * sr) + late, min(len(mix), int(b * sr) + late)
        while i < end - sr // 10:
            m, w = mix[i:min(end, i + sr // 2)], v[i:min(end, i + sr // 2)]
            e = float(np.sum(w * w))  # `@` on macOS warns of overflows that did not happen
            if e > 1e-6 * len(w):
                g = max(0.0, float(np.sum(m * w)) / e)
                rest = m - g * w
                over.append(10 * math.log10((g * g * e + 1e-12) / (float(np.sum(rest * rest)) + 1e-12)))
            i += sr // 2
        if over:
            rows.append((a, b, median(over)))
    return late / sr, rows


def heard(found):
    """The file was found: it correlates, or its best match in 0.4 s falls within 5 ms of the plan (by luck: 1 in 40).
    A match against the end of the 0.2 s searched is no peak: something else climbs there."""
    return bool(found) and (0.15 <= found[1] and abs(found[0]) < 0.19 or abs(found[0]) <= 0.005)


def median(v):
    v = sorted(v)
    return v[len(v) // 2]


def pct(v, q):
    v = sorted(v)
    return v[min(len(v) - 1, int(len(v) * q))]


def keys(d, n=None):
    """Median key peak of a burst (5 ms dB windows): local maxima 6 dB over the lowest of the 30 ms before them,
    within 25 dB of the loudest. Same rule as keys() in sound.mjs. n: keep only the n loudest (the keys the file
    holds over that span), so the music's own peaks in the mix do not pull the median down."""
    if len(d) < 3:
        return max(d)
    top = max(d)
    p = sorted((d[i] for i in range(1, len(d) - 1)
                if d[i] >= d[i - 1] and d[i] >= d[i + 1] and d[i] > top - 25 and d[i] - min(d[max(0, i - 6):i]) >= 6),
               reverse=True)
    if n:
        p = p[:max(3, n)]
    return p[len(p) // 2] if p else top


def first_key(v, t0, t1, floor):
    """Time of the first key of a burst in [t0, t1] on the 5 ms envelope: the first local maximum 6 dB over the
    lowest of the 30 ms before it and over floor (the bed + 3 dB: a key that is heard). None if none."""
    a, b = max(1, int(t0 / HOP)), min(len(v) - 1, int(t1 / HOP))
    for i in range(a, b):
        if v[i] >= v[i - 1] and v[i] >= v[i + 1] and v[i] >= floor and v[i] - min(v[max(0, i - 6):i]) >= 6:
            return i * HOP
    return None


def attack(v, t0, t1, before):
    """Time of the attack of the cue's sound in [t0, t1]: its first hit within 6 dB of the loudest (a click's
    press, not its release), then back from there while the envelope keeps falling and stays within 20 dB of the
    loudest (and 3 dB over what played before); None if nothing rises."""
    a, b = max(0, int(t0 / HOP)), max(0, int(t1 / HOP))
    while a + 1 < b and v[a + 1] < v[a] - 0.5:  # the window opens on an earlier sound's tail: skip its fall
        a += 1
    if b <= a:
        return None
    top = max(range(a, b), key=lambda i: v[i])
    floor = max(v[top] - 20, before + 3)
    if v[top] < floor:
        return None
    first = next(i for i in range(a, b) if v[i] >= max(v[top] - 6, floor))
    while first + 1 < b and v[first + 1] > v[first]:  # up to that hit's own top
        first += 1
    i, low = first, v[first]
    while i - 1 >= a and v[i - 1] >= floor and v[i - 1] <= low + 1.5:
        i -= 1
        low = min(low, v[i])
    return i * HOP


def listen(env, c, plan, video, project):
    """Where a struck cue or a swell lands in an envelope of the mix: (offset s or None, rise dB, earliest, latest, note)."""
    t, note, cue_t = c["t"], "", [x["t"] for x in plan["cues"] if x.get("on") != "span"]
    # what plays before it: a long swell is under way well before its loudest point, so read before it starts
    foot = min(t - 0.03, c["start"]) if c.get("on") == "peak" and "start" in c else t - 0.03
    before = max(-60.0, median(env_at(env, max(0.0, foot - 0.27), foot)))
    if c.get("on") == "peak":  # a swell: its loudest point is what lands
        # a riser and its impact share a frame: read the swell up to the hit, or the hit passes for its peak
        hit = min([x["lands"] for x in plan["cues"] if x["kind"] == "impact" and "lands" in x and -0.02 <= x["t"] - t <= 0.15], default=None)
        w = env_at(env, t - 0.1, t + 0.15 if hit is None else max(hit - 0.005, t - 0.05))
        off, rise = w.index(max(w)) * HOP - 0.1, max(w) - before
        # inside another swell's build (a whoosh under a riser) the loudest point is the other swell's:
        # find the cue's own file in the mix instead, and land its peak from where it plays
        under = [x for x in plan["cues"] if x is not c and x.get("on") == "peak" and x.get("start", x["t"]) < t < x.get("lands", x["t"]) - 0.05]
        found = by_file(video, project, c) if under and "start" in c and "lands" in c else None
        if heard(found):
            off, note = c["lands"] - t + found[0], f'found by its file under {under[0]["id"]} (correlation {found[1]:.2f})'
        return off, rise, -0.03, 0.08, note
    # the cue's sound from 200 ms before to 150 ms after, nearer this cue than any other cue
    prev = max([u for u in cue_t if u < t - 1e-6], default=None)
    nxt = min([u for u in cue_t if u > t + 1e-6], default=None)
    t0 = t - 0.2 if prev is None else max(t - 0.2, (prev + t) / 2)
    t1 = t + 0.15 if nxt is None else min(t + 0.15, (t + nxt) / 2)
    # an effect that ended before this cue is not its sound (typing that stops as the click lands)
    done = [x["end"] for x in plan["cues"] if x is not c and "end" in x and t0 < x["end"] <= t + 0.005]
    if done:
        t0 = max(done)
    # a swell landing on the same moment (riser → impact) owns everything up to its loudest point
    swell = [x.get("lands", x["t"]) for x in plan["cues"] if x.get("on") == "peak" and 0 <= t - x["t"] <= 0.1]
    if swell:
        t0 = max(t0, max(swell) + 0.005)
    at = attack(env, t0, t1, before)
    return None if at is None else at - t, max(env_at(env, t - 0.01, t + 0.12)) - before, EARLY, LATE, note


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("cues", nargs="?")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--target", type=float, help="the level asked for, when it is not the web's: the one given to master_audio.py")
    a = ap.parse_args()
    if not os.path.exists(a.video):
        sys.exit(f"no {a.video}: render it (and master it with scripts/master_audio.py) first")
    if os.path.isdir(a.video):
        sys.exit(f"{a.video} is a folder: give the rendered film (python3 sound_report.py {shlex.quote(os.path.join(a.video, 'out.mp4'))})")
    here = os.path.dirname(os.path.abspath(a.video))  # the project, or its renders/ folder
    cues_path = a.cues or next((c for c in (os.path.join(d, "sound", "cues.json") for d in (here, os.path.dirname(here)))
                                if os.path.exists(c)), os.path.join(here, "sound", "cues.json"))
    if not os.path.exists(cues_path):
        sys.exit(f"no {cues_path}: run node scripts/sound.mjs <project> first, or pass the cues file")
    plan = json.load(open(cues_path))
    project = os.path.dirname(os.path.dirname(os.path.abspath(cues_path)))
    env = envelope(a.video)
    if not env:
        sys.exit("no sound in the render: run node scripts/sound.mjs <project>, then render again")
    high = envelope(a.video, 250)
    au = analyse(a.video)
    onsets, clipping = au["onsets"]["events"], au["loudness"].get("clipping", {})
    rows, warns = [], []
    fails = [f"{c} is asked for by the film and never sounds: sound.mjs said why when it skipped it" for c in plan.get("skipped", [])]

    clips = [(c.get("start", c["t"]) - 0.02, c.get("end", c["t"] + 0.4)) for c in plan["cues"]]
    struck_clips = [k for k, c in zip(clips, plan["cues"]) if c.get("on") != "span"]  # a place is part of what an effect has to come out of
    free = [(i * HOP, v) for i, v in enumerate(env) if not any(s <= i * HOP <= e for s, e in struck_clips)]

    def bed_at(t, end):  # the bed's loud parts (90th percentile) where no effect plays, from 3 s before to the end of the typing: a hit that comes later hides nothing
        near = [v for u, v in free if t - 3 <= u <= end + 0.3] or [v for _, v in free] or env
        return max(-60.0, pct(near, 0.9))

    cue_t = sorted(c["t"] for c in plan["cues"])
    for c in plan["cues"]:
        t, note = c["t"], ""
        if t >= len(env) * HOP:
            off, rise, v = None, 0.0, "after the end of the sound"
        elif c["kind"] == "type":
            span = max(0.1, c["dur"]) + 0.03
            rise = keys(env_at(env, t, t + span), round(c["keyRate"] * span) if c.get("keyRate") else None) - bed_at(t, t + span)
            k = first_key(env, t - 0.03, t + 0.2, bed_at(t, t + span) + 3)  # the first key, on our own envelope
            off = None if k is None else k - t
            if rise >= 3 and (off is None or off > 0.1) and "start" in c and "lands" in c:  # its first key under a tear, a hit: its own file says where it plays
                found = by_file(a.video, project, c)
                if heard(found):
                    off, note = c["lands"] - t + found[0], f"found by its file over what else plays (correlation {found[1]:.2f})"
            v = "not heard" if rise < 3 else ("starts late" if off is None or off > 0.1 else "ok")
        elif c.get("on") == "span":  # a place: nothing lands, it only has to be there
            continue
        else:
            # over everything, then over 250 Hz: a bass tail does not hide a click, and a phone plays only the second
            tries = [listen(e, c, plan, a.video, project) for e in (env, high)]
            off, rise, lo, hi, note = max(tries, key=lambda r: (r[1] >= 3 and r[0] is not None and r[2] <= r[0] <= r[3], r[1]))
            if tries[1][1] < 3 <= rise:
                warns.append(f'{c["id"]} {c["kind"]}@{t}: silent on a phone ({tries[1][1]:+.1f} dB over 250 Hz): layer something with a body on it')
            # over a music bed, a drum hit near the cue reads as its sound: out of range, find the cue's own
            # file in the mix and land it from where it plays
            # (the same inside another swell: a tick under a riser; or while a long effect ends: a creak, a phone that buzzes)
            inside = any(x is not c and x["start"] < t < (x["lands"] if x.get("on") == "peak" else x.get("end", 0)) for x in plan["cues"]
                         if x.get("on") in ("peak", "onset") and "start" in x and "lands" in x)
            covered = False
            if (plan.get("music") or inside) and off is not None and not lo <= off <= hi and "start" in c and "lands" in c:
                found = by_file(a.video, project, c)
                if heard(found):
                    off, note = c["lands"] - t + found[0], f"found by its file over what else plays (correlation {found[1]:.2f})"
                else:
                    covered = found is not None  # what was measured is another sound: nothing is known of this one
            if covered:
                off, v = None, "covered by what plays with it: listen, and move or lift one of the two"
            elif off is None:
                v = "not heard" if rise < 3 else "no clear attack"
            elif off < lo:
                v = "early"
            elif off > hi:
                v = "late"
            else:
                v = "ok" if rise >= 3 and (c.get("on") == "peak" or off <= GOOD) else ("buried" if rise < 3 else "slightly late")
        rows.append({**c, "offset_ms": None if off is None else round(off * 1000), "rise_db": round(rise, 1), "verdict": v, **({"note": note} if note else {})})
        if v in ("early", "late", "not heard", "starts late", "after the end of the sound"):
            fails.append(f'{c["id"]} {c["kind"]}@{t}: {v}')
        elif v != "ok":
            warns.append(f'{c["id"]} {c["kind"]}@{t}: {v}')

    for s0, s1 in plan.get("silences", []):
        drop = pct(env_at(env, max(0.0, s0 - 1.5), s0), 0.75) - median(env_at(env, s0, s1))
        if drop < 12:
            over = [f'{c["id"]} {c["kind"]}@{c["t"]}' for c in plan["cues"] if c.get("start", c["t"]) < s1 - 0.05 and c.get("end", c["t"]) > s0 + 0.05]
            fails.append(f"the silence from {s0:g} to {s1:g} s is not heard ({drop:.0f} dB under what plays before it, 12 needed)"
                         + (f": {', '.join(over)} over it. Shorten them (dur), move them, or cut the tail (--room 0.3)" if over else ""))

    notes = sorted(c["t"] for c in plan["cues"] if c["kind"] == "note")
    chord = {b for a, b in zip(notes, notes[1:]) if b - a < 0.2}  # the notes of a chord count as one sound
    struck = [c["t"] for c in plan["cues"] if c["kind"] != "type" and c.get("on") != "span" and not (c["kind"] == "note" and c["t"] in chord)]
    for t in struck:
        n = sum(1 for u in struck if t <= u < t + 1)
        if n > 4:
            warns.append(f"busy: {n} struck sounds in 1 s from {t} s")
            break
    voice, said = plan.get("voice"), None
    if voice:
        said = spoken(a.video, project, voice)
        if said is None:
            warns.append("the voice was not checked: python3 has no numpy")
        else:
            if abs(said[0]) > 0.04:
                fails.append(f"the voice plays {said[0] * 1000:+.0f} ms off its place: the words on screen are not on the words said; render again after sound.mjs")
            for t0, t1, db in said[1]:
                if db < 10:
                    (fails if db < 6 else warns).append(f"the voice from {t0} to {t1} s stands {db:.0f} dB over the rest (10 to be followed without effort): --voice-duck higher, or fewer effects under it")
    if not plan.get("music") and not voice:
        for o in onsets:
            if o["strength"] >= 0.5 and not any(s <= o["t"] <= e for s, e in clips):
                warns.append(f'sound with no cue at {o["t"]} s (strength {o["strength"]})')

    (lufs, tp), clip = measure(a.video), clipping.get("count", 0)
    if lufs is None:
        fails.append("no sound in the render")
    else:
        low, high = LUFS if a.target is None else (a.target - 1, a.target + 1)
        if not low <= lufs <= high:
            fails.append(f"loudness {lufs} LUFS, outside {low:g} to {high:g}: run python3 scripts/master_audio.py" + (f" --target {a.target:g}" if a.target is not None else ""))
        if tp is not None and tp > TP_MAX:
            fails.append(f"true peak {tp} dBTP over {TP_MAX}: run python3 scripts/master_audio.py")
        if clip:
            fails.append(f"{clip} clipped samples, first at {clipping.get('firstAt')} s")

    mix = balance(a.video)
    for k, (lo, hi, under, over) in USUAL.items():
        if not lo <= mix[k] <= hi and plan.get("music"):  # a few effects alone have no balance to judge
            warns.append(f"{k} {mix[k]:.4f}, usual {lo:g}-{hi:g}: {under if mix[k] < lo else over}")
    out = {"video": a.video, "cues": rows, "mix": {k: round(v, 4) for k, v in mix.items()}, **({"voice": {"late": said[0], "phrases": said[1]}} if said else {}), "lufs": lufs, "true_peak": tp, "fails": fails, "warnings": warns}
    if a.json:
        print(json.dumps(out, indent=1))
    else:
        for r in rows:
            off = "   —  " if r["offset_ms"] is None else f'{r["offset_ms"]:+5d} ms'
            print(f'{r["id"]:>7} {r["kind"]:<7} {r["t"]:7.3f} s  {off}  {r["rise_db"]:+5.1f} dB  {r["verdict"]}' + (f'  ({r["note"]})' if r.get("note") else ""))
        print(f"loudness {lufs} LUFS, true peak {tp} dBTP, " + ", ".join(f"{k} {mix[k]:.3f} (usual {lo:g}-{hi:g})" for k, (lo, hi, *_) in USUAL.items()))
        if said:
            print("voice " + ", ".join(f"{t0:g}-{t1:g} s {db:+.0f} dB over the rest" for t0, t1, db in said[1]) + f", {said[0] * 1000:+.0f} ms off its place")
        for w in warns:
            print("warn:", w)
        for f in fails:
            print("FAIL:", f)
        print("sound: ok (measured, not heard)" if not fails else f"sound: {len(fails)} failing")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
