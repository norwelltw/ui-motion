// pace.py, on films made here. Needs python3 and ffmpeg: node --test tests/pace.test.mjs
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const script = fileURLToPath(new URL("../skills/ui-motion/scripts/pace.py", import.meta.url)), dir = mkdtempSync(join(tmpdir(), "pace-"));
after(() => rmSync(dir, { recursive: true }));
writeFileSync(join(dir, "numpy.py"), 'raise ImportError("this step of the work must run on a bare Python")\n');
const pace = (...args) => spawnSync("python3", [script, ...args], { encoding: "utf8", env: { ...process.env, PYTHONPATH: dir } });
const report = (...args) => { const r = pace(...args, "--json"); assert.ok(r.stdout, r.stderr); return { ...JSON.parse(r.stdout), status: r.status }; };

// A ball (32 px on 640x360) on a still grey ground: it is at x(t), an ffmpeg expression.
const film = (name, seconds, x) => {
  const out = join(dir, name);
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=0x808080:s=640x360:r=30:d=${seconds}`, "-f", "lavfi", "-i", "color=white:s=32x32:r=30",
    "-filter_complex", `[0][1]overlay=x='${x}':y=164:shortest=1,format=yuv420p`, out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return out;
};
const moving = "40+abs(mod(t*220,1000)-500)";

test("a still film is quiet all the way and fails", () => {
  const f = film("still.mp4", 8, "300"), r = report(f);
  assert.equal(r.quiet_pct, 100);
  assert.equal(r.status, 1);
  assert.match(pace(f).stdout, /FAIL .*quiet/);
});

test("a small element that keeps moving on a still ground is not quiet", () => {
  const r = report(film("moving.mp4", 8, moving));
  assert.deepEqual(r.quiet, []);
  assert.equal(r.quiet_pct, 0);
  assert.equal(r.status, 0);
  assert.equal(r.activity.length, 240);
});

test("encoding noise and a slow drift of the whole picture are not activity", () => {
  const out = join(dir, "drift.mp4");
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=1", "-vf",
    "trim=end_frame=1,loop=loop=149:size=1,setpts=N/30/TB,zoompan=z='1+0.0001*on':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=640x360:fps=30,noise=alls=4:allf=t,format=yuv420p", "-crf", "28", out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(report(out).quiet_pct > 90);
});

test("a second half that goes still is named, with where it starts", () => {
  const f = film("half.mp4", 10, `if(lt(t,5),${moving},300)`), r = report(f);
  assert.equal(r.quiet.length, 1);
  assert.ok(Math.abs(r.quiet[0][0] - 5) < 0.3 && r.quiet[0][1] > 9.7, JSON.stringify(r.quiet));
  assert.match(pace(f).stdout, /WARN .*second half|FAIL .*second half/);
});

test("a line held with nothing changing is a finding, a planned hold is not", () => {
  const f = film("hold.mp4", 9, `if(between(t,3,6),300,${moving})`), plan = join(dir, "SHOTS.md");
  const write = (holds) => writeFileSync(plan, `Film: type\nHolds: ${holds}\n\n## Words\n\n| In | Out | Line |\n|---|---|---|\n| 0.00 | 2.50 | It moves |\n| 3.00 | 6.00 | Then it stops |\n`);
  write("none");
  const bare = report(f, "--plan", plan);
  assert.equal(bare.lines[1].changes, 0);
  assert.ok(bare.lines[1].still_s > 2, JSON.stringify(bare.lines));
  assert.equal(bare.lines[0].changes, 1);
  assert.ok(bare.findings.some((x) => x.level !== "ok" && x.what.includes("Then it stops")));
  assert.ok(!bare.findings.some((x) => x.level !== "ok" && !x.what.startsWith("the plan has") && x.what.includes("It moves")));
  write("3.00-6.00");
  const held = report(f, "--plan", plan);
  assert.deepEqual(held.quiet, []);
  assert.ok(!held.findings.some((x) => x.level !== "ok" && !/same picture|^the plan has/.test(x.what)), JSON.stringify(held.findings));
});

test("a film whose plan has errors does not pass, and the first one is named", () => {
  const f = film("gate.mp4", 8, moving), plan = join(dir, "SHOTS.md"), of = (r) => r.findings.find((x) => x.what.startsWith("the plan has"));
  const write = (joins) => writeFileSync(plan, `Film: type\nMatter: paper\nBoards: 2 shown, A chosen\nSilences: none\nHolds: none\n\n## Words\n\n| In | Out | Line | Means | Move | Changes under it |\n|---|---|---|---|---|---|\n| 0.00 | 7.00 | It moves | goes | slides | 1.0, 3.0 |\n${joins}`);
  write("");
  const bad = report(f, "--plan", plan);
  assert.equal(of(bad).level, "FAIL"); assert.equal(bad.status, 1); assert.match(of(bad).what, /1 error.*no `## Joins` table/);
  write("\n## Joins\n\n| At | From | To | What stays | How |\n|---|---|---|---|---|\n| 4 | a | b | the ball | it rolls on |\n");
  const good = report(f, "--plan", plan);
  assert.equal(of(good), undefined); assert.equal(good.status, 0);
  assert.equal(of(report(f)), undefined);
});

test("one picture kept too long is named even when something moves in it, a film that changes place is not", () => {
  const same = (r) => r.findings.find((x) => x.what.includes("same picture"));
  const f = film("place.mp4", 10, moving), r = report(f), places = join(dir, "places.mp4"), plan = join(dir, "SHOTS.md");
  assert.equal(same(r).level, "WARN");
  assert.match(same(r).what, /for 9\.\d+ s|for 10 s/);
  assert.equal(r.status, 0);
  const cut = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", f, "-vf", "eq=brightness='0.35*sin(floor(t/2.5)*2)':eval=frame,format=yuv420p", places], { encoding: "utf8" });
  assert.equal(cut.status, 0, cut.stderr);
  assert.equal(same(report(places)).level, "ok");
  writeFileSync(plan, "Film: type\nHolds: 3.00-10.00\n");
  assert.equal(same(report(f, "--plan", plan)).level, "ok");
});

test("the event of a filmed shot is seen on a thumbnail, or it is named", () => {
  const plan = join(dir, "SHOTS.md"), of = (r) => r.findings.find((x) => x.what.includes("event at"));
  writeFileSync(plan, "Film: footage\nHinge: 5.00, the light goes\n");
  const small = film("small.mp4", 8, moving), dark = join(dir, "dark.mp4");
  assert.equal(of(report(small, "--plan", plan)).level, "WARN");
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", small, "-vf", "eq=brightness=-0.3:enable='gte(t,5)',format=yuv420p", dark], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(of(report(dark, "--plan", plan)).level, "ok");
  assert.equal(of(report(dark)), undefined);
});

test("what happens under the title is seen on a thumbnail too, up to the last frame of the film", () => {
  const plan = join(dir, "SHOTS.md"), of = (r) => r.findings.find((x) => x.what.includes("under the title at"));
  writeFileSync(plan, "Film: footage\nLast: 7.50, the light goes\n");
  const small = film("quiet-end.mp4", 8, moving), dark = join(dir, "dark-end.mp4");
  assert.equal(of(report(small, "--plan", plan)).level, "FAIL");
  assert.match(of(report(small, "--plan", plan)).what, /what was filmed goes on.*nothing is added/);
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", small, "-vf", "eq=brightness=-0.3:enable='gte(t,7.5)',format=yuv420p", dark], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(of(report(dark, "--plan", plan)).level, "ok");
  assert.equal(of(report(dark)), undefined);
});

test("a filmed shot graded down to black is named, a night that is only a moment of it is not", () => {
  const plan = join(dir, "SHOTS.md"), of = (r) => r.findings.find((x) => x.what.includes("black over"));
  writeFileSync(plan, "Film: footage\n");
  const src = film("day.mp4", 8, moving);
  const night = (name, when) => { const f = join(dir, name), r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", `eq=brightness=-0.48:enable='${when}',format=yuv420p`, f], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return report(f, "--plan", plan); };
  assert.equal(of(night("night.mp4", "gte(t,1)")).level, "WARN");
  assert.equal(of(night("moment.mp4", "between(t,3,5)")).level, "ok");
  assert.equal(of(report(src)), undefined);
});

test("a filmed shot that stops under its grain is named, unless the plan holds it", () => {
  const plan = join(dir, "SHOTS.md"), of = (r) => r.findings.find((x) => x.what.includes("shot stops"));
  const make = (name, vf) => { const f = join(dir, name), r = spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=1280x720:r=30:d=6", "-vf", `${vf},noise=alls=7:allf=t,format=yuv420p`, "-crf", "16", f], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return f; };
  const runs = make("runs.mp4", "null"), stops = make("stops.mp4", "trim=0:5.4,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=0.6");
  writeFileSync(plan, "Film: footage\n");
  assert.equal(of(report(runs, "--plan", plan)), undefined);
  const named = of(report(stops, "--plan", plan));
  assert.equal(named.level, "WARN");
  assert.match(named.what, /stops from 5\.4 to 6\.0 s/);
  writeFileSync(plan, "Film: footage\nHolds: 5.30-6.00\n");
  assert.equal(of(report(stops, "--plan", plan)), undefined);
  assert.equal(of(report(stops)), undefined);
});

test("a file that is not a film does not pass", () => {
  const r = pace(join(dir, "missing.mp4"));
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /ok /);
});
