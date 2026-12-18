"use client";

import { useTransition } from "react";
import { setLocaleAction } from "@/app/actions";
import { useI18n } from "./I18nProvider";

export function LanguageToggle() {
  const { t, locale } = useI18n();
  const [pending, start] = useTransition();
  const other = locale === "ar" ? "en" : "ar";
  return (
    <button
      type="button"
      className="btn btn-secondary !min-h-12 !min-w-12 !px-3 text-base sm:!px-4"
      lang={other}
      aria-label={t.common.switchToLabel}
      disabled={pending}
      onClick={() => start(() => setLocaleAction(other))}
    >
      <span className="max-sm:hidden">{t.common.switchTo}</span>
      <span className="sm:hidden" aria-hidden>{t.common.switchToShort}</span>
    </button>
  );
}
