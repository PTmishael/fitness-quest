"use server";

import { backend } from "@/lib/server/backend";
import type { AddFriendResult } from "@/lib/leaderboard";

const UUID = /^[0-9a-f-]{36}$/i;

/** Send (or accept) a friend request by code. Consent: a request only becomes a friendship when the other person accepts. */
export async function addFriendAction(code: string): Promise<AddFriendResult> {
  if (typeof code !== "string" || code.replace(/[^0-9a-z]/gi, "").length !== 8) return "not_found";
  return (await backend()).addFriend(code);
}

export async function respondFriendAction(userId: string, accept: boolean) {
  if (!UUID.test(userId)) return;
  await (await backend()).respondFriend(userId, !!accept);
}

export async function removeFriendAction(userId: string) {
  if (!UUID.test(userId)) return;
  await (await backend()).removeFriend(userId);
}
