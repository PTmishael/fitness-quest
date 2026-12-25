import type { BlockKind, StepType } from "./types";
/**
 * Beat game (D-85): an exercise can carry a tempo, e.g. squat 3·2·1 =
 * 3 s down, 2 s pause at the bottom, 1 s up. The player turns it into
 * calm falling notes in three lanes and counts the reps from the clock.
 */
export interface Tempo {
  down: number; hold: number; up: number;
  /** Seconds standing tall between reps (D-99). Left out when 0. */
  rest?: number;
}
/** "reset" = the pause between reps; it has no lane, the figure just stands tall. */
export type Phase = "down" | "hold" | "up" | "reset";
export type Lane = "down" | "hold" | "up";
export const PHASES: Lane[] = ["down", "hold", "up"];
const CYCLE: Phase[] = ["down", "hold", "up", "reset"];
const lenOf = (t: Tempo, p: Phase) => (p === "reset" ? t.rest ?? 0 : t[p]);

/** The builder's choices. 3·2·1 is the slow squat from the brief. */
export const TEMPO_PRESETS: Tempo[] = [
  { down: 3, hold: 2, up: 1 },
  { down: 2, hold: 1, up: 1 },
  { down: 2, hold: 0, up: 2 },
  { down: 1, hold: 0, up: 1 },
];

export const tempoKey = (t: Tempo | null | undefined) => (t ? `${t.down}-${t.hold}-${t.up}` : "off");
export const tempoFromKey = (k: string): Tempo | null => {
  const m = /^(\d+)-(\d+)-(\d+)$/.exec(k);
  return m ? cleanTempo({ down: +m[1], hold: +m[2], up: +m[3] }) : null;
};

/** Accepts anything; returns a valid tempo or null. down/up 1–10 s, pause 0–10 s. */
export function cleanTempo(x: unknown): Tempo | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const n = (v: unknown, lo: number) => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= 10 ? v : null);
  const down = n(o.down, 1), hold = n(o.hold, 0), up = n(o.up, 1);
  const rest = o.rest === undefined || o.rest === null ? 0 : n(o.rest, 0);
  if (down === null || hold === null || up === null || rest === null) return null;
  return rest > 0 ? { down, hold, up, rest } : { down, hold, up };
}

/** "3·2·1" plus " +2" when there's a pause between reps. */
export const tempoLabel = (t: Tempo, d: (s: string) => string = (x) => x) =>
  `${d(String(t.down))}·${d(String(t.hold))}·${d(String(t.up))}${t.rest ? ` +${d(String(t.rest))}` : ""}`;

export const cycleMs = (t: Tempo) => (t.down + t.hold + t.up + (t.rest ?? 0)) * 1000;

/** Reps in a step: as many whole cycles as fit, capped by the step's rep target. */
export const repsIn = (t: Tempo, durationS: number, targetReps?: number | null) => {
  // The last rep needs no pause after it.
  const fit = Math.max(1, Math.floor((durationS * 1000 + (t.rest ?? 0) * 1000) / cycleMs(t)));
  return targetReps ? Math.min(fit, targetReps) : fit;
};

export interface Segment { phase: Lane; startMs: number; endMs: number; rep: number }

/** Every phase of every rep inside a step, in step-relative ms. */
export function segments(t: Tempo, durationS: number, targetReps?: number | null): Segment[] {
  const out: Segment[] = [];
  const reps = repsIn(t, durationS, targetReps);
  for (let r = 0; r < reps; r++) {
    let at = r * cycleMs(t);
    for (const p of PHASES) {
      const len = t[p] * 1000;
      if (len > 0) out.push({ phase: p, startMs: at, endMs: at + len, rep: r });
      at += len;
    }
  }
  return out;
}

export interface BeatState {
  phase: Phase;
  /** 0..1 through the current phase. */
  phaseProgress: number;
  /** Seconds left in the current phase, rounded up. */
  phaseLeftS: number;
  /** Reps finished so far, and how many in this step. */
  done: number;
  total: number;
  /** All reps done: the rest of the step is a calm pause. */
  finished: boolean;
}

export function beatAt(t: Tempo, durationS: number, elapsedMs: number, targetReps?: number | null): BeatState {
  const total = repsIn(t, durationS, targetReps);
  const c = cycleMs(t);
  const e = Math.max(0, elapsedMs);
  // The last rep's reset pause belongs to the calm finish, not to another rep.
  const workEnd = total * c - (t.rest ?? 0) * 1000;
  if (e >= workEnd) return { phase: "hold", phaseProgress: 1, phaseLeftS: 0, done: total, total, finished: true };
  const inCycle = e % c;
  let at = 0;
  for (const p of CYCLE) {
    const len = lenOf(t, p) * 1000;
    if (len > 0 && inCycle < at + len) {
      // A rep counts as done once you're back up, i.e. when its reset pause starts.
      return { phase: p, phaseProgress: (inCycle - at) / len, phaseLeftS: Math.ceil((at + len - inCycle) / 1000),
        done: Math.floor(e / c) + (p === "reset" ? 1 : 0), total, finished: false };
    }
    at += len;
  }
  return { phase: "up", phaseProgress: 1, phaseLeftS: 0, done: Math.floor(e / c), total, finished: false };
}

/**
 * How low the body is, 0 = standing / arms straight, 1 = bottom.
 * Eased so the figure moves the way a person does: slow in, slow out.
 */
export function depthAt(b: BeatState): number {
  const ease = (x: number) => 0.5 - Math.cos(Math.PI * Math.min(1, Math.max(0, x))) / 2;
  if (b.finished) return 0;
  return b.phase === "down" ? ease(b.phaseProgress) : b.phase === "hold" ? 1 : b.phase === "reset" ? 0 : 1 - ease(b.phaseProgress);
}

/** Which figure to draw, from the exercise name (English or Arabic). Anything unknown gets "press" (D-95). */
export type Move = "squat" | "pushup" | "lunge" | "hinge" | "plank" | "taps" | "burpee" | "bridge" | "deadbug" | "jump" | "press";
const MOVES: [Move, RegExp][] = [
  ["taps", /shoulder tap|لمس الكتف/],
  ["burpee", /burpee|بيربي/],
  ["plank", /plank|mountain|climber|بلانك|متسلق/],
  ["deadbug", /dead ?bug|bird ?dog|crunch|sit[\s-]?up|الحشرة|البطن/],
  ["bridge", /bridge|hip thrust|جسر/],
  ["pushup", /push[\s-]?up|press[\s-]?up|\bdips?\b|ضغط/],
  ["jump", /burpee|jump|hop|skater|jack|high knee|fast feet|sprint|tuck|بيربي|قفز|أقدام سريعة|رفع الركبتين/],
  ["lunge", /lunge|split squat|step[\s-]?up|طعن/],
  ["hinge", /hinge|deadlift|\brdl\b|swing|\brows?\b|good morning|مفصلة|رفعة|أرجحة|تجديف/],
  ["squat", /squat|قرفص|سكوات/],
];
export function moveFor(name: string): Move {
  const n = name.toLowerCase();
  return MOVES.find(([, re]) => re.test(n))?.[0] ?? "press";
}

const MOVE_TEMPO: Record<Move, [number, number, number]> = {
  squat: [3, 2, 1], pushup: [2, 1, 1], lunge: [2, 1, 1], hinge: [2, 1, 1], plank: [1, 0, 1], taps: [1, 0, 1],
  burpee: [2, 0, 2], bridge: [2, 1, 1], deadbug: [2, 0, 2], jump: [1, 0, 1], press: [2, 1, 1],
};
/** The main lifts get a 2 s pause standing tall between reps (D-99). */
const LIFTS: Move[] = ["squat", "pushup", "lunge", "hinge", "bridge"];

/**
 * Default tempo for a step (D-94): every timed or rep exercise outside the
 * warm-up and cool-down plays as a beat game. Holds and rests never do.
 */
export function defaultTempoFor(name: string, kind?: BlockKind | null, type: StepType = "time"): Tempo | null {
  if (kind === "warmup" || kind === "cooldown" || type === "hold" || type === "rest") return null;
  const n = name.toLowerCase();
  const move = moveFor(name);
  if (/swing/.test(n)) return { down: 1, hold: 0, up: 1 };
  const [down, hold, up] = MOVE_TEMPO[move];
  return LIFTS.includes(move) ? { down, hold, up, rest: 2 } : { down, hold, up };
}

/**
 * Time a set of reps takes (D-112): reps × (down + pause + up), plus the pause
 * between reps (none after the last one). With the beat game off, the move's
 * usual pace is used. Clamped to the builder's 5–900 s range.
 */
export function repsDurationS(name: string, reps: number, tempo: Tempo | null): number {
  const t = tempo ?? defaultTempoFor(name, "main", "time") ?? { down: 1, hold: 0, up: 1 };
  const n = Math.max(1, Math.round(reps));
  const s = n * (t.down + t.hold + t.up) + (n - 1) * (t.rest ?? 0);
  return Math.min(900, Math.max(5, s));
}

/** Seconds one rep takes at this pace, pause included (for the builder's explanation). */
export function secsPerRep(name: string, tempo: Tempo | null): number {
  const t = tempo ?? defaultTempoFor(name, "main", "time") ?? { down: 1, hold: 0, up: 1 };
  return t.down + t.hold + t.up + (t.rest ?? 0);
}
