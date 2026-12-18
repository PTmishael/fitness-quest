"use client";

import { useState, useTransition } from "react";
import { rateEffortAction } from "@/app/play/actions";
import { useI18n } from "../I18nProvider";

const FACES = ["😌", "🙂", "😤", "🥵", "🔥"];

/** One-tap effort rating (1–5). Tapping again changes it; no confirm step. */
export function EffortRating({ sessionId, initial }: { sessionId: string; initial: number | null }) {
  const { t, d } = useI18n();
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial !== null);
  const [pending, start] = useTransition();
  const pick = (n: number) => {
    setValue(n);
    setSaved(false);
    start(async () => { setSaved(await rateEffortAction(sessionId, n)); });
  };
  return (
    <section className="card" aria-labelledby="effort-q">
      <h2 id="effort-q" className="mb-3 text-lg font-bold">{t.summary.effortQ}</h2>
      <div role="radiogroup" aria-labelledby="effort-q" className="grid grid-cols-5 gap-2">
        {t.summary.effort.map((label, i) => {
          const n = i + 1;
          const on = value === n;
          return (
            <button key={n} type="button" role="radio" aria-checked={on} aria-label={`${n} — ${label}`} onClick={() => pick(n)}
              className={`flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-2 transition-colors ${on ? "bg-accent text-accent-ink" : "bg-surface-2"}`}>
              <span aria-hidden className="text-2xl leading-none">{FACES[i]}</span>
              <span className="text-sm font-extrabold tabular-nums">{d(String(n))}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 min-h-6 text-sm text-muted" aria-live="polite">
        {value !== null && <span className="font-bold text-ink">{t.summary.effort[value - 1]}</span>}
        {value !== null && saved && !pending && <> · {t.summary.effortSaved}</>}
      </p>
      <p className="text-xs text-muted">{t.summary.effortThanks}</p>
    </section>
  );
}
