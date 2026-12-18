"use client";

import { useActionState, useState } from "react";
import { signInAction, signUpAction, type FormState } from "@/app/actions";
import { useI18n } from "./I18nProvider";

export function AuthForm({ next, initialMode }: { next: string; initialMode: "signin" | "signup" }) {
  const { t } = useI18n();
  const [mode, setMode] = useState(initialMode);
  const [state, action, pending] = useActionState<FormState, FormData>(
    mode === "signin" ? signInAction : signUpAction,
    undefined,
  );
  const errorText: Record<string, string> = {
    invalid: t.auth.invalid, exists: t.auth.exists, weak: t.auth.weakPassword, name: t.join.nameInvalid,
  };
  return (
    <form action={action} className="card flex flex-col gap-5" key={mode}>
      <h1 className="text-2xl font-extrabold">{mode === "signin" ? t.auth.signInTitle : t.auth.signUpTitle}</h1>
      <input type="hidden" name="next" value={next} />
      {mode === "signup" && (
        <>
          <div>
            <label className="label" htmlFor="displayName">{t.auth.displayName}</label>
            <input id="displayName" name="displayName" className="field" required minLength={2} maxLength={24} autoComplete="nickname" />
          </div>
          <fieldset>
            <legend className="label">{t.auth.role}</legend>
            <div className="grid grid-cols-2 gap-3">
              {(["athlete", "trainer"] as const).map((r) => (
                <label key={r} className="flex min-h-14 cursor-pointer items-center justify-center rounded-2xl bg-surface-2 font-bold has-[:checked]:bg-accent has-[:checked]:text-accent-ink">
                  <input type="radio" name="role" value={r} defaultChecked={r === "athlete"} className="sr-only" />
                  {r === "athlete" ? t.auth.roleAthlete : t.auth.roleTrainer}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      )}
      <div>
        <label className="label" htmlFor="email">{t.auth.email}</label>
        <input id="email" name="email" type="email" dir="ltr" className="field" required autoComplete="email" />
      </div>
      <div>
        <label className="label" htmlFor="password">{t.auth.password}</label>
        <input id="password" name="password" type="password" dir="ltr" className="field" required minLength={mode === "signup" ? 8 : 1}
          autoComplete={mode === "signin" ? "current-password" : "new-password"} />
      </div>
      {state?.error && <p role="alert" className="text-prepare">{errorText[state.error] ?? t.common.tryAgain}</p>}
      {state?.info === "check_email" && <p role="status" className="text-cool">{t.auth.checkEmail}</p>}
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? t.common.loading : mode === "signin" ? t.auth.submitSignIn : t.auth.submitSignUp}
      </button>
      <button type="button" className="btn btn-ghost text-muted" onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>
        {mode === "signin" ? t.auth.toSignUp : t.auth.toSignIn}
      </button>
    </form>
  );
}
