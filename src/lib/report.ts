import type { PowerUp, TimelineItem } from "./types";

/** Raw facts the coach report is built from (host-only). No health data exists to leak. */
export interface ReportPerson {
  userId: string;
  name: string;
  hue: number;
  joinedOffsetMs: number;
  /** Server clock position when they finished; null = still going. */
  leftAtMs: number | null;
  completedPct: number | null;
  xp: number | null;
  verified: boolean | null;
  flags: string[];
  powerUp: PowerUp | null;
}

export interface ClassReportData {
  sessionId: string;
  workoutTitle: string;
  status: "lobby" | "live" | "paused" | "ended";
  startedAt: number | null;
  endedAt: number | null;
  /** Where the class clock stopped (or is now). */
  classEndMs: number;
  totalMs: number;
  timeline: TimelineItem[];
  people: ReportPerson[];
  /** Class-level only: individual ratings never leave the server (0009 class_effort). */
  effort: { avg: number | null; rated: number };
}

export interface ReportSummary {
  joined: number;
  stayed: number;
  avgCompletion: number | null;
  avgEffort: number | null;
  rated: number;
  dropOff: { blockTitle: string; count: number } | null;
  retention: { blockIndex: number; title: string; present: number }[];
  top: ReportPerson[];
  flagged: number;
}

const EARLY_MS = 1500; // left more than this before the class clock stopped = dropped off

export function summarizeReport(r: ClassReportData): ReportSummary {
  const ppl = r.people;
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  const left = (p: ReportPerson) => p.leftAtMs ?? r.classEndMs;
  const early = ppl.filter((p) => p.leftAtMs !== null && p.leftAtMs < r.classEndMs - EARLY_MS);

  const blocks = [...new Map(r.timeline.map((x) => [x.blockIndex, x])).values()];
  const retention = blocks
    .filter((b) => b.startMs < r.classEndMs)
    .map((b) => ({
      blockIndex: b.blockIndex, title: b.blockTitle,
      present: ppl.filter((p) => p.joinedOffsetMs <= b.startMs + 1000 && left(p) > b.startMs).length,
    }));

  const exitsByBlock = new Map<number, number>();
  for (const p of early) {
    const it = r.timeline.find((x) => p.leftAtMs! >= x.startMs && p.leftAtMs! < x.startMs + x.durationS * 1000);
    if (it) exitsByBlock.set(it.blockIndex, (exitsByBlock.get(it.blockIndex) ?? 0) + 1);
  }
  let dropOff: ReportSummary["dropOff"] = null;
  for (const [bi, count] of exitsByBlock) {
    if (!dropOff || count > dropOff.count) dropOff = { blockTitle: blocks.find((b) => b.blockIndex === bi)?.blockTitle ?? "", count };
  }

  const top = ppl.filter((p) => p.xp !== null && p.verified !== false)
    .sort((a, b) => (b.xp ?? 0) - (a.xp ?? 0) || left(b) - left(a)).slice(0, 3);
  return {
    joined: ppl.length,
    stayed: ppl.length - early.length,
    avgCompletion: avg(ppl.filter((p) => p.completedPct !== null).map((p) => p.completedPct!)),
    avgEffort: r.effort.avg === null ? null : Math.round(r.effort.avg * 10) / 10,
    rated: r.effort.rated,
    dropOff, retention, top,
    flagged: ppl.filter((p) => p.verified === false).length,
  };
}
