"use client";

import { useEffect, useRef } from "react";
import type { LevelState } from "@/lib/levels";
import { useI18n } from "../I18nProvider";
import { LevelChest, LevelMap, LevelSummary } from "./LevelMap";

/** The live level map, opened from the class screen's map button. */
export function LevelMapSheet({ levels, onClose }: { levels: LevelState[]; onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dlg = ref.current;
    dlg?.showModal();
    return () => dlg?.close();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={t.levels.title}
      onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}
      className="mb-0 mt-auto max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-canvas p-4 text-ink backdrop:bg-black/60 sm:mx-auto">
      <div className="flex flex-col gap-4 pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center gap-3">
          <h2 className="grow text-xl font-extrabold">{t.levels.title}</h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label={t.levels.closeMap}
            className="inline-flex size-14 items-center justify-center rounded-full bg-surface-2 text-xl"><span aria-hidden>✕</span></button>
        </div>
        <LevelSummary levels={levels} />
        <LevelMap levels={levels} />
        <LevelChest state="locked" />
      </div>
    </dialog>
  );
}
