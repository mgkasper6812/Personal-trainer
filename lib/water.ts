import { db } from "./db";
import { addDays } from "./dates";
import { getProfile, getWeights } from "./data";

/** Water: each day's sips (oz), plus a personal daily goal. */
export type WaterEntry = { oz: number; at: string };
export type WaterSettings = { goalOz: number | null; cupOz: number };

export const getWaterLog = async (uid: string, date: string) => (await db().get<WaterEntry[]>(`water:${uid}:${date}`)) ?? [];
export const saveWaterLog = (uid: string, date: string, e: WaterEntry[]) => db().set(`water:${uid}:${date}`, e);
export const getWaterSettings = async (uid: string): Promise<WaterSettings> =>
  ({ goalOz: null, cupOz: 16, ...((await db().get<WaterSettings>(`water-settings:${uid}`)) ?? {}) });
export const saveWaterSettings = (uid: string, s: WaterSettings) => db().set(`water-settings:${uid}`, s);
export const waterTotal = (e: WaterEntry[]) => e.reduce((a, x) => a + x.oz, 0);

/** Default goal: half your body weight in ounces (rounded to a glass), 64–128 oz. Teen athletes: 80 oz. */
export async function waterGoal(uid: string): Promise<{ goalOz: number; auto: boolean }> {
  const s = await getWaterSettings(uid);
  if (s.goalOz) return { goalOz: s.goalOz, auto: false };
  const profile = await getProfile(uid);
  if (profile?.kind !== "adult") return { goalOz: 80, auto: true };
  const lb = (await getWeights(uid)).at(-1)?.lb ?? profile.weightLb;
  return { goalOz: Math.min(128, Math.max(64, Math.round(lb / 2 / 8) * 8)), auto: true };
}

/** How much you'd want by now to stay on pace: even sipping from 7am to 8pm. */
export const paceOz = (goalOz: number, minutes: number) => Math.round(goalOz * Math.min(1, Math.max(0, (minutes - 7 * 60) / (13 * 60))));

export async function waterView(uid: string, date: string) {
  const [entries, settings, { goalOz, auto }] = await Promise.all([getWaterLog(uid, date), getWaterSettings(uid), waterGoal(uid)]);
  const days = Array.from({ length: 14 }, (_, i) => addDays(date, i - 13));
  const history = await Promise.all(days.map(async (d) => ({ date: d, oz: d === date ? waterTotal(entries) : waterTotal(await getWaterLog(uid, d)) })));
  // streak of days at goal, ending today (today counts only once it's reached)
  let streak = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].oz >= goalOz) streak++;
    else if (i === history.length - 1) continue;
    else break;
  }
  return { date, oz: waterTotal(entries), entries, goalOz, autoGoal: auto, cupOz: settings.cupOz, history, streak };
}
export type WaterView = Awaited<ReturnType<typeof waterView>>;
