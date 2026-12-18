import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { backend } from "@/lib/server/backend";
import { getArabicIndic, getLocale, getT } from "@/lib/server/i18n";
import { formatClock, workoutSeconds } from "@/lib/timeline";
import { localizeDigits } from "@/i18n";
import { NewWorkoutButtons, WorkoutActions } from "@/components/coach/WorkoutActions";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).coach.title };
}

const ORDER = { draft: 0, published: 0, archived: 1 } as const;

export default async function CoachPage() {
  const b = await backend();
  const [t, me, locale, arabicIndic] = await Promise.all([getT(), b.currentUser(), getLocale(), getArabicIndic()]);
  if (!me) redirect("/sign-in?next=/coach");
  if (me.role !== "trainer") {
    return (
      <div className="mx-auto max-w-lg pt-6">
        <p className="card">{t.coach.trainerOnly}</p>
        <Link href="/sign-in?mode=signup&next=/coach" className="btn btn-primary mt-4 w-full">{t.auth.signUpTitle}</Link>
      </div>
    );
  }
  const workouts = (await b.listMyWorkouts()).sort((x, y) => ORDER[x.status] - ORDER[y.status]);
  return (
    <div className="flex flex-col gap-5 pt-4">
      <h1 className="text-3xl font-extrabold">{t.coach.title}</h1>
      <section className="card flex flex-col gap-3">
        <NewWorkoutButtons />
        <p className="text-sm text-muted">{t.builder.templateHint}</p>
      </section>
      {workouts.length === 0 && <p className="card text-muted">{t.coach.empty}</p>}
      <ul className="grid gap-4 md:grid-cols-2">
        {workouts.map((w) => (
          <li key={w.id} className={`card flex flex-col gap-3 ${w.status === "archived" ? "opacity-70" : ""}`}>
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 break-words text-xl font-extrabold">{w.title || t.builder.untitled}</h2>
              <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${w.status === "published" ? "bg-work/15 text-work" : "bg-surface-2 text-muted"}`}>
                {t.coach.status[w.status]}
              </span>
            </div>
            {w.description && <p className="text-muted">{w.description}</p>}
            <p className="font-semibold">
              <bdi>{t.coach.minutes(localizeDigits(formatClock(workoutSeconds(w)), locale, arabicIndic))}</bdi> · {t.coach.blocks(w.blocks.length)}
            </p>
            <WorkoutActions id={w.id} status={w.status} />
          </li>
        ))}
      </ul>
    </div>
  );
}
