import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/env";
import type { Backend, HostView, ProfilePatch } from "../backend";
import type { PlayerView, Profile, RunResult, SessionState, TimelineItem, Workout, WorkoutBlock } from "@/lib/types";

async function client() {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* called from a Server Component — the proxy refreshes the session instead */
        }
      },
    },
  });
}

type Row = Record<string, unknown>;
const toProfile = (r: Row): Profile => ({
  id: r.id as string, role: r.role as Profile["role"], displayName: r.display_name as string,
  realName: (r.real_name as string) ?? null, showRealName: !!r.show_real_name, avatarHue: Number(r.avatar_hue),
  visibility: r.visibility as Profile["visibility"], onLeaderboard: !!r.on_leaderboard,
  locale: (r.locale as Profile["locale"]) ?? "en", isGuest: !!r.is_guest,
  readinessConfirmedAt: (r.readiness_confirmed_at as string) ?? null,
});
const patchToRow = (p: ProfilePatch): Row => {
  const m: Record<keyof ProfilePatch, string> = {
    displayName: "display_name", realName: "real_name", showRealName: "show_real_name", visibility: "visibility",
    onLeaderboard: "on_leaderboard", locale: "locale", readinessConfirmedAt: "readiness_confirmed_at",
  };
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [m[k as keyof ProfilePatch], v]));
};
const toWorkout = (r: Row): Workout => ({
  id: r.id as string, ownerId: r.owner_id as string, title: r.title as string, description: r.description as string,
  targetSeconds: r.target_seconds as number, status: r.status as Workout["status"],
  publishedAt: (r.published_at as string) ?? null, updatedAt: r.updated_at as string,
  blocks: ((r.workout_blocks as Row[]) ?? [])
    .sort((a, b) => (a.position as number) - (b.position as number))
    .map<WorkoutBlock>((b) => ({
      id: b.id as string, kind: b.kind as WorkoutBlock["kind"], title: b.title as string,
      gameFraming: b.game_framing as string, rounds: b.rounds as number,
      restBetweenStepsSeconds: b.rest_between_steps_seconds as number,
      steps: ((b.workout_steps as Row[]) ?? [])
        .sort((a, c) => (a.position as number) - (c.position as number))
        .map((s) => ({
          id: s.id as string, name: s.name as string, mediaUrl: (s.media_url as string) ?? null,
          emoji: (s.emoji as string) ?? null, type: s.type as never, durationSeconds: s.duration_seconds as number,
          targetReps: (s.target_reps as number) ?? null, intensity: s.intensity as never,
          isHighImpact: !!s.is_high_impact, coachingCue: s.coaching_cue as string, safetyNote: s.safety_note as string,
          lowImpactAlternative: (s.low_impact_alternative as string) ?? null, equipment: (s.equipment as string[]) ?? [],
          gameRule: (s.game_rule as string) ?? null,
        })),
    })),
});

export function supabaseBackend(): Backend {
  return {
    async currentUser() {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      if (!user) return null;
      const { data } = await sb.from("profiles").select("*").eq("id", user.id).single();
      return data ? toProfile(data) : null;
    },

    async signIn(email, password) {
      const { error } = await (await client()).auth.signInWithPassword({ email, password });
      return error ? { ok: false, error: "invalid" } : { ok: true };
    },

    async signUp({ email, password, displayName, role, locale }) {
      if (password.length < 8) return { ok: false, error: "weak" };
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      // Guest → account upgrade keeps the same user id, so XP history carries over.
      if (user?.is_anonymous) {
        const { error } = await sb.auth.updateUser({ email, password, data: { display_name: displayName } });
        if (error) return { ok: false, error: "exists" };
        return { ok: true, needsConfirmation: true };
      }
      const { data, error } = await sb.auth.signUp({
        email, password, options: { data: { display_name: displayName, role, locale } },
      });
      if (error) return { ok: false, error: error.message.toLowerCase().includes("password") ? "weak" : "exists" };
      return { ok: true, needsConfirmation: !data.session };
    },

    async signInAsGuest(displayName, locale) {
      // Requires "Allow anonymous sign-ins" in Supabase Auth settings (see README).
      const sb = await client();
      const { data, error } = await sb.auth.signInAnonymously({ options: { data: { display_name: displayName, locale } } });
      if (error || !data.user) throw error ?? new Error("guest sign-in failed");
      const { data: row } = await sb.from("profiles").select("*").eq("id", data.user.id).single();
      return toProfile(row!);
    },

    async signOut() {
      await (await client()).auth.signOut();
    },

    async updateProfile(patch) {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      const { data, error } = await sb.from("profiles").update(patchToRow(patch)).eq("id", user!.id).select("*").single();
      if (error) throw error;
      return toProfile(data);
    },

    async deleteAccount() {
      const sb = await client();
      const { error } = await sb.rpc("delete_my_account");
      if (error) throw error;
      await sb.auth.signOut();
    },

    async peekSession(code) {
      const { data } = await (await client()).rpc("peek_session", { p_code: code });
      return (data as "lobby" | "live" | "paused" | "ended" | null) ?? null;
    },

    async joinSession(code) {
      const sb = await client();
      const { data, error } = await sb.rpc("join_session", { p_code: code });
      if (error) return { ok: false, error: (await this.peekSession(code)) === "ended" ? "ended" : "not_found" };
      return { ok: true, sessionId: data as string };
    },

    async getLobby(sessionId) {
      const sb = await client();
      const { data: state, error } = await sb.rpc("session_state", { p_session: sessionId });
      if (error || !state) return null;
      const [{ data: sess }, { data: roster }] = await Promise.all([
        sb.from("sessions").select("workout_id, workouts(title)").eq("id", sessionId).single(),
        sb.rpc("session_roster", { p_session: sessionId }),
      ]);
      const w = (sess as Row | null)?.workouts as Row | null;
      return {
        state: state as SessionState,
        workoutTitle: (w?.title as string) ?? "",
        roster: ((roster as Row[]) ?? []).map((r) => ({ displayName: r.display_name as string, avatarHue: Number(r.avatar_hue) })),
      };
    },

    async listMyWorkouts() {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      const { data } = await sb
        .from("workouts")
        .select("*, workout_blocks(*, workout_steps(*))")
        .eq("owner_id", user!.id)
        .order("updated_at", { ascending: false });
      return (data ?? []).map(toWorkout);
    },

    async getWorkout(id) {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      const { data } = await sb.from("workouts").select("*, workout_blocks(*, workout_steps(*))")
        .eq("id", id).eq("owner_id", user?.id ?? "").maybeSingle();
      return data ? toWorkout(data) : null;
    },

    async createWorkout(body) {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      const { data, error } = await sb.from("workouts").insert({ owner_id: user!.id, title: body.title || "—" }).select("id").single();
      if (error) throw error;
      await this.saveWorkout(data.id, body);
      return data.id as string;
    },

    async saveWorkout(id, body) {
      const { data, error } = await (await client()).rpc("save_workout", { p_id: id, p_doc: body });
      if (error) throw error;
      return data as string;
    },

    async setWorkoutStatus(id, status) {
      const { error } = await (await client()).from("workouts").update({ status }).eq("id", id);
      if (error) throw error;
    },

    async openClass(workoutId) {
      const { data, error } = await (await client()).rpc("open_session", { p_workout: workoutId, p_mode: "class" });
      if (error) throw error;
      return data as string;
    },

    async getHostView(sessionId): Promise<HostView | null> {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      const { data: s } = await sb.from("sessions").select("host_id, timeline").eq("id", sessionId).maybeSingle();
      if (!s || s.host_id !== user?.id) return null;
      const lobby = await this.getLobby(sessionId);
      return lobby && { ...lobby, timeline: s.timeline as TimelineItem[], isHost: true };
    },

    async controlSession(sessionId, action) {
      const { data, error } = await (await client()).rpc("control_session", { p_session: sessionId, p_action: action });
      if (error) throw error;
      return data as SessionState;
    },

    async getSessionState(sessionId) {
      const { data, error } = await (await client()).rpc("session_state", { p_session: sessionId });
      return error ? null : (data as SessionState);
    },

    async getPlayerView(sessionId): Promise<PlayerView | null> {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      const { data: state, error } = await sb.rpc("session_state", { p_session: sessionId });
      if (error || !state || !user) return null;
      const [{ data: sess }, { data: me }] = await Promise.all([
        sb.from("sessions").select("host_id, timeline, workouts(title)").eq("id", sessionId).single(),
        sb.from("session_participants").select("joined_offset_ms, finished_at").eq("session_id", sessionId).eq("user_id", user.id).maybeSingle(),
      ]);
      if (!sess) return null;
      return {
        state: state as SessionState, timeline: sess.timeline as TimelineItem[],
        workoutTitle: ((sess as Row).workouts as Row | null)?.title as string ?? "",
        isHost: sess.host_id === user.id && !me, joinedOffsetMs: me?.joined_offset_ms ?? 0, finished: !!me?.finished_at,
      };
    },

    async recordEvent(sessionId, e) {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      // RLS: own events only, member only, and only skip/rep types (0002 events_insert_own).
      const { error } = await sb.from("session_events").insert({
        session_id: sessionId, user_id: user!.id, type: e.type, step_index: e.stepIndex,
        payload: e.type === "rep_count" ? { reps: Math.max(0, Math.round(e.reps)) } : {},
      });
      if (error) throw error;
    },

    async completeSession(sessionId) {
      const { data, error } = await (await client()).rpc("complete_session", { p_session: sessionId });
      if (error) throw error;
      const r = data as Partial<RunResult> & { alreadyFinished?: boolean };
      return r.alreadyFinished ? (await this.getRunResult(sessionId))! : (r as RunResult);
    },

    async getRunResult(sessionId) {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      if (!user) return null;
      const [{ data: p }, { data: rows }, { data: badges }, { data: st }] = await Promise.all([
        sb.from("session_participants").select("*").eq("session_id", sessionId).eq("user_id", user.id).maybeSingle(),
        sb.from("xp_ledger").select("amount, reason, detail").eq("session_id", sessionId),
        sb.from("user_badges").select("badge_code").eq("session_id", sessionId),
        sb.from("streaks").select("current_days").maybeSingle(),
      ]);
      if (!p?.finished_at) return null;
      const L = (rows ?? []) as { amount: number; reason: string; detail: Record<string, number> }[];
      const sum = (r: string) => L.filter((l) => l.reason === r).reduce((a, l) => a + l.amount, 0);
      return {
        xp: p.xp_awarded ?? 0, stepXp: sum("step"), blockBonus: sum("block_bonus"), streakBonus: sum("streak_bonus"),
        powerUpXp: sum("power_up"), blocksCompleted: L.find((l) => l.reason === "block_bonus")?.detail.blocks ?? 0,
        completedSeconds: L.find((l) => l.reason === "step")?.detail.seconds ?? 0, completedPct: Number(p.completed_pct ?? 0),
        streak: st?.current_days ?? 0, verified: p.verified ?? true, flags: p.flags ?? [],
        newBadges: (badges ?? []).map((b) => b.badge_code as string),
      };
    },
  };
}
