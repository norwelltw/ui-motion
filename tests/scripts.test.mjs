// The Python checks, on small files made here. Needs python3 and ffmpeg: node --test tests/*.test.mjs
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const skill = fileURLToPath(new URL("../skills/ui-motion/", import.meta.url)), dir = mkdtempSync(join(tmpdir(), "ui-motion-"));
after(() => rmSync(dir, { recursive: true }));
const run = (cmd, ...args) => spawnSync(cmd, args, { encoding: "utf8" });
const py = (name, ...args) => run("python3", join(skill, "scripts", name), ...args);
const ffmpeg = (...args) => { const r = run("ffmpeg", "-v", "error", "-y", ...args); assert.equal(r.status, 0, r.stderr); };
const template = readFileSync(join(skill, "kit/SHOTS.md"), "utf8");
const plan = (edit) => { const f = join(dir, "SHOTS.md"); writeFileSync(f, edit(template)); return py("plan.py", f); };
const film = (kind) => (s) => s.replace(/^Film:.*$/m, `Film: ${kind}`);

test("the shot list template passes its own check", () => assert.equal(plan((s) => s).status, 0));

test("each kind of film has its rules", () => {
  assert.match(plan(film("movie")).stdout, /is not one of/);
  assert.match(plan(film("type")).stdout, /`Means`/);
  assert.match(plan(film("logo")).stdout, /hold of 1 s/);
  assert.equal(plan((s) => film("logo")(s).replace(/^Holds:.*$/m, "Holds: 10.50-12.00")).status, 0);
  assert.match(plan((s) => s.replace(/^Product:.*$/m, "Product: Nobody")).stdout, /Nobody is not named/);
  assert.equal(plan((s) => film("results")(s).replace(/^Product:.*\n/m, "")).status, 0);
});

test("in a film made of footage, the shot carries the sentence, cuts it, and ends elsewhere", () => {
  const lines = { Carried: "the second half is written on the flour sack the baker turns", Arc: "a dark kitchen seen whole → the oven door, wide open, twice as close", Hinge: "3.10, the loaf cracks (clip 12.4)", Boards: "3 drawn, 2 cut roughly, B chosen: the only one that needs this oven", Told: "a loaf bursts and the baker laughs", Last: "8.60, the steam covers the last letter", Partner: "a paper bag cut out of a photograph, on the shelf: shakes at 1.20, tears at 3.10, falls at 8.60", Seen: '"the town" 0.60, thirty roofs behind the window (clip 2.0); "somebody else\'s work" 3.40, two hands fill the frame (clip 12.9)', Wanted: '"come before eight" 7.60, the only lit window of the street, its door open (built, stage.js)' };
  const shots = (change, rows, holds = "none") => { const f = join(dir, "FOOTAGE.md"), said = Object.entries({ ...lines, ...change }).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n"); writeFileSync(f, `Film: footage\nMatter: the client's clip\nSilences: none\nHolds: ${holds}\n${said}\n\n## Words\n\n| In | Out | Line | Changes under it |\n|---|---|---|---|\n${rows}\n\n## Joins\n\n| At | From | To | What stays | How |\n|---|---|---|---|---|\n| 7 | the oven | the title | the light | the shot goes down around the word |\n`); return py("plan.py", f); };
  const row = (a, b, line) => `| ${a} | ${b} | ${line} | ${a + 0.4} the crust splits, ${a + 0.9} steam |`, title = row(7, 10, "Crumb"), first = row(0.5, 4.4, "The town wakes up"), cut = [first, row(3.2, 6.8, "to somebody else's work"), title].join("\n");
  assert.equal(shots({}, cut).status, 0);
  assert.match(shots({ Hinge: "" }, cut).stdout, /no `Hinge:` line/);
  assert.match(shots({}, "").stdout, /error: no `## Words` table/);
  for (const v of ["", "none"]) assert.match(shots({ Boards: v }, cut).stdout, /error: no `Boards:` line/);
  for (const v of ["", "none", "nothing happens"]) assert.match(shots({ Told: v }, cut).stdout, /error: no `Told:` line/);
  for (const v of ["none yet, the rough cuts were not shown", "not run", "nobody was asked"]) assert.match(shots({ Told: v }, cut).stdout, /error: no `Told:` line/, v);
  // what runs into words that stand is a hinge too, when it says which; and letters that are pushed are pushed by something
  const pushed = { Carried: "the tray knocks the letters over (kTouch, tray.js)", Hinge: '5.10, the tray knocks "somebody else\'s work" over (clip 12.4)' };
  assert.equal(shots(pushed, cut).status, 0, shots(pushed, cut).stdout);
  assert.match(shots({ ...pushed, Hinge: "5.10, the tray comes down (clip 12.4)" }, cut).stdout, /happens inside the sentence/);
  assert.match(shots({ ...pushed, Hinge: '6.95, the tray knocks "somebody else\'s work" over (clip 12.4)' }, cut).stdout, /happens inside the sentence/);
  for (const v of ["the tray lands on the sentence and the letters fly", '"wakes up" stands on the bench, and the tray that comes kicks it out']) assert.match(shots({ Carried: v }, cut).stdout, /error: `Carried:` .*kTouch/, v);
  assert.match(shots({ Last: "" }, cut).stdout, /error: no `Last:` line/);
  // the comma of the brief goes when the name is set on its own line, and stays where the sentence goes on
  const name = [first, row(3.2, 6.8, "to somebody else's work"), row(7, 10, "Crumb,"), row(7.4, 10, "open at six")].join("\n");
  assert.match(shots({}, name).stdout, /error: "Crumb," .*comma/);
  assert.doesNotMatch(shots({}, name.replace("Crumb,", "Crumb").replace("wakes up", "wakes up,")).stdout, /comma/);
  for (const v of ["", "none", "a paper bag on the shelf", "a paper bag: shakes at 1.20"]) assert.match(shots({ Partner: v }, cut).stdout, /error: no `Partner:` line/, v);
  assert.match(shots({}, cut).stdout, /warning: the partner was neither filmed nor built/);
  assert.doesNotMatch(shots({ Partner: "the apprentice on the sacks (filmed, clip 3.0): stirs at 1.20, sits up at 3.10, stands at 8.60" }, cut).stdout, /neither filmed/);
  assert.doesNotMatch(shots({ Partner: "the street around the window (built, stage.js): lit at 5.20, dark at 7.60" }, cut).stdout, /neither filmed/);
  assert.equal(shots({ Partner: 'none, the cut that had one lost: "the bag is in the way of the oven"' }, cut).status, 0);
  for (const v of ["", "none", "the town at 0.60", '"the town", behind the window']) assert.match(shots({ Seen: v }, cut).stdout, /error: no `Seen:` line/, v);
  assert.match(shots({ Seen: '"thirty bakers" 1.20, a full room' }, cut).stdout, /error: `Seen:` quotes "thirty bakers", which no line of the film says/);
  assert.match(shots({ Seen: '"the town" 5.10, the roofs' }, cut).stdout, /error: "the town" is only seen at 5\.1 s, once its words have gone \(4\.4 s\)/);
  assert.equal(shots({ Seen: "none, the line says when it opens: no number, no size, nobody" }, cut).status, 0);
  for (const v of ["", "none", "the lit window at 7.60", '"come before eight", the lit window']) assert.match(shots({ Wanted: v }, cut).stdout, /error: no `Wanted:` line/, v);
  assert.equal(shots({ Wanted: "none, the brief only gives a date to know" }, cut).status, 0);
  for (const v of ["3.10", "10.40"]) assert.match(shots({ Wanted: `"come before eight" ${v}, the lit window` }, cut).stdout, /error: `Wanted:` at .* is not in the last part of the film \(6-10\)/, v);
  assert.match(shots({ Last: "9.40, steam" }, cut).stdout, /error: `Last:` at 9\.4 s .*title has stood alone/);
  for (const v of ["6.00, steam", "7.10, steam", "11.00, steam"]) assert.match(shots({ Last: v }, cut).stdout, /error: `Last:` .*while the title stands/, v);
  assert.match(shots({ Hinge: "6.90, the loaf cracks" }, cut).stdout, /happens inside the sentence/);
  assert.match(shots({ Hinge: "6.90, the loaf cracks" }, [row(0.5, 6.8, "The town wakes up to somebody else's work"), title].join("\n")).stdout, /happens inside the sentence/);
  for (const v of ["", "none", "nothing"]) assert.match(shots({ Carried: v }, cut).stdout, /no `Carried:` line/);
  // 3.85 - 3.25 is 0.6000000000000001
  assert.equal(shots({ Hinge: "3.25, the loaf cracks" }, [row(0.5, 4.9, "The town wakes up"), row(3.85, 6.8, "to somebody else's work"), title].join("\n")).status, 0);
  // a line that is there and cannot be read says what it lacks
  assert.match(shots({ Partner: "a paper bag (filmed, clip 3.0) on the shelf" }, cut).stdout, /error: no `Partner:` line that can be read: it gives 0 seconds of the film and needs two/);
  assert.match(shots({ Boards: "B chosen: the only one that needs this oven" }, cut).stdout, /error: no `Boards:` line that can be read: it does not say how many/);
  assert.match(shots({ Seen: '"the town" 0.60, thirty roofs; "work", two hands' }, cut).stdout, /error: no `Seen:` line that can be read: "work" has no second after it/);
  assert.match(shots({ Arc: "" }, cut).stdout, /no `Arc:` line/);
  assert.match(shots({ Arc: "the kitchen in the morning" }, cut).stdout, /no `Arc:` line/);
  assert.match(shots({ Arc: "the kitchen -> The kitchen." }, cut).stdout, /ends where it began/);
  const late = [first, row(3.2, 5.2, "to somebody else's work"), title].join("\n");
  assert.match(shots({}, late).stdout, /5\.20 to 7\.00/);
  assert.equal(shots({}, late, "5.30-6.90 (the crust, still steaming)").status, 0);
  assert.equal(shots({ Partner: "a paper bag (filmed, clip 5.9): stands at 0.60, tips over at 6.10" }, late).status, 0); // the partner acts there: decided, and filmed
  assert.match(shots({ Partner: "a paper bag (filmed, clip 5.9): stands at 0.60, tips over at 4.10" }, late).stdout, /5\.20 to 7\.00/);
  const second = row(3.2, 6.8, "to somebody else's work"), gone = (line) => shots({}, [row(0.5, 3.1, line), second, title].join("\n"));
  assert.match(gone("The town wakes up").stdout, /"The town wakes up" leaves at 3\.10 s: the sentence is never read whole.*the two rows overlap/);
  assert.equal(gone("The town wakes up.").status, 0);
  assert.match(shots({}, [row(0.5, 4.3, "The town wakes up to somebody else's work"), title].join("\n"), "4.40-5.90").stdout, /no words from 4\.30 to 7\.00 s, event or not/);
});

test("rushes.py finds the second and the place where something happens in a clip", () => {
  const clip = join(dir, "rush.mp4"), sheet = join(dir, "rush.jpg");
  // an even drift, and at 3.0 s a bright thing appears at the bottom right
  ffmpeg("-f", "lavfi", "-i", "gradients=s=640x360:c0=0x202020:c1=0x505050:speed=0.01:d=6:r=30:seed=1", "-vf", "drawbox=x=500:y=270:w=110:h=70:color=white:t=fill:enable='gte(t,3)'", "-pix_fmt", "yuv420p", clip);
  const found = JSON.parse(py("rushes.py", clip, "--json", "--sheet", sheet).stdout);
  assert.equal(found.events.length, 1);
  assert.ok(Math.abs(found.events[0].at - 3) < 0.15); assert.equal(found.events[0].place, "bottom right"); assert.equal(found.events[0].light, "brighter");
  assert.equal(found.busy.length, 9); assert.ok(statSync(sheet).size > 5000);
  const even = join(dir, "even.mp4"); ffmpeg("-f", "lavfi", "-i", "gradients=s=640x360:speed=0.01:d=4:r=30:n=2:c0=0x305070:c1=0xb0c0d0:x0=0:y0=0:x1=639:y1=359", "-pix_fmt", "yuv420p", even);
  assert.match(py("rushes.py", even).stdout, /no event/);
});

test("matter.py takes a shot apart, and the two halves give it back", () => {
  const grey = (file, t, crop) => { const r = spawnSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", `crop=${crop},scale=1:1:flags=area,format=gray`, "-f", "rawvideo", "-"]); return r.stdout[0]; };
  // a bright (then a dark) square crosses a still grey wall: at 1 s it is on the left, at 2 s in the middle
  for (const [kind, wall, square, blank] of [["light", "0x404040", "0xf0f0f0", 0], ["dark", "0xc0c0c0", "0x101010", 255]]) {
    const clip = join(dir, `${kind}.mp4`), out = join(dir, kind);
    ffmpeg("-f", "lavfi", "-i", `color=${wall}:s=640x360:d=4:r=30`, "-f", "lavfi", "-i", `color=${square}:s=80x80:d=4:r=30`, "-filter_complex", "overlay=x='160*t-80':y=140", "-pix_fmt", "yuv420p", clip);
    const r = py("matter.py", clip, "--for", "4", "--out", out); assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`${kind} matter over [2-6]\\.\\d %.* [0-2]\\.\\d grey levels[^]*mix-blend-mode:${kind === "light" ? "screen" : "multiply"}`)); assert.doesNotMatch(r.stdout, /NOT A STILL/);
    const [back, matter] = ["back.mp4", "matter.mp4"].map((n) => join(out, n)), on = "40:40:260:160", near = (a, b) => assert.ok(Math.abs(a - b) < 9, `${kind}: ${a}, not ${b}`);
    near(grey(back, 2, on), grey(clip, 0.2, on)); near(grey(matter, 0.2, on), blank); assert.ok(Math.abs(grey(matter, 2, on) - blank) > 120);
  }
  const pan = join(dir, "pan.mp4"); ffmpeg("-f", "lavfi", "-i", "testsrc2=s=1280x360:d=4:r=30", "-vf", "crop=640:360:'80*t':0", "-pix_fmt", "yuv420p", pan);
  assert.match(py("matter.py", pan, "--for", "4", "--out", join(dir, "pan")).stdout, /NOT A STILL PLACE/);
});

test("sdr.py brings an HDR clip to BT.709, and rushes.py asks for it", () => {
  // three bands of an HLG picture: a white wall (75 % of the signal), a mid grey (38 %), a lamp at full power
  const clip = join(dir, "phone.mp4"), out = join(dir, "clip.mp4"), tags = "-color_primaries bt2020 -color_trc arib-std-b67 -colorspace bt2020nc".split(" ");
  const y = (v) => Math.round(16 + 219 * v).toString(), band = (v, x) => `if(between(X,${x},${x + 63}),${y(v)},`;
  ffmpeg("-f", "lavfi", "-i", `nullsrc=s=192x64:d=0.5:r=30,format=yuv420p,geq=lum='${band(0.75, 0)}${band(0.38, 64)}${y(1)}))':cb=128:cr=128,setparams=color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc`, "-crf", "4", ...tags, clip);
  assert.match(py("rushes.py", clip).stdout, /HDR: .*sdr\.py/);
  const odd = join(dir, "a b; echo $(id).mp4"); writeFileSync(odd, readFileSync(clip));  // the command is there to be copied: a file name must stay a file name
  assert.ok(py("rushes.py", odd).stdout.includes(`sdr.py '${odd}' assets/clip.mp4`));
  const r = py("sdr.py", clip, out); assert.equal(r.status, 0, r.stderr);
  assert.match(run("ffprobe", "-v", "error", "-show_entries", "stream=color_transfer,color_primaries,color_space", "-of", "csv=p=0", out).stdout, /bt709,bt709,bt709/);
  const px = spawnSync("ffmpeg", ["-v", "error", "-i", out, "-frames:v", "1", "-vf", "scale=3:1:flags=area,format=rgb24", "-f", "rawvideo", "-"]).stdout, [wall, grey, lamp] = [0, 3, 6].map((i) => [...px.subarray(i, i + 3)]);
  assert.ok(wall[0] > 215 && wall[0] < 240, `the wall is white: ${wall}`); assert.ok(grey[0] > 85 && grey[0] < 130, `the grey is a grey: ${grey}`); assert.ok(lamp[0] >= 250, `the lamp is the brightest: ${lamp}`);
  for (const c of [wall, grey, lamp]) assert.ok(Math.max(...c) - Math.min(...c) < 6, `no colour cast: ${c}`);
  assert.equal(py("sdr.py", out, join(dir, "again.mp4")).status, 1); assert.doesNotMatch(py("rushes.py", out).stdout, /HDR/);
});

test("lift.py takes a moving subject out of a plain ground, and refuses a ground that is not plain", { skip: spawnSync("python3", ["-c", "import cv2"]).status !== 0 }, () => {
  // a sky that gets lighter while the camera tilts, some grain, and an orange disc of 60 px across that crosses it
  const clip = join(dir, "sky.mp4"), out = join(dir, "front.webm"), disc = "lt(hypot(X-(60+40*T*2)\\,Y-90)\\,30)", c = (inside, sky) => `'if(${disc}\\,${inside}\\,${sky})'`;
  ffmpeg("-f", "lavfi", "-i", `nullsrc=s=320x180:d=1:r=25,format=gbrp,geq=r=${c(230, "40+Y/4+20*T")}:g=${c(120, "90+Y/4+20*T")}:b=${c(30, "170+Y/4+20*T")},noise=alls=6:allf=t`, "-crf", "10", "-pix_fmt", "yuv420p", clip);
  const r = py("lift.py", clip, "--out", out); assert.equal(r.status, 0, r.stderr + r.stdout); assert.match(r.stdout, /25 pictures/); assert.ok(existsSync(join(dir, "front.jpg")));
  const raw = spawnSync("ffmpeg", ["-v", "error", "-c:v", "libvpx-vp9", "-i", out, "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 1e9 }).stdout; assert.equal(raw.length, 25 * 320 * 180 * 4);
  for (const n of [0, 12, 24]) {
    const cx = 60 + 80 * n / 25; let wrong = 0;
    for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const d = Math.hypot(x - cx, y - 90), a = raw[(n * 180 * 320 + y * 320 + x) * 4 + 3]; if ((d < 27 && a < 230) || (d > 34 && a > 20)) wrong++; }
    assert.ok(wrong < 30, `picture ${n}: ${wrong} pixels on the wrong side`);
    const at = (n * 180 * 320 + 90 * 320 + Math.round(cx)) * 4; assert.ok(raw[at] > 205 && raw[at + 2] < 60, `the disc keeps its orange: ${[...raw.subarray(at, at + 4)]}`);
  }
  const busy = join(dir, "busy.mp4"); ffmpeg("-f", "lavfi", "-i", "testsrc2=s=320x180:d=0.4:r=25", "-crf", "10", "-pix_fmt", "yuv420p", busy);
  const no = py("lift.py", busy, "--out", join(dir, "busy.webm")); assert.equal(no.status, 1); assert.match(no.stdout, /NOT A PLAIN GROUND/);
});

test("stick.py keeps a place on its wall while the camera moves and somebody passes, and says when it cannot", { skip: run("python3", "-c", "import cv2").status !== 0 && "OpenCV is not installed" }, () => {
  // a brick wall seen by a camera that comes nearer, slides and turns: where the place really is, is known
  const make = `
import cv2, json, subprocess, sys
import numpy as np
rng, W, H = np.random.default_rng(3), 960, 540
wall = np.clip(150 + 70 * cv2.GaussianBlur(rng.normal(0, 1, (900, 2000)), (0, 0), 3) * 6, 0, 255).astype(np.uint8)
for y in range(0, 900, 90):
    cv2.line(wall, (0, y), (2000, y), 95, 5)
    for x in range((y // 90 % 2) * 90, 2000, 180): cv2.line(wall, (x, y), (x, y + 90), 95, 5)
bare = np.full_like(wall, 150)
for name, img in (("wall", wall), ("bare", bare)):
    out, truth = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", "30", "-i", "-", "-crf", "18", "-pix_fmt", "yuv420p", f"{sys.argv[1]}/{name}.mp4"], stdin=subprocess.PIPE), []
    for i in range(40):
        t = i / 30
        z = 0.6 + 0.3 * t
        M = np.array([[1, 0, 480 + 160 * np.sin(1.5 * t)], [0, 1, 270], [0, 0, 1]]) @ np.array([[z, 0.02, 0], [0, z, 0], [2e-4 * np.sin(2 * t), 0, 1]]) @ np.array([[1, 0, -1000], [0, 1, -450], [0, 0, 1.0]])
        truth.append(cv2.perspectiveTransform(np.float32([[[850, 390]], [[1150, 390]], [[1150, 480]], [[850, 480]]]), M).ravel().tolist())
        f = cv2.warpPerspective(img, M, (W, H)) + rng.normal(0, 3, (H, W))
        cv2.rectangle(f, (i * 26 - 90, 150), (i * 26, 540), 30, -1)
        out.stdin.write(np.clip(f, 0, 255).astype(np.uint8).tobytes())
    out.stdin.close(); out.wait()
print(json.dumps(truth))`;
  const r = run("python3", "-c", make, dir); assert.equal(r.status, 0, r.stderr);
  const truth = JSON.parse(r.stdout), out = join(dir, "side.js"), stick = (clip, quad, ...more) => py("stick.py", join(dir, clip), "--at", "0.2", "--quad", quad.map((v) => v.toFixed(1)).join(","), "--width", "960", "--out", out, ...more);
  const good = stick("wall.mp4", truth[6]); assert.equal(good.status, 0, good.stdout + good.stderr);
  const { side } = new Function("window", `${readFileSync(out, "utf8")}; return window.STICK;`)({});
  assert.equal(side.q.length, 40); assert.ok(existsSync(join(dir, "side.jpg")));
  const off = side.q.map((q, i) => Math.max(...q.map((v, k) => Math.abs(v - truth[i][k])))); assert.ok(Math.max(...off) < 4, `px off: ${off.map((v) => v.toFixed(1))}`);
  const bare = stick("bare.mp4", truth[6]); assert.equal(bare.status, 1); assert.match(bare.stdout + bare.stderr, /nothing to hold on to|LOST/);
});

test("joins.py finds a hole of one frame in a textured shot, and not the jolt of a phone", () => {
  const make = `
import subprocess, sys, numpy as np
r = np.random.default_rng(5); wall = np.kron(r.integers(20, 235, (60, 80)), np.ones((16, 16)))
for name in ("shake", "hole"):
    out = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", "960x540", "-r", "30", "-i", "-", "-crf", "16", "-pix_fmt", "yuv420p", f"{sys.argv[1]}/{name}.mp4"], stdin=subprocess.PIPE)
    for i in range(40):
        d = 5 if i == 20 and name == "shake" else 0
        f = wall[20 + d:560 + d, 20 + d:980 + d].copy()
        if i == 20 and name == "hole": f[:, 480:] = 128
        out.stdin.write(f.astype(np.uint8).tobytes())
    out.stdin.close(); out.wait()`;
  const r = run("python3", "-c", make, dir); assert.equal(r.status, 0, r.stderr);
  const said = (name) => py("joins.py", join(dir, `${name}.mp4`), join(dir, "shake"), "--at", "0.6").stdout;
  assert.match(said("hole"), /isolated frames: 0\.667 s/); assert.match(said("shake"), /isolated frames: none/);
});

test("joins.py lets pass the blink that the plan names, and no other", () => {
  const film = join(dir, "bell.mp4"), plan = join(dir, "bell.md");
  ffmpeg("-f", "lavfi", "-i", "color=0x202020:s=320x180:r=30:d=3", "-vf", "drawbox=t=fill:color=0xc0c0c0:enable='between(n,30,33)+between(n,60,63)'", "-pix_fmt", "yuv420p", film);
  const told = (line) => { writeFileSync(plan, `Film: logo\n${line}\n\n## Joins\n\n| At | From | To | What stays | How |\n|---|---|---|---|---|\n| 1.5 | a | b | c | d |\n`); return py("joins.py", film, join(dir, "bell"), "--plan", plan); };
  let r = told("Holds: none"); assert.equal(r.status, 1); assert.match(r.stdout, /blinks: 1\.000 s \(4 frames\), 2\.000 s/);
  r = told("Blinks: 0.95-1.20 (the bell)"); assert.equal(r.status, 1); assert.match(r.stdout, /blinks: 2\.000 s \(4 frames\)\. /); assert.match(r.stdout, /meant, the plan names it: 1\.000 s/);
  r = told("Blinks: 0.95-1.20, 1.95-2.20 (the bell)"); assert.equal(r.status, 0, r.stdout);
});

test("ready.py runs every check at once, and knows a film that nobody fresh has seen", () => {
  const at = join(dir, "ready"); mkdirSync(at, { recursive: true });
  const film = join(at, "film.mp4"), make = (src) => ffmpeg("-f", "lavfi", "-i", src, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "4", "-pix_fmt", "yuv420p", film);
  make("testsrc2=s=640x360:r=30");
  writeFileSync(join(at, "SHOTS.md"), "Film: logo\nMatter: paper\nBoards: 2 shown, A chosen\nHolds: 3.00-4.00\nSilences: none\n");
  const r = spawnSync("python3", [join(skill, "scripts", "ready.py"), "film.mp4"], { cwd: at, encoding: "utf8" }); assert.equal(r.status, 1, r.stdout + r.stderr); // a path from here
  assert.match(r.stdout, /^look +page\n +no index.html/m);
  assert.match(r.stdout, /^look +sound\n +no .*cues\.json/m); // what was not checked is said
  for (const name of ["plan", "motion", "fill", "pace", "joins"]) assert.match(r.stdout, new RegExp(`^(ok|FAIL|look) +${name}\\b`, "m"), name);
  assert.match(r.stdout, /^ok +plan/m); assert.match(r.stdout, /FAIL +eyes .*nobody fresh/); assert.match(r.stdout, /NOT READY/); assert.ok(existsSync(join(at, "ready/sheet.jpg")));
  const saw = "a bar of colours slides under a counter", cut = join(at, "cut2.mp4"); copyFileSync(film, cut);
  assert.equal(py("ready.py", film, "--seen", "none", "--on", film).status, 1);
  assert.match(py("ready.py", film, "--seen", saw).stdout, /FAIL +eyes .*--on/); // which file was it shown?
  assert.match(py("ready.py", film, "--seen", saw, "--on", film).stdout, /ok +eyes/);
  assert.match(py("ready.py", film).stdout, /ok +eyes/);
  make("testsrc2=s=640x360:r=30,eq=brightness=0.02"); // a repair: the same shots, a hair lighter
  assert.match(py("ready.py", film).stdout, /ok +eyes/);
  make("testsrc2=s=640x360:r=30,drawbox=x=290:y=150:w=60:h=60:color=white:t=fill:enable='gt(t,3)'"); // a small thing that nobody was shown, for one second
  assert.match(py("ready.py", film).stdout, /FAIL +eyes .*changed since/);
  make("smptebars=s=640x360:r=30");
  assert.match(py("ready.py", film).stdout, /FAIL +eyes .*changed since/);
  assert.match(py("ready.py", film, "--seen", saw, "--on", cut).stdout, /FAIL +eyes .*changed since/); // the words of a jury that saw another cut
  writeFileSync(join(at, "SHOTS.md"), "Film: logo\nMatter: paper\nBoards: 2 shown, A chosen\nSilences: none\n");
  assert.match(py("ready.py", film).stdout, /^FAIL +plan.*\n +error: a logo film ends on a hold/m);
  // sound_on.mjs leaves a page beside the film, for the sound alone: its cues are the film's, its words are nobody's
  mkdirSync(join(at, "film-sound/sound"), { recursive: true });
  writeFileSync(join(at, "film-sound/index.html"), "<!doctype html><html><body></body></html>");
  writeFileSync(join(at, "film-sound/sound/cues.json"), "[]");
  const own = py("ready.py", film).stdout;
  assert.match(own, /^look +page\n +no index.html/m); assert.doesNotMatch(own, /^\w+ +(words|framing|behind|preflight)/m);
  assert.match(own, /^\w+ +sound\b/m); assert.doesNotMatch(own, /cues\.json: the attacks/);
  // no page to question: its lines are laid on a sheet, to be read by eye
  assert.ok(!existsSync(join(at, "ready/lines.jpg")));
  writeFileSync(join(at, "SHOTS.md"), "Film: logo\nMatter: paper\nBoards: 2 shown, A chosen\nHolds: 3.00-4.00\nSilences: none\n\n## Words\n| In | Out | Line | Changes under it |\n|---|---|---|---|\n| 0.50 | 3.90 | Bread at seven | 1.0, 2.0 |\n");
  assert.match(py("ready.py", film).stdout, /^look +page\n +no index.html.*lines\.jpg/m); assert.ok(existsSync(join(at, "ready/lines.jpg")));
});

test("lines.py lays each line of the plan when it has come, in its middle and before it goes", () => {
  const film = join(dir, "said.mp4"), shots = join(dir, "SAID.md"), out = join(dir, "said.jpg");
  // red once the line has come, green in its middle, blue before it goes; white everywhere else
  ffmpeg("-f", "lavfi", "-i", "color=white:s=640x360:r=30:d=6", "-vf", "drawbox=color=red:t=fill:enable='between(t,1.3,1.7)',drawbox=color=lime:t=fill:enable='between(t,2.3,2.7)',drawbox=color=blue:t=fill:enable='between(t,3.7,3.99)'", "-pix_fmt", "yuv420p", film);
  const table = (...rows) => writeFileSync(shots, ["Film: logo", "", "## Words", "| In | Out | Line | Changes under it |", "|---|---|---|---|", ...rows, ""].join("\n"));
  table("| 1.00 | 4.00 | Bread at seven | 2.0, 3.0 |");
  const r = py("lines.py", film, "--plan", shots, "-o", out); assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 +1\.00-4\.00 +"Bread at seven"/);
  const px = spawnSync("ffmpeg", ["-v", "error", "-i", out, "-vf", "scale=3:1:flags=area,format=rgb24", "-f", "rawvideo", "-"]).stdout;
  assert.deepEqual([0, 1, 2].map((i) => { const c = [...px.subarray(i * 3, i * 3 + 3)]; return c.indexOf(Math.max(...c)); }), [0, 1, 2]);
  table(...Array.from({ length: 7 }, (_, i) => `| ${(i * 0.8).toFixed(2)} | ${(i * 0.8 + 0.7).toFixed(2)} | Line ${i} | |`)); // six lines a sheet, or none is read
  assert.match(py("lines.py", film, "--plan", shots, "-o", out).stdout, /said-2\.jpg/); assert.ok(existsSync(join(dir, "said-2.jpg")));
  table(); assert.equal(py("lines.py", film, "--plan", shots, "-o", out).status, 2);
});

test("touch.py finds where a filmed thing is at every picture, and says when the camera moves", { skip: run("python3", "-c", "import cv2").status !== 0 && "OpenCV is not installed" }, () => {
  const make = `
import subprocess, sys, numpy as np
W, H, N = 960, 540, 60
r = np.random.default_rng(3); wall = np.kron(r.integers(60, 200, (H // 20 + 2, W // 20 + 12)), np.ones((20, 20)))
for name, pan in (("held", 0), ("pan", 4)):
    out = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", "30", "-i", "-", "-crf", "18", "-pix_fmt", "yuv420p", f"{sys.argv[1]}/{name}.mp4"], stdin=subprocess.PIPE)
    for i in range(N):
        f = wall[:H, i * pan:i * pan + W] + r.normal(0, 4, (H, W))
        if i >= 10: f[300:460, (i - 10) * 15:(i - 10) * 15 + 120] = 235
        out.stdin.write(np.clip(f, 0, 255).astype(np.uint8).tobytes())
    out.stdin.close(); out.wait()`;
  const r = run("python3", "-c", make, dir); assert.equal(r.status, 0, r.stderr);
  const out = join(dir, "lorry.js"), good = py("touch.py", join(dir, "held.mp4"), "--out", out); assert.equal(good.status, 0, good.stdout + good.stderr);
  const { lorry } = new Function("window", `${readFileSync(out, "utf8")}; return window.TOUCH;`)({}), bits = Buffer.from(lorry.s, "base64");
  const box = (n) => { let [a, b, c, d] = [1e9, 1e9, -1, -1]; for (let y = 0; y < lorry.h; y++) for (let x = 0; x < lorry.w; x++) { const i = (n * lorry.h + y) * lorry.w + x; if (bits[i >> 3] & (128 >> (i & 7))) [a, b, c, d] = [Math.min(a, x), Math.min(b, y), Math.max(c, x + 1), Math.max(d, y + 1)]; } return [a, b, c, d].map((v) => v * 10); };
  assert.equal(lorry.fps, 30); assert.deepEqual([lorry.w, lorry.h], [96, 54]); assert.equal(bits.length, (96 * 54 * 60) / 8); assert.equal(box(5)[2], -10, "nobody yet");
  for (const n of [12, 30, 50]) box(n).forEach((v, k) => { const truth = [(n - 10) * 15, 300, (n - 10) * 15 + 120, 460][k]; assert.ok(Math.abs(v - truth) <= 15, `picture ${n}: ${box(n)}`); });
  assert.ok(existsSync(join(dir, "lorry.jpg")));
  const front = py("touch.py", join(dir, "held.mp4"), "--out", out, "--front", join(dir, "lorry.webm")); assert.equal(front.status, 0, front.stderr);
  const alpha = spawnSync("ffmpeg", ["-v", "error", "-c:v", "libvpx-vp9", "-i", join(dir, "lorry.webm"), "-vf", "select=eq(n\\,30),extractplanes=a", "-f", "rawvideo", "-frames:v", "1", "-"], { maxBuffer: 1e8 }).stdout;
  assert.equal(alpha.length, 960 * 540); const on = (x, y) => alpha[y * 960 + x]; assert.ok(on(360, 380) > 240, "the thing is whole"); for (const [x, y] of [[270, 380], [450, 380], [360, 270], [360, 490]]) assert.ok(on(x, y) < 10, `the ground is gone at ${x},${y}`);
  const pan = py("touch.py", join(dir, "pan.mp4"), "--out", join(dir, "pan.js")); assert.equal(pan.status, 1); assert.match(pan.stdout + pan.stderr, /the camera moves/);
});

test("rushes.py says when a clip repeats its own pictures, and its command takes them out", () => {
  const read = (file) => { const { copies, every } = JSON.parse(py("rushes.py", file, "--json").stdout); return [copies, every]; };
  const [good, jerky, cured] = ["cadence", "cadence-30", "cadence-cured"].map((n) => join(dir, `${n}.mp4`));
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=640x360:d=4:r=25", "-pix_fmt", "yuv420p", good);
  ffmpeg("-i", good, "-r", "30", jerky);
  const told = py("rushes.py", jerky).stdout; assert.match(told, /JERKS: 20 of its 120 pictures.*, 25 real ones/);
  ffmpeg("-i", jerky, "-vf", told.match(/"(decimate[^"]+TB)"/)[1], "-r", "30", cured);
  assert.deepEqual([good, jerky, cured].map(read), [[0, null], [20, 6], [0, null]]);
  // no regular step (24 in 30, with pictures repeated here and there): the script takes them out itself, at the same speed
  const film24 = join(dir, "film24.mp4"), uneven = join(dir, "uneven.mp4"), clean = join(dir, "clean.mp4");
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=640x360:d=5:r=24", "-pix_fmt", "yuv420p", film24);
  ffmpeg("-i", film24, "-vf", "loop=loop=1:size=1:start=3,loop=loop=2:size=1:start=20,loop=loop=1:size=1:start=31,loop=loop=3:size=1:start=52,loop=loop=2:size=1:start=70,loop=loop=1:size=1:start=77,loop=loop=2:size=1:start=95,loop=loop=3:size=1:start=109,loop=loop=2:size=1:start=122,loop=loop=1:size=1:start=130,loop=loop=2:size=1:start=136,loop=loop=2:size=1:start=141,setpts=N/30/TB", "-r", "30", "-fps_mode", "cfr", uneven);
  const [twice, every] = read(uneven); assert.ok(twice >= 15); assert.equal(every, null);
  assert.match(py("rushes.py", uneven).stdout, /JERKS: .*No regular step: .*--clean/);
  const r = py("rushes.py", uneven, "--clean", clean); assert.equal(r.status, 0, r.stderr); assert.deepEqual(read(clean), [0, null]);
  const length = (f) => Number(run("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f).stdout);
  assert.ok(Math.abs(length(clean) - length(uneven)) < 0.1, `${length(clean)} for ${length(uneven)}`);
  assert.equal(py("rushes.py", good, "--clean", clean).status, 1); // nothing to take out
});

test("plan.py refuses the joins and the ends that give a generated film away", () => {
  const how = (text) => plan((s) => s.replace("| `kMatch` |", `| ${text} |`)).stdout;
  for (const text of ["an ink circle grows from the tap", "iris", "the tap opens a green disc", "`clip-path: circle()`"]) assert.match(how(text), /a round shape grows/, text);
  for (const text of ["a hole opens under the title", "the dot fills the frame", "the ball scales up into the next scene"]) assert.match(how(text), /a round shape grows/, text);
  for (const text of ["the filled ring of the chart stays", "the ball opens the door", "the dot of the i fills the slot", "the ring rolls to the open box"]) assert.doesNotMatch(how(text), /a round shape grows/, text);
  for (const text of ["crossfade", "the report fades out"]) assert.match(how(text), /a fade between two scenes/, text);
  assert.doesNotMatch(how("cut on the beat, no fade"), /error: join/);
  assert.match(plan((s) => s.replace("| `kMatch` |", "| flood |").replace("| cut on the beat |", "| the seal floods the frame |")).stdout, /2 floods of colour/);
  assert.match(plan((s) => s.replace(/^Holds:.*$/m, "Holds: 9.00-12.00")).stdout, /3\.0 s of dead picture/);
  const bare = (s) => s.replace(/^Matter:.*$/m, "Matter: none");
  assert.match(plan(bare).stdout, /error: no `Matter:` line/);
  assert.match(plan((s) => film("logo")(bare(s))).stdout, /warning: no `Matter:` line/);
});

test("plan.py asks which boards were shown before the film was planned", () => {
  const boards = (v) => plan((s) => s.replace(/^Boards:.*$/m, v));
  assert.doesNotMatch(plan((s) => s).stdout, /Boards/);
  for (const v of ["", "Boards:", "Boards: none", "Boards: one, the receipt"]) {
    const r = boards(v); assert.match(r.stdout, /warning: no `Boards:` line/, v); assert.equal(r.status, 0, v);
  }
  for (const v of ["Boards: 2 shown, B chosen: the only one that could not sell another app", "Boards: three shown to a fresh agent, A chosen, its last picture made again"]) assert.doesNotMatch(boards(v).stdout, /Boards/, v);
});

test("a line that cannot be read in its time is an error", () => {
  const r = plan((s) => s.replace("| 0.80 | 3.75 |", "| 0.80 | 1.60 |"));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /hold it longer or cut words/);
});

test("a line that the voice says is read with the ear, the others with the eyes", () => {
  const p = join(dir, "spoken"), f = join(p, "SHOTS.md");
  mkdirSync(join(p, "voice"), { recursive: true });
  writeFileSync(join(p, "voice/words.js"), `/* note */\nwindow.kWords = {\n "lines": [{"text":"It’s a garden,"},{"text":"behind your street."}]\n};\n`);
  const row = (line) => { writeFileSync(f, template.replace("| 0.80 | 3.75 |", "| 0.80 | 2.10 |").replace(/^(\| 0\.80 \| 2\.10 \|)[^|]*\|/m, `$1 ${line} |`)); return py("plan.py", f).stdout; };
  assert.match(row("It's a garden behind your street"), /heard 1\.20 of 1\.30 s/);
  assert.match(row("It's a garden behind our street"), /read 2\.50 of 1\.30 s/);
});

test("fill.py sees a line of the last frame that is off the axis the others share", () => {
  const card = (name, x) => {
    const f = join(dir, name), box = (x, y, w) => `drawbox=x=${x}:y=${y}:w=${w}:h=30:color=0x14110f:t=fill`;
    ffmpeg("-f", "lavfi", "-i", "color=0xf4efe6:s=640x360:r=30:d=1", "-vf", [box(x, 60, 400), box(70, 180, 500), box(120, 280, 400)].join(","), "-pix_fmt", "yuv420p", f);
    return JSON.parse(py("fill.py", f, "--json").stdout).end_off_axis;
  };
  assert.deepEqual(card("axis-ok.mp4", 120), []);
  const off = card("axis-off.mp4", 150);
  assert.equal(off.length, 1);
  assert.ok(Math.abs(off[0].off - 4.7) < 0.5 && Math.abs(off[0].top - 17) < 2, JSON.stringify(off));
  assert.deepEqual(card("axis-left.mp4", 0), [], "a line set on the left on purpose is far from the axis");
  assert.deepEqual(card("axis-edge.mp4", 170), [], "a line set on the right edge of another");
  const full = join(dir, "axis-full.mp4");
  ffmpeg("-f", "lavfi", "-i", "color=0xf4efe6:s=640x360:r=30:d=1", "-vf", "drawbox=x=170:y=20:w=400:h=150:color=0x14110f:t=fill,drawbox=x=20:y=190:w=600:h=160:color=0xff5b2e:t=fill", "-pix_fmt", "yuv420p", full);
  assert.deepEqual(JSON.parse(py("fill.py", full, "--json").stdout).end_off_axis, [], "a full picture has no axis");
});

test("fill.py names the scene that is much emptier than the rest of a full film", () => {
  const box = (w, from, to) => `drawbox=x=0:y=0:w=${w}:h=180:color=red:t=fill:enable='between(t,${from},${to})'`;
  const film = (name, ...boxes) => { const f = join(dir, name); ffmpeg("-f", "lavfi", "-i", "color=white:s=320x180:r=10:d=12", "-vf", boxes.join(","), "-pix_fmt", "yuv420p", f); return JSON.parse(py("fill.py", f, "--json").stdout).thin_runs; };
  const runs = film("thin.mp4", box(152, 0, 3.9), box(60, 3.95, 8.9), box(152, 8.95, 12)); // 47 % of the frame, 19 % for 5 s, 47 %
  assert.equal(runs.length, 1); assert.ok(Math.abs(runs[0][0] - 4) <= 0.5 && Math.abs(runs[0][1] - 9) <= 0.5, JSON.stringify(runs));
  assert.deepEqual(film("short.mp4", box(152, 0, 3.9), box(60, 3.95, 6.4), box(152, 6.45, 12)), [], "a breath of 2.5 s is not a thin scene");
  assert.deepEqual(film("spare.mp4", box(100, 0, 3.9), box(50, 3.95, 8.9), box(100, 8.95, 12)), [], "a spare film is spare on purpose");
});

test("fill.py finds the bare seconds, and leaves out the planned ones", () => {
  const clip = join(dir, "fill.mp4"), shots = join(dir, "holds.md");
  ffmpeg("-f", "lavfi", "-i", "color=0xf4efe6:s=640x360:r=30:d=6", "-vf", "drawbox=x=120:y=80:w=400:h=200:color=0xff5b2e:t=fill:enable='lt(t,3)'", "-pix_fmt", "yuv420p", clip);
  const runs = (...a) => JSON.parse(py("fill.py", clip, "--json", ...a).stdout).bare_runs;
  assert.deepEqual(runs(), [[3, 6]]);
  writeFileSync(shots, "Holds: 2.80-6.00\n");
  assert.deepEqual(runs("--plan", shots), []);
});

test("motion_report.py leaves out a chosen hold", () => {
  const clip = join(dir, "hold.mp4"), shots = join(dir, "hold.md");
  ffmpeg("-f", "lavfi", "-i", "testsrc=s=640x360:r=30:d=3", "-vf", "tpad=stop_mode=clone:stop_duration=3", "-pix_fmt", "yuv420p", clip);
  writeFileSync(shots, "Holds: 3.00-6.00\n");
  const still = (...a) => JSON.parse(py("motion_report.py", clip, "--json", ...a).stdout), whole = still(), planned = still("--plan", shots);
  const key = Object.keys(whole).find((k) => /still|static/.test(k) && typeof whole[k] === "number");
  assert.ok(key, Object.keys(whole).join(" "));
  assert.ok(planned[key] < whole[key], `${planned[key]} < ${whole[key]}`);
  assert.ok(Math.abs(whole.longest_still_at - 3) < 0.1, `the stop is said to start at ${whole.longest_still_at}`);
});

test("motion_report.py reads a film drawn on twos at its own pace", () => {
  const clip = join(dir, "twos.mp4"), shots = join(dir, "twos.md");
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=640x360:r=10:d=3", "-vf", "fps=30", "-pix_fmt", "yuv420p", clip);
  writeFileSync(shots, "Twos: 10\n");
  const still = (...a) => JSON.parse(py("motion_report.py", clip, "--json", ...a).stdout).still_pct;
  assert.ok(still() > 60, `${still()}`);
  assert.equal(still("--plan", shots), 0);
});

test("relight.py brings the night on a filmed day, lights a lamp in it, and puts lights out", { skip: run("python3", "-c", "import cv2").status !== 0 && "OpenCV is not installed" }, () => {
  const make = join(dir, "day.py"), clip = join(dir, "day.mp4"), out = join(dir, "night.mp4");
  // a blue sky, a field, a dark mast and thin wires on the sky; then the same places are measured
  writeFileSync(make, `
import cv2, json, subprocess, sys
import numpy as np
W, H = 640, 360
if sys.argv[1] == "make":
    v = np.linspace(0, 1, H)[:, None, None]
    img = np.repeat((1 - v) * np.array([225., 170, 120]) + v * np.array([240., 220, 200]), W, 1)
    field = np.random.default_rng(1).normal(0, 1, (H, W)); field = cv2.GaussianBlur(field, (0, 0), 2); field /= field.std()
    img[220:] = np.array([70., 140, 110]) * (1 + 0.2 * field[220:, :, None])
    cv2.rectangle(img, (300, 60), (316, 260), (60, 70, 90), -1)
    for x in range(40, 280, 40): cv2.line(img, (x, 0), (x + 30, 230), (50, 90, 70), 2, cv2.LINE_AA)
    img = cv2.GaussianBlur(np.clip(img, 0, 255), (0, 0), 1.5).astype(np.uint8)  # a lens has no hard edge
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", "10", "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", "-crf", "8", "-colorspace", "bt709", sys.argv[2]], stdin=subprocess.PIPE)
    for i in range(24): p.stdin.write(img.tobytes())
    p.stdin.close(); p.wait()
else:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", sys.argv[2], "-vf", "scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=bgr24", "-f", "rawvideo", "-"], capture_output=True).stdout
    seen = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3).astype(float)
    m = lambda n, x, y, w, h: seen[n, y:y + h, x:x + w].mean((0, 1)).round(1).tolist()
    print(json.dumps([dict(top=m(n, 400, 5, 200, 20), low=m(n, 400, 190, 200, 20), beside=float(seen[n, 80:200, 312:324].mean((0, 2)).max()), sky=float(seen[n, 80:200, 350:380].mean()), mast=m(n, 303, 80, 10, 100), near=m(n, 330, 240, 40, 40), far=m(n, 40, 320, 60, 30)) for n in range(len(seen))]))
`);
  assert.equal(run("python3", make, "make", clip).status, 0);
  const read = (f) => JSON.parse(run("python3", make, "read", f).stdout), light = (c) => (c[0] + c[1] + c[2]) / 3;
  const r = py("relight.py", clip, out, "--hour", "0.5=day", "1.5=night", "--lamp", "308,215,160@1.8");
  assert.equal(r.status, 0, r.stderr);
  const was = read(clip), now = read(out), end = now.at(-1);
  assert.equal(now.length, 24);
  for (const k of ["top", "near", "far"]) now[2][k].forEach((v, i) => assert.ok(Math.abs(v - was[2][k][i]) < 3, `before its hour the day is as filmed: ${k}`));
  assert.ok(light(now[16].top) < 45 && now[16].top[0] > now[16].top[2] * 1.5, "the sky of the night is dark and blue");
  assert.ok(light(now[16].low) > light(now[16].top) * 1.3, "and lighter over the horizon");
  assert.ok(light(now[16].far) > 24 && light(now[16].far) < 90, `the field is still made out: ${now[16].far}`);
  assert.ok(now[16].beside < now[16].sky + 6, `no pale line of the day around the mast: ${now[16].beside} beside, ${now[16].sky} in the sky`);
  assert.ok(light(end.near) > light(now[16].near) * 1.8 && end.near[2] > end.near[0], "the lamp gives its colours back to what is near it, warm");
  assert.ok(light(end.far) < light(now[16].far) * 1.25, "and leaves what is far in the night");
  assert.match(r.stdout, /sky: \d+ %/);
  assert.ok(existsSync(join(dir, "night.sky.jpg")), "the cut of the sky can be looked at");

  const dark = join(dir, "out.mp4");
  assert.equal(py("relight.py", clip, dark, "--off", "0,220,200,140@1").status, 0);
  const off = read(dark);
  assert.ok(light(off.at(-1).far) < light(was[0].far) * 0.45, "the lights of the place went out");
  assert.ok(Math.abs(light(off.at(-1).near) - light(was[0].near)) < 3 && Math.abs(light(off[5].far) - light(was[0].far)) < 3, "nothing else did, and not before");
  assert.equal(py("relight.py", clip, out, "--hour", "1=noon").status, 2);
  assert.equal(py("relight.py", clip, out).status, 2);
});

test("retime.py stops a take, sends it backwards, and passes through every pair", { skip: run("python3", "-c", "import cv2").status !== 0 && "OpenCV is not installed" }, () => {
  const make = join(dir, "pan.py"), clip = join(dir, "pan.mp4"), out = join(dir, "pan-bent.mp4");
  // a wall of patches that slides 6 px a picture, each picture twice as in a slow camera put in a fast file: its place says its second
  writeFileSync(make, `
import cv2, json, subprocess, sys
import numpy as np
W, H = 480, 270
wall = cv2.GaussianBlur(np.random.default_rng(1).normal(0, 1, (H, 1600)), (0, 0), 4)
wall = np.clip(128 + 60 * wall / wall.std(), 0, 255).astype(np.uint8)
if sys.argv[1] == "make":
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{W}x{H}", "-r", "30", "-i", "-", "-pix_fmt", "yuv420p", "-crf", "10", "-colorspace", "bt709", sys.argv[2]], stdin=subprocess.PIPE)
    for i in range(90): p.stdin.write(wall[:, i // 2 * 12:i // 2 * 12 + W].tobytes())
    p.stdin.close(); p.wait()
else:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", sys.argv[2], "-f", "rawvideo", "-pix_fmt", "gray", "-"], capture_output=True).stdout
    seen = np.frombuffer(raw, np.uint8).reshape(-1, H, W)
    out = []
    for f in seen:
        r = cv2.matchTemplate(wall, f[:, 40:-40], cv2.TM_CCOEFF_NORMED)[0]
        i = int(r.argmax()); a, b, c = r[i - 1], r[i], r[i + 1]
        out.append(float((i + 0.5 * (a - c) / (a - 2 * b + c) - 40) / 180))
    print(json.dumps(out))
`);
  assert.equal(run("python3", make, "make", clip).status, 0);
  const r = py("retime.py", clip, out, "--at", "0=0.4", "1=1.4", "2=2", "2.5=2", "3.5=1");
  assert.equal(r.status, 0, r.stderr);
  const at = JSON.parse(run("python3", make, "read", out).stdout), near = (t, want) => assert.ok(Math.abs(at[Math.round(t * 30)] - want) < 0.02, `at ${t} s the film shows ${at[Math.round(t * 30)]} s of the clip, not ${want}`);
  assert.equal(at.length, 105);
  near(0, 0.4); near(1, 1.4); near(2, 2); near(2.25, 2); near(2.5, 2); near(104 / 30, 1.04);
  const steps = at.slice(1).map((v, i) => v - at[i]);
  assert.ok(steps.slice(0, 55).every((s) => s > 0.003), "a repeated picture of the clip is not a stop");
  assert.ok(steps.slice(1).every((s, i) => Math.abs(s - steps[i]) < 0.012), "no jump in the speed");
  assert.match(r.stdout, /repeated pictures of the clip dropped/);
  assert.match(r.stdout, /2 to 2.5 s: stopped/);
  assert.match(r.stdout, /2.5 to 3.5 s: back/);
  assert.match(py("retime.py", clip, out, "--at", "0=0.4", "1=1.4", "1.15=1.5", "2=1.5").stdout, /the stop at 1.15 s is reached in/);
  assert.equal(py("retime.py", clip, out, "--at", "0=1", "4=5").status, 2);
});

test("track.py enters the track so that its hits land on the beats", () => {
  const track = join(dir, "track.wav"); // a soft bed with a hit at 5.0 and 8.0 s
  ffmpeg("-f", "lavfi", "-i", "sine=f=220:d=14:r=16000", "-af", "volume='if(between(t,5,5.4)+between(t,8,8.4),1,0.05)':eval=frame", track);
  const out = py("track.py", track, "--length", "6", "--land", "2,5").stdout, entry = out.match(/(\d+\.\d+)/g).map(Number);
  assert.ok(entry.some((t) => Math.abs(t - 3) <= 0.07), out);
});

test("a word's portrait is its longest run without a fault", async () => {
  const { portrait } = await import("../skills/ui-motion/scripts/words.mjs");
  const p = portrait([[0, ["blurred"]], [0.1, []], [0.2, []], [0.3, ["cut by the frame"]], [0.4, []], [0.5, []], [0.6, []], [0.7, ["blurred"]]], 0.1);
  assert.deepEqual(p, { best: 0.3, at: 0.4, faults: ["blurred", "cut by the frame"] });
  assert.equal(portrait([[0, ["blurred"]]], 0.1).best, 0);
});

// A clip whose grey level says which frame it is: 90 frames at 30 fps, 2 levels a frame.
const ramp = () => { const f = join(dir, "ramp.mp4"); if (!existsSync(f)) ffmpeg("-f", "lavfi", "-i", "color=black:s=320x180:r=30:d=3", "-vf", "geq=lum='16+2*N':cb=128:cr=128", "-crf", "1", "-pix_fmt", "yuv420p", f); return f; };
const grey = (image, x, y) => run("ffmpeg", "-v", "error", "-i", image, "-vf", `crop=8:8:${x}:${y},scale=1:1,format=rgb24`, "-f", "rawvideo", "-").stdout && spawnSync("ffmpeg", ["-v", "error", "-i", image, "-vf", `crop=8:8:${x}:${y},scale=1:1:flags=area,format=gray`, "-f", "rawvideo", "-"]).stdout[0];

test("sheet.sh shows in cell k the frame at start + k/fps", () => {
  const out = join(dir, "sheet.png"), r = run("bash", join(skill, "scripts/sheet.sh"), ramp(), out, "2", "6", "320");
  assert.equal(r.status, 0, r.stderr);
  const cells = [0, 1, 2, 3, 4, 5].map((k) => grey(out, k * 324 + 100, 80));
  const step = (cells[5] - cells[0]) / 75;                    // grey levels a frame, whatever the range of the PNG
  cells.forEach((g, k) => assert.ok(Math.abs((g - cells[0]) / step - 15 * k) < 1, `cell ${k}: ${cells}`));
  assert.ok(cells[0] <= 2, `the first cell is frame 0: ${cells[0]}`);
});

test("cuts.py takes the frame asked for, the last one included", () => {
  const code = `import sys; sys.path.insert(0, ${JSON.stringify(join(skill, "scripts"))})\nimport cuts\nfor f in (0, 20, 23, 29, 89): cuts.frame_png(sys.argv[1], 30, f, sys.argv[2] % f)`;
  const r = run("python3", "-c", code, ramp(), join(dir, "f%d.png"));
  assert.equal(r.status, 0, r.stderr);
  const g = [0, 20, 23, 29, 89].map((f) => grey(join(dir, `f${f}.png`), 100, 80));
  const step = (g[4] - g[0]) / 89;
  [0, 20, 23, 29, 89].forEach((f, i) => assert.ok(Math.abs((g[i] - g[0]) / step - f) < 0.6, `frame ${f}: ${g}`));
});

test("cuts.py --compare gives each cut of the remake to one cut of the reference", () => {
  const film = (name, ts) => { const f = join(dir, name); ffmpeg("-f", "lavfi", "-i", "color=black:s=320x180:r=30:d=3", "-vf", `geq=lum='if(mod(${ts.map((t) => `gte(T,${t})`).join("+")},2),235,16)':cb=128:cr=128`, "-pix_fmt", "yuv420p", f); return f; };
  const ref = film("cuts-ref.mp4", [1, 1.5, 2]);
  assert.equal(py("cuts.py", ref, "--compare", ref).status, 0);
  const one = py("cuts.py", film("cuts-one.mp4", [1.5]), "--compare", ref);
  assert.match(one.stdout, /Matched 1\/3/);
  assert.equal(one.status, 1);
  assert.equal(py("cuts.py", film("cuts-late.mp4", [1, 1.5, 2.4]), "--compare", ref).status, 1, "12 frames late is not the same cut");
});

test("frame_offset.py gives no verdict without data", () => {
  const still = join(dir, "still.mp4");
  ffmpeg("-f", "lavfi", "-i", "color=gray:s=320x180:r=30:d=2", "-pix_fmt", "yuv420p", still);
  assert.match(py("frame_offset.py", ramp(), ramp(), "1.0-2.0").stdout, /in sync/);
  for (const r of [py("frame_offset.py", ramp(), ramp(), "20.0-21.0"), py("frame_offset.py", still, still, "0.5-1.5")]) {
    assert.equal(r.status, 1, r.stdout);
    assert.doesNotMatch(r.stdout, /sync|late|early/);
  }
});

test("Holds and Silences are read as they are written, and an unread one is an error", () => {
  const spans = (line) => JSON.parse(run("python3", "-c", `import sys, json; sys.path.insert(0, ${JSON.stringify(join(skill, "scripts"))})\nimport plan; print(json.dumps(plan.spans(sys.argv[1], "Holds")))`, line).stdout);
  assert.deepEqual(spans("Holds:\nSilences: 1.00-3.00"), []);
  for (const v of ["1.00-3.00", "1,00-3,00", "1.0 s - 3.0 s", "1.0 to 3.0", "**1.0–3.0 s**"]) assert.deepEqual(spans(`Holds: ${v}`), [[1, 3]], v);
  assert.match(plan((s) => s.replace(/^Holds:.*$/m, "Holds: the last second")).stdout, /`Holds:`/);
  assert.equal(plan((s) => s.replace(/^Holds:.*$/m, "Holds: none")).status, 0);
});

test("recreate.sh takes a relative file, any shape, with or without sound", () => {
  const sh = (...a) => spawnSync("bash", [join(skill, "scripts/recreate.sh"), ...a], { cwd: dir, encoding: "utf8" });
  ffmpeg("-f", "lavfi", "-i", "testsrc=s=360x640:r=30:d=1", "-pix_fmt", "yuv420p", join(dir, "tall.mp4"));
  const f = sh("fetch", "proj", "tall.mp4");
  assert.equal(f.status, 0, f.stderr);
  assert.ok(statSync(join(dir, "proj/SHOTLIST.md")).size > 0);
  mkdirSync(join(dir, "proj/renders"), { recursive: true });
  const c = sh("compare", "proj", join(dir, "tall.mp4"), "360");
  assert.equal(c.status, 0, c.stderr);
  assert.ok(statSync(join(dir, "proj/renders/side-by-side.mp4")).size > 0);
});

test("a check that measured nothing does not pass", () => {
  const silent = join(dir, "silent.mp4"), m = (r, what) => { assert.notEqual(r.status, 0, what); };
  ffmpeg("-f", "lavfi", "-i", "testsrc=s=320x180:r=30:d=2", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-t", "2", "-pix_fmt", "yuv420p", "-c:a", "aac", silent);
  m(py("master_audio.py", silent), "master_audio.py on silence");
  writeFileSync(join(dir, "nojoins.md"), "Film: logo\n");
  m(py("joins.py", silent, join(dir, "j"), "--plan", join(dir, "nojoins.md")), "joins.py without a table");
  m(py("score_render.py", join(dir, "nobody.mp4"), silent, "15", join(dir, "scores.txt")), "score_render.py without a render");
  const link = join(dir, "linked");
  symlinkSync(skill, link);
  for (const s of ["words.mjs", "facts.mjs", "framing.mjs"]) m(run("node", join(link, "scripts", s), "/nonexistent", "/nonexistent"), `${s} through a link`);
});

test("every Python script starts in isolated mode, where its own folder is not on the path", () => {
  for (const f of readdirSync(join(skill, "scripts")).filter((f) => f.endsWith(".py"))) {
    const lost = run("python3", "-I", join(skill, "scripts", f), "--help").stderr.match(/No module named '(\w+)'/)?.[1];
    assert.ok([undefined, "numpy", "PIL"].includes(lost), `${f} does not find ${lost}`);
  }
});

test("motion_report.py measures a loop whose sound outlasts the picture", () => {
  const f = join(dir, "long-sound.mp4");
  ffmpeg("-f", "lavfi", "-i", "testsrc=s=320x180:r=30:d=2", "-f", "lavfi", "-i", "sine=d=3", "-pix_fmt", "yuv420p", "-c:a", "aac", f);
  const r = py("motion_report.py", f, "--loop", "--json");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(JSON.parse(r.stdout).loop_seam > 0);
});

test("sound_report.py does not take a hit of the music for a late whoosh", (t) => {
  if (run("python3", "-c", "import numpy").status) return t.skip("needs numpy to find a file in a mix");
  const p = join(dir, "bed"), hiss = join(p, "hiss.wav"), film = join(p, "film.mp4");
  mkdirSync(join(p, "sound"), { recursive: true });
  ffmpeg("-f", "lavfi", "-i", "anoisesrc=d=0.4:c=pink:r=48000:seed=7:a=0.5", "-af", "afade=t=in:d=0.15,afade=t=out:st=0.17:d=0.2", hiss);
  // a low drum, louder than the whoosh, 100 ms after it
  ffmpeg("-f", "lavfi", "-i", "color=black:s=64x64:r=30:d=4", "-i", hiss, "-f", "lavfi", "-i", "aevalsrc='if(gte(t,2.1),0.8*exp(-14*(t-2.1))*sin(2*PI*90*t),0.01*sin(2*PI*90*t))':s=48000:d=4",
    "-filter_complex", "[1:a]adelay=1870:all=1,volume=0.8[w];[w][2:a]amix=inputs=2:duration=longest:normalize=0[a]", "-map", "0:v", "-map", "[a]", "-t", "4", "-c:a", "aac", "-b:a", "256k", film);
  const cue = { id: "sfx-1", kind: "whoosh", t: 2, file: "hiss.wav", on: "peak", start: 1.87, lands: 2.03, end: 2.27 };
  const said = (late) => {
    writeFileSync(join(p, "sound/cues.json"), JSON.stringify({ duration: 4, lag: 0.033, music: { file: "drum.wav" }, cues: [{ ...cue, t: 2 - late, lands: 2.03 - late, start: 1.87 - late, end: 2.27 - late }] }));
    return py("sound_report.py", film, join(p, "sound/cues.json")).stdout;
  };
  assert.match(said(0), /whoosh .*  ok/);
  assert.match(said(0.15), /whoosh .*late/);
});

test("sound_report.py says that an effect is covered, not that it is early", (t) => {
  if (run("python3", "-c", "import numpy").status) return t.skip("needs numpy to find a file in a mix");
  const p = join(dir, "covered"), tick = join(p, "tick.wav"), film = join(p, "film.mp4"), cues = join(p, "sound/cues.json");
  mkdirSync(join(p, "sound"), { recursive: true });
  ffmpeg("-f", "lavfi", "-i", "aevalsrc='0.5*exp(-60*t)*sin(2*PI*1500*t)':s=48000:d=0.2", tick);
  // a loud swell that starts under the tick, 26 dB over it
  ffmpeg("-f", "lavfi", "-i", "color=black:s=64x64:r=30:d=4", "-i", tick, "-f", "lavfi", "-i", "anoisesrc=d=4:c=pink:r=48000:seed=5:a=1", "-filter_complex",
    "[1:a]adelay=2033:all=1,volume=0.03[k];[2:a]volume='if(between(t,1.86,2.5),0.6,0.0005)':eval=frame[s];[k][s]amix=inputs=2:duration=longest:normalize=0[a]", "-map", "0:v", "-map", "[a]", "-t", "4", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", film);
  writeFileSync(cues, JSON.stringify({ duration: 4, lag: 0.033, music: null, cues: [{ id: "sfx-1", kind: "riser", t: 2.4, on: "peak", start: 1.86, lands: 2.43, end: 2.5 }, { id: "sfx-2", kind: "tap", t: 2, file: "tick.wav", on: "onset", start: 2.033, lands: 2.033, end: 2.2 }] }));
  const said = py("sound_report.py", film, cues).stdout;
  assert.match(said, /warn: .*tap@2: covered/);
  assert.doesNotMatch(said, /tap@2: (early|late)/);
});

test("sound_report.py finds a burst of keys whose first one plays under a tear", (t) => {
  if (run("python3", "-c", "import numpy").status) return t.skip("needs numpy to find a file in a mix");
  const p = join(dir, "keys"), keys = join(p, "keys.wav"), film = join(p, "film.mp4"), cues = join(p, "sound/cues.json");
  mkdirSync(join(p, "sound"), { recursive: true });
  // two keys 140 ms apart, no two alike, the first inside 200 ms of torn paper
  ffmpeg("-f", "lavfi", "-i", "aevalsrc='0.5*exp(-70*mod(t,0.14))*sin(2*PI*(1700+900*gte(t,0.14))*t)*lt(t,0.28)':s=48000:d=0.3", keys);
  const said = (late) => {
    ffmpeg("-f", "lavfi", "-i", "color=black:s=64x64:r=30:d=4", "-i", keys, "-f", "lavfi", "-i", "anoisesrc=d=4:c=pink:r=48000:seed=5:a=1", "-filter_complex",
      `[1:a]adelay=${2033 + late}:all=1,volume=0.3[k];[2:a]volume='if(between(t,1.9,2.11),0.9,0.0005)':eval=frame[s];[k][s]amix=inputs=2:duration=longest:normalize=0[a]`, "-map", "0:v", "-map", "[a]", "-t", "4", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", film);
    writeFileSync(cues, JSON.stringify({ duration: 4, lag: 0.033, music: null, cues: [{ id: "sfx-1", kind: "type", t: 2, dur: 0.28, keyRate: 7, file: "keys.wav", on: "onset", start: 2.033, lands: 2.033, end: 2.33 }] }));
    return py("sound_report.py", film, cues).stdout;
  };
  assert.match(said(0), /type .*  ok .*found by its file/);
  assert.match(said(150), /type .*starts late/);
});

test("sound_report.py does not take the end of a long effect for the start of the next", (t) => {
  if (run("python3", "-c", "import numpy").status) return t.skip("needs numpy to find a file in a mix");
  const p = join(dir, "tail"), long = join(p, "buzz.wav"), next = join(p, "creak.wav"), film = join(p, "film.mp4"), cues = join(p, "sound/cues.json");
  mkdirSync(join(p, "sound"), { recursive: true });
  // a phone that buzzes in three bursts, the last one 150 ms before a creak
  ffmpeg("-f", "lavfi", "-i", "aevalsrc='0.08*sin(2*PI*420*t)*lt(mod(t,0.2),0.08)':s=48000:d=0.7", long);
  ffmpeg("-f", "lavfi", "-i", "anoisesrc=d=0.6:c=pink:r=48000:seed=9:a=0.5", "-af", "afade=t=out:st=0.1:d=0.5", next);
  ffmpeg("-f", "lavfi", "-i", "color=black:s=64x64:r=30:d=4", "-i", long, "-i", next, "-filter_complex",
    "[1:a]adelay=1500:all=1[b];[2:a]adelay=2033:all=1[c];[b][c]amix=inputs=2:duration=longest:normalize=0,apad=whole_dur=4[a]", "-map", "0:v", "-map", "[a]", "-t", "4", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", film);
  const said = (late) => {
    writeFileSync(cues, JSON.stringify({ duration: 4, lag: 0.033, music: null, cues: [{ id: "sfx-1", kind: "buzz", t: 1.467, file: "buzz.wav", on: "onset", start: 1.5, lands: 1.5, end: 2.2 }, { id: "sfx-2", kind: "creak", t: 2 - late, file: "creak.wav", on: "onset", start: 2.033 - late, lands: 2.033 - late, end: 2.633 - late }] }));
    return py("sound_report.py", film, cues).stdout;
  };
  assert.match(said(0), /creak .*  ok/);
  assert.match(said(0.12), /creak .*late/);
});

test("a film for television is mastered and measured at the level of television", () => {
  const film = join(dir, "tv.mp4"), out = join(dir, "tv-master.mp4"), cues = join(dir, "tv.json"), about = (...args) => py("sound_report.py", out, cues, ...args).stdout.match(/loudness .*outside .*/)?.[0];
  ffmpeg("-f", "lavfi", "-i", "color=gray:s=64x64:r=30:d=5", "-f", "lavfi", "-i", "anoisesrc=d=5:c=pink:r=48000:seed=3:a=0.2", "-pix_fmt", "yuv420p", "-c:a", "aac", film);
  writeFileSync(cues, JSON.stringify({ duration: 5, lag: 0.033, music: null, cues: [] }));
  assert.equal(py("master_audio.py", film, "-o", out, "--target", "-23").status, 0);
  assert.equal(about("--target", "-23"), undefined); assert.match(about(), /outside -17 to -13/); assert.match(about("--target", "-26"), /outside -27 to -25.*--target -26/);
});

test("master_audio.py --soften takes the edge off a harsh mix and keeps its loudness", () => {
  const film = join(dir, "harsh.mp4"), high = (file) => { const db = (f) => +spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-vn", "-af", `${f}volumedetect`, "-f", "null", "-"], { encoding: "utf8" }).stderr.match(/mean_volume: (-?[\d.]+)/)[1]; return db("highpass=f=8000,") - db("lowpass=f=2000,"); };
  ffmpeg("-f", "lavfi", "-i", "color=gray:s=64x64:r=30:d=5", "-f", "lavfi", "-i", "anoisesrc=d=5:c=white:r=48000:seed=3:a=0.1", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", film);
  const [plain, soft] = [[], ["--soften", "4"]].map((extra, i) => { const out = join(dir, `harsh-${i}.mp4`), r = py("master_audio.py", film, "-o", out, ...extra); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /-> -1[34]\.\d LUFS/); return high(out); });
  assert.ok(plain - soft > 3, `${plain} dB, then ${soft} dB, over 8 kHz against under 2 kHz`);
});

test("sound_report.py hears a place as part of what plays, not as silence", () => {
  const p = join(dir, "rain"), film = join(p, "film.mp4"), cues = join(p, "sound/cues.json");
  mkdirSync(join(p, "sound"), { recursive: true });
  // four seconds of loud rain, then none; keys no louder than the rain, typed under it
  ffmpeg("-f", "lavfi", "-i", "color=gray:s=64x64:r=30:d=6", "-f", "lavfi", "-i", "anoisesrc=d=4:c=white:r=48000:seed=3:a=0.25", "-f", "lavfi", "-i", "aevalsrc='0.1*exp(-90*mod(t,0.1))*sin(2*PI*1800*t)*between(t,2,2.6)':s=48000:d=6",
    "-filter_complex", "[1:a][2:a]amix=inputs=2:duration=longest:normalize=0[a]", "-map", "0:v", "-map", "[a]", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", film);
  writeFileSync(cues, JSON.stringify({ duration: 6, lag: 0.033, music: null, cues: [{ id: "sfx-1", kind: "rain", t: 0, dur: 4, on: "span", start: 0, end: 4 }, { id: "sfx-2", kind: "type", t: 2, dur: 0.6, on: "onset", start: 2, end: 2.6 }] }));
  const r = py("sound_report.py", film, cues);
  assert.match(r.stdout, /type@2: not heard/);
  assert.doesNotMatch(r.stdout, /sound with no cue at [0-3]/);
});

test("sound_report.py refuses a silence that an effect fills", () => {
  const p = join(dir, "hush"), cues = join(p, "sound/cues.json");
  mkdirSync(join(p, "sound"), { recursive: true });
  const said = (name, gap, more = {}) => { // three seconds of sound, silent or not from 1.5 to 2 s
    const film = join(p, `${name}.mp4`);
    ffmpeg("-f", "lavfi", "-i", "color=gray:s=64x64:r=30:d=3", "-f", "lavfi", "-i", `aevalsrc='0.2*sin(2*PI*440*t)*(1-${gap}*between(t,1.5,2))':s=48000:d=3`, "-pix_fmt", "yuv420p", "-c:a", "aac", film);
    writeFileSync(cues, JSON.stringify({ duration: 3, lag: 0.033, music: null, silences: [[1.5, 2]], cues: [{ id: "sfx-1", kind: "sea", t: 0, dur: 3, on: "span", start: 0, end: 3 }], ...more }));
    return py("sound_report.py", film, cues).stdout;
  };
  assert.match(said("filled", 0), /FAIL: the silence from 1.5 to 2 s is not heard .*sfx-1 sea@0 over it/);
  assert.doesNotMatch(said("silent", 1), /the silence from/);
  assert.match(said("silent", 1, { skipped: ["banana@5"] }), /FAIL: banana@5 is asked for by the film and never sounds/);
});

test("the root of the film is not the one in a comment, and an empty Film: line is a product film", async () => {
  const { rootTag, filmKind } = await import(join(skill, "scripts/lib/page.mjs"));
  const real = `<div id="root" data-composition-id="main" data-width="1080">`, html = `<!-- <div data-composition-id="old"> -->\n${real}`;
  assert.deepEqual(rootTag(html), { tag: real, end: html.length });
  assert.equal(rootTag("<p>nothing</p>"), null);
  assert.equal(filmKind("Film:\nHolds: none"), "product");
  assert.equal(filmKind("**Film:** Type"), "type");
  assert.equal(filmKind("no line"), "product");
});

test("a film without sound, a cue after its end, a join after its end: a sentence, not a crash", (t) => {
  if (run("npx", "--yes", "hyperframes", "--version").status) return t.skip("needs the HyperFrames CLI");
  const p = join(dir, "short"), film = join(p, "film.mp4"), cues = join(p, "sound/cues.json");
  mkdirSync(join(p, "sound"), { recursive: true });
  writeFileSync(cues, JSON.stringify({ duration: 1, music: null, cues: [{ id: "sfx-1", kind: "click", t: 9, dur: 0, on: "onset" }] }));
  ffmpeg("-f", "lavfi", "-i", "color=gray:s=320x180:r=30:d=1", "-pix_fmt", "yuv420p", film);
  let r = py("sound_report.py", film, cues);
  assert.equal(r.status, 1); assert.match(r.stdout + r.stderr, /no sound in the render/); assert.doesNotMatch(r.stderr, /Traceback/);
  ffmpeg("-f", "lavfi", "-i", "color=gray:s=320x180:r=30:d=1", "-f", "lavfi", "-i", "sine=440:d=1", "-pix_fmt", "yuv420p", "-c:a", "aac", film);
  r = py("sound_report.py", film, cues);
  assert.equal(r.status, 1); assert.match(r.stdout, /after the end/); assert.doesNotMatch(r.stderr, /Traceback/);
  r = py("joins.py", film, join(p, "joins"), "--at", "9");
  assert.equal(r.status, 1); assert.match(r.stderr, /after the end/); assert.doesNotMatch(r.stderr, /Traceback/);
});

test("soft.py names the seconds that show an enlarged picture, and passes a film that is sharp or out of texture", () => {
  // grain at five sizes: as much detail in each octave, like a photograph
  const sizes = [1, 2, 4, 8, 16], still = join(dir, "texture.png");
  ffmpeg(...sizes.flatMap((k) => ["-f", "lavfi", "-i", `nullsrc=s=${1280 / k}x${720 / k}:d=1:r=1,format=gray,geq=lum='90+random(${k})*80'`]),
    "-filter_complex", sizes.map((k, i) => `[${i}]scale=1280:720:flags=bicubic[a${i}];`).join("") + `${sizes.map((_, i) => `[a${i}]`).join("")}mix=inputs=5`, "-frames:v", "1", still);
  const make = (name, second) => { const f = join(dir, name); ffmpeg("-loop", "1", "-t", "2", "-i", still, "-loop", "1", "-t", "2", "-i", still, "-filter_complex", `[1]${second}[b];[0][b]concat,fps=30,format=yuv420p`, "-crf", "16", f); return f; };
  let r = py("soft.py", make("enlarged.mp4", "crop=160:90,scale=1280:720:flags=bicubic,setsar=1"));
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /FAIL 2\.0-4\.0 s/);
  r = py("soft.py", make("sharp.mp4", "hflip"));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ok/);
  const flat = join(dir, "flat.mp4");
  ffmpeg("-f", "lavfi", "-i", "color=0x808080:s=1280x720:r=30:d=2", flat);
  r = py("soft.py", flat);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /no texture/);
});

test("hinge.py lays each thing the words claim beside the picture that must show it", () => {
  const film = join(dir, "seen.mp4"), shots = join(dir, "SEEN.md"), out = join(dir, "seen-h.jpg"), side = join(dir, "seen-h-seen.jpg");
  ffmpeg("-f", "lavfi", "-i", "color=black:s=640x360:r=30:d=6", "-vf", "drawbox=color=red:t=fill:enable='lt(t,2)',drawbox=color=blue:t=fill:enable='gte(t,4)'", "-pix_fmt", "yuv420p", film);
  writeFileSync(shots, 'Film: footage\nHinge: 3.00, the loaf cracks\nSeen: "the town" 1.00, the roofs; "the work" 5.00, two hands\n');
  const r = py("hinge.py", film, "--plan", shots, "-o", out);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /seen-h-seen\.jpg: 2 pictures.*\n[^]*1\.0 s\s+"the town"\n[^]*5\.0 s\s+"the work"/);
  const px = run("ffmpeg", "-v", "error", "-i", side, "-vf", "scale=2:1:flags=area,format=rgb24", "-f", "rawvideo", "-");
  assert.equal(px.status, 0);
  writeFileSync(shots, "Film: footage\nHinge: 3.00, the loaf cracks\nSeen: none, it only says when it opens, no number\n");
  assert.doesNotMatch(py("hinge.py", film, "--plan", shots, "-o", out).stdout, /seen-h-seen/);
});

test("settle.py gives an added object the blacks, the whites, the colour and the softness of the shot", { skip: run("python3", "-c", "import cv2").status !== 0 && "OpenCV is not installed" }, () => {
  const plate = join(dir, "haze.mp4"), thing = join(dir, "hat.png"), out = join(dir, "hat.settled.png");
  // a soft, hazy, bluish shot (nothing under 60, nothing above 190), and a hard object: pure black, white and red on nothing
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=2", "-vf", "hue=s=0.3,gblur=sigma=2,lutrgb=r='60+val*0.45':g='66+val*0.45':b='76+val*0.45'", "-crf", "12", "-pix_fmt", "yuv420p", plate);
  ffmpeg("-f", "lavfi", "-i", "color=black:s=120x120,format=rgba", "-vf", "drawbox=x=0:y=0:w=120:h=40:color=white:t=fill,drawbox=x=0:y=80:w=120:h=40:color=red:t=fill,pad=160:160:20:20:color=black@0", "-frames:v", "1", thing);
  const r = py("settle.py", thing, "--plate", plate, "--at", "1", "--box", "200,100,160", "-o", out);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /blacks .* whites .* colour .* edges /s);
  const px = run("python3", "-c", "import cv2,sys,json;i=cv2.imread(sys.argv[1],-1);print(json.dumps([i.shape]+[i[y,x].tolist() for y,x in ((80,80),(40,80),(120,80),(5,5))]+[i[80,:,3].tolist()]))", out);
  const [shape, black, white, red, off, alpha] = JSON.parse(px.stdout);
  assert.deepEqual(shape, [160, 160, 4]);
  assert.ok(Math.min(...black.slice(0, 3)) >= 45 && black[0] > black[2], `black ${black}`);
  assert.ok(Math.max(...white.slice(0, 3)) <= 205, `white ${white}`);
  assert.ok(red[2] - red[0] < 110 && red[2] > red[0], `red ${red}`);
  assert.equal(off[3], 0);
  assert.ok(alpha.filter((a) => a > 10 && a < 245).length >= 4, "the outline is as soft as the shot");
  assert.ok(existsSync(join(dir, "hat.settled.jpg")));
  assert.equal(py("settle.py", thing, "--plate", plate, "--at", "9", "--box", "200,100,160", "-o", out).status, 2);
  assert.equal(py("settle.py", thing, "--plate", plate, "--at", "1", "--box", "600,100,160", "-o", out).status, 2);
});

test("hinge.py lays the pictures of the event beside what the plan says of it", () => {
  const film = join(dir, "hinge.mp4"), shots = join(dir, "HINGE.md"), out = join(dir, "hinge.jpg"), sheet = join(dir, "hinge-sheet.png");
  ffmpeg("-f", "lavfi", "-i", "color=0x203040:s=1280x720:r=30:d=3", "-f", "lavfi", "-i", "color=0xf0f0f0:s=1280x720:r=30:d=3", "-filter_complex", "concat", film);
  writeFileSync(shots, "Film: footage\nCarried: the lamp writes the last word\nHinge: 3.00, the lamp comes on (clip 12.4)\n");
  let r = py("hinge.py", film, "--plan", shots, "-o", out);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /from 2\.6 to 3\.7 s/); assert.match(r.stdout, /the lamp comes on/); assert.match(r.stdout, /the lamp writes the last word/);
  ffmpeg("-i", out, "-vf", "scale=4:3:flags=area,format=gray", sheet);
  const cells = spawnSync("ffmpeg", ["-v", "error", "-i", sheet, "-f", "rawvideo", "-pix_fmt", "gray", "-"]).stdout;
  assert.deepEqual([...cells].map((v) => v > 128), [...Array(12)].map((_, i) => i >= 4), "the event falls on the fifth picture");
  r = py("hinge.py", film, "--at", "5.9", "-o", out); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /to 5\.9 s/);
  writeFileSync(shots, "Film: product\n");
  r = py("hinge.py", film, "--plan", shots, "-o", out); assert.equal(r.status, 2); assert.match(r.stderr, /--at/);
  r = py("hinge.py", film, "--at", "9", "-o", out); assert.equal(r.status, 2); assert.match(r.stderr, /after the end/);
});

test("joins.py does not take the shake of a hand for an isolated frame", () => {
  const still = join(dir, "shake.png"), shake = join(dir, "shake.mp4"), odd = join(dir, "odd.mp4"), at = (n) => `crop=600:320:'20+mod(n,2)*8':20`;
  ffmpeg("-f", "lavfi", "-i", "testsrc2=s=640x360:d=1:r=1", "-frames:v", "1", still);
  ffmpeg("-loop", "1", "-t", "2", "-r", "30", "-i", still, "-vf", `${at()},format=yuv420p`, shake);
  assert.match(py("joins.py", shake, join(dir, "shake"), "--at", "1").stdout, /isolated frames: none/);
  ffmpeg("-i", shake, "-vf", "negate=enable='eq(n,30)'", odd);
  assert.match(py("joins.py", odd, join(dir, "shake"), "--at", "1").stdout, /isolated frames: 1\.000 s/);
});

test("joins.py names a light that blinks and an end cut to a few black frames, not a light that goes once", () => {
  const film = (name, lit) => {
    const f = join(dir, name);
    ffmpeg("-f", "lavfi", "-i", "testsrc=s=320x180:r=30:d=3", "-vf", `drawbox=c=black:t=fill:enable='not(${lit})'`, "-pix_fmt", "yuv420p", f);
    return py("joins.py", f, join(dir, "blink"), "--at", "1");
  };
  let r = film("blink.mp4", "lt(n,30)+between(n,34,36)+gte(n,50)");
  assert.equal(r.status, 1); assert.match(r.stdout, /blinks: 1\.000 s \(4 frames\)/);
  r = film("stub.mp4", "lt(n,86)");
  assert.equal(r.status, 1); assert.match(r.stdout, /empty screen for its last 4 frame/);
  r = film("once.mp4", "lt(n,60)");
  assert.equal(r.status, 0, r.stdout); assert.doesNotMatch(r.stdout, /blinks|empty screen/);
});

test("frame_offset.py asks for a window, and the rate of a rotated clip is read", () => {
  const r = py("frame_offset.py", ramp(), ramp());
  assert.notEqual(r.status, 0); assert.match(r.stderr, /window/);
  const turned = join(dir, "turned.mp4");
  ffmpeg("-display_rotation", "90", "-i", ramp(), "-c", "copy", turned);
  const f = run("python3", "-c", `import sys; sys.path.insert(0, ${JSON.stringify(join(skill, "scripts"))})\nfrom cuts import probe; print(probe(sys.argv[1])[0])`, turned);
  assert.equal(f.stdout.trim(), "30.0", f.stderr);
});
