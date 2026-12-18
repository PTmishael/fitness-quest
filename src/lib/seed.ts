import { instantiateTemplate } from "./template";
import { buildTimeline, timelineTotalMs } from "./timeline";
import { nextStreak, scoreRun, streakBonus } from "./scoring";
import type { Profile, Workout } from "./types";

/**
 * Seed dataset, shared by the demo-mode in-memory store and
 * scripts/gen-seed.mts (which emits supabase/seed.sql). Times are expressed as
 * "hours ago" so the data is always fresh relative to when it is loaded.
 */
export const SEED_COACH_ID = "00000000-0000-4000-8000-000000000001";
export const SEED_WORKOUT_ID = "00000000-0000-4000-8000-0000000000a1";
export const SEED_SESSION_ID = "00000000-0000-4000-8000-0000000000c1";
export const SEED_JOIN_CODE = "246810";
export const SEED_COACH_EMAIL = "coach@demo.fitnessquest.app";
export const SEED_COACH_PASSWORD = "fitnessquest";

let n = 0;
const seedId = (prefix: string) => () =>
  `00000000-0000-4000-8000-${prefix}${String(++n).padStart(12 - prefix.length, "0")}`;

export function seedWorkout(): Workout {
  n = 0;
  const t = instantiateTemplate("en", seedId("b"));
  return {
    id: SEED_WORKOUT_ID, ownerId: SEED_COACH_ID, title: t.title, description: t.description,
    targetSeconds: 3000, status: "published", publishedAt: new Date(Date.now() - 20 * 864e5).toISOString(),
    updatedAt: new Date(Date.now() - 20 * 864e5).toISOString(), blocks: t.blocks,
  };
}

const base = (p: Partial<Profile> & Pick<Profile, "id" | "displayName" | "avatarHue">): Profile => ({
  role: "athlete", realName: null, showRealName: false, visibility: "public", onLeaderboard: true,
  locale: "en", isGuest: false, readinessConfirmedAt: new Date(0).toISOString(), ...p,
});

export const SEED_COACH: Profile = base({
  id: SEED_COACH_ID, role: "trainer", displayName: "Coach Sam", avatarHue: 150,
});

/** pct = fraction of the 50:00 clock reached; flagged = rep sanity tripped. */
interface SeedRun { daysAgo: number; pct: number; flagged?: boolean }
export const SEED_ATHLETES: { profile: Profile; runs: SeedRun[]; friendsWithDemo?: boolean }[] = [
  { profile: base({ id: "00000000-0000-4000-8000-000000000101", displayName: "Swift Falcon", avatarHue: 20 }),
    runs: [13, 12, 11, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((d) => ({ daysAgo: d, pct: 1 })), friendsWithDemo: true },
  { profile: base({ id: "00000000-0000-4000-8000-000000000102", displayName: "Quiet Tiger", avatarHue: 45 }),
    runs: [10, 8, 6, 4, 2, 0].map((d) => ({ daysAgo: d, pct: d % 4 === 0 ? 1 : 0.8 })) },
  { profile: base({ id: "00000000-0000-4000-8000-000000000103", displayName: "Bold Comet", avatarHue: 210 }),
    runs: [{ daysAgo: 20, pct: 1 }, { daysAgo: 15, pct: 1 }, { daysAgo: 3, pct: 0.9 }, { daysAgo: 2, pct: 1 }, { daysAgo: 1, pct: 0.7 }],
    friendsWithDemo: true },
  { profile: base({ id: "00000000-0000-4000-8000-000000000104", displayName: "Iron Lynx", avatarHue: 280 }),
    runs: [5, 3, 1].map((d) => ({ daysAgo: d, pct: 0.6 })) },
  { profile: base({ id: "00000000-0000-4000-8000-000000000105", displayName: "Nova Fox", avatarHue: 330,
      realName: "Noor F.", showRealName: true }),
    runs: [{ daysAgo: 6, pct: 1 }, { daysAgo: 1, pct: 0.85 }] },
  { profile: base({ id: "00000000-0000-4000-8000-000000000106", displayName: "Calm Orca", avatarHue: 190 }),
    runs: [{ daysAgo: 4, pct: 0.5, flagged: true }, { daysAgo: 2, pct: 0.4 }] },
];

export interface SeedLedgerRow { userId: string; sessionId: string; hoursAgo: number; amount: number;
  reason: "step" | "block_bonus" | "streak_bonus"; verified: boolean; detail: Record<string, number> }
export interface SeedRunRow { sessionId: string; userId: string; hoursAgo: number; completedPct: number;
  xp: number; verified: boolean; flags: string[]; positionMs: number }

/** Replays every seed run through the real scoring rules so seed XP is exactly what the server would award. */
export function seedHistory() {
  const timeline = buildTimeline(seedWorkout());
  const total = timelineTotalMs(timeline);
  const ledger: SeedLedgerRow[] = [];
  const runs: SeedRunRow[] = [];
  const streaks: { userId: string; currentDays: number; longestDays: number; lastActiveDaysAgo: number | null }[] = [];
  const badges: { userId: string; code: string; hoursAgo: number }[] = [];
  let sn = 0;
  const now = new Date();
  const dateDaysAgo = (d: number) => new Date(now.getTime() - d * 864e5).toISOString().slice(0, 10);

  for (const a of SEED_ATHLETES) {
    let st = { currentDays: 0, lastActiveDate: null as string | null, repairUsedWeek: null as string | null };
    let longest = 0, lastDaysAgo: number | null = null;
    const got = new Set<string>();
    const award = (code: string, h: number) => { if (!got.has(code)) { got.add(code); badges.push({ userId: a.profile.id, code, hoursAgo: h }); } };
    for (const r of [...a.runs].sort((x, y) => y.daysAgo - x.daysAgo)) {
      const sessionId = `00000000-0000-4000-8000-d${String(++sn).padStart(11, "0")}`;
      const hoursAgo = r.daysAgo * 24 + 2;
      const positionMs = Math.round(total * r.pct);
      const sc = scoreRun({ timeline, joinedOffsetMs: 0, positionMs, skipped: new Set(), powerUp: null, powerUpBlock: null });
      const verified = !r.flagged;
      let sb = 0;
      if (sc.blocksCompleted > 0) {
        const nx = nextStreak(st, dateDaysAgo(r.daysAgo));
        if (nx.newDay) sb = streakBonus(nx.currentDays);
        st = { currentDays: nx.currentDays, lastActiveDate: dateDaysAgo(r.daysAgo), repairUsedWeek: nx.repairUsedWeek };
        longest = Math.max(longest, st.currentDays);
        lastDaysAgo = r.daysAgo;
      }
      const flags = r.flagged ? ["rep_sanity"] : [];
      ledger.push({ userId: a.profile.id, sessionId, hoursAgo, amount: sc.stepXp, reason: "step", verified, detail: { seconds: sc.completedSeconds } });
      if (sc.blockBonus) ledger.push({ userId: a.profile.id, sessionId, hoursAgo, amount: sc.blockBonus, reason: "block_bonus", verified, detail: { blocks: sc.blocksCompleted } });
      if (sb) ledger.push({ userId: a.profile.id, sessionId, hoursAgo, amount: sb, reason: "streak_bonus", verified, detail: { days: st.currentDays } });
      runs.push({ sessionId, userId: a.profile.id, hoursAgo, completedPct: sc.completedPct, xp: sc.stepXp + sc.blockBonus + sb, verified, flags, positionMs });
      award("first_session", hoursAgo);
      if (st.currentDays >= 3) award("streak_3", hoursAgo);
      if (st.currentDays >= 7) award("streak_7", hoursAgo);
      if (sc.completedPct >= 100) award("full_50", hoursAgo);
      if (sc.finisherCompleted) award("boss_slayer", hoursAgo);
    }
    // "Current" streak decays if the last active day is > 2 days ago (with repair) — mirror the read side.
    const current = lastDaysAgo !== null && lastDaysAgo <= 2 ? st.currentDays : 0;
    streaks.push({ userId: a.profile.id, currentDays: current, longestDays: longest, lastActiveDaysAgo: lastDaysAgo });
  }
  return { timeline, totalMs: total, ledger, runs, streaks, badges };
}

export const BADGES = [
  { code: "first_session", icon: "🎯", sort: 1 },
  { code: "streak_3", icon: "🔥", sort: 2 },
  { code: "streak_7", icon: "🌋", sort: 3 },
  { code: "full_50", icon: "💯", sort: 4 },
  { code: "boss_slayer", icon: "👑", sort: 5 },
  { code: "consistent", icon: "📅", sort: 6 },
] as const;
