"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BeatGame } from "../player/BeatGame";
import { indexAt, formatClock, timelineTotalMs } from "@/lib/timeline";
import { signalFor } from "@/lib/signals";
import type { TimelineItem } from "@/lib/types";
import { useI18n } from "../I18nProvider";
import { PlayerFrame } from "../PlayerFrame";
import { KIND_COLOR } from "./kindColors";

const SPEEDS = [1, 4, 16, 60];

/** Preview the session (§2): play, fast-forward, scrub, skip. Local clock only — no XP, no audio. */
export function Simulator({ timeline, onClose }: { timeline: TimelineItem[]; onClose: () => void }) {
  const { t, d, dir } = useI18n();
  const total = useMemo(() => timelineTotalMs(timeline), [timeline]);
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = now - last; last = now;
      setPos((p) => {
        const n = Math.min(total, p + dt * speed);
        if (n >= total) setPlaying(false);
        return n;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, total]);

  const ended = pos >= total;
  // The beat game reads the clock on every frame; in the simulator that's the scrubbed position.
  const posRef = useRef(pos);
  posRef.current = pos;
  const simPos = useCallback(() => posRef.current, []);
  const idx = indexAt(timeline, pos);
  const item = ended ? undefined : timeline[idx];
  const next = ended ? undefined : timeline[idx + 1];
  const remaining = item ? item.startMs + item.durationS * 1000 - pos : 0;

  const go = (p: number) => setPos(Math.max(0, Math.min(total, p)));
  const prevStep = () => {
    const cur = timeline[idx];
    // like a music player: first restart the current step, then go back one
    go(pos - cur.startMs > 1500 || idx === 0 ? cur.startMs : timeline[idx - 1].startMs);
  };
  const nextStep = () => go(timeline[idx].startMs + timeline[idx].durationS * 1000);
  const nextBlock = () => {
    const nb = timeline.find((e) => e.blockIndex > timeline[idx].blockIndex);
    go(nb ? nb.startMs : total);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement)) {
        e.preventDefault(); setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Block segments for the scrub strip.
  const segments = useMemo(() => {
    const out: { kind: TimelineItem["blockKind"]; start: number; end: number; title: string }[] = [];
    for (const e of timeline) {
      const last = out[out.length - 1];
      if (last && timeline[e.index - 1]?.blockIndex === e.blockIndex) last.end = e.startMs + e.durationS * 1000;
      else out.push({ kind: e.blockKind, start: e.startMs, end: e.startMs + e.durationS * 1000, title: e.blockTitle });
    }
    return out;
  }, [timeline]);

  return (
    <div role="dialog" aria-modal="true" aria-label={t.sim.title} className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-canvas">
      <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-lg font-extrabold">{t.sim.title}</p>
          <p className="text-sm text-muted">{t.sim.simulatorNote}</p>
        </div>
        <button ref={closeRef} type="button" onClick={onClose} className="btn btn-secondary ms-auto shrink-0">{t.sim.close}</button>
      </div>

      <div className="mx-auto flex w-full max-w-3xl grow items-center px-4">
        {item && item.type !== "rest" && item.tempo
          ? <BeatGame item={item} tempo={item.tempo} positionAt={simPos} running={false} remainingMs={remaining} signal={signalFor(item, remaining, ended)} />
          : <PlayerFrame item={item} next={next} remainingMs={remaining} signal={signalFor(item, remaining, ended)} compact />}
      </div>

      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pb-6 pt-4">
        <div className="relative">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 flex h-3 -translate-y-1/2 overflow-hidden rounded-full" dir="ltr">
            {segments.map((s, i) => (
              <span key={i} style={{ width: `${((s.end - s.start) / total) * 100}%`, background: KIND_COLOR[s.kind] }}
                className="h-full border-e-2 border-canvas" />
            ))}
          </div>
          <input
            type="range" min={0} max={total} step={1000} value={Math.round(pos)} dir="ltr"
            onChange={(e) => go(Number(e.target.value))} aria-label={t.sim.scrub}
            aria-valuetext={`${formatClock(pos / 1000)} / ${formatClock(total / 1000)}`}
            className="relative h-14 w-full cursor-pointer appearance-none bg-transparent accent-[var(--color-ink)]"
          />
          <div className="flex justify-between text-sm tabular-nums text-muted" dir="ltr">
            <span>{d(formatClock(pos / 1000))}</span><span>{d(formatClock(total / 1000))}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" className="btn btn-secondary !px-4" onClick={prevStep} aria-label={t.sim.prevStep}>
            <span aria-hidden>{dir === "rtl" ? "⏭" : "⏮"}</span>
          </button>
          <button type="button" className="btn btn-primary min-w-32" onClick={() => (ended ? (go(0), setPlaying(true)) : setPlaying(!playing))}>
            {ended ? t.sim.restart : playing ? t.sim.pause : t.sim.play}
          </button>
          <button type="button" className="btn btn-secondary !px-4" onClick={nextStep} aria-label={t.sim.nextStep}>
            <span aria-hidden>{dir === "rtl" ? "⏮" : "⏭"}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={nextBlock}>{t.sim.nextBlock}</button>
        </div>
        <div role="group" aria-label={t.sim.speed} className="flex justify-center gap-2">
          {SPEEDS.map((s) => (
            <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)}
              className={`btn !min-h-12 !px-4 ${speed === s ? "btn-primary" : "btn-secondary"}`}>
              <bdi>{t.sim.speedX(d(String(s)))}</bdi>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
