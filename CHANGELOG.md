# Changelog

## 3.0.0 (December 2026)

First public version.

**New subjects.** Five references, each with its own way of finding the idea: type films (`type.md`), logos (`logo.md`), explainers (`explainer.md`), data (`data.md`) and films that start from real footage (`footage.md`: what happens in the shot cuts the sentence, and the title stays lit in it or is made of its matter). More for the picture: real interfaces (`interface.md`), matter (`matter.md`), a real set (`stage.md`), patterns and units (`pattern.md`), joins (`turns.md`).

**A film that is checked.** The agent no longer trusts a render because it finished:

- `words.mjs`: every large word must have a moment when it can be read whole, not sliced by an edge or a mask, not hidden, nor striped by a motion blur with too few samples; and every word of the shot list must really come on the screen, at its time;
- `facts.mjs`: the film shows only the figures it was given, and its charts are drawn to scale; those it draws or works out itself are listed for approval;
- `behind.mjs`: no object, drawing or light hides a word while it is being read;
- `plan.py`: reads the shot list before any code and refuses what gives a generated film away: a circle that grows into the next scene, a crossfade, an end card held for more than two seconds, a film made of nothing but shapes;
- `shutter.py`: renders the blur of a real shutter, 16 instants a picture, for what the renderer's own blur slices or misses: letters that stretch, canvases, changing shapes;
- `fill.py`: how much of the frame is used, the stretches that stay bare, and the end cards stacked on the centre line;
- `S.clip` and `S.pool` (`stage.js`): a filmed shot becomes a thing of a real set (the window of a shop, the lid of a crate) while it plays, and the lamps around it go out one by one;
- `Paper.hand` (`paper.js`): a text as the strokes of somebody who writes it, three hands, accents and figures, for the felt pen of the kit on a page or on the set;
- `face` on `S.solid`, `{ path, of }` and `S.wrap` (`stage.js`): a picture or a playing clip is the front of a thing of any outline, stays in place when the outline changes, is cut in pieces with it, or goes round a jar as its label;
- `things.mjs get … oak.jpg` keeps the whole photograph: the oak, the linen or the slate that things lie on;
- `rushes.py`: finds the seconds at which something happens in a filmed clip, so that the sentence can be cut there; `plan.py` then refuses a film of footage in which nothing happens inside the sentence, whose words are only laid over the clip, that ends on the picture it began with or on a card, whose event nobody has told back, in which nothing answers the shot, whose last picture shows nothing of what the client wants people to do, or whose words claim a number, a size or a gesture that is not seen while they are said;
- `rushes.py --clean`: takes out of a clip the pictures that a bad conversion repeated, even at no regular step, and keeps its speed;
- `lines.py`: each line of the shot list as the finished film shows it, when it has come, in its middle and before it goes, for a film rendered without a page, where `words.mjs` has nothing to read;
- `sdr.py`: an HDR clip, as phones film them, keeps its colours instead of turning grey and violet;
- `matter.py`: takes a still shot apart, the place and what moves in it (snow, sparks, birds, passers-by), so that the words stand between the two and stay text;
- `retime.py`: slows a filmed take, stops it, sends it backwards or rushes it, in one file, with no jump in its speed;
- `lift.py`: lifts a moving subject out of a plain ground, whatever the camera does, so that words pass behind it;
- `settle.py`: gives an object that was not filmed the blacks, the whites, the colour and the softness of the shot it is put in, and shows it there before and after;
- `relight.py`: brings the evening and the night down on a filmed day, lights a lamp in it, puts out the lights of a filmed night, one part after the other;
- `touch.py` and `kTouch`: finds what moves in a filmed shot, even one held in a hand, and lets it run into the words: each letter stands until it is reached, then is knocked over, the thing passing in front;
- `stick.py` and `kStick`: follows a surface through a filmed shot, in perspective, and lays live text on it; it says when the surface is lost instead of letting the words slide;
- `sound_report.py`: also fails when a sound the film asks for was never placed;
- `sound_on.mjs`: gives a picture made elsewhere its sound in one command, mixed, mastered and checked, and copies the picture as it is;
- `ready.py`: every check at once, in seconds, one line for each and one word at the end, `READY` or what is not. It also keeps what the last fresh viewer saw, and says so when the film has changed since;
- `joins.py`: every frame of every join, and over the whole film the frame that does not belong, the light that blinks and the end cut to four black frames;
- `pace.py`: quiet passages, what changes under each line, and one same picture kept longer than nine agency films in ten keep it, and, in a filmed shot, an event or an ending too small to be seen on a thumbnail, or a grade so dark that the place is lost. It also refuses a film whose plan still has errors;
- `hinge.py`: the moment a film turns on, large, beside what the plan says happens there, for somebody who has not read the plan: a word said to be pushed that moves by itself is seen at once. A second sheet shows each thing the words claim;
- `soft.py`: the seconds of a finished film that show footage enlarged beyond its pixels;
- `track.py`: reads a music track and finds where it should enter so that its hits land on the cuts;
- a check that found nothing to measure says so and fails, instead of passing;
- `jury.md`: two juries of fresh agents. The first chooses the film among several ideas, on three pictures of each, before it is planned; the second judges the finished film without knowing how it was made, before you see it.

**Measured references.** `corpus.md` holds what 353 agency films have in common: rhythm, length of shots, amount of movement, stillness. Figures only, no picture of these films.

**A film made of something.** Six kits that give a film one material from its first frame to its last:

- `stage.js`: a 3D set in the page. Volumes, letters cut from any font, weight, collisions, soft shadows, depth of field and motion blur, each frame averaged from 64 renders; the lamp can travel, and the shadows with it. Bundles [three.js and cannon-es](THIRD-PARTY.md);
- `studio.js`: a product photographed on that set. One softbox, a seamless paper that keeps the exact colour asked for, enamel, chrome, metal, rubber and satin, words and dials printed on the paper itself;
- `paper.js`: photographs of real things and paper, printed, cut out, torn, bent, written on by a pen. `things.mjs` finds them in open collections (public domain and CC0 first), cuts them out and writes the credits;
- `tiles.js`: a wall of modules cut from the brand's own shapes;
- `units.js`: hundreds of units that regroup into a figure, a share, bars or a shape, every count exact; or a photograph that comes apart in thousands of grains and becomes the word;
- `turns.js`: ten joins where one scene becomes the next.

A flat world drawn in code has its own reference, `drawn.md`: one distance that drives everything, a camera that dives without swimming, limbs with a joint.

**A sound made from the picture.** The agent marks the cause of each sound on the timeline; `sound.mjs` does the rest:

- the sound of the matter on screen: 60 recordings, all CC0 (wood, metal, glass, ceramic, stone, paper, coins, doors, water, sea, sand, a creaking gate, fire, rain, wind…);
- a lasting sound as loud as the picture says: the water is heard to slow down when it is seen to (`level`);
- whooshes as long as the move they go with, crossing from one side to the other when the picture does; each effect heard where it is on screen, in one room;
- notes in the key of the music;
- a bed set by loudness that gives way under each effect; an effect asked louder than its peak allows gains body, not a crushed peak;
- before the render, the list of what will not be heard; after it, loudness, each effect against the music, what a phone will play, and width, bass and treble against the usual range of 322 agency films; a silence planned before a strong beat is refused if an effect fills it.

**Two pages to look and choose.** `tools/moves.html` plays the 26 moves of the kit with your words, two versions on one clock, and gives the line of code. `tools/review.html` plays a film, or two versions of it, frame by frame, and turns what you write into notes with their time, to paste back to your agent.

**A film inside a word.** `kInside` plays footage, a photograph or a whole scene in the letters while they drop, lean or change width; `kOpen` goes through the ink of one letter until it fills the frame, or comes back into the word.

**A film that speaks.** `voice.mjs` takes a recording and its text, or makes a synthetic voice on this computer, and finds when each word is said: the recogniser's times moved to where the sound changes. `kit/voice.js` brings words and captions on them, `--breathe` opens a silence where the picture needs one without touching a word, `plan.py` counts a spoken line with the ear, `sound.mjs` lowers the music under each phrase, `sound_report.py` measures how far the voice stands over the rest, and a page in the browser plays the film under the words to correct one by hand.

**Packaging.** Plugin for Claude Code and for Codex, tests, and the evaluation briefs.
