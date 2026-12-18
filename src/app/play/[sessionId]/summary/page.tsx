import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { backend } from "@/lib/server/backend";
import { getArabicIndic, getLocale, getT } from "@/lib/server/i18n";
import { localizeDigits } from "@/i18n";
import { formatClock } from "@/lib/timeline";
import { BADGES } from "@/lib/seed";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).summary.title };
}

/** Post-session summary: reads the PERSISTED result (server-computed), so reloads are safe. */
export default async function SummaryPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const b = await backend();
  const [t, me, locale, arabicIndic] = await Promise.all([getT(), b.currentUser(), getLocale(), getArabicIndic()]);
  if (!me) redirect("/join");
  const r = await b.getRunResult(sessionId);
  const D = (s: string | number) => localizeDigits(String(s), locale, arabicIndic);
  if (!r) {
    return (
      <div className="mx-auto max-w-md pt-10 text-center">
        <p className="card">{t.summary.notFinished}</p>
        <Link href={`/play/${sessionId}`} className="btn btn-primary mt-4">{t.player.viewSummary}</Link>
      </div>
    );
  }
  const full = r.completedPct >= 100;
  const rows: [string, number][] = [
    [t.summary.steps, r.stepXp], [t.summary.blockBonus, r.blockBonus], [t.summary.streakBonus, r.streakBonus], [t.summary.powerUp, r.powerUpXp],
  ];
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 pt-4">
      <h1 className="text-4xl font-extrabold">{full ? t.summary.title : t.summary.partialTitle}</h1>
      {!full && <p className="text-muted">{t.summary.partialBody}</p>}
      <section className="card flex flex-col items-center gap-1 text-center" aria-label={t.summary.xpEarned}>
        <p className="text-sm font-bold uppercase tracking-wide text-muted">{t.summary.xpEarned}</p>
        <p className="text-7xl font-black tabular-nums text-accent">+{D(r.xp)}</p>
      </section>
      <section className="card">
        <dl className="flex flex-col gap-2">
          {rows.filter(([, v]) => v > 0).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4"><dt className="text-muted">{k}</dt><dd className="font-bold tabular-nums">+{D(v)}</dd></div>
          ))}
        </dl>
      </section>
      <section className="grid grid-cols-2 gap-3">
        <div className="card !p-4"><p className="text-sm text-muted">{t.summary.activeTime}</p><p className="text-2xl font-extrabold tabular-nums"><bdi>{D(formatClock(r.completedSeconds))}</bdi></p></div>
        <div className="card !p-4"><p className="text-2xl font-extrabold">{t.summary.completed(D(Math.round(r.completedPct)))}</p></div>
        <div className="card !p-4"><p className="font-bold">{t.summary.blocks(D(r.blocksCompleted))}</p></div>
        <div className="card !p-4"><p className="font-bold">🔥 {t.summary.streak(D(r.streak))}</p></div>
      </section>
      {r.newBadges.length > 0 && (
        <section className="card">
          <h2 className="mb-3 font-bold text-muted">{t.summary.newBadges}</h2>
          <ul className="flex flex-wrap gap-2">
            {r.newBadges.map((c) => (
              <li key={c} className="flex items-center gap-2 rounded-full bg-surface-2 px-4 py-2 font-bold">
                <span aria-hidden>{BADGES.find((x) => x.code === c)?.icon}</span>
                {t.summary.badge[c as keyof typeof t.summary.badge] ?? c}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!r.verified && <p className="card text-prepare">{t.summary.unverified}</p>}
      <Link href="/" className="btn btn-primary">{t.summary.home}</Link>
    </div>
  );
}
