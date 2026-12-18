"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { controlClassAction } from "@/app/coach/actions";
import type { ControlAction } from "@/lib/server/backend";
import type { SessionStatus } from "@/lib/types";
import { useI18n } from "../I18nProvider";

/** Minimal clock control for this slice; the full host console lands with the session player. */
export function HostControls({ sessionId, status }: { sessionId: string; status: SessionStatus }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const act = (a: ControlAction) => start(async () => { await controlClassAction(sessionId, a); router.refresh(); });
  if (status === "ended") return null;
  return (
    <div className="flex flex-wrap gap-3">
      {status === "lobby" && <button type="button" className="btn btn-primary grow text-xl" disabled={pending} onClick={() => act("start")}>{t.host.start}</button>}
      {status === "live" && <button type="button" className="btn btn-secondary grow" disabled={pending} onClick={() => act("pause")}>{t.host.pause}</button>}
      {status === "paused" && <button type="button" className="btn btn-primary grow" disabled={pending} onClick={() => act("resume")}>{t.host.resume}</button>}
    </div>
  );
}
