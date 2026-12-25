"use client";

import Link from "next/link";
import { ExercisePicker } from "./ExercisePicker";
import { stepFromLibrary, applyLibrary } from "@/lib/libraryStep";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { openClassAction, saveWorkoutAction, setStatusAction } from "@/app/coach/actions";
import { autoBalanceRest } from "@/lib/balance";
import { uuid } from "@/lib/ids";
import { buildTimeline, formatClock } from "@/lib/timeline";
import { issuesFor, LIMITS, type Issue } from "@/lib/validate";
import type { Workout, WorkoutBlock, WorkoutStatus, WorkoutStep } from "@/lib/types";
import { useI18n } from "../I18nProvider";
import { BlockCard } from "./BlockCard";
import { Stepper, TextField } from "./controls";
import { DurationBar } from "./DurationBar";
import { Simulator } from "./Simulator";

type SaveState = "saved" | "dirty" | "saving" | "error";
const AUTOSAVE_MS = 1200;

function move<T>(xs: T[], i: number, delta: number) {
  const j = i + delta;
  if (j < 0 || j >= xs.length) return xs;
  const out = [...xs];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
const cloneStep = (s: WorkoutStep): WorkoutStep => ({ ...s, id: uuid(), equipment: [...s.equipment] });
const cloneBlock = (b: WorkoutBlock): WorkoutBlock => ({ ...b, id: uuid(), steps: b.steps.map(cloneStep) });

export function Builder({ initial }: { initial: Workout }) {
  const { t, d } = useI18n();
  const b = t.builder;
  const [w, setW] = useState(initial);
  const [status, setStatus] = useState<WorkoutStatus>(initial.status);
  const [save, setSave] = useState<SaveState>("saved");
  const [balanceMsg, setBalanceMsg] = useState<string | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [preview, setPreview] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const version = useRef(0);
  const readOnly = status === "archived";

  const update = useCallback((fn: (w: Workout) => Workout) => {
    version.current++;
    setW(fn);
    setSave("dirty");
    setBalanceMsg(null);
  }, []);

  const flush = useCallback(async (doc: Workout) => {
    const v = version.current;
    setSave("saving");
    const res = await saveWorkoutAction(doc.id, {
      title: doc.title, description: doc.description, targetSeconds: doc.targetSeconds, blocks: doc.blocks,
    });
    // a newer edit arrived while saving → stay dirty, the debounce will save again
    setSave(!res.ok ? "error" : version.current === v ? "saved" : "dirty");
    return res.ok;
  }, []);

  // Debounced autosave.
  useEffect(() => {
    if (save !== "dirty" || readOnly) return;
    const id = setTimeout(() => void flush(w), AUTOSAVE_MS);
    return () => clearTimeout(id);
  }, [w, save, flush, readOnly]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => { if (save === "dirty" || save === "saving") e.preventDefault(); };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [save]);

  const issues: Issue[] = useMemo(() => issuesFor(w), [w]);
  const timeline = useMemo(() => buildTimeline(w), [w]);

  const setBlock = (bi: number, fn: (b: WorkoutBlock) => WorkoutBlock) =>
    update((x) => ({ ...x, blocks: x.blocks.map((bl, i) => (i === bi ? fn(bl) : bl)) }));

  const newStep = (): WorkoutStep => ({
    id: uuid(), name: b.newStep, mediaUrl: null, emoji: "💪", type: "time", durationSeconds: 40, targetReps: null,
    intensity: "medium", isHighImpact: false, coachingCue: "", safetyNote: "", lowImpactAlternative: null, equipment: [], gameRule: null, tempo: null, side: null,
  });

  const isPlaceholder = (s: WorkoutStep) => s.name === b.newStep && !s.mediaUrl && !s.coachingCue && !s.safetyNote;

  // Exercise library: add a new step to a block, or swap an existing step's exercise.
  const [picker, setPicker] = useState<{ block: number; step?: number } | null>(null);
  // Blocks made in this visit start open (D-91); a one-block workout starts open too.
  const freshBlocks = useRef(new Set<string>(initial.blocks.length === 1 ? [initial.blocks[0].id] : []));
  const [moreOpen, setMoreOpen] = useState(false);
  const pick = (x: Parameters<typeof stepFromLibrary>[0]) => {
    if (!picker) return;
    const { block: bi, step: si } = picker;
    setBlock(bi, (bl) => ({
      ...bl,
      steps: si !== undefined ? bl.steps.map((s, i) => (i === si ? applyLibrary(s, x, bl.kind) : s))
        // A block holding only the untouched placeholder: the pick replaces it.
        : bl.steps.length === 1 && isPlaceholder(bl.steps[0]) ? [stepFromLibrary(x, bl.steps[0].id, bl.kind)]
        : [...bl.steps, stepFromLibrary(x, uuid(), bl.kind)],
    }));
  };

  const balance = () => {
    const r = autoBalanceRest(w.blocks, w.targetSeconds);
    update((x) => ({ ...x, blocks: r.blocks }));
    setBalanceMsg(
      r.remaining !== 0 ? b.balanceLimit(d(formatClock(Math.abs(r.remaining))))
      : r.lastStepAdjust !== 0 ? b.balancedNudge(d(String(r.lastStepAdjust > 0 ? `+${r.lastStepAdjust}` : r.lastStepAdjust)))
      : b.balanced,
    );
  };

  const changeStatus = (next: WorkoutStatus) =>
    start(async () => {
      setActionError(null);
      if (next === "published") {
        setShowIssues(true);
        if (issues.length) return;
      }
      if (save !== "saved" && !(await flush(w))) return;
      const res = await setStatusAction(w.id, next);
      if (res.ok) setStatus(next);
      else setActionError(res.issues?.length ? null : t.common.tryAgain);
    });

  const openClass = () =>
    start(async () => {
      if (save !== "saved" && !(await flush(w))) return;
      const res = await openClassAction(w.id);
      if (res?.error) setActionError(t.host.openError);
    });

  const saveLabel = { saved: b.saved, dirty: b.unsaved, saving: b.saving, error: b.saveFailed }[save];
  const uniqueIssues = [...new Set(issues.map((i) => i.code))];

  return (
    <div className="flex flex-col gap-5 pt-2">
      {/* Action bar */}
      <div className="sticky top-0 z-10 -mx-4 flex flex-wrap items-center gap-2 bg-canvas/95 px-4 py-3 backdrop-blur">
        <Link href="/coach" className="btn btn-ghost !px-2 text-muted">
          <span aria-hidden className="rtl:rotate-180">←</span> {b.backToList}
        </Link>
        <p role="status" aria-live="polite" className={`text-sm ${save === "error" ? "text-prepare" : "text-muted"}`}>{saveLabel}</p>
        <div className="ms-auto flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => setPreview(true)} disabled={!timeline.length}>{b.preview}</button>
          {status === "draft" && <button type="button" className="btn btn-primary" onClick={() => changeStatus("published")} disabled={pending}>{b.publish}</button>}
          {status === "published" && <button type="button" className="btn btn-primary" onClick={openClass} disabled={pending}>{b.openClass}</button>}
          {status === "archived" && <button type="button" className="btn btn-primary" onClick={() => changeStatus("draft")} disabled={pending}>{b.unarchive}</button>}
        </div>
      </div>

      {actionError && <p role="alert" className="text-prepare">{actionError}</p>}
      {status === "published" && <p className="text-sm text-muted">{b.publishedNote}</p>}
      {readOnly && <p className="card text-prepare">{b.readOnlyArchived}</p>}

      {showIssues && issues.length > 0 && (
        <section role="alert" className="card border-2 border-prepare/60">
          <h2 className="mb-2 text-lg font-extrabold text-prepare">{b.issuesTitle(issues.length)}</h2>
          <ul className="list-inside list-disc">
            {uniqueIssues.map((c) => <li key={c}>{b.issue[c]}</li>)}
          </ul>
        </section>
      )}

      <fieldset disabled={readOnly} className="card grid gap-4 sm:grid-cols-[1fr_auto]">
        <TextField label={b.titleLabel} value={w.title} max={LIMITS.title}
          invalid={showIssues && issues.some((i) => i.code === "title")}
          onChange={(v) => update((x) => ({ ...x, title: v }))} />
        <Stepper label={b.targetLabel} value={Math.round(w.targetSeconds / 60)} min={5} max={120}
          onChange={(v) => update((x) => ({ ...x, targetSeconds: v * 60 }))} />
        <div className="sm:col-span-2">
          <button type="button" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)} className="btn btn-ghost !px-2 text-muted">
            {moreOpen ? "−" : "+"} {b.moreDetails}
          </button>
          {moreOpen && (
            <TextField label={b.descriptionLabel} value={w.description} max={500} multiline
              onChange={(v) => update((x) => ({ ...x, description: v }))} />
          )}
        </div>
      </fieldset>

      <DurationBar blocks={w.blocks} targetSeconds={w.targetSeconds} onBalance={balance} balanceMsg={balanceMsg} disabled={readOnly} />

      {w.blocks.map((bl, bi) => (
        <BlockCard
          key={bl.id} block={bl} index={bi} count={w.blocks.length} disabled={readOnly} startOpen={freshBlocks.current.has(bl.id)}
          issues={showIssues ? issues : issues.filter((i) => i.code === "needs_alt")}
          onChange={(patch) => setBlock(bi, (x) => ({ ...x, ...patch }))}
          onMove={(delta) => update((x) => ({ ...x, blocks: move(x.blocks, bi, delta) }))}
          onDuplicate={() => update((x) => { const c = cloneBlock(bl); freshBlocks.current.add(c.id); return { ...x, blocks: [...x.blocks.slice(0, bi + 1), c, ...x.blocks.slice(bi + 1)] }; })}
          onRemove={() => update((x) => ({ ...x, blocks: x.blocks.filter((_, i) => i !== bi) }))}
          onAddStep={() => setBlock(bi, (x) => ({ ...x, steps: [...x.steps, newStep()] }))}
          onOpenLibrary={(si) => setPicker({ block: bi, step: si })}
          onStep={(si, op) => setBlock(bi, (x) => {
            let steps = x.steps;
            if (op.patch) steps = steps.map((s, i) => (i === si ? { ...s, ...op.patch } : s));
            if (op.move) steps = move(steps, si, op.move);
            if (op.duplicate) steps = [...steps.slice(0, si + 1), cloneStep(steps[si]), ...steps.slice(si + 1)];
            if (op.remove) steps = steps.filter((_, i) => i !== si);
            return { ...x, steps };
          })}
        />
      ))}

      {!readOnly && w.blocks.length < LIMITS.blocks && (
        <button type="button" className="btn btn-secondary self-start"
          onClick={() => update((x) => {
            const id = uuid(); freshBlocks.current.add(id);
            return { ...x, blocks: [...x.blocks, { id, kind: "main", title: b.newBlock, gameFraming: "", rounds: 1, restBetweenStepsSeconds: 0, steps: [newStep()] }] };
          })}>
          + {b.addBlock}
        </button>
      )}

      {picker && <ExercisePicker onPick={pick} onClose={() => setPicker(null)} />}
      {preview && <Simulator timeline={timeline} onClose={() => setPreview(false)} />}
    </div>
  );
}
