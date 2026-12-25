"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { TimelineItem } from "@/lib/types";
import type { Signal } from "@/lib/signals";
import { SIGNAL_VAR } from "@/lib/signals";
import { beatAt, depthAt, segments, type Lane, type Phase, type Tempo } from "@/lib/tempo";
import { Figure } from "./Figure";
import { cues } from "@/lib/client/cueEngine";
import { useI18n } from "../I18nProvider";
import { ExerciseMedia } from "../ExerciseMedia";

/** Soft tints, not alarms (D-86): the beat should feel like breathing, not a test. */
export const PHASE_COLOR: Record<Phase, string> = { down: "#a78bfa", hold: "#5eead4", up: "#f9a8d4", reset: "#e2e8f0" };
const LANES: Lane[] = ["down", "hold", "up"];

function PhaseIcon({ p, size = 18 }: { p: Lane; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {p === "down" ? <path d="M12 4v15M6 13l6 6 6-6" /> : p === "up" ? <path d="M12 20V5M6 11l6-6 6 6" /> : <path d="M9 6v12M15 6v12" />}
    </svg>
  );
}

/**
 * The beat game (D-85): three lanes (down · pause · up). Each move is a soft,
 * see-through note as long as its seconds, falling at a calm pace. When a
 * note reaches the line it lights up (D-100): do that move until it has passed.
 * Main lifts add a pause standing tall between reps ("reset", no lane).
 */
export function BeatGame({ item, tempo, positionAt, running, remainingMs, signal, compact = false, altOpen, onToggleAlt, dimmed, note, hideTimer = false }: {
  item: TimelineItem;
  tempo: Tempo;
  positionAt: (now: number) => number;
  running: boolean;
  remainingMs: number;
  signal: Signal;
  compact?: boolean;
  altOpen?: boolean;
  onToggleAlt?: () => void;
  dimmed?: boolean;
  note?: string;
  /** Live player (D-96): timer in the corner, the game fills the screen. */
  hideTimer?: boolean;
}) {
  const { t, d } = useI18n();
  const durMs = item.durationS * 1000;
  // Start from the parent's clock (same on server and phone), then follow every frame.
  const [el, setEl] = useState(() => durMs - remainingMs);
  useEffect(() => {
    let raf = 0;
    const loop = () => { setEl(positionAt(Date.now()) - item.startMs); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [positionAt, item.startMs]);

  const segs = useMemo(() => segments(tempo, item.durationS, item.targetReps), [tempo, item.durationS, item.targetReps]);
  const b = beatAt(tempo, item.durationS, el, item.targetReps);
  const depth = depthAt(b);
  const color = b.finished ? "var(--color-muted)" : PHASE_COLOR[b.phase];

  // A quiet tick at each new move — not in the first moment of the step or the last 3.5 s (the beeps own those).
  const key = `${item.index}:${b.done}:${b.phase}:${b.finished}`;
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    const first = lastKey.current === null;
    lastKey.current = key;
    if (first || !running || dimmed || b.finished || b.phase === "reset" || el < 400 || el > durMs - 3500) return;
    cues.soft(b.phase);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Big on every screen (D-100): phones get tall lanes, computers grow with the window.
  const [vh, setVh] = useState(0);
  useEffect(() => {
    if (!hideTimer) return;
    const on = () => setVh(window.innerHeight);
    on(); window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [hideTimer]);
  const H = compact ? 120 : hideTimer ? Math.round(Math.min(340, Math.max(180, vh * (vh > 900 ? 0.32 : 0.27)))) : 170;
  const hitY = H - 26;
  const pxPerS = compact ? 26 : Math.round(36 * H / 170);
  const secs = Math.ceil(remainingMs / 1000);
  const word = b.finished ? t.beat.breathe : t.beat.phase[b.phase];

  return (
    <div className={`flex w-full ${hideTimer ? "max-w-4xl" : "max-w-md"} flex-col items-center gap-3 text-center ${dimmed ? "opacity-50" : ""}`}>
      <div className="flex w-full items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {item.mediaUrl && <ExerciseMedia url={item.mediaUrl} name={item.name} size="thumb" />}
          <div className="min-w-0 text-start">
            <p className="flex flex-wrap gap-1.5 text-sm font-bold">
              <span className="rounded-full px-2.5 py-0.5 text-canvas" style={{ background: SIGNAL_VAR[signal] }}>{t.sim.signals[signal]}</span>
              {item.side && <span className="rounded-full bg-ink px-2.5 py-0.5 text-canvas">{t.beat.side[item.side]}</span>}
            </p>
            <h2 className={`${hideTimer ? "text-2xl md:text-4xl" : "text-2xl"} font-extrabold leading-tight break-words`}>{item.name}</h2>
          </div>
        </div>
        {!hideTimer && <span role="timer" aria-label={t.sim.secondsLeft(String(secs))}
          className={`shrink-0 text-4xl font-black tabular-nums ${signal === "rest" ? "fq-pulse" : ""}`} style={{ color: SIGNAL_VAR[signal] }}>
          {d(String(secs))}
        </span>}
      </div>

      <div className="grid w-full grid-cols-3 gap-2 md:gap-3" role="img" aria-label={t.beat.tempo(d(String(tempo.down)), d(String(tempo.hold)), d(String(tempo.up)), tempo.rest ? d(String(tempo.rest)) : "")}>
        {LANES.map((p) => {
          const active = !b.finished && b.phase === p;
          const c = PHASE_COLOR[p];
          return (
            <div key={p} className="flex flex-col items-center gap-1.5">
              <span className="flex min-h-9 items-center gap-1 rounded-full px-3 text-sm font-extrabold transition-colors md:text-base"
                style={{ background: active ? c : `${c}1f`, color: active ? "#111315" : c }}>
                <PhaseIcon p={p} size={16} /><bdi>{t.levels.secs(d(String(tempo[p])))}</bdi>
              </span>
              <div className="relative w-full overflow-hidden rounded-3xl border-2 bg-surface" style={{ height: H, borderColor: active ? `${c}cc` : `${c}33` }}>
                {segs.filter((s) => s.phase === p).map((s) => {
                  const top = hitY - ((s.endMs - el) / 1000) * pxPerS;
                  const bottom = hitY - ((s.startMs - el) / 1000) * pxPerS;
                  if (bottom < -8 || top > H + 8) return null;
                  const on = el >= s.startMs && el < s.endMs;
                  return (
                    <div key={`${s.rep}-${s.phase}`} data-lit={on ? "1" : undefined}
                      className="absolute inset-x-2 flex items-center justify-center rounded-2xl border-2 transition-[background,box-shadow] duration-150"
                      style={{
                        top, height: bottom - top,
                        background: on ? c : `${c}26`, borderColor: on ? "#ffffff" : `${c}66`, color: on ? "#111315" : c,
                        boxShadow: on ? `0 0 0 3px ${c}66, 0 0 28px 6px ${c}` : "none",
                      }}>
                      {bottom - top > 30 && <PhaseIcon p={p} size={on ? 22 : 16} />}
                    </div>
                  );
                })}
                <div className="absolute inset-x-1.5 h-1.5 rounded-full" style={{ top: hitY - 3, background: active ? c : `${c}55`, boxShadow: active ? `0 0 14px ${c}` : "none" }} />
              </div>
            </div>
          );
        })}
      </div>

      <div className={`grid w-full items-center gap-3 ${hideTimer && !compact && item.mediaUrl ? "grid-cols-2 md:grid-cols-3" : "grid-cols-2"}`}>
        {hideTimer && !compact && item.mediaUrl && <div className="hidden justify-center md:flex"><ExerciseMedia url={item.mediaUrl} name={item.name} size="md" /></div>}
        {compact ? <span /> : <Figure name={item.name} depth={depth} rising={b.phase === "up"} color={color} className={hideTimer ? "h-28 w-full md:h-48" : undefined} />}
        <div className="flex flex-col items-center gap-2">
          <p aria-live="polite" className={`${hideTimer ? "text-4xl md:text-6xl" : "text-4xl"} font-extrabold leading-none`} style={{ color }}>{word}</p>
          <p dir="ltr" className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-surface px-5" aria-label={t.beat.reps(d(String(b.done)), d(String(b.total)))}>
            <span className="text-3xl font-black tabular-nums">{d(String(b.done))}</span>
            <span className="text-xl text-muted">/ {d(String(b.total))}</span>
          </p>
        </div>
      </div>
      {item.alt && (
        <button type="button" onClick={onToggleAlt} aria-expanded={!!altOpen}
          className={`btn ${altOpen ? "btn-primary" : "btn-secondary"} w-full whitespace-normal`}>
          {t.sim.altLabel}{altOpen ? `: ${item.alt}` : ""}
        </button>
      )}
      {note && <p role="status" className="max-w-md rounded-2xl bg-surface px-4 py-2 font-bold">{note}</p>}
    </div>
  );
}
