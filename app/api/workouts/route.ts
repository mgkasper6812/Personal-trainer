import { requireUser, resolveTarget } from "@/lib/auth";
import { listWorkouts } from "@/lib/data";
import { isDate } from "@/lib/dates";
import { bad, body, handle, ok } from "@/lib/http";
import type { Workout } from "@/lib/types";
import { saveWorkout } from "@/lib/workout-save";
import { onWorkoutSaved } from "@/lib/spencer-data";
import { after } from "next/server";
import { planNextSession } from "@/lib/progression";

export const maxDuration = 120;

export const GET = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const target = await resolveTarget(me, new URL(req.url).searchParams.get("user"));
  if (!target) return bad("Not allowed", 403);
  return ok({ name: target.name, workouts: await listWorkouts(target.id) });
});

// Save a finished workout (with optional heart-rate data read from a screenshot).
export const POST = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const b = await body<Workout>(req);
  if (!isDate(b.date) || !Array.isArray(b.exercises)) return bad("Bad workout");
  const workout = await saveWorkout(me.id, b as Workout);
  // Spencer's plan: mark the session done and send her results to his sheet (never blocks the save)
  const sheet = await onWorkoutSaved(me.id, workout).catch((e) => { console.error("spencer sync", e); return null; });
  // The coach sets next time's targets for this routine (after the response, so saving stays instant)
  if (workout.routineKey) after(() => planNextSession(me, workout).then(() => undefined, (e) => console.error("progression", e)));
  return ok({ workout, sheet });
});
