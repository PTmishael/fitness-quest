import Link from "next/link";
import { backend } from "@/lib/server/backend";
import { getT } from "@/lib/server/i18n";
import { IS_DEMO } from "@/lib/env";
import { SEED_JOIN_CODE } from "@/lib/seed";

export default async function Home() {
  const [t, me] = await Promise.all([getT(), (await backend()).currentUser()]);
  return (
    <div className="flex flex-col gap-6 pt-6">
      <section className="flex flex-col gap-3">
        <h1 className="text-4xl font-extrabold leading-tight sm:text-5xl">{me ? t.home.welcomeBack(me.displayName) : t.meta.appName}</h1>
        <p className="max-w-prose text-lg text-muted">{t.meta.tagline}</p>
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card flex flex-col gap-4">
          <h2 className="text-2xl font-extrabold">{t.home.joinTitle}</h2>
          <p className="text-muted">{t.home.joinBody}</p>
          <Link href="/join" className="btn btn-primary mt-auto">{t.home.joinTitle}</Link>
          {IS_DEMO && <p className="text-sm text-muted" dir="auto">{t.home.seededCode(SEED_JOIN_CODE)}</p>}
        </section>
        <section className="card flex flex-col gap-4">
          <h2 className="text-2xl font-extrabold">{t.home.coachTitle}</h2>
          <p className="text-muted">{t.home.coachBody}</p>
          {me?.role === "trainer" ? (
            <Link href="/coach" className="btn btn-secondary mt-auto">{t.home.openDashboard}</Link>
          ) : (
            <Link href="/sign-in?next=/coach" className="btn btn-secondary mt-auto">{t.home.signIn}</Link>
          )}
        </section>
        <section className="card flex flex-col gap-4 md:col-span-2">
          <h2 className="text-2xl font-extrabold">🏆 {t.home.communityTitle}</h2>
          <p className="text-muted">{t.home.communityBody}</p>
          <Link href="/community" className="btn btn-secondary">{t.home.openCommunity}</Link>
        </section>
      </div>
    </div>
  );
}
