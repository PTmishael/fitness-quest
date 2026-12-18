import "server-only";
import { createHash } from "node:crypto";
import {
  challengeFor, rankRows, topWithPinned,
  type AddFriendResult, type BoardRow, type BoardTab, type BoardView, type FriendsView, type HistoryItem, type WeeklyChallenge,
} from "@/lib/leaderboard";
import { isoWeekStart } from "@/lib/scoring";
import type { Profile } from "@/lib/types";
import { db } from "./store";
import { LEADERBOARD_TOPIC, publish } from "./bus";

/** Demo twins of the 0004/0007 views and functions. Same rules, same public fields. */
const today = () => new Date().toISOString().slice(0, 10);
const weekStartMs = () => Date.parse(isoWeekStart(today()) + "T00:00:00Z");
const shownName = (p: Profile) => (p.showRealName && p.realName ? p.realName : p.displayName);

export function friendCode(userId: string) {
  return createHash("sha256").update(userId, "utf8").digest("hex").slice(0, 8).toUpperCase();
}

function streakOf(userId: string) {
  const s = db().streaks.get(userId);
  if (!s?.lastActiveDate) return 0;
  const cutoff = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  return s.lastActiveDate >= cutoff ? s.currentDays : 0;
}

function challengeProgress(userId: string, since: number, kind: WeeklyChallenge["kind"]) {
  const d = db();
  if (kind === "sessions") return d.participants.filter((p) => p.userId === userId && (p.finishedAt ?? 0) >= since && (p.completedPct ?? 0) > 0).length;
  const rows = d.ledger.filter((l) => l.userId === userId && l.at >= since);
  if (kind === "minutes") return Math.floor(rows.filter((l) => l.reason === "step").reduce((a, l) => a + Number(l.detail.seconds ?? 0), 0) / 60);
  return rows.filter((l) => l.verified).reduce((a, l) => a + l.amount, 0);
}

function rowFor(p: Profile, since: number) {
  const d = db();
  const L = d.ledger.filter((l) => l.userId === p.id && l.at >= since);
  return {
    userId: p.id, displayName: shownName(p), avatarHue: p.avatarHue,
    xp: L.filter((l) => l.verified).reduce((a, l) => a + l.amount, 0),
    sessions: d.participants.filter((x) => x.userId === p.id && (x.finishedAt ?? 0) >= since && (x.completedPct ?? 0) > 0).length,
    streak: streakOf(p.id),
    badges: d.userBadges.filter((b) => b.userId === p.id).length,
    verified: L.every((l) => l.verified),
    lastAt: L.length ? Math.max(...L.map((l) => l.at)) : null,
  };
}

function circleOf(me: string) {
  const ids = new Set([me]);
  for (const f of db().friendships) if (f.accepted && (f.userId === me || f.friendId === me)) ids.add(f.userId === me ? f.friendId : f.userId);
  return ids;
}

export function leaderboard(tab: BoardTab, me: Profile | null): BoardView {
  const d = db();
  const since = tab === "all" ? 0 : weekStartMs();
  let rows: BoardRow[];
  if (tab === "friends") {
    if (!me) return { tab, rows: [], pinned: null, hiddenBecause: null, total: 0 };
    const circle = circleOf(me.id);
    const people = [...circle].map((id) => d.profiles.get(id)).filter((p): p is Profile =>
      !!p && (p.id === me.id || (p.onLeaderboard && (p.visibility === "public" || p.visibility === "friends"))));
    rows = rankRows(people.map((p) => rowFor(p, since))).map(({ lastAt: _l, ...r }) => r);
  } else {
    const people = [...d.profiles.values()].filter((p) => p.onLeaderboard && p.visibility === "public");
    const ch = tab === "week" ? challengeFor(isoWeekStart(today())) : null;
    rows = rankRows(people.map((p) => rowFor(p, since)).filter((r) => d.ledger.some((l) => l.userId === r.userId && l.at >= since)))
      .map(({ lastAt: _l, ...r }) => ch ? { ...r, challenge: Math.min(ch.target, challengeProgress(r.userId, since, ch.kind)) } : r);
  }
  const hiddenBecause = !me || tab === "friends" ? null
    : !me.onLeaderboard ? "left" : me.visibility === "private" ? "private" : me.visibility === "friends" ? "friends" : null;
  return { tab, hiddenBecause, ...topWithPinned(rows, me?.id ?? null) };
}

export function weeklyChallenge(me: string | null): WeeklyChallenge {
  const ws = isoWeekStart(today());
  const since = weekStartMs();
  const { kind, target } = challengeFor(ws);
  const users = new Set(db().ledger.filter((l) => l.at >= since).map((l) => l.userId));
  if (me) users.add(me);
  const prog = [...users].map((u) => ({ u, v: challengeProgress(u, since, kind) }));
  return {
    kind, target, weekStart: ws,
    progress: Math.min(target, prog.find((p) => p.u === me)?.v ?? 0),
    reached: prog.filter((p) => p.v >= target).length,
    active: prog.filter((p) => p.v > 0).length,
  };
}

export function history(me: string): HistoryItem[] {
  const d = db();
  return d.participants.filter((p) => p.userId === me && p.finishedAt)
    .sort((a, b) => b.finishedAt! - a.finishedAt!).slice(0, 20)
    .map((p) => {
      const s = d.sessions.get(p.sessionId);
      return {
        sessionId: p.sessionId, workoutTitle: (s && d.workouts.get(s.workoutId)?.title) ?? "", mode: s?.mode ?? "class",
        finishedAt: p.finishedAt!, xp: p.xpAwarded ?? 0, completedPct: p.completedPct ?? 0, verified: p.verified ?? true, powerUp: p.powerUp,
      };
    });
}

export function friends(me: string): FriendsView {
  const d = db();
  const entries = d.friendships.filter((f) => f.userId === me || f.friendId === me).flatMap((f) => {
    const other = d.profiles.get(f.userId === me ? f.friendId : f.userId);
    if (!other) return [];
    const status = f.accepted ? "friend" as const : f.userId === me ? "outgoing" as const : "incoming" as const;
    return [{ userId: other.id, displayName: shownName(other), avatarHue: other.avatarHue, status }];
  });
  const order = { friend: 0, incoming: 1, outgoing: 2 };
  entries.sort((a, b) => order[a.status] - order[b.status] || a.displayName.localeCompare(b.displayName));
  return { code: friendCode(me), entries };
}

export function addFriend(me: string, raw: string): AddFriendResult {
  const d = db();
  const code = raw.replace(/[^0-9a-z]/gi, "").toUpperCase();
  const other = [...d.profiles.keys()].find((id) => friendCode(id) === code);
  if (!other) return "not_found";
  if (other === me) return "self";
  const pair = (a: string, b: string) => d.friendships.find((f) => f.userId === a && f.friendId === b);
  if (pair(me, other)?.accepted || pair(other, me)?.accepted) return "already";
  const theirs = pair(other, me);
  if (theirs) { theirs.accepted = true; publish(LEADERBOARD_TOPIC); return "accepted"; }
  if (!pair(me, other)) d.friendships.push({ userId: me, friendId: other, accepted: false });
  return "requested";
}

export function respondFriend(me: string, other: string, accept: boolean) {
  const d = db();
  const f = d.friendships.find((x) => x.userId === other && x.friendId === me);
  if (!f) return;
  if (accept) f.accepted = true;
  else if (!f.accepted) d.friendships = d.friendships.filter((x) => x !== f);
  publish(LEADERBOARD_TOPIC);
}

export function removeFriend(me: string, other: string) {
  const d = db();
  d.friendships = d.friendships.filter((f) => !((f.userId === me && f.friendId === other) || (f.userId === other && f.friendId === me && f.accepted)));
  publish(LEADERBOARD_TOPIC);
}
