/**
 * Class chat and quick reactions (D-77). Shared by both backends and the UI.
 * Only people in the class (the host and the athletes who joined) can read or
 * send; messages are deleted when the class ends. The coach can turn text chat
 * off for everyone and mute one person (text and reactions).
 */
export const REACTIONS = ["💪", "🔥", "👏", "⚡"] as const;
export type Reaction = (typeof REACTIONS)[number];
export type ChatKind = "text" | "reaction";

export const CHAT_MAX = 140;
/** Minimum gap between two of your own messages / reactions (server-enforced). */
export const TEXT_GAP_MS = 2000;
export const REACTION_GAP_MS = 700;
/** How much history a new screen loads. */
export const CHAT_HISTORY = 40;

export interface ChatMessage {
  id: number;
  kind: ChatKind;
  body: string;
  at: number;
  userId: string;
  displayName: string;
  avatarHue: number;
  isHost: boolean;
  /** Sent by you. */
  mine: boolean;
}

export interface ChatView {
  /** Text chat on for this class (reactions always work unless you're muted). */
  enabled: boolean;
  /** You were muted by the coach. */
  muted: boolean;
  isHost: boolean;
  /** Host only: who is muted. */
  mutedIds: string[];
  /** Oldest first. */
  messages: ChatMessage[];
}

export type SendChatError = "off" | "muted" | "too_fast" | "invalid" | "closed";
export type SendChatResult = { ok: true } | { ok: false; error: SendChatError };

/** Trim, collapse whitespace, drop control characters. Null if empty or too long. */
export function normalizeChat(kind: ChatKind, body: unknown): string | null {
  if (typeof body !== "string") return null;
  if (kind === "reaction") return (REACTIONS as readonly string[]).includes(body) ? body : null;
  // eslint-disable-next-line no-control-regex
  const s = body.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return s && [...s].length <= CHAT_MAX ? s : null;
}
