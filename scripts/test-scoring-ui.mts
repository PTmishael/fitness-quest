/** Unit tests for power-up timing and the coach report: run with `npm run test:unit`. */
import assert from "node:assert/strict";
import { blockEndMs, blockStartMs, extraRestSteps, offerFor, pickIsValid } from "../src/lib/powerups";
import { summarizeReport, type ClassReportData, type ReportPerson } from "../src/lib/report";
import { levelFor, scoreRun } from "../src/lib/scoring";
import { buildTimeline, timelineTotalMs } from "../src/lib/timeline";
import { seedWorkout } from "../src/lib/seed";

const tl = buildTimeline(seedWorkout());
const total = timelineTotalMs(tl);
const blocks = [...new Set(tl.map((x) => x.blockIndex))];
const last = blocks[blocks.length - 1];

// ── Power-up window: last 30 s of every block except the last, never elsewhere ──
let offers = 0;
for (let pos = 0; pos < total; pos += 1000) {
  const o = offerFor(tl, pos);
  const cur = tl.find((x) => pos >= x.startMs && pos < x.startMs + x.durationS * 1000)!.blockIndex;
  const left = blockEndMs(tl, cur)! - pos;
  if (cur === last || left > 30_000) assert.equal(o, null, `no offer at ${pos}`);
  else { assert.equal(o, cur + 1, `offer for next block at ${pos}`); offers++; }
}
assert.equal(offers, (blocks.length - 1) * 30, "30 one-second ticks per block boundary");

// ── Server acceptance: in window, or ≤ 5 s late; nothing else ──
const b1 = blockStartMs(tl, 1)!;
assert.ok(pickIsValid(tl, b1 - 10_000, 1), "in window");
assert.ok(pickIsValid(tl, b1 + 4_000, 1), "late grace");
assert.ok(!pickIsValid(tl, b1 + 6_000, 1), "too late");
assert.ok(!pickIsValid(tl, b1 - 40_000, 1), "too early");
assert.ok(!pickIsValid(tl, b1 - 10_000, 2), "wrong block");

// ── +30 s rest skips exactly the work steps starting in the first 30 s, and they earn nothing ──
const rest = extraRestSteps(tl, 1);
assert.ok(rest.length >= 1 && rest.every((i) => tl[i].blockIndex === 1 && tl[i].type !== "rest" && tl[i].startMs < b1 + 30_000));
const base = { timeline: tl, joinedOffsetMs: 0, positionMs: total, powerUp: null, powerUpBlock: null };
const full = scoreRun({ ...base, skipped: new Set() });
const rested = scoreRun({ ...base, skipped: new Set(rest), powerUp: "extra_rest", powerUpBlock: 1 });
assert.ok(rested.stepXp < full.stepXp, "extra rest costs the skipped steps' XP");
assert.equal(rested.blocksCompleted, full.blocksCompleted - 1, "block with a rested step isn't a full completion");
const dbl = scoreRun({ ...base, skipped: new Set(), powerUp: "double_xp", powerUpBlock: 1 });
assert.ok(dbl.powerUpXp > 0 && dbl.stepXp === full.stepXp, "double XP is a separate, visible bonus");

// ── Levels ──
assert.deepEqual(levelFor(0), { level: 1, into: 0, toNext: 1000, pct: 0 });
assert.equal(levelFor(2350).level, 3);
assert.equal(levelFor(2350).toNext, 650);

// ── Report: completion, drop-off block, retention, top scores ──
const person = (o: Partial<ReportPerson>): ReportPerson => ({
  userId: Math.random().toString(36), name: "A", hue: 0, joinedOffsetMs: 0, leftAtMs: total, completedPct: 100,
  xp: 500, verified: true, flags: [], powerUp: null, effort: null, ...o,
});
const b3 = blockStartMs(tl, 3)!;
const r: ClassReportData = {
  sessionId: "s", workoutTitle: "W", status: "ended", startedAt: 0, endedAt: 1, classEndMs: total, totalMs: total, timeline: tl,
  people: [
    person({ name: "Full", xp: 900, effort: 4 }),
    person({ name: "Left in block 3", leftAtMs: b3 + 60_000, completedPct: 40, xp: 400, effort: 2 }),
    person({ name: "Also block 3", leftAtMs: b3 + 90_000, completedPct: 45, xp: 420 }),
    person({ name: "Late", joinedOffsetMs: blockStartMs(tl, 2)! + 5_000, completedPct: 50, xp: 300 }),
    person({ name: "Cheat", xp: 5000, verified: false, flags: ["rep_sanity"] }),
  ],
};
const s = summarizeReport(r);
assert.equal(s.joined, 5);
assert.equal(s.stayed, 3);
assert.equal(s.dropOff?.blockTitle, tl.find((x) => x.blockIndex === 3)!.blockTitle);
assert.equal(s.dropOff?.count, 2);
assert.equal(s.avgEffort, 3);
assert.equal(s.rated, 2);
assert.equal(s.retention[0].present, 4, "late joiner not counted at the start");
assert.equal(s.retention.find((x) => x.blockIndex === 4)!.present, 3, "two left during block 3");
assert.deepEqual(s.top.map((p) => p.name), ["Full", "Also block 3", "Left in block 3"], "unverified runs never top the list");
assert.equal(s.flagged, 1);

// Class ended early by the coach at 20:00: leaving then is not a drop-off.
const early = summarizeReport({ ...r, classEndMs: 1_200_000, people: [person({ leftAtMs: 1_200_000 }), person({ leftAtMs: 1_199_500 })] });
assert.equal(early.dropOff, null);
assert.equal(early.stayed, 2);

console.log(`power-ups + report: ${offers} offer ticks, ${rest.length} step(s) rested, all rules hold`);
