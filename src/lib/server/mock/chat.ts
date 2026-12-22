import "server-only";
import { CHAT_HISTORY, normalizeChat, REACTION_GAP_MS, TEXT_GAP_MS, type ChatKind, type ChatMessage, type ChatView, type SendChatResult } from "@/lib/chat";
import { db, type MockDb } from "./store";
import { chatTopic, publish } from "./bus";

/** Demo-mode class chat — same rules as send_chat / list_chat in 0012. */

const OPEN = new Set(["lobby", "live", "paused"]);
const messages = (d: MockDb) => (d.messages ??= []); // a store created before this feature (dev hot reload)

function membership(d: MockDb, sessionId: string, me: string) {
  const s = d.sessions.get(sessionId);
  if (!s) return null;
  const part = d.participants.find((p) => p.sessionId === sessionId && p.userId === me);
  const isHost = s.hostId === me;
  return isHost || part ? { s, part, isHost } : null;
}

export function listChat(sessionId: string, me: string, after: number): ChatView | null {
  const d = db();
  const m = membership(d, sessionId, me);
  if (!m || m.s.mode !== "class") return null;
  const all = messages(d).filter((x) => x.sessionId === sessionId);
  const rows = after > 0 ? all.filter((x) => x.id > after).slice(0, 100) : all.slice(-CHAT_HISTORY);
  return {
    enabled: m.s.chatEnabled !== false,
    muted: !!m.part?.chatMuted,
    isHost: m.isHost,
    mutedIds: m.isHost ? d.participants.filter((p) => p.sessionId === sessionId && p.chatMuted).map((p) => p.userId) : [],
    messages: rows.map((x): ChatMessage => {
      const p = d.profiles.get(x.userId);
      return { id: x.id, kind: x.kind, body: x.body, at: x.at, userId: x.userId,
        displayName: p?.displayName ?? "—", avatarHue: p?.avatarHue ?? 0, isHost: x.userId === m.s.hostId, mine: x.userId === me };
    }),
  };
}

export function sendChat(sessionId: string, me: string, kind: ChatKind, raw: unknown): SendChatResult {
  const d = db();
  const m = membership(d, sessionId, me);
  if (!m || m.s.mode !== "class" || !OPEN.has(m.s.status)) return { ok: false, error: "closed" };
  const body = normalizeChat(kind, raw);
  if (!body) return { ok: false, error: "invalid" };
  if (m.part?.chatMuted) return { ok: false, error: "muted" };
  if (kind === "text" && m.s.chatEnabled === false) return { ok: false, error: "off" };
  const now = Date.now();
  const last = messages(d).findLast((x) => x.sessionId === sessionId && x.userId === me && x.kind === kind);
  if (last && now - last.at < (kind === "text" ? TEXT_GAP_MS : REACTION_GAP_MS)) return { ok: false, error: "too_fast" };
  d.nextMessageId ??= 1;
  messages(d).push({ id: d.nextMessageId++, sessionId, userId: me, kind, body, at: now });
  publish(chatTopic(sessionId));
  return { ok: true };
}

function hostSession(sessionId: string, me: string) {
  const s = db().sessions.get(sessionId);
  if (!s || s.hostId !== me) throw new Error("host only");
  return s;
}

export function setChatEnabled(sessionId: string, me: string, enabled: boolean) {
  hostSession(sessionId, me).chatEnabled = enabled;
  publish(chatTopic(sessionId));
}

export function setChatMuted(sessionId: string, me: string, userId: string, muted: boolean) {
  hostSession(sessionId, me);
  const p = db().participants.find((x) => x.sessionId === sessionId && x.userId === userId);
  if (!p) throw new Error("not in this class");
  p.chatMuted = muted;
  publish(chatTopic(sessionId));
}

/** Messages vanish when the class ends (like the trigger in 0012). */
export function clearChat(sessionId: string) {
  const d = db();
  d.messages = messages(d).filter((x) => x.sessionId !== sessionId);
  publish(chatTopic(sessionId));
}

/** Account deletion: your messages go too. */
export function forgetUserChat(userId: string) {
  const d = db();
  d.messages = messages(d).filter((x) => x.userId !== userId);
}
