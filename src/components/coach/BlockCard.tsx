"use client";

import { blockSeconds, formatClock } from "@/lib/timeline";
import type { BlockKind, WorkoutBlock, WorkoutStep } from "@/lib/types";
import { LIMITS, type Issue } from "@/lib/validate";
import { useI18n } from "../I18nProvider";
import { IconButton, Stepper, TextField } from "./controls";
import { KIND_COLOR } from "./kindColors";
import { StepEditor } from "./StepEditor";

const KINDS: BlockKind[] = ["warmup", "skill", "main", "finisher", "cooldown"];

export function BlockCard({ block, index, count, issues, disabled, onChange, onMove, onDuplicate, onRemove, onAddStep, onOpenLibrary, onStep }: {
  block: WorkoutBlock; index: number; count: number; issues: Issue[]; disabled?: boolean;
  onChange: (patch: Partial<WorkoutBlock>) => void;
  onMove: (delta: -1 | 1) => void; onDuplicate: () => void; onRemove: () => void; onAddStep: () => void;
  /** step undefined = add a new exercise from the library */
  onOpenLibrary: (step?: number) => void;
  onStep: (stepIndex: number, op: { patch?: Partial<WorkoutStep>; move?: -1 | 1; duplicate?: true; remove?: true }) => void;
}) {
  const { t, d } = useI18n();
  const b = t.builder;
  const empty = issues.some((i) => i.code === "empty_block" && i.blockId === block.id);
  return (
    <section aria-label={block.title || b.kind[block.kind]} className={`card flex flex-col gap-4 border-s-8 ${empty ? "ring-2 ring-prepare/70" : ""}`}
      style={{ borderInlineStartColor: KIND_COLOR[block.kind] }}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 grow">
          <p className="text-sm font-bold uppercase tracking-wide text-muted">{b.kind[block.kind]}</p>
          <h2 className="truncate text-2xl font-extrabold">{block.title || b.kind[block.kind]}</h2>
          <p className="text-muted">
            <bdi className="tabular-nums">{d(formatClock(blockSeconds(block)))}</bdi> · {b.stepsCount(block.steps.length)}
            {block.rounds > 1 && <> · {b.roundsTimes(d(String(block.rounds)))}</>}
          </p>
        </div>
        {!disabled && (
          <div className="flex shrink-0 flex-wrap justify-end">
            <IconButton label={b.moveUp} onClick={() => onMove(-1)} disabled={index === 0}>↑</IconButton>
            <IconButton label={b.moveDown} onClick={() => onMove(1)} disabled={index === count - 1}>↓</IconButton>
            <IconButton label={b.duplicateItem} onClick={onDuplicate}>⧉</IconButton>
            <IconButton label={b.remove} onClick={onRemove} danger>✕</IconButton>
          </div>
        )}
      </div>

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
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onOpenLibrary()} className="btn btn-primary">+ {t.library.open}</button>
          <button type="button" onClick={onAddStep} className="btn btn-secondary">+ {t.library.custom}</button>
        </div>
      )}
    </section>
  );
}
