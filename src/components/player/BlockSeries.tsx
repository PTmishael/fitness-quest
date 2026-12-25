"use client";

import { useEffect, useRef } from "react";
import type { TimelineItem } from "@/lib/types";
import { SIGNAL_VAR, type Signal } from "@/lib/signals";
import { useI18n } from "../I18nProvider";
import { ExerciseMedia } from "../ExerciseMedia";

/** The exercises of the block (and round) you're in: done, now, next (D-96). */
export function blockSeries(tl: TimelineItem[], idx: number) {
  const item = tl[idx];
  if (!item) return [];
  const list = tl.filter((x) => x.blockIndex === item.blockIndex && x.round === item.round && x.type !== "rest");
  const nextIdx = list.find((x) => x.index > idx)?.index;
  return list.map((x) => ({ item: x, state: x.index === idx ? "now" as const : x.index < idx ? "done" as const : x.index === nextIdx ? "next" as const : "later" as const }));
}

export function CornerTimer({ remainingMs, durationMs, signal }: { remainingMs: number; durationMs: number; signal: Signal }) {
  const { t, d } = useI18n();
  const R = 42, C = 2 * Math.PI * R;
  const frac = durationMs > 0 ? Math.max(0, Math.min(1, remainingMs / durationMs)) : 0;
  const secs = Math.ceil(remainingMs / 1000);
  const color = SIGNAL_VAR[signal];
  return (
    <div className="relative size-20 shrink-0 sm:size-24">
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--color-surface-2)" strokeWidth="9" />
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="9" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - frac)}
          className={signal === "rest" ? "fq-pulse" : undefined} style={{ stroke: color, transition: "stroke-dashoffset 120ms linear" }} data-signal={signal} />
      </svg>
      <span role="timer" aria-label={t.sim.secondsLeft(String(secs))}
        className="absolute inset-0 flex items-center justify-center text-3xl font-black tabular-nums sm:text-4xl" style={{ color }}>
        {d(String(secs))}
      </span>
    </div>
  );
}

type Entry = ReturnType<typeof blockSeries>[number];

/** Desktop / tablet: a list down the side. Phone: a strip under the header. */
export function BlockSeries({ entries, title, onOpenMap, variant }: { entries: Entry[]; title: string; onOpenMap: () => void; variant: "side" | "strip" }) {
  const { t } = useI18n();
  const strip = useRef<HTMLOListElement>(null);
  const nowKey = entries.find((e) => e.state === "now" || e.state === "next")?.item.index;
  useEffect(() => {
    // Keep the current exercise in view, sideways only (never scrolls the page).
    const ol = strip.current;
    const li = ol?.querySelector<HTMLElement>("[data-focus='1']");
    if (ol && li) ol.scrollTo({ left: li.offsetLeft - ol.clientWidth / 2 + li.clientWidth / 2, behavior: "smooth" });
  }, [nowKey]);
  if (!entries.length) return null;
  const tag = (e: Entry) => e.state === "next" ? t.player.nextTag : e.state === "done" ? t.player.doneTag : null;

  if (variant === "strip") {
    return (
      <nav aria-label={t.player.thisBlock} className="w-full">
        <button type="button" onClick={onOpenMap} className="mb-1 flex min-h-10 items-center gap-2 text-sm font-bold text-muted">
          <span aria-hidden>🗺️</span><span className="min-w-0 break-words text-start">{title}</span>
        </button>
        <ol ref={strip} className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
          {entries.map((e) => (
            <li key={e.item.index} data-focus={e.item.index === nowKey ? "1" : undefined} aria-current={e.state === "now" ? "step" : undefined}
              className={`flex min-h-12 shrink-0 items-center gap-1.5 rounded-2xl border-2 px-3 text-sm font-bold ${e.state === "now" ? "border-accent bg-accent/15" : e.state === "next" ? "border-line bg-surface" : "border-transparent bg-surface"} ${e.state === "done" ? "opacity-50" : ""}`}>
              {e.state === "done" ? <span aria-hidden>✓</span> : e.item.emoji && <span aria-hidden>{e.item.emoji}</span>}
              <span className="whitespace-nowrap">{e.item.name}</span>
              {e.state === "next" && <span className="rounded-full bg-accent px-2 text-xs text-canvas">{t.player.nextTag}</span>}
            </li>
          ))}
        </ol>
      </nav>
    );
  }
  return (
    <nav aria-label={t.player.thisBlock} className="flex flex-col gap-2">
      <button type="button" onClick={onOpenMap} className="flex min-h-12 items-center gap-2 text-start font-bold">
        <span aria-hidden>🗺️</span><span className="min-w-0">{title}</span>
      </button>
      <ol className="flex flex-col gap-2">
        {entries.map((e) => (
          <li key={e.item.index} aria-current={e.state === "now" ? "step" : undefined}
            className={`flex min-h-14 items-center gap-3 rounded-2xl border-2 p-2 ${e.state === "now" ? "border-accent bg-accent/15" : "border-transparent bg-surface"} ${e.state === "done" ? "opacity-50" : ""}`}>
            {e.item.mediaUrl ? <ExerciseMedia url={e.item.mediaUrl} name={e.item.name} size="thumb" />
              : <span aria-hidden className="flex h-12 w-16 shrink-0 items-center justify-center text-2xl">{e.item.emoji ?? "•"}</span>}
            <span className="min-w-0 grow">
              <span className="block font-bold leading-tight break-words">{e.item.name}</span>
              {tag(e) && <span className={`text-sm font-bold ${e.state === "next" ? "text-accent" : "text-muted"}`}>{e.state === "done" ? "✓ " : ""}{tag(e)}</span>}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
