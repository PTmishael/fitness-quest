import Link from "next/link";
import { backend } from "@/lib/server/backend";
import { getT } from "@/lib/server/i18n";
import { IS_DEMO } from "@/lib/env";
import { SEED_JOIN_CODE } from "@/lib/seed";

/** Simple home (D-89): one huge "Join" and two picture tiles. */
export default async function Home() {
  const [t, me] = await Promise.all([getT(), (await backend()).currentUser()]);
  const tile = "card flex min-h-36 flex-col items-center justify-center gap-2 text-center text-xl font-extrabold transition-transform active:scale-95";
  return (
    <div className="flex flex-col gap-5 pt-6">
      <h1 className="text-4xl font-extrabold leading-tight sm:text-5xl">{me ? t.home.welcomeBack(me.displayName) : t.meta.appName}</h1>
      <Link href="/join" className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-3xl bg-accent text-canvas transition-transform active:scale-95">
        <span aria-hidden className="text-6xl leading-none">▶</span>
        <span className="text-3xl font-extrabold">{t.home.joinTitle}</span>
      </Link>
      {IS_DEMO && <p className="-mt-2 text-center text-muted" dir="auto">{t.home.seededCode(SEED_JOIN_CODE)}</p>}
      <div className="grid grid-cols-2 gap-4">
        <Link href="/community" className={tile}>
          <span aria-hidden className="text-5xl">🏆</span>{t.home.communityTitle}
        </Link>
        <Link href={me?.role === "trainer" ? "/coach" : "/sign-in?next=/coach"} className={tile}>
          <span aria-hidden className="text-5xl">📋</span>{t.home.coachTitle}
        </Link>
      </div>
    </div>
  );
}
