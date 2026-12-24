import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { confirmReadinessAction } from "@/app/actions";
import { backend } from "@/lib/server/backend";
import { getT } from "@/lib/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).ready.title };
}

const READY_ICONS = ["💧", "🪑"];

/** First-run readiness (§9): short, plain-language, not a medical questionnaire. */
export default async function ReadyPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const [{ next }, t, me] = await Promise.all([searchParams, getT(), (await backend()).currentUser()]);
  if (!me) redirect("/join");
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 pt-4">
      <h1 className="text-3xl font-extrabold">{t.ready.title}</h1>
      <ul className="flex flex-col gap-3">
        {t.ready.points.map((p, i) => (
          <li key={p} className="card flex items-center gap-4 !py-4 text-xl font-bold">
            <span aria-hidden className="text-4xl">{READY_ICONS[i]}</span>
            <span>{p}</span>
          </li>
        ))}
        <li className="card flex items-center gap-4 border-2 border-cool/50 !py-4 text-xl font-extrabold text-cool">
          <span aria-hidden className="text-4xl">✋</span>
          <span>{t.ready.stopAnyTime}<span className="block text-base font-bold text-ink">{t.ready.stopAnyTimeBody}</span></span>
        </li>
      </ul>
      <p className="text-sm text-muted">{t.ready.disclaimer}</p>
      <form action={confirmReadinessAction}>
        <input type="hidden" name="next" value={next ?? "/"} />
        <button type="submit" className="btn btn-primary w-full text-xl">{t.ready.confirm}</button>
      </form>
    </div>
  );
}
