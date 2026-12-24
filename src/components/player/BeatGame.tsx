"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { TimelineItem } from "@/lib/types";
import type { Signal } from "@/lib/signals";
import { SIGNAL_VAR } from "@/lib/signals";
import { beatAt, depthAt, moveFor, segments, type Phase, type Tempo } from "@/lib/tempo";
import { cues } from "@/lib/client/cueEngine";
import { useI18n } from "../I18nProvider";
import { ExerciseMedia } from "../ExerciseMedia";

/** Soft tints, not alarms (D-86): the beat should feel like breathing, not a test. */
export const PHASE_COLOR: Record<Phase, string> = { down: "#a78bfa", hold: "#5eead4", up: "#f9a8d4" };
const LANES: Phase[] = ["down", "hold", "up"];

function PhaseIcon({ p, size = 18 }: { p: Phase; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {p === "down" ? <path d="M12 4v15M6 13l6 6 6-6" /> : p === "up" ? <path d="M12 20V5M6 11l6-6 6 6" /> : <path d="M9 6v12M15 6v12" />}
    </svg>
  );
}

type Pt = [number, number];
const mix = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const line = (a: Pt, b: Pt) => `M${a[0].toFixed(1)} ${a[1].toFixed(1)} L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;

/** Side-view stick figures. Feet (and hands, for push-ups) stay put; the body moves with the beat. */
const SQUAT = {
  up: { head: [158, 24], sh: [158, 50], hip: [160, 104], knee: [161, 142], ankle: [160, 180], toe: [184, 180], hand: [166, 104] },
  down: { head: [176, 66], sh: [166, 84], hip: [126, 126], knee: [170, 130], ankle: [160, 180], toe: [184, 180], hand: [214, 92] },
} as const;
const PUSH = {
  up: { head: [244, 92], sh: [222, 106], elbow: [222, 143], hand: [222, 180], hip: [132, 140], foot: [40, 178] },
  down: { head: [250, 138], sh: [226, 150], elbow: [196, 158], hand: [222, 180], hip: [132, 162], foot: [40, 178] },
} as const;

function Figure({ name, depth, color }: { name: string; depth: number; color: string }) {
  const move = moveFor(name);
  const face = (h: Pt) => (
    <g stroke="none" fill={color}>
      <circle cx={h[0] - 5} cy={h[1] - 3} r={2.2} /><circle cx={h[0] + 5} cy={h[1] - 3} r={2.2} />
      <path d={`M${h[0] - 6} ${h[1] + 4} Q${h[0]} ${h[1] + 10} ${h[0] + 6} ${h[1] + 4}`} fill="none" stroke={color} strokeWidth={2.5} />
    </g>
  );
  let body: React.ReactNode;
  if (move === "squat") {
    const P = Object.fromEntries(Object.keys(SQUAT.up).map((k) => [k, mix(SQUAT.up[k as keyof typeof SQUAT.up] as unknown as Pt, SQUAT.down[k as keyof typeof SQUAT.down] as unknown as Pt, depth)])) as Record<keyof typeof SQUAT.up, Pt>;
    body = <>
      <path d={[line(P.sh, P.hip), line(P.hip, P.knee), line(P.knee, P.ankle), line(P.ankle, P.toe), line(P.sh, P.hand)].join(" ")} />
      <circle cx={P.head[0]} cy={P.head[1]} r={14} />{face(P.head)}
    </>;
  } else if (move === "pushup") {
    const P = Object.fromEntries(Object.keys(PUSH.up).map((k) => [k, mix(PUSH.up[k as keyof typeof PUSH.up] as unknown as Pt, PUSH.down[k as keyof typeof PUSH.down] as unknown as Pt, depth)])) as Record<keyof typeof PUSH.up, Pt>;
    body = <>
      <path d={[line(P.foot, P.hip), line(P.hip, P.sh), line(P.sh, P.elbow), line(P.elbow, P.hand)].join(" ")} />
      <circle cx={P.head[0]} cy={P.head[1]} r={13} />{face(P.head)}
    </>;
  } else {
    // Any other move: a breathing circle that shrinks on "down" and grows on "up".
    body = <circle cx={150} cy={95} r={70 - 30 * depth} strokeWidth={6} fill={`${color}22`} />;
  }
  return (
    <svg viewBox="0 0 300 190" className="h-28 w-full sm:h-40" aria-hidden
      fill="none" stroke={color} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round">
      {move && <line x1={10} y1={183} x2={290} y2={183} stroke="var(--color-line)" strokeWidth={3} />}
      {body}
    </svg>
  );
}

/**
 * The beat game (D-85): three lanes (down · pause · up). Each move is a soft,
 * see-through note as long as its seconds, falling at a calm pace. When a
 * note reaches the line, do that move until the note has passed.
 */
export function BeatGame({ item, tempo, positionAt, running, remainingMs, signal, compact = false, altOpen, onToggleAlt, dimmed, note }: {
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
    if (first || !running || dimmed || b.finished || el < 400 || el > durMs - 3500) return;
    cues.soft(b.phase);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const H = compact ? 120 : 170;
  const hitY = H - 24;
  const pxPerS = compact ? 26 : 36;
  const secs = Math.ceil(remainingMs / 1000);

  return (
    <div className={`flex w-full max-w-md flex-col items-center gap-3 text-center ${dimmed ? "opacity-50" : ""}`}>
      <div className="flex w-full items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {item.mediaUrl ? <ExerciseMedia url={item.mediaUrl} name={item.name} size="thumb" /> : item.emoji && <span aria-hidden className="text-3xl">{item.emoji}</span>}
          <div className="min-w-0 text-start">
            <p className="text-sm font-bold"><span className="rounded-full px-2.5 py-0.5 text-canvas" style={{ background: SIGNAL_VAR[signal] }}>{t.sim.signals[signal]}</span></p>
            <h2 className="text-2xl font-extrabold leading-tight break-words">{item.name}</h2>
          </div>
        </div>
        <span role="timer" aria-label={t.sim.secondsLeft(String(secs))}
          className={`shrink-0 text-4xl font-black tabular-nums ${signal === "rest" ? "fq-pulse" : ""}`} style={{ color: SIGNAL_VAR[signal] }}>
          {d(String(secs))}
        </span>
      </div>

      <div className="grid w-full grid-cols-3 gap-2" role="img" aria-label={t.beat.tempo(d(String(tempo.down)), d(String(tempo.hold)), d(String(tempo.up)))}>
        {LANES.map((p) => {
          const active = !b.finished && b.phase === p;
          const c = PHASE_COLOR[p];
          return (
            <div key={p} className="flex flex-col items-center gap-1.5">
              <span className="flex min-h-9 items-center gap-1 rounded-full px-3 text-sm font-extrabold transition-colors"
                style={{ background: active ? c : `${c}1f`, color: active ? "#111315" : c }}>
                <PhaseIcon p={p} size={16} /><bdi>{t.levels.secs(d(String(tempo[p])))}</bdi>
              </span>
              <div className="relative w-full overflow-hidden rounded-3xl border-2 bg-surface" style={{ height: H, borderColor: active ? `${c}99` : `${c}33` }}>
                {segs.filter((s) => s.phase === p).map((s) => {
                  const top = hitY - ((s.endMs - el) / 1000) * pxPerS;
                  const bottom = hitY - ((s.startMs - el) / 1000) * pxPerS;
                  if (bottom < -8 || top > H + 8) return null;
                  const on = el >= s.startMs && el < s.endMs;
                  return (
                    <div key={`${s.rep}-${s.phase}`} className="absolute inset-x-2 flex items-center justify-center rounded-2xl border-2"
                      style={{ top, height: bottom - top, background: on ? `${c}59` : `${c}26`, borderColor: on ? `${c}cc` : `${c}66`, color: c }}>
                      {bottom - top > 30 && <PhaseIcon p={p} size={16} />}
                    </div>
                  );
                })}
                <div className="absolute inset-x-1.5 h-1.5 rounded-full" style={{ top: hitY - 3, background: active ? c : `${c}55` }} />
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid w-full grid-cols-2 items-center gap-3">
        {compact ? <span /> : <Figure name={item.name} depth={depth} color={color} />}
        <div className="flex flex-col items-center gap-2">
          <p aria-live="polite" className="text-4xl font-extrabold leading-none" style={{ color }}>
            {b.finished ? t.beat.breathe : t.beat.phase[b.phase]}
          </p>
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
