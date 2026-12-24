"use client";

import { getCueSettings } from "./cueSettings";

/**
 * Web Audio + SpeechSynthesis + vibration, no audio files (§4).
 * Speech is cancelled before every beep so the two never overlap.
 */
let ctx: AudioContext | null = null;

/** Must run inside a user gesture on iOS/Safari; harmless elsewhere. */
export function unlockAudio() {
  if (typeof window === "undefined") return;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx ??= new AC();
  if (ctx.state === "suspended") void ctx.resume();
}

function tone(freq: number, start: number, dur: number, type: OscillatorType, peak = 0.25, endFreq?: number) {
  if (!ctx) return;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

/**
 * Speech and vibration need a tap on the page first (Chrome deprecates both
 * without user activation). Until then the player stays visual-only; any tap
 * on the player or the lobby's sound check unlocks them.
 */
export function activated() {
  if (typeof navigator === "undefined") return false;
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  return ua ? ua.hasBeenActive : ctx !== null;
}

function vibrate(pattern: number | number[]) {
  if (getCueSettings().haptics && activated() && "vibrate" in navigator) navigator.vibrate?.(pattern);
}

export const cues = {
  beep(final: boolean) {
    stopSpeech();
    if (getCueSettings().sound) tone(final ? 1320 : 880, 0, final ? 0.22 : 0.12, "square", 0.18);
    vibrate(final ? 120 : 40);
  },
  /** Rising chime: block complete. */
  chime() {
    if (getCueSettings().sound) [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.09, 0.35, "triangle", 0.22));
    vibrate([60, 40, 60, 40, 120]);
  },
  /** Low tone: rest starts. */
  low() {
    if (getCueSettings().sound) tone(220, 0, 0.55, "sine", 0.35, 150);
    vibrate([200]);
  },
  say(text: string, lang: string) {
    if (!getCueSettings().voice || typeof speechSynthesis === "undefined" || !activated()) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 1.05;
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2)));
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  },
  tap() { vibrate(12); },
  /** Beat game (D-85): a quiet, low tick at each move. Never over speech. */
  soft(kind: "down" | "hold" | "up") {
    if (typeof speechSynthesis !== "undefined" && speechSynthesis.speaking) return;
    if (getCueSettings().sound) {
      const [a, b] = kind === "down" ? [392, 294] : kind === "up" ? [294, 440] : [330, 330];
      tone(a, 0, 0.3, "sine", 0.08, b === a ? undefined : b);
    }
    if (kind !== "hold") vibrate(15);
  },
};

export function stopSpeech() {
  if (typeof speechSynthesis !== "undefined" && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
}
