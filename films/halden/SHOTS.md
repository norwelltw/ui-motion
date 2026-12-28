# Shot list: Halden Opera, the year in one house (1920×1080, 21.4 s, 60 fps)

Film: results
Product: Halden Opera
Story: **one flap drops → 1,456 of 1,600 are down, 112 more than last year, one in four of them blue → two hundred such houses become the footlights.**
Matter: velvet that lightens at grazing angles, brass that reflects a room of lamps, contact shadows, dust in one beam, a dark house
Banned: people before the last picture, bars, pies, a plate behind a figure, a fade between two pictures
Carried through the film: the flap (a seat sold is a seat that folds down)
Silences: 6.30-7.90 (the house holds at 84 % before the last 112)
Holds: none
Send-worthy shot: 14.0-19.2, one house becomes two hundred lit houses, a city at night, and their lights run down to be the footlights
Boards: frames/1-seat.png frames/2-wave.png frames/3-91-full.png frames/4-one-in-four.png frames/5-houses.png frames/6-halden.png

## How each count is made (`scene.js`), and checked

`node render.mjs check` reads what the card draws (instance matrices, instance colours, point colours), not the plan; exit 1 if a figure is off.

| Figure | In code | Counted |
|---|---|---|
| 1,600 seats | `layout()`: 24 rows, 56 to 78 seats, adjusted to 1600, throws otherwise | instances |
| 1,456 down, 144 up | `cast()`: 144 marked unsold (seeded, leaning to the back); `flaps()` folds only sold seats | cushion matrices: flat or not |
| 1,344 = 84 % | `cast()`: 112 of the sold are `late`, six flaps fall one by one from 7.9, the other 106 in a rush 8.39-8.58 | flaps down at 7.0 s |
| figures 84 then 91 | 84 % leaves at 8.25, 91 % comes at 8.76, after the last flap; nothing in between is said | same `when[]` as the flaps |
| 364 blue = 1 in 4 of 1,456 | `cast()`: 106 groups of 2 to 5 side by side in one row and block, a gap between groups | cushion colours at 13.7 s |
| 200 houses, 291,200 | 10 across × 20 deep, cells of 1,600 points, 1,456 lit (364 blue; far from the lens their light melts into the gold of the house) | point colour buffer: 320,000 points, 291,200 lit |

Each of the 200 houses is the average night (nightly figures were not given).

## Opening

| Step | At | What is seen |
|---|---|---|
| Before | 0.0 | seat 1 up, under one lamp, "200 nights." |
| Cause | 0.5 | its flap drops |
| After | 1.1 | its neighbour, then the row |

## Words

| In | Out | Line | Changes under it |
|---|---|---|---|
| 0.00 | 2.45 | 200 nights. | 0.5 the flap drops, 1.1 the neighbour, 1.7 the row |
| 6.40 | 8.25 | 84% in 2025. | 6.4 the house is whole and holds at 1,344, in silence, 7.9 one more flap drops, 8.0 another |
| 8.76 | 11.20 | 91% full. 84% in 2025 | 9.0 those 112 turn gold, 10.7 they go back to red; they have landed (8.07-8.75, no words over them) |
| 11.75 | 14.05 | 1 in 4 under 26. | 11.2 friends turn blue, 12.52 the camera rises, 13.63 the whole house |
| 15.20 | 17.40 | 291,200 seats sold. | 15.2 all two hundred are lit, the camera creeps, 17.35 they gather into points |
| 19.00 | 21.40 | Halden Opera | 19.0 the curtain is lit, 19.0-21.4 slow push |

## Joins (one continuous camera; no cut)

| At | From | To | What stays | How |
|---|---|---|---|---|
| 2.30 | seat 1, macro | along the rows | the row that just dropped | the camera lifts and travels |
| 5.00 | rows | whole house | the falling wave | crane up |
| 11.05 | whole house | among the seats | the lit cushions | dive |
| 12.52 | among friends | whole house | the blue seats | pull back and up |
| 14.00 | one house | 200 houses | the house itself becomes the nearest cell | back and down to a low raking angle |
| 17.50 | 200 houses | footlights and curtain | the 200 lights | they travel down into the footlights |

## Shots

| t (s) | Framing: scale × focus | Action | Camera move | Feedback / payoff | Sound cue (kind @ t) |
|---|---|---|---|---|---|
| 0.00-2.30 | macro, seat 1 | flap, neighbour, row | slow push back | the velvet takes the light | clack @ 0.5 |
| 2.30-6.40 | low along the rows, rising | wave of flaps | travel and crane | 1,344 down | clacks thickening into applause |
| 6.40-11.05 | whole house edge to edge | 112 more drop | held, creeping in | 84, then 91 | silence @ 6.3, clacks @ 8.07-8.75 |
| 11.05-14.00 | close, then whole | 364 turn blue | dive, rise | 1 in 4 | a rising note per batch |
| 14.00-17.40 | 200 houses, low raking angle, haze | they light near to far | back, then a slow creep | 291,200 | orchestra tuning, opening from 12.0 |
| 17.40-19.00 | points, then the stage from the back | gold, lights run down, curtain lit, backs of heads | the lights travel | two hundred nights under one stage | tuning falls away, one breath @ 18.35 |
| 19.00-21.40 | proscenium, curtain | the name holds | slow push | Halden Opera | the hush of the room |

## Sound

No music: the seats are the instrument. Built by `sound/sound.py` from the takes of `assets/sound/` (CREDITS.md), cut to the flap and turn times of the page (`sound/seats.json`): one clack when seat 1 lands (0.67), its neighbours one by one, then 1,300 flaps whose takes, pitch and pan all differ, heard as applause; digital silence 6.30-7.90; the last 112; one held mallet chord (synthesised) as the 112 turn gold; one rising mallet note per batch of friends; an orchestra tuning for the two hundred houses; the room and one breath for the name. Mastered at −14 LUFS, one AAC encode.

## Deliveries

`film.mp4` (1920×1080, 60 fps, 21.4 s, H.264 yuv420p, faststart); French words: `TEXT` in index.html, `data-lang` or `?lang=fr`, `frames/film.jpg` (one picture a second), `frames/joins.jpg` (one row per join).

## Build

Put `three.min.js` (the kit's), `gsap.min.js` (3.14.2) and Bodoni Moda (`BodoniModa.ttf`, `BodoniModa-Italic.ttf`, Google Fonts) in `assets/`, the fonts in `assets/fonts/`, and the recordings of `CREDITS.md` in `assets/sound/`.

```bash
node render.mjs check                                   # counts what is drawn against the brief
node render.mjs cues sound/seats.json && python3 sound/sound.py mix.wav
node render.mjs film 60 14 1 picture.mp4                # 1920×1080, 60 fps
ffmpeg -i picture.mp4 -i mix.wav -map 0:v -map 1:a -c:v copy -c:a pcm_s16le joined.mov
python3 <skill>/scripts/master_audio.py joined.mov -o film.mp4
```
