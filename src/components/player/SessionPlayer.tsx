"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { controlClassAction } from "@/app/coach/actions";
import { completeAction, reportRepsAction, skipStepAction } from "@/app/play/actions";
import { cues, stopSpeech, unlockAudio } from "@/lib/client/cueEngine";
import { useSessionClock } from "@/lib/client/useSessionClock";
import { useWakeLock } from "@/lib/client/useWakeLock";
import { cuesBetween, type Cue } from "@/lib/cueplan";
import { signalFor, SIGNAL_VAR } from "@/lib/signals";
import { formatClock, indexAt } from "@/lib/timeline";
import type { ControlAction } from "@/lib/server/backend";
import type { PlayerView } from "@/lib/types";
import { useI18n } from "../I18nProvider";
import { PlayerFrame } from "../PlayerFrame";
import { CueToggles } from "./CueToggles";
import { RepButton } from "./RepButton";

const TICK_MS = 100;

/**
 * The heart of the app (§4). Renders the server clock, fires cues on the
 * transitions it crosses, and offers one-tap controls. Two roles:
 *   athlete — personal "skip this one", reps, End session (never asks twice)
 *   host    — pause / resume / skip exercise / skip block / end class
 */
export function SessionPlayer({ view, role, initialTv }: { view: PlayerView; role: "athlete" | "host"; initialTv: boolean }) {
  const { t, d, locale } = useI18n();
  const router = useRouter();
  const { state, positionAt, apply } = useSessionClock(view.state.id, view.state);
  const tl = view.timeline;
  const [pos, setPos] = useState(() => view.state.positionMs);
  const [tv, setTv] = useState(initialTv);
  const [altFor, setAltFor] = useState<number | null>(null);
  const [skipped, setSkipped] = useState<Set<number>>(new Set());
  const [reps, setReps] = useState<Record<number, number>>({});
  const [ending, setEnding] = useState(false);
  const [lateNote, setLateNote] = useState(view.joinedOffsetMs > 0 && role === "athlete");
  const [busy, setBusy] = useState(false);
  const prevPos = useRef<number | null>(null);
  const finishing = useRef(false);
  const lastIdx = useRef<number | null>(null);
  const repsRef = useRef(reps);
  repsRef.current = reps;

  const live = state.status === "live" || state.status === "paused";
  useWakeLock(live && !ending);
  const lang = locale === "ar" ? "ar-SA" : "en-US";

  const fire = useCallback((c: Cue) => {
    if (c.kind === "beep") cues.beep(c.final);
    else if (c.kind === "chime") cues.chime();
    else if (c.kind === "low") cues.low();
    else {
      const v = t.voice;
      const text = c.line === "start" ? v.start(c.name!) : c.line === "next" ? v.next(c.name!)
        : c.line === "restNext" ? v.restNext(c.name!) : c.line === "halfway" ? v.halfway
        : c.line === "ten" ? v.ten : c.line === "rest" ? v.rest : v.done;
      cues.say(text, lang);
    }
  }, [t, lang]);

  // Reps are reported once per step, when the step is left (never per tap).
  const flushReps = useCallback((idx: number | null) => {
    if (idx === null || role !== "athlete") return;
    const n = repsRef.current[idx];
    if (n > 0) void reportRepsAction(state.id, idx, n);
  }, [role, state.id]);

  const finish = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    setEnding(true);
    stopSpeech();
    if (role === "host") {
      apply(await controlClassAction(state.id, "end"));
      router.refresh();
      return;
    }
    flushReps(lastIdx.current);
    await completeAction(state.id); // server computes XP from the server clock
    router.replace(`/play/${state.id}/summary`);
  }, [role, state.id, apply, router, flushReps]);

  // Clock tick: render + cues.
  useEffect(() => {
    const id = setInterval(() => {
      const p = positionAt(Date.now());
      // First tick after a fresh start counts as crossing 0:00 (so "Let's go" fires);
      // a late join / resume mid-session has no previous position → no cue storm.
      const prev = prevPos.current ?? (p < 1500 ? -1 : null);
      if (state.status === "live" && state.running && prev !== null) {
        for (const c of cuesBetween(tl, prev, p, state.totalMs)) fire(c);
      }
      prevPos.current = state.status === "live" ? p : null;
      setPos(p);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [positionAt, state.status, state.running, state.totalMs, tl, fire]);

  // Natural finish, or the class was ended by the host.
  useEffect(() => {
    if (state.status === "ended" && role === "athlete" && !view.finished) void finish();
    if (state.status === "live" && pos >= state.totalMs && state.totalMs > 0) void finish();
  }, [state.status, pos, state.totalMs, role, finish, view.finished]);

  useEffect(() => { if (lateNote) { const id = setTimeout(() => setLateNote(false), 6000); return () => clearTimeout(id); } }, [lateNote]);

  const ended = state.status === "ended" || pos >= state.totalMs;
  const idx = indexAt(tl, pos);
  const item = ended ? undefined : tl[idx];
  const next = ended ? undefined : tl[idx + 1];
  const remaining = item ? item.startMs + item.durationS * 1000 - pos : 0;
  const signal = state.status === "paused" ? "rest" : signalFor(item, remaining, ended);
  const progress = state.totalMs ? pos / state.totalMs : 0;
  const mineSkipped = skipped.has(idx);

  useEffect(() => {
    if (lastIdx.current !== null && lastIdx.current !== idx) flushReps(lastIdx.current);
    lastIdx.current = idx;
  }, [idx, flushReps]);

  const host = async (a: ControlAction) => {
    setBusy(true);
    apply(await controlClassAction(state.id, a));
    prevPos.current = null; // a jump: no cue storm
    setBusy(false);
  };
  const skipMine = () => {
    setSkipped((s) => new Set(s).add(idx));
    void skipStepAction(state.id, idx);
  };
  const toggleTv = () => {
    const nextTv = !tv;
    setTv(nextTv);
    const url = new URL(window.location.href);
    if (nextTv) url.searchParams.set("mode", "tv"); else url.searchParams.delete("mode");
    history.replaceState(null, "", url);
    if (nextTv) void document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };

  // Swipe sideways on the main area → show the low-impact alternative (§9).
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => { unlockAudio(); swipe.current = { x: e.clientX, y: e.clientY }; };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = swipe.current; swipe.current = null;
    if (!s || !item?.alt) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) setAltFor(altFor === idx ? null : idx);
  };

  const endLabel = role === "host" ? t.player.endClass : t.player.endSession;
  const endButton = (
    <button type="button" onClick={() => void finish()} disabled={ending}
      className="btn min-h-16 grow border-2 border-rest bg-rest/15 text-lg text-ink sm:grow-0 sm:px-10">
      {ending ? t.player.saving : endLabel}
    </button>
  );

  // ─────────────── TV / gym mode ───────────────
  if (tv) {
    return (
      <div className="fixed inset-0 z-40 flex flex-col bg-black p-[3vmin] text-white" onPointerDown={onPointerDown}>
        <div className="flex items-center gap-4 text-[2.4vmin] font-bold">
          <span className="truncate">{item?.blockTitle ?? view.workoutTitle}</span>
          {state.joinCode && <bdi className="ms-auto rounded-full bg-white/10 px-4 py-1 tabular-nums">{t.player.code(d(state.joinCode))}</bdi>}
          <span className={state.joinCode ? "" : "ms-auto"}>{t.player.athletes(state.participants)}</span>
          <button type="button" onClick={toggleTv} className="btn !min-h-12 bg-white/10 !px-4 text-[2vmin]">{t.player.exitTv}</button>
        </div>
        <div className="flex grow flex-col items-center justify-center text-center">
          {state.status === "lobby" ? (
            <p className="text-[6vmin] font-extrabold">{t.player.waiting}</p>
          ) : (
            <>
              <p className="max-w-full text-[7vmin] font-extrabold leading-tight" style={{ color: SIGNAL_VAR[signal] }}>
                {item ? (item.type === "rest" ? t.sim.rest : item.name) : t.sim.finished}
              </p>
              <p role="timer" className={`text-[30vmin] font-black leading-none tabular-nums ${signal === "rest" ? "fq-pulse" : ""}`} style={{ color: SIGNAL_VAR[signal] }}>
                {d(String(Math.ceil(remaining / 1000)))}
              </p>
              {next && <p className="text-[4vmin] font-bold text-white/80">{t.sim.next(next.type === "rest" ? t.sim.rest : next.name)}</p>}
              {state.status === "paused" && <p className="mt-4 text-[4vmin] font-bold text-prepare">{t.player.paused}</p>}
            </>
          )}
        </div>
        <div>
          <div className="mb-2 flex justify-between text-[2.4vmin] font-bold" dir="ltr">
            <span>{d(formatClock(pos / 1000))}</span><span>{t.player.classProgress}</span><span>{d(formatClock(state.totalMs / 1000))}</span>
          </div>
          <div role="progressbar" aria-label={t.player.classProgress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
            className="h-[3vmin] overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full" style={{ width: `${progress * 100}%`, background: SIGNAL_VAR[signal] }} />
          </div>
          {role === "athlete" && <div className="mt-3 flex justify-end">{endButton}</div>}
        </div>
      </div>
    );
  }

  // ─────────────── Standard layout ───────────────
  return (
    <div className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-canvas pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
      onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
      <header className="mx-auto flex w-full max-w-3xl items-center gap-2 px-4 pt-3">
        <div className="min-w-0 grow">
          <p className="truncate font-bold">{view.workoutTitle}</p>
          <p className="text-sm text-muted">
            {state.joinCode && <><bdi>{t.player.code(d(state.joinCode))}</bdi> · </>}{t.player.athletes(state.participants)}
          </p>
        </div>
        <CueToggles />
        <button type="button" onClick={toggleTv} aria-label={t.player.tvMode} title={t.player.tvMode}
          className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xl"><span aria-hidden>📺</span></button>
      </header>
      <div role="progressbar" aria-label={t.player.classProgress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
        className="mx-auto mt-3 h-1.5 w-full max-w-3xl px-4">
        <div className="h-full overflow-hidden rounded-full bg-surface-2">
          <div className="h-full" style={{ width: `${progress * 100}%`, background: SIGNAL_VAR[signal] }} />
        </div>
      </div>

      <main className="mx-auto flex w-full max-w-3xl grow flex-col items-center justify-center gap-4 px-4 py-4">
        {state.status === "lobby" ? (
          <div className="flex flex-col items-center gap-5 text-center">
            <h1 className="text-3xl font-extrabold">{view.workoutTitle}</h1>
            <p role="status" className="text-xl text-prepare">{t.player.waiting}</p>
            <p className="text-muted">{t.player.athletes(state.participants)}</p>
            <button type="button" className="btn btn-secondary" onClick={() => { unlockAudio(); cues.chime(); cues.say(t.voice.test, lang); }}>
              🔔 {t.player.soundCheck}
            </button>
            <p className="max-w-xs text-sm text-muted">{t.player.soundCheckHint}</p>
            {role === "host" && <button type="button" className="btn btn-primary text-xl" disabled={busy} onClick={() => void host("start")}>{t.host.start}</button>}
          </div>
        ) : state.status === "ended" && role === "host" ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <h1 className="text-4xl font-extrabold">{t.player.hostEnded}</h1>
            <Link href="/coach" className="btn btn-primary">{t.player.backToClasses}</Link>
          </div>
        ) : (
          <>
            {lateNote && <p role="status" className="rounded-2xl bg-cool/15 px-4 py-2 text-cool">{t.player.lateJoin}</p>}
            <PlayerFrame
              item={item} next={next} remainingMs={remaining} signal={signal}
              altOpen={altFor === idx} onToggleAlt={() => setAltFor(altFor === idx ? null : idx)}
              dimmed={mineSkipped}
              note={state.status === "paused" ? (role === "host" ? t.player.paused : t.player.pausedByCoach) : mineSkipped ? t.player.skippedMine : undefined}
            />
            {role === "athlete" && item?.type === "reps" && item.targetReps && !mineSkipped && (
              <RepButton count={reps[idx] ?? 0} target={item.targetReps} disabled={state.status !== "live"}
                onRep={() => setReps((r) => ({ ...r, [idx]: (r[idx] ?? 0) + 1 }))} />
            )}
          </>
        )}
      </main>

      {/* One-tap controls, always reachable. End never asks twice (§9). */}
      {!(state.status === "ended" && role === "host") && (
        <footer className="sticky bottom-0 mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 bg-canvas/95 px-4 py-3 backdrop-blur">
          {role === "host" && live && (
            <>
              {state.status === "live"
                ? <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void host("pause")}>{t.player.pause}</button>
                : <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void host("resume")}>{t.player.resume}</button>}
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void host("skip_step")}>{t.player.skipStep}</button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void host("skip_block")}>{t.player.skipBlock}</button>
            </>
          )}
          {role === "athlete" && live && item && item.type !== "rest" && !mineSkipped && (
            <button type="button" className="btn btn-secondary" onClick={skipMine}>{t.player.skipMine}</button>
          )}
          {(role === "athlete" || live) && endButton}
        </footer>
      )}
    </div>
  );
}
