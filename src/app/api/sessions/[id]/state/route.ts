import { backend } from "@/lib/server/backend";

export const dynamic = "force-dynamic";

/** Authoritative clock snapshot. Clients estimate skew from serverNow and the request round-trip. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const state = await (await backend()).getSessionState((await params).id);
  if (!state) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(state, { headers: { "cache-control": "no-store" } });
}
