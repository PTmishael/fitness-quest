import { IS_DEMO } from "@/lib/env";
import { backend } from "@/lib/server/backend";

export const dynamic = "force-dynamic";

/**
 * Demo-mode chat hints (Server-Sent Events): an empty message whenever the
 * class chat changes; the client then re-reads it. With Supabase, clients use
 * the Realtime broadcast channel "chat:<id>" instead.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!IS_DEMO) return new Response(null, { status: 404 });
  const { id } = await params;
  if (!(await (await backend()).listChat(id, 0))) return new Response(null, { status: 404 });
  const { subscribe, chatTopic } = await import("@/lib/server/mock/bus");
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const unsub = subscribe(chatTopic(id), () => controller.enqueue(enc.encode(`data: 1\n\n`)));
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
