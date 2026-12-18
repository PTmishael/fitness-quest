"use client";

import { useEffect, useRef } from "react";
import { IS_DEMO } from "@/lib/env";

/**
 * Live leaderboard (§11 "updates live when someone finishes").
 * Demo: SSE hint from the server. Supabase: Realtime broadcast hint on channel
 * `leaderboard`. Either way the payload is ignored and the page re-reads the
 * boards from the server, so a spoofed hint can't change what anyone sees.
 */
export function useLeaderboardLive(onChange: () => void) {
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => { clearTimeout(timer); timer = setTimeout(() => cb.current(), 300); }; // coalesce bursts
    let close = () => {};
    let cancelled = false;
    if (IS_DEMO) {
      const es = new EventSource("/api/leaderboard/stream");
      es.onmessage = fire;
      close = () => es.close();
    } else {
      void import("./supabaseBrowser").then(({ supabaseBrowser }) => {
        if (cancelled) return;
        const sb = supabaseBrowser();
        const ch = sb.channel("leaderboard").on("broadcast", { event: "changed" }, fire).subscribe();
        close = () => void sb.removeChannel(ch);
      });
    }
    const onVis = () => { if (document.visibilityState === "visible") fire(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { cancelled = true; clearTimeout(timer); close(); document.removeEventListener("visibilitychange", onVis); };
  }, []);
}

/** Tell open leaderboards to re-read (Supabase mode; the Demo server publishes by itself). */
export function notifyLeaderboard() {
  if (IS_DEMO) return;
  void import("./supabaseBrowser").then(({ supabaseBrowser }) => {
    const sb = supabaseBrowser();
    const ch = sb.channel("leaderboard");
    ch.subscribe((status: string) => {
      if (status !== "SUBSCRIBED") return;
      void ch.send({ type: "broadcast", event: "changed", payload: {} }).finally(() => void sb.removeChannel(ch));
    });
  });
}
