import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Builder } from "@/components/coach/Builder";
import { backend } from "@/lib/server/backend";
import { getT } from "@/lib/server/i18n";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const w = await (await backend()).getWorkout((await params).id).catch(() => null);
  return { title: w?.title || (await getT()).builder.untitled };
}

export default async function BuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await backend();
  const me = await b.currentUser();
  if (!me) redirect(`/sign-in?next=/coach/workouts/${id}`);
  if (me.role !== "trainer") redirect("/coach");
  const w = await b.getWorkout(id);
  if (!w) notFound();
  // key: remount with fresh state if the server copy changes (e.g. after restore)
  return <Builder key={`${w.id}:${w.status}`} initial={w} />;
}
