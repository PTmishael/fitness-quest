import type { TimelineItem } from "./types";

/**
 * Power-up rules (§5), shared by the player (when to offer) and both backends
 * (what to accept). Mirrors choose_power_up() in 0006_scoring_ui.sql.
 */
export const OFFER_WINDOW_MS = 30_000;   // offered in the last 30 s of a block
export const LATE_GRACE_MS = 5_000;      // a pick that lands just after the block change still counts
export const EXTRA_REST_MS = 30_000;

export function blockStartMs(tl: TimelineItem[], block: number): number | null {
  return tl.find((x) => x.blockIndex === block)?.startMs ?? null;
}

export function blockEndMs(tl: TimelineItem[], block: number): number | null {
  const items = tl.filter((x) => x.blockIndex === block);
  const last = items[items.length - 1];
  return last ? last.startMs + last.durationS * 1000 : null;
}

function blockAt(tl: TimelineItem[], pos: number): number | null {
  const it = tl.find((x) => pos >= x.startMs && pos < x.startMs + x.durationS * 1000);
  return it ? it.blockIndex : null;
}

/** The block a power-up chosen now would apply to, or null when nothing is on offer. */
export function offerFor(tl: TimelineItem[], pos: number): number | null {
  const cur = blockAt(tl, pos);
  if (cur === null) return null;
  const end = blockEndMs(tl, cur)!;
  const nextExists = tl.some((x) => x.blockIndex === cur + 1);
  return nextExists && end - pos <= OFFER_WINDOW_MS ? cur + 1 : null;
}

/** Server check: is `block` a fair target for a pick arriving at server position `pos`? */
export function pickIsValid(tl: TimelineItem[], pos: number, block: number): boolean {
  if (offerFor(tl, pos) === block) return true;
  const start = blockStartMs(tl, block);
  return start !== null && blockAt(tl, pos) === block && pos - start < LATE_GRACE_MS;
}

/** +30 s rest = the work steps that start in the first 30 s of that block earn nothing (honest XP). */
export function extraRestSteps(tl: TimelineItem[], block: number): number[] {
  const start = blockStartMs(tl, block);
  if (start === null) return [];
  return tl.filter((x) => x.blockIndex === block && x.type !== "rest" && x.startMs < start + EXTRA_REST_MS).map((x) => x.index);
}
