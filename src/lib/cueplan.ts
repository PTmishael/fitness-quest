import type { TimelineItem } from "./types";

/**
 * Which audio/voice/haptic cues fire as the clock moves from `prev` to `pos`
 * (§4). Pure, so the timing rules are unit-tested (scripts/test-cues.mts).
 *
 *   beep        at 3, 2, 1 s before every transition (steps ≥ 4 s)
 *   chime       when a block completes (and at session end)
 *   low         when a rest starts
 *   say:*       voice lines, scheduled so they always finish before the
 *               3-2-1 beeps: "Halfway" (steps ≥ 20 s), "Ten seconds"
 *               (≥ 25 s), "Next: X" at −8 s (≥ 15 s), "Rest. Next: X" at a
 *               rest's start (rests ≥ 6 s). The engine also cancels any
 *               speech before a beep, so they can never overlap.
 * Big jumps (late join, scrub, skip, resync) fire nothing — no beep storms.
 */
export type Cue =
  | { kind: "beep"; final: boolean }
  | { kind: "chime" }
  | { kind: "low" }
  | { kind: "say"; line: "start" | "halfway" | "ten" | "next" | "rest" | "restNext" | "done"; name?: string };

export const MAX_TICK_MS = 1500;
export const NEXT_AT_MS = 8000;

const crossed = (prev: number, pos: number, at: number) => prev < at && at <= pos;
const label = (it: TimelineItem | undefined) => (it && it.type !== "rest" ? it.name : undefined);

export function cuesBetween(tl: TimelineItem[], prev: number, pos: number, totalMs: number): Cue[] {
  if (pos <= prev || pos - prev > MAX_TICK_MS) return [];
  const out: Cue[] = [];
  for (const it of tl) {
    const start = it.startMs, end = it.startMs + it.durationS * 1000, dur = it.durationS * 1000;
    if (end < prev - 1 || start > pos) continue;
    const next = tl[it.index + 1];
    const before = tl[it.index - 1];

    // item start
    if (crossed(prev, pos, start) || (it.index === 0 && prev < 0 && pos >= 0)) {
      if (before && before.blockIndex !== it.blockIndex) out.push({ kind: "chime" });
      if (it.type === "rest") {
        out.push({ kind: "low" });
        const n = label(next);
        out.push(n && dur >= 6000 ? { kind: "say", line: "restNext", name: n } : { kind: "say", line: "rest" });
      } else if (it.index === 0) {
        out.push({ kind: "say", line: "start", name: it.name });
      }
    }
    if (it.type !== "rest") {
      if (dur >= 20000 && crossed(prev, pos, start + dur / 2)) out.push({ kind: "say", line: "halfway" });
      if (dur >= 25000 && crossed(prev, pos, end - 10000)) out.push({ kind: "say", line: "ten" });
      const n = label(next);
      if (n && dur >= 15000 && crossed(prev, pos, end - NEXT_AT_MS)) out.push({ kind: "say", line: "next", name: n });
    }
    // 3-2-1 before the transition
    if (dur >= 4000) {
      for (const s of [3, 2, 1]) if (crossed(prev, pos, end - s * 1000)) out.push({ kind: "beep", final: s === 1 });
    }
  }
  if (crossed(prev, pos, totalMs)) out.push({ kind: "chime" }, { kind: "say", line: "done" });
  return out;
}
