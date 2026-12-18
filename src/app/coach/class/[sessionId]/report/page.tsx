import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Avatar } from "@/components/Avatar";
import { AutoRefresh } from "@/components/AutoRefresh";
import { POWER_ICON } from "@/components/player/PowerUpOffer";
import { backend } from "@/lib/server/backend";
import { getArabicIndic, getLocale, getT } from "@/lib/server/i18n";
import { localizeDigits } from "@/i18n";
import { summarizeReport } from "@/lib/report";
import { formatClock } from "@/lib/timeline";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).report.title };
}

/**
 * Post-session report for the coach (§2): who joined, completion %, average
 * effort, drop-off point, top scores. Host only. Individual effort ratings are
 * never shown — only the class average.
 */
export default async function ClassReportPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const b = await backend();
  const [t, me, locale, arabicIndic] = await Promise.all([getT(), b.currentUser(), getLocale(), getArabicIndic()]);
  if (!me) redirect(`/sign-in?next=/coach/class/${sessionId}/report`);
  const r = await b.getClassReport(sessionId);
  if (!r) notFound();
  const sum = summarizeReport(r);
  const D = (v: string | number) => localizeDigits(String(v), locale, arabicIndic);
  const dateFmt = new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en", { dateStyle: "medium", timeStyle: "short", numberingSystem: arabicIndic && locale === "ar" ? "arab" : "latn" });
  const pct = (n: number | null) => (n === null ? "—" : `${D(Math.round(n))}%`);
  const sorted = [...r.people].sort((a, b) => (b.xp ?? -1) - (a.xp ?? -1));
  const medals = ["🥇", "🥈", "🥉"];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pt-4">
      {r.status !== "ended" && <AutoRefresh everyMs={5000} />}
      <div>
        <Link href="/coach" className="text-sm text-muted underline-offset-4 hover:underline">← {t.report.back}</Link>
        <h1 className="mt-2 text-3xl font-extrabold">{t.report.title}</h1>
        <p className="text-muted">
          <bdi>{r.workoutTitle}</bdi>
          {r.startedAt && <> · {dateFmt.format(r.startedAt)}</>}
          {" · "}<bdi dir="ltr">{D(formatClock(r.classEndMs / 1000))}</bdi>
        </p>
      </div>
      {r.status !== "ended" && <p role="status" className="card !py-4 text-prepare">{t.report.notEnded}</p>}

      {r.people.length === 0 ? (
        <p className="card">{t.report.empty}</p>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label={t.report.joined} value={D(sum.joined)} />
            <Stat label={t.report.stayed} value={D(sum.stayed)} />
            <Stat label={t.report.avgCompletion} value={pct(sum.avgCompletion)} />
            <Stat label={t.report.avgEffort} value={sum.avgEffort === null ? "—" : t.report.outOf(D(sum.avgEffort), D(5))}
              sub={sum.rated ? t.report.ratedBy(sum.rated) : t.report.noRatings} />
          </section>

          <section className="card">
            <h2 className="mb-1 text-sm font-bold uppercase tracking-wide text-muted">{t.report.dropOff}</h2>
            <p className="text-xl font-extrabold">
              {sum.dropOff ? t.report.dropOffValue(sum.dropOff.blockTitle, D(sum.dropOff.count)) : t.report.noDropOff}
            </p>
          </section>

          {sum.retention.length > 0 && (
            <section className="card" aria-labelledby="ret">
              <h2 id="ret" className="mb-3 text-sm font-bold uppercase tracking-wide text-muted">{t.report.retention}</h2>
              <ul className="flex flex-col gap-2">
                {sum.retention.map((b) => (
                  <li key={b.blockIndex} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3">
                    <span className="truncate text-sm"><bdi>{b.title}</bdi></span>
                    <span className="h-3 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                      <span className="block h-full rounded-full bg-accent" style={{ width: `${sum.joined ? (100 * b.present) / sum.joined : 0}%` }} />
                    </span>
                    <span className="text-sm font-bold tabular-nums">{D(b.present)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {sum.top.length > 0 && (
            <section className="card">
              <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-muted">{t.report.topScores}</h2>
              <ol className="flex flex-col gap-2">
                {sum.top.map((p, i) => (
                  <li key={p.userId} className="flex items-center gap-3">
                    <span aria-hidden className="w-7 text-xl">{medals[i]}</span>
                    <Avatar name={p.name} hue={p.hue} size={36} />
                    <span className="min-w-0 grow truncate font-bold"><bdi>{p.name}</bdi></span>
                    <span className="font-extrabold tabular-nums text-accent">{t.report.xp(D(p.xp ?? 0))}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="card overflow-x-auto !px-0">
            <h2 className="mb-3 px-6 text-sm font-bold uppercase tracking-wide text-muted">{t.report.everyone}</h2>
            <table className="w-full text-start text-sm">
              <thead className="text-muted">
                <tr>
                  <th scope="col" className="px-6 py-2 text-start font-medium">{t.report.colName}</th>
                  <th scope="col" className="px-2 py-2 text-start font-medium">{t.report.colJoined}</th>
                  <th scope="col" className="px-2 py-2 text-end font-medium">{t.report.colCompletion}</th>
                  <th scope="col" className="px-6 py-2 text-end font-medium">{t.report.colXp}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p) => (
                  <tr key={p.userId} className="border-t border-surface-2">
                    <td className="px-6 py-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <Avatar name={p.name} hue={p.hue} size={28} />
                        <span className="truncate font-bold"><bdi>{p.name}</bdi></span>
                        {p.powerUp && <span title={t.power[p.powerUp]} aria-label={t.power[p.powerUp]}>{POWER_ICON[p.powerUp]}</span>}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-muted">
                      {p.joinedOffsetMs > 5000 ? t.report.lateJoin(D(formatClock(p.joinedOffsetMs / 1000))) : t.report.onTime}
                    </td>
                    <td className="px-2 py-2 text-end tabular-nums">{p.completedPct === null ? t.report.stillGoing : pct(p.completedPct)}</td>
                    <td className="whitespace-nowrap px-6 py-2 text-end font-bold tabular-nums">
                      {p.xp === null ? "—" : D(p.xp)}
                      {p.verified === false && <span className="ms-2 rounded-full bg-prepare/15 px-2 py-0.5 text-xs font-bold text-prepare">{t.report.unverified}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {sum.flagged > 0 && <p className="text-sm text-prepare">{t.report.flagged(D(sum.flagged))}</p>}
        </>
      )}
      <p className="text-xs text-muted">{t.report.privacy}</p>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card !p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-3xl font-extrabold tabular-nums">{value}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </div>
  );
}
