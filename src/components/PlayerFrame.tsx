"use client";

import { useState } from "react";
import { SIGNAL_VAR, type Signal } from "@/lib/signals";
import type { TimelineItem } from "@/lib/types";
import { useI18n } from "./I18nProvider";
import { ExerciseMedia } from "./ExerciseMedia";

/**
 * The one dominant element of a session (§4): exercise name, a huge countdown
 * ring that shrinks and changes colour, and the next exercise. Pure view —
 * the simulator and the live player both drive it from a position.
 */
export function PlayerFrame({ item, next, remainingMs, signal, compact = false, altOpen: altOpenProp, onToggleAlt, dimmed, note, hideTimer = false }: {
  item: TimelineItem | undefined;
  next: TimelineItem | undefined;
  remainingMs: number;
  signal: Signal;
  compact?: boolean;
  /** Controlled "Modify" state (the player lifts it so a swipe can toggle it). */
  altOpen?: boolean;
  onToggleAlt?: () => void;
  /** Skipped by the athlete: keep the clock, dim the work. */
  dimmed?: boolean;
  note?: string;
  /** Live player (D-96): the timer sits in the top corner, the exercise fills the screen. */
  hideTimer?: boolean;
}) {
  const { t, d } = useI18n();
  const [showAlt, setShowAlt] = useState<string | null>(null);
  const color = SIGNAL_VAR[signal];
  const R = 88, C = 2 * Math.PI * R;
  const frac = item ? Math.max(0, Math.min(1, remainingMs / (item.durationS * 1000))) : 0;
  const secs = Math.ceil(remainingMs / 1000);
  const altOpen = item?.alt ? (altOpenProp ?? showAlt === item.stepId) : false;
  const toggleAlt = () => (onToggleAlt ? onToggleAlt() : setShowAlt(altOpen ? null : item?.stepId ?? null));
  // During a rest, show what's coming so people can get set up.
  const mediaItem = item?.type === "rest" ? next : item;
  const hasMedia = !!mediaItem?.mediaUrl;

  if (!item) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-10 text-center">
        <p className="text-4xl font-extrabold">{t.sim.finished}</p>
      </div>
    );
  }
  return (
    <div className={`flex w-full flex-col items-center gap-4 text-center ${dimmed ? "opacity-50" : ""}`}>
      <p className="flex flex-wrap items-center justify-center gap-2 text-sm font-bold text-muted">
        <span className="rounded-full px-3 py-1 text-canvas" style={{ background: color }}>{t.sim.signals[signal]}</span>
        <span>{item.blockTitle}</span>
        {item.rounds > 1 && <span>· {t.sim.round(d(String(item.round)), d(String(item.rounds)))}</span>}
      </p>
      <h2 className={`font-extrabold leading-tight ${compact ? "text-3xl" : "text-4xl sm:text-6xl"}`}>
        {item.emoji && <span aria-hidden className="me-2">{item.emoji}</span>}
        {item.type === "rest" ? t.sim.rest : item.name}
      </h2>
      {hasMedia && mediaItem && <ExerciseMedia url={mediaItem.mediaUrl} name={mediaItem.name} size={compact ? "sm" : hideTimer ? "lg" : item.type === "rest" ? "sm" : "md"} />}
      {hideTimer && item.type === "reps" && item.targetReps && <p className="rounded-full bg-surface px-4 py-1.5 font-bold">{t.sim.target(d(String(item.targetReps)))}</p>}
      {hideTimer && item.type === "hold" && <p className="rounded-full bg-surface px-4 py-1.5 font-bold">{t.sim.hold}</p>}

      {!hideTimer && <div className={`relative ${compact ? "size-56" : hasMedia ? "size-56 sm:size-72" : "size-64 sm:size-80"}`}>
        <svg viewBox="0 0 200 200" className="size-full -rotate-90" aria-hidden>
          <circle cx="100" cy="100" r={R} fill="none" stroke="var(--color-surface-2)" strokeWidth="14" />
          <circle
            cx="100" cy="100" r={R} fill="none" strokeWidth="14" strokeLinecap="round"
            strokeDasharray={C} strokeDashoffset={C * (1 - frac)}
            className={signal === "rest" ? "fq-pulse" : undefined}
            style={{ stroke: color, transition: "stroke-dashoffset 120ms linear" }}
            data-signal={signal}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span role="timer" aria-label={t.sim.secondsLeft(String(secs))}
            className={`font-extrabold tabular-nums leading-none ${compact ? "text-7xl" : "text-8xl sm:text-9xl"}`} style={{ color }}>
            {d(String(secs))}
          </span>
          {item.type === "reps" && item.targetReps && <span className="mt-2 font-bold text-muted">{t.sim.target(d(String(item.targetReps)))}</span>}
          {item.type === "hold" && <span className="mt-2 font-bold text-muted">{t.sim.hold}</span>}
        </div>
      </div>}

      {note && <p role="status" className="max-w-md rounded-2xl bg-surface px-4 py-2 font-bold">{note}</p>}
      {item.cue && <p className="max-w-md text-lg">{item.cue}</p>}
      {item.alt && (
        <button type="button" onClick={toggleAlt}
          className={`btn ${altOpen ? "btn-primary" : "btn-secondary"} max-w-full whitespace-normal`} aria-expanded={!!altOpen}>
          {t.sim.altLabel}{altOpen ? `: ${item.alt}` : ""}
        </button>
      )}
      {(!hideTimer || item.type === "rest") && (
        <p className={hideTimer ? "text-2xl font-bold" : "text-lg text-muted"}>
          {next ? t.sim.next(next.type === "rest" ? t.sim.rest : next.name) : t.sim.last}
        </p>
      )}
    </div>
  );
}
