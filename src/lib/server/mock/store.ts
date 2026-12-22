import "server-only";
import { randomUUID, scryptSync, timingSafeEqual, randomBytes } from "node:crypto";
import {
  SEED_ATHLETES, SEED_COACH, SEED_COACH_EMAIL, SEED_COACH_PASSWORD, SEED_JOIN_CODE, SEED_SESSION_ID,
  seedHistory, seedWorkout,
} from "@/lib/seed";
import { buildTimeline, timelineTotalMs } from "@/lib/timeline";
import { FINISH_GRACE_MS } from "@/lib/scoring";
import type { PowerUp, Profile, SessionMode, SessionStatus, TimelineItem, Workout } from "@/lib/types";

/**
 * Demo-mode database. Lives in the Next.js server process (not the browser),
 * so two browser windows share it — which is what makes "join from a second
 * window" work without Supabase. Shapes mirror the SQL tables.
 */
export interface MockSession {
  id: string; workoutId: string; hostId: string; mode: SessionMode; joinCode: string | null;
  status: SessionStatus; timeline: TimelineItem[]; totalMs: number;
  clockAnchorAt: number | null; clockOffsetMs: number; clockRunning: boolean;
  startedAt: number | null; endedAt: number | null; createdAt: number;
  /** Text chat on (D-77). Undefined = on. */
  chatEnabled?: boolean;
}
export interface MockParticipant {
  sessionId: string; userId: string; joinedAt: number; joinedOffsetMs: number; finishedAt: number | null;
  completedPct: number | null; effortRating: number | null; powerUp: PowerUp | null; powerUpBlock: number | null;
  xpAwarded: number | null; verified: boolean | null; flags: string[];
  /** Muted by the coach in the class chat. */
  chatMuted?: boolean;
}
export interface MockEvent { sessionId: string; userId: string | null; type: string; stepIndex: number | null; payload: Record<string, unknown>; at: number }
export interface MockLedger { userId: string; sessionId: string | null; amount: number; reason: string; verified: boolean; detail: Record<string, unknown>; at: number }

export interface MockMessage { id: number; sessionId: string; userId: string; kind: "text" | "reaction"; body: string; at: number }

export interface MockDb {
  profiles: Map<string, Profile>;
  credentials: Map<string, { userId: string; salt: string; hash: string }>;
  workouts: Map<string, Workout>;
  sessions: Map<string, MockSession>;
  participants: MockParticipant[];
  events: MockEvent[];
  ledger: MockLedger[];
  streaks: Map<string, { currentDays: number; longestDays: number; lastActiveDate: string | null; repairUsedWeek: string | null }>;
  userBadges: { userId: string; code: string; at: number; sessionId: string | null }[];
  friendships: { userId: string; friendId: string; accepted: boolean }[];
  messages: MockMessage[];
  nextMessageId: number;
}

export function hashPassword(pw: string) {
  const salt = randomBytes(16).toString("hex");
  return { salt, hash: scryptSync(pw, salt, 32).toString("hex") };
}
export function checkPassword(pw: string, salt: string, hash: string) {
  const a = scryptSync(pw, salt, 32);
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function createDb(): MockDb {
  const now = Date.now();
  const db: MockDb = {
    profiles: new Map(), credentials: new Map(), workouts: new Map(), sessions: new Map(),
    participants: [], events: [], ledger: [], streaks: new Map(), userBadges: [], friendships: [], messages: [], nextMessageId: 1,
  };
  db.profiles.set(SEED_COACH.id, { ...SEED_COACH });
  db.credentials.set(SEED_COACH_EMAIL, { userId: SEED_COACH.id, ...hashPassword(SEED_COACH_PASSWORD) });
  for (const a of SEED_ATHLETES) db.profiles.set(a.profile.id, { ...a.profile });
  const w = seedWorkout();
  db.workouts.set(w.id, w);

  const h = seedHistory();
  const ago = (hours: number) => now - hours * 3600_000;
  for (const r of h.runs) {
    db.sessions.set(r.sessionId, {
      id: r.sessionId, workoutId: w.id, hostId: r.userId, mode: "solo", joinCode: null, status: "ended",
      timeline: h.timeline, totalMs: h.totalMs, clockAnchorAt: null, clockOffsetMs: r.positionMs, clockRunning: false,
      startedAt: ago(r.hoursAgo + 1), endedAt: ago(r.hoursAgo), createdAt: ago(r.hoursAgo + 1),
    });
    db.participants.push({
      sessionId: r.sessionId, userId: r.userId, joinedAt: ago(r.hoursAgo + 1), joinedOffsetMs: 0, finishedAt: ago(r.hoursAgo),
      completedPct: r.completedPct, effortRating: null, powerUp: null, powerUpBlock: null, xpAwarded: r.xp,
      verified: r.verified, flags: r.flags,
    });
  }
  for (const l of h.ledger) db.ledger.push({ userId: l.userId, sessionId: l.sessionId, amount: l.amount, reason: l.reason, verified: l.verified, detail: l.detail, at: ago(l.hoursAgo) });
  for (const s of h.streaks) {
    db.streaks.set(s.userId, {
      currentDays: s.currentDays, longestDays: s.longestDays, repairUsedWeek: null,
      lastActiveDate: s.lastActiveDaysAgo === null ? null : new Date(now - s.lastActiveDaysAgo * 864e5).toISOString().slice(0, 10),
    });
  }
  for (const b of h.badges) db.userBadges.push({ userId: b.userId, code: b.code, at: ago(b.hoursAgo), sessionId: null });
  const fr = SEED_ATHLETES.filter((a) => a.friendsWithDemo).map((a) => a.profile.id);
  if (fr.length === 2) db.friendships.push({ userId: fr[0], friendId: fr[1], accepted: true });

  // One active class in the lobby with a known code.
  const tl = buildTimeline(w);
  db.sessions.set(SEED_SESSION_ID, {
    id: SEED_SESSION_ID, workoutId: w.id, hostId: SEED_COACH.id, mode: "class", joinCode: SEED_JOIN_CODE,
    status: "lobby", timeline: tl, totalMs: timelineTotalMs(tl), clockAnchorAt: null, clockOffsetMs: 0,
    clockRunning: false, startedAt: null, endedAt: null, createdAt: now,
  });
  return db;
}

// Survive Next.js dev hot reloads: keep the store on globalThis.
const g = globalThis as unknown as { __fqMockDb?: MockDb };
export function db(): MockDb {
  if (!g.__fqMockDb) g.__fqMockDb = createDb();
  return g.__fqMockDb;
}

export const newId = () => randomUUID();

/** Mirrors session_position_ms() in SQL. */
export function positionMs(s: MockSession, now = Date.now()) {
  const live = s.clockRunning && s.clockAnchorAt !== null ? now - s.clockAnchorAt : 0;
  return Math.min(s.totalMs, s.clockOffsetMs + live);
}

/** Where a run that finishes now ends: snaps to the total at the natural finish (FINISH_GRACE_MS). */
export function finishPositionMs(s: MockSession, now = Date.now()) {
  const pos = positionMs(s, now);
  return s.clockRunning && s.totalMs - pos <= FINISH_GRACE_MS ? s.totalMs : pos;
}
