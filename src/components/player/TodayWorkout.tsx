"use client";

import { useEffect, useRef } from "react";
import type { TimelineItem } from "@/lib/types";
import { tempoLabel } from "@/lib/tempo";
import { useI18n } from "../I18nProvider";

/** Every exercise of the workout once, grouped by block: name, sets × time or reps, tempo (D-103). */
export function workoutPlan(tl: TimelineItem[]) {
  const blocks: { title: string; index: number; rows: TimelineItem[] }[] = [];
  for (const x of tl) {
    if (x.type === "rest" || x.round !== 1) continue;
    let b = blocks.find((y) => y.index === x.blockIndex);
    if (!b) { b = { title: x.blockTitle, index: x.blockIndex, rows: [] }; blocks.push(b); }
    b.rows.push(x);
  }
  return blocks;
}

export function TodayWorkout({ tl, currentStepId, onClose, extra }: {
  tl: TimelineItem[]; currentStepId: string | null; onClose: () => void;
  /** Phone only: the sound and TV buttons live here, off the main screen. */
  extra?: React.ReactNode;
}) {
  const { t, d } = useI18n();
  const plan = workoutPlan(tl);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = list.current?.querySelector<HTMLElement>("[aria-current]");
    el?.scrollIntoView({ block: "center" });
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const amount = (x: TimelineItem) => x.type === "reps" && x.targetReps
    ? t.player.setsReps(d(String(x.rounds)), d(String(x.targetReps)))
    : t.player.setsTime(d(String(x.rounds)), d(String(x.durationS)));
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="today-title" onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-xl flex-col rounded-t-3xl bg-surface pb-[env(safe-area-inset-bottom)] [animation:fq-rise_200ms_ease-out]">
        <div className="flex items-center gap-2 px-5 pb-2 pt-4">
          <h2 id="today-title" className="grow text-xl font-extrabold">{t.player.today}</h2>
          <button type="button" onClick={onClose} aria-label={t.media.close} className="inline-flex size-14 items-center justify-center rounded-full bg-surface-2 text-xl">✕</button>
        </div>
        <div ref={list} className="overflow-y-auto px-5 pb-4">
          {plan.map((b) => (
            <section key={b.index} className="mb-3">
              <h3 className="mb-1 text-sm font-bold uppercase tracking-wide text-muted">{b.title}</h3>
              <ul className="flex flex-col gap-1.5">
                {b.rows.map((x) => (
                  <li key={x.index} aria-current={x.stepId === currentStepId ? "step" : undefined}
                    className={`flex min-h-14 flex-wrap items-center gap-x-3 gap-y-0.5 rounded-2xl px-3 py-2 ${x.stepId === currentStepId ? "bg-accent/20 ring-2 ring-accent" : "bg-surface-2"}`}>
                    <span className="min-w-0 grow font-bold break-words">{x.name}{x.side ? ` · ${t.beat.side[x.side]}` : ""}</span>
                    <bdi className="text-sm text-muted tabular-nums">{amount(x)}</bdi>
                    {x.tempo && <bdi dir="ltr" className="rounded-full bg-canvas px-2.5 py-0.5 text-sm font-bold tabular-nums">{tempoLabel(x.tempo, d)}</bdi>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {extra && <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-3">{extra}</div>}
        </div>
      </div>
    </div>
  );
}
