import { requireUser, resolveTarget } from "@/lib/auth";
import { readRadar } from "@/lib/coach";
import { isDate } from "@/lib/dates";
import { EXERCISE_BY_ID } from "@/lib/exercises";
import { bad, body, dataImages, handle, ok } from "@/lib/http";
import { RADAR_EXERCISE, RADAR_LABEL, radarNote, type RadarKind } from "@/lib/radar";
import type { Workout } from "@/lib/types";
import { saveWorkout } from "@/lib/workout-save";

export const maxDuration = 60;

// Pocket Radar: read a screenshot (not stored), or save readings as a quick session.
export const POST = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const b = await body<{ action: string; images: string[]; kind: RadarKind; readings: number[]; date: string; exerciseId: string; user: string }>(req);
  if (b.action === "read") {
    const images = dataImages(b.images);
    if (!images.length) return bad("Add a screenshot from the Pocket Radar app.");
    const r = await readRadar(images);
    const readings = (r.readings ?? []).filter((v) => typeof v === "number" && v >= 15 && v <= 130).map((v) => Math.round(v * 10) / 10);
    if (!r.found || !readings.length) return bad("Couldn't find speed readings in that screenshot.");
    return ok({ readings });
  }
  if (b.action === "save") {
    const target = await resolveTarget(me, b.user ?? null);
    if (!target) return bad("Not allowed", 403);
    const kind: RadarKind = b.kind === "throw" ? "throw" : "ev";
    const readings = (b.readings ?? []).map(Number).filter((v) => v >= 15 && v <= 130).slice(0, 200);
    if (!readings.length) return bad("No readings to save.");
    const exerciseId = b.exerciseId && EXERCISE_BY_ID.has(b.exerciseId) ? b.exerciseId : RADAR_EXERCISE[kind];
    const date = isDate(b.date) ? b.date : new Date().toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const w = await saveWorkout(target.id, {
      date, name: `Pocket Radar · ${RADAR_LABEL[kind]}`, routineKey: null, startedAt: now, endedAt: now,
      exercises: [{ exerciseId, notes: radarNote(kind, readings), restSec: 0, superset: null, sets: [{ type: "normal", done: true, count: readings.length, [kind === "ev" ? "topEV" : "topSpeed"]: Math.max(...readings) }] }],
      notes: "",
    } as unknown as Workout);
    return ok({ workout: { id: w.id, prs: w.stats.prs } });
  }
  return bad("Unknown action");
});
