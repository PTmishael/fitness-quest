"use client";

import { useEffect, useState } from "react";

/** Keeps the screen awake while `active` (§4). Re-acquires after tab switches; silently no-ops where unsupported. */
export function useWakeLock(active: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      try {
        if (document.visibilityState !== "visible") return;
        lock = await navigator.wakeLock.request("screen");
        if (cancelled) { void lock.release(); return; }
        setHeld(true);
        lock.addEventListener("release", () => setHeld(false));
      } catch {
        setHeld(false); // low battery / permissions policy — graceful fallback
      }
    };
    void acquire();
    // The browser drops the lock when the tab is hidden; take it back on return.
    const onVis = () => { if (document.visibilityState === "visible" && (!lock || lock.released)) void acquire(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { cancelled = true; document.removeEventListener("visibilitychange", onVis); void lock?.release().catch(() => {}); };
  }, [active]);
  return held;
}
