import type { Metadata } from "next";
import { AuthForm } from "@/components/AuthForm";
import { demoCoachAction } from "@/app/actions";
import { getT } from "@/lib/server/i18n";
import { IS_DEMO } from "@/lib/env";
import { SEED_COACH_EMAIL, SEED_COACH_PASSWORD } from "@/lib/seed";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).auth.signInTitle };
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; mode?: string }> }) {
  const [{ next, mode }, t] = await Promise.all([searchParams, getT()]);
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 pt-4">
      {IS_DEMO && (
        <form action={demoCoachAction} className="card flex flex-col gap-3">
          <button type="submit" className="btn btn-primary">{t.auth.demoCoach}</button>
          <p className="text-center text-sm text-muted"><bdi>{t.auth.demoCoachHint(SEED_COACH_EMAIL, SEED_COACH_PASSWORD)}</bdi></p>
        </form>
      )}
      <AuthForm next={next ?? ""} initialMode={mode === "signup" ? "signup" : "signin"} />
    </div>
  );
}
