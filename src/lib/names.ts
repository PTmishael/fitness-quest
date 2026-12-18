import type { Locale } from "./types";

/**
 * Anonymous-by-default display names (§6). These are generated user DATA (a
 * name the player can keep or edit), not interface copy, so they live here
 * rather than in the dictionary.
 */
const ADJ = {
  en: ["Swift", "Brave", "Quiet", "Bold", "Steady", "Lucky", "Nimble", "Mighty", "Calm", "Bright", "Clever", "Rapid"],
  ar: ["الصقر", "النمر", "الفهد", "الذئب", "النسر", "الحصان", "الدلفين", "الغزال", "الأسد", "الثعلب", "البومة", "الفيل"],
};
const NOUN = {
  en: ["Falcon", "Otter", "Tiger", "Comet", "Lynx", "Orca", "Fox", "Panda", "Hawk", "Wolf", "Gecko", "Bison"],
  ar: ["السريع", "الشجاع", "الهادئ", "الجريء", "الثابت", "المحظوظ", "الرشيق", "القوي", "الساكن", "اللامع", "الذكي", "الخاطف"],
};

export function randomDisplayName(locale: Locale, rand: () => number = Math.random): string {
  const a = ADJ[locale], n = NOUN[locale];
  const pick = (xs: string[]) => xs[Math.floor(rand() * xs.length)];
  return `${pick(a)} ${pick(n)}`;
}

export function isValidDisplayName(s: string) {
  const t = s.trim();
  return t.length >= 2 && t.length <= 24;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? "?") + (parts[1]?.[0] ?? "");
}
