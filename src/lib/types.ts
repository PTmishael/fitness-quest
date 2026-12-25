import type { Tempo } from "./tempo";
import type { LevelState } from "./levels";
// Domain types shared by the UI, the demo-mode store and the Supabase adapter.
// Field names mirror supabase/migrations/0001_core_schema.sql (camelCased).

export type Role = "trainer" | "athlete";
export type Visibility = "public" | "friends" | "private";
export type WorkoutStatus = "draft" | "published" | "archived";
export type BlockKind = "warmup" | "skill" | "main" | "finisher" | "cooldown";
export type StepType = "time" | "reps" | "hold" | "rest";
export type Intensity = "easy" | "medium" | "hard";
export type SessionMode = "class" | "solo";
export type SessionStatus = "lobby" | "live" | "paused" | "ended";
export type PowerUp = "extra_rest" | "double_xp" | "team_boost";
export type Locale = "en" | "ar";

export interface Profile {
  id: string;
  role: Role;
  displayName: string;
  realName: string | null;
  showRealName: boolean;
  avatarHue: number;
  visibility: Visibility;
  onLeaderboard: boolean;
  locale: Locale;
  isGuest: boolean;
  readinessConfirmedAt: string | null;
}

export type Side = "left" | "right";

export interface WorkoutStep {
  id: string;
  name: string;
  mediaUrl: string | null;
  emoji: string | null;
  type: StepType;
  durationSeconds: number;
  targetReps: number | null;
  intensity: Intensity;
  isHighImpact: boolean;
  coachingCue: string;
  safetyNote: string;
  lowImpactAlternative: string | null;
  equipment: string[];
  gameRule: string | null;
  /** Beat game tempo (D-85): seconds down · pause · up. */
  tempo: Tempo | null;
  /** One-sided moves like a reverse lunge (D-101): which leg; null = both / alternate. */
  side: Side | null;
}

export interface WorkoutBlock {
  id: string;
  kind: BlockKind;
  title: string;
  gameFraming: string;
  rounds: number;
  restBetweenStepsSeconds: number;
  steps: WorkoutStep[];
}

export interface Workout {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  targetSeconds: number;
  status: WorkoutStatus;
  publishedAt: string | null;
  updatedAt: string;
  blocks: WorkoutBlock[];
}

/** One entry of a session's frozen, flattened timeline (see build_timeline() in SQL). */
export interface TimelineItem {
  index: number;
  blockIndex: number;
  blockKind: BlockKind;
  blockTitle: string;
  framing: string;
  round: number;
  rounds: number;
  stepId: string | null;
  name: string;
  emoji: string | null;
  mediaUrl: string | null;
  type: StepType;
  durationS: number;
  targetReps: number | null;
  intensity: Intensity;
  highImpact: boolean;
  cue: string;
  safety: string;
  alt: string | null;
  equipment: string[];
  gameRule: string | null;
  /** Missing in timelines frozen before the beat game existed. */
  tempo?: Tempo | null;
  side?: Side | null;
  startMs: number;
  autoRest?: boolean;
}

/** What every client renders from. positionMs is authoritative at serverNow. */
export interface SessionState {
  id: string;
  status: SessionStatus;
  joinCode: string | null;
  mode: SessionMode;
  positionMs: number;
  running: boolean;
  totalMs: number;
  serverNow: number;
  participants: number;
  /** How many athletes have used "team boost" — drives the class banner. */
  boosts: number;
}

/** Result of finishing a run — computed by the server only (finalize_participant / finalize()). */
export interface RunResult {
  xp: number;
  stepXp: number;
  blockBonus: number;
  streakBonus: number;
  powerUpXp: number;
  blocksCompleted: number;
  completedSeconds: number;
  completedPct: number;
  streak: number;
  verified: boolean;
  flags: string[];
  newBadges: string[];
  /** Your lifetime XP after this run (levels every 1,000). */
  totalXp: number;
  effort: number | null;
  powerUp: PowerUp | null;
  /** Per-block "levels" with stars, for the level map (display only, D-80). */
  levels: LevelState[];
}

export interface PowerUpResult {
  power: PowerUp;
  block: number;
  /** extra_rest: the steps you rest through (no XP for those). */
  skipped: number[];
}

export interface ClassListItem {
  id: string;
  workoutTitle: string;
  status: SessionStatus;
  createdAt: number;
  participants: number;
}

/** Everything the player screen needs; timeline is the session's frozen copy. */
export interface PlayerView {
  state: SessionState;
  timeline: TimelineItem[];
  workoutTitle: string;
  isHost: boolean;
  joinedOffsetMs: number;
  finished: boolean;
  /** Your power-up this session (null = still available). */
  powerUp: PowerUp | null;
  powerUpBlock: number | null;
}
