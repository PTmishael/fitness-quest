"use client";

import { useEffect, useState } from "react";
import { levelFor } from "@/lib/scoring";
import { useI18n } from "../I18nProvider";

const R = 66;
const C = 2 * Math.PI * R;

/** Level ring (§5): levels every 1,000 XP. Fills from where you were to where you are now. */
export function LevelRing({ totalXp, gained }: { totalXp: number; gained: number }) {
  const { t, d } = useI18n();
  const now = levelFor(totalXp);
  const before = levelFor(Math.max(0, totalXp - gained));
  const levelUp = now.level > before.level;
  const [pct, setPct] = useState(levelUp ? 0 : before.pct);
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setPct(now.pct)));
    return () => cancelAnimationFrame(id);
  }, [now.pct]);
  return (
    <section className="card flex items-center gap-5" aria-label={t.summary.level(d(String(now.level)))}>
      <svg viewBox="0 0 160 160" className="size-32 shrink-0 -rotate-90" aria-hidden>
        <circle cx="80" cy="80" r={R} fill="none" stroke="var(--color-surface-2)" strokeWidth="14" />
        <circle cx="80" cy="80" r={R} fill="none" strokeWidth="14" strokeLinecap="round"
          style={{ stroke: "var(--color-accent)", strokeDasharray: C, strokeDashoffset: C * (1 - pct), transition: "stroke-dashoffset 900ms cubic-bezier(.2,.8,.2,1)" }} />
        <text x="80" y="80" textAnchor="middle" dominantBaseline="central" transform="rotate(90 80 80)"
          className="fill-ink text-[44px] font-black">{d(String(now.level))}</text>
      </svg>
      <div className="min-w-0">
        {levelUp && <p className="text-lg font-extrabold text-accent [animation:fq-pop_400ms_ease-out]">{t.summary.levelUp}</p>}
        <p className="text-2xl font-extrabold">{t.summary.level(d(String(now.level)))}</p>
        <p className="text-muted">{t.summary.toNext(d(String(now.toNext)), d(String(now.level + 1)))}</p>
        <p className="text-sm text-muted">{t.summary.totalXp(d(String(totalXp)))}</p>
      </div>
    </section>
  );
}
