"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { notifyLeaderboard } from "@/lib/client/leaderboardLive";
import { deleteAccountAction, setNumeralsAction, updateProfileAction, type FormState } from "@/app/actions";
import type { Profile } from "@/lib/types";
import { useI18n } from "./I18nProvider";

function Toggle({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-2xl bg-surface-2 px-4">
      <span>{label}</span>
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="size-6 shrink-0 accent-[var(--color-accent)]" />
    </label>
  );
}

export function ProfileForm({ me }: { me: Profile }) {
  const { t, locale, arabicIndic } = useI18n();
  const [state, action, pending] = useActionState<FormState, FormData>(updateProfileAction, undefined);
  // Name / visibility / leave-leaderboard changes: tell open leaderboards to re-read.
  useEffect(() => { if (state?.info === "saved") notifyLeaderboard(); }, [state]);
  const [confirm, setConfirm] = useState("");
  const [numPending, startNum] = useTransition();
  return (
    <div className="flex flex-col gap-6">
      <form action={action} className="card flex flex-col gap-4">
        <div>
          <label className="label" htmlFor="displayName">{t.me.displayName}</label>
          <input id="displayName" name="displayName" className="field" defaultValue={me.displayName} required minLength={2} maxLength={24} />
        </div>
        <div>
          <label className="label" htmlFor="realName">{t.me.realName}</label>
          <input id="realName" name="realName" className="field" defaultValue={me.realName ?? ""} maxLength={80} autoComplete="name" />
        </div>
        <Toggle name="showRealName" label={t.me.showRealName} defaultChecked={me.showRealName} />
        <fieldset>
          <legend className="label">{t.me.visibility}</legend>
          <div className="grid grid-cols-3 gap-2">
            {(["public", "friends", "private"] as const).map((v) => (
              <label key={v} className="flex min-h-14 cursor-pointer items-center justify-center rounded-2xl bg-surface-2 px-2 text-center text-sm font-bold has-[:checked]:bg-accent has-[:checked]:text-accent-ink">
                <input type="radio" name="visibility" value={v} defaultChecked={me.visibility === v} className="sr-only" />
                {v === "public" ? t.me.visibilityPublic : v === "friends" ? t.me.visibilityFriends : t.me.visibilityPrivate}
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted">{t.me.visibilityHelp}</p>
        </fieldset>
        <Toggle name="onLeaderboard" label={t.me.onLeaderboard} defaultChecked={me.onLeaderboard} />
        <div className="flex items-center gap-4">
          <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? t.common.loading : t.common.save}</button>
          <span role="status" className="text-work">{state?.info === "saved" && !pending ? t.common.saved : ""}</span>
          {state?.error && <span role="alert" className="text-prepare">{t.join.nameInvalid}</span>}
        </div>
      </form>

      {locale === "ar" && (
        <label className="card flex min-h-14 cursor-pointer items-center justify-between gap-4">
          <span>{t.me.numerals}</span>
          <input type="checkbox" checked={arabicIndic} disabled={numPending} className="size-6 accent-[var(--color-accent)]"
            onChange={(e) => { const v = e.target.checked; startNum(() => setNumeralsAction(v)); }} />
        </label>
      )}

      <form action={deleteAccountAction} className="card flex flex-col gap-4 border-2 border-rest/40">
        <h2 className="text-xl font-extrabold">{t.me.dangerTitle}</h2>
        <p className="text-muted">{t.me.dangerBody}</p>
        <label className="label" htmlFor="confirm">{t.me.deleteConfirm}</label>
        <input id="confirm" name="confirm" dir="ltr" className="field" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        <button type="submit" className="btn bg-rest text-white" disabled={confirm !== t.me.deleteWord}>{t.me.deleteCta}</button>
      </form>
    </div>
  );
}
