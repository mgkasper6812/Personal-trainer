import { requireUser } from "@/lib/auth";
import { getProfile } from "@/lib/data";
import { handle, ok } from "@/lib/http";
import { coachProgresses, getSessionPlan } from "@/lib/progression";

// The coach's targets for the next session of one routine (read when a workout starts).
export const GET = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const key = new URL(req.url).searchParams.get("routine") ?? "";
  const coach = coachProgresses(await getProfile(me.id));
  const plan = coach && key ? await getSessionPlan(me.id, key) : null;
  return ok({ coach, note: plan?.note ?? null, targets: Object.fromEntries((plan?.targets ?? []).map((t) => [t.exerciseId, t])) });
});
