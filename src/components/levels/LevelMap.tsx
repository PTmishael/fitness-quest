"use client";

import type { BlockKind } from "@/lib/types";
import type { LevelState } from "@/lib/levels";
import { useI18n } from "../I18nProvider";

/** One colour + icon per block kind. Kept off the four timer signal hues where possible (D-80). */
export const LEVEL_COLOR: Record<BlockKind, string> = {
  warmup: "#2dd4bf", skill: "#c084fc", main: "#a3e635", finisher: "#fb7185", cooldown: "#38bdf8",
};
export const LEVEL_ICON: Record<BlockKind, string> = {
  warmup: "⚡", skill: "🎯", main: "⚔️", finisher: "👑", cooldown: "🌊",
};

const STAR = "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z";

export function Stars({ n, size = 16 }: { n: number; size?: number }) {
  const { t, d } = useI18n();
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={t.levels.stars(d(String(n)))}>
      {[0, 1, 2].map((i) => (
        <svg key={i} width={size} height={size} viewBox="0 0 24 24" aria-hidden
          fill={i < n ? "var(--color-accent)" : "var(--color-line)"}><path d={STAR} /></svg>
      ))}
    </span>
  );
}

/**
 * The level map: every block of the workout is a level on a zig-zag road.
 * Cleared levels show their stars, the one you're on glows, later ones are locked.
 * `ended` = the run is over, so levels you never reached read "Not reached".
 */
export function LevelMap({ levels, ended = false }: { levels: LevelState[]; ended?: boolean }) {
  const { t, d } = useI18n();
  const reached = (l: LevelState) => l.status !== "locked";
  return (
    <ol className="flex flex-col" aria-label={t.levels.title}>
      {levels.map((l, i) => {
        const locked = l.status === "locked";
        const now = l.status === "current";
        const statusText = locked && ended ? t.levels.status.notReached : t.levels.status[l.status];
        return (
          <li key={l.blockIndex} className="flex flex-col">
            {i > 0 && (
              <span aria-hidden className="mx-auto h-5 w-1.5 rounded-full"
                style={{ background: reached(l) ? "var(--color-accent)" : "var(--color-line)" }} />
            )}
            <div className={`flex w-[88%] items-center gap-3 rounded-[22px] border-2 bg-surface p-3 shadow-[0_6px_0_#0b0c0e] ${i % 2 ? "self-end" : "self-start"} ${now ? "fq-level-now border-accent" : "border-surface-2"}`}>
              <span aria-hidden className={`flex size-13 shrink-0 items-center justify-center rounded-2xl text-2xl ${locked ? "opacity-40" : ""}`}
                style={{ background: LEVEL_COLOR[l.kind], boxShadow: "inset 0 -4px 0 rgb(0 0 0 / 0.25)" }}>
                {LEVEL_ICON[l.kind]}
              </span>
              <div className="min-w-0 grow">
                <p className="font-extrabold leading-tight break-words">{l.title}</p>
                <p className="text-xs text-muted">
                  {t.levels.level(d(String(i + 1)))} · {l.endMs - l.startMs >= 60000
                    ? t.levels.mins(d(String(Math.round((l.endMs - l.startMs) / 60000))))
                    : t.levels.secs(d(String(Math.round((l.endMs - l.startMs) / 1000))))}
                  {" · "}<span className="whitespace-nowrap"><span dir="ltr">+{d(String(l.maxXp))}</span> {t.levels.xpUnit}</span>
                </p>
                <div className="mt-1 flex items-center gap-2">
                  <Stars n={l.stars} size={14} />
                  <span className={`text-xs font-bold ${now ? "text-accent" : "text-muted"}`}>{statusText}</span>
                </div>
                {now && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                    <div className="h-full rounded-full bg-accent" style={{ width: `${l.progress * 100}%` }} />
                  </div>
                )}
              </div>
              {(l.status === "cleared" || locked || now) && <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-full ${l.status === "cleared" ? "bg-accent text-accent-ink" : "bg-surface-2 text-muted"}`}>
                {l.status === "cleared" ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>
                ) : locked ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="var(--color-accent)" className="rtl:-scale-x-100"><path d="M8 5v14l11-7z" /></svg>
                )}
              </span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Header numbers for the map: levels cleared, minutes played, stars. */
export function LevelSummary({ levels }: { levels: LevelState[] }) {
  const { t, d } = useI18n();
  const cleared = levels.filter((l) => l.status === "cleared").length;
  const total = levels.reduce((a, l) => a + (l.endMs - l.startMs), 0);
  const played = levels.reduce((a, l) => a + (l.status === "locked" ? 0 : l.status === "current" ? l.progress : 1) * (l.endMs - l.startMs), 0);
  const stars = levels.reduce((a, l) => a + l.stars, 0);
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <b>{t.levels.cleared(d(String(cleared)), d(String(levels.length)))}</b>
        <span className="flex items-center gap-1 font-bold text-accent">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={STAR} /></svg>
          <bdi>{d(String(stars))}</bdi>
        </span>
      </div>
      <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label={t.levels.title}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((100 * played) / Math.max(1, total))}>
        <div className="h-full rounded-full bg-accent" style={{ width: `${(100 * played) / Math.max(1, total)}%` }} />
      </div>
      <p className="mt-1 text-end text-xs text-muted">{t.levels.minutes(d(String(Math.round(played / 60000))), d(String(Math.round(total / 60000))))}</p>
    </div>
  );
}

/** The treasure chest at the end of the road: opens on a full run (Full 50 badge). */
export function LevelChest({ state }: { state: "locked" | "open" | "next" }) {
  const { t } = useI18n();
  const open = state === "open";
  return (
    <div className={`flex items-center gap-3 rounded-[22px] border-2 bg-[#2a2116] p-3 shadow-[0_6px_0_#0b0c0e] ${open ? "border-accent" : "border-[#3a2e1c]"}`}>
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden className={`shrink-0 ${open ? "fq-wiggle" : ""}`}>
        <rect x="8" y="24" width="40" height="24" rx="4" fill="#9a6a1f" stroke="#f5b14c" strokeWidth="2.5" />
        <path d={open ? "M8 24 L14 6 L48 10 L48 24 Z" : "M8 24 Q28 8 48 24 Z"} fill="#b88130" stroke="#f5b14c" strokeWidth="2.5" strokeLinejoin="round" />
        <rect x="24" y="28" width="8" height="10" rx="2" fill="#f5b14c" />
      </svg>
      <div className="min-w-0">
        <p className="font-extrabold">{open ? t.levels.chestOpen : t.levels.chestTitle}</p>
        {!open && <p className="text-sm text-[#d9c5a3]">{state === "locked" ? t.levels.chestLocked : t.levels.chestNext}</p>}
      </div>
    </div>
  );
}

/**
 * Compact level strip (D-90): one coloured tile per level with its stars —
 * the whole run at a glance, no reading needed. Status is spoken, not shown.
 */
export function LevelStrip({ levels, ended = false }: { levels: LevelState[]; ended?: boolean }) {
  const { t } = useI18n();
  return (
    <ol className="flex flex-wrap justify-center gap-2" aria-label={t.levels.title}>
      {levels.map((l) => {
        const locked = l.status === "locked";
        const now = l.status === "current";
        const statusText = locked && ended ? t.levels.status.notReached : t.levels.status[l.status];
        return (
          <li key={l.blockIndex} className={`flex w-16 flex-col items-center gap-1 rounded-2xl p-1 ${now ? "fq-level-now bg-surface" : ""}`}>
            <span aria-hidden className={`relative flex size-13 items-center justify-center rounded-2xl text-2xl ${locked ? "opacity-35" : ""}`}
              style={{ background: LEVEL_COLOR[l.kind], boxShadow: "inset 0 -4px 0 rgb(0 0 0 / 0.25)" }}>
              {LEVEL_ICON[l.kind]}
              {l.status === "cleared" && (
                <span className="absolute -end-1 -top-1 flex size-6 items-center justify-center rounded-full bg-accent text-accent-ink">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg>
                </span>
              )}
            </span>
            <Stars n={l.stars} size={13} />
            <span className="sr-only">{l.title}: {statusText}</span>
          </li>
        );
      })}
    </ol>
  );
}
