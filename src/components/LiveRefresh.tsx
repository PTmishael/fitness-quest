"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useSessionClock } from "@/lib/client/useSessionClock";
import type { SessionState } from "@/lib/types";

/** Re-renders a server page when the live session's status or roster changes (replaces polling). */
export function LiveRefresh({ initial }: { initial: SessionState }) {
  const router = useRouter();
  const { state } = useSessionClock(initial.id, initial);
  const key = `${state.status}:${state.participants}`;
  const first = useRef(key);
  useEffect(() => { if (key !== first.current) { first.current = key; router.refresh(); } }, [key, router]);
  return null;
}
