import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SessionPlayer } from "@/components/player/SessionPlayer";
import { backend } from "@/lib/server/backend";
import { getT } from "@/lib/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).host.title };
}

/** Athlete session screen. ?mode=tv opens the gym/TV layout. */
export default async function PlayPage({ params, searchParams }: {
  params: Promise<{ sessionId: string }>; searchParams: Promise<{ mode?: string }>;
}) {
  const [{ sessionId }, { mode }] = await Promise.all([params, searchParams]);
  const b = await backend();
  if (!(await b.currentUser())) redirect(`/join`);
  const view = await b.getPlayerView(sessionId);
  if (!view) notFound();
  if (view.isHost) redirect(`/coach/class/${sessionId}${mode === "tv" ? "?mode=tv" : ""}`);
  if (view.finished) redirect(`/play/${sessionId}/summary`);
  return <SessionPlayer view={view} role="athlete" initialTv={mode === "tv"} />;
}
