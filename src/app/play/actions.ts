"use server";

import { backend } from "@/lib/server/backend";
import type { RunResult } from "@/lib/types";

/** Personal "skip this one": removes credit for that step only. Never moves the shared clock. */
export async function skipStepAction(sessionId: string, stepIndex: number) {
  await (await backend()).recordEvent(sessionId, { type: "skip_step", stepIndex }).catch(() => {});
}

/** Client-reported reps are informational: they can only flag a run, never add XP. */
export async function reportRepsAction(sessionId: string, stepIndex: number, reps: number) {
  if (!Number.isFinite(reps) || reps <= 0) return;
  await (await backend()).recordEvent(sessionId, { type: "rep_count", stepIndex, reps }).catch(() => {});
}

/** End (or natural finish). XP is computed on the server from the server clock. */
export async function completeAction(sessionId: string): Promise<RunResult | null> {
  try {
    return await (await backend()).completeSession(sessionId);
  } catch {
    return null;
  }
}
