import { db } from "./db";
import { getExerciseStats, getProfile, listWorkouts } from "./data";
import { addDays, mondayOf } from "./dates";
import { getSessions } from "./practice-data";
import { buildMetric, levelStatus, METRICS, type MetricKey, type MetricView } from "./numbers";
import type { AthleteProfile, User } from "./types";

export const getGoals = async (uid: string) => (await db().get<Partial<Record<MetricKey, number>>>(`goals:${uid}`)) ?? {};
export const saveGoals = (uid: string, g: Partial<Record<MetricKey, number>>) => db().set(`goals:${uid}`, g);
export const getShareToken = (uid: string) => db().get<string>(`numbers-share-of:${uid}`);
export const athleteForShare = (token: string) => db().get<string>(`numbers-share:${token}`);
export async function newShareToken(uid: string) {
  const old = await getShareToken(uid);
  if (old) await db().del(`numbers-share:${old}`);
  const t = crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  await db().set(`numbers-share:${t}`, uid);
  await db().set(`numbers-share-of:${uid}`, t);
  return t;
}
export async function revokeShare(uid: string) {
  const old = await getShareToken(uid);
  if (old) await db().del(`numbers-share:${old}`);
  await db().del(`numbers-share-of:${uid}`);
}

export async function metricsFor(uid: string, profile: AthleteProfile | null): Promise<MetricView[]> {
  const goals = await getGoals(uid);
  const ids = [...new Set(METRICS.flatMap((m) => m.ids))];
  const stats = new Map(await Promise.all(ids.map(async (id) => [id, await getExerciseStats(uid, id)] as const)));
  return METRICS.map((m) => {
    const byDay = new Map<string, number>();
    for (const id of m.ids) for (const h of stats.get(id)?.history ?? []) {
      const v = h[m.field];
      if (typeof v !== "number" || v <= 0) continue;
      const cur = byDay.get(h.date);
      byDay.set(h.date, cur == null ? v : m.lower ? Math.min(cur, v) : Math.max(cur, v));
    }
    const base = profile?.numbers?.[m.key];
    return buildMetric(m, [...byDay].map(([date, v]) => ({ date, v })), typeof base === "number" && base > 0 ? base : null, goals[m.key] ?? null);
  });
}

export type Badge = { id: string; label: string; detail: string; earned: boolean };
export type Progress = { streak: number; thisWeek: number; weekGoal: number; badges: Badge[]; practicesDone: number; workouts: number };

/** Weekly streak (weeks with 3+ training days, workouts or practices), and badges. */
export async function progressFor(uid: string, today: string, metrics: MetricView[]): Promise<Progress> {
  const workouts = await listWorkouts(uid);
  const mon = mondayOf(today);
  const weeks = Array.from({ length: 16 }, (_, i) => addDays(mon, -7 * i));
  const sessions = (await Promise.all(weeks.map((w) => getSessions(uid, w)))).flat();
  const doneSessions = sessions.filter((s) => s.status === "done");
  const days = new Set([...workouts.map((w) => w.date), ...doneSessions.map((s) => s.date)]);
  const count = (w: string) => Array.from({ length: 7 }, (_, i) => addDays(w, i)).filter((d) => days.has(d)).length;
  const weekGoal = 3;
  const thisWeek = count(mon);
  let streak = thisWeek >= weekGoal ? 1 : 0;
  for (const w of weeks.slice(1)) { if (count(w) >= weekGoal) streak++; else break; }
  const prs = workouts.reduce((a, w) => a + w.prs, 0);
  const goalHit = metrics.some((m) => m.goal != null && m.best != null && (m.lower ? m.best <= m.goal : m.best >= m.goal));
  const college = metrics.some((m) => levelStatus(m, m.best)?.reached);
  const n = workouts.length;
  const badges: Badge[] = [
    { id: "first", label: "In the books", detail: "First workout logged", earned: n >= 1 },
    { id: "w10", label: "10 strong", detail: "10 workouts", earned: n >= 10 },
    { id: "w25", label: "25 club", detail: "25 workouts", earned: n >= 25 },
    { id: "w50", label: "Half-century", detail: "50 workouts", earned: n >= 50 },
    { id: "pr1", label: "New best", detail: "First personal record", earned: prs >= 1 },
    { id: "pr10", label: "Record breaker", detail: "10 personal records", earned: prs >= 10 },
    { id: "p5", label: "Dad's cage", detail: "5 practices with Dad", earned: doneSessions.length >= 5 },
    { id: "p20", label: "Grinder", detail: "20 practices with Dad", earned: doneSessions.length >= 20 },
    { id: "s4", label: "On a roll", detail: "4-week streak", earned: streak >= 4 },
    { id: "s8", label: "Locked in", detail: "8-week streak", earned: streak >= 8 },
    { id: "goal", label: "Goal getter", detail: "Hit a number goal", earned: goalHit },
    { id: "college", label: "College range", detail: "A number in a college range", earned: college },
  ];
  return { streak, thisWeek, weekGoal, badges, practicesDone: doneSessions.length, workouts: n };
}

export function upcomingEvents(profile: AthleteProfile | null, today: string) {
  return (profile?.events ?? []).filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));
}

export async function athleteProfile(u: User) {
  const p = await getProfile(u.id);
  return p?.kind === "athlete" ? p : null;
}
