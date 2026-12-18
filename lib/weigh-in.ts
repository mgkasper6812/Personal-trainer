// The coach reacts to every weigh-in: celebrate a loss, encourage after a gain.
import { z } from "zod";
import { ask, FAST_MODEL, mockMode } from "./coach";
import { getCheckIn, getProfile, getWeights, listWorkouts, startWeight } from "./data";
import { addDays } from "./dates";
import { db } from "./db";
import { coachSystem } from "./prompts";

export type WeighInTone = "first" | "loss" | "gain" | "same";
export type WeighIn = { date: string; lb: number; tone: WeighInTone; change: number | null; message: string; at: string };

const key = (uid: string, date: string) => `weighin:${uid}:${date}`;
export const getWeighIn = (uid: string, date: string) => db().get<WeighIn>(key(uid, date));

const r1 = (n: number) => Math.round(n * 10) / 10;
type W = { date: string; lb: number };
/** Average of weigh-ins in the 7 days ending on `date`. */
const avg7 = (ws: W[], date: string) => {
  const from = addDays(date, -6);
  const win = ws.filter((w) => w.date >= from && w.date <= date);
  return win.length ? r1(win.reduce((a, w) => a + w.lb, 0) / win.length) : null;
};

export function weighInFacts(ws: W[], date: string, lb: number, start: number | null, target: number | null) {
  const sorted = [...ws].sort((a, b) => a.date.localeCompare(b.date));
  const before = sorted.filter((w) => w.date < date);
  const prev = before.at(-1) ?? null;
  const change = prev ? r1(lb - prev.lb) : null;
  const tone: WeighInTone = !prev ? "first" : change! <= -0.2 ? "loss" : change! >= 0.2 ? "gain" : "same";
  const avgNow = avg7(sorted, date);
  const avgWeekAgo = avg7(sorted, addDays(date, -7));
  const base = start ?? sorted[0]?.lb ?? lb;
  return {
    tone, change, prev,
    daysSincePrev: prev ? Math.round((Date.parse(date) - Date.parse(prev.date)) / 864e5) : null,
    newLow: before.length > 0 && lb < Math.min(...before.map((w) => w.lb)),
    avg7Now: avgNow, avg7WeekAgo: avgWeekAgo, weekTrend: avgNow != null && avgWeekAgo != null ? r1(avgNow - avgWeekAgo) : null,
    start: base, totalChange: r1(lb - base), target, toGo: target ? r1(lb - target) : null,
    pctLost: base ? r1(((base - lb) / base) * 100) : null,
    last14: sorted.filter((w) => w.date >= addDays(date, -13) && w.date <= date),
  };
}
type Facts = ReturnType<typeof weighInFacts>;

/** Used when the coach is offline or slow: still celebrates or encourages, with his real numbers. */
export function fallbackMessage(f: Facts, lb: number) {
  const down = f.totalChange < 0 ? ` You're down ${Math.abs(f.totalChange)} lb since you started.` : "";
  const trend = f.weekTrend != null && f.weekTrend < 0 ? ` Your 7-day average is down ${Math.abs(f.weekTrend)} lb on last week — that's the number that matters.` : "";
  if (f.tone === "first") return `First weigh-in logged: ${lb} lb. This is your baseline — weigh in most mornings and we'll watch the trend, not the day.`;
  if (f.tone === "loss") return `${f.newLow ? "New low! " : "Nice — "}${lb} lb, down ${Math.abs(f.change!)} from last time.${down}${trend} Keep doing exactly what you're doing.`;
  if (f.tone === "same") return `${lb} lb — holding steady.${down}${trend} Flat days are normal; stay with the plan and the trend keeps moving.`;
  return `Up ${f.change} lb today — that's almost always water (salt, carbs, a hard workout or short sleep), not fat.${down}${trend} Drink your water, hit your protein and get your walk in. One weigh-in doesn't change the plan.`;
}

const Reply = z.object({ message: z.string() });

const BRIEF = `He just stepped on the scale. React like his personal trainer would, in 2–3 short sentences (under 60 words), using his real numbers.
- LOSS: celebrate it — genuinely and specifically (how much, a new low, total lost, a milestone like 5% or the next 5-lb mark, progress toward target). Tie it to something he did (workouts, walks, logging, evenings).
- GAIN: encourage, never shame. Day-to-day swings of 1–3 lb are mostly water (sodium, carbs, a hard leg day, poor sleep, stress). Point to the 7-day average or total progress if they're still good, and give ONE concrete thing to do today. If the 7-day average has actually been rising for 2 weeks, say so honestly and name the one most likely fix from his data.
- SAME: steady is fine in a fat-loss phase; keep him going.
- FIRST: welcome the baseline and explain we watch the trend.
No emojis spam (one at most). Don't lecture. Don't repeat the numbers block back verbatim.`;

async function coachMessage(uid: string, date: string, lb: number, f: Facts): Promise<string> {
  if (mockMode()) return fallbackMessage(f, lb);
  const [checkIn, workouts] = await Promise.all([getCheckIn(uid, date), listWorkouts(uid)]);
  const recentWorkouts = workouts.filter((w) => w.date >= addDays(date, -3)).map((w) => `${w.date} ${w.name}`);
  const data = {
    today: date, weighIn: lb, tone: f.tone, changeFromLast: f.change, lastWeighIn: f.prev, daysSinceLast: f.daysSincePrev,
    newLow: f.newLow, avg7: f.avg7Now, avg7LastWeek: f.avg7WeekAgo, startWeight: f.start, totalChange: f.totalChange,
    percentLost: f.pctLost, target: f.target, toGo: f.toGo, last14Days: f.last14,
    todaysCheckIn: checkIn ? { sleep: checkIn.sleepHours, energy: checkIn.energy, soreness: checkIn.soreness } : null,
    workoutsLast3Days: recentWorkouts,
  };
  const run = ask(Reply, {
    system: `${coachSystem("parent")}\n\n${BRIEF}`, effort: "low", maxTokens: 600, model: FAST_MODEL,
    messages: [{ role: "user", content: JSON.stringify(data) }],
  }).then((r) => r.data.message.trim());
  const timeout = new Promise<string>((_, rej) => setTimeout(() => rej(new Error("slow")), 12000));
  try { return (await Promise.race([run, timeout])) || fallbackMessage(f, lb); }
  catch (e) { console.error("weigh-in message", (e as Error).message); return fallbackMessage(f, lb); }
}

/**
 * Call after a weigh-in is saved. Writes (once per date and weight) the coach's reaction and posts it to the coach chat.
 * Returns null for anyone without an adult profile (Maicie doesn't log weight).
 */
export async function reactToWeighIn(uid: string, date: string, lb: number): Promise<WeighIn | null> {
  const prior = await getWeighIn(uid, date);
  if (prior && prior.lb === lb) return prior;
  const [profile, ws] = await Promise.all([getProfile(uid), getWeights(uid)]);
  if (profile?.kind !== "adult") return null;
  const f = weighInFacts(ws, date, lb, startWeight(ws, profile.weightLb), profile.targetWeightLb ?? null);
  const message = await coachMessage(uid, date, lb, f);
  const w: WeighIn = { date, lb, tone: f.tone, change: f.change, message, at: new Date().toISOString() };
  await db().set(key(uid, date), w);
  // Lazy import: chat pulls in the whole coach tool set
  const { postCoachMessage } = await import("./chat");
  await postCoachMessage(uid, message, "weighin");
  return w;
}
