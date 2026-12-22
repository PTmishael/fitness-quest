import "server-only";

/**
 * In-process pub/sub for Demo mode: the SSE route subscribes, mutations
 * publish. Stands in for Supabase Realtime broadcast (same "hint, then re-read
 * state" contract). Kept on globalThis to survive dev hot reloads.
 */
type Listener = (topic: string) => void;
const g = globalThis as unknown as { __fqBus?: Map<string, Set<Listener>> };
const topics = () => (g.__fqBus ??= new Map());

export function subscribe(topic: string, fn: Listener) {
  const set = topics().get(topic) ?? new Set<Listener>();
  set.add(fn);
  topics().set(topic, set);
  return () => { set.delete(fn); if (!set.size) topics().delete(topic); };
}

export function publish(topic: string) {
  for (const fn of topics().get(topic) ?? []) {
    try { fn(topic); } catch { /* a dead stream must not break the publisher */ }
  }
}

export const sessionTopic = (id: string) => `session:${id}`;
export const chatTopic = (id: string) => `chat:${id}`;
export const LEADERBOARD_TOPIC = "leaderboard";
