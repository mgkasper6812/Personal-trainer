// The coach decides how each exercise progresses — not a fixed "+5 lb when you hit the top reps" rule.
// After every workout from his program, the coach looks at how it went (sets, reps, effort, notes), the last few
// sessions of each lift, recent check-ins (sleep, energy, soreness, pain), the weight trend against his fat-loss goal,
// his health flags and where he is in the block, then sets the next session's targets with a one-line reason.
import { z } from "zod";
import { ask, mockMode } from "./coach";
import { getCheckIn, getExerciseStats, getHealthBio, getProfile, getProgram, getWeights, listWorkouts, getWorkout, startWeight } from "./data";
import { addDays } from "./dates";
import { db } from "./db";
import { getExercise } from "./exercises";
import { coachSystem } from "./prompts";
import type { Routine } from "./schemas";
import type { Profile, User, Workout } from "./types";

// Wire format: 0 = "not applicable / same as the program" (strict structured output allows few nullable fields).
const TargetWire = z.object({
  exerciseId: z.string(),
  decision: z.enum(["progress_load", "progress_reps", "progress_time", "progress_sets", "hold", "reduce", "deload"])
    .describe("What changes next time and how"),
  sets: z.number().describe("Working sets next time; 0 = same as the program"),
  repsMin: z.number().describe("0 if not a reps exercise"), repsMax: z.number().describe("0 if not a reps exercise"),
  weightLb: z.number().describe("Load next time (dumbbells per hand); 0 for bodyweight/timed/cardio"),
  seconds: z.number().describe("Timed holds/carries; 0 otherwise"),
  minutes: z.number().describe("Cardio; 0 otherwise"),
  why: z.string().describe("One short sentence he sees in the workout, e.g. 'All 3 sets at 12 with 2 left in the tank — up to 30s.'"),
});
const SessionPlanWire = z.object({
  note: z.string().describe("One or two sentences on the session as a whole: what to focus on next time"),
  targets: z.array(TargetWire),
});
const nz = (n: number) => (n > 0 ? n : null);
export type NextTarget = Omit<z.infer<typeof TargetWire>, "sets" | "repsMin" | "repsMax" | "weightLb" | "seconds" | "minutes"> &
  { sets: number | null; repsMin: number | null; repsMax: number | null; weightLb: number | null; seconds: number | null; minutes: number | null };
export type SessionPlan = { note: string; targets: NextTarget[] };
export type StoredPlan = SessionPlan & { routineKey: string; fromWorkoutId: string; fromDate: string; createdAt: string };

const planKey = (uid: string, routineKey: string) => `progress-plan:${uid}:${routineKey}`;
export const getSessionPlan = (uid: string, routineKey: string) => db().get<StoredPlan>(planKey(uid, routineKey));
export async function clearSessionPlans(uid: string, keys: string[]) { await Promise.all(keys.map((k) => db().del(planKey(uid, k)))); }

/** Does this person's program progress by coach judgement? (Adults; the athlete follows her trainer's sheet.) */
export const coachProgresses = (p: Profile | null) => p?.kind === "adult";

/** The weight trend in plain numbers: start, latest, weekly rate over the last 4 weeks, goal. */
export function weightTrend(weights: { date: string; lb: number }[], profile: Profile | null, today: string) {
  const ws = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  if (!ws.length) return "no weigh-ins logged";
  const latest = ws[ws.length - 1];
  const since = addDays(today, -28);
  const recent = ws.filter((w) => w.date >= since);
  const rate = recent.length >= 2 ? ((recent[recent.length - 1].lb - recent[0].lb) / Math.max(1, (Date.parse(recent[recent.length - 1].date) - Date.parse(recent[0].date)) / 6048e5)) : null;
  const goal = profile?.kind === "adult" ? profile.targetWeightLb : null;
  const start = startWeight(ws, profile?.kind === "adult" ? profile.weightLb : null) ?? latest.lb;
  return {
    startOfProgramLb: start, latestLb: latest.lb, latestDate: latest.date, goalLb: goal,
    lostSoFarLb: Math.round((start - latest.lb) * 10) / 10,
    percentLost: Math.round(((start - latest.lb) / start) * 1000) / 10,
    last4WeeksRateLbPerWeek: rate == null ? "not enough weigh-ins" : Math.round(rate * 10) / 10,
    weighIns: ws.slice(-16).map((w) => `${w.date} ${w.lb}`),
  };
}

export async function recentCheckIns(uid: string, today: string, days: number) {
  const dates = Array.from({ length: days }, (_, i) => addDays(today, -i));
  const cs = (await Promise.all(dates.map((d) => getCheckIn(uid, d)))).filter(Boolean);
  return cs.map((c) => ({ date: c!.date, sleep: c!.sleepHours, energy: c!.energy, soreness: c!.soreness,
    pain: c!.pain ? `${c!.painRegion} ${c!.painLevel ?? "?"}/10 ${c!.painQuality ?? ""}`.trim() : undefined, symptoms: c!.symptoms?.length ? c!.symptoms : undefined }));
}

const PROGRESSION_RULES = `How to progress (you decide; there is no automatic rule):
- The main goal is losing body fat while keeping (ideally building) muscle. Strength work is there to protect muscle in a deficit,
  not to chase numbers. Progress load only when every working set was done with clean form and effort was in range
  (about RPE 7–8 / 2–3 reps in reserve). In a calorie deficit, holding a weight for a week or two is normal and fine.
- Prefer adding reps within the range first, then load in the smallest sensible step (2.5–5 lb dumbbells, 5–10 lb barbell/machine).
- Timed core (planks, side planks, carries, holds): add 5–10 s per set once all sets are solid; past ~60 s for planks,
  progress difficulty instead (note it in why) rather than more time. Bodyweight moves: add reps, then a harder variation.
- Cardio / Zone 2: add 5 minutes only if the session felt easy and recovery is good; the post-meal walks matter more than intensity.
- Hold or reduce when: sleep under 6 h most nights, low energy, high soreness, any pain in the area that exercise loads (reduce or hold,
  never progress), missed reps, RPE 9–10, a big drop in body weight with low energy (under-fuelling), or a lighter (deload) week.
- Health flags come first: respect conditions, medications (e.g. blood-pressure or glucose-lowering meds: avoid long breath-holding
  efforts, watch for dizziness), and joint limitations. Warning symptoms mean no progression at all.
- Keep "why" to one plain sentence that mentions what you saw (e.g. "3×12 at RPE 7 last time — 25 lb today").`;

/** After a workout from the program: the coach sets the next session's targets for that routine. */
export async function planNextSession(user: User, workout: Workout): Promise<StoredPlan | null> {
  const [profile, rec] = await Promise.all([getProfile(user.id), getProgram(user.id)]);
  if (!coachProgresses(profile) || !rec || !workout.routineKey) return null;
  const routine = rec.program.routines.find((r) => r.key === workout.routineKey);
  if (!routine) return null;
  const today = workout.date;
  const [bio, weights, checkIns, summaries] = await Promise.all([getHealthBio(user.id), getWeights(user.id), recentCheckIns(user.id, today, 10), listWorkouts(user.id)]);
  // last few sessions of this routine (newest first), with what was actually done
  const past = summaries.filter((w) => w.routineKey === routine.key && w.date <= today).slice(0, 4);
  const sessions = (await Promise.all(past.map((w) => getWorkout(user.id, w.id)))).filter(Boolean) as Workout[];
  const history = await Promise.all(routine.exercises.map(async (e) => {
    const st = await getExerciseStats(user.id, e.exerciseId);
    return { exerciseId: e.exerciseId, recent: st.history.slice(-6).map((h) => ({ date: h.date, topWeight: h.topWeight, reps: h.reps, seconds: h.seconds, minutes: h.minutes, e1rm: h.e1rm })) };
  }));
  const week = Math.floor(Math.max(0, (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${rec.startDate}T12:00:00Z`)) / 864e5) / 7) + 1;
  const weekInfo = rec.program.weeks.find((w) => w.week === week) ?? null;
  const nextWeekInfo = rec.program.weeks.find((w) => w.week === week + 1) ?? null;

  const data = {
    today, block: { week, of: rec.program.blockWeeks, thisWeek: weekInfo, nextWeek: nextWeekInfo },
    routine: { key: routine.key, name: routine.name, prescription: routine.exercises.map(rx) },
    justDone: { date: workout.date, sessionRpe: workout.rpe ?? null, notes: workout.notes ?? "", minutes: Math.round((Date.parse(workout.endedAt) - Date.parse(workout.startedAt)) / 60000),
      exercises: workout.exercises.map((e) => ({ exerciseId: e.exerciseId, name: getExercise(e.exerciseId)?.name, rir: e.rir ?? null, notes: e.notes || undefined,
        sets: e.sets.filter((s) => s.done && s.type !== "warmup").map((s) => ({ weight: s.weight, reps: s.reps, seconds: s.seconds, minutes: s.minutes, rpe: s.rpe, type: s.type })) })) },
    earlierSessionsOfThisRoutine: sessions.filter((w) => w.id !== workout.id).map((w) => ({ date: w.date, rpe: w.rpe ?? null,
      exercises: w.exercises.map((e) => `${e.exerciseId}: ${e.sets.filter((s) => s.done && s.type !== "warmup").map((s) => [s.weight ? `${s.weight}×` : "", s.reps ?? "", s.seconds ? `${s.seconds}s` : "", s.minutes ? `${s.minutes}min` : ""].join("")).join(", ")}`) })),
    perExerciseHistory: history,
    checkInsLast10Days: checkIns,
    weight: weightTrend(weights, profile, today),
    profile: profile?.kind === "adult" ? { age: profile.age, sex: profile.sex, experience: profile.experience, limitations: profile.limitations, avoid: profile.avoid, conditions: profile.conditions, meds: profile.meds, glucoseStatus: profile.glucoseStatus, notes: profile.notes } : null,
    healthBio: bio ? { conditions: bio.conditions, medications: bio.medications.map((m) => `${m.name} ${m.dose}`), notes: bio.notes } : null,
  };
  const plan: SessionPlan = mockMode()
    ? { note: "Solid session. Same targets next time while you settle in.", targets: routine.exercises.map((e) => ({ exerciseId: e.exerciseId, decision: "hold" as const, sets: null, repsMin: null, repsMax: null, weightLb: e.weightLb, seconds: e.seconds, minutes: e.minutes, why: "Hold steady one more session." })) }
    : fromWire((await ask(SessionPlanWire, {
        system: `${coachSystem("parent")}\n\n${PROGRESSION_RULES}`,
        messages: [{ role: "user", content: `He just finished "${routine.name}". Decide the targets for the NEXT time he does this routine — one entry per exercise in the prescription, same exerciseIds.\n\n${JSON.stringify(data, null, 1)}` }],
        effort: "medium", maxTokens: 6000,
      })).data);
  const ids = new Set(routine.exercises.map((e) => e.exerciseId));
  const stored: StoredPlan = { ...plan, targets: plan.targets.filter((t) => ids.has(t.exerciseId)), routineKey: routine.key, fromWorkoutId: workout.id, fromDate: workout.date, createdAt: new Date().toISOString() };
  await db().set(planKey(user.id, routine.key), stored);
  return stored;
}

const fromWire = (w: z.infer<typeof SessionPlanWire>): SessionPlan => ({ note: w.note, targets: w.targets.map((t) => ({ ...t,
  sets: nz(t.sets), repsMin: nz(t.repsMin), repsMax: nz(t.repsMax), weightLb: nz(t.weightLb), seconds: nz(t.seconds), minutes: nz(t.minutes) })) });

const rx = (e: Routine["exercises"][number]) => ({ exerciseId: e.exerciseId, name: getExercise(e.exerciseId)?.name, kind: getExercise(e.exerciseId)?.kind,
  sets: e.sets, reps: e.repsMin ? `${e.repsMin}${e.repsMax && e.repsMax !== e.repsMin ? `-${e.repsMax}` : ""}` : undefined, weightLb: e.weightLb ?? undefined,
  seconds: e.seconds ?? undefined, minutes: e.minutes ?? undefined, targetRpe: e.targetRpe ?? undefined });
