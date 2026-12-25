import type { TimelineItem, Workout, WorkoutBlock } from "./types";

/**
 * Seconds a block takes: steps × rounds plus inter-step rests (no rest after
 * the very last step of the block). Must match build_timeline() in SQL.
 */
export function blockSeconds(b: WorkoutBlock): number {
  const n = b.steps.length;
  if (n === 0) return 0;
  const work = b.steps.reduce((s, st) => s + st.durationSeconds, 0) * b.rounds;
  const rests = Math.max(0, n * b.rounds - 1) * b.restBetweenStepsSeconds;
  return work + rests;
}

export function workoutSeconds(w: Pick<Workout, "blocks">): number {
  return w.blocks.reduce((s, b) => s + blockSeconds(b), 0);
}

/** Flatten blocks × rounds × steps (+ auto rests) into the frozen session timeline. */
export function buildTimeline(w: Pick<Workout, "blocks">): TimelineItem[] {
  const items: TimelineItem[] = [];
  let start = 0;
  w.blocks.forEach((b, bi) => {
    for (let round = 1; round <= b.rounds; round++) {
      b.steps.forEach((st, k) => {
        items.push({
          index: items.length, blockIndex: bi, blockKind: b.kind, blockTitle: b.title,
          framing: b.gameFraming, round, rounds: b.rounds, stepId: st.id, name: st.name,
          emoji: st.emoji, mediaUrl: st.mediaUrl, type: st.type, durationS: st.durationSeconds,
          targetReps: st.targetReps, intensity: st.intensity, highImpact: st.isHighImpact,
          cue: st.coachingCue, safety: st.safetyNote, alt: st.lowImpactAlternative,
          equipment: st.equipment, gameRule: st.gameRule, tempo: st.tempo, side: st.side ?? null, startMs: start,
        });
        start += st.durationSeconds * 1000;
        const lastOfBlock = round === b.rounds && k === b.steps.length - 1;
        if (b.restBetweenStepsSeconds > 0 && !lastOfBlock) {
          items.push({
            index: items.length, blockIndex: bi, blockKind: b.kind, blockTitle: b.title,
            framing: b.gameFraming, round, rounds: b.rounds, stepId: null, name: "Rest",
            emoji: null, mediaUrl: null, type: "rest", durationS: b.restBetweenStepsSeconds,
            targetReps: null, intensity: "easy", highImpact: false, cue: "", safety: "",
            alt: null, equipment: [], gameRule: null, tempo: null, side: null, startMs: start, autoRest: true,
          });
          start += b.restBetweenStepsSeconds * 1000;
        }
      });
    }
  });
  return items;
}

export function timelineTotalMs(items: TimelineItem[]): number {
  const last = items[items.length - 1];
  return last ? last.startMs + last.durationS * 1000 : 0;
}

/** Index of the item playing at positionMs (mirrors timeline_index_at()). */
export function indexAt(items: TimelineItem[], positionMs: number): number {
  let lo = 0, hi = items.length - 1, ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].startMs <= positionMs) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}
