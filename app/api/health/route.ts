import { addWeight, getWorkout, listWorkouts, putWorkout, userForHealthToken } from "@/lib/data";
import { isDate } from "@/lib/dates";
import { getPrefs, localNow } from "@/lib/push";
import { bad, body, handle, ok } from "@/lib/http";
import { after } from "next/server";
import { reactToWeighIn } from "@/lib/weigh-in";
import { send } from "@/lib/push";

export const maxDuration = 30;

// Called by the iPhone Shortcut. Auth is the per-user sync token (no login cookie in Shortcuts).
// Body: { token, kind: "workout", workoutId?, avgHR?, maxHR?, calories?, durationMin? }
//    or { token, kind: "weight", date, lb }
const num = (v: unknown) => {
  const x = typeof v === "string" ? Number(v.replace(/[^\d.]/g, "")) : Number(v);
  return Number.isFinite(x) && x > 0 ? Math.round(x * 10) / 10 : undefined;
};

export const POST = handle(async (req) => {
  const b = await body<Record<string, unknown>>(req);
  const uid = typeof b.token === "string" ? await userForHealthToken(b.token) : null;
  if (!uid) return bad("Invalid sync token", 401);

  if (b.kind === "weight") {
    const lb = num(b.lb);
    // No date sent: today in his time zone (UTC would file evening weigh-ins under tomorrow)
    const date = isDate(b.date) ? b.date : localNow((await getPrefs(uid)).tz).date;
    if (!lb || lb < 50 || lb > 600) return bad("Bad weight");
    await addWeight(uid, date, lb);
    // The coach reacts in the background (the Shortcut shouldn't wait) and pings his phone
    after(async () => {
      const w = await reactToWeighIn(uid, date, lb).catch(() => null);
      if (w) await send(uid, { title: w.tone === "loss" ? "Weigh-in: down " + Math.abs(w.change ?? 0) + " lb" : "Weigh-in", body: w.message, url: "/progress", tag: "weighin" }).catch(() => {});
    });
    return ok({ ok: true });
  }

  // Workout metrics: attach to the given workout, or the most recent one.
  const id = typeof b.workoutId === "string" && b.workoutId ? b.workoutId : (await listWorkouts(uid))[0]?.id;
  const w = id ? await getWorkout(uid, id) : null;
  if (!w) return bad("No workout to attach to", 404);
  w.watch = {
    avgHR: num(b.avgHR),
    maxHR: num(b.maxHR),
    calories: num(b.calories),
    durationMin: num(b.durationMin) ?? Math.round((Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 60000),
    syncedAt: new Date().toISOString(),
  };
  await putWorkout(uid, w);
  return ok({ ok: true, workout: w.name, watch: w.watch });
});
