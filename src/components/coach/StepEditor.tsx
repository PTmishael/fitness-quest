"use client";

import { useState } from "react";
import type { Intensity, StepType, WorkoutStep } from "@/lib/types";
import { LIMITS, type IssueCode } from "@/lib/validate";
import { moveFor, repsDurationS, secsPerRep, TEMPO_PRESETS, tempoFromKey, tempoKey } from "@/lib/tempo";
import { useI18n } from "../I18nProvider";
import { IconButton, Segmented, Stepper, TextField } from "./controls";
import { ExerciseMedia } from "../ExerciseMedia";

export function StepEditor({ step, index, count, issues, disabled, onChange: rawChange, onMove, onDuplicate, onRemove, onOpenLibrary }: {
  step: WorkoutStep; index: number; count: number; issues: IssueCode[]; disabled?: boolean;
  onChange: (patch: Partial<WorkoutStep>) => void; onMove: (delta: -1 | 1) => void; onDuplicate: () => void; onRemove: () => void;
  onOpenLibrary: () => void;
}) {
  const [more, setMore] = useState(false);
  // Reps set their own time (D-112): any change to reps, pace or name recomputes it.
  const onChange = (patch: Partial<WorkoutStep>) => {
    const next = { ...step, ...patch };
    rawChange(next.type === "reps"
      ? { ...patch, durationSeconds: repsDurationS(next.name, next.targetReps ?? 10, next.tempo) }
      : patch);
  };
  const { t, d } = useI18n();
  const b = t.builder;
  const [open, setOpen] = useState(issues.length > 0);
  const amount = step.type === "reps" && step.targetReps
    ? `${b.reps(d(String(step.targetReps)))} · ${b.seconds(d(String(step.durationSeconds)))}`
    : b.seconds(d(String(step.durationSeconds)));
  const hasIssue = issues.length > 0;

  return (
    <li className={`rounded-2xl bg-surface-2/60 ${hasIssue ? "ring-2 ring-prepare/70" : ""}`}>
      <div className="flex items-center gap-1 p-1">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
          aria-label={`${step.name || b.stepName} — ${open ? b.collapse : b.expand}`}
          className="flex min-h-14 min-w-0 grow items-center gap-3 rounded-xl px-3 text-start hover:bg-surface-2">
          {step.mediaUrl ? <ExerciseMedia url={step.mediaUrl} name={step.name} size="thumb" />
            : <span aria-hidden className="text-2xl">{step.emoji || "•"}</span>}
          <span className="min-w-0 grow">
            <span className="block truncate font-bold">{step.name || <span className="text-prepare">{b.stepName}</span>}</span>
            <span className="block text-sm text-muted">
              {b.types[step.type]} · {amount} · {b.intensities[step.intensity]}
              {step.isHighImpact && <> · <span className={step.lowImpactAlternative ? "" : "text-prepare"}>{b.highImpact}</span></>}
            </span>
          </span>
          <span aria-hidden className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}>▾</span>
        </button>
        {!disabled && (
          <div className="flex shrink-0 max-sm:hidden">
            <IconButton label={b.moveUp} onClick={() => onMove(-1)} disabled={index === 0}>↑</IconButton>
            <IconButton label={b.moveDown} onClick={() => onMove(1)} disabled={index === count - 1}>↓</IconButton>
          </div>
        )}
      </div>

      {open && (
        <fieldset disabled={disabled} className="grid gap-4 border-t border-line p-4 sm:grid-cols-2">
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <ExerciseMedia url={step.mediaUrl} name={step.name} size="sm" />
            <button type="button" className="btn btn-secondary" onClick={onOpenLibrary}>{t.library.change}</button>
          </div>
          <div className="sm:col-span-2">
            <TextField label={b.stepName} value={step.name} max={LIMITS.stepName} invalid={issues.includes("step_name")}
              onChange={(v) => onChange({ name: v })} hint={issues.includes("step_name") ? b.issue.step_name : undefined} />
          </div>
          <div className="sm:col-span-2">
            <Segmented<StepType> label={b.type} value={step.type}
              options={(["time", "reps", "hold", "rest"] as const).map((v) => ({ value: v, label: b.types[v] }))}
              onChange={(v) => onChange({ type: v, targetReps: v === "reps" ? step.targetReps ?? 10 : null, ...(v === "rest" ? { intensity: "easy", isHighImpact: false, tempo: null } : {}) })} />
          </div>
          {step.type === "reps" ? (
            <>
              <Stepper label={b.targetReps} value={step.targetReps ?? 10} min={LIMITS.reps[0]} max={LIMITS.reps[1]}
                onChange={(v) => onChange({ targetReps: v })} />
              <div>
                <p className="label">{b.repsTime}</p>
                <p className="flex min-h-14 items-center rounded-2xl bg-surface px-4 text-lg font-bold tabular-nums" aria-live="polite">
                  {b.seconds(d(String(repsDurationS(step.name, step.targetReps ?? 10, step.tempo))))}
                </p>
                <p className="mt-1 text-sm text-muted">{b.repsTimeHint(d(String(step.targetReps ?? 10)), d(String(secsPerRep(step.name, step.tempo))))}</p>
              </div>
            </>
          ) : (
            <Stepper label={b.duration} value={step.durationSeconds} min={LIMITS.duration[0]} max={LIMITS.duration[1]} step={5}
              onChange={(v) => onChange({ durationSeconds: v })} />
          )}
          {step.type !== "rest" && (
            <div className="sm:col-span-2">
              <Segmented<Intensity> label={b.intensity} value={step.intensity}
                options={(["easy", "medium", "hard"] as const).map((v) => ({ value: v, label: b.intensities[v] }))}
                onChange={(v) => onChange({ intensity: v })} />
            </div>
          )}
          {step.type !== "rest" && (
            <div className="sm:col-span-2">
              <Segmented<string> label={t.beat.builderLabel} value={tempoKey(step.tempo)}
                options={[{ value: "off", label: t.beat.off },
                  ...[...TEMPO_PRESETS, ...(step.tempo && !TEMPO_PRESETS.some((p) => tempoKey(p) === tempoKey(step.tempo)) ? [step.tempo] : [])]
                    .map((p) => ({ value: tempoKey(p), label: `${d(String(p.down))}·${d(String(p.hold))}·${d(String(p.up))}` }))]}
                onChange={(v) => {
                  const next = tempoFromKey(v);
                  // Keep the coach's pause between reps when switching pattern.
                  onChange({ tempo: next && step.tempo?.rest ? { ...next, rest: step.tempo.rest } : next });
                }} />
              <p className="mt-1 text-sm text-muted">{t.beat.builderHint}</p>
            </div>
          )}
          {step.type !== "rest" && step.tempo && (
            <Stepper label={t.beat.restLabel} value={step.tempo.rest ?? 0} min={0} max={10}
              onChange={(v) => onChange({ tempo: { down: step.tempo!.down, hold: step.tempo!.hold, up: step.tempo!.up, ...(v > 0 ? { rest: v } : {}) } })} />
          )}
          {step.type !== "rest" && (moveFor(step.name) === "lunge" || step.side) && (
            <div className="sm:col-span-2">
              <Segmented<string> label={t.beat.sideLabel} value={step.side ?? "both"}
                options={[{ value: "both", label: t.beat.sideBoth }, { value: "left", label: t.beat.side.left }, { value: "right", label: t.beat.side.right }]}
                onChange={(v) => onChange({ side: v === "left" || v === "right" ? v : null })} />
            </div>
          )}
          {step.type !== "rest" && (
            <>
              <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-2xl bg-surface-2 px-4 sm:col-span-2">
                <span className="font-bold">{b.highImpact}</span>
                <input type="checkbox" checked={step.isHighImpact} onChange={(e) => onChange({ isHighImpact: e.target.checked })}
                  className="size-6 accent-[var(--color-accent)]" />
              </label>
              <div className="sm:col-span-2">
                <TextField label={b.lowImpactAlt} value={step.lowImpactAlternative ?? ""} max={LIMITS.text}
                  invalid={issues.includes("needs_alt")} hint={issues.includes("needs_alt") ? b.issue.needs_alt : undefined}
                  onChange={(v) => onChange({ lowImpactAlternative: v || null })} />
              </div>
            </>
          )}
          <div className="sm:col-span-2">
            <TextField label={b.cue} value={step.coachingCue} max={LIMITS.text} onChange={(v) => onChange({ coachingCue: v })} />
          </div>
          <div className="sm:col-span-2">
            <TextField label={b.media} value={step.mediaUrl ?? ""} max={500} type="url" dir="ltr"
              onChange={(v) => onChange({ mediaUrl: v || null })} />
          </div>
          <div className="sm:col-span-2">
            <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="btn btn-ghost !px-2 text-muted">
              {more ? "−" : "+"} {b.moreOptions}
            </button>
          </div>
          {more && <>
            <TextField label={b.emoji} value={step.emoji ?? ""} max={16} onChange={(v) => onChange({ emoji: v || null })} />
            <TextField label={b.safety} value={step.safetyNote} max={LIMITS.text} onChange={(v) => onChange({ safetyNote: v })} />
            <TextField label={b.equipment} value={step.equipment.join(", ")} max={200}
              onChange={(v) => onChange({ equipment: v.split(/[,،]/).map((x) => x.trimStart()).filter((x, i, a) => x || i === a.length - 1) })} />
            <TextField label={b.gameRule} value={step.gameRule ?? ""} max={LIMITS.text} onChange={(v) => onChange({ gameRule: v || null })} />
          </>}
          <div className="flex flex-wrap justify-end gap-1 sm:col-span-2">
            <span className="flex sm:hidden">
              <IconButton label={b.moveUp} onClick={() => onMove(-1)} disabled={index === 0}>↑</IconButton>
              <IconButton label={b.moveDown} onClick={() => onMove(1)} disabled={index === count - 1}>↓</IconButton>
            </span>
            <IconButton label={b.duplicateItem} onClick={onDuplicate}>⧉</IconButton>
            <IconButton label={b.remove} onClick={onRemove} danger>✕</IconButton>
          </div>
        </fieldset>
      )}
    </li>
  );
}
