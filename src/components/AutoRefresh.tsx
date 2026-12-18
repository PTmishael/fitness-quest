"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-renders the server component on an interval (lobby polling until the live player lands). */
export function AutoRefresh({ everyMs = 3000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, everyMs);
    return () => clearInterval(id);
  }, [router, everyMs]);
  return null;
}
