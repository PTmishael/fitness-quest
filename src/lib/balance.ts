import { blockSeconds, workoutSeconds } from "./timeline";
import { LIMITS } from "./validate";
import type { BlockKind, WorkoutBlock } from "./types";

/**
 * "Auto-balance rest to hit target" (§2). Adjusts inter-step rest per block
 * so the workout lands exactly on target:
 *   1. Only blocks with ≥ 2 step slots have rest to tune; work blocks
 *      (main / skill / finisher) are preferred over warm-up and cool-down.
 *   2. Spread the delta across them in proportion to their rest-slot count,
 *      clamped to 0–300 s, then mop up with whole-second nudges.
 *   3. A remainder smaller than any block's slot count (rest × slots can't
 *      express it) goes into the final step's duration, so the result is exact.
 * Returns new blocks (input untouched) plus how much went into the last step.
 */
const PREF: Record<BlockKind, number> = { main: 0, finisher: 1, skill: 2, warmup: 3, cooldown: 4 };
const slots = (b: WorkoutBlock) => (b.steps.length ? b.steps.length * b.rounds - 1 : 0);

export function autoBalanceRest(blocks: WorkoutBlock[], targetSeconds: number) {
  const out = blocks.map((b) => ({ ...b, steps: b.steps.map((s) => ({ ...s })) }));
  let delta = targetSeconds - workoutSeconds({ blocks: out });
  const [rMin, rMax] = LIMITS.rest;
  const cand = out.filter((b) => slots(b) > 0).sort((a, b) => PREF[a.kind] - PREF[b.kind]);
  const work = cand.filter((b) => PREF[b.kind] <= 2);
  const pool = work.length ? work : cand;

  // Pass 1: proportional share.
  const K = pool.reduce((s, b) => s + slots(b), 0);
  if (K > 0 && delta !== 0) {
    const perSlot = Math.trunc(delta / K);
    for (const b of pool) {
      const next = Math.min(rMax, Math.max(rMin, b.restBetweenStepsSeconds + perSlot));
      delta -= (next - b.restBetweenStepsSeconds) * slots(b);
      b.restBetweenStepsSeconds = next;
    }
  }
  // Pass 2: greedy nudges, widest blocks first — preferred pool, then the rest.
  const widest = (xs: WorkoutBlock[]) => [...xs].sort((a, b) => slots(b) - slots(a));
  for (const group of [widest(pool), widest(cand.filter((b) => !pool.includes(b)))]) {
    let moved = true;
    while (delta !== 0 && moved) {
      moved = false;
      for (const b of group) {
        const k = slots(b);
        const step = Math.trunc(delta / k);
        if (step === 0) continue;
        const next = Math.min(rMax, Math.max(rMin, b.restBetweenStepsSeconds + step));
        if (next === b.restBetweenStepsSeconds) continue;
        delta -= (next - b.restBetweenStepsSeconds) * k;
        b.restBetweenStepsSeconds = next;
        moved = true;
      }
    }
  }
  // Pass 3: exact remainder into the final step (typically a cool-down breathing step).
  let lastStepAdjust = 0;
  const lastBlock = [...out].reverse().find((b) => b.steps.length);
  if (delta !== 0 && lastBlock) {
    const st = lastBlock.steps[lastBlock.steps.length - 1];
    const [dMin, dMax] = LIMITS.duration;
    // a step inside a multi-round block repeats, so only adjust when it plays once
    if (lastBlock.rounds === 1) {
      const next = Math.min(dMax, Math.max(dMin, st.durationSeconds + delta));
      lastStepAdjust = next - st.durationSeconds;
      st.durationSeconds = next;
      delta -= lastStepAdjust;
    }
  }
  return { blocks: out, remaining: delta, lastStepAdjust };
}

export { blockSeconds };
