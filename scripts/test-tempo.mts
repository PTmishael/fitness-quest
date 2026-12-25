// Beat game tempo (D-85): phases, reps, notes and the database-facing cleaner.
import assert from "node:assert/strict";
import { beatAt, cleanTempo, cycleMs, defaultTempoFor, depthAt, moveFor, repsIn, segments, tempoFromKey, tempoKey } from "../src/lib/tempo";
import { instantiateTemplate } from "../src/lib/template";
import { buildTimeline } from "../src/lib/timeline";
import { sanitizeWorkout } from "../src/lib/validate";

const squat = { down: 3, hold: 2, up: 1 };
assert.equal(cycleMs(squat), 6000);
assert.equal(repsIn(squat, 36), 6); assert.equal(repsIn(squat, 40), 6, "whole reps only");
assert.equal(repsIn(squat, 75, 12), 12); assert.equal(repsIn(squat, 30, 12), 5, "capped by time");

// 3 s down, 2 s pause, 1 s up
const at = (s: number) => beatAt(squat, 36, s * 1000);
assert.equal(at(0).phase, "down"); assert.equal(at(2.9).phase, "down"); assert.equal(at(0.1).phaseLeftS, 3);
assert.equal(at(3).phase, "hold"); assert.equal(at(4.9).phase, "hold");
assert.equal(at(5).phase, "up"); assert.equal(at(5.9).phase, "up");
assert.equal(at(6).phase, "down"); assert.equal(at(6).done, 1, "one rep after 6 s");
assert.equal(at(36).finished, true); assert.equal(at(36).done, 6);
// depth: 0 standing → 1 at the bottom → 0
assert.ok(depthAt(at(0)) < 0.01 && depthAt(at(3)) === 1 && depthAt(at(4)) === 1 && depthAt(at(5.99)) < 0.01);
assert.ok(depthAt(at(1.5)) > 0.4 && depthAt(at(1.5)) < 0.6, "halfway down at 1.5 s");

// no pause: 1·0·1 skips the hold lane
const quick = segments({ down: 1, hold: 0, up: 1 }, 10);
assert.ok(quick.every((s) => s.phase !== "hold")); assert.equal(quick.length, 10);
assert.equal(beatAt({ down: 1, hold: 0, up: 1 }, 10, 1000).phase, "up");

// segments line up end to end
const sq = segments(squat, 12);
assert.deepEqual(sq.map((s) => [s.phase, s.startMs, s.endMs]), [["down", 0, 3000], ["hold", 3000, 5000], ["up", 5000, 6000], ["down", 6000, 9000], ["hold", 9000, 11000], ["up", 11000, 12000]]);

// cleaning
assert.deepEqual(cleanTempo({ down: 3, hold: 2, up: 1 }), squat);
for (const bad of [null, {}, { down: 0, hold: 2, up: 1 }, { down: 3, hold: -1, up: 1 }, { down: 11, hold: 0, up: 1 }, { down: 2.5, hold: 0, up: 1 }, { down: "3", hold: 2, up: 1 }])
  assert.equal(cleanTempo(bad), null, JSON.stringify(bad));
assert.equal(tempoKey(squat), "3-2-1"); assert.deepEqual(tempoFromKey("3-2-1"), squat); assert.equal(tempoFromKey("off"), null);

// figures from names, both languages
assert.equal(moveFor("Goblet squat"), "squat"); assert.equal(moveFor("قرفصاء الكأس"), "squat");
assert.equal(moveFor("Push-ups"), "pushup"); assert.equal(moveFor("تمارين الضغط"), "pushup"); assert.equal(moveFor("Plank jacks"), "plank"); assert.equal(moveFor("Glute bridge"), "bridge");
assert.equal(moveFor("Kettlebell swings"), "hinge"); assert.equal(moveFor("Jump lunges"), "jump"); assert.equal(moveFor("Reverse lunge"), "lunge");
assert.equal(moveFor("Something new"), "press");
assert.equal(defaultTempoFor("Goblet squat", "warmup"), null); assert.equal(defaultTempoFor("Squat hold", "main", "hold"), null);
assert.deepEqual(defaultTempoFor("Bodyweight Squat"), { ...squat, rest: 2 });

// validation keeps a tempo, drops it on rests and junk
const w = sanitizeWorkout({ title: "T", blocks: [{ kind: "main", title: "B", steps: [
  { name: "Squat", type: "time", durationSeconds: 36, tempo: squat },
  { name: "Rest", type: "rest", durationSeconds: 20, tempo: squat },
  { name: "X", type: "time", durationSeconds: 20, tempo: { down: 99 } },
] }] }, () => crypto.randomUUID());
assert.deepEqual(w.blocks[0].steps.map((s) => s.tempo), [squat, null, null]);

// the template ships tempos on its squats and push-ups, and the timeline carries them
for (const loc of ["en", "ar"] as const) {
  const tl = buildTimeline(instantiateTemplate(loc, () => crypto.randomUUID()));
  const beat = tl.filter((i) => i.tempo);
  assert.ok(beat.length >= 4, loc + ": beat steps in the template");
  assert.ok(beat.every((i) => i.type !== "rest"), loc + ": no beat on rests");
  // D-94: every timed / rep exercise outside warm-up and cool-down is a beat game
  const main = tl.filter((i) => i.blockKind !== "warmup" && i.blockKind !== "cooldown" && (i.type === "time" || i.type === "reps"));
  assert.ok(main.length > 10 && main.every((i) => i.tempo), loc + ": all main exercises have a beat");
  assert.ok(tl.filter((i) => i.blockKind === "warmup" || i.blockKind === "cooldown").every((i) => !i.tempo), loc + ": warm-up and cool-down stay plain");
}
{ // same figure in both languages
  let n = 0; const en = instantiateTemplate("en", () => String(n++)); n = 0; const ar = instantiateTemplate("ar", () => String(n++));
  en.blocks.forEach((b, bi) => b.steps.forEach((s, si) => { if (s.tempo) assert.equal(moveFor(ar.blocks[bi].steps[si].name), moveFor(s.name), s.name); }));
}
console.log("tempo: all checks passed");

// D-99: main lifts pause 2 s standing tall between reps; the last rep has no pause after it.
{
  const sq = defaultTempoFor("Goblet squat", "main", "time")!;
  assert.deepEqual(sq, { down: 3, hold: 2, up: 1, rest: 2 });
  assert.equal(defaultTempoFor("Burpees", "finisher", "time")!.rest, undefined);
  assert.equal(moveFor("Plank shoulder taps"), "taps");
  assert.equal(moveFor("Burpees"), "burpee");
  // 6 s rep + 2 s pause = 8 s cycle; 30 s fits 4 reps (4×8 − 2 = 30).
  assert.equal(repsIn(sq, 30), 4);
  assert.equal(beatAt(sq, 30, 6500).phase, "reset");
  assert.equal(beatAt(sq, 30, 6500).done, 1);
  assert.equal(beatAt(sq, 30, 8100).phase, "down");
  assert.equal(beatAt(sq, 30, 30000).finished, true);
  assert.equal(cleanTempo({ down: 3, hold: 2, up: 1, rest: 0 })!.rest, undefined);
  assert.equal(cleanTempo({ down: 3, hold: 2, up: 1, rest: 11 }), null);
  console.log("tempo: lift pause between reps ok");
}

// D-112: reps set their own time.
{
  const { repsDurationS } = await import("../src/lib/tempo");
  assert.equal(repsDurationS("Goblet squat", 10, { down: 3, hold: 2, up: 1, rest: 2 }), 78); // 10×6 + 9×2
  assert.equal(repsDurationS("Burpees", 8, null), 32);  // beat off → usual pace 2·0·2
  assert.equal(repsDurationS("Open chest", 15, null), 60); // unknown move → 2·1·1
  assert.equal(repsDurationS("Jumping jacks", 1, null), 5); // never under 5 s
  const w = sanitizeWorkout({ title: "T", blocks: [{ kind: "main", title: "B", steps: [{ name: "Push-up", type: "reps", targetReps: 10, durationSeconds: 999, tempo: { down: 2, hold: 1, up: 1, rest: 2 } }] }] }, () => crypto.randomUUID());
  assert.equal(w.blocks[0].steps[0].durationSeconds, 58, "typed duration ignored for reps");
  console.log("tempo: reps set their own time ok");
}
