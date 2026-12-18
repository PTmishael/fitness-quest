import { IS_DEMO } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Demo-mode leaderboard hint channel (Server-Sent Events). Carries no data —
 * just "changed" — and clients re-read the boards through the server, exactly
 * like the Supabase broadcast hint on channel `leaderboard`.
 */
export async function GET(req: Request) {
  if (!IS_DEMO) return new Response(null, { status: 404 });
  const { subscribe, LEADERBOARD_TOPIC } = await import("@/lib/server/mock/bus");
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const unsub = subscribe(LEADERBOARD_TOPIC, () => controller.enqueue(enc.encode("data: changed\n\n")));
      const hb = setInterval(() => controller.enqueue(enc.encode(": hb\n\n")), 15_000);
      cleanup = () => { unsub(); clearInterval(hb); try { controller.close(); } catch { /* already closed */ } };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" },
  });
}
