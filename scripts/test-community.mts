/** Unit tests for leaderboard ranking, pinning and the challenge rotation: `npm run test:unit`. */
import assert from "node:assert/strict";
import { challengeFor, isoWeekNumber, rankRows, topWithPinned, formatFriendCode, type BoardRow } from "../src/lib/leaderboard";

const row = (userId: string, xp: number, sessions: number, lastAt: number | null) =>
  ({ userId, displayName: userId, avatarHue: 0, xp, sessions, streak: 0, badges: 0, verified: true, lastAt });

// Rank by XP, then sessions, then whoever reached the total first; full ties share a rank (SQL rank()).
const r = rankRows([row("c", 500, 2, 30), row("a", 900, 1, 50), row("b", 500, 3, 40), row("d", 500, 2, 10), row("e", 500, 2, 10), row("f", 0, 0, null)]);
assert.deepEqual(r.map((x) => `${x.userId}${x.rank}`), ["a1", "b2", "d3", "e3", "c5", "f6"]);

// Own row pinned only when outside the top N.
const rows: BoardRow[] = Array.from({ length: 14 }, (_, i) => ({ ...row(`u${i}`, 1000 - i, 0, null), rank: i + 1 }));
let v = topWithPinned(rows, "u12", 10);
assert.equal(v.rows.length, 10);
assert.equal(v.pinned?.userId, "u12");
assert.equal(v.pinned?.rank, 13);
assert.equal(v.total, 14);
v = topWithPinned(rows, "u3", 10);
assert.equal(v.pinned, null, "in the top N → not pinned twice");
v = topWithPinned(rows, "nobody", 10);
assert.equal(v.pinned, null, "not on the board → nothing pinned");

// Challenge rotation matches ensure_weekly_challenge(): ISO week % 3 → sessions / minutes / xp.
assert.equal(isoWeekNumber("2026-12-14"), 51);
assert.deepEqual(challengeFor("2026-12-14"), { kind: "sessions", target: 3 });   // 51 % 3 = 0
assert.deepEqual(challengeFor("2026-12-21"), { kind: "minutes", target: 120 });  // 52 % 3 = 1
assert.deepEqual(challengeFor("2026-12-28"), { kind: "xp", target: 2500 });      // 53 % 3 = 2

assert.equal(formatFriendCode("A1B2C3D4"), "A1B2-C3D4");
console.log("community: ranking, pinning and challenge rotation hold");
