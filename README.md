<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/brand/wordmark-dark.svg">
    <img src=".github/brand/wordmark-light.svg" width="300" alt="ui-motion">
  </picture>
</p>

<h3 align="center">You type. It films.</h3>

<p align="center">A skill that turns Claude Code and Codex into a motion design studio.</p>

<p align="center">
  <a href="https://norwelltw.github.io/ui-motion/"><img src="https://github.com/norwelltw/ui-motion/raw/media/opening.webp" width="100%" alt="The opening film: somebody types “Make me a film.” The full stop drops out of the line, turns to glass, lights a sign at night, skips on water, and thousands of marbles write ui-motion"></a>
</p>

<p align="center">
  <a href="https://norwelltw.github.io/ui-motion/"><b>Watch with sound</b></a> &nbsp;·&nbsp;
  <a href="#films">Films</a> &nbsp;·&nbsp;
  <a href="#install">Install</a> &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;·&nbsp;
  <a href="#judged-blind">Judged blind</a> &nbsp;·&nbsp;
  <a href="skills/ui-motion/examples">Examples</a>
</p>

```bash
npx skills add norwelltw/ui-motion
```

Then ask, in your own words:

> Use ui-motion to make a 20-second launch film for my app. It finds the shady side of the street.

The agent finds an idea, plans the film shot by shot, animates it in HTML, places each sound on the movement and renders an MP4 on your computer. Then it **measures its own film and fixes it** before you see it.

## Films

Under each film, what was asked, shortened; the link gives the whole brief. Agents made these films and corrected them over a few rounds. No human touched them. The companies are invented.

<table>
  <tr>
    <td colspan="2" valign="top"><a href="https://norwelltw.github.io/ui-motion/#tock"><img src="https://github.com/norwelltw/ui-motion/raw/media/tock.webp" width="100%" alt="Tock: a red kitchen timer is wound, ticks and rings, then there are four"></a><br>“A 15-second launch film for Tock, a kitchen timer with no screen. Make people want to hold it.” <a href="evals/briefs/tock.md">Brief</a></td>
  </tr>
  <tr>
    <td colspan="2" valign="top"><a href="https://norwelltw.github.io/ui-motion/#marrow"><img src="https://github.com/norwelltw/ui-motion/raw/media/marrow.webp" width="100%" alt="Marrow: a model night train crosses the folds of a duvet and comes out from under the pillow in the morning"></a><br>“A launch film for Marrow, a new night train from Lyon to Copenhagen. The landscape is a bed.” <a href="evals/briefs/marrow.md">Brief</a></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><a href="https://norwelltw.github.io/ui-motion/#umbra"><img src="https://github.com/norwelltw/ui-motion/raw/media/umbra.webp" width="100%" alt="Umbra: a walker keeps to the shade across a model town, then the name casts the shade"></a><br>“A 20-second launch film for Umbra, a phone app that finds the shady side of the street.” <a href="evals/briefs/umbra.md">Brief</a></td>
    <td width="50%" valign="top"><a href="https://norwelltw.github.io/ui-motion/#halden"><img src="https://github.com/norwelltw/ui-motion/raw/media/halden.webp" width="100%" alt="The Halden Opera: its year in figures, told by the seats of the house"></a><br>“The year of the Halden Opera. Every figure must be exact, and nobody should feel they are watching a report.” <a href="evals/briefs/halden.md">Brief</a></td>
  </tr>
</table>

[See them whole, with their sound](https://norwelltw.github.io/ui-motion/) · [their source](films/README.md) · [credits](films/README.md#credits)

It also makes explainers, interface demos, animated cards and loops for a website, or a known brand's film recreated and compared side by side with the original: [`examples`](skills/ui-motion/examples).

## Install

```bash
npx skills add norwelltw/ui-motion
```

<details>
<summary>As a Claude Code plugin, a Codex plugin, or by hand</summary>

**Claude Code**

```
/plugin marketplace add norwelltw/ui-motion
/plugin install ui-motion@ui-motion
```

**Codex**

```bash
codex plugin marketplace add norwelltw/ui-motion
codex plugin add ui-motion@ui-motion
```

**By hand:** download `ui-motion.zip` from the [latest release](https://github.com/norwelltw/ui-motion/releases/latest) and unzip it in `~/.claude/skills/` (Claude Code) or `~/.agents/skills/` (Codex).

</details>

It needs Node.js 22+, Python 3.9+ and `ffmpeg` 5.1+. Films are rendered on your computer by [HyperFrames](https://hyperframes.heygen.com), which the agent runs with `npx`: no account, no API key, no upload.

## How it works

<img src="https://github.com/norwelltw/ui-motion/raw/media/how.webp" width="100%" alt="Four stages of one film: the plan, the key frames, the film, the checks">

1. **One idea, and a plan that is checked before any code.** Three ideas in one sentence each; those a competitor could use are crossed out. `plan.py` refuses a plan with no thread, a line too short to be read, a shot that repeats the one before.
2. **Key frames first.** They are drawn and looked at as posters. The movement comes after.
3. **A kit instead of presets.** Springs, words with weight, ways for one picture to become the next; a small studio with light, lens and falling objects; one figure shown as hundreds of things you can count; phones and interfaces built like the real ones. Your clips and free photographs go in too: words stand behind what moves in the shot, or are painted on a wall that the camera passes.
4. **Sound from the picture.** Each contact on screen carries its own cue: what it is made of, how hard, where. `sound.mjs` places recorded sounds on them, sets the music under them and masters the mix. With a voice, the picture follows the words and the captions are written.
5. **Measures, then a jury.** The scripts find what an agent cannot see. Then a second agent that knows only the brief watches the film and says what looks wrong.
6. **Your eye last.** `tools/moves.html` plays every move with your words and gives the line of code. `tools/review.html` plays two versions on one clock; what you write there goes back to the agent as notes with their time.

<details>
<summary><b>The scripts, and what each one finds</b></summary>

| Script | Finds |
|---|---|
| `ready.py` | runs all the checks of a finished film at once, and ends on `READY` or on what is not |
| `plan.py` | a weak plan, before a line of code |
| `words.mjs` | large words never seen whole |
| `behind.mjs` | words that something hides while they are being read |
| `lines.py` | nothing by itself: lays each line of the plan as the finished film shows it, at three moments, for a film made without a page |
| `framing.mjs` | text cut, crowded, unreadable or leaving its box |
| `facts.mjs` | figures that are not in the brief, bars and arcs out of scale |
| `motion_report.py`, `fill.py`, `pace.py` | still, bare and quiet passages; in a filmed shot, an event nobody will notice or a clip that has run out |
| `joins.py` | what jumps at a cut, a light that blinks, a film that ends on four black frames |
| `hinge.py` | an event that is in the plan and not in the film |
| `soft.py` | footage enlarged beyond its pixels, even inside a finished file |
| `rushes.py` | the seconds at which something happens in a clip, its calm places, and pictures repeated by a bad conversion, which it can take out, before any plan |
| `sdr.py` | brings an HDR clip (an iPhone films that way) to the colours of a web page, without a plug-in |
| `matter.py` | takes a filmed shot apart, the place and what moves in it, so that words stand between the two |
| `lift.py` | takes the sky, the water or the wall from behind a subject that moves, so that words pass behind it |
| `retime.py` | slows a filmed take, stops it, sends it backwards or rushes it, with no jump in its speed |
| `settle.py` | gives an object that was not filmed the blacks, the whites, the colour and the softness of the shot it is put in |
| `relight.py` | brings the night down on a filmed day, lights a lamp in it, or puts out the lights of a filmed night |
| `touch.py` | where a filmed thing is on each picture, so that it knocks the letters over when it reaches them |
| `stick.py` | follows a wall, a van or a page through a filmed shot, so that words are painted on it and stay text |
| `shutter.py` | renders the blur of a real shutter, whatever moves |
| `sound_report.py` | sounds early, late or buried; a voice the music covers; loudness and peaks |

</details>

## Judged blind

The five films above, mixed with five films by motion studios drawn at random from a library of 76, without sound and without names. Two new agents, playing a demanding head of motion, marked each one out of 10.

| | Judge 1 | Judge 2 | Mean |
|---|---|---|---|
| Tock | 7.5 | 8 | **7.75** |
| Marrow | 7.5 | 8 | **7.75** |
| Make me a film | 7.5 | 7.5 | **7.5** |
| Umbra | 7 | 7 | **7.0** |
| The Halden Opera | 7 | 6.5 | **6.75** |
| *Our five* | *7.3* | *7.4* | ***7.35*** |
| *Five studio films* | *6.5* | *6.3* | ***6.4***, from 5.25 to 7.5 |

What to take from it, and what not to:

- The judges are agents, not people, and they do not hear. Sound is measured, not listened to.
- Both recognised every one of our films as the work of an agent. The marks say the films hold up, not that they pass for a studio's.
- An earlier panel saw eight of our films. The four that came last are not on this page. *Make me a film* names the skill, so nobody could judge that one blind.
- On two other briefs, the same agent made its film with and without the skill: 7.0 without, 7.5 with. Half a point is within what luck can do with one film a brief.

[Every score, the method and its limits](evals/README.md).

## In this repository

| | |
|---|---|
| [`skills/ui-motion`](skills/ui-motion) | the skill: `SKILL.md`, one reference per kind of film, the kit, the scripts, the examples |
| [`films`](films) | the shot list and the source of the films above, their credits and their settings |
| [`evals`](evals) | the briefs, the way the films are judged, every score |
| [`tests`](tests) | `node --test tests/*.test.mjs` |

## Licence

[MIT](LICENSE). Fonts, icons, the two 3D libraries and the recorded sounds keep their own licences: [`THIRD-PARTY.md`](THIRD-PARTY.md). The music of the films is not in the repository and not covered by this licence.

Made by [@norwell_tw](https://x.com/norwell_tw).
