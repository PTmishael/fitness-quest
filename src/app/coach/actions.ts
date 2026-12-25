"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { backend, type ControlAction } from "@/lib/server/backend";
import { getLocale, getT } from "@/lib/server/i18n";
import { instantiateTemplate } from "@/lib/template";
import { issuesFor, sanitizeWorkout, type Issue } from "@/lib/validate";
import { uuid } from "@/lib/ids";
import type { SessionState, WorkoutStatus } from "@/lib/types";

async function trainer() {
  const b = await backend();
  const me = await b.currentUser();
  if (!me || me.role !== "trainer") throw new Error("coaches only");
  return b;
}

export async function createWorkoutAction(kind: "template" | "blank") {
  const b = await trainer();
  const [locale, t] = await Promise.all([getLocale(), getT()]);
  const body =
    kind === "template"
      ? { ...instantiateTemplate(locale, uuid), targetSeconds: 3000 }
      : {
          title: t.builder.untitled, description: "", targetSeconds: 3000,
          blocks: [{
            id: uuid(), kind: "main" as const, title: t.builder.newBlock, gameFraming: "", rounds: 1, restBetweenStepsSeconds: 0,
            steps: [{
              id: uuid(), name: t.builder.newStep, mediaUrl: null, emoji: "💪", type: "time" as const, durationSeconds: 40,
              targetReps: null, intensity: "medium" as const, isHighImpact: false, coachingCue: "", safetyNote: "",
              lowImpactAlternative: null, equipment: [], gameRule: null, tempo: null, side: null,
            }],
          }],
        };
  const id = await b.createWorkout(body);
  redirect(`/coach/workouts/${id}`);
}

export type SaveResult = { ok: true; updatedAt: string } | { ok: false };

/** Autosave target. The client document is untrusted: sanitize + clamp, then atomic replace. */
export async function saveWorkoutAction(id: string, raw: unknown): Promise<SaveResult> {
  const b = await trainer();
  try {
    const updatedAt = await b.saveWorkout(id, sanitizeWorkout(raw, uuid));
    return { ok: true, updatedAt };
  } catch {
    return { ok: false };
  }
}

export async function duplicateWorkoutAction(id: string) {
  const b = await trainer();
  const [w, t] = await Promise.all([b.getWorkout(id), getT()]);
  if (!w) return;
  // Fresh ids so the copy is fully independent.
  const copy = {
    title: t.builder.copyOf(w.title).slice(0, 80), description: w.description, targetSeconds: w.targetSeconds,
    blocks: w.blocks.map((bl) => ({ ...bl, id: uuid(), steps: bl.steps.map((s) => ({ ...s, id: uuid() })) })),
  };
  await b.createWorkout(copy);
  revalidatePath("/coach");
}

export async function setStatusAction(id: string, status: WorkoutStatus): Promise<{ ok: boolean; issues?: Issue[] }> {
  const b = await trainer();
  if (status === "published") {
    const w = await b.getWorkout(id);
    if (!w) return { ok: false };
    const issues = issuesFor(w);
    if (issues.length) return { ok: false, issues };
  }
  try {
    await b.setWorkoutStatus(id, status);
  } catch {
    return { ok: false };
  }
  revalidatePath("/coach");
  revalidatePath(`/coach/workouts/${id}`);
  return { ok: true };
}

export async function deleteWorkoutAction(id: string): Promise<{ ok: boolean; error?: "open_class" }> {
  const b = await trainer();
  try {
    const r = await b.deleteWorkout(id);
    if (!r.ok) return { ok: false, error: r.error };
  } catch {
    return { ok: false };
  }
  revalidatePath("/coach");
  return { ok: true };
}

export async function openClassAction(workoutId: string): Promise<{ error: string } | undefined> {
  const b = await trainer();
  let sessionId: string;
  try {
    sessionId = await b.openClass(workoutId);
  } catch {
    return { error: "not_published" };
  }
  redirect(`/coach/class/${sessionId}`);
}

export async function controlClassAction(sessionId: string, action: ControlAction): Promise<SessionState | null> {
  const b = await trainer();
  try {
    return await b.controlSession(sessionId, action);
  } catch {
    return null;
  }
}
