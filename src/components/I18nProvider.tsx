"use client";

import { createContext, useContext, useMemo } from "react";
import { dirFor, getDict, localizeDigits, numberFormatter, type Dict } from "@/i18n";
import type { Locale } from "@/lib/types";

interface I18n {
  t: Dict;
  locale: Locale;
  dir: "rtl" | "ltr";
  arabicIndic: boolean;
  /** Format a number in the active numeral system. */
  n: (v: number) => string;
  /** Localize digits inside a preformatted string such as "8:00". */
  d: (s: string) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ locale, arabicIndic, children }: { locale: Locale; arabicIndic: boolean; children: React.ReactNode }) {
  const value = useMemo<I18n>(() => ({
    t: getDict(locale),
    locale,
    dir: dirFor(locale),
    arabicIndic,
    n: numberFormatter(locale, arabicIndic),
    d: (s: string) => localizeDigits(s, locale, arabicIndic),
  }), [locale, arabicIndic]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside I18nProvider");
  return v;
}
