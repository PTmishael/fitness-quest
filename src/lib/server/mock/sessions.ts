import "server-only";
import { indexAt } from "@/lib/timeline";
import type { SessionState } from "@/lib/types";
import type { ControlAction } from "../backend";
import { db, finishPositionMs, positionMs, type MockSession } from "./store";
import { publish, sessionTopic } from "./bus";
import { clearChat } from "./chat";
import { finalize } from "./finalize";

export function stateOf(s: MockSession): SessionState {
  return {
    id: s.id, status: s.status, joinCode: s.joinCode, mode: s.mode, positionMs: positionMs(s),
    running: s.clockRunning, totalMs: s.totalMs, serverNow: Date.now(),
    participants: db().participants.filter((p) => p.sessionId === s.id).length,
    boosts: db().participants.filter((p) => p.sessionId === s.id && p.powerUp === "team_boost").length,
  };
}

export function allocateJoinCode(): string {
  const active = new Set([...db().sessions.values()].filter((s) => s.status !== "ended").map((s) => s.joinCode));
  for (let i = 0; i < 100; i++) {
    const code = String(Math.floor(Math.random() * 1_000_000)).padStart(6, "0");
    if (!active.has(code)) return code;
  }
  throw new Error("could not allocate code");
}

/** Mirrors control_session() in 0003_trusted_functions.sql. */
export function control(s: MockSession, action: ControlAction, actorId: string) {
  const now = Date.now();
  const pos = positionMs(s, now);
  const log = (type: string, stepIndex: number | null = null, userId: string | null = actorId) =>
    db().events.push({ sessionId: s.id, userId, type, stepIndex, payload: {}, at: now });
  if (s.status === "ended") return;

  if (action === "start" && s.status === "lobby") {
    Object.assign(s, { status: "live", startedAt: now, clockAnchorAt: now, clockOffsetMs: 0, clockRunning: true });
    log("start");
  } else if (action === "pause" && s.clockRunning) {
    Object.assign(s, { status: "paused", clockOffsetMs: pos, clockRunning: false });
    log("pause");
  } else if (action === "resume" && !s.clockRunning && s.status !== "lobby") {
    Object.assign(s, { status: "live", clockAnchorAt: now, clockRunning: true });
    log("resume");
  } else if ((action === "skip_step" || action === "skip_block") && (s.status === "live" || s.status === "paused")) {
    const idx = indexAt(s.timeline, pos);
    const item = s.timeline[idx];
    let target: number;
    if (action === "skip_step") {
      target = item.startMs + item.durationS * 1000;
      log("skip_step", idx, null);
    } else {
      target = s.totalMs;
      for (const e of s.timeline) {
        if (e.blockIndex === item.blockIndex && e.index >= idx) log("skip_block", e.index, null);
        else if (e.blockIndex > item.blockIndex) target = Math.min(target, e.startMs);
      }
    }
    Object.assign(s, { clockOffsetMs: Math.min(target, s.totalMs), clockAnchorAt: now });
  } else if (action === "end") {
    // An end at the natural finish lands exactly on it (FINISH_GRACE_MS, like 0008 in SQL).
    Object.assign(s, { status: "ended", endedAt: now, clockOffsetMs: finishPositionMs(s, now), clockRunning: false });
    log("end");
    clearChat(s.id);
    // Finalise everyone still in the class (partial XP), like control_session('end') in SQL.
    for (const p of db().participants.filter((x) => x.sessionId === s.id && !x.finishedAt)) finalize(s.id, p.userId);
  }
  publish(sessionTopic(s.id));
}
