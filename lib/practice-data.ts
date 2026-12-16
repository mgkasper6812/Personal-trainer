import { listUsers } from "./auth";
import { db } from "./db";
import { getProgram, saveProgram, type ProgramRecord } from "./data";
import { addDays, mondayOf } from "./dates";
import { cleanBlocks, DEFAULT_PRACTICE, emptySchedule, type PracticeSettings, type PracticeTemplate, type ScheduleRecord, type Session } from "./schedule";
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
const rawSessions = async (athleteId: string, monday: string) => (await db().get<Session[]>(`practice:${athleteId}:${monday}`)) ?? [];

// ---- Saved practices (templates); a repeating one fills in its sessions week by week as they're read
export const getTemplates = async (athleteId: string) => (await db().get<PracticeTemplate[]>(`practice-templates:${athleteId}`)) ?? [];
export const saveTemplates = (athleteId: string, list: PracticeTemplate[]) => db().set(`practice-templates:${athleteId}`, list);

/** A session for one date from a saved practice. */
export function fromTemplate(t: PracticeTemplate, date: string, start: string, by: string, occ?: string): Session {
  return {
    id: crypto.randomUUID().slice(0, 8), date, start, minutes: t.minutes, location: t.location, focus: [...t.focus],
    plan: t.exercises.length ? { key: "practice", name: t.name, purpose: "", estMinutes: t.minutes, exercises: t.exercises.map((e) => ({ ...e })) } : null,
    planBy: t.exercises.length ? "dad" : null, notes: t.notes, status: "planned", createdBy: by, templateId: t.id, ...(occ ? { occ } : {}),
  };
}

/** The week's sessions, with any due occurrences of repeating saved practices added. */
export async function getSessions(athleteId: string, monday: string): Promise<Session[]> {
  const [list, templates] = await Promise.all([rawSessions(athleteId, monday), getTemplates(athleteId)]);
  const add: Session[] = [];
  for (const t of templates) {
    if (!t.repeat?.days.length) continue;
    for (let i = 0; i < 7; i++) {
      const d = addDays(monday, i);
      const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
      if (d < t.repeat.from || !t.repeat.days.includes(dow) || t.skip.includes(d)) continue;
      if (list.some((s) => s.templateId === t.id && s.occ === d)) continue;
      add.push(fromTemplate(t, d, t.repeat.start, t.createdBy, d));
    }
  }
  if (!add.length) return list;
  const all = [...list, ...add];
  await saveSessions(athleteId, monday, all);
  return all.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}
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
  title: "Off-season plan", summary: "Strength from her trainer; skill work.", blockWeeks: 4, emphasis: [], weeks: [],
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
    if (cur.routineKey?.startsWith("t-") || (t.clearOthers && cur.routineKey)) return { dayOfWeek: d, routineKey: null, note: "Off — skill work if scheduled" };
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
