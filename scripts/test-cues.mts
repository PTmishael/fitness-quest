/** Unit tests for the cue planner: run with `npm run test:unit`. */
import assert from "node:assert/strict";
import { cuesBetween, type Cue } from "../src/lib/cueplan";
import { buildTimeline, timelineTotalMs } from "../src/lib/timeline";
import { seedWorkout } from "../src/lib/seed";

const tl = buildTimeline(seedWorkout());
const total = timelineTotalMs(tl);

// Simulate a 50:00 session ticking at 60 fps and record every cue with its time.
const fired: { at: number; cue: Cue }[] = [];
for (let pos = 0, prev = -16; pos <= total + 16; prev = pos, pos += 16) {
  for (const cue of cuesBetween(tl, prev, Math.min(pos, total), total)) fired.push({ at: Math.min(pos, total), cue });
}
const of = (k: string) => fired.filter((f) => f.cue.kind === k);
const beeps = of("beep"), says = of("say");

// 1. Three beeps before EVERY transition (all items are ≥ 4 s), final one flagged.
assert.equal(beeps.length, tl.length * 3, "3 beeps per transition");
for (const it of tl) {
  const end = it.startMs + it.durationS * 1000;
  for (const s of [3, 2, 1]) assert.ok(beeps.some((b) => Math.abs(b.at - (end - s * 1000)) <= 16), `beep ${s}s before end of #${it.index}`);
}
assert.equal(beeps.filter((b) => (b.cue as { final: boolean }).final).length, tl.length, "one final beep per transition");

// 2. Rising chime on every block completion (6 block boundaries) + session end.
const blockBoundaries = tl.filter((it, i) => i > 0 && tl[i - 1].blockIndex !== it.blockIndex).length;
assert.equal(of("chime").length, blockBoundaries + 1, "chime per block complete + end");

// 3. Low tone on every rest start.
assert.equal(of("low").length, tl.filter((i) => i.type === "rest").length, "low tone per rest");

// 4. Voice never starts within 3.5 s of a beep window (speech must finish first; engine cancels as a backstop).
for (const s of says) {
  if (s.cue.kind !== "say" || s.cue.line === "done") continue;
  const it = tl.find((i) => i.startMs <= s.at && s.at < i.startMs + i.durationS * 1000)!;
  const end = it.startMs + it.durationS * 1000;
  assert.ok(end - s.at >= 6000, `speech "${s.cue.line}" at ${s.at} leaves ≥ 6 s before beeps`);
}
// 5. The lines exist: start, halfway, ten, next, restNext, done.
for (const line of ["start", "halfway", "ten", "next", "restNext", "done"]) {
  assert.ok(says.some((s) => s.cue.kind === "say" && s.cue.line === line), `voice line ${line}`);
}
// 6. Jumps fire nothing (late join / skip / scrub).
assert.deepEqual(cuesBetween(tl, 0, 20 * 60_000, total), []);
assert.deepEqual(cuesBetween(tl, 1000, 1000, total), []);

console.log(`cue planner: ${beeps.length} beeps, ${of("chime").length} chimes, ${of("low").length} low tones, ${says.length} voice lines — all rules hold`);
