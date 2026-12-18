"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { createWorkoutAction, duplicateWorkoutAction, openClassAction, setStatusAction } from "@/app/coach/actions";
import type { WorkoutStatus } from "@/lib/types";
import { useI18n } from "../I18nProvider";

export function NewWorkoutButtons() {
  const { t } = useI18n();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <button type="button" className="btn btn-primary" disabled={pending} onClick={() => start(() => createWorkoutAction("template"))}>
        {t.builder.newFromTemplate}
      </button>
      <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => start(() => createWorkoutAction("blank"))}>
        {t.builder.newBlank}
      </button>
    </div>
  );
}

export function WorkoutActions({ id, status }: { id: string; status: WorkoutStatus }) {
  const { t } = useI18n();
  const b = t.builder;
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const set = (s: WorkoutStatus) => start(async () => {
    const r = await setStatusAction(id, s);
    setError(r.ok ? null : r.issues?.length ? b.issuesTitle(r.issues.length) : t.common.tryAgain);
  });
  return (
    <div className="mt-auto flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Link href={`/coach/workouts/${id}`} className="btn btn-secondary">{b.edit}</Link>
        {status === "published" && (
          <button type="button" className="btn btn-primary" disabled={pending}
            onClick={() => start(async () => { const r = await openClassAction(id); if (r?.error) setError(t.host.openError); })}>
            {b.openClass}
          </button>
        )}
        {status === "draft" && <button type="button" className="btn btn-primary" disabled={pending} onClick={() => set("published")}>{b.publish}</button>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-ghost !px-3 text-sm text-muted" disabled={pending} onClick={() => start(() => duplicateWorkoutAction(id))}>{b.duplicate}</button>
        {status === "published" && <button type="button" className="btn btn-ghost !px-3 text-sm text-muted" disabled={pending} onClick={() => set("draft")}>{b.unpublish}</button>}
        {status !== "archived"
          ? <button type="button" className="btn btn-ghost !px-3 text-sm text-muted" disabled={pending} onClick={() => set("archived")}>{b.archive}</button>
          : <button type="button" className="btn btn-ghost !px-3 text-sm text-muted" disabled={pending} onClick={() => set("draft")}>{b.unarchive}</button>}
      </div>
      {error && <p role="alert" className="text-sm text-prepare">{error}</p>}
    </div>
  );
}
