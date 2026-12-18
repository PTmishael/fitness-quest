"use client";

import { useSyncExternalStore } from "react";

/** Independent, persisted toggles for beeps / voice / haptics (§4, DoD: "muted independently"). */
export interface CueSettings { sound: boolean; voice: boolean; haptics: boolean }
const KEY = "fq_cues_v1";
const DEFAULTS: CueSettings = { sound: true, voice: true, haptics: true };
const listeners = new Set<() => void>();
let cache: CueSettings | null = null;

function read(): CueSettings {
  if (cache) return cache;
  try {
    cache = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    cache = DEFAULTS;
  }
  return cache!;
}

export function getCueSettings(): CueSettings {
  return typeof window === "undefined" ? DEFAULTS : read();
}

export function setCueSetting<K extends keyof CueSettings>(k: K, v: CueSettings[K]) {
  cache = { ...read(), [k]: v };
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch { /* private mode: in-memory only */ }
  listeners.forEach((l) => l());
}

export function useCueSettings(): CueSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      const onStorage = (e: StorageEvent) => { if (e.key === KEY) { cache = null; l(); } };
      window.addEventListener("storage", onStorage);
      return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); };
    },
    getCueSettings,
    () => DEFAULTS,
  );
}
