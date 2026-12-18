"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { checkCodeAction, joinClassAction } from "@/app/actions";
import { isValidDisplayName, randomDisplayName } from "@/lib/names";
import { useI18n } from "./I18nProvider";
import { Keypad } from "./Keypad";

export function JoinFlow({ initialCode, signedInAs }: { initialCode: string; signedInAs: string | null }) {
  const { t, locale } = useI18n();
  const [code, setCode] = useState(initialCode.replace(/\D/g, "").slice(0, 6));
  const [step, setStep] = useState<"code" | "name">("code");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Anonymous-by-default name, generated client-side after mount (avoids hydration mismatch).
  useEffect(() => { setName(randomDisplayName(locale)); }, [locale]);

  const join = (c: string, n: string) =>
    start(async () => {
      const res = await joinClassAction(c, n);
      if (res?.error) setError(res.error === "ended" ? t.join.ended : res.error === "name" ? t.join.nameInvalid : t.join.notFound);
    });

  // Auto-check as soon as 6 digits are in.
  useEffect(() => {
    if (code.length !== 6 || step !== "code") { setError(null); return; }
    let live = true;
    start(async () => {
      const r = await checkCodeAction(code);
      if (!live) return;
      if (r === "ok") {
        setError(null);
        if (signedInAs) join(code, signedInAs); else setStep("name");
      } else setError(r === "ended" ? t.join.ended : t.join.notFound);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, step]);

  if (step === "name") {
    const valid = isValidDisplayName(name);
    return (
      <form
        className="card flex flex-col gap-5"
        onSubmit={(e) => { e.preventDefault(); if (valid) join(code, name); }}
      >
        <h2 className="text-2xl font-extrabold">{t.join.nameTitle}</h2>
        <p className="text-muted">{t.join.nameHint}</p>
        <div>
          <label htmlFor="displayName" className="label">{t.join.nameLabel}</label>
          <div className="flex gap-2">
            <input
              id="displayName" className="field" value={name} maxLength={24} autoComplete="nickname"
              onChange={(e) => setName(e.target.value)} aria-invalid={!valid}
            />
            <button type="button" className="btn btn-secondary shrink-0 !px-4" aria-label={t.join.shuffle}
              onClick={() => setName(randomDisplayName(locale))}>🎲</button>
          </div>
          {!valid && name.length > 0 && <p className="mt-2 text-sm text-prepare">{t.join.nameInvalid}</p>}
        </div>
        {error && <p role="alert" className="text-prepare">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn btn-secondary" onClick={() => { setStep("code"); setCode(""); }}>{t.common.back}</button>
          <button type="submit" className="btn btn-primary grow" disabled={!valid || pending}>
            {pending ? t.common.loading : t.join.joinCta}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col items-center gap-6">
      <p className="max-w-sm text-center text-muted">{t.join.codeHint}</p>
      <Keypad value={code} onChange={setCode} disabled={pending} />
      <p role="status" aria-live="polite" className="min-h-7 text-center">
        {pending ? <span className="text-muted">{t.join.checking}</span> : error ? <span className="text-prepare">{error}</span> : null}
      </p>
      {signedInAs ? (
        <p className="text-sm text-muted">{t.join.joiningAs(signedInAs)}</p>
      ) : (
        <Link href="/sign-in?next=/join" className="btn btn-ghost text-muted">{t.join.haveAccount}</Link>
      )}
    </div>
  );
}
