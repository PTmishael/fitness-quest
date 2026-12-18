import type { TimelineItem } from "./types";

/**
 * Session colour signals (§4), shared by the builder simulator and the player:
 *   amber  = prepare: last 3 s before any transition
 *   red    = rest / stop (pulsing)
 *   blue   = cool-down
 *   green  = work
 */
export type Signal = "work" | "prepare" | "rest" | "cool" | "idle";
export const PREPARE_MS = 3000;

export function signalFor(item: TimelineItem | undefined, remainingMs: number, ended = false): Signal {
  if (!item || ended) return "idle";
  if (remainingMs <= PREPARE_MS) return "prepare";
  if (item.type === "rest") return "rest";
  if (item.blockKind === "cooldown") return "cool";
  return "work";
}

export const SIGNAL_VAR: Record<Signal, string> = {
  work: "var(--color-work)", prepare: "var(--color-prepare)", rest: "var(--color-rest)",
  cool: "var(--color-cool)", idle: "var(--color-muted)",
};
