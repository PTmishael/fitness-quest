"use client";

import type { PowerUp } from "@/lib/types";
import { useI18n } from "../I18nProvider";

export const POWER_ICON: Record<PowerUp, string> = { extra_rest: "🧘", double_xp: "⚡", team_boost: "🚀" };
const ORDER: PowerUp[] = ["extra_rest", "double_xp", "team_boost"];

/**
 * A fun choice between blocks (§5). Shown in the last 30 s of a block, one per
 * session. Compact on purpose: the countdown stays the dominant element.
 */
export function PowerUpOffer({ blockTitle, busy, onPick, onDismiss }: {
  blockTitle: string; busy: boolean; onPick: (p: PowerUp) => void; onDismiss: () => void;
}) {
  const { t } = useI18n();
  return (
    <section aria-labelledby="pu-title" className="w-full max-w-md rounded-3xl border border-accent/40 bg-surface p-3 [animation:fq-rise_240ms_ease-out]">
      <div className="mb-1 flex items-center justify-between gap-2 ps-1">
        <h2 id="pu-title" className="min-w-0 text-sm font-bold">
          {t.power.title} <span className="text-muted">· <bdi>{blockTitle}</bdi></span>
        </h2>
        <button type="button" onClick={onDismiss} className="min-h-14 shrink-0 rounded-full px-4 text-sm font-bold text-muted underline-offset-4 hover:underline">
          {t.power.later}
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {ORDER.map((p) => (
          <button key={p} type="button" disabled={busy} onClick={() => onPick(p)}
            className="flex min-h-14 flex-col items-center justify-start gap-1 rounded-2xl bg-surface-2 px-2 py-2 text-center active:scale-[0.97] disabled:opacity-60"
            aria-describedby={`pu-${p}`}>
            <span aria-hidden className="text-2xl leading-none">{POWER_ICON[p]}</span>
            <span className="text-sm font-extrabold leading-tight">{t.power[p]}</span>
            <span id={`pu-${p}`} className="text-[11px] leading-snug text-muted">{t.power[`${p}Hint`]}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
