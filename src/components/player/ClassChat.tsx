"use client";

import { useEffect, useRef, useState } from "react";
import { CHAT_MAX, REACTIONS, type SendChatError } from "@/lib/chat";
import { useChat } from "@/lib/client/useChat";
import { useI18n } from "../I18nProvider";

/**
 * Class chat (D-77): four quick reactions that float up on everyone's screen,
 * plus a small text window in a bottom sheet. Class mode only.
 * `variant="tv"` shows only the floating reactions: on the TV (a display), and
 * while the power-up card needs the room on a phone.
 */
export function ClassChat({ sessionId, variant = "bar", middle }: { sessionId: string; variant?: "bar" | "tv"; middle?: React.ReactNode }) {
  const { t, d } = useI18n();
  const chat = useChat(sessionId, true);
  const [open, setOpenState] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<SendChatError | null>(null);
  const [sending, setSending] = useState(false);
  const setOpen = (o: boolean) => { setOpenState(o); chat.setOpen(o); };

  useEffect(() => { if (error) { const id = setTimeout(() => setError(null), 4000); return () => clearTimeout(id); } }, [error]);

  const react = async (emoji: string) => {
    const r = await chat.send("reaction", emoji);
    if (!r.ok && r.error !== "too_fast") setError(r.error);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    const r = await chat.send("text", text);
    setSending(false);
    if (r.ok) setText(""); else setError(r.error);
  };

  const errText = (e: SendChatError) =>
    e === "off" ? t.chat.off : e === "muted" ? t.chat.muted : e === "too_fast" ? t.chat.tooFast : e === "closed" ? t.chat.closed : t.chat.invalid;

  const floats = (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-28 z-50 h-0">
      {chat.bursts.map((b) => (
        <span key={b.key} className={`fq-float absolute ${variant === "tv" ? "text-[8vmin]" : "text-4xl"}`} style={{ insetInlineStart: `${b.left}%` }}>{b.body}</span>
      ))}
    </div>
  );
  if (variant === "tv") return floats;

  const v = chat.view;
  const textOff = !!v && !v.enabled;
  const iAmMuted = !!v?.muted;

  return (
    <>
      {floats}
      <div className="flex w-full items-center gap-1.5 md:w-auto md:gap-2">
        {REACTIONS.map((r) => (
          <button key={r} type="button" onClick={() => void react(r)} aria-label={t.chat.react(r)}
            className="inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-surface-2 text-2xl active:scale-90 motion-safe:transition-transform">
            {r}
          </button>
        ))}
        {middle}
        <button type="button" onClick={() => setOpen(true)} aria-label={t.chat.open}
          className="relative ms-auto inline-flex size-14 shrink-0 items-center justify-center rounded-full bg-surface-2 text-2xl">
          <span aria-hidden>💬</span>
          {chat.unread > 0 && (
            <span className="absolute -end-1 -top-1 min-w-6 rounded-full bg-accent px-1.5 text-center text-xs font-bold leading-6 text-canvas">
              {d(String(Math.min(chat.unread, 99)))}<span className="sr-only"> {t.chat.unread(d(String(chat.unread)))}</span>
            </span>
          )}
        </button>
      </div>
      {error && !open && <p role="status" className="w-full text-sm text-prepare">{errText(error)}</p>}
      {open && (
        <ChatSheet onClose={() => setOpen(false)}>
          <div className="flex items-center gap-2">
            <h2 className="grow text-xl font-bold">{t.chat.title}</h2>
            <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>{t.chat.close}</button>
          </div>
          {v?.isHost && (
            <label className="flex min-h-14 items-center gap-3 rounded-2xl bg-surface-2 px-4 py-2">
              <input type="checkbox" className="size-6 accent-[var(--color-accent)]" checked={v.enabled} onChange={(e) => void chat.setChatOn(e.target.checked)} />
              <span className="grow"><span className="block font-bold">{t.chat.chatOn}</span><span className="block text-sm text-muted">{t.chat.chatOnHint}</span></span>
            </label>
          )}
          <Messages chat={chat} />
          {v?.isHost && v.mutedIds.length > 0 && (
            <p className="text-sm text-muted">{t.chat.mutedList}: {d(String(v.mutedIds.length))}</p>
          )}
          {textOff && !v?.isHost ? <p className="rounded-2xl bg-surface-2 px-4 py-3 text-muted">{t.chat.off}</p>
            : iAmMuted ? <p className="rounded-2xl bg-surface-2 px-4 py-3 text-muted">{t.chat.muted}</p>
            : (
              <form onSubmit={submit} className="flex flex-col gap-1">
                <div className="flex gap-2">
                  <input value={text} onChange={(e) => setText(e.target.value.slice(0, CHAT_MAX))} maxLength={CHAT_MAX}
                    placeholder={t.chat.placeholder} aria-label={t.chat.placeholder} enterKeyHint="send"
                    className="min-h-14 min-w-0 grow rounded-2xl bg-surface-2 px-4 text-ink placeholder:text-muted" />
                  <button type="submit" className="btn btn-primary" disabled={!text.trim() || sending}>{t.chat.send}</button>
                </div>
                <p className="text-xs text-muted" aria-live="polite">
                  {error ? <span className="text-prepare">{errText(error)}</span> : CHAT_MAX - text.length <= 30 ? t.chat.charsLeft(d(String(CHAT_MAX - text.length))) : t.chat.vanish}
                </p>
              </form>
            )}
        </ChatSheet>
      )}
    </>
  );
}

function Messages({ chat }: { chat: ReturnType<typeof useChat> }) {
  const { t } = useI18n();
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [chat.messages.length]);
  const v = chat.view;
  if (!chat.messages.length) return <p className="py-6 text-center text-muted">{t.chat.empty}</p>;
  return (
    <ul className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto overscroll-contain" aria-live="polite">
      {chat.messages.map((m) => {
        const muted = v?.mutedIds.includes(m.userId) ?? false;
        return (
          <li key={m.id} className={`flex items-start gap-2 ${m.mine ? "flex-row-reverse text-end" : ""}`}>
            <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold text-canvas"
              style={{ background: `hsl(${m.avatarHue} 70% 65%)` }}>{m.displayName.slice(0, 1).toUpperCase()}</span>
            <div className={`min-w-0 max-w-[80%] rounded-2xl px-3 py-2 ${m.mine ? "bg-accent/15" : "bg-surface-2"}`}>
              <p className="text-xs font-bold text-muted">
                <bdi>{m.mine ? t.chat.you : m.displayName}</bdi>{m.isHost && !m.mine && <> · {t.chat.coach}</>}
              </p>
              <p className="break-words"><bdi>{m.body}</bdi></p>
              {v?.isHost && !m.mine && !m.isHost && (
                <button type="button" className="mt-1 min-h-10 text-xs font-bold text-muted underline"
                  onClick={() => void chat.setMuted(m.userId, !muted)}>
                  {muted ? t.chat.unmute(m.displayName) : t.chat.mute(m.displayName)}
                </button>
              )}
            </div>
          </li>
        );
      })}
      <li ref={end} aria-hidden />
    </ul>
  );
}

function ChatSheet({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dlg = ref.current;
    dlg?.showModal();
    return () => dlg?.close();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} aria-label={t.chat.title}
      onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}
      className="mb-0 mt-auto w-full max-w-xl rounded-t-3xl bg-surface p-4 text-ink backdrop:bg-black/60 sm:mx-auto">
      <div className="flex flex-col gap-3 pb-[env(safe-area-inset-bottom)]">{children}</div>
    </dialog>
  );
}
