import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { confirmReadinessAction } from "@/app/actions";
import { backend } from "@/lib/server/backend";
import { getT } from "@/lib/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).ready.title };
}

/** First-run readiness (§9): short, plain-language, not a medical questionnaire. */
export default async function ReadyPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }, t, me] = await Promise.all([searchParams, getT(), (await backend()).currentUser()]);
  if (!me) redirect("/join");
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 pt-4">
      <h1 className="text-3xl font-extrabold">{t.ready.title}</h1>
      <p className="text-muted">{t.ready.intro}</p>
      <ul className="flex flex-col gap-3">
        {t.ready.points.map((p) => (
          <li key={p} className="card flex items-start gap-3 !py-4">
            <span aria-hidden className="mt-1 inline-block size-3 shrink-0 rounded-full bg-work" />
            <span>{p}</span>
          </li>
        ))}
      </ul>
      <section className="card border-2 border-cool/50">
        <h2 className="text-xl font-extrabold text-cool">{t.ready.stopAnyTime}</h2>
        <p className="mt-2">{t.ready.stopAnyTimeBody}</p>
      </section>
      <p className="text-sm text-muted">{t.ready.disclaimer}</p>
      <form action={confirmReadinessAction}>
        <input type="hidden" name="next" value={next ?? "/"} />
        <button type="submit" className="btn btn-primary w-full text-xl">{t.ready.confirm}</button>
      </form>
    </div>
  );
}
