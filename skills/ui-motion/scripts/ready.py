#!/usr/bin/env python3
"""Is this film finished? Every check of SKILL.md §7 at once, one line each. Exit 0: ready. Exit 1: not ready.

    python3 scripts/ready.py film.mp4 [project] [--plan SHOTS.md] [--facts facts.md] [--target -23]
    python3 scripts/ready.py film.mp4 [project] --seen "a loaf bursts, and its smell pulls people out of bed" --on cut2.mp4

project: the folder of index.html; left out, the film's own folder, or the one folder in it that has a page. The plan is the project's SHOTS.md, the figures its facts.md, the sound its sound/cues.json, unless said otherwise.
A film your own program rendered has no page and is checked all the same: film.mp4 and its SHOTS.md are enough.
    ok     passes
    look   does not stop the film: a place to look at, and to explain or fix
    FAIL   stops it, with the lines that say why. The whole report of each check is in ready/<check>.txt, beside the film
eyes: has somebody fresh seen THIS film? After the jury (references/jury.md), give --seen what the new agent said happens in
it, in its own words, and --on the file it was shown (film.mp4 itself, or the cut before). A film whose pictures have changed
since is a film that nobody has seen: show it again.
It also makes the sheets to look at: ready/sheet.jpg, ready/phone.jpg (does it read on a phone?), ready/joins/, ready/hinge.jpg,
and, when the film has no page, ready/lines.jpg: every line of the plan as it stands on the film (lines.py).
A film that is NOT READY is not delivered with a word of excuse: fix it, or change the plan and what it plans.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)  # python3 -I leaves it out
import plan

STILL, LONGEST = 10, 0.3   # %, s: the targets of SKILL.md §7
W, H, RATE, OTHER, CHANGED = 32, 18, 4, 16, 0.08  # a thumbnail, how many a second, levels apart where they differ most (3 x 3 cells), share of the film
BAD, SOFT = re.compile(r"^\s*(?:FAIL|error)\b|\bFAIL\b|\berror:", re.I), re.compile(r"^\s*(?:warn(?:ing)?\b|(?:bare|thin) from|last frame:)|\bWARN\b|NOTHING CHECKED|^\s*empty frames(?!: none)", re.I)


def pictures(film):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", film, "-vf", f"fps={RATE},scale={W}:{H}:flags=area,format=gray", "-f", "rawvideo", "-"], capture_output=True, check=True).stdout
    return [raw[i:i + W * H] for i in range(0, len(raw) - W * H + 1, W * H)]


def apart(a, b):
    """Levels between two thumbnails, in the 3 x 3 cells where they differ most: the average of the whole hides a small thing that came or went."""
    d = [abs(x - y) for x, y in zip(a, b)]
    return max(sum(sum(d[(y + i) * W + x:(y + i) * W + x + 3]) for i in range(3)) for y in range(H - 2) for x in range(W - 2)) / 9


def eyes(film, memory, said, shown):
    """(level, line): has a fresh eye seen these pictures."""
    now = pictures(film)
    if said:
        if not shown or not os.path.isfile(shown):
            return "FAIL", "which file was the new agent shown? Give it with --seen: --on cut2.mp4, or --on film.mp4 when it saw this very one"
        if len(said.split()) < 4 or plan.UNTOLD.match(said):
            return "FAIL", 'say what the new agent said happens in the film, in its own words: --seen "a loaf bursts, ..."'
        with open(memory, "w", encoding="utf-8") as f:
            json.dump({"said": said, "pictures": [p.hex() for p in pictures(shown)]}, f)
    if not os.path.exists(memory):
        return "FAIL", 'nobody fresh has seen this film: the jury of references/jury.md, then --seen "what it said happens" --on the file it was shown'
    with open(memory, encoding="utf-8") as f:
        then = json.load(f)
    old = [bytes.fromhex(p) for p in then["pictures"]]
    far = [i for i, p in enumerate(now) if i >= len(old) or apart(p, old[i]) > OTHER]
    if len(now) and (len(far) + max(0, len(old) - len(now))) / len(now) > CHANGED:
        return "FAIL", f"{len(far) / RATE:.1f} s of the film have changed since somebody saw it (from {far[0] / RATE if far else len(now) / RATE:.1f} s): show it to a new agent, then --seen --on"
    return "ok", f'seen: "{then["said"]}"'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("film")
    ap.add_argument("project", nargs="?")
    ap.add_argument("--plan")
    ap.add_argument("--facts")
    ap.add_argument("--target")
    ap.add_argument("--seen")
    ap.add_argument("--on")
    o = ap.parse_args()
    if not os.path.isfile(o.film):
        sys.exit(f"ready: no {o.film}: render it first")
    o.film = os.path.abspath(o.film)
    home = os.path.dirname(o.film)
    heard = os.path.splitext(o.film)[0] + "-sound"  # sound_on.mjs: a page with no picture, for the sound of a film made elsewhere
    inside = [d.path for d in os.scandir(home) if d.is_dir() and not d.name.endswith("-sound") and os.path.exists(os.path.join(d.path, "index.html"))]
    project = os.path.abspath(o.project) if o.project else home if os.path.exists(os.path.join(home, "index.html")) or len(inside) != 1 else inside[0]
    beside = lambda given, name: os.path.abspath(given) if given else next((p for p in (os.path.join(project, name), os.path.join(home, name)) if os.path.exists(p)), None)
    shots, facts, page = beside(o.plan, "SHOTS.md"), beside(o.facts, "facts.md"), os.path.exists(os.path.join(project, "index.html"))
    if not shots or not os.path.exists(shots):
        sys.exit("ready: no SHOTS.md: give --plan. A film without a plan has nothing to be checked against")
    text = open(shots, encoding="utf-8").read()
    out = os.path.join(home, "ready")
    os.makedirs(out, exist_ok=True)
    py, js = lambda name, *a: [sys.executable, os.path.join(HERE, name), *a], lambda name, *a: ["node", os.path.join(HERE, name), project, *a]
    footage, cues = plan.film_of(text) == "footage", os.path.join(project, "sound", "cues.json")
    if not os.path.exists(cues) and os.path.exists(os.path.join(heard, "sound", "cues.json")):
        cues = os.path.join(heard, "sound", "cues.json")
    todo = {
        "plan": py("plan.py", shots),
        "motion": py("motion_report.py", o.film, "--plan", shots),
        "fill": py("fill.py", o.film, "--plan", shots),
        "pace": py("pace.py", o.film, "--plan", shots),
    }
    if any(plan.seconds(j.get("at")) is not None for j in plan.rows(text, "Joins")):
        todo["joins"] = py("joins.py", o.film, os.path.join(out, "joins"), "--plan", shots)
    else:
        todo["joins"] = py("joins.py", o.film, os.path.join(out, "joins"), "--at", "0.1")
    if footage:
        todo["soft"] = py("soft.py", o.film)
        todo["hinge"] = py("hinge.py", o.film, "--plan", shots, "-o", os.path.join(out, "hinge.jpg"))
    if os.path.exists(cues):
        todo["sound"] = py("sound_report.py", o.film, cues, *(["--target", o.target] if o.target else []))
    if page:
        todo["preflight"] = py("preflight.py", project)
        for name in ("framing", "words", "behind"):
            todo[name] = js(f"{name}.mjs")
        if facts:
            todo["facts"] = js("facts.mjs", facts)
    elif plan.words(text):
        todo["lines"] = py("lines.py", o.film, "--plan", shots, "-o", os.path.join(out, "lines.jpg"))
    todo["sheet"] = ["bash", os.path.join(HERE, "sheet.sh"), o.film, os.path.join(out, "sheet.jpg"), "4", "8", "270"]
    todo["phone"] = ["bash", os.path.join(HERE, "sheet.sh"), o.film, os.path.join(out, "phone.jpg"), "2", "5", "360"]

    def run(item):
        name, cmd = item
        r = subprocess.run(cmd, capture_output=True, text=True, cwd=home if not page else project)
        said = (r.stdout + r.stderr).strip()
        with open(os.path.join(out, f"{name}.txt"), "w", encoding="utf-8") as f:
            f.write(said + "\n")
        lines = [l.strip() for l in said.splitlines() if l.strip()]
        if name == "facts" and "0 figures shown, 0 given" in said:
            return name, "ok", []
        if r.returncode and "NOTHING CHECKED" in said and not re.search(r"^\s*FAIL\b", said, re.M):
            return name, "look", [l for l in lines if "NOTHING CHECKED" in l]
        if r.returncode:
            return name, "FAIL", [l for l in lines if BAD.search(l) and not re.match(r"[\w. ]+: \d+ (?:fail|error)", l)] or lines[-3:]
        if name == "motion":
            still, longest = (re.search(p, said) for p in (r"still[^\n]*?(\d+(?:\.\d+)?)\s*%", r"longest[^\n]*?(\d+(?:\.\d+)?)\s*s"))
            if (still and float(still[1]) > STILL) or (longest and float(longest[1]) > LONGEST):
                return name, "look", [l for l in lines if "still" in l.lower() or "longest" in l.lower()]
        soft = [l for l in lines if SOFT.search(l) and not re.search(r"\b0 warn", l)]
        return name, "look" if soft else "ok", soft

    began = time.time()
    with ThreadPoolExecutor(max(2, min(6, (os.cpu_count() or 4) // 2))) as pool:
        seen = pool.submit(eyes, o.film, os.path.join(out, "seen.json"), o.seen, o.on)
        done = list(pool.map(run, sorted(todo.items(), key=lambda t: t[1][0] != "node")))  # the browser ones are the longest
    level, line = seen.result()
    done.append(("eyes", level, [line]))
    if "sound" not in todo:
        done.append(("sound", "look", [f"no {os.path.relpath(cues, home)}: the attacks, the voice and the levels were not checked (sound_report.py)"]))
    if not page:
        done.append(("page", "look", [f"no index.html in {project}: no script looked for words cut, hidden or never seen whole. Give the project's folder; the film has no page? "
                                       + ("Read lines.jpg, letter for letter, beside lines.txt" if "lines" in todo else "Its plan has no `## Words` to read either")]))
    for name, level, lines in sorted(done, key=lambda d: ("ok", "look", "FAIL").index(d[1])):
        if name in ("sheet", "phone", "lines") and level == "ok":
            continue
        head, rest = ("", lines[:6]) if name != "eyes" else (lines[0], [])
        print(f"{level:<5} {name}{' ' + head if head else ''}")
        for l in rest:
            print(f"        {l[:400]}")
        if len(lines) > 6:
            print(f"        ... {len(lines) - 6} more in {os.path.join(out, name + '.txt')}")
    failed = [name for name, level, _ in done if level == "FAIL"]
    print(f"look at: {out}/sheet.jpg, phone.jpg, joins/" + (", hinge.jpg" if footage else "") + (", lines.jpg" if "lines" in todo else ""))
    print(f"NOT READY: {', '.join(failed)}" if failed else "READY", f"({time.time() - began:.0f} s)")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
