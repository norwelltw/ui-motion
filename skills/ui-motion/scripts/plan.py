#!/usr/bin/env python3
"""Check a film's SHOTS.md before building it, and play its words alone at the film's tempo.

    python3 scripts/plan.py SHOTS.md                                   # the checks below; exit 1 on an error
    python3 scripts/plan.py SHOTS.md --play words.html [--music bed.wav] # + a page that shows the words, nothing else

Reads a few lines and three tables (times in seconds; extra columns are ignored):
    Film: product                            (product, results, type, explainer, logo or footage; product when absent)
    Product: Tidemark                        (a product film only)
    Matter: the receipts are photographed    (what in the film circles, rounded rectangles and even strokes cannot draw)
    Holds: 5.20-5.90                         (stillness you chose, 2 s at most; motion_report.py --plan leaves it out)
    Silences: 3.70-4.00, 11.70-12.00          (or "Silences: none", a film without music)
    Hinge: 4.80, a log breaks (clip 12.4)    (a film made of footage only: what happens in the shot, inside the sentence)
    Carried: the end is painted on the lorry (footage: what in the shot says the line, and how)
    Seen: "the last lorry" 3.10, it fills two thirds of the frame (clip 12.4)   (footage: what the words claim, where it is seen)
    Arc: noon, the whole yard → dusk, the cab (footage: the first picture, an arrow, the last one)
    Wanted: "send it tonight" 8.60, one dock lit and free (footage: what the brief wants people to do, in its words, and the picture that says it)

    ## Opening            | Step | At | What is seen |            before, cause, after, all within 2 s
    ## Words              | In | Out | Line | Changes under it |  the film's own lines, not the text inside the product;
                                                                  changes = times at which the picture changes
    ## Joins              | At | From | To | What stays | How |   one row per change of shot

Errors: a line that cannot be read (words / 3 + 0.5 s, lines read one after the other), a line held 1.5 s or more with
fewer than two changes under it (unless a hold covers it), a product not named in the first 3 s, an opening without its
three steps or longer than 2 s, a join with nothing that stays, a circle that grows into the next scene, a fade between
two scenes, more than one flood of colour, a film with no matter in it, a last line that ends on a comma.
What changes with the film: only a product film names a product; the opening's three steps are for a product film and an
explainer; a type film gives each row of `## Words` a `Means` and a `Move` (references/type.md) and reads at 0.2 s a word,
0.3 s at least, because the words come one at a time; a logo film needs no words, one hold of 1 s or more at its end;
a film made of footage has shown its `Boards:` (elsewhere a warning) and names its `Hinge:`, and the row of `## Words` that answers it starts with it; it says what `Carried:` the sentence,
at which second each thing it claims is `Seen:`, the `Arc:` of its picture, the picture of what is `Wanted:` in its last part, the `Partner:` that answers and when it acts, what a fresh eye has `Told:` of its rough cut, what happens `Last:`, within 2 s of the title, and never goes more than 1 s without words, the hinge, the acts of the partner and the holds excepted (references/footage.md).
A line that the voice says (voice/words.js beside SHOTS.md, written by voice.mjs) is read with the ear: 0.2 s a word, 0.3 s at least.
"""
import argparse
import html
import json
import os
import re
import sys
import unicodedata

READ, SETTLE, NAME_BY, OPENING_BY, HELD, HOLD_MAX, EMPTY, WORDLESS, WHOLE, ALONE, ENDING = 1 / 3, 0.5, 3.0, 2.0, 1.5, 2.0, 1.0, 2.5, 1.0, 2.0, 0.6
NONE = re.compile(r"(none|no|aucune?)\b", re.I)
UNTOLD = re.compile(r"(none|no|not|nobody|nothing|never|aucune?|rien|personne|pas)\b", re.I)
# words that something runs into; what does it on the page is named beside them (kTouch, kShove, lorry.js)
PUSHED = re.compile(r"\b(?:knock|push|kick|shove|trampl|bump|hit|str[iu][ck]+|swe[ep]|thr[oe]w|toppl|scatter|crash|land|step|tread|trod|jump|fl(?:y|ies|ew)|roll|run|ran)\w*\b[^.;]*\b(?:letters?|words?|line|sentence|title|name|figure)\b"
                    r"|\b(?:letters?|words?|line|sentence|title|name|figure)\b[^.;]*\b(?:knock|push|kick|shove|trampl|toppl|scatter|fl(?:y|ies|ew)|give way)"
                    r"|[”»\"][^.;]*\b(?:knock|push|kick|shove|trampl|toppl|scatter)", re.I)
TOOL = re.compile(r"\bk[A-Z]\w+|\.(?:js|py)\b")
ROUND, GROWS = r"\b(?:circle|disc|disk|dot|hole|ring|bubble|ball)\b", r"\b(?:grow|expand|swell|widen|scale)(?:s|ing)?\b"
# a ball may open a door and a dot fill its slot: it is a join when what they open or fill is the picture, or the round shape itself
IRIS = re.compile(rf"\biris\b|circle\(|{ROUND}[^.;|]*{GROWS}|{GROWS}[^.;|]*{ROUND}|{ROUND}[^.;|]*\bopens\b(?!\s+(?:the|an?|its)\b)"
                  rf"|{ROUND}[^.;|]*\b(?:open|fill|flood)(?:s|ing)?\b[^.;|]*\b(?:frame|screen|ground|picture|scene)\b|\bopen(?:s|ing)?\s+(?:in |into )?an?\s+(?:\w+\s+)?{ROUND}", re.I)
FADE = re.compile(r"(?<!no )(?<!not a )\b(?:cross-?)?(?:fade|dissolve)s?\b", re.I)
FILMS = ("product", "results", "type", "explainer", "logo", "footage")


def rows(text, title):
    """The table under `## title`, as a list of {lower-case column: cell}."""
    part = re.search(rf"^##\s+{title}\b.*?\n(.*?)(?=^##\s|\Z)", text, re.M | re.S | re.I)
    lines = [l.strip() for l in part.group(1).splitlines() if l.strip().startswith("|")] if part else []
    cells = [[re.sub(r"<br\s*/?>", " ", re.sub(r"[*`]", "", c)).strip() for c in l.strip("|").split("|")] for l in lines]
    if len(cells) < 3:
        return []
    return [dict(zip([h.lower() for h in cells[0]], c)) for c in cells[2:]]


def numbers(cell):
    return [float(x.replace(",", ".")) for x in re.findall(r"\d+(?:[.,]\d+)?", cell or "")]


def seconds(cell):
    n = numbers(cell)
    return n[0] if n else None


def bare(line):
    """The words of a line with neither accents, capitals nor punctuation."""
    flat = unicodedata.normalize("NFD", line.lower().replace("’", "'"))
    return [w for w in (re.sub(r"[^\w']|_", "", w) for w in flat.split()) if re.search(r"\w", w)]


def need(line, film="product", said=""):
    """Seconds a line takes to read; said: what the voice says, as bare words with a space on each side."""
    n = len([w for w in line.split() if re.search(r"\w", w)])
    return max(0.3, n * 0.2) if film == "type" or heard(line, said) else n * READ + SETTLE


def heard(line, said):
    return bool(said and bare(line)) and f" {' '.join(bare(line))} " in said


def voice_of(shots):
    """What the voice of the film says (voice/words.js beside the shot list), for need(); "" without one."""
    f = os.path.join(os.path.dirname(os.path.abspath(shots)), "voice", "words.js")
    if not os.path.exists(f):
        return ""
    js = open(f, encoding="utf-8").read()
    data = json.loads(js[js.index("window.kWords = ") + 16:].rstrip().rstrip(";"))
    return f" {' '.join(bare(' '.join(l['text'] for l in data['lines'])))} "


def words(text):
    out = []
    for r in rows(text, "Words"):
        a, b = seconds(r.get("in")), seconds(r.get("out"))
        if a is not None and b is not None and r.get("line"):
            out.append({"in": a, "out": b, "line": r["line"], "means": r.get("means", ""), "move": r.get("move", ""), "changes": [t for t in numbers(r.get("changes under it")) if a <= t <= b]})
    return sorted(out, key=lambda w: w["in"])


def head(text, key):
    m = re.search(rf"^\W*{key}[^\w\n]*:[^\w\n]*(.+)$", text, re.M | re.I)
    return re.sub(r"[*`]", "", m.group(1)).strip() if m else ""


def spans(text, key):
    """The times of a line, "none" and what stands in brackets left out."""
    n = r"(\d+(?:[.,]\d+)?)\s*s?"
    said = re.sub(r"\(.*?(\)|$)", "", head(text, key))
    return [] if NONE.match(said) else [tuple(float(x.replace(",", ".")) for x in m) for m in re.findall(rf"{n}\s*(?:[-–]|to\b)\s*{n}", said)]


def claims(text, key="Seen"):
    """What the line `key:` quotes, with the second at which it is seen (None when it gives none)."""
    said = re.search(rf"^\W*{key}[^\w\n]*?:(.*)$", text, re.M | re.I)  # head() would eat the first quotation mark
    return [(q.strip(), seconds(rest)) for q, rest in re.findall(r'[“«"]([^“”«»"]+)[”»"]([^“«"]*)', said.group(1))] if said else []


def lacks(text, key, why):
    """What to call a line that fails: absent, or there without what makes it readable."""
    return f"no `{key}:` line" + (f" that can be read: {why}. It is" if len(head(text, key).split()) > 1 and why else "")


def film_of(text):
    return (re.findall(r"[a-z]+", head(text, "Film").lower()) or ["product"])[0]


def check(text, said=""):
    errors, warnings = [], []
    lines, film, holds = words(text), film_of(text), spans(text, "Holds")
    if film not in FILMS:
        errors.append(f"`Film: {film}` is not one of {', '.join(FILMS)}")
    if film == "logo" and not any(b - a >= 1 for a, b in holds):
        errors.append("a logo film ends on a hold of 1 s or more: give it as `Holds: 4.60-6.00`")
    if not lines and film != "logo":
        errors.append("no `## Words` table with In, Out and Line")
    at = 0.0
    for w in lines:
        held, read = w["out"] - w["in"], need(w["line"], film, said)
        at = max(at, w["in"]) + read
        if held + 1e-6 < read:
            errors.append(f'"{w["line"]}" stays {held:.2f} s and takes {read:.2f} s to read: hold it longer or cut words')
        elif at > w["out"] + 1e-6:
            errors.append(f'"{w["line"]}" is still being read at {at:.2f} s and leaves at {w["out"]:.2f} s: the lines before it take the time')
        if film == "type" and not (w["means"] and w["move"]):
            errors.append(f'"{w["line"]}" has no `Means` or no `Move`: say what the word does, then the move that does it')
        moving = held - sum(max(0, min(b, w["out"]) - max(a, w["in"])) for a, b in holds)
        if moving >= HELD and len(w["changes"]) < 2:
            errors.append(f'"{w["line"]}" is held {held:.2f} s over {len(w["changes"])} change(s): give two or more times at which the picture changes under it')
    if film == "footage":
        hinge = seconds(head(text, "Hinge"))
        # the last row is the title: an event that waits for it comes after the sentence
        inside = lines[1:-1] if len(lines) > 2 else lines[-1:] if len(lines) == 1 or lines and len(lines[0]["line"].split()) < 5 else []
        if hinge is None:
            errors.append("no `Hinge:` line: the second at which something happens in the shot, and what (references/footage.md, §2)")
        elif lines and not any(-0.1 - 1e-6 <= w["in"] - hinge <= 0.6 + 1e-6 for w in inside) and not any(f" {' '.join(bare(q))} " in f" {' '.join(bare(w['line']))} " and w["in"] + SETTLE <= hinge < w["out"] for q, _ in claims(text, "Hinge") for w in lines[:-1]):
            errors.append(f"nothing is said on the hinge at {hinge:g} s: it happens inside the sentence, not after it. Cut the sentence there in two rows; the second starts within 0.6 s of the event. Or the event runs into words that stand: quote them (`Hinge: 5.10, the tray knocks \"by six\" over`)")
        carried, arc = head(text, "Carried"), [" ".join(bare(x)) for x in re.split(r"→|->|=>", head(text, "Arc"))]
        if not carried or re.fullmatch(r"(none|nothing|no|aucune?|rien)\W*", carried, re.I):
            errors.append("no `Carried:` line: what in this shot says the line (it is written on it, uncovers it, is one of its signs, lights it, is named at its turn). Without it the words are a caption on a clip (references/footage.md, §2)")
        elif PUSHED.search(carried) and not TOOL.search(carried):
            errors.append("`Carried:` has words that something runs into, and not what makes them touch: `(kTouch, lorry.js)`. scripts/touch.py reads where the filmed thing is at every picture, kTouch lets each letter go when it is reached and not before. Letters that leave by themselves beside it are the first thing people see (references/footage.md, §2)")
        seen, shown = head(text, "Seen"), claims(text)
        if len(seen.split()) < 5 if NONE.match(seen) else not shown or any(t is None for _, t in shown):
            bald = [q for q, t in shown if t is None]
            errors.append(lacks(text, "Seen", f'"{bald[0]}" has no second after it' if bald else "it quotes nothing") + ": each number, size, person or gesture that the words claim, quoted, and the second at which it is seen (`\"the last lorry\" 3.10, it fills two thirds of the frame (clip 12.4)`), or `none,` and why nothing in them can be seen (references/footage.md, §2)")
        for q, t in shown if lines else ():
            said_in = [w for w in lines if f" {' '.join(bare(q))} " in f" {' '.join(bare(w['line']))} "]
            if not said_in and f" {' '.join(bare(q))} " not in f" {' '.join(bare(' '.join(w['line'] for w in lines)))} ":
                errors.append(f'`Seen:` quotes "{q}", which no line of the film says')
            elif said_in and t is not None and t > said_in[-1]["out"] + 1e-6:
                errors.append(f'"{q}" is only seen at {t:g} s, once its words have gone ({said_in[-1]["out"]:g} s): the eye must have it while it is said, or before')
        wanted, asked = head(text, "Wanted"), claims(text, "Wanted")
        if len(wanted.split()) < 5 if NONE.match(wanted) else not asked or asked[0][1] is None:
            errors.append("no `Wanted:` line: what the brief wants people to do or to want, quoted from it, and the second at which a picture says it with the words hidden (`\"send it tonight\" 8.60, one dock lit and free, the others full`), or `none,` and why the brief asks for nothing (references/footage.md, §2)")
        elif asked and lines and not ENDING * lines[-1]["out"] <= asked[0][1] < lines[-1]["out"]:
            errors.append(f"`Wanted:` at {asked[0][1]:g} s is not in the last part of the film ({ENDING * lines[-1]['out']:g}-{lines[-1]['out']:g}): what people are left with is the last picture they were given")
        if len(arc) < 2 or not all(arc):
            errors.append("no `Arc:` line with an arrow in it: the first picture → the last one (references/footage.md, §2)")
        told, last = head(text, "Told"), seconds(head(text, "Last"))
        if not told or UNTOLD.match(told):
            errors.append("no `Told:` line: what a fresh agent said happens in the rough cut that was chosen, in its own words. It did not name the event of `Hinge:`? Then nobody will (references/jury.md, the rough cuts)")
        if last is None:
            errors.append("no `Last:` line: `8.60, what still happens in the shot while the title stands`, so that the film does not end on a card (references/footage.md, §2)")
        elif lines and not lines[-1]["in"] + SETTLE <= last < lines[-1]["out"]:
            errors.append(f"`Last:` at {last:g} s is not while the title stands ({lines[-1]['in']:g}-{lines[-1]['out']:g}): {SETTLE:g} s after it has come at the earliest, and before the end")
        elif lines and last > lines[-1]["in"] + ALONE + 1e-6:
            errors.append(f"`Last:` at {last:g} s comes once the title has stood alone for {last - lines[-1]['in']:.1f} s: {ALONE:g} s at most, or the film has ended before its end. Bring it closer, or bring the title later (references/footage.md, §2)")
        partner = head(text, "Partner")
        acts = [] if NONE.match(partner) else numbers(re.sub(r"\(.*?\)", "", partner))  # the time in the clip is not a time of the film
        if len(partner.split()) < 5 if NONE.match(partner) else len(acts) < 2:
            errors.append(lacks(text, "Partner", f"it gives {len(acts)} second{'' if len(acts) == 1 else 's'} of the film and needs two") + ": the second thing of the shot, the one that answers, and the seconds at which it acts (`the barrier of the yard (filmed, clip 2.0): down at 1.20, lifts at 3.10, comes down at 8.60`), or `none,` and what the fresh agent said against the cut that had one (references/footage.md, §2)")
        elif not NONE.match(partner) and not re.search(r"\b(filmed|clip|built)\b", partner, re.I):
            warnings.append("the partner was neither filmed nor built: say `(filmed, clip 2.0)` or `(built, stage.js)`. One laid over the shot is seen as stuck on more often than not: look once more at what stands in the clip, or build the place around it (references/footage.md, §2, the clip as a thing of a place)")
        if arc[0] and len(arc) > 1 and arc[0] == arc[-1]:
            errors.append("the film ends where it began: the last picture of `Arc:` has another light, another place or another distance than the first")
        for a, b in zip(lines, lines[1:]):
            busy = (hinge is not None and a["out"] - 0.1 <= hinge <= b["in"] + 0.1) or any(x < b["in"] and y > a["out"] for x, y in holds) or any(a["out"] <= t <= b["in"] for t in acts)
            if b["in"] - a["out"] > WORDLESS + 1e-6:
                errors.append(f'no words from {a["out"]:.2f} to {b["in"]:.2f} s, event or not: {WORDLESS:g} s at most, or the film waits. Bring the title closer, or let the event come while the sentence stands')
            elif b["in"] - a["out"] > EMPTY + 1e-6 and not busy:
                errors.append(f'no words from {a["out"]:.2f} to {b["in"]:.2f} s, and nothing decided there: bring the next line closer, or give the hinge, an act of the `Partner:` or a hold to that place')
        for a, b in zip(lines[:-1], lines[1:-1]):
            if not re.search(r"[.!?…]\W*$", a["line"]) and a["out"] < b["in"] + WHOLE - 1e-6:
                errors.append(f'"{a["line"]}" leaves at {a["out"]:.2f} s: the sentence is never read whole. Keep it, or bring it back, until {WHOLE:g} s after "{b["line"]}" has come. `Out` is when a line leaves the screen, not when the next one joins it: the two rows overlap')
    for w in lines:
        if w["out"] == max(x["out"] for x in lines) and re.search(r",\W*$", w["line"]):
            errors.append(f'"{w["line"]}" ends the film on a comma: on a line of its own the name is a name, the break does the work of the comma. Set it without')
    product = head(text, "Product")
    if film == "product":
        if not product:
            errors.append("no `Product: name` line")
        elif not any(product.lower() in w["line"].lower() and w["in"] + SETTLE <= NAME_BY for w in lines):
            errors.append(f"{product} is not named in a line readable by {NAME_BY:g} s")
    steps = {r.get("step", "").lower(): seconds(r.get("at")) for r in rows(text, "Opening")}
    missing = [s for s in ("before", "cause", "after") if steps.get(s) is None]
    if film in ("product", "explainer"):
        if missing:
            errors.append("`## Opening` lacks: " + ", ".join(missing))
        elif not steps["before"] <= steps["cause"] < steps["after"] <= OPENING_BY:
            errors.append(f"the opening must go before, cause, after within {OPENING_BY:g} s (now {steps['before']}, {steps['cause']}, {steps['after']})")
    matter = head(text, "Matter")
    if not matter or NONE.match(matter):
        (warnings if film in ("type", "logo") else errors).append("no `Matter:` line: name what in this film a program could not have drawn with circles, rounded rectangles and even strokes (references/paper.md, drawn.md, stage.md)")
    if not re.search(r"\b(?:[2-9]|two|three|four|deux|trois|quatre)\b", head(text, "Boards"), re.I):
        (errors if film == "footage" else warnings).append(lacks(text, "Boards", "it does not say how many") + ": two or three ideas drawn in three stills each and shown to a fresh eye, the one chosen and why (references/jury.md, the pitch). The first idea is rarely the best one")
    joins = rows(text, "Joins")
    if not joins and film != "logo":
        errors.append("no `## Joins` table")
    for j in joins:
        at, how = j.get("at", "?"), j.get("how", "")
        if not re.search(r"\w", j.get("what stays", "")):
            errors.append(f"join at {at}: nothing in `What stays`")
        if IRIS.search(how):
            errors.append(f"join at {at}: a round shape grows into the next scene, the join of every generated film: let the object itself become the ground, or cut on the beat (references/transitions.md)")
        if FADE.search(how):
            errors.append(f"join at {at}: a fade between two scenes is no join: carry something across, or cut on the beat")
    floods = [j.get("at", "?") for j in joins if re.search(r"\b(?:flood|spill)", j.get("how", ""), re.I)]
    if len(floods) > 1:
        errors.append(f"{len(floods)} floods of colour (at {', '.join(floods)}): one in a film is an event, two are a habit")
    for a, b in holds:
        if b - a > HOLD_MAX + 1e-6:
            errors.append(f"the hold {a:g}-{b:g} is {b - a:.1f} s of dead picture: {HOLD_MAX:g} s at most, and something alive in it before that")
    for key in ("Holds", "Silences"):
        said = head(text, key)
        if said and not spans(text, key) and not NONE.match(said):
            errors.append(f"`{key}:` gives no time that can be read: write 5.20-5.90, several with commas, or none")
    if not head(text, "Silences"):
        warnings.append("no `Silences:` line: name where the music gives way before a strong beat, or write none")
    return errors, warnings


PAGE = """<!doctype html><meta charset="utf-8"><title>Words alone</title>
<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#111;color:#f4f4f0;font:700 5vw/1.25 system-ui;text-align:center}
#b{position:fixed;left:0;bottom:0;height:6px;background:#f4f4f0;width:0}#c{position:fixed;right:24px;bottom:20px;font:500 16px system-ui;color:#888}
button{font:600 20px system-ui;padding:14px 22px;border:0;border-radius:10px;cursor:pointer}</style>
<main id="t"><button>Play the words</button></main><i id="b"></i><span id="c"></span>%AUDIO%
<script>const W=%WORDS%,END=%END%,t=document.querySelector("#t"),a=document.querySelector("audio");
function play(){const s=performance.now();if(a){a.currentTime=0;a.play()}(function f(){const x=(performance.now()-s)/1000;
t.innerText=W.filter(w=>x>=w.in&&x<w.out).map(w=>w.line).join("\\n");b.style.width=100*Math.min(1,x/END)+"%";c.textContent=x.toFixed(1)+" s";
if(x<END)requestAnimationFrame(f);else{if(a)a.pause();t.innerHTML="<button>Again</button>";t.firstChild.onclick=play}})()}
t.firstChild.onclick=play</script>
"""


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("shots")
    ap.add_argument("--play", metavar="HTML")
    ap.add_argument("--music", help="audio file played with the words (referenced, not copied)")
    o = ap.parse_args()
    text = open(o.shots, encoding="utf-8").read()
    said = voice_of(o.shots)
    errors, warnings = check(text, said)
    lines = words(text)
    for w in lines:
        print(f'{w["in"]:6.2f}-{w["out"]:<6.2f} {"heard" if heard(w["line"], said) else "read"} {need(w["line"], film_of(text), said):.2f} of {w["out"] - w["in"]:.2f} s  {len(w["changes"])} change(s)  {w["line"]}')
    if o.play and lines:
        audio = f'<audio src="{html.escape(os.path.relpath(o.music, os.path.dirname(os.path.abspath(o.play))))}"></audio>' if o.music else ""
        page = PAGE.replace("%AUDIO%", audio).replace("%WORDS%", json.dumps(lines, ensure_ascii=False).replace("</", "<\\/")).replace("%END%", str(max(w["out"] for w in lines)))
        open(o.play, "w", encoding="utf-8").write(page)
        print("words alone:", o.play)
    for w in warnings:
        print("warning:", w)
    for e in errors:
        print("error:", e)
    print(f"plan: {len(errors)} error(s), {len(warnings)} warning(s), {len(lines)} line(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
