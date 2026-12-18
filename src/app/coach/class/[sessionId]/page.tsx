import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { LiveRefresh } from "@/components/LiveRefresh";
import { SessionPlayer } from "@/components/player/SessionPlayer";
import { Avatar } from "@/components/Avatar";
import { HostControls } from "@/components/coach/HostControls";
import { backend } from "@/lib/server/backend";
import { getArabicIndic, getLocale, getT } from "@/lib/server/i18n";
import { localizeDigits } from "@/i18n";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT()).host.title };
}

/** Host screen for an open class: join code + QR, roster, clock control. */
export default async function ClassHostPage({ params, searchParams }: {
  params: Promise<{ sessionId: string }>; searchParams: Promise<{ mode?: string }>;
}) {
  const [{ sessionId }, { mode }] = await Promise.all([params, searchParams]);
  const b = await backend();
  const [t, me, locale, arabicIndic, h] = await Promise.all([getT(), b.currentUser(), getLocale(), getArabicIndic(), headers()]);
  if (!me) redirect(`/sign-in?next=/coach/class/${sessionId}`);
  const view = await b.getHostView(sessionId);
  if (!view) notFound();
  const { state } = view;
  // Once the class is running (or in TV mode) the host gets the live console.
  if (state.status !== "lobby" || mode === "tv") {
    const pv = await b.getPlayerView(sessionId);
    if (pv) return <SessionPlayer view={pv} role="host" initialTv={mode === "tv"} />;
  }
  const proto = h.get("x-forwarded-proto") ?? "http";
  const joinUrl = `${proto}://${h.get("host")}/join?code=${state.joinCode ?? ""}`;
  const qr = await QRCode.toString(joinUrl, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#121417", light: "#ffffff" } });
  const D = (s: string) => localizeDigits(s, locale, arabicIndic);

  return (
    <div className="flex flex-col gap-5 pt-4">
      <LiveRefresh initial={state} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold">{t.host.title}</h1>
          <p className="text-muted">{view.workoutTitle}</p>
        </div>
        <span className={`rounded-full px-4 py-2 font-bold ${state.status === "live" ? "bg-work/15 text-work" : state.status === "paused" ? "bg-prepare/15 text-prepare" : "bg-surface-2 text-muted"}`}>
          {t.host.status[state.status]}
        </span>
      </div>

      <div className="grid gap-5 md:grid-cols-[1fr_auto]">
        <section className="card flex flex-col gap-4">
          <p className="label !mb-0">{t.host.codeLabel}</p>
          <p className="text-6xl font-extrabold tracking-[0.2em] tabular-nums sm:text-7xl" dir="ltr" aria-label={(state.joinCode ?? "").split("").join(" ")}>
            {D(state.joinCode ?? "")}
          </p>
          <p className="text-muted">{t.host.joinAt} <bdi className="font-mono text-ink" dir="ltr">{joinUrl.replace(/^https?:\/\//, "").replace(/\?code=.*$/, "")}</bdi></p>
          <HostControls sessionId={sessionId} status={state.status} />
          <a href={`/coach/class/${sessionId}?mode=tv`} className="btn btn-secondary">📺 {t.player.tvMode}</a>
        </section>
        <figure className="card flex flex-col items-center gap-3">
          <div className="size-56 overflow-hidden rounded-2xl bg-white p-2 [&_svg]:size-full" role="img" aria-label={t.host.scan}
            dangerouslySetInnerHTML={{ __html: qr }} />
          <figcaption className="max-w-56 text-center text-sm text-muted">{t.host.scan}</figcaption>
        </figure>
      </div>

      <section className="card">
        <h2 className="mb-3 font-bold text-muted">{view.roster.length ? t.host.roster(view.roster.length) : t.host.waiting}</h2>
        <ul className="flex flex-wrap gap-3">
          {view.roster.map((r, i) => (
            <li key={i} className="flex items-center gap-2 rounded-full bg-surface-2 py-1 pe-4 ps-1">
              <Avatar name={r.displayName} hue={r.avatarHue} size={36} />
              <span className="font-semibold">{r.displayName}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
