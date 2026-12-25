import { defaultTempoFor, repsDurationS } from "./tempo";
import { LEVEL_INTENSITY, libraryImage, type LibraryExercise } from "./exerciseLibrary";
import type { BlockKind, WorkoutStep } from "./types";
import { LIMITS } from "./validate";

/** First sentence of the first instruction, as a short coaching cue. */
export function cueFrom(x: LibraryExercise): string {
  const first = x.i[0] ?? "";
  const sentence = first.match(/^.*?[.!?](\s|$)/)?.[0]?.trim() ?? first;
  return sentence.length <= LIMITS.text ? sentence : `${sentence.slice(0, LIMITS.text - 1).trimEnd()}…`;
}

/** A new step from a library exercise. Jumps are marked high impact, so the builder asks for a low-impact option. */
export function stepFromLibrary(x: LibraryExercise, id: string, kind?: BlockKind): WorkoutStep {
  const stretch = x.c === "stretching";
  return {
    id, name: x.n.slice(0, LIMITS.stepName), mediaUrl: libraryImage(x.id), emoji: null,
    type: stretch ? "hold" : "time", durationSeconds: stretch ? 45 : 40, targetReps: null,
    intensity: LEVEL_INTENSITY[x.l], isHighImpact: x.c === "plyometrics",
    coachingCue: cueFrom(x), safetyNote: "", lowImpactAlternative: null,
    equipment: x.e ? [x.e] : [], gameRule: null, tempo: defaultTempoFor(x.n, kind, stretch ? "hold" : "time"), side: null,
  };
}

/** Swap an existing step's exercise; keep the coach's timing, intensity and notes. */
export function applyLibrary(s: WorkoutStep, x: LibraryExercise, kind?: BlockKind): WorkoutStep {
  const name = x.n.slice(0, LIMITS.stepName);
  const tempo = s.tempo ?? defaultTempoFor(x.n, kind, s.type);
  return {
    ...s, name, mediaUrl: libraryImage(x.id), emoji: null,
    equipment: x.e ? [x.e] : [], coachingCue: s.coachingCue || cueFrom(x), tempo,
    // Reps set their own time (D-112).
    ...(s.type === "reps" ? { durationSeconds: repsDurationS(name, s.targetReps ?? 10, tempo) } : {}),
  };
}
