import Link from "next/link";
import { getT } from "@/lib/server/i18n";

export default async function NotFound() {
  const t = await getT();
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 pt-16 text-center">
      <h1 className="text-3xl font-extrabold">{t.errors.notFoundTitle}</h1>
      <p className="text-muted">{t.errors.notFoundBody}</p>
      <Link href="/" className="btn btn-primary">{t.errors.goHome}</Link>
    </div>
  );
}
