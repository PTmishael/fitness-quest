import Link from "next/link";
import { IS_DEMO } from "@/lib/env";
import { getT } from "@/lib/server/i18n";
import type { Profile } from "@/lib/types";
import { Avatar } from "./Avatar";
import { LanguageToggle } from "./LanguageToggle";
import { BrandLogo } from "./BrandLogo";

export async function AppHeader({ me }: { me: Profile | null }) {
  const t = await getT();
  return (
    <header className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 py-3 sm:gap-3">
      <Link href="/" className="flex min-h-14 min-w-14 items-center gap-2 text-lg font-extrabold tracking-tight max-sm:justify-center">
        <span aria-hidden className="inline-block size-7 shrink-0 rounded-lg bg-accent" />
        {/* Phones show the mark only: the name doesn't fit beside the nav in Arabic at 375 px. */}
        <span className="truncate text-base max-sm:sr-only sm:text-lg">{t.meta.appName}</span>
      </Link>
      {IS_DEMO && (
        <span title={t.common.demoModeHint} className="shrink-0 whitespace-nowrap rounded-full border border-prepare/60 px-2 py-1 text-xs font-bold text-prepare sm:px-3">
          <span className="max-sm:hidden">{t.common.demoMode}</span>
          <span className="sm:hidden">{t.common.demoModeShort}</span>
        </span>
      )}
      <nav aria-label={t.nav.mainLabel} className="ms-auto flex shrink-0 items-center gap-2">
        {me?.role === "trainer" && (
          <Link href="/coach" className="btn btn-ghost !px-3 max-sm:hidden">{t.nav.coach}</Link>
        )}
        <Link href="/community" aria-label={t.nav.community} title={t.nav.community}
          className="inline-flex min-h-14 min-w-14 items-center justify-center rounded-full px-3 font-bold hover:bg-surface-2">
          <span aria-hidden className="text-xl sm:hidden">🏆</span><span className="max-sm:hidden">{t.nav.community}</span>
        </Link>
        <LanguageToggle />
        {me && (
          <Link href="/me" aria-label={t.nav.me} className="inline-flex size-14 items-center justify-center rounded-full">
            <Avatar name={me.displayName} hue={me.avatarHue} size={40} />
          </Link>
        )}
        <BrandLogo alt={t.meta.brandLogo} />
      </nav>
    </header>
  );
}
