"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IS_DEMO } from "@/lib/env";
import type { ChatKind, ChatMessage, ChatView, SendChatResult } from "@/lib/chat";
import { listChatAction, sendChatAction, setChatEnabledAction, setChatMutedAction } from "@/app/play/actions";

/** A reaction that just arrived, for the floating animation. */
export interface Burst { key: number; body: string; mine: boolean; left: number }

const KEEP = 60;

/**
 * Class chat (D-77). Same contract as the clock: a live hint (Supabase
 * broadcast on "chat:<id>", or SSE in Demo mode) only triggers a re-read from
 * the server, plus a 15 s poll as a fallback.
 */
export function useChat(sessionId: string, enabled: boolean) {
  const [view, setView] = useState<Omit<ChatView, "messages"> | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [unread, setUnread] = useState(0);
  const cursor = useRef(0);
  const loaded = useRef(false);
  const openRef = useRef(false);
  const notify = useRef<() => void>(() => {});
  const inflight = useRef(false);
  const again = useRef(false);

  const refresh = useCallback(async () => {
    if (inflight.current) { again.current = true; return; }
    inflight.current = true;
    try {
      do {
        again.current = false;
        const v = await listChatAction(sessionId, loaded.current ? cursor.current : 0);
        if (!v) break;
        const { messages: fresh, ...rest } = v;
        setView(rest);
        const first = !loaded.current;
        loaded.current = true;
        const newer = fresh.filter((m) => m.id > cursor.current || first);
        if (!newer.length) continue;
        cursor.current = Math.max(cursor.current, ...newer.map((m) => m.id));
        setMessages((old) => (first ? newer : [...old, ...newer]).filter((m) => m.kind === "text").slice(-KEEP));
        if (first) continue; // history: no animations, nothing "unread"
        const reacts = newer.filter((m) => m.kind === "reaction");
        if (reacts.length) {
          setBursts((b) => [...b, ...reacts.slice(-8).map((m) => ({ key: m.id, body: m.body, mine: m.mine, left: 10 + Math.random() * 80 }))].slice(-16));
        }
        const fromOthers = newer.filter((m) => m.kind === "text" && !m.mine).length;
        if (fromOthers && !openRef.current) setUnread((u) => u + fromOthers);
      } while (again.current);
    } finally {
      inflight.current = false;
    }
  }, [sessionId]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const id = setInterval(refresh, 15_000);
    let es: EventSource | null = null;
    let cancelled = false;
    let remove: (() => void) | null = null;
    if (IS_DEMO) {
      es = new EventSource(`/api/sessions/${sessionId}/chat`);
      es.onmessage = () => void refresh();
    } else {
      void import("./supabaseBrowser").then(({ supabaseBrowser }) => {
        if (cancelled) return;
        const sb = supabaseBrowser();
        const ch = sb.channel(`chat:${sessionId}`).on("broadcast", { event: "chat" }, () => void refresh()).subscribe();
        notify.current = () => void ch.send({ type: "broadcast", event: "chat", payload: {} });
        remove = () => void sb.removeChannel(ch);
      });
    }
    return () => {
      clearInterval(id);
      cancelled = true;
      es?.close();
      remove?.();
      notify.current = () => {};
    };
  }, [sessionId, enabled, refresh]);

  // Animations finish after ~2.4 s; drop them so the list stays short.
  useEffect(() => {
    if (!bursts.length) return;
    const id = setTimeout(() => setBursts((b) => b.slice(1)), 2600);
    return () => clearTimeout(id);
  }, [bursts]);

  const send = useCallback(async (kind: ChatKind, body: string): Promise<SendChatResult> => {
    const r = await sendChatAction(sessionId, kind, body);
    if (r.ok) { await refresh(); notify.current(); }
    return r;
  }, [sessionId, refresh]);

  const setOpen = useCallback((open: boolean) => {
    openRef.current = open;
    if (open) setUnread(0);
  }, []);

  const setChatOn = useCallback(async (on: boolean) => {
    if (await setChatEnabledAction(sessionId, on)) { await refresh(); notify.current(); }
  }, [sessionId, refresh]);

  const setMuted = useCallback(async (userId: string, muted: boolean) => {
    if (await setChatMutedAction(sessionId, userId, muted)) { await refresh(); notify.current(); }
  }, [sessionId, refresh]);

  return { view, messages, bursts, unread, send, setOpen, setChatOn, setMuted };
}
