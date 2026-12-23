/**
 * Level map (D-80): each workout block is a "level" the athlete clears.
 * Display only — XP is still computed by the server. Stars use the same
 * credit rule as scoring (isCredited), so the map agrees with the score.
 */
import type { BlockKind, TimelineItem } from "./types";
import { BLOCK_BONUS, INTENSITY_MULTIPLIER, isCredited } from "./scoring";

export interface Level {
  blockIndex: number;
  kind: BlockKind;
  title: string;
  framing: string;
  startMs: number;
  endMs: number;
  /** Seconds of non-rest work in the level. */
  workS: number;
  /** Most XP the level can give (steps + block bonus), before power-ups and streaks. */
  maxXp: number;
}

export type LevelStatus = "cleared" | "partial" | "missed" | "current" | "locked";

export interface LevelState extends Level {
  creditedS: number;
  stars: 0 | 1 | 2 | 3;
  status: LevelStatus;
  /** 0..1 through the level's time. */
  progress: number;
}

export interface LevelInput {
  joinedOffsetMs: number;
  positionMs: number;
  skipped: Set<number>;
  /** The run is over: levels not reached stay locked, the one in progress is scored. */
  ended?: boolean;
}

export function buildLevels(timeline: TimelineItem[]): Level[] {
  const out: Level[] = [];
  for (const it of timeline) {
    let l = out[out.length - 1];
    if (!l || l.blockIndex !== it.blockIndex) {
      l = { blockIndex: it.blockIndex, kind: it.blockKind, title: it.blockTitle, framing: it.framing,
        startMs: it.startMs, endMs: it.startMs, workS: 0, maxXp: 0 };
      out.push(l);
    }
    l.endMs = it.startMs + it.durationS * 1000;
    if (it.type !== "rest") {
      l.workS += it.durationS;
      l.maxXp += it.durationS * INTENSITY_MULTIPLIER[it.intensity];
    }
  }
  for (const l of out) l.maxXp = Math.round(l.maxXp) + (l.workS > 0 ? Math.min(BLOCK_BONUS, l.workS) : 0);
  return out;
}

export function starsFor(creditedS: number, workS: number): 0 | 1 | 2 | 3 {
  if (workS <= 0) return 3;
  const r = creditedS / workS;
  return r >= 0.999 ? 3 : r >= 2 / 3 ? 2 : r > 0 ? 1 : 0;
}

export function levelStates(timeline: TimelineItem[], input: LevelInput, levels = buildLevels(timeline)): LevelState[] {
  const credited = new Map<number, number>();
  for (const it of timeline) {
    if (isCredited(it, input)) credited.set(it.blockIndex, (credited.get(it.blockIndex) ?? 0) + it.durationS);
  }
  return levels.map((l) => {
    const creditedS = credited.get(l.blockIndex) ?? 0;
    const stars = starsFor(creditedS, l.workS);
    const span = Math.max(1, l.endMs - l.startMs);
    const progress = Math.min(1, Math.max(0, (input.positionMs - l.startMs) / span));
    const done = input.positionMs >= l.endMs;
    let status: LevelStatus;
    // "missed" only for levels that ran before you joined; anything you reached counts as played.
    if (done || (input.ended && input.positionMs > l.startMs)) status = stars === 3 && done ? "cleared" : l.startMs < input.joinedOffsetMs && stars === 0 ? "missed" : "partial";
    else if (input.positionMs >= l.startMs && !input.ended) status = "current";
    else status = "locked";
    return { ...l, creditedS, stars: status === "locked" || status === "current" ? 0 : stars, status, progress };
  });
}
