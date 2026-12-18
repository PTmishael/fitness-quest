import type { Metadata } from "next";
import Link from "next/link";
import { FriendsPanel } from "@/components/community/FriendsPanel";
import { Leaderboard } from "@/components/community/Leaderboard";
import { POWER_ICON } from "@/components/player/PowerUpOffer";
import { backend } from "@/lib/server/backend";
import { getArabicIndic, getLocale, getT } from "@/lib/server/i18n";
import { localizeDigits } from "@/i18n";
import { BOARD_TABS, type BoardTab } from "@/lib/leaderboard";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).community.title };
}

/** Community tab (§2, §6): weekly challenge, three leaderboards, friends, your history. */
export default async function CommunityPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: raw } = await searchParams;
  const tab: BoardTab = BOARD_TABS.includes(raw as BoardTab) ? (raw as BoardTab) : "week";
  const b = await backend();
  const [t, me, locale, arabicIndic] = await Promise.all([getT(), b.currentUser(), getLocale(), getArabicIndic()]);
  const [board, challenge, history, friends] = await Promise.all([
    b.getLeaderboard(tab), b.getWeeklyChallenge(), me ? b.getHistory() : Promise.resolve([]),
    me && tab === "friends" ? b.getFriends() : Promise.resolve(null),
  ]);
  const D = (v: string | number) => localizeDigits(String(v), locale, arabicIndic);
  const fmtNum = (n: number) => D(n.toLocaleString("en-US"));
  const daysLeft = 7 - ((new Date().getUTCDay() + 6) % 7);
  const dateFmt = new Intl.DateTimeFormat(locale === "ar" ? "ar" : "en", { dateStyle: "medium", numberingSystem: arabicIndic && locale === "ar" ? "arab" : "latn" });
  const mine = me && [...board.rows, ...(board.pinned ? [board.pinned] : [])].find((r) => r.userId === me.id);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 pt-4">
      <h1 className="text-3xl font-extrabold">{t.community.title}</h1>

      {challenge && (
        <section aria-labelledby="ch-h" className="card flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="ch-h" className="text-sm font-bold uppercase tracking-wide text-muted">{t.community.challengeTitle}</h2>
            <span className="shrink-0 text-sm text-muted">{t.community.daysLeft(daysLeft)}</span>
          </div>
          <p className="text-2xl font-extrabold">{t.community.challenge[challenge.kind](fmtNum(challenge.target))}</p>
          {me && (
            <>
              <div role="progressbar" aria-label={t.community.challengeYou} aria-valuemin={0} aria-valuemax={challenge.target} aria-valuenow={challenge.progress}
                className="h-4 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-work transition-[width] duration-700" style={{ width: `${(100 * challenge.progress) / challenge.target}%` }} />
              </div>
              <p className="font-bold">
                {challenge.progress >= challenge.target ? `🎉 ${t.community.challengeDone}` : t.community.challengeProgress(fmtNum(challenge.progress), fmtNum(challenge.target))}
              </p>
            </>
          )}
          <p className="text-sm text-muted">{t.community.challengeReached(challenge.reached)}</p>
        </section>
      )}

      <nav aria-label={t.community.tabsLabel} className="grid grid-cols-3 gap-1 rounded-full bg-surface p-1">
        {BOARD_TABS.map((k) => (
          <Link key={k} href={`/community?tab=${k}`} aria-current={k === tab ? "page" : undefined} scroll={false}
            className={`flex min-h-14 items-center justify-center rounded-full px-2 text-center text-sm font-bold ${k === tab ? "bg-accent text-accent-ink" : "text-muted"}`}>
            {t.community.tabs[k]}
          </Link>
        ))}
      </nav>

      {tab === "friends" && !me && <p className="card text-muted">{t.community.signInToSee}</p>}
      {friends && <FriendsPanel view={friends} />}

      {board.hiddenBecause && (
        <p role="note" className="card !py-4 text-muted">
          {t.community.hidden[board.hiddenBecause]} <Link href="/me" className="font-bold text-ink underline underline-offset-4">{t.community.changeInProfile}</Link>
        </p>
      )}
      {me && !board.hiddenBecause && !mine && tab !== "friends" && <p className="text-sm text-muted">{t.community.notRankedYet}</p>}

      <section aria-label={t.community.tabs[tab]}>
        <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted">
          <span aria-hidden className="inline-block size-2 rounded-full bg-work" />{t.community.live}
        </p>
        <Leaderboard key={tab} tab={tab} rows={board.rows} pinned={board.pinned} meId={me?.id ?? null}
          challengeTarget={tab === "week" && challenge ? challenge.target : null} />
      </section>

      {me && (
        <section aria-labelledby="hist-h" className="flex flex-col gap-3">
          <h2 id="hist-h" className="text-2xl font-extrabold">{t.community.historyTitle}</h2>
          {history.length === 0 ? <p className="card text-muted">{t.community.historyEmpty}</p> : (
            <ul className="card flex flex-col !p-2">
              {history.map((h) => (
                <li key={h.sessionId}>
                  <Link href={`/play/${h.sessionId}/summary`} className="flex min-h-14 items-center gap-3 rounded-2xl px-4 py-2 hover:bg-surface-2">
                    <div className="min-w-0 grow">
                      <p className="truncate font-bold"><bdi>{h.workoutTitle || "—"}</bdi></p>
                      <p className="text-sm text-muted">
                        {dateFmt.format(h.finishedAt)} · {h.mode === "solo" ? t.community.solo : t.community.class} · {t.community.historyDone(D(Math.round(h.completedPct)))}
                        {h.powerUp && <> · <span aria-label={t.power[h.powerUp]}>{POWER_ICON[h.powerUp]}</span></>}
                      </p>
                    </div>
                    <span className="shrink-0 text-end">
                      <span dir="ltr" className="block font-extrabold tabular-nums text-accent">+{D(h.xp)}</span>
                      {!h.verified && <span className="block text-xs text-prepare">{t.community.unverified}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <p className="text-xs text-muted">{t.community.publicNote} <Link href="/me" className="underline underline-offset-4">{t.community.changeInProfile}</Link></p>
    </div>
  );
}
