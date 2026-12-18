import en, { type Dict } from "./en";
import ar from "./ar";
import type { Locale } from "@/lib/types";

export type { Dict };
export const LOCALES: Locale[] = ["en", "ar"];
export const LOCALE_COOKIE = "fq_locale";
export const NUMERALS_COOKIE = "fq_numerals";

export function getDict(locale: Locale): Dict {
  return locale === "ar" ? ar : en;
}

export function dirFor(locale: Locale): "rtl" | "ltr" {
  return locale === "ar" ? "rtl" : "ltr";
}

export function isLocale(v: unknown): v is Locale {
  return v === "en" || v === "ar";
}

/** Number formatting. Arabic defaults to Latin digits; Arabic-Indic is opt-in (§8). */
export function numberFormatter(locale: Locale, arabicIndic: boolean) {
  const tag = locale === "ar" ? (arabicIndic ? "ar-EG" : "ar-u-nu-latn") : "en";
  const nf = new Intl.NumberFormat(tag);
  return (n: number) => nf.format(n);
}

/** Converts any digits in a string (e.g. "8:00") to the chosen numeral system. */
export function localizeDigits(s: string, locale: Locale, arabicIndic: boolean) {
  if (locale !== "ar" || !arabicIndic) return s;
  return s.replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}
