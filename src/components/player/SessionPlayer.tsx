"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { controlClassAction } from "@/app/coach/actions";
import { choosePowerUpAction, completeAction, reportRepsAction, skipStepAction } from "@/app/play/actions";
import { activated, cues, stopSpeech, unlockAudio } from "@/lib/client/cueEngine";
import { useSessionClock } from "@/lib/client/useSessionClock";
import { useWakeLock } from "@/lib/client/useWakeLock";
import { notifyLeaderboard } from "@/lib/client/leaderboardLive";
import { cuesBetween, type Cue } from "@/lib/cueplan";
import { signalFor, SIGNAL_VAR } from "@/lib/signals";
import { formatClock, indexAt } from "@/lib/timeline";
import type { ControlAction } from "@/lib/server/backend";
import type { PlayerView, PowerUp } from "@/lib/types";
import { blockStartMs, EXTRA_REST_MS, offerFor } from "@/lib/powerups";
import { buildLevels, levelStates } from "@/lib/levels";
import { useI18n } from "../I18nProvider";
import { PlayerFrame } from "../PlayerFrame";
import { ExerciseMedia, preloadMedia } from "../ExerciseMedia";
import { ClassChat } from "./ClassChat";
import { CueToggles } from "./CueToggles";
import { RepButton } from "./RepButton";
import { PowerUpOffer } from "./PowerUpOffer";
import { LevelMapSheet } from "../levels/LevelMapSheet";
import { BeatGame, PHASE_COLOR } from "./BeatGame";
import { beatAt } from "@/lib/tempo";
import { BlockSeries, blockSeries, CornerTimer } from "./BlockSeries";
import { TodayWorkout } from "./TodayWorkout";
import { BrandLogo } from "../BrandLogo";

const TICK_MS = 100;
/** How long the coach has to change their mind after ending a class (D-98). */
const UNDO_MS = 10_000;
const POWER_UPS_ON = false;
/** Short messages float near the top, over the exercise, so they never push it under the buttons. */
const TOAST = "pointer-events-none fixed inset-x-4 top-32 z-30 mx-auto max-w-md rounded-2xl px-4 py-2 shadow-lg [animation:fq-rise_240ms_ease-out]";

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
  const [power, setPower] = useState<{ power: PowerUp; block: number } | null>(
    view.powerUp && view.powerUpBlock !== null ? { power: view.powerUp, block: view.powerUpBlock } : null);
  const [dismissedOffer, setDismissedOffer] = useState<number | null>(null);
  const [puBusy, setPuBusy] = useState(false);
  const [puMissed, setPuMissed] = useState(false);
  const [boostBanner, setBoostBanner] = useState(false);
  // Browsers only allow sound/voice after a tap; reloads mid-class lose it.
  const [soundReady, setSoundReady] = useState(true);
  useEffect(() => { setSoundReady(activated()); }, []);
  const seenBoosts = useRef(view.state.boosts ?? 0);
  const prevPos = useRef<number | null>(null);
  const finishing = useRef(false);
  const lastIdx = useRef<number | null>(null);
  const repsRef = useRef(reps);
  repsRef.current = reps;

  const live = state.status === "live" || state.status === "paused";
  const [endAsk, setEndAsk] = useState(false);
  const [todayOpen, setTodayOpen] = useState(false);
  // Athletes can't stop the shared class clock, so "Pause" pauses them: quiet cues, a resume card (D-105).
  const [myPause, setMyPause] = useState(false);
  const myPauseRef = useRef(false);
  myPauseRef.current = myPause;
  const [undo, setUndo] = useState<{ at: number; resume: boolean } | null>(null);
  const [, setNowTick] = useState(0);
  useWakeLock(live && !ending);
  const lang = locale === "ar" ? "ar-SA" : "en-US";

  const fire = useCallback((c: Cue) => {
    if (myPauseRef.current) return;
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

  const finish = useCallback(async (manual = false) => {
    if (finishing.current) return;
    finishing.current = true;
    setEnding(true);
    if (manual) stopSpeech(); // a natural finish lets "Session complete" play out
    if (role === "host") {
      apply(await controlClassAction(state.id, "end"));
      notifyLeaderboard(); // everyone in the class was just scored
      router.refresh();
      return;
    }
    flushReps(lastIdx.current);
    await completeAction(state.id); // server computes XP from the server clock
    notifyLeaderboard();
    router.replace(`/play/${state.id}/summary`);
  }, [role, state.id, apply, router, flushReps]);

  // Clock tick: render + cues.
  useEffect(() => {
    const id = setInterval(() => {
      const p = positionAt(Date.now());
      // First tick after a fresh start counts as crossing 0:00 (so "Let's go" fires);
      // a late join / resume mid-session has no previous position → no cue storm.
      const prev = prevPos.current ?? (p < 1500 ? -1 : null);
      // "ended" counts too: when the coach's screen ends the class a moment before ours
      // crosses 0:00 left, we still owe the final chime / "Session complete" (once —
      // prevPos is cleared below). An early end is a big jump, so it fires nothing.
      if (((state.status === "live" && state.running) || state.status === "ended") && prev !== null) {
        for (const c of cuesBetween(tl, prev, p, state.totalMs)) fire(c);
      }
      prevPos.current = state.status === "live" ? p : null;
      setPos(p);
    }, TICK_MS);
    return () => clearInterval(id);
  }, [positionAt, state.status, state.running, state.totalMs, tl, fire]);

  // The coach's way back: count down, then end for real.
  useEffect(() => {
    if (!undo) return;
    const id = setInterval(() => {
      setNowTick((n) => n + 1);
      if (Date.now() >= undo.at) { setUndo(null); void finish(true); }
    }, 250);
    return () => clearInterval(id);
  }, [undo, finish]);
  useEffect(() => {
    if (!endAsk) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setEndAsk(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [endAsk]);

  // Natural finish, or the class was ended by the host.
  useEffect(() => {
    if (state.status === "ended" && role === "athlete" && !view.finished) {
      // Play any cue still owed (the final chime) before we leave for the summary,
      // in case the next clock tick never comes.
      if (prevPos.current !== null) {
        for (const c of cuesBetween(tl, prevPos.current, positionAt(Date.now()), state.totalMs)) fire(c);
        prevPos.current = null;
      }
      void finish();
    }
    if (state.status === "live" && pos >= state.totalMs && state.totalMs > 0) void finish();
  }, [state.status, pos, state.totalMs, role, finish, view.finished, tl, positionAt, fire]);

  // Team boost: someone in the class used it → a short banner on every screen.
  useEffect(() => {
    const n = state.boosts ?? 0;
    if (n > seenBoosts.current) {
      setBoostBanner(true);
      const id = setTimeout(() => setBoostBanner(false), 4000);
      seenBoosts.current = n;
      return () => clearTimeout(id);
    }
    seenBoosts.current = n;
  }, [state.boosts]);
  useEffect(() => { if (puMissed) { const id = setTimeout(() => setPuMissed(false), 5000); return () => clearTimeout(id); } }, [puMissed]);

  useEffect(() => { if (lateNote) { const id = setTimeout(() => setLateNote(false), 6000); return () => clearTimeout(id); } }, [lateNote]);

  const ended = state.status === "ended" || pos >= state.totalMs;
  const idx = indexAt(tl, pos);
  const item = ended ? undefined : tl[idx];
  const next = ended ? undefined : tl[idx + 1];
  const remaining = item ? item.startMs + item.durationS * 1000 - pos : 0;
  const signal = state.status === "paused" ? "rest" : signalFor(item, remaining, ended);
  const progress = state.totalMs ? pos / state.totalMs : 0;
  const mineSkipped = skipped.has(idx);

  // Level map (D-80): every block is a level; stars use the scoring credit rule.
  const levelDefs = useMemo(() => buildLevels(tl), [tl]);
  const levels = levelStates(tl, { joinedOffsetMs: view.joinedOffsetMs, positionMs: state.status === "lobby" ? -1 : pos, skipped, ended }, levelDefs);
  const [mapOpen, setMapOpen] = useState(false);
  const [clearedToast, setClearedToast] = useState<{ title: string; stars: number; next: string | null } | null>(null);
  const curLevel = ended ? -1 : levels.findIndex((l) => l.status === "current");
  const prevLevel = useRef<number | null>(null);
  useEffect(() => {
    const was = prevLevel.current;
    prevLevel.current = curLevel;
    if (role !== "athlete" || was === null || was < 0 || curLevel === was || state.status === "lobby") return;
    const done = levels[was];
    if (!done || done.status === "missed") return;
    setClearedToast({ title: done.title, stars: done.stars, next: levels[was + 1]?.title ?? null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curLevel]);
  useEffect(() => { if (clearedToast) { const id = setTimeout(() => setClearedToast(null), 4000); return () => clearTimeout(id); } }, [clearedToast]);

  // Power-ups (§5): offered in the last 30 s of a block, one per session, athletes only.
  const offerBlock = role === "athlete" && state.status === "live" && !power && !ending && !view.finished ? offerFor(tl, pos) : null;
  // Power-ups are hidden for now (D-104): the offer confused people. The server rules stay.
  const showOffer = POWER_UPS_ON && offerBlock !== null && dismissedOffer !== offerBlock;
  const powerBlockTitle = (b: number) => tl.find((x) => x.blockIndex === b)?.blockTitle ?? "";
  const bonusStart = power?.power === "extra_rest" ? blockStartMs(tl, power.block) : null;
  const bonusLeftMs = bonusStart !== null && pos >= bonusStart && pos < bonusStart + EXTRA_REST_MS ? bonusStart + EXTRA_REST_MS - pos : 0;
  const pickPower = async (p: PowerUp) => {
    if (offerBlock === null) return;
    setPuBusy(true);
    const r = await choosePowerUpAction(state.id, p, offerBlock);
    setPuBusy(false);
    if (!r) { setDismissedOffer(offerBlock); setPuMissed(true); return; }
    setPower({ power: r.power, block: r.block });
    if (r.skipped.length) setSkipped((s) => { const n = new Set(s); r.skipped.forEach((i) => n.add(i)); return n; });
    apply(null); // tell the other screens (team boost banner)
  };

  // Fetch the next two exercises' pictures ahead of time, so they appear instantly.
  useEffect(() => { preloadMedia(tl[idx + 1]?.mediaUrl); preloadMedia(tl[idx + 2]?.mediaUrl); }, [idx, tl]);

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
  const onPointerDown = (e: React.PointerEvent) => { unlockAudio(); setSoundReady(true); swipe.current = { x: e.clientX, y: e.clientY }; };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = swipe.current; swipe.current = null;
    if (!s || !item?.alt) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) setAltFor(altFor === idx ? null : idx);
  };

  const frameNote = state.status === "paused" ? (role === "host" ? t.player.paused : t.player.pausedByCoach)
    : bonusLeftMs > 0 ? t.player.bonusRest(d(String(Math.ceil(bonusLeftMs / 1000))))
    : undefined;

  // Chat + reactions: class mode only, while the class hasn't ended (D-77).
  const chatOn = !!state.joinCode && state.status !== "ended";

  const endLabel = role === "host" ? t.player.endClass : t.player.endSession;
  const confirmEnd = async () => {
    setEndAsk(false);
    if (role !== "host") { void finish(true); return; }
    // The coach gets 10 s to change their mind: the class pauses, nothing is scored yet.
    const wasRunning = state.status === "live" && state.running;
    setUndo({ at: Date.now() + UNDO_MS, resume: wasRunning });
    if (wasRunning) await host("pause");
  };
  const backToClass = async () => {
    const u = undo;
    setUndo(null);
    if (u?.resume) await host("resume");
  };
  const endButton = (
    <button type="button" onClick={() => setEndAsk(true)} disabled={ending || !!undo} aria-haspopup="dialog"
      className="btn w-full border-2 border-rest bg-rest/15 text-ink md:w-auto md:px-10">
      {ending ? t.player.saving : endLabel}
    </button>
  );

  const tvBeat = tv && item && item.type !== "rest" && item.tempo ? beatAt(item.tempo, item.durationS, pos - item.startMs, item.targetReps) : null;

  // ─────────────── TV / gym mode ───────────────
  if (tv) {
    return (
      <div className="theme-dark fixed inset-0 z-40 flex flex-col bg-black p-[3vmin] text-white" onPointerDown={onPointerDown}>
        <div className="flex items-center gap-4 text-[2.4vmin] font-bold">
          <span className="truncate">{item?.blockTitle ?? view.workoutTitle}</span>
          {state.joinCode && <bdi className="ms-auto rounded-full bg-white/10 px-4 py-1 tabular-nums">{t.player.code(d(state.joinCode))}</bdi>}
          <span className={state.joinCode ? "" : "ms-auto"}>{t.player.athletes(state.participants)}</span>
          <button type="button" onClick={toggleTv} className="btn bg-white/10 !px-4 text-[2vmin]">{t.player.exitTv}</button>
        </div>
        <div className="flex grow flex-col items-center justify-center text-center">
          {boostBanner && <p role="status" className="mb-[2vmin] rounded-full bg-accent/20 px-[3vmin] py-[1vmin] text-[3.5vmin] font-bold text-accent">{t.player.boostBanner}</p>}
          {state.status === "lobby" ? (
            <p className="text-[6vmin] font-extrabold">{t.player.waiting}</p>
          ) : (
            <>
              {item && (item.type === "rest" ? next : item)?.mediaUrl && (
                <div className="mb-[2vmin]"><ExerciseMedia url={(item.type === "rest" ? next : item)!.mediaUrl} name={(item.type === "rest" ? next : item)!.name} size="tv" /></div>
              )}
              <p className="max-w-full text-[7vmin] font-extrabold leading-tight" style={{ color: SIGNAL_VAR[signal] }}>
                {item ? (item.type === "rest" ? t.sim.rest : item.name) : t.sim.finished}
              </p>
              <p role="timer" className={`text-[30vmin] font-black leading-none tabular-nums ${signal === "rest" ? "fq-pulse" : ""}`} style={{ color: SIGNAL_VAR[signal] }}>
                {d(String(Math.ceil(remaining / 1000)))}
              </p>
              {tvBeat && item?.tempo && (
                <p className="text-[6vmin] font-extrabold" style={{ color: tvBeat.finished ? undefined : PHASE_COLOR[tvBeat.phase] }}>
                  {tvBeat.finished ? t.beat.breathe : t.beat.phase[tvBeat.phase]} · <bdi className="tabular-nums">{d(String(tvBeat.done))} / {d(String(tvBeat.total))}</bdi>
                </p>
              )}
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
        {chatOn && <ClassChat sessionId={state.id} variant="tv" />}
      </div>
    );
  }

  // ─────────────── Standard layout (D-96): the exercise fills the screen ───────────────
  const series = item ? blockSeries(tl, idx) : [];
  const seriesTitle = item ? `${item.blockTitle}${item.rounds > 1 ? ` · ${t.sim.round(d(String(item.round)), d(String(item.rounds)))}` : ""}` : "";
  const playing = state.status !== "lobby" && !(state.status === "ended" && role === "host");
  const undoLeft = undo ? Math.max(0, Math.ceil((undo.at - Date.now()) / 1000)) : 0;

  return (
    <div className="theme-dark fixed inset-0 z-40 flex flex-col overflow-y-auto bg-canvas pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]"
      onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
      <header className="flex w-full items-center gap-2 px-4 pt-3">
        <div className="flex min-w-0 grow flex-col gap-1.5">
          {/* While playing, the block strip names where you are; the title would only crowd the timer. */}
          {!(playing && item) && <p className="truncate font-bold">{view.workoutTitle}</p>}
          <p className="text-sm text-muted">
            {state.joinCode && <><bdi>{t.player.code(d(state.joinCode))}</bdi> · </>}{t.player.athletes(state.participants)}
          </p>
          <div className="hidden flex-wrap items-center gap-2 md:flex">
            <CueToggles />
            <button type="button" onClick={toggleTv} aria-label={t.player.tvMode} title={t.player.tvMode}
              className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xl"><span aria-hidden>📺</span></button>
          </div>
        </div>
        <BrandLogo light alt={t.meta.brandLogo} className="ms-auto h-10 w-auto opacity-80 md:h-12" />
        {playing && item && item.type !== "rest" && <CornerTimer remainingMs={remaining} durationMs={item.durationS * 1000} signal={signal} />}
      </header>
      <div role="progressbar" aria-label={t.player.classProgress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
        className="mt-2 flex h-2 w-full gap-1 px-4">
        {levels.map((l) => (
          <div key={l.blockIndex} className="h-full overflow-hidden rounded-full bg-surface-2" style={{ flexGrow: l.endMs - l.startMs, flexBasis: 0 }}>
            <div className="h-full" style={{ width: `${(l.status === "locked" ? 0 : l.status === "current" ? l.progress : 1) * 100}%`, background: SIGNAL_VAR[signal] }} />
          </div>
        ))}
      </div>
      {mapOpen && <LevelMapSheet levels={levels} onClose={() => setMapOpen(false)} />}

      <div className="flex w-full grow gap-6 px-4 py-4">
        {playing && series.length > 0 && (
          <aside className="hidden w-64 shrink-0 md:block lg:w-72">
            <BlockSeries variant="side" entries={series} title={seriesTitle} onOpenMap={() => setTodayOpen(true)} />
          </aside>
        )}
        <main className="flex min-w-0 grow flex-col items-center justify-center gap-4">
          {state.status === "lobby" ? (
            <div className="flex flex-col items-center gap-5 text-center">
              <h1 className="text-3xl font-extrabold">{view.workoutTitle}</h1>
              <p role="status" className="flex items-center gap-2 text-2xl font-bold text-prepare"><span aria-hidden className="fq-pulse">⏳</span>{t.player.waiting}</p>
              <p className="text-lg text-muted"><span aria-hidden>👥 </span>{t.player.athletes(state.participants)}</p>
              {role === "host" && <button type="button" className="btn btn-primary text-xl" disabled={busy} onClick={() => void host("start")}>{t.host.start}</button>}
              <button type="button" className="btn btn-secondary" onClick={() => { unlockAudio(); cues.chime(); cues.say(t.voice.test, lang); }}>
                🔔 {t.player.soundCheck}
              </button>
              {levelDefs.length > 0 && (
                // Simple list (D-111): number, part, minutes. No game icons.
                <section className="card mt-2 w-full max-w-md" aria-labelledby="run-title">
                  <h2 id="run-title" className="mb-2 text-center text-xl font-extrabold">
                    {t.levels.title} · {t.levels.mins(d(String(Math.round(state.totalMs / 60000))))}
                  </h2>
                  <ol className="flex flex-col">
                    {levelDefs.map((l, i) => (
                      <li key={l.blockIndex} className="flex min-h-12 items-center gap-3 border-b border-line py-2 text-lg font-bold last:border-0">
                        <span aria-hidden className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm ${i === 0 ? "bg-accent text-accent-ink" : "bg-surface-2 text-muted"}`}>{d(String(i + 1))}</span>
                        <span className="min-w-0 grow break-words text-start">{l.title}</span>
                        <span className="shrink-0 font-semibold tabular-nums text-muted">{t.levels.mins(d(String(Math.max(1, Math.round((l.endMs - l.startMs) / 60000)))))}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </div>
          ) : state.status === "ended" && role === "host" ? (
            <div className="flex flex-col items-center gap-4 text-center">
              <h1 className="text-4xl font-extrabold">{t.player.hostEnded}</h1>
              <Link href={`/coach/class/${state.id}/report`} className="btn btn-primary">{t.player.viewReport}</Link>
              <Link href="/coach" className="btn btn-secondary">{t.player.backToClasses}</Link>
            </div>
          ) : (
            <>
              {!soundReady && live && (
                <button type="button" className="btn btn-secondary" onClick={() => { unlockAudio(); setSoundReady(true); cues.chime(); }}>{t.player.tapForSound}</button>
              )}
              {lateNote && <p role="status" className={`${TOAST} bg-surface-2 text-cool`}>{t.player.lateJoin}</p>}
              {puMissed && <p role="status" className={`${TOAST} bg-surface-2 text-sm text-muted`}>{t.power.failed}</p>}
              {item && item.type !== "rest" && item.tempo ? (
                <BeatGame
                  item={item} tempo={item.tempo} positionAt={positionAt} running={state.status === "live" && state.running && !myPause}
                  remainingMs={remaining} signal={signal} compact={showOffer} hideTimer
                  altOpen={altFor === idx} onToggleAlt={() => setAltFor(altFor === idx ? null : idx)}
                  dimmed={mineSkipped} note={frameNote}
                />
              ) : (
                <PlayerFrame
                  item={item} next={next} remainingMs={remaining} signal={signal} compact={showOffer} hideTimer
                  altOpen={altFor === idx} onToggleAlt={() => setAltFor(altFor === idx ? null : idx)}
                  dimmed={mineSkipped} note={frameNote}
                />
              )}
              {role === "athlete" && item?.type === "reps" && item.targetReps && !item.tempo && !mineSkipped && (
                <RepButton count={reps[idx] ?? 0} target={item.targetReps} disabled={state.status !== "live"}
                  onRep={() => setReps((r) => ({ ...r, [idx]: (r[idx] ?? 0) + 1 }))} />
              )}
              {showOffer && (
                <PowerUpOffer blockTitle={powerBlockTitle(offerBlock)} busy={puBusy}
                  onPick={(p) => void pickPower(p)} onDismiss={() => setDismissedOffer(offerBlock)} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Controls, always one tap away (D-105): reactions, today's plan and chat; then Pause · Next · End. */}
      {!(state.status === "ended" && role === "host") && (
        <footer className="sticky bottom-0 z-30 flex w-full flex-col gap-2 bg-canvas/95 px-4 py-3 backdrop-blur md:flex-row md:flex-wrap md:items-center">
          {(() => {
            const todayBtn = playing && tl.length > 0 ? (
              <button type="button" onClick={() => setTodayOpen(true)} aria-haspopup="dialog"
                className="btn btn-secondary min-w-0 grow !gap-1 !px-2 !text-[15px] md:grow-0 md:!px-4">
                <span className="truncate">{t.player.today}</span><span aria-hidden className="text-muted max-[389px]:hidden">▴</span>
              </button>
            ) : null;
            return chatOn
              ? <ClassChat sessionId={state.id} variant={showOffer ? "tv" : "bar"} middle={todayBtn} />
              : todayBtn && <div className="flex w-full md:w-auto">{todayBtn}</div>;
          })()}
          {(role === "athlete" || live) && (
            <div className="grid w-full grid-cols-3 gap-2 md:ms-auto md:flex md:w-auto">
              {role === "host" ? (
                live && <>
                  {state.status === "live"
                    ? <button type="button" className="btn btn-secondary" disabled={busy || !!undo} onClick={() => void host("pause")}>{t.player.pause}</button>
                    : <button type="button" className="btn btn-primary" disabled={busy || !!undo} onClick={() => void host("resume")}>{t.player.resume}</button>}
                  <button type="button" className="btn btn-secondary" disabled={busy || !!undo} onClick={() => void host("skip_step")}>
                    {t.player.skipStep} <span aria-hidden className="rtl:rotate-180">→</span>
                  </button>
                </>
              ) : (
                live && <>
                  {myPause
                    ? <button type="button" className="btn btn-primary" onClick={() => setMyPause(false)}>{t.player.resumeMine}</button>
                    : <button type="button" className="btn btn-secondary" onClick={() => { setMyPause(true); stopSpeech(); }}>{t.player.pauseMine}</button>}
                  <button type="button" className="btn btn-secondary" onClick={skipMine} disabled={!item || item.type === "rest" || mineSkipped}>
                    {t.player.skipStep} <span aria-hidden className="rtl:rotate-180">→</span>
                  </button>
                </>
              )}
              <div className={role === "athlete" && !live ? "col-span-3" : ""}>{endButton}</div>
            </div>
          )}
        </footer>
      )}
      {/* Skipped (D-108): the whole screen says so until the next exercise; the controls stay reachable. */}
      {mineSkipped && role === "athlete" && live && item && (
        <div role="status" className="fixed inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-canvas px-6 text-center">
          <p className="text-4xl font-extrabold leading-tight sm:text-6xl">{t.player.skippedTitle}</p>
          <p className="text-2xl font-bold text-muted sm:text-3xl">{t.player.skippedBody}</p>
          {next && <p className="mt-4 text-lg text-muted">{t.player.skippedNext(next.type === "rest" ? t.sim.rest : next.name, d(String(Math.ceil(remaining / 1000))))}</p>}
        </div>
      )}
      {myPause && role === "athlete" && live && (
        <div role="status" className="fixed inset-x-4 top-1/3 z-40 mx-auto flex max-w-sm flex-col items-center gap-3 rounded-3xl bg-surface-2 p-5 text-center shadow-2xl">
          <p className="text-lg font-bold">{t.player.myPaused}</p>
          <button type="button" className="btn btn-primary w-full" onClick={() => setMyPause(false)}>{t.player.resumeMine}</button>
        </div>
      )}
      {todayOpen && (
        <TodayWorkout tl={tl} currentStepId={(item?.type === "rest" ? next : item)?.stepId ?? null} onClose={() => setTodayOpen(false)}
          extra={<div className="flex flex-wrap items-center gap-2 md:hidden"><CueToggles />
            <button type="button" onClick={toggleTv} aria-label={t.player.tvMode} title={t.player.tvMode}
              className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-surface-2 text-xl"><span aria-hidden>📺</span></button></div>} />
      )}

      {endAsk && (
        <div className="fixed inset-0 z-50 flex items-end justify-end bg-black/50 p-4" onClick={() => setEndAsk(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="end-ask" onClick={(e) => e.stopPropagation()}
            className="card flex w-full max-w-sm flex-col gap-3 [animation:fq-rise_200ms_ease-out]">
            <h2 id="end-ask" className="text-2xl font-extrabold">{role === "host" ? t.player.endAskClass : t.player.endAskSession}</h2>
            <p className="text-muted">{t.player.endAskNote}</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-secondary" autoFocus onClick={() => setEndAsk(false)}>{t.player.keepGoing}</button>
              <button type="button" className="btn border-2 border-rest bg-rest/20 text-ink" onClick={() => void confirmEnd()}>{t.player.endYes}</button>
            </div>
          </div>
        </div>
      )}
      {undo && (
        <div role="alertdialog" aria-labelledby="undo-end" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="card flex w-full max-w-sm flex-col items-center gap-4 text-center">
            <p id="undo-end" className="text-2xl font-extrabold">{t.player.endingIn(d(String(undoLeft)))}</p>
            <button type="button" className="btn btn-primary w-full text-xl" onClick={() => void backToClass()}>{t.player.backToClass}</button>
            <button type="button" className="btn btn-ghost w-full text-muted" onClick={() => { setUndo(null); void finish(true); }}>{t.player.endNow}</button>
          </div>
        </div>
      )}
    </div>
  );
}
