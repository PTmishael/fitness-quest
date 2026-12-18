"use client";

import { useState } from "react";
import { cues } from "@/lib/client/cueEngine";
import { useI18n } from "../I18nProvider";

/** Reps mode (§4): one huge press target, a satisfying pop, progress toward the target. */
export function RepButton({ count, target, onRep, disabled }: { count: number; target: number; onRep: () => void; disabled?: boolean }) {
  const { t, d } = useI18n();
  const [pop, setPop] = useState(0);
  const pct = Math.min(1, count / target);
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <button
        type="button" disabled={disabled}
        onPointerDown={(e) => { e.preventDefault(); onRep(); cues.tap(); setPop((p) => p + 1); }}
        // keyboard & screen-reader activation fire click without a pointer (detail === 0)
        onClick={(e) => { if (e.detail === 0) { onRep(); setPop((p) => p + 1); } }}
        className="relative flex min-h-28 w-full touch-manipulation select-none items-center justify-center overflow-hidden rounded-[28px] bg-surface-2 text-2xl font-extrabold active:scale-[0.98]"
        aria-label={`${t.player.tapRep}. ${t.player.repCount(String(count), String(target))}`}
      >
        <span aria-hidden className="absolute inset-y-0 start-0 bg-work/25 transition-[width] duration-150" style={{ width: `${pct * 100}%` }} />
        <span key={pop} className="relative tabular-nums [animation:fq-pop_220ms_ease-out]" aria-hidden>
          {d(t.player.repCount(String(count), String(target)))}
        </span>
      </button>
      <p className="text-center text-sm text-muted">{t.player.tapRep}</p>
    </div>
  );
}
