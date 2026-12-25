import "server-only";
import { cookies } from "next/headers";
import type { Backend, HostView, LobbyView } from "../backend";
import type { PowerUpResult, Profile } from "@/lib/types";
import type { ClassReportData } from "@/lib/report";
import { extraRestSteps, pickIsValid } from "@/lib/powerups";
import * as community from "./community";
import { buildTimeline, timelineTotalMs } from "@/lib/timeline";
import { checkPassword, db, hashPassword, newId, positionMs } from "./store";
import { allocateJoinCode, control, stateOf } from "./sessions";
import { LEADERBOARD_TOPIC, publish, sessionTopic } from "./bus";
import { finalize, runResult } from "./finalize";
import * as chat from "./chat";

const UID_COOKIE = "fq_demo_uid";
const cookieOpts = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 60 * 60 * 24 * 30 };

async function uid(): Promise<string | null> {
  const id = (await cookies()).get(UID_COOKIE)?.value ?? null;
  return id && db().profiles.has(id) ? id : null;
}
async function requireUid(): Promise<string> {
  const id = await uid();
  if (!id) throw new Error("not signed in");
  return id;
}
/** Owner check (stands in for RLS). */
async function ownWorkout(id: string) {
  const me = await requireUid();
  const w = db().workouts.get(id);
  if (!w || w.ownerId !== me) throw new Error("workout not found or not yours");
  return w;
}
async function setUid(id: string) {
  (await cookies()).set(UID_COOKIE, id, cookieOpts);
}

function newProfile(p: Partial<Profile> & Pick<Profile, "displayName" | "role" | "isGuest" | "locale">): Profile {
  return {
    id: newId(), realName: null, showRealName: false, avatarHue: Math.floor(Math.random() * 360),
    visibility: "public", onLeaderboard: true, readinessConfirmedAt: null, ...p,
  };
}

export function mockBackend(): Backend {
  return {
    async currentUser() {
      const id = await uid();
      return id ? { ...db().profiles.get(id)! } : null;
    },

    async signIn(email, password) {
      const c = db().credentials.get(email.trim().toLowerCase());
      if (!c || !checkPassword(password, c.salt, c.hash)) return { ok: false, error: "invalid" };
      await setUid(c.userId);
      return { ok: true };
    },

    async signUp({ email, password, displayName, role, locale }) {
      const key = email.trim().toLowerCase();
      if (password.length < 8) return { ok: false, error: "weak" };
      if (db().credentials.has(key)) return { ok: false, error: "exists" };
      // A signed-in guest upgrading keeps their id (and XP), like Supabase linkIdentity.
      const current = await uid();
      const existing = current ? db().profiles.get(current) : undefined;
      const p = existing?.isGuest
        ? { ...existing, isGuest: false, role, displayName: displayName.trim() || existing.displayName }
        : newProfile({ displayName: displayName.trim(), role, isGuest: false, locale });
      db().profiles.set(p.id, p);
      db().credentials.set(key, { userId: p.id, ...hashPassword(password) });
      await setUid(p.id);
      return { ok: true };
    },

    async signInAsGuest(displayName, locale) {
      const p = newProfile({ displayName: displayName.trim(), role: "athlete", isGuest: true, locale });
      db().profiles.set(p.id, p);
      await setUid(p.id);
      return p;
    },

    async signOut() {
      (await cookies()).delete(UID_COOKIE);
    },

    async updateProfile(patch) {
      const id = await requireUid();
      const p = { ...db().profiles.get(id)!, ...patch };
      db().profiles.set(id, p);
      publish(LEADERBOARD_TOPIC); // visibility / name / leave-leaderboard changes show live
      return p;
    },

    async deleteAccount() {
      // Same effect as the ON DELETE CASCADE chain in SQL: leaderboard rows vanish.
      const id = await requireUid();
      const d = db();
      d.profiles.delete(id);
      for (const [k, c] of d.credentials) if (c.userId === id) d.credentials.delete(k);
      d.participants = d.participants.filter((p) => p.userId !== id);
      d.ledger = d.ledger.filter((l) => l.userId !== id);
      d.events = d.events.filter((e) => e.userId !== id);
      d.userBadges = d.userBadges.filter((b) => b.userId !== id);
      d.friendships = d.friendships.filter((f) => f.userId !== id && f.friendId !== id);
      d.streaks.delete(id);
      chat.forgetUserChat(id);
      for (const [wid, w] of d.workouts) if (w.ownerId === id) d.workouts.delete(wid);
      publish(LEADERBOARD_TOPIC);
      (await cookies()).delete(UID_COOKIE);
    },

    async peekSession(code) {
      const s = [...db().sessions.values()].find((x) => x.joinCode === code && x.status !== "ended")
        ?? [...db().sessions.values()].find((x) => x.joinCode === code);
      return s ? s.status : null;
    },

    async joinSession(code) {
      const userId = await requireUid();
      const s = [...db().sessions.values()].find((x) => x.joinCode === code && x.status !== "ended");
      if (!s) return { ok: false, error: (await this.peekSession(code)) === "ended" ? "ended" : "not_found" };
      const d = db();
      if (!d.participants.some((p) => p.sessionId === s.id && p.userId === userId)) {
        d.participants.push({
          sessionId: s.id, userId, joinedAt: Date.now(), joinedOffsetMs: positionMs(s), finishedAt: null,
          completedPct: null, effortRating: null, powerUp: null, powerUpBlock: null, xpAwarded: null, verified: null, flags: [],
        });
      }
      d.events.push({ sessionId: s.id, userId, type: "join", stepIndex: null, payload: {}, at: Date.now() });
      publish(sessionTopic(s.id));
      return { ok: true, sessionId: s.id };
    },

    async getLobby(sessionId): Promise<LobbyView | null> {
      const userId = await uid();
      const d = db();
      const s = d.sessions.get(sessionId);
      if (!s || !userId) return null;
      const members = d.participants.filter((p) => p.sessionId === s.id);
      if (s.hostId !== userId && !members.some((m) => m.userId === userId)) return null;
      return {
        state: stateOf(s),
        workoutTitle: d.workouts.get(s.workoutId)?.title ?? "",
        roster: members.map((m) => {
          const p = d.profiles.get(m.userId);
          return { displayName: p?.displayName ?? "—", avatarHue: p?.avatarHue ?? 0 };
        }),
      };
    },

    async listMyWorkouts() {
      const id = await requireUid();
      return [...db().workouts.values()]
        .filter((w) => w.ownerId === id)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async getWorkout(id) {
      const me = await uid();
      const w = db().workouts.get(id);
      return w && w.ownerId === me ? structuredClone(w) : null;
    },

    async createWorkout(body) {
      const ownerId = await requireUid();
      const id = newId();
      const now = new Date().toISOString();
      db().workouts.set(id, { id, ownerId, status: "draft", publishedAt: null, updatedAt: now, ...structuredClone(body) });
      return id;
    },

    async saveWorkout(id, body) {
      const w = await ownWorkout(id);
      // Same rule as the high_impact_needs_alternative CHECK constraint.
      if (body.blocks.some((b) => b.steps.some((s) => s.isHighImpact && !s.lowImpactAlternative))) {
        throw new Error("high-impact step needs a low-impact alternative");
      }
      Object.assign(w, structuredClone(body), { updatedAt: new Date().toISOString() });
      return w.updatedAt;
    },

    async setWorkoutStatus(id, status) {
      const w = await ownWorkout(id);
      if (status === "published" && !w.blocks.some((b) => b.steps.length)) throw new Error("cannot publish an empty workout");
      if (status === "published" && !w.publishedAt) w.publishedAt = new Date().toISOString();
      w.status = status;
      w.updatedAt = new Date().toISOString();
    },

    async deleteWorkout(id) {
      await ownWorkout(id);
      const d = db();
      if ([...d.sessions.values()].some((s) => s.workoutId === id && s.status !== "ended")) return { ok: false, error: "open_class" };
      d.workouts.delete(id);
      return { ok: true };
    },

    async openClass(workoutId) {
      const w = await ownWorkout(workoutId);
      if (w.status !== "published") throw new Error("workout must be published");
      const timeline = buildTimeline(w);
      const totalMs = timelineTotalMs(timeline);
      if (totalMs === 0) throw new Error("workout has no steps");
      const id = newId();
      db().sessions.set(id, {
        id, workoutId, hostId: w.ownerId, mode: "class", joinCode: allocateJoinCode(), status: "lobby",
        timeline, totalMs, clockAnchorAt: null, clockOffsetMs: 0, clockRunning: false,
        startedAt: null, endedAt: null, createdAt: Date.now(),
      });
      return id;
    },

    async getHostView(sessionId): Promise<HostView | null> {
      const me = await uid();
      const s = db().sessions.get(sessionId);
      if (!s || s.hostId !== me) return null;
      const lobby = await this.getLobby(sessionId);
      return lobby && { ...lobby, timeline: s.timeline, isHost: true };
    },

    async controlSession(sessionId, action) {
      const me = await requireUid();
      const s = db().sessions.get(sessionId);
      if (!s || s.hostId !== me) throw new Error("host only");
      control(s, action, me);
      return stateOf(s);
    },

    async getSessionState(sessionId) {
      const me = await uid();
      const s = db().sessions.get(sessionId);
      if (!s || !me) return null;
      const member = s.hostId === me || db().participants.some((p) => p.sessionId === sessionId && p.userId === me);
      return member ? stateOf(s) : null;
    },

    async getPlayerView(sessionId) {
      const me = await uid();
      const d = db();
      const s = d.sessions.get(sessionId);
      if (!s || !me) return null;
      const p = d.participants.find((x) => x.sessionId === sessionId && x.userId === me);
      if (s.hostId !== me && !p) return null;
      return {
        state: stateOf(s), timeline: s.timeline, workoutTitle: d.workouts.get(s.workoutId)?.title ?? "",
        isHost: s.hostId === me && !p, joinedOffsetMs: p?.joinedOffsetMs ?? 0, finished: !!p?.finishedAt,
        powerUp: p?.powerUp ?? null, powerUpBlock: p?.powerUpBlock ?? null,
      };
    },

    async recordEvent(sessionId, e) {
      const me = await requireUid();
      const d = db();
      const p = d.participants.find((x) => x.sessionId === sessionId && x.userId === me && !x.finishedAt);
      if (!p) throw new Error("not an active participant");
      const payload = e.type === "rep_count" ? { reps: Math.max(0, Math.round(e.reps)) } : {};
      d.events.push({ sessionId, userId: me, type: e.type, stepIndex: e.stepIndex, payload, at: Date.now() });
    },

    async completeSession(sessionId) {
      return finalize(sessionId, await requireUid());
    },

    async getRunResult(sessionId) {
      return runResult(sessionId, await requireUid());
    },

    async choosePowerUp(sessionId, power, block): Promise<PowerUpResult> {
      const me = await requireUid();
      const d = db();
      const s = d.sessions.get(sessionId);
      const p = d.participants.find((x) => x.sessionId === sessionId && x.userId === me);
      if (!s || !p || p.finishedAt || s.status !== "live") throw new Error("not in a live session");
      if (p.powerUp) throw new Error("power-up already used");
      if (!pickIsValid(s.timeline, positionMs(s), block)) throw new Error("no power-up on offer now");
      const now = Date.now();
      Object.assign(p, { powerUp: power, powerUpBlock: block });
      const skipped = power === "extra_rest" ? extraRestSteps(s.timeline, block) : [];
      for (const i of skipped) d.events.push({ sessionId, userId: me, type: "skip_step", stepIndex: i, payload: { reason: "extra_rest" }, at: now });
      d.events.push({ sessionId, userId: me, type: "power_up", stepIndex: null, payload: { power, block }, at: now });
      publish(sessionTopic(sessionId));
      return { power, block, skipped };
    },

    async rateEffort(sessionId, rating) {
      const me = await requireUid();
      const p = db().participants.find((x) => x.sessionId === sessionId && x.userId === me && x.finishedAt);
      if (!p) throw new Error("finish the session first");
      p.effortRating = Math.min(5, Math.max(1, Math.round(rating)));
    },

    async listChat(sessionId, after) {
      const me = await uid();
      return me ? chat.listChat(sessionId, me, after) : null;
    },
    async sendChat(sessionId, kind, body) {
      return chat.sendChat(sessionId, await requireUid(), kind, body);
    },
    async setChatEnabled(sessionId, enabled) {
      chat.setChatEnabled(sessionId, await requireUid(), enabled);
    },
    async setChatMuted(sessionId, userId, muted) {
      chat.setChatMuted(sessionId, await requireUid(), userId, muted);
    },

    async listMyClasses() {
      const me = await requireUid();
      const d = db();
      return [...d.sessions.values()].filter((s) => s.hostId === me)
        .sort((a, b) => b.createdAt - a.createdAt).slice(0, 10)
        .map((s) => ({
          id: s.id, workoutTitle: d.workouts.get(s.workoutId)?.title ?? "", status: s.status, createdAt: s.createdAt,
          participants: d.participants.filter((p) => p.sessionId === s.id).length,
        }));
    },

    async getClassReport(sessionId): Promise<ClassReportData | null> {
      const me = await uid();
      const d = db();
      const s = d.sessions.get(sessionId);
      if (!s || s.hostId !== me) return null;
      return {
        sessionId, workoutTitle: d.workouts.get(s.workoutId)?.title ?? "", status: s.status,
        startedAt: s.startedAt, endedAt: s.endedAt, classEndMs: positionMs(s), totalMs: s.totalMs, timeline: s.timeline,
        people: d.participants.filter((p) => p.sessionId === sessionId).map((p) => {
          const prof = d.profiles.get(p.userId);
          const end = d.events.find((e) => e.sessionId === sessionId && e.userId === p.userId && e.type === "end");
          return {
            userId: p.userId, name: prof?.displayName ?? "—", hue: prof?.avatarHue ?? 0, joinedOffsetMs: p.joinedOffsetMs,
            leftAtMs: end ? Number(end.payload.positionMs) : null, completedPct: p.completedPct, xp: p.xpAwarded,
            verified: p.verified, flags: p.flags, powerUp: p.powerUp,
          };
        }),
        effort: (() => {
          const xs = d.participants.filter((p) => p.sessionId === sessionId && p.effortRating !== null).map((p) => p.effortRating as number);
          return { avg: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, rated: xs.length };
        })(),
      };
    },

    async getLeaderboard(tab) {
      const me = await uid();
      return community.leaderboard(tab, me ? db().profiles.get(me) ?? null : null);
    },
    async getWeeklyChallenge() {
      return community.weeklyChallenge(await uid());
    },
    async getHistory() {
      const me = await uid();
      return me ? community.history(me) : [];
    },
    async getFriends() {
      const me = await uid();
      return me ? community.friends(me) : null;
    },
    async addFriend(code) {
      return community.addFriend(await requireUid(), code);
    },
    async respondFriend(userId, accept) {
      community.respondFriend(await requireUid(), userId, accept);
    },
    async removeFriend(userId) {
      community.removeFriend(await requireUid(), userId);
    },
  };
}
