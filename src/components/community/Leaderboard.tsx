"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLeaderboardLive } from "@/lib/client/leaderboardLive";
import type { BoardRow, BoardTab } from "@/lib/leaderboard";
import { Avatar } from "../Avatar";
import { useI18n } from "../I18nProvider";

const MEDALS = ["🥇", "🥈", "🥉"];

/**
 * One leaderboard tab (§6). Rows: rank, avatar, name, XP, sessions, streak,
 * verified. Your own row is pinned underneath when you're outside the top N.
 * Re-reads from the server on a live hint and briefly highlights rows that moved.
 */
export function Leaderboard({ tab, rows, pinned, meId, challengeTarget }: {
  tab: BoardTab; rows: BoardRow[]; pinned: BoardRow | null; meId: string | null; challengeTarget: number | null;
}) {
  const { t } = useI18n();
  const router = useRouter();
  useLeaderboardLive(() => router.refresh());

  // Highlight rows whose XP or rank changed since the last render (purposeful motion only).
  const prev = useRef<Map<string, string> | null>(null);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  useEffect(() => {
    const all = pinned ? [...rows, pinned] : rows;
    const now = new Map(all.map((r) => [r.userId, `${r.rank}:${r.xp}`]));
    if (prev.current) {
      const changed = new Set(all.filter((r) => prev.current!.get(r.userId) !== now.get(r.userId)).map((r) => r.userId));
      if (changed.size) {
        setFlash(changed);
        const id = setTimeout(() => setFlash(new Set()), 1800);
        prev.current = now;
        return () => clearTimeout(id);
      }
    }
    prev.current = now;
  }, [rows, pinned]);

  if (!rows.length) return <p className="card text-muted">{t.community.empty[tab]}</p>;
  return (
    <div className="flex flex-col gap-2">
      <ol aria-label={t.community.tabs[tab]} className="flex flex-col gap-2">
        {rows.map((r) => <Row key={r.userId} r={r} me={r.userId === meId} flash={flash.has(r.userId)} challengeTarget={challengeTarget} />)}
      </ol>
      {pinned && (
        <>
          <p aria-hidden className="text-center text-muted">⋯</p>
          <ol aria-label={t.community.yourRank} start={pinned.rank}>
            <Row r={pinned} me flash={flash.has(pinned.userId)} challengeTarget={challengeTarget} />
          </ol>
        </>
      )}
    </div>
  );
}

function Row({ r, me, flash, challengeTarget }: { r: BoardRow; me: boolean; flash: boolean; challengeTarget: number | null }) {
  const { t, d } = useI18n();
  const medal = r.rank <= 3 ? MEDALS[r.rank - 1] : null;
  return (
    <li
      className={`flex min-h-16 items-center gap-2.5 rounded-3xl px-3 py-3 sm:gap-3 sm:px-4 ${me ? "border-2 border-accent bg-accent/10" : "bg-surface"} ${flash ? "fq-flash" : ""}`}
      aria-current={me ? "true" : undefined}
    >
      <span className="w-7 shrink-0 text-center text-lg font-extrabold tabular-nums">
        <span className="sr-only">{t.community.rank(d(String(r.rank)))}</span>
        <span aria-hidden>{medal ?? d(String(r.rank))}</span>
      </span>
      <Avatar name={r.displayName} hue={r.avatarHue} size={40} />
      <div className="min-w-0 grow">
        <p className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-bold"><bdi>{r.displayName}</bdi></span>
          {me && <span className="shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs font-extrabold text-accent-ink">{t.community.you}</span>}
          {r.verified && <span className="shrink-0 text-work" title={t.community.verified}><span aria-hidden>✓</span><span className="sr-only">{t.community.verified}</span></span>}
        </p>
        <p className="truncate text-sm text-muted">
          {t.community.sessions(r.sessions)}
          {r.streak > 0 && <> · <span aria-hidden>🔥 {d(String(r.streak))}</span><span className="sr-only">{t.community.streak(d(String(r.streak)))}</span></>}
        </p>
        {!r.verified && <p className="text-xs text-prepare">{t.community.unverified}</p>}
        {challengeTarget !== null && r.challenge !== undefined && (
          <span className="mt-1 block h-1.5 max-w-40 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <span className="block h-full rounded-full bg-work" style={{ width: `${Math.min(100, (100 * r.challenge) / challengeTarget)}%` }} />
          </span>
        )}
      </div>
      <span className="shrink-0 text-end font-extrabold tabular-nums text-accent sm:text-lg">{t.community.xp(d(String(r.xp)))}</span>
    </li>
  );
}
