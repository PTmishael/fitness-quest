import type { Metadata } from "next";
import { JoinFlow } from "@/components/JoinFlow";
import { backend } from "@/lib/server/backend";
import { getT } from "@/lib/server/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).join.title };
}

/** /join?code=123456 is what the class QR code encodes, so a phone camera scan lands here pre-filled. */
export default async function JoinPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const [{ code }, t, me] = await Promise.all([searchParams, getT(), (await backend()).currentUser()]);
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 pt-4">
      <h1 className="text-center text-3xl font-extrabold">{t.join.title}</h1>
      <JoinFlow initialCode={code ?? ""} signedInAs={me?.displayName ?? null} />
    </div>
  );
}
