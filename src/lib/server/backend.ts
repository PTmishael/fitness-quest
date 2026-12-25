import "server-only";
import { IS_DEMO } from "@/lib/env";
import type { ClassListItem, Locale, PlayerView, PowerUp, PowerUpResult, Profile, Role, RunResult, SessionState, TimelineItem, Visibility, Workout, WorkoutStatus } from "@/lib/types";
import type { ClassReportData } from "@/lib/report";
import type { ChatKind, ChatView, SendChatResult } from "@/lib/chat";
import type { AddFriendResult, BoardTab, BoardView, FriendsView, HistoryItem, WeeklyChallenge } from "@/lib/leaderboard";

export type SignInResult = { ok: true } | { ok: false; error: "invalid" };
export type SignUpResult = { ok: true; needsConfirmation?: boolean } | { ok: false; error: "exists" | "weak" };
export type JoinResult = { ok: true; sessionId: string } | { ok: false; error: "not_found" | "ended" };

export interface LobbyView {
  state: SessionState;
  workoutTitle: string;
  roster: { displayName: string; avatarHue: number }[];
}

export type WorkoutBody = Pick<Workout, "title" | "description" | "targetSeconds" | "blocks">;
export type ControlAction = "start" | "pause" | "resume" | "skip_step" | "skip_block" | "end";

export interface HostView extends LobbyView {
  timeline: TimelineItem[];
  isHost: boolean;
}

export type ProfilePatch = Partial<
  Pick<Profile, "displayName" | "realName" | "showRealName" | "visibility" | "onLeaderboard" | "locale" | "readinessConfirmedAt">
>;

/**
 * The one seam between UI and data. Two implementations:
 *   - mock:     in-memory store inside the Next.js server process (Demo mode)
 *   - supabase: Postgres + Auth; all writes that matter go through the
 *               security-definer functions in supabase/migrations/0003.
 * UI code (server components, server actions, route handlers) only talks to this.
 */
export interface Backend {
  currentUser(): Promise<Profile | null>;
  signIn(email: string, password: string): Promise<SignInResult>;
  signUp(input: { email: string; password: string; displayName: string; role: Role; locale: Locale }): Promise<SignUpResult>;
  signInAsGuest(displayName: string, locale: Locale): Promise<Profile>;
  signOut(): Promise<void>;
  updateProfile(patch: ProfilePatch): Promise<Profile>;
  deleteAccount(): Promise<void>;

  peekSession(code: string): Promise<"lobby" | "live" | "paused" | "ended" | null>;
  joinSession(code: string): Promise<JoinResult>;
  getLobby(sessionId: string): Promise<LobbyView | null>;

  listMyWorkouts(): Promise<Workout[]>;
  /** Owner-only. */
  getWorkout(id: string): Promise<Workout | null>;
  createWorkout(body: WorkoutBody): Promise<string>;
  /** Atomic replace of title/target/blocks/steps. Returns updatedAt. */
  saveWorkout(id: string, body: WorkoutBody): Promise<string>;
  setWorkoutStatus(id: string, status: WorkoutStatus): Promise<void>;
  /** Delete for good (D-109). Past classes keep their results; refused ("open_class") while a class with it is open. */
  deleteWorkout(id: string): Promise<{ ok: true } | { ok: false; error: "open_class" }>;

  /** Opens a class on a published workout: 6-digit code + frozen timeline. */
  openClass(workoutId: string): Promise<string>;
  getHostView(sessionId: string): Promise<HostView | null>;
  controlSession(sessionId: string, action: ControlAction): Promise<SessionState>;

  /** Members only (host or participant). */
  getSessionState(sessionId: string): Promise<SessionState | null>;
  getPlayerView(sessionId: string): Promise<PlayerView | null>;
  /** Athlete-reported facts. The server timestamps them and they can only REMOVE credit (skip) or raise flags (reps). */
  recordEvent(sessionId: string, e: { type: "skip_step"; stepIndex: number } | { type: "rep_count"; stepIndex: number; reps: number }): Promise<void>;
  /** Finish your own run: XP computed server-side from the server clock. Idempotent. */
  completeSession(sessionId: string): Promise<RunResult>;
  /** Persisted result of your run (for reloads of the summary screen). */
  getRunResult(sessionId: string): Promise<RunResult | null>;
  /** One per session, recorded server-side; applies to `block` (the next block). */
  choosePowerUp(sessionId: string, power: PowerUp, block: number): Promise<PowerUpResult>;
  /** One-tap 1–5 effort, own finished run only. */
  rateEffort(sessionId: string, rating: number): Promise<void>;

  /** Class chat (D-77), members only. after = 0 → recent history; otherwise messages newer than that id. */
  listChat(sessionId: string, after: number): Promise<ChatView | null>;
  sendChat(sessionId: string, kind: ChatKind, body: string): Promise<SendChatResult>;
  /** Host only. */
  setChatEnabled(sessionId: string, enabled: boolean): Promise<void>;
  setChatMuted(sessionId: string, userId: string, muted: boolean): Promise<void>;

  /** Coach: classes you hosted, newest first. */
  listMyClasses(): Promise<ClassListItem[]>;
  /** Coach: raw facts for the post-session report (host only). */
  getClassReport(sessionId: string): Promise<ClassReportData | null>;

  /** Community (§6). Public fields only; ranks computed server-side. */
  getLeaderboard(tab: BoardTab): Promise<BoardView>;
  getWeeklyChallenge(): Promise<WeeklyChallenge | null>;
  getHistory(): Promise<HistoryItem[]>;
  getFriends(): Promise<FriendsView | null>;
  addFriend(code: string): Promise<AddFriendResult>;
  respondFriend(userId: string, accept: boolean): Promise<void>;
  removeFriend(userId: string): Promise<void>;
}

export async function backend(): Promise<Backend> {
  if (IS_DEMO) return (await import("./mock/backend")).mockBackend();
  return (await import("./supabase/backend")).supabaseBackend();
}

export type { Visibility };
