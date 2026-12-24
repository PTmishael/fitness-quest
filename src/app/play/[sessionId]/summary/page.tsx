import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { backend } from "@/lib/server/backend";
import { getArabicIndic, getLocale, getT } from "@/lib/server/i18n";
import { localizeDigits } from "@/i18n";
import { formatClock } from "@/lib/timeline";
import { BADGES } from "@/lib/seed";
import { LevelRing } from "@/components/summary/LevelRing";
import { EffortRating } from "@/components/summary/EffortRating";
import { POWER_ICON } from "@/components/player/PowerUpOffer";
import { LevelChest, LevelStrip, LevelSummary } from "@/components/levels/LevelMap";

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
  const stat = "card flex flex-col items-center gap-1 !p-3 text-center";
  // Simple summary (D-90): big XP, the run as tiles with stars, then a one-tap rating.
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-5 pt-4">
      <h1 className="text-center text-4xl font-extrabold">{full ? t.summary.title : t.summary.partialTitle}</h1>
      <section className="card flex flex-col items-center gap-3 text-center" aria-label={t.summary.xpEarned}>
        <p dir="ltr" className="text-7xl font-black tabular-nums text-accent">+{D(r.xp)}</p>
        <p className="text-sm font-bold uppercase tracking-wide text-muted">{t.summary.xpEarned}</p>
        {r.levels.length > 0 && <>
          <LevelStrip levels={r.levels} ended />
          <LevelSummary levels={r.levels} />
        </>}
      </section>
      {r.newBadges.length > 0 && (
        <section className="card flex flex-col items-center gap-3 border-2 border-accent/50 text-center">
          <h2 className="text-xl font-extrabold">{t.summary.newBadges}</h2>
          <ul className="flex flex-wrap justify-center gap-3">
            {r.newBadges.map((c) => (
              <li key={c} className="flex flex-col items-center gap-1 font-bold">
                <span aria-hidden className="text-5xl">{BADGES.find((x) => x.code === c)?.icon}</span>
                {t.summary.badge[c as keyof typeof t.summary.badge] ?? c}
              </li>
            ))}
          </ul>
        </section>
      )}
      {full && <LevelChest state="open" />}
      <EffortRating sessionId={sessionId} initial={r.effort} />
      <section className="grid grid-cols-3 gap-3">
        <div className={stat} aria-label={t.summary.activeTime}><span aria-hidden className="text-3xl">⏱️</span><p className="text-xl font-extrabold tabular-nums"><bdi>{D(formatClock(r.completedSeconds))}</bdi></p></div>
        <div className={stat} aria-label={t.summary.completed(D(Math.round(r.completedPct)))}><span aria-hidden className="text-3xl">✅</span><p dir="ltr" className="text-xl font-extrabold tabular-nums">{D(Math.round(r.completedPct))}%</p></div>
        <div className={stat} aria-label={t.summary.streak(D(r.streak))}><span aria-hidden className="text-3xl">🔥</span><p className="text-xl font-extrabold tabular-nums">{D(r.streak)}</p></div>
      </section>
      <LevelRing totalXp={r.totalXp} gained={r.xp} />
      {r.powerUp && (
        <p className="card !py-4 text-center font-bold"><span aria-hidden>{POWER_ICON[r.powerUp]} </span>{t.summary.powerUpUsed(t.power[r.powerUp])}</p>
      )}
      {!r.verified && <p className="card text-prepare">{t.summary.unverified}</p>}
      <details className="card !py-4">
        <summary className="flex min-h-10 cursor-pointer items-center font-bold text-muted">{t.summary.xpBreakdown}</summary>
        <dl className="mt-3 flex flex-col gap-2">
          {rows.filter(([, v]) => v > 0).map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4"><dt className="text-muted">{k}</dt><dd dir="ltr" className="font-bold tabular-nums">+{D(v)}</dd></div>
          ))}
          <div className="flex justify-between gap-4"><dt className="text-muted">{t.summary.blocks(D(r.blocksCompleted))}</dt></div>
        </dl>
      </details>
      <div className="grid grid-cols-2 gap-3">
        <Link href="/community" className="btn btn-secondary"><span aria-hidden>🏆</span> {t.home.communityTitle}</Link>
        <Link href="/" className="btn btn-primary">{t.summary.home}</Link>
      </div>
    </div>
  );
}
