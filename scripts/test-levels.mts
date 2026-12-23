// Level map (D-80): blocks become levels; stars follow the scoring credit rule.
import assert from "node:assert/strict";
import { buildLevels, levelStates, starsFor } from "../src/lib/levels";
import { scoreRun } from "../src/lib/scoring";
import { instantiateTemplate } from "../src/lib/template";
import { buildTimeline, timelineTotalMs } from "../src/lib/timeline";

const w = instantiateTemplate("en", () => crypto.randomUUID());
const tl = buildTimeline(w);
const total = timelineTotalMs(tl);
const levels = buildLevels(tl);
assert.equal(levels.length, w.blocks.length, "one level per block");
assert.deepEqual(levels.map((l) => l.kind), w.blocks.map((b) => b.kind));
assert.equal(levels[0].startMs, 0);
assert.equal(levels.at(-1)!.endMs, total, "levels cover the whole run");
for (let i = 1; i < levels.length; i++) assert.equal(levels[i].startMs, levels[i - 1].endMs, "no gaps");

assert.equal(starsFor(0, 100), 0); assert.equal(starsFor(10, 100), 1);
assert.equal(starsFor(70, 100), 2); assert.equal(starsFor(100, 100), 3);

// Before the start: everything locked.
const none = new Set<number>();
assert.ok(levelStates(tl, { joinedOffsetMs: 0, positionMs: -1, skipped: none }).every((l) => l.status === "locked"));

// In the middle of level 2: level 1 cleared with 3 stars, level 2 current, the rest locked.
const mid = levels[1].startMs + 1000;
const s = levelStates(tl, { joinedOffsetMs: 0, positionMs: mid, skipped: none });
assert.deepEqual(s.map((l) => l.status), ["cleared", "current", ...levels.slice(2).map(() => "locked")]);
assert.equal(s[0].stars, 3);

// Finish at the end: all cleared, and it agrees with the score's block count.
const end = levelStates(tl, { joinedOffsetMs: 0, positionMs: total, skipped: none, ended: true });
assert.ok(end.every((l) => l.status === "cleared" && l.stars === 3));
const sc = scoreRun({ timeline: tl, joinedOffsetMs: 0, positionMs: total, skipped: none, powerUp: null, powerUpBlock: null });
assert.equal(end.filter((l) => l.status === "cleared").length, sc.blocksCompleted);

// Ending early at 20 min: the level in progress is scored as played, later ones not reached.
const at20 = levelStates(tl, { joinedOffsetMs: 0, positionMs: 20 * 60_000, skipped: none, ended: true });
const cut = at20.findIndex((l) => l.status !== "cleared");
assert.equal(at20[cut].status, "partial", "level in progress → partial");
assert.ok(at20[cut].stars >= 1 && at20[cut].stars <= 2);
assert.ok(at20.slice(cut + 1).every((l) => l.status === "locked" && l.stars === 0));
const sc20 = scoreRun({ timeline: tl, joinedOffsetMs: 0, positionMs: 20 * 60_000, skipped: none, powerUp: null, powerUpBlock: null });
assert.equal(at20.filter((l) => l.status === "cleared").length, sc20.blocksCompleted, "cleared levels = completed blocks");

// Skipping one exercise drops that level below 3 stars.
const firstWork = tl.find((i) => i.blockIndex === levels[0].blockIndex && i.type !== "rest")!;
const sk = levelStates(tl, { joinedOffsetMs: 0, positionMs: total, skipped: new Set([firstWork.index]), ended: true });
assert.equal(sk[0].status, "partial"); assert.ok(sk[0].stars < 3);

// Joining late: levels before you joined are "missed", never shamed with a fake score.
const late = levelStates(tl, { joinedOffsetMs: levels[2].startMs, positionMs: total, skipped: none, ended: true });
assert.equal(late[0].status, "missed"); assert.equal(late[1].status, "missed"); assert.equal(late[2].status, "cleared");

console.log("levels: all checks passed");
