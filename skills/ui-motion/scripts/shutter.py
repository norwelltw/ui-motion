#!/usr/bin/env python3
"""Render a film with the blur of a real shutter: every picture is the average of 16 instants (180 degrees), whatever
moves: letters that stretch, drawings whose shape changes, a canvas. Nothing is cut at a box, nothing comes in stripes.
Use it when data-motion-blur slices or stripes a fast move (references/hyperframes.md, Traps).

    python3 scripts/shutter.py <project> -o film.mp4 [--shutter 180] [--slow 4]

It renders a copy of the project slowed down at 240 fps and averages the frames of the open shutter; the sound comes from a normal
render. The project is not touched. Count about 10 s of work per second of film; judge on a normal render first.
--shutter   degrees: 180 is a camera, 120 keeps fast type readable, 300 is heavy
--slow      4 by default (32 instants per picture of a 30 fps film); 2 is twice as fast, enough for calm films
For films that a GSAP timeline drives. Refused: a <video> (its own blur is in it, and it would not slow down).
A kit that opens its own shutter (stage.js, matter.js) does not need it.
"""
import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile

SLOW = """<script>(() => {
  const K = %(k)d, real = {}, held = [], marks = ["data-start", "data-duration", "data-end"];
  // the page builds itself with its true times; the renderer gets the long ones back when the timeline is registered
  const show = () => { for (const e of document.querySelectorAll("[data-duration],[data-start],[data-end]")) for (const a of marks) if (e.hasAttribute(a) && !held.some((h) => h[0] === e && h[1] === a)) { const v = e.getAttribute(a); if (/^[\\d.]+$/.test(v)) { held.push([e, a, v]); e.setAttribute(a, +(v / K).toFixed(6)); } } };
  const long = () => { for (const [e, a, v] of held) e.setAttribute(a, v); };
  const eye = new MutationObserver(show); eye.observe(document, { childList: true, subtree: true });
  const slow = (tl) => { eye.disconnect(); long(); if (!tl || tl.__slow || typeof tl.timeScale !== "function") return tl; const all = gsap.timeline({ paused: true }); all.__slow = true; return all.add(tl.timeScale(tl.timeScale() / K).paused(false), 0); };
  const box = () => new Proxy(real, { set(o, k, tl) { o[k] = slow(tl); return true; } });
  let now = box();
  Object.defineProperty(window, "__timelines", { configurable: true, get: () => now, set(v) { for (const k of Object.keys(v || {})) real[k] = slow(v[k]); now = box(); } });
  window.__shutterShow = show;
})();</script>"""


def sh(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode or "script_failure" in r.stdout + r.stderr:
        sys.exit(f"{' '.join(cmd[:4])} failed:\n{(r.stdout + r.stderr)[-1500:]}")
    return r.stdout


def stretched(html, k):
    """The page with every time of its clips multiplied by k, no sound, and its timelines slowed as they are registered."""
    html = re.sub(r"<audio\b.*?</audio>", "", html, flags=re.S | re.I)
    longer = lambda m: f'{m[1]}{float(m[2]) * k:g}{m[3]}'
    tag = lambda m: re.sub(r'(\bdata-(?:start|duration|end)\s*=\s*["\'])([\d.]+)(["\'])', longer, m[0])
    parts = re.split(r"(<script\b.*?</script>|<style\b.*?</style>)", html, flags=re.S | re.I)
    html = "".join(p if i % 2 else re.sub(r"<[a-zA-Z][^>]*>", tag, p) for i, p in enumerate(parts))
    first = re.search(r"<head\b[^>]*>", html, re.I) or re.search(r"<html\b[^>]*>", html, re.I)
    at = first.end() if first else 0
    html = html[:at] + SLOW % {"k": k} + html[at:]
    return re.sub(r"(<script\b(?![^>]*\bsrc=)[^>]*>)(?!\(\(\) => \{\s*const K)", r"\1window.__shutterShow?.();", html, flags=re.I)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("project")
    p.add_argument("-o", "--output", required=True)
    p.add_argument("--shutter", type=float, default=180)
    p.add_argument("--slow", type=int, default=4, choices=(1, 2, 4))
    a = p.parse_args()
    page = os.path.join(a.project, "index.html")
    html = open(page, encoding="utf-8").read()
    if re.search(r"<video\b", html, re.I):
        sys.exit("there is a <video> in this film: it carries its own blur and would not slow down. Use data-motion-blur.")
    fps = int(float((re.search(r'data-fps\s*=\s*["\']([\d.]+)', html) or [0, 30])[1]))
    if 240 * a.slow % fps:
        sys.exit(f"{fps} images a second do not divide {240 * a.slow}: 24, 30 or 60, with --slow 4")
    each = 240 * a.slow // fps                      # instants between two pictures of the film
    open_for = max(1, min(each, round(each * a.shutter / 360)))
    hf = shutil.which("hyperframes")
    hf = [hf] if hf else ["npx", "hyperframes"]
    with tempfile.TemporaryDirectory() as tmp:
        work = os.path.join(tmp, "slow")
        shutil.copytree(a.project, work, ignore=shutil.ignore_patterns(".hyperframes", "node_modules", "renders", "*.mp4"))
        with open(os.path.join(work, "index.html"), "w", encoding="utf-8") as f:
            f.write(stretched(html, a.slow))
        plain, many = os.path.join(tmp, "plain.mp4"), os.path.join(tmp, "many.mp4")
        sh(hf + ["render", a.project, "-f", str(fps), "-q", "draft", "-o", plain])
        sh(hf + ["render", work, "-f", "240", "--page-motion-blur", "off", "-o", many])
        mix = f"tmix=frames={open_for},select='eq(mod(n\\,{each})\\,{open_for - 1})',setpts=N/{fps}/TB"
        sh(["ffmpeg", "-v", "error", "-y", "-i", many, "-i", plain, "-map", "0:v", "-map", "1:a?", "-vf", mix, "-r", str(fps),
            "-c:v", "libx264", "-crf", "14", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", a.output])
    print(f"{a.output}: each picture averages {open_for} instants ({a.shutter:g} degrees). Master its sound next (scripts/master_audio.py)")


if __name__ == "__main__":
    main()
