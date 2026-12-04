import { requireUser } from "@/lib/auth";
import { getExerciseStats, getWorkout, listWorkouts } from "@/lib/data";
import { addDays, isDate, mondayOf } from "@/lib/dates";
import { getExercise } from "@/lib/exercises";
import { bad, handle, ok } from "@/lib/http";
import { practicePair } from "@/lib/practice-data";
import { agenda } from "@/lib/session-page";

/** Strength (estimated max per lift, from her logged sets) and consistency (sessions per week). */
export const GET = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const q = new URL(req.url).searchParams;
  const { athlete } = await practicePair(me, q.get("user"));
  if (!athlete) return bad("No athlete", 404);
  if (me.role !== "parent" && me.id !== athlete.id) return bad("Not allowed", 403);
  const today = isDate(q.get("today")) ? q.get("today")! : new Date().toISOString().slice(0, 10);

  // lifts she's logged in the last 120 days, most-trained first
  const recent = (await listWorkouts(athlete.id)).filter((w) => w.date >= addDays(today, -120)).slice(0, 80);
  const count = new Map<string, number>();
  for (const s of recent) {
    const w = await getWorkout(athlete.id, s.id);
    for (const e of w?.exercises ?? []) if (getExercise(e.exerciseId)?.kind === "weight_reps" && e.sets.some((x) => x.weight && x.reps)) count.set(e.exerciseId, (count.get(e.exerciseId) ?? 0) + 1);
  }
  const ids = [...count].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id]) => id);
  const lifts = (await Promise.all(ids.map(async (id) => {
    const st = await getExerciseStats(athlete.id, id);
    const pts = st.history.filter((h) => h.e1rm).map((h) => ({ date: h.date, v: h.e1rm! })).sort((a, b) => a.date.localeCompare(b.date));
    if (!pts.length) return null;
    const best = Math.max(...pts.map((p) => p.v));
    const first = pts[0].v, last = pts[pts.length - 1].v;
    return { id, name: getExercise(id)?.name ?? id, best, latest: last, change: pts.length > 1 ? last - first : null, sessions: count.get(id) ?? 0, points: pts.slice(-12), topWeight: st.history.at(-1)?.topWeight ?? null };
  }))).filter(Boolean);

  // sessions per week, last 8 weeks (Spencer, gym, lessons, team, practices, her own)
  const from = addDays(mondayOf(today), -49);
  // gym/lesson/team are on her usual week: count them only when she logged something, or they were this past week
  const items = (await agenda(athlete.id, from, today, today)).filter((x) => x.done && x.type !== "school" && x.type !== "event"
    && (!["gym", "lesson", "team"].includes(x.type) || !x.sub.includes("Add notes") || x.date >= addDays(today, -7)));
  const extra = (await listWorkouts(athlete.id)).filter((w) => w.date >= from && w.date <= today && !w.routineKey?.startsWith("sp:") && !w.routineKey?.startsWith("practice-"));
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const m = addDays(from, i * 7), end = addDays(m, 6);
    const its = items.filter((x) => x.date >= m && x.date <= end);
    const other = extra.filter((w) => w.date >= m && w.date <= end).length;
    const byType: Record<string, number> = {};
    for (const x of its) byType[x.type] = (byType[x.type] ?? 0) + 1;
    if (other) byType.other = other;
    return { monday: m, count: its.length + other, byType };
  });
  let streak = 0;
  for (let i = weeks.length - 2; i >= 0 && weeks[i].count >= 3; i--) streak++; // full weeks of 3+, not counting this one
  if (weeks[weeks.length - 1].count >= 3) streak++;
  return ok({ lifts, weeks, streak });
});
