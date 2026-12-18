import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/ProfileForm";
import { signOutAction } from "@/app/actions";
import { backend } from "@/lib/server/backend";
import { getT } from "@/lib/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).me.title };
}

export default async function MePage() {
  const [t, me] = await Promise.all([getT(), (await backend()).currentUser()]);
  if (!me) redirect("/sign-in?next=/me");
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-6 pt-4">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold">{t.me.title}</h1>
        <form action={signOutAction}><button className="btn btn-secondary">{t.common.signOut}</button></form>
      </div>
      {me.isGuest && (
        <p className="card text-muted">
          {t.me.guestNote}{" "}
          <Link className="font-bold text-accent underline" href="/sign-in?mode=signup&next=/me">{t.auth.signUpTitle}</Link>
        </p>
      )}
      <ProfileForm me={me} />
    </div>
  );
}
