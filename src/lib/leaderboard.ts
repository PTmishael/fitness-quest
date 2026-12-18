import type { PowerUp, SessionMode } from "./types";

/**
 * Leaderboard + challenge rules shared by the Demo store and the UI. The SQL
 * views in 0004/0007 are the authoritative twin in Supabase mode.
 * Public fields only: name, avatar colour, XP, sessions, streak, badges, verified.
 */
export type BoardTab = "week" | "all" | "friends";
export const BOARD_TABS: BoardTab[] = ["week", "all", "friends"];
export const TOP_N = 10;

export interface BoardRow {
  rank: number;
  userId: string;
  displayName: string;
  avatarHue: number;
  xp: number;
  sessions: number;
  streak: number;
  badges: number;
  verified: boolean;
  /** This Week tab only: progress toward the weekly challenge (0..target). */
  challenge?: number;
}

export interface BoardView {
  tab: BoardTab;
  /** Top N. */
  rows: BoardRow[];
  /** Your row, pinned under the list when you're outside the top N. */
  pinned: BoardRow | null;
  /** Why you are not on this board (null = you are, or have no XP yet). Public boards skip private and friends-only profiles. */
  hiddenBecause: "private" | "friends" | "left" | null;
  total: number;
}

export type ChallengeKind = "sessions" | "minutes" | "xp";
export interface WeeklyChallenge {
  kind: ChallengeKind;
  target: number;
  weekStart: string;
  progress: number;
  /** Aggregate counts only — never other people's numbers. */
  reached: number;
  active: number;
}

export interface HistoryItem {
  sessionId: string;
  workoutTitle: string;
  mode: SessionMode;
  finishedAt: number;
  xp: number;
  completedPct: number;
  verified: boolean;
  powerUp: PowerUp | null;
}

export interface FriendEntry { userId: string; displayName: string; avatarHue: number; status: "friend" | "incoming" | "outgoing" }
export interface FriendsView { code: string; entries: FriendEntry[] }
export type AddFriendResult = "requested" | "accepted" | "already" | "not_found" | "self";

/** SQL rank(): XP desc, then sessions desc, then whoever reached their total first. */
export function rankRows<T extends Omit<BoardRow, "rank"> & { lastAt: number | null }>(rows: T[]): (BoardRow & { lastAt: number | null })[] {
  const key = (r: T) => [-r.xp, -r.sessions, r.lastAt ?? Number.MAX_SAFE_INTEGER];
  const sorted = [...rows].sort((a, b) => {
    const ka = key(a), kb = key(b);
    for (let i = 0; i < 3; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  });
  let rank = 0;
  return sorted.map((r, i) => {
    const prev = sorted[i - 1];
    if (!prev || key(prev).some((v, j) => v !== key(r)[j])) rank = i + 1;
    return { ...r, rank };
  });
}

/** Top N, plus your own row pinned below when you're outside it. */
export function topWithPinned(rows: BoardRow[], meId: string | null, n = TOP_N): Pick<BoardView, "rows" | "pinned" | "total"> {
  const top = rows.slice(0, n);
  const mine = meId ? rows.find((r) => r.userId === meId) ?? null : null;
  return { rows: top, pinned: mine && !top.some((r) => r.userId === meId) ? mine : null, total: rows.length };
}

/** Mirrors ensure_weekly_challenge(): rotates by ISO week number. */
export function challengeFor(weekStart: string): { kind: ChallengeKind; target: number } {
  const i = isoWeekNumber(weekStart) % 3;
  return { kind: (["sessions", "minutes", "xp"] as const)[i], target: [3, 120, 2500][i] };
}

export function isoWeekNumber(date: string): number {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); // Thursday decides the ISO year
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d.getTime() - yearStart) / 864e5 + 1) / 7);
}

/** "A1B2C3D4" → "A1B2-C3D4" for reading aloud / typing. */
export const formatFriendCode = (c: string) => (c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c);
