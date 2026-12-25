import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/env";
import type { Backend, HostView, ProfilePatch } from "../backend";
import type { PlayerView, PowerUp, PowerUpResult, Profile, RunResult, SessionMode, SessionState, SessionStatus, TimelineItem, Workout, WorkoutBlock } from "@/lib/types";
import type { ClassReportData } from "@/lib/report";
import { levelStates } from "@/lib/levels";
import { cleanTempo } from "@/lib/tempo";
import { normalizeChat, type ChatMessage, type ChatView, type SendChatError } from "@/lib/chat";
import { topWithPinned, type BoardRow, type BoardView, type FriendsView, type HistoryItem, type WeeklyChallenge, type AddFriendResult } from "@/lib/leaderboard";

const toBoardRow = (r: Row): BoardRow => ({
  rank: Number(r.rank), userId: r.user_id as string, displayName: r.display_name as string, avatarHue: Number(r.avatar_hue),
  xp: Number(r.xp), sessions: Number(r.sessions), streak: Number(r.streak), badges: Number(r.badges), verified: r.verified !== false,
  ...(r.challenge_progress !== undefined ? { challenge: Number(r.challenge_progress) } : {}),
});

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
          gameRule: (s.game_rule as string) ?? null, tempo: cleanTempo(s.tempo), side: s.side === "left" || s.side === "right" ? s.side : null,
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

    async deleteWorkout(id) {
      const sb = await client();
      const { count } = await sb.from("sessions").select("id", { count: "exact", head: true })
        .eq("workout_id", id).neq("status", "ended");
      if ((count ?? 0) > 0) return { ok: false, error: "open_class" };
      // Sessions keep their own timeline; their workout_id is set to null (on delete set null).
      const { error } = await sb.from("workouts").delete().eq("id", id);
      if (error) throw error;
      return { ok: true };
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
        sb.from("session_participants").select("joined_offset_ms, finished_at, power_up, power_up_block").eq("session_id", sessionId).eq("user_id", user.id).maybeSingle(),
      ]);
      if (!sess) return null;
      return {
        state: state as SessionState, timeline: sess.timeline as TimelineItem[],
        workoutTitle: ((sess as Row).workouts as Row | null)?.title as string ?? "",
        isHost: sess.host_id === user.id && !me, joinedOffsetMs: me?.joined_offset_ms ?? 0, finished: !!me?.finished_at,
        powerUp: (me?.power_up as PowerUp | null) ?? null, powerUpBlock: me?.power_up_block ?? null,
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
      // The RPC scored the run; re-read the persisted rows so totals/effort/power-up are included.
      void data;
      return (await this.getRunResult(sessionId))!;
    },

    async getRunResult(sessionId) {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      if (!user) return null;
      const [{ data: p }, { data: rows }, { data: badges }, { data: st }, { data: all }, { data: effort }, { data: sess }, { data: evs }] = await Promise.all([
        sb.from("session_participants").select("finished_at, xp_awarded, completed_pct, verified, flags, power_up, joined_offset_ms")
          .eq("session_id", sessionId).eq("user_id", user.id).maybeSingle(),
        sb.from("xp_ledger").select("amount, reason, detail").eq("session_id", sessionId),
        sb.from("user_badges").select("badge_code").eq("session_id", sessionId),
        sb.from("streaks").select("current_days").maybeSingle(),
        sb.from("xp_ledger").select("amount"), // RLS: own rows only
        sb.rpc("my_effort", { p_session: sessionId }),
        sb.from("sessions").select("timeline").eq("id", sessionId).maybeSingle(),
        // Same rows finalize_participant reads: class-wide skips, your own skips and your "end".
        sb.from("session_events").select("user_id, type, step_index, payload").eq("session_id", sessionId)
          .in("type", ["skip_step", "skip_block", "end"]).or(`user_id.is.null,user_id.eq.${user.id}`),
      ]);
      if (!p?.finished_at) return null;
      const E = (evs ?? []) as { user_id: string | null; type: string; step_index: number | null; payload: Record<string, unknown> | null }[];
      const skipped = new Set(E.filter((e) => e.type !== "end" && e.step_index !== null).map((e) => e.step_index as number));
      const endPos = Number(E.find((e) => e.type === "end" && e.user_id === user.id)?.payload?.positionMs ?? 0);
      const levels = levelStates((sess?.timeline ?? []) as TimelineItem[],
        { joinedOffsetMs: Number(p.joined_offset_ms ?? 0), positionMs: endPos, skipped, ended: true });
      const L = (rows ?? []) as { amount: number; reason: string; detail: Record<string, number> }[];
      const sum = (r: string) => L.filter((l) => l.reason === r).reduce((a, l) => a + l.amount, 0);
      return {
        xp: p.xp_awarded ?? 0, stepXp: sum("step"), blockBonus: sum("block_bonus"), streakBonus: sum("streak_bonus"),
        powerUpXp: sum("power_up"), blocksCompleted: L.find((l) => l.reason === "block_bonus")?.detail.blocks ?? 0,
        completedSeconds: L.find((l) => l.reason === "step")?.detail.seconds ?? 0, completedPct: Number(p.completed_pct ?? 0),
        streak: st?.current_days ?? 0, verified: p.verified ?? true, flags: p.flags ?? [],
        newBadges: (badges ?? []).map((b) => b.badge_code as string),
        totalXp: (all ?? []).reduce((a, r) => a + (r.amount as number), 0),
        effort: (effort as number | null) ?? null, powerUp: (p.power_up as PowerUp | null) ?? null, levels,
      };
    },

    async choosePowerUp(sessionId, power, block) {
      const { data, error } = await (await client()).rpc("choose_power_up", { p_session: sessionId, p_power: power, p_block: block });
      if (error) throw error;
      return data as PowerUpResult;
    },

    async rateEffort(sessionId, rating) {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      // RLS: own row, finished runs only (0006); column grant: effort_rating only (0002).
      const { data, error } = await sb.from("session_participants")
        .update({ effort_rating: Math.min(5, Math.max(1, Math.round(rating))) })
        .eq("session_id", sessionId).eq("user_id", user!.id).select("session_id");
      if (error) throw error;
      if (!data?.length) throw new Error("finish the session first");
    },

    async listChat(sessionId, after) {
      const { data, error } = await (await client()).rpc("list_chat", { p_session: sessionId, p_after: Math.max(0, Math.floor(after)) });
      if (error || !data) return null;
      const v = data as Omit<ChatView, "messages"> & { messages: ChatMessage[] };
      return { enabled: !!v.enabled, muted: !!v.muted, isHost: !!v.isHost, mutedIds: v.mutedIds ?? [],
        messages: (v.messages ?? []).map((m) => ({ ...m, id: Number(m.id), at: Number(m.at) })) };
    },
    async sendChat(sessionId, kind, body) {
      if (!normalizeChat(kind, body)) return { ok: false, error: "invalid" };
      const { data, error } = await (await client()).rpc("send_chat", { p_session: sessionId, p_kind: kind, p_body: body });
      if (error) return { ok: false, error: "closed" };
      return data === "ok" ? { ok: true } : { ok: false, error: data as SendChatError };
    },
    async setChatEnabled(sessionId, enabled) {
      const { error } = await (await client()).rpc("set_chat_enabled", { p_session: sessionId, p_enabled: enabled });
      if (error) throw error;
    },
    async setChatMuted(sessionId, userId, muted) {
      const { error } = await (await client()).rpc("set_chat_muted", { p_session: sessionId, p_user: userId, p_muted: muted });
      if (error) throw error;
    },

    async listMyClasses() {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      const { data } = await sb.from("sessions")
        .select("id, status, created_at, workouts(title), session_participants(count)")
        .eq("host_id", user!.id).order("created_at", { ascending: false }).limit(10);
      return (data ?? []).map((r: Row) => ({
        id: r.id as string, status: r.status as SessionStatus, createdAt: Date.parse(r.created_at as string),
        workoutTitle: ((r.workouts as Row | null)?.title as string) ?? "",
        participants: ((r.session_participants as { count: number }[] | null)?.[0]?.count) ?? 0,
      }));
    },

    async getClassReport(sessionId): Promise<ClassReportData | null> {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      const { data: s } = await sb.from("sessions")
        .select("id, host_id, status, started_at, ended_at, total_ms, timeline, workouts(title)").eq("id", sessionId).maybeSingle();
      if (!s || s.host_id !== user?.id) return null;
      const [{ data: state }, { data: parts }, { data: roster }, { data: ends }, { data: effort }] = await Promise.all([
        sb.rpc("session_state", { p_session: sessionId }),
        sb.from("session_participants").select("user_id, joined_offset_ms, completed_pct, xp_awarded, verified, flags, power_up").eq("session_id", sessionId),
        sb.rpc("session_roster", { p_session: sessionId }),
        sb.from("session_events").select("user_id, payload").eq("session_id", sessionId).eq("type", "end"),
        sb.rpc("class_effort", { p_session: sessionId }),
      ]);
      const names = new Map(((roster ?? []) as Row[]).map((r) => [r.user_id as string, r]));
      const endAt = new Map(((ends ?? []) as Row[]).map((e) => [e.user_id as string, Number((e.payload as Row).positionMs)]));
      return {
        sessionId, workoutTitle: ((s as Row).workouts as Row | null)?.title as string ?? "", status: s.status as SessionStatus,
        startedAt: s.started_at ? Date.parse(s.started_at) : null, endedAt: s.ended_at ? Date.parse(s.ended_at) : null,
        classEndMs: (state as SessionState | null)?.positionMs ?? s.total_ms, totalMs: s.total_ms, timeline: s.timeline as TimelineItem[],
        people: ((parts ?? []) as Row[]).map((p) => ({
          userId: p.user_id as string, name: (names.get(p.user_id as string)?.display_name as string) ?? "—",
          hue: (names.get(p.user_id as string)?.avatar_hue as number) ?? 0, joinedOffsetMs: p.joined_offset_ms as number,
          leftAtMs: endAt.get(p.user_id as string) ?? null, completedPct: p.completed_pct === null ? null : Number(p.completed_pct),
          xp: p.xp_awarded as number | null, verified: p.verified as boolean | null, flags: (p.flags as string[]) ?? [],
          powerUp: p.power_up as PowerUp | null,
        })),
        effort: { avg: (effort as Row | null)?.avg == null ? null : Number((effort as Row).avg), rated: Number((effort as Row | null)?.rated ?? 0) },
      };
    },

    async getLeaderboard(tab): Promise<BoardView> {
      const sb = await client();
      const me = await this.currentUser();
      if (tab === "friends") {
        if (!me) return { tab, rows: [], pinned: null, hiddenBecause: null, total: 0 };
        const { data } = await sb.rpc("leaderboard_friends");
        const rows = ((data ?? []) as Row[]).map(toBoardRow).sort((a, b) => a.rank - b.rank);
        return { tab, hiddenBecause: null, ...topWithPinned(rows, me.id) };
      }
      // Public views (0004): only public, on-leaderboard profiles; safe columns only.
      const view = tab === "week" ? "leaderboard_week" : "leaderboard_all_time";
      const cols = "rank, user_id, display_name, avatar_hue, xp, sessions, streak, badges, verified" + (tab === "week" ? ", challenge_progress" : "");
      if (tab === "week") await sb.rpc("ensure_weekly_challenge");
      const [{ data: top, count }, mine] = await Promise.all([
        sb.from(view).select(cols, { count: "exact" }).order("rank").order("user_id").limit(10),
        me ? sb.from(view).select(cols).eq("user_id", me.id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      const rows = ((top ?? []) as unknown as Row[]).map(toBoardRow);
      const my = mine.data ? toBoardRow(mine.data as unknown as Row) : null;
      return {
        tab, rows, total: count ?? rows.length,
        pinned: my && !rows.some((r) => r.userId === my.userId) ? my : null,
        hiddenBecause: !me ? null : !me.onLeaderboard ? "left" : me.visibility === "private" ? "private" : me.visibility === "friends" ? "friends" : null,
      };
    },

    async getWeeklyChallenge() {
      const { data, error } = await (await client()).rpc("weekly_challenge");
      return error || !data ? null : (data as WeeklyChallenge);
    },

    async getHistory(): Promise<HistoryItem[]> {
      const { data } = await (await client()).rpc("my_history", { p_limit: 20 });
      return ((data ?? []) as Row[]).map((r) => ({
        sessionId: r.session_id as string, workoutTitle: r.workout_title as string, mode: r.mode as SessionMode,
        finishedAt: Date.parse(r.finished_at as string), xp: Number(r.xp), completedPct: Number(r.completed_pct),
        verified: r.verified !== false, powerUp: (r.power_up as PowerUp | null) ?? null,
      }));
    },

    async getFriends(): Promise<FriendsView | null> {
      const sb = await client();
      const { data: { user } } = await sb.auth.getUser();
      if (!user) return null;
      const [{ data: p }, { data }] = await Promise.all([
        sb.from("profiles").select("friend_code").eq("id", user.id).single(),
        sb.rpc("my_friends"),
      ]);
      return {
        code: (p?.friend_code as string) ?? "",
        entries: ((data ?? []) as Row[]).map((r) => ({
          userId: r.user_id as string, displayName: r.display_name as string, avatarHue: Number(r.avatar_hue),
          status: r.status as "friend" | "incoming" | "outgoing",
        })),
      };
    },

    async addFriend(code) {
      const { data, error } = await (await client()).rpc("add_friend", { p_code: code });
      if (error) throw error;
      return data as AddFriendResult;
    },

    async respondFriend(userId, accept) {
      const { error } = await (await client()).rpc("respond_friend", { p_user: userId, p_accept: accept });
      if (error) throw error;
    },

    async removeFriend(userId) {
      const { error } = await (await client()).rpc("remove_friend", { p_user: userId });
      if (error) throw error;
    },
  };
}
