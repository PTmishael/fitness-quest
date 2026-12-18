import "server-only";
import { cookies, headers } from "next/headers";
import { LOCALE_COOKIE, NUMERALS_COOKIE, getDict, isLocale } from "@/i18n";
import type { Locale } from "@/lib/types";

export async function getLocale(): Promise<Locale> {
  const c = (await cookies()).get(LOCALE_COOKIE)?.value;
  if (isLocale(c)) return c;
  const accept = (await headers()).get("accept-language") ?? "";
  return /^ar\b/i.test(accept.trim()) ? "ar" : "en";
}

export async function getArabicIndic(): Promise<boolean> {
  return (await cookies()).get(NUMERALS_COOKIE)?.value === "arab";
}

export async function getT() {
  return getDict(await getLocale());
}
