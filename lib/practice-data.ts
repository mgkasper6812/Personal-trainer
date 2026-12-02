import { listUsers } from "./auth";
import { db } from "./db";
import { getProgram, saveProgram, type ProgramRecord } from "./data";
import { mondayOf } from "./dates";
import { cleanBlocks, DEFAULT_PRACTICE, emptySchedule, type PracticeSettings, type ScheduleRecord, type Session } from "./schedule";
import type { Program, Routine } from "./schemas";
import type { User } from "./types";

// ---- Schedules (each person's own: school/work/trainer for Maicie, work for Dad)
export async function getSchedule(uid: string): Promise<ScheduleRecord> {
  const r = await db().get<ScheduleRecord>(`schedule:${uid}`);
  if (!r) return emptySchedule();
  return { usual: Array.from({ length: 7 }, (_, i) => cleanBlocks(r.usual?.[i])), overrides: r.overrides ?? {}, updatedAt: r.updatedAt ?? "" };
}
export const saveSchedule = (uid: string, r: ScheduleRecord) => db().set(`schedule:${uid}`, { ...r, updatedAt: new Date().toISOString() });

// ---- Practice with Dad (keyed by the athlete)
export const getPracticeSettings = async (athleteId: string): Promise<PracticeSettings> =>
  ({ ...DEFAULT_PRACTICE, ...((await db().get<PracticeSettings>(`practice-settings:${athleteId}`)) ?? {}) });
export const savePracticeSettings = (athleteId: string, s: PracticeSettings) => db().set(`practice-settings:${athleteId}`, s);
export const getSessions = async (athleteId: string, monday: string) => (await db().get<Session[]>(`practice:${athleteId}:${monday}`)) ?? [];
export const saveSessions = (athleteId: string, monday: string, list: Session[]) =>
  db().set(`practice:${athleteId}:${monday}`, [...list].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)));
export const sessionsOn = async (athleteId: string, date: string) => (await getSessions(athleteId, mondayOf(date))).filter((s) => s.date === date);

/** The athlete and the parent this practice planning is between. */
export async function practicePair(me: User, athleteParam?: string | null) {
  const users = await listUsers();
  const athlete = me.role === "athlete" ? me : users.find((u) => u.role === "athlete" && (!athleteParam || u.id === athleteParam)) ?? null;
  const parent = me.role === "parent" ? me : users.find((u) => u.role === "parent") ?? null;
  return { athlete, parent };
}

// ---- Trainer's plan (from his Google Sheet)
export type TrainerPlan = {
  sheetUrl: string | null;
  title: string;
  notes: string;
  routines: Routine[]; // keys start with "t-"
  days: { dayOfWeek: number; routineKey: string }[];
  clearOthers: boolean;
  importedAt: string;
};
export const getTrainerPlan = (athleteId: string) => db().get<TrainerPlan>(`trainer:${athleteId}`);
export const saveTrainerPlan = (athleteId: string, t: TrainerPlan) => db().set(`trainer:${athleteId}`, t);
export const isTrainerRoutine = (key: string | null | undefined) => !!key && key.startsWith("t-");

const shellProgram = (): Program => ({
  title: "Off-season plan", summary: "Strength from her trainer; skill work with Dad.", blockWeeks: 4, emphasis: [], weeks: [],
  routines: [], schedule: Array.from({ length: 7 }, (_, d) => ({ dayOfWeek: d, routineKey: null, note: null })),
  dailyHabits: [], nutrition: null, fueling: null, rules: [],
});

/** Put the trainer's routines and days into the program. The trainer leads strength, so (by default) the coach's other days clear. */
export function applyTrainer(rec: ProgramRecord | null, t: TrainerPlan, today: string): ProgramRecord {
  const base = rec ?? { program: shellProgram(), startDate: mondayOf(today), createdAt: new Date().toISOString() };
  const p = base.program;
  const routines = [...p.routines.filter((r) => !r.key.startsWith("t-")), ...t.routines];
  const schedule = Array.from({ length: 7 }, (_, d) => {
    const cur = p.schedule.find((s) => s.dayOfWeek === d) ?? { dayOfWeek: d, routineKey: null, note: null };
    const td = t.days.find((x) => x.dayOfWeek === d);
    if (td) return { dayOfWeek: d, routineKey: td.routineKey, note: null };
    if (cur.routineKey?.startsWith("t-") || (t.clearOthers && cur.routineKey)) return { dayOfWeek: d, routineKey: null, note: "Off — skill work with Dad if scheduled" };
    return cur;
  });
  return { ...base, program: { ...p, routines, schedule } };
}

export async function saveTrainerAndApply(athleteId: string, t: TrainerPlan, today: string) {
  await saveTrainerPlan(athleteId, t);
  const rec = applyTrainer(await getProgram(athleteId), t, today);
  await saveProgram(athleteId, rec);
  return rec;
}
