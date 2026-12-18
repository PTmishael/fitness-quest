import type { BlockKind } from "@/lib/types";

/**
 * Builder-only block hues for the duration bar / scrub strip. Deliberately
 * desaturated so they never read as the session's green/amber/red/blue signals.
 */
export const KIND_COLOR: Record<BlockKind, string> = {
  warmup: "#6b6f8a",
  skill: "#7a6aa8",
  main: "#a78bfa",
  finisher: "#c9b8ff",
  cooldown: "#56708a",
};
