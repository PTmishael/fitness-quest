"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { backend, type ProfilePatch } from "@/lib/server/backend";
import { LOCALE_COOKIE, NUMERALS_COOKIE, isLocale } from "@/i18n";
import { isValidDisplayName } from "@/lib/names";
import { getLocale } from "@/lib/server/i18n";
import { IS_DEMO } from "@/lib/env";
import { SEED_COACH_EMAIL, SEED_COACH_PASSWORD } from "@/lib/seed";
import type { Role } from "@/lib/types";

const YEAR = 60 * 60 * 24 * 365;

/** Only allow same-site relative redirects. */
function safeNext(next: unknown, fallback = "/") {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : fallback;
}

export async function setLocaleAction(locale: string) {
  if (!isLocale(locale)) return;
  (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: YEAR, sameSite: "lax" });
  const b = await backend();
  if (await b.currentUser()) await b.updateProfile({ locale }).catch(() => {});
  revalidatePath("/", "layout");
}

export async function setNumeralsAction(arabicIndic: boolean) {
  (await cookies()).set(NUMERALS_COOKIE, arabicIndic ? "arab" : "latn", { path: "/", maxAge: YEAR, sameSite: "lax" });
  revalidatePath("/", "layout");
}

export type FormState = { error?: string; info?: string } | undefined;

export async function signInAction(_: FormState, form: FormData): Promise<FormState> {
  const res = await (await backend()).signIn(String(form.get("email") ?? ""), String(form.get("password") ?? ""));
  if (!res.ok) return { error: res.error };
  redirect(await landingFor(safeNext(form.get("next"), "")));
}

export async function signUpAction(_: FormState, form: FormData): Promise<FormState> {
  const displayName = String(form.get("displayName") ?? "");
  if (!isValidDisplayName(displayName)) return { error: "name" };
  const role: Role = form.get("role") === "trainer" ? "trainer" : "athlete";
  const res = await (await backend()).signUp({
    email: String(form.get("email") ?? ""), password: String(form.get("password") ?? ""),
    displayName, role, locale: await getLocale(),
  });
  if (!res.ok) return { error: res.error };
  if (res.needsConfirmation) return { info: "check_email" };
  redirect(await landingFor(safeNext(form.get("next"), "")));
}

export async function demoCoachAction() {
  if (!IS_DEMO) return;
  await (await backend()).signIn(SEED_COACH_EMAIL, SEED_COACH_PASSWORD);
  redirect("/coach");
}

export async function signOutAction() {
  await (await backend()).signOut();
  redirect("/");
}

/** Where to go after auth: readiness screen first (once), then next or a role default. */
async function landingFor(next: string) {
  const me = await (await backend()).currentUser();
  const dest = next || (me?.role === "trainer" ? "/coach" : "/");
  if (me && !me.readinessConfirmedAt && me.role === "athlete") return `/ready?next=${encodeURIComponent(dest)}`;
  return dest;
}

export async function checkCodeAction(code: string) {
  if (!/^\d{6}$/.test(code)) return "not_found" as const;
  const status = await (await backend()).peekSession(code);
  if (!status) return "not_found" as const;
  return status === "ended" ? ("ended" as const) : ("ok" as const);
}

export async function joinClassAction(code: string, displayName: string): Promise<{ error: string } | undefined> {
  const b = await backend();
  let me = await b.currentUser();
  if (!me) {
    if (!isValidDisplayName(displayName)) return { error: "name" };
    me = await b.signInAsGuest(displayName, await getLocale());
  }
  const res = await b.joinSession(code);
  if (!res.ok) return { error: res.error };
  const dest = `/play/${res.sessionId}`;
  redirect(me.readinessConfirmedAt ? dest : `/ready?next=${encodeURIComponent(dest)}`);
}

export async function confirmReadinessAction(form: FormData) {
  await (await backend()).updateProfile({ readinessConfirmedAt: new Date().toISOString() });
  redirect(safeNext(form.get("next")));
}

export async function updateProfileAction(_: FormState, form: FormData): Promise<FormState> {
  const displayName = String(form.get("displayName") ?? "");
  if (!isValidDisplayName(displayName)) return { error: "name" };
  const realName = String(form.get("realName") ?? "").trim();
  const visibility = String(form.get("visibility"));
  const patch: ProfilePatch = {
    displayName: displayName.trim(),
    realName: realName ? realName.slice(0, 80) : null,
    showRealName: form.get("showRealName") === "on",
    onLeaderboard: form.get("onLeaderboard") === "on",
    visibility: visibility === "friends" || visibility === "private" ? visibility : "public",
  };
  await (await backend()).updateProfile(patch);
  revalidatePath("/me");
  return { info: "saved" };
}

export async function deleteAccountAction(form: FormData) {
  if (form.get("confirm") !== "DELETE") return;
  await (await backend()).deleteAccount();
  redirect("/");
}
