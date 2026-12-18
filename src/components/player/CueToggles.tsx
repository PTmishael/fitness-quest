"use client";

import { setCueSetting, useCueSettings, type CueSettings } from "@/lib/client/cueSettings";
import { useI18n } from "../I18nProvider";

const ICONS: Record<keyof CueSettings, [on: string, off: string]> = {
  sound: ["🔔", "🔕"], voice: ["🗣️", "🤐"], haptics: ["📳", "📴"],
};

/** Beeps, voice and vibration mute independently; choices persist across sessions. */
export function CueToggles({ big }: { big?: boolean }) {
  const { t } = useI18n();
  const s = useCueSettings();
  return (
    <div className="flex gap-1">
      {(Object.keys(ICONS) as (keyof CueSettings)[]).map((k) => (
        <button key={k} type="button" aria-pressed={s[k]} onClick={() => setCueSetting(k, !s[k])}
          aria-label={`${t.player[k]}: ${s[k] ? t.player.on : t.player.off}`} title={t.player[k]}
          className={`inline-flex shrink-0 items-center justify-center rounded-full ${big ? "size-16 text-3xl" : "size-14 text-xl"} ${s[k] ? "bg-surface-2" : "bg-surface-2/40 opacity-60"}`}>
          <span aria-hidden>{ICONS[k][s[k] ? 0 : 1]}</span>
        </button>
      ))}
    </div>
  );
}
