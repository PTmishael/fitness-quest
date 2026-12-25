"use client";

import { useEffect, useRef, useState } from "react";
import { mediaKind } from "@/lib/exerciseLibrary";
import { useI18n } from "./I18nProvider";

/**
 * A step's picture or video (D-76). Library photos alternate start/end
 * positions; YouTube shows a thumbnail and plays in a sheet on tap (never
 * autoplays inline, so the countdown stays the main thing); .mp4/.webm loop
 * muted; any other link is shown as an image. A broken link just hides.
 */
export function ExerciseMedia({ url, name, size = "md" }: { url: string | null | undefined; name: string; size?: "sm" | "md" | "lg" | "tv" | "thumb" }) {
  const { t } = useI18n();
  const m = mediaKind(url);
  const [broken, setBroken] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => { setBroken(false); setPlaying(false); }, [url]);
  if (!m || broken) return null;

  const box = size === "thumb" ? "h-12 w-16 rounded-lg" : size === "sm" ? "h-24 w-32 rounded-2xl"
    : size === "lg" ? "aspect-[4/3] max-h-[42vh] w-full max-w-xl rounded-3xl"
    : size === "tv" ? "h-[24vmin] w-[32vmin] rounded-[2vmin]" : "h-32 w-44 rounded-3xl sm:h-40 sm:w-56";
  const alt = t.media.howTo(name);
  const img = "absolute inset-0 size-full object-contain";

  if (m.kind === "youtube") {
    return (
      <>
        <button type="button" onClick={() => setPlaying(true)} aria-label={`${t.media.play}: ${name}`}
          className={`relative shrink-0 overflow-hidden bg-black ${box}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={m.thumb} alt="" loading="lazy" decoding="async" className="size-full object-cover opacity-80" onError={() => setBroken(true)} />
          <span aria-hidden className="absolute inset-0 flex items-center justify-center">
            <span className={`flex items-center justify-center rounded-full bg-black/70 text-white ${size === "thumb" ? "size-6 text-xs" : "size-12 text-xl"}`}>▶</span>
          </span>
        </button>
        {playing && <VideoSheet embed={m.embed} title={t.media.videoTitle(name)} closeLabel={t.media.close} onClose={() => setPlaying(false)} />}
      </>
    );
  }
  return (
    <div className={`relative shrink-0 overflow-hidden bg-white ${box}`} role="img" aria-label={alt}>
      {m.kind === "video" ? (
        <video src={m.src} className={img} autoPlay muted loop playsInline preload="metadata" onError={() => setBroken(true)} />
      ) : m.kind === "frames" ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={m.frames[0]} alt="" decoding="async" className={img} onError={() => setBroken(true)} />
          {size !== "thumb" && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={m.frames[1]} alt="" decoding="async" loading="lazy" className={`${img} fq-frames bg-white`} />
          )}
        </>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={m.src} alt="" decoding="async" className={img} onError={() => setBroken(true)} />
      )}
    </div>
  );
}

function VideoSheet({ embed, title, closeLabel, onClose }: { embed: string; title: string; closeLabel: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={title}
      className="m-auto w-[min(92vw,56rem)] rounded-3xl bg-surface p-3 text-ink backdrop:bg-black/80">
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-black">
        <iframe src={embed} title={title} className="absolute inset-0 size-full" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
      </div>
      <button type="button" className="btn btn-secondary mt-3 w-full" onClick={() => ref.current?.close()}>{closeLabel}</button>
    </dialog>
  );
}

/** Warm the browser cache for the next exercise's pictures (no layout, no network if already cached). */
export function preloadMedia(url: string | null | undefined) {
  const m = mediaKind(url);
  if (!m || typeof window === "undefined") return;
  const srcs = m.kind === "frames" ? m.frames : m.kind === "image" ? [m.src] : m.kind === "youtube" ? [m.thumb] : [];
  for (const s of srcs) { const i = new Image(); i.decoding = "async"; i.src = s; }
}
