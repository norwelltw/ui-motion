# The films

The source of the films of the front page: `SHOTS.md` (the shot list) and the code of the picture. The kit, the music and the renders are not copied here.

| Film | Source | Made from |
|---|---|---|
| Make me a film, the opening | [`opening/`](opening) | one idea: the full stop of a typed line leaves the page |
| Tock, a kitchen timer | [`tock/`](tock) | [brief](../evals/briefs/tock.md) |
| Umbra, an app | [`umbra/`](umbra) | [brief](../evals/briefs/umbra.md) |
| The Halden Opera, a year in figures | [`halden/`](halden) | [brief](../evals/briefs/halden.md) |
| Marrow, a night train | [`marrow/`](marrow) | [brief](../evals/briefs/marrow.md) |

Agents drew, animated and scored them from these briefs, over a few rounds of corrections. The companies are invented.

## Render one again

From a copy of its folder (the scripts write in the page):

```bash
mkdir -p assets && cp -R <skill>/kit assets/kit
node <skill>/scripts/sound.mjs . <the options below>
npx hyperframes render . --fps 60 -o raw.mp4
python3 <skill>/scripts/master_audio.py raw.mp4 && mv raw-master.mp4 film.mp4
```

Three are made another way:

- **The opening** and **Halden** have their own renderer: the commands are at the end of their `SHOTS.md`.
- **Marrow** too: `node render.mjs en picture.mp4 0 900 16`, `python3 rails.py`, `python3 mix.py`, then join picture and `sound/mix.wav` with ffmpeg.

## Credits

| Film | Music | Options of `sound.mjs` |
|---|---|---|
| The opening | ["Life is a Dream"](https://mixkit.co/free-stock-music/), Michael Ramir C., Mixkit (no. 837) | its own `tools/sound.py` |
| Tock | none | `--sfx-dir sounds` |
| Umbra | a track from [Mixkit](https://mixkit.co/license/#musicFree) (no. 963) | `--music <track> --music-at 46.66 --music-land none --silence 16.30-16.55` |
| Halden | none: the seats are the instrument | its own `sound/sound.py` |
| Marrow | none: wheels, rumble, chord and chime are computed | its own `rails.py` |

**Sound effects:** the recordings of the [kit](../skills/ui-motion/kit/sounds/LICENSES.txt) (CC0) and sounds computed by the skill. The bell and the notch of Tock are cut from recordings by meisterleise and Nomadyag (CC0, [their pages](tock/sounds/LICENCES.txt)).

**The recordings of Marrow** (all CC0): [crickets](https://freesound.org/people/ES335-001/sounds/440574) by ES335-001, [cloth](https://opengameart.org/content/50-rpg-sound-effects) by Kenney, [metal](https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx) by rubberduck, [wind and birds](https://opengameart.org/content/park-ambiences) by Thimras.

**Fonts:** Archivo, Fraunces, Hanken Grotesk and Instrument Serif come with the kit; Bodoni Moda, for Halden, and Corben Bold, for the opening, come from Google Fonts. All are under the SIL Open Font License.
