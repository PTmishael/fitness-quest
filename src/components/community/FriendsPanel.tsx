"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addFriendAction, removeFriendAction, respondFriendAction } from "@/app/community/actions";
import { notifyLeaderboard } from "@/lib/client/leaderboardLive";
import { formatFriendCode, type AddFriendResult, type FriendsView } from "@/lib/leaderboard";
import { Avatar } from "../Avatar";
import { useI18n } from "../I18nProvider";

/** Friend codes + consent: they add you, you accept (§6 Friends tab). */
export function FriendsPanel({ view }: { view: FriendsView }) {
  const { t } = useI18n();
  const router = useRouter();
  const [code, setCode] = useState("");
  const [result, setResult] = useState<AddFriendResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<unknown>) => start(async () => { await fn(); notifyLeaderboard(); router.refresh(); });

  const incoming = view.entries.filter((e) => e.status === "incoming");
  const outgoing = view.entries.filter((e) => e.status === "outgoing");
  const friends = view.entries.filter((e) => e.status === "friend");

  return (
    <section aria-labelledby="friends-h" className="card flex flex-col gap-4">
      <h2 id="friends-h" className="text-xl font-extrabold">{t.community.friendsTitle}</h2>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <p className="text-sm text-muted">{t.community.yourCode}</p>
          <p dir="ltr" className="text-3xl font-black tracking-widest tabular-nums" data-testid="friend-code">{formatFriendCode(view.code)}</p>
        </div>
        <button type="button" className="btn btn-secondary ms-auto"
          onClick={() => { void navigator.clipboard?.writeText(formatFriendCode(view.code)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => {}); }}>
          {copied ? t.community.copied : t.community.copy}
        </button>
      </div>
      <p className="-mt-2 text-sm text-muted">{t.community.codeHint}</p>

      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await addFriendAction(code);
          setResult(r);
          if (r === "requested" || r === "accepted") { setCode(""); notifyLeaderboard(); router.refresh(); }
        });
      }}>
        <label className="min-w-0 grow">
          <span className="label">{t.community.addLabel}</span>
          <input className="field uppercase tracking-widest" dir="ltr" inputMode="text" autoComplete="off" autoCapitalize="characters"
            spellCheck={false} maxLength={9} placeholder="ABCD-1234" value={code} onChange={(e) => { setCode(e.target.value); setResult(null); }} />
        </label>
        <button type="submit" className="btn btn-primary" disabled={pending || code.replace(/[^0-9a-z]/gi, "").length !== 8}>{t.community.add}</button>
      </form>
      {result && (
        <p role="status" className={result === "requested" || result === "accepted" ? "text-work" : "text-prepare"}>{t.community.addResult[result]}</p>
      )}

      {incoming.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t.community.incoming}>
          {incoming.map((f) => (
            <li key={f.userId} className="flex flex-wrap items-center gap-3 rounded-2xl bg-surface-2 p-3">
              <Avatar name={f.displayName} hue={f.avatarHue} size={36} />
              <div className="min-w-0 grow"><p className="truncate font-bold"><bdi>{f.displayName}</bdi></p><p className="text-sm text-muted">{t.community.incoming}</p></div>
              <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => respondFriendAction(f.userId, true))}>{t.community.accept}</button>
              <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => run(() => respondFriendAction(f.userId, false))}>{t.community.decline}</button>
            </li>
          ))}
        </ul>
      )}

      {(friends.length > 0 || outgoing.length > 0) && (
        <ul className="flex flex-col gap-1" aria-label={t.community.friendsList}>
          {[...friends, ...outgoing].map((f) => (
            <li key={f.userId} className="flex items-center gap-3 py-1">
              <Avatar name={f.displayName} hue={f.avatarHue} size={32} />
              <div className="min-w-0 grow">
                <p className="truncate font-bold"><bdi>{f.displayName}</bdi></p>
                {f.status === "outgoing" && <p className="text-sm text-muted">{t.community.outgoing}</p>}
              </div>
              <button type="button" className="btn btn-ghost !px-3 text-sm" disabled={pending} onClick={() => run(() => removeFriendAction(f.userId))}>
                {f.status === "outgoing" ? t.community.cancel : t.community.remove}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
