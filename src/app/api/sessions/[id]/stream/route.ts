import { IS_DEMO } from "@/lib/env";
import { backend } from "@/lib/server/backend";

export const dynamic = "force-dynamic";

/**
 * Demo-mode live channel (Server-Sent Events). Pushes the full state on every
 * change, plus a heartbeat. With Supabase, clients use Realtime broadcast instead.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!IS_DEMO) return new Response(null, { status: 404 });
  const { id } = await params;
  // Membership is checked once, inside the request scope (cookies available).
  if (!(await (await backend()).getSessionState(id))) return new Response(null, { status: 404 });

  const [{ subscribe, sessionTopic }, { db }, { stateOf }] = await Promise.all([
    import("@/lib/server/mock/bus"), import("@/lib/server/mock/store"), import("@/lib/server/mock/sessions"),
  ]);
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = () => {
        const s = db().sessions.get(id);
        if (s) controller.enqueue(enc.encode(`data: ${JSON.stringify(stateOf(s))}\n\n`));
      };
      send();
      const unsub = subscribe(sessionTopic(id), send);
      const hb = setInterval(() => controller.enqueue(enc.encode(`: hb\n\n`)), 15_000);
      cleanup = () => { unsub(); clearInterval(hb); try { controller.close(); } catch { /* already closed */ } };
      req.signal.addEventListener("abort", () => cleanup());
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" },
  });
}
