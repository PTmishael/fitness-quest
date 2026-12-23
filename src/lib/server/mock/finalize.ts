import "server-only";
import { levelStates } from "@/lib/levels";
import { nextStreak, repsAreImplausible, scoreRun, streakBonus, isoWeekStart } from "@/lib/scoring";
import type { RunResult } from "@/lib/types";
import { db, finishPositionMs } from "./store";
import { LEADERBOARD_TOPIC, publish, sessionTopic } from "./bus";

/** Demo-mode twin of finalize_participant() in 0003_trusted_functions.sql. Server-side only. */
export function finalize(sessionId: string, userId: string): RunResult & { alreadyFinished?: boolean } {
  const d = db();
  const s = d.sessions.get(sessionId);
  const p = d.participants.find((x) => x.sessionId === sessionId && x.userId === userId);
  if (!s || !p) throw new Error("not a participant");
  if (p.finishedAt) return { ...(runResult(sessionId, userId) as RunResult), alreadyFinished: true };

  const now = Date.now();
  const flags: string[] = [];
  let verified = true;
  const w = d.workouts.get(s.workoutId);
  if (!w || (w.status !== "published" && w.status !== "archived")) { flags.push("unpublished_workout"); verified = false; }

  const pos = finishPositionMs(s, now);
  const skipped = new Set(
    d.events.filter((e) => e.sessionId === sessionId && (e.type === "skip_step" || e.type === "skip_block") && (e.userId === null || e.userId === userId))
      .map((e) => e.stepIndex as number),
  );
  const sc = scoreRun({ timeline: s.timeline, joinedOffsetMs: p.joinedOffsetMs, positionMs: pos, skipped, powerUp: p.powerUp, powerUpBlock: p.powerUpBlock });

  if (sc.completedSeconds > (now - p.joinedAt) / 1000 + 5) { flags.push("implausible_duration"); verified = false; }
  const repsBad = d.events.some((e) => e.sessionId === sessionId && e.userId === userId && e.type === "rep_count" &&
    s.timeline[e.stepIndex ?? -1] && repsAreImplausible(Number(e.payload.reps), s.timeline[e.stepIndex as number]));
  if (repsBad) { flags.push("rep_sanity"); verified = false; }
  // No parallel runs: verified runs overlapping this one can't together credit more
  // work than the wall-clock span they cover (mirrors 0009_hardening.sql).
  const others = d.participants.filter((o) => o.userId === userId && o.sessionId !== sessionId && o.verified && o.finishedAt && o.finishedAt > p.joinedAt);
  if (others.length) {
    const otherSecs = others.reduce((sum, o) => sum + d.ledger.filter((l) => l.sessionId === o.sessionId && l.userId === userId && l.reason === "step")
      .reduce((a, l) => a + Number(l.detail.seconds ?? 0), 0), 0);
    const start = Math.min(p.joinedAt, ...others.map((o) => o.joinedAt));
    if (otherSecs > 0 && sc.completedSeconds + otherSecs > (now - start) / 1000 + 5) { flags.push("overlapping_runs"); verified = false; }
  }

  const today = new Date(now).toISOString().slice(0, 10);
  const st = d.streaks.get(userId) ?? { currentDays: 0, longestDays: 0, lastActiveDate: null, repairUsedWeek: null };
  let streak = st.currentDays, sb = 0;
  if (sc.blocksCompleted > 0) {
    const nx = nextStreak(st, today);
    streak = nx.currentDays;
    if (nx.newDay) sb = streakBonus(streak);
    d.streaks.set(userId, { currentDays: streak, longestDays: Math.max(st.longestDays, streak), lastActiveDate: today, repairUsedWeek: nx.repairUsedWeek });
  }

  const add = (amount: number, reason: string, detail: Record<string, unknown>) =>
    amount > 0 && d.ledger.push({ userId, sessionId, amount, reason, verified, detail, at: now });
  add(sc.stepXp, "step", { seconds: sc.completedSeconds });
  add(sc.blockBonus, "block_bonus", { blocks: sc.blocksCompleted });
  add(sb, "streak_bonus", { days: streak });
  add(sc.powerUpXp, "power_up", { power: p.powerUp });

  const xp = sc.stepXp + sc.blockBonus + sb + sc.powerUpXp;
  Object.assign(p, { finishedAt: now, completedPct: sc.completedPct, verified, flags, xpAwarded: xp });
  d.events.push({ sessionId, userId, type: "end", stepIndex: null, payload: { positionMs: pos }, at: now });

  const week = Date.parse(isoWeekStart(today) + "T00:00:00Z");
  const newBadges: string[] = [];
  const award = (code: string, ok: boolean) => {
    if (!ok || d.userBadges.some((b) => b.userId === userId && b.code === code)) return;
    d.userBadges.push({ userId, code, at: now, sessionId });
    newBadges.push(code);
  };
  award("first_session", sc.completedSeconds > 0);
  award("streak_3", streak >= 3);
  award("streak_7", streak >= 7);
  award("full_50", sc.completedPct >= 100 && s.totalMs >= 47 * 60_000);
  award("boss_slayer", sc.finisherCompleted);
  award("consistent", d.participants.filter((x) => x.userId === userId && (x.finishedAt ?? 0) >= week && (x.completedPct ?? 0) > 0).length >= 5);

  publish(sessionTopic(sessionId));
  publish(LEADERBOARD_TOPIC);
  return {
    xp, stepXp: sc.stepXp, blockBonus: sc.blockBonus, streakBonus: sb, powerUpXp: sc.powerUpXp,
    blocksCompleted: sc.blocksCompleted, completedSeconds: sc.completedSeconds, completedPct: sc.completedPct,
    streak, verified, flags, newBadges,
    totalXp: totalXpOf(userId), effort: p.effortRating, powerUp: p.powerUp,
    levels: levelStates(s.timeline, { joinedOffsetMs: p.joinedOffsetMs, positionMs: pos, skipped, ended: true }),
  };
}

/** Rebuild a finished run's result from the stored rows (summary page reloads). */
export function runResult(sessionId: string, userId: string): RunResult | null {
  const d = db();
  const p = d.participants.find((x) => x.sessionId === sessionId && x.userId === userId);
  if (!p?.finishedAt) return null;
  const rows = d.ledger.filter((l) => l.sessionId === sessionId && l.userId === userId);
  const sum = (r: string) => rows.filter((l) => l.reason === r).reduce((a, l) => a + l.amount, 0);
  const s = d.sessions.get(sessionId)!;
  const skipped = new Set(d.events.filter((e) => e.sessionId === sessionId && e.type.startsWith("skip") && (e.userId === null || e.userId === userId)).map((e) => e.stepIndex as number));
  const end = d.events.find((e) => e.sessionId === sessionId && e.userId === userId && e.type === "end");
  const sc = scoreRun({ timeline: s.timeline, joinedOffsetMs: p.joinedOffsetMs, positionMs: Number(end?.payload.positionMs ?? 0), skipped, powerUp: p.powerUp, powerUpBlock: p.powerUpBlock });
  return {
    xp: p.xpAwarded ?? 0, stepXp: sum("step"), blockBonus: sum("block_bonus"), streakBonus: sum("streak_bonus"), powerUpXp: sum("power_up"),
    blocksCompleted: sc.blocksCompleted, completedSeconds: sc.completedSeconds, completedPct: p.completedPct ?? 0,
    streak: d.streaks.get(userId)?.currentDays ?? 0, verified: p.verified ?? true, flags: p.flags,
    newBadges: d.userBadges.filter((b) => b.userId === userId && b.sessionId === sessionId).map((b) => b.code),
    totalXp: totalXpOf(userId), effort: p.effortRating, powerUp: p.powerUp,
    levels: levelStates(s.timeline, { joinedOffsetMs: p.joinedOffsetMs, positionMs: Number(end?.payload.positionMs ?? 0), skipped, ended: true }),
  };
}

/** Lifetime XP (all of your own ledger rows; levels are personal, so unverified XP counts here). */
export function totalXpOf(userId: string) {
  return db().ledger.filter((l) => l.userId === userId).reduce((a, l) => a + l.amount, 0);
}
