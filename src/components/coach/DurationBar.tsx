"use client";

import { blockSeconds, formatClock, workoutSeconds } from "@/lib/timeline";
import { DRIFT_TOLERANCE_S } from "@/lib/validate";
import type { WorkoutBlock } from "@/lib/types";
import { useI18n } from "../I18nProvider";
import { KIND_COLOR } from "./kindColors";

/** Live total vs target, a ±3 min drift warning, and the one-click auto-balance. */
export function DurationBar({ blocks, targetSeconds, onBalance, balanceMsg, disabled }: {
  blocks: WorkoutBlock[]; targetSeconds: number; onBalance: () => void; balanceMsg: string | null; disabled?: boolean;
}) {
  const { t, d } = useI18n();
  const b = t.builder;
  const total = workoutSeconds({ blocks });
  const drift = total - targetSeconds;
  const bad = Math.abs(drift) > DRIFT_TOLERANCE_S;
  const scale = Math.max(total, targetSeconds) || 1;
  const fmt = (s: number) => d(formatClock(s));
  return (
    <section aria-label={b.totalLabel} className="card flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-3xl font-extrabold tabular-nums">
          <bdi>{b.ofTarget(fmt(total), fmt(targetSeconds))}</bdi>
        </p>
        <p role="status" aria-live="polite" className={`font-bold ${drift === 0 ? "text-work" : bad ? "text-prepare" : "text-muted"}`}>
          {drift === 0 ? b.onTarget : drift > 0 ? b.over(fmt(drift)) : b.under(fmt(-drift))}
        </p>
      </div>
      {/* stacked bar, target marker */}
      <div className="relative h-4 w-full rounded-full bg-surface-2" dir="ltr" aria-hidden>
        <div className="flex h-full overflow-hidden rounded-full">
          {blocks.map((bl) => (
            <span key={bl.id} className="h-full border-e-2 border-surface"
              style={{ width: `${(blockSeconds(bl) / scale) * 100}%`, background: KIND_COLOR[bl.kind] }} />
          ))}
        </div>
        <span className="absolute -top-1 h-6 w-1 rounded bg-ink" style={{ left: `calc(${(targetSeconds / scale) * 100}% - 2px)` }} />
      </div>
      {bad && <p className="text-prepare">{b.driftWarning}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={`btn ${bad ? "btn-primary" : "btn-secondary"}`} onClick={onBalance} disabled={disabled || drift === 0}>
          {b.autoBalance(fmt(targetSeconds))}
        </button>
        {balanceMsg && <p role="status" className="text-sm text-muted">{balanceMsg}</p>}
      </div>
    </section>
  );
}
