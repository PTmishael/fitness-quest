"use client";

import { useState } from "react";
import { blockSeconds, formatClock } from "@/lib/timeline";
import type { BlockKind, WorkoutBlock, WorkoutStep } from "@/lib/types";
import { LIMITS, type Issue } from "@/lib/validate";
import { useI18n } from "../I18nProvider";
import { IconButton, Stepper, TextField } from "./controls";
import { KIND_COLOR } from "./kindColors";
import { StepEditor } from "./StepEditor";
import { LEVEL_COLOR, LEVEL_ICON } from "../levels/LevelMap";

const KINDS: BlockKind[] = ["warmup", "skill", "main", "finisher", "cooldown"];

export function BlockCard({ block, index, count, issues, disabled, startOpen = false, onChange, onMove, onDuplicate, onRemove, onAddStep, onOpenLibrary, onStep }: {
  block: WorkoutBlock; index: number; count: number; issues: Issue[]; disabled?: boolean;
  /** New blocks (and a workout's only block) start open with their settings showing (D-91). */
  startOpen?: boolean;
  onChange: (patch: Partial<WorkoutBlock>) => void;
  onMove: (delta: -1 | 1) => void; onDuplicate: () => void; onRemove: () => void; onAddStep: () => void;
  /** step undefined = add a new exercise from the library */
  onOpenLibrary: (step?: number) => void;
  onStep: (stepIndex: number, op: { patch?: Partial<WorkoutStep>; move?: -1 | 1; duplicate?: true; remove?: true }) => void;
}) {
  const { t, d } = useI18n();
  const b = t.builder;
  const [openState, setOpen] = useState(startOpen);
  const [settings, setSettings] = useState(startOpen);
  const empty = issues.some((i) => i.code === "empty_block" && i.blockId === block.id);
  const hasStepIssue = issues.some((i) => i.stepId && block.steps.some((s) => s.id === i.stepId));
  const open = openState || empty || hasStepIssue;
  const name = block.title || b.kind[block.kind];
  return (
    <section aria-label={name} className={`card flex flex-col gap-4 border-s-8 !p-4 sm:!p-6 ${empty ? "ring-2 ring-prepare/70" : ""}`}
      style={{ borderInlineStartColor: KIND_COLOR[block.kind] }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex min-h-14 w-full items-center gap-3 text-start">
        <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-2xl text-2xl"
          style={{ background: LEVEL_COLOR[block.kind], boxShadow: "inset 0 -4px 0 rgb(0 0 0 / 0.25)" }}>{LEVEL_ICON[block.kind]}</span>
        <span className="min-w-0 grow">
          <span className="block text-xl font-extrabold leading-tight break-words">{name}</span>
          <span className="block text-muted">
            <bdi className="tabular-nums">{d(formatClock(blockSeconds(block)))}</bdi> · {b.stepsCount(block.steps.length)}
            {block.rounds > 1 && <> · {b.roundsTimes(d(String(block.rounds)))}</>}
          </span>
        </span>
        <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          className={`shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}><path d="M6 9l6 6 6-6" /></svg>
      </button>

      {open && <>
        <ol className="flex flex-col gap-2">
          {block.steps.map((s, i) => (
            <StepEditor key={s.id} step={s} index={i} count={block.steps.length} disabled={disabled}
              issues={issues.filter((x) => x.stepId === s.id).map((x) => x.code)}
              onChange={(patch) => onStep(i, { patch })} onMove={(m) => onStep(i, { move: m })}
              onDuplicate={() => onStep(i, { duplicate: true })} onRemove={() => onStep(i, { remove: true })}
              onOpenLibrary={() => onOpenLibrary(i)} />
          ))}
        </ol>
        {!disabled && (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => onOpenLibrary()} className="btn btn-primary"><span aria-hidden>📚</span> + {b.addLibrary}</button>
            <button type="button" onClick={onAddStep} className="btn btn-secondary"><span aria-hidden>✏️</span> + {b.addCustom}</button>
          </div>
        )}

        <button type="button" aria-expanded={settings} onClick={() => setSettings(!settings)} className="btn btn-ghost self-start !px-2 text-muted">
          <span aria-hidden>⚙️</span> {b.blockSettings}
        </button>
        {settings && (
          <div className="flex flex-col gap-4 rounded-3xl bg-surface-2/50 p-4">
            <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor={`kind-${block.id}`}>{b.blockKind}</label>
                <select id={`kind-${block.id}`} className="field" value={block.kind} onChange={(e) => onChange({ kind: e.target.value as BlockKind })}>
                  {KINDS.map((k) => <option key={k} value={k}>{b.kind[k]}</option>)}
                </select>
              </div>
              <TextField label={b.blockTitle} value={block.title} max={LIMITS.title} onChange={(v) => onChange({ title: v })} />
              <div className="sm:col-span-2">
                <TextField label={b.framing} value={block.gameFraming} max={LIMITS.text} onChange={(v) => onChange({ gameFraming: v })} />
              </div>
              <Stepper label={b.rounds} value={block.rounds} min={LIMITS.rounds[0]} max={LIMITS.rounds[1]} onChange={(v) => onChange({ rounds: v })} />
              <Stepper label={b.restBetween} value={block.restBetweenStepsSeconds} min={LIMITS.rest[0]} max={LIMITS.rest[1]} step={5}
                onChange={(v) => onChange({ restBetweenStepsSeconds: v })} />
            </fieldset>
            {!disabled && (
              <div className="flex flex-wrap gap-1">
                <IconButton label={b.moveUp} onClick={() => onMove(-1)} disabled={index === 0}>↑</IconButton>
                <IconButton label={b.moveDown} onClick={() => onMove(1)} disabled={index === count - 1}>↓</IconButton>
                <IconButton label={b.duplicateItem} onClick={onDuplicate}>⧉</IconButton>
                <IconButton label={b.remove} onClick={onRemove} danger>✕</IconButton>
              </div>
            )}
          </div>
        )}
      </>}
    </section>
  );
}
