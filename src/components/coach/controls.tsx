"use client";

import { useId } from "react";
import { useI18n } from "../I18nProvider";

/** Number input with big −/+ buttons (56px targets). */
export function Stepper({ label, value, onChange, min, max, step = 1, disabled }: {
  label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; disabled?: boolean;
}) {
  const { t } = useI18n();
  const id = useId();
  const set = (v: number) => onChange(Math.min(max, Math.max(min, Math.round(v))));
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <div className="flex items-stretch gap-1" dir="ltr">
        <button type="button" disabled={disabled || value <= min} onClick={() => set(value - step)}
          aria-label={t.builder.decrease(label)} className="btn btn-secondary !min-w-14 !px-0 text-xl">−</button>
        <input id={id} type="number" inputMode="numeric" min={min} max={max} value={value} disabled={disabled}
          onChange={(e) => e.target.value !== "" && set(Number(e.target.value))}
          className="field !w-20 !px-2 text-center tabular-nums" />
        <button type="button" disabled={disabled || value >= max} onClick={() => set(value + step)}
          aria-label={t.builder.increase(label)} className="btn btn-secondary !min-w-14 !px-0 text-xl">+</button>
      </div>
    </div>
  );
}

/** Radio-group segmented control. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset disabled={disabled}>
      <legend className="label">{label}</legend>
      <div className="flex flex-wrap gap-1 rounded-2xl bg-surface-2 p-1">
        {options.map((o) => (
          <label key={o.value}
            className="flex min-h-12 grow cursor-pointer items-center justify-center rounded-xl px-3 text-sm font-bold has-[:checked]:bg-accent has-[:checked]:text-accent-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function TextField({ label, value, onChange, max, invalid, hint, dir = "auto", type = "text", disabled, multiline }: {
  label: string; value: string; onChange: (v: string) => void; max: number; invalid?: boolean; hint?: string;
  dir?: "ltr" | "auto"; type?: string; disabled?: boolean; multiline?: boolean;
}) {
  const id = useId();
  const common = {
    id, value, maxLength: max, disabled, dir, "aria-invalid": invalid || undefined,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    className: `field ${invalid ? "!border-prepare" : ""} ${multiline ? "min-h-24 py-3" : ""}`,
  };
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      {multiline
        ? <textarea {...common} rows={2} onChange={(e) => onChange(e.target.value)} />
        : <input {...common} type={type} onChange={(e) => onChange(e.target.value)} />}
      {hint && <p id={`${id}-hint`} className={`mt-1 text-sm ${invalid ? "text-prepare" : "text-muted"}`}>{hint}</p>}
    </div>
  );
}

/** Small icon button for reorder / duplicate / delete rows. */
export function IconButton({ label, onClick, disabled, children, danger }: {
  label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; danger?: boolean;
}) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={`inline-flex size-14 shrink-0 items-center justify-center rounded-full text-lg transition-transform active:scale-95 disabled:opacity-30 ${danger ? "text-rest hover:bg-rest/10" : "hover:bg-surface-2"}`}>
      <span aria-hidden>{children}</span>
    </button>
  );
}
