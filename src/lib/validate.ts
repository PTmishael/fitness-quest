import { cleanTempo, repsDurationS } from "./tempo";
import type { BlockKind, Intensity, StepType, Workout, WorkoutBlock, WorkoutStep } from "./types";

/**
 * Workout validation shared by the builder (inline errors) and the server
 * (never trust the client). Limits mirror the CHECK constraints in 0001.
 */
export const LIMITS = {
  title: 80, stepName: 60, text: 240, rounds: [1, 20], rest: [0, 300], duration: [5, 900], reps: [1, 500],
  target: [300, 7200], blocks: 20, steps: 30,
} as const;
export const DRIFT_TOLERANCE_S = 180;

const KINDS: BlockKind[] = ["warmup", "skill", "main", "finisher", "cooldown"];
const TYPES: StepType[] = ["time", "reps", "hold", "rest"];
const INTENSITIES: Intensity[] = ["easy", "medium", "hard"];

export type IssueCode = "title" | "no_steps" | "step_name" | "needs_alt" | "needs_reps" | "empty_block";
export interface Issue { code: IssueCode; blockId?: string; stepId?: string }

/** Problems that block publishing (drafts may be saved with issues). */
export function issuesFor(w: Pick<Workout, "title" | "blocks">): Issue[] {
  const out: Issue[] = [];
  if (!w.title.trim()) out.push({ code: "title" });
  if (!w.blocks.some((b) => b.steps.length)) out.push({ code: "no_steps" });
  for (const b of w.blocks) {
    if (!b.steps.length) out.push({ code: "empty_block", blockId: b.id });
    for (const s of b.steps) {
      if (!s.name.trim()) out.push({ code: "step_name", blockId: b.id, stepId: s.id });
      if (s.isHighImpact && !s.lowImpactAlternative?.trim()) out.push({ code: "needs_alt", blockId: b.id, stepId: s.id });
      if (s.type === "reps" && !s.targetReps) out.push({ code: "needs_reps", blockId: b.id, stepId: s.id });
    }
  }
  return out;
}

const clamp = (v: unknown, [lo, hi]: readonly [number, number], dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const optStr = (v: unknown, max: number) => {
  const s = str(v, max).trim();
  return s ? s : null;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = (v: unknown, fresh: () => string) => (typeof v === "string" && UUID.test(v) ? v : fresh());

/** Coerce untrusted JSON into a well-formed workout body (clamped, typed). */
export function sanitizeWorkout(raw: unknown, fresh: () => string): Pick<Workout, "title" | "description" | "targetSeconds" | "blocks"> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const blocks = (Array.isArray(r.blocks) ? r.blocks : []).slice(0, LIMITS.blocks).map((rb): WorkoutBlock => {
    const b = (rb ?? {}) as Record<string, unknown>;
    return {
      id: id(b.id, fresh),
      kind: KINDS.includes(b.kind as BlockKind) ? (b.kind as BlockKind) : "main",
      title: str(b.title, LIMITS.title),
      gameFraming: str(b.gameFraming, LIMITS.text),
      rounds: clamp(b.rounds, LIMITS.rounds, 1),
      restBetweenStepsSeconds: clamp(b.restBetweenStepsSeconds, LIMITS.rest, 0),
      steps: (Array.isArray(b.steps) ? b.steps : []).slice(0, LIMITS.steps).map((rs): WorkoutStep => {
        const s = (rs ?? {}) as Record<string, unknown>;
        const type = TYPES.includes(s.type as StepType) ? (s.type as StepType) : "time";
        const media = optStr(s.mediaUrl, 500);
        const name = str(s.name, LIMITS.stepName);
        const targetReps = type === "reps" && s.targetReps ? clamp(s.targetReps, LIMITS.reps, 10) : null;
        const tempo = type === "rest" ? null : cleanTempo(s.tempo);
        return {
          id: id(s.id, fresh),
          name,
          mediaUrl: media && /^https:\/\//i.test(media) ? media : null,
          emoji: optStr(s.emoji, 16),
          type,
          // Reps set their own time (D-112): never trust a typed duration for them.
          durationSeconds: type === "reps" ? repsDurationS(name, targetReps ?? 10, tempo) : clamp(s.durationSeconds, LIMITS.duration, 40),
          targetReps,
          intensity: INTENSITIES.includes(s.intensity as Intensity) ? (s.intensity as Intensity) : "medium",
          isHighImpact: s.isHighImpact === true,
          coachingCue: str(s.coachingCue, LIMITS.text),
          safetyNote: str(s.safetyNote, LIMITS.text),
          lowImpactAlternative: optStr(s.lowImpactAlternative, LIMITS.text),
          equipment: (Array.isArray(s.equipment) ? s.equipment : [])
            .filter((e): e is string => typeof e === "string" && !!e.trim()).slice(0, 8).map((e) => e.trim().slice(0, 30)),
          gameRule: optStr(s.gameRule, LIMITS.text),
          tempo,
          side: type !== "rest" && (s.side === "left" || s.side === "right") ? s.side : null,
        };
      }),
    };
  });
  return {
    title: str(r.title, LIMITS.title),
    description: str(r.description, 500),
    targetSeconds: clamp(r.targetSeconds, LIMITS.target, 3000),
    blocks,
  };
}
