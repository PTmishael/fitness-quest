"use client";

import { useEffect } from "react";
import { useI18n } from "./I18nProvider";

/** Big numeric keypad (§2). Physical keyboard works too. Always laid out LTR like a phone pad. */
export function Keypad({ value, onChange, length = 6, disabled }: {
  value: string; onChange: (v: string) => void; length?: number; disabled?: boolean;
}) {
  const { t, d } = useI18n();
  const press = (k: string) => {
    if (disabled) return;
    if (k === "del") onChange(value.slice(0, -1));
    else if (k === "clr") onChange("");
    else if (value.length < length) onChange(value + k);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(8);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("del");
      else if (e.key === "Escape") press("clr");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clr", "0", "del"];
  return (
    <div dir="ltr" className="flex flex-col items-center gap-6">
      <output aria-live="polite" aria-label={t.join.codeLabel} className="flex gap-2">
        {Array.from({ length }, (_, i) => (
          <span
            key={i}
            className={`flex h-16 w-12 items-center justify-center rounded-2xl text-3xl font-extrabold tabular-nums sm:w-14 ${
              i === value.length && !disabled ? "bg-surface-2 ring-2 ring-accent" : "bg-surface-2"
            }`}
          >
            {value[i] ? d(value[i]) : ""}
          </span>
        ))}
      </output>
      <div role="group" aria-label={t.join.keypadLabel} className="grid w-full max-w-xs grid-cols-3 gap-3">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            disabled={disabled}
            onClick={() => press(k)}
            aria-label={k === "del" ? t.join.delete : k === "clr" ? t.join.clear : t.join.digit(k)}
            className={`flex h-16 items-center justify-center rounded-2xl text-2xl font-bold transition-transform active:scale-95 disabled:opacity-40 ${
              k.length > 1 ? "bg-transparent text-base text-muted" : "bg-surface"
            }`}
          >
            {k === "del" ? "⌫" : k === "clr" ? t.join.clear : d(k)}
          </button>
        ))}
      </div>
    </div>
  );
}
