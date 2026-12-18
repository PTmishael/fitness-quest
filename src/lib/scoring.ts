import type { PowerUp, TimelineItem } from "./types";

/**
 * XP rules — must stay identical to finalize_participant() in
 * supabase/migrations/0003_trusted_functions.sql. In Supabase mode the SQL
 * function is authoritative; in demo mode this runs inside the Next.js server
 * (route handlers), never in the browser.
 */
export const INTENSITY_MULTIPLIER = { easy: 1.0, medium: 1.3, hard: 1.6 } as const;
export const BLOCK_BONUS = 50;
export const STREAK_BONUS_PER_DAY = 10;
export const STREAK_BONUS_CAP = 100;
export const TEAM_BOOST_XP = 25;
export const XP_PER_LEVEL = 1000;
/** Rep sanity: more than this many reps per second of step time is flagged. */
export const MAX_REPS_PER_SECOND = 2;
export const MAX_REPS_TARGET_FACTOR = 3;
/**
 * A finish within this much of the total, while the clock runs, counts as the
 * natural finish (device clock estimates can be a few ms ahead of the server).
 * Mirrors session_finish_position_ms() in 0008_finish_grace.sql.
 */
export const FINISH_GRACE_MS = 1500;

export interface RunInput {
  timeline: TimelineItem[];
  joinedOffsetMs: number;
  positionMs: number;               // server clock position at finish
  skipped: Set<number>;             // timeline indexes skipped (host-wide or own)
  powerUp: PowerUp | null;
  powerUpBlock: number | null;
}

export interface RunScore {
  stepXp: number;
  blockBonus: number;
  powerUpXp: number;
  completedSeconds: number;
  workSecondsTotal: number;
  completedPct: number;
  blocksCompleted: number;
  finisherCompleted: boolean;
  blockKindsCompleted: string[];
}

export function isCredited(item: TimelineItem, r: Pick<RunInput, "joinedOffsetMs" | "positionMs" | "skipped">) {
  return (
    item.type !== "rest" &&
    item.startMs >= r.joinedOffsetMs &&
    item.startMs + item.durationS * 1000 <= r.positionMs &&
    !r.skipped.has(item.index)
  );
}

export function scoreRun(r: RunInput): RunScore {
  const byBlock = new Map<number, TimelineItem[]>();
  for (const it of r.timeline) {
    const arr = byBlock.get(it.blockIndex) ?? [];
    arr.push(it);
    byBlock.set(it.blockIndex, arr);
  }
  let stepXpRaw = 0, completedSeconds = 0, workSecondsTotal = 0, blocksCompleted = 0, powerUpXp = 0;
  let finisherCompleted = false;
  const blockKindsCompleted: string[] = [];
  for (const [bi, items] of [...byBlock.entries()].sort((a, b) => a[0] - b[0])) {
    let inBlock = 0, complete = true, hasWork = false;
    for (const it of items) {
      if (it.type === "rest") continue;
      hasWork = true;
      workSecondsTotal += it.durationS;
      if (isCredited(it, r)) {
        inBlock += it.durationS * INTENSITY_MULTIPLIER[it.intensity];
        completedSeconds += it.durationS;
      } else complete = false;
    }
    if (hasWork && complete) {
      blocksCompleted++;
      blockKindsCompleted.push(items[0].blockKind);
      if (items[0].blockKind === "finisher") finisherCompleted = true;
    }
    stepXpRaw += inBlock;
    if (r.powerUp === "double_xp" && r.powerUpBlock === bi) powerUpXp += Math.round(inBlock);
  }
  // Bonuses are capped at credited work seconds (0009_hardening.sql), so stacking
  // tiny blocks or tiny sessions earns no more than ordinary training.
  if (r.powerUp === "team_boost") powerUpXp += Math.min(TEAM_BOOST_XP, completedSeconds);
  return {
    stepXp: Math.round(stepXpRaw),
    blockBonus: Math.min(BLOCK_BONUS * blocksCompleted, completedSeconds),
    powerUpXp,
    completedSeconds,
    workSecondsTotal,
    completedPct: workSecondsTotal ? Math.round((10000 * completedSeconds) / workSecondsTotal) / 100 : 0,
    blocksCompleted,
    finisherCompleted,
    blockKindsCompleted,
  };
}

export function streakBonus(streakDays: number) {
  return Math.min(STREAK_BONUS_PER_DAY * streakDays, STREAK_BONUS_CAP);
}

/** Streak update with a weekly repair token (one missed day per ISO week is forgiven). */
export function nextStreak(
  s: { currentDays: number; lastActiveDate: string | null; repairUsedWeek: string | null },
  today: string,
): { currentDays: number; repairUsedWeek: string | null; newDay: boolean } {
  const day = (d: string) => Math.round(Date.parse(d + "T00:00:00Z") / 86400000);
  const week = isoWeekStart(today);
  if (s.lastActiveDate === today) return { currentDays: s.currentDays, repairUsedWeek: s.repairUsedWeek, newDay: false };
  if (s.lastActiveDate && day(today) - day(s.lastActiveDate) === 1)
    return { currentDays: s.currentDays + 1, repairUsedWeek: s.repairUsedWeek, newDay: true };
  if (s.lastActiveDate && day(today) - day(s.lastActiveDate) === 2 && s.repairUsedWeek !== week)
    return { currentDays: s.currentDays + 1, repairUsedWeek: week, newDay: true };
  return { currentDays: 1, repairUsedWeek: s.repairUsedWeek, newDay: true };
}

/** Monday (UTC) of the ISO week containing the yyyy-mm-dd date. */
export function isoWeekStart(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export function levelFor(xp: number) {
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const into = xp % XP_PER_LEVEL;
  return { level, into, toNext: XP_PER_LEVEL - into, pct: into / XP_PER_LEVEL };
}

export function repsAreImplausible(reps: number, item: TimelineItem) {
  return reps > MAX_REPS_PER_SECOND * item.durationS || reps > MAX_REPS_TARGET_FACTOR * (item.targetReps ?? 1000);
}
