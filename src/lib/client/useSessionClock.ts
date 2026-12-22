"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IS_DEMO } from "@/lib/env";
import type { SessionState } from "@/lib/types";

/**
 * Live sync (§4). The server owns the clock; this hook only renders it.
 *  - skew   = serverNow − midpoint of the request round-trip (best sample kept)
 *  - position(t) = positionMs + (running ? t + skew − serverNow : 0)
 *  - updates: Demo → SSE stream; Supabase → Realtime broadcast hint → re-read state.
 *  - resync every 10 s, on tab focus and on reconnect.
 * A late joiner just reads the current position, so they land mid-step.
 */
export function useSessionClock(sessionId: string, initial: SessionState) {
  const [state, setRaw] = useState(initial);
  // Updates arrive by two routes (live hint + polling). A slow poll that read the
  // state before a change must not overwrite the newer one: keep the latest serverNow.
  const newest = useRef(initial.serverNow);
  const setState = useCallback((s: SessionState) => {
    if (s.serverNow < newest.current) return;
    newest.current = s.serverNow;
    setRaw(s);
  }, []);
  const skew = useRef<{ ms: number; rtt: number }>({ ms: 0, rtt: Infinity });
  const notifyRef = useRef<() => void>(() => {});

  const refresh = useCallback(async () => {
    const t0 = Date.now();
    try {
      const res = await fetch(`/api/sessions/${sessionId}/state`, { cache: "no-store" });
      const t1 = Date.now();
      if (!res.ok) return;
      const s = (await res.json()) as SessionState;
      const rtt = t1 - t0;
      // keep the lowest-latency sample (most accurate), but let it age so drift is corrected
      if (rtt <= skew.current.rtt * 1.5 || rtt < 200) skew.current = { ms: s.serverNow - (t0 + t1) / 2, rtt };
      setState(s);
    } catch { /* offline: keep ticking locally */ }
  }, [sessionId, setState]);

  useEffect(() => {
    void refresh();
    const id = setInterval(refresh, 10_000);
    const onVis = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", refresh);

    let es: EventSource | null = null;
    let cancelled = false;
    let removeChannel: (() => void) | null = null;
    if (IS_DEMO) {
      es = new EventSource(`/api/sessions/${sessionId}/stream`);
      es.onmessage = (e) => setState(JSON.parse(e.data) as SessionState);
    } else {
      void import("./supabaseBrowser").then(({ supabaseBrowser }) => {
        if (cancelled) return;
        const sb = supabaseBrowser();
        // Payload is only a hint: we re-read authoritative state, so a spoofed message can't move the clock.
        const ch = sb.channel(`session:${sessionId}`).on("broadcast", { event: "changed" }, () => void refresh()).subscribe();
        notifyRef.current = () => void ch.send({ type: "broadcast", event: "changed", payload: {} });
        removeChannel = () => void sb.removeChannel(ch);
      });
    }
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("online", refresh);
      cancelled = true;
      es?.close();
      removeChannel?.();
      notifyRef.current = () => {};
    };
  }, [sessionId, refresh, setState]);

  /** Server position right now, extrapolated locally between updates. */
  const positionAt = useCallback(
    (clientNow: number) =>
      state.running
        ? Math.min(state.totalMs, Math.max(0, state.positionMs + (clientNow + skew.current.ms - state.serverNow)))
        : state.positionMs,
    [state],
  );

  /** Apply a state we already have (e.g. returned by a control action) and tell other devices. */
  const apply = useCallback((s: SessionState | null) => {
    if (s) setState(s);
    notifyRef.current();
  }, [setState]);

  return { state, positionAt, refresh, apply };
}
