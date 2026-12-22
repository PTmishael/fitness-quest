"use server";

import { backend } from "@/lib/server/backend";
import type { PowerUp, PowerUpResult, RunResult } from "@/lib/types";
import type { ChatKind, ChatView, SendChatResult } from "@/lib/chat";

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

const POWERS = new Set<PowerUp>(["extra_rest", "double_xp", "team_boost"]);

/** One power-up per run; the server checks the timing against its own clock and records it. */
export async function choosePowerUpAction(sessionId: string, power: PowerUp, block: number): Promise<PowerUpResult | null> {
  if (!POWERS.has(power) || !Number.isInteger(block)) return null;
  try {
    return await (await backend()).choosePowerUp(sessionId, power, block);
  } catch {
    return null;
  }
}

/** One-tap effort rating (1–5) on your own finished run. */
export async function rateEffortAction(sessionId: string, rating: number): Promise<boolean> {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return false;
  try {
    await (await backend()).rateEffort(sessionId, rating);
    return true;
  } catch {
    return false;
  }
}

// ── Class chat (D-77) ──

/** Recent messages (after = 0) or those newer than `after`. Members only. */
export async function listChatAction(sessionId: string, after: number): Promise<ChatView | null> {
  try {
    return await (await backend()).listChat(sessionId, Number.isFinite(after) ? after : 0);
  } catch {
    return null;
  }
}

export async function sendChatAction(sessionId: string, kind: ChatKind, body: string): Promise<SendChatResult> {
  if (kind !== "text" && kind !== "reaction") return { ok: false, error: "invalid" };
  try {
    return await (await backend()).sendChat(sessionId, kind, body);
  } catch {
    return { ok: false, error: "closed" };
  }
}

/** Host only (checked by the backend). */
export async function setChatEnabledAction(sessionId: string, enabled: boolean): Promise<boolean> {
  try { await (await backend()).setChatEnabled(sessionId, !!enabled); return true; } catch { return false; }
}
export async function setChatMutedAction(sessionId: string, userId: string, muted: boolean): Promise<boolean> {
  try { await (await backend()).setChatMuted(sessionId, userId, !!muted); return true; } catch { return false; }
}
