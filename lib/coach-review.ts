// The coach's regular check-ins, like a personal trainer's: every week it looks at what got done (and what didn't),
// which lifts are moving or stuck, the weight trend against the fat-loss goal, recovery and health flags, and
// proposes specific changes. At the end of a block it plans the next one. Nothing changes until he approves.
import { z } from "zod";
import { ask, cleanProgram, mockMode } from "./coach";
import { getEvening, getExerciseStats, getFoodLog, getHabitLog, getHealthBio, getProfile, getProgram, getWeights, listWorkouts, saveProgram, startWeight, type ProgramRecord } from "./data";
import { addDays, mondayOf } from "./dates";
import { db } from "./db";
import { getExercise, libraryForPrompt } from "./exercises";
import { clearSessionPlans, coachProgresses, recentCheckIns, weightTrend } from "./progression";
import { coachSystem } from "./prompts";
import { programFromWire, ProgramWire, type Program } from "./schemas";
import { walkedOn } from "./walk";
import type { User } from "./types";

export const ReviewWire = z.object({
  headline: z.string().describe("One line, like a trainer's text: what this period says (e.g. 'Down 1.8 lb, lifts holding — tighten up evenings')"),
  summary: z.string().describe("2–4 sentences: the honest read on progress toward the fat-loss goal"),
  fatLoss: z.string().describe("Weight trend vs goal and a healthy rate (~0.5–1% of body weight per week); what's driving it"),
  training: z.string().describe("Workouts done vs planned; which lifts progressed, which stalled and why"),
  recovery: z.string().describe("Sleep, energy, soreness, pain and health flags, and what they mean for training"),
  wins: z.array(z.string()).describe("1–3 specific wins"),
  concerns: z.array(z.string()).describe("0–3 specific concerns; empty if none"),
  changes: z.array(z.object({
    title: z.string().describe("Short, e.g. 'Add a core finisher to Strength A and B'"),
    detail: z.string().describe("Exactly what changes (exercises, sets/reps/time, days, calories, habits)"),
    why: z.string().describe("The evidence from his data"),
  })).describe("Concrete program changes you recommend; empty if the plan should stay as is"),
  thisWeekFocus: z.array(z.string()).describe("1–3 things to focus on this coming week, each under 14 words"),
});
export type ReviewWire = z.infer<typeof ReviewWire>;
export type CoachReview = ReviewWire & {
  id: string; kind: "week" | "block"; from: string; to: string; createdAt: string;
  status: "pending" | "applied" | "kept" ; appliedAt?: string; feedback?: string; nextStart?: string;
};

const curKey = (uid: string) => `coach-review:${uid}`;
const histKey = (uid: string) => `coach-reviews:${uid}`;
export const getCurrentReview = (uid: string) => db().get<CoachReview>(curKey(uid));
export const reviewHistory = async (uid: string) => (await db().get<CoachReview[]>(histKey(uid))) ?? [];
async function store(uid: string, r: CoachReview) {
  await db().set(curKey(uid), r);
  const h = (await reviewHistory(uid)).filter((x) => x.id !== r.id);
  await db().set(histKey(uid), [r, ...h].slice(0, 26));
}

const TRAINER = `You are his personal trainer, checking in. Act like a good one: look at the evidence, say plainly what's working and
what isn't, and adjust. The main goal is losing body fat (while keeping muscle and improving health markers); strength and
fitness serve that goal. Lack of progress is information, not failure — find the cause (missed sessions, sleep, evenings,
calories, too hard / too easy, pain) and fix that specifically. Don't change things just to change them: if the plan is
working, say so and keep it.
Programming standards you hold to:
- 2–4 resistance sessions a week built on big compound movements; hold or add load only when effort and recovery allow.
- A short core block (5–8 min) at the end of 2–3 strength days: anti-extension (dead bug, plank), anti-rotation (Pallof press),
  lateral (side plank) and loaded carries (farmer carry), with time/reps that progress.
- At least 150 min/week of moderate activity, plus a 10–15 min walk after dinner; Zone 2 cardio where it fits.
- A lighter (deload) week every 4th week, or sooner if recovery is poor.
- Nutrition: a modest deficit, protein ~0.7–1 g per lb of goal weight, fiber; if weight loss has stalled 2–3 weeks with good
  adherence, adjust calories by ~100–200 kcal or add activity — not both at once; if he's losing faster than ~1%/week with low
  energy, eat a bit more.
- Health flags come first (conditions, medications, limitations, warning symptoms).
Use only exercise ids from the library for any exercise you name.`;

/** Everything a trainer would look at for this period. */
async function gather(user: User, from: string, to: string) {
  const [profile, rec, bio, weights, summaries] = await Promise.all([getProfile(user.id), getProgram(user.id), getHealthBio(user.id), getWeights(user.id), listWorkouts(user.id)]);
  const days = Array.from({ length: Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 864e5) + 1 }, (_, i) => addDays(from, i));
  const p = rec?.program;
  const dow = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
  const done = summaries.filter((w) => w.date >= from && w.date <= to);
  const plannedDays = days.filter((d) => rec && d >= rec.startDate && p?.schedule.find((s) => s.dayOfWeek === dow(d))?.routineKey);
  const perDay = await Promise.all(days.map(async (d) => {
    const [food, evening, habits] = await Promise.all([getFoodLog(user.id, d), getEvening(user.id, d), getHabitLog(user.id, d)]);
    const sum = (k: "grams" | "calories") => food.reduce((a, e) => a + (Number(e[k]) || 0), 0);
    const slot = p?.schedule.find((s) => s.dayOfWeek === dow(d));
    return { date: d, planned: slot?.routineKey ? p!.routines.find((r) => r.key === slot.routineKey)?.name : slot?.note ?? "rest",
      done: done.filter((w) => w.date === d).map((w) => `${w.name} ${Math.round((Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 60000)}min`),
      food: food.length ? { calories: sum("calories"), protein: sum("grams") } : "not logged", evening: evening ?? "not logged", walkedAfterDinner: walkedOn(habits) };
  }));
  // Every lift in the program: the last 8 sessions, so stalls and trends show
  const ids = [...new Set(p?.routines.flatMap((r) => r.exercises.map((e) => e.exerciseId)) ?? [])];
  const lifts = await Promise.all(ids.map(async (id) => {
    const h = (await getExerciseStats(user.id, id)).history.slice(-8);
    return h.length ? { exerciseId: id, name: getExercise(id)?.name, sessions: h.map((x) => [x.date.slice(5), x.topWeight ? `${x.topWeight}lb` : "", x.reps ? `${x.reps}reps` : "", x.seconds ? `${x.seconds}s` : "", x.minutes ? `${x.minutes}min` : ""].filter(Boolean).join(" ")) }
      : { exerciseId: id, name: getExercise(id)?.name, sessions: "never logged" };
  }));
  const week = rec ? Math.floor(Math.max(0, (Date.parse(`${to}T12:00:00Z`) - Date.parse(`${rec.startDate}T12:00:00Z`)) / 864e5) / 7) + 1 : null;
  const prev = (await reviewHistory(user.id)).slice(0, 3).map((r) => ({ date: r.to, kind: r.kind, headline: r.headline, changes: r.changes.map((c) => c.title), status: r.status, focus: r.thisWeekFocus }));
  return {
    profile, rec, bio,
    data: {
      period: { from, to }, blockWeek: week, blockWeeks: p?.blockWeeks ?? null,
      goals: profile?.kind === "adult" ? { startWeightLb: startWeight(weights, profile.weightLb), targetWeightLb: profile.targetWeightLb, glucoseStatus: profile.glucoseStatus, a1c: profile.a1c } : null,
      weight: weightTrend(weights, profile, to),
      adherence: { plannedWorkoutDays: plannedDays.length, workoutDaysDone: new Set(done.map((w) => w.date)).size, days: perDay },
      lifts,
      checkIns: await recentCheckIns(user.id, to, days.length),
      currentProgram: p ? { title: p.title, nutrition: p.nutrition ? { calories: p.nutrition.calories, proteinG: p.nutrition.proteinG } : null, dailyHabits: p.dailyHabits,
        schedule: p.schedule.map((s) => `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][s.dayOfWeek]}: ${s.routineKey ? p.routines.find((r) => r.key === s.routineKey)?.name : s.note ?? "rest"}`),
        routines: p.routines.map((r) => ({ key: r.key, name: r.name, exercises: r.exercises.map((e) => `${e.exerciseId} ${e.sets}x${e.repsMin ? `${e.repsMin}${e.repsMax && e.repsMax !== e.repsMin ? `-${e.repsMax}` : ""}` : e.seconds ? `${e.seconds}s` : e.minutes ? `${e.minutes}min` : ""}${e.weightLb ? ` @${e.weightLb}` : ""}`) })) } : null,
      previousCheckIns: prev,
      profile: profile?.kind === "adult" ? { age: profile.age, sex: profile.sex, experience: profile.experience, equipment: profile.equipment, minutesPerSession: profile.minutes, daysPerWeek: profile.daysPerWeek, busyDays: profile.busyDays, limitations: profile.limitations, avoid: profile.avoid, notes: profile.notes } : null,
      health: bio ? { conditions: bio.conditions, medications: bio.medications.map((m) => `${m.name} ${m.dose} (${m.purpose})`), notes: bio.notes } : null,
    },
  };
}

/** Write a check-in for the period (weekly), or the end-of-block review. */
export async function writeReview(user: User, kind: "week" | "block", to: string): Promise<CoachReview> {
  const from = addDays(to, kind === "block" ? -27 : -6);
  const g = await gather(user, from, to);
  if (!coachProgresses(g.profile) || !g.rec) throw new Error("No adult program to review.");
  const ask_ = kind === "block"
    ? `His ${g.rec.program.blockWeeks}-week block ends ${to}. Review the whole block and recommend what the NEXT block should change (and keep).`
    : `Weekly check-in for ${from} to ${to}. Review the week and recommend changes only where the evidence calls for them.`;
  const r: ReviewWire = mockMode()
    ? { headline: "Steady week — keep going", summary: "Three of four sessions done and weight is trending down.", fatLoss: "Down 1 lb.", training: "Lifts holding.", recovery: "Sleep OK.",
        wins: ["3 workouts"], concerns: [], changes: [{ title: "Add a core finisher", detail: "Dead bug 2x8/side and side plank 2x30s at the end of Strength A and B.", why: "No direct core work yet." }], thisWeekFocus: ["Walk after dinner every night"] }
    : (await ask(ReviewWire, { system: `${coachSystem("parent")}\n\n${TRAINER}`, messages: [{ role: "user", content: `${ask_}\n\n${JSON.stringify(g.data, null, 1)}` }], effort: "medium", maxTokens: 8000 })).data;
  const review: CoachReview = { ...r, id: crypto.randomUUID().slice(0, 10), kind, from, to, createdAt: new Date().toISOString(), status: "pending",
    ...(kind === "block" ? { nextStart: addDays(to, 1) } : {}) };
  await store(user.id, review);
  return review;
}

/** He approved: the coach rewrites the program with those changes (or builds the next block). */
export async function applyReview(user: User, id: string, feedback: string, today: string): Promise<ProgramRecord> {
  const review = await getCurrentReview(user.id);
  if (!review || review.id !== id) throw new Error("That check-in is out of date — open the latest one.");
  const [profile, rec, bio] = await Promise.all([getProfile(user.id), getProgram(user.id), getHealthBio(user.id)]);
  if (!rec || !coachProgresses(profile)) throw new Error("No program to update.");
  const block = review.kind === "block";
  const start = block ? (review.nextStart && review.nextStart >= today ? review.nextStart : today) : rec.startDate;
  const g = await gather(user, review.from, review.to);
  const instructions = block
    ? `Build his NEXT ${4}-week block starting ${start}, applying the review below and his note. Set every starting weightLb from what he
actually lifted recently (the lifts data), not guesses. Week 4 is a lighter week. Include the core block on 2–3 strength days
with progressing times/reps. Update nutrition targets for his current weight and the review. Keep routines he does well with
(same keys) unless the review changes them.`
    : `Update his CURRENT program to apply the changes below and his note — and nothing else. Keep every routine key, exercise and
setting that isn't being changed exactly as it is; keep blockWeeks and weeks as they are.`;
  const content = `${instructions}

Changes approved:
${review.changes.map((c) => `- ${c.title}: ${c.detail}`).join("\n") || "- (none listed — keep the plan, refresh it for the new block)"}
${feedback.trim() ? `\nHis note: ${feedback.trim().slice(0, 800)}` : ""}

Use ONLY exercise ids from this library (id | name | kind | equipment):
${libraryForPrompt("parent")}

Target fields by kind: weight_reps → repsMin/repsMax + weightLb; reps → repsMin/repsMax; duration → seconds; cardio → minutes.
Rest days get routineKey ''. Exactly 7 schedule entries.

Current program (JSON):
${JSON.stringify(rec.program)}

His data:
${JSON.stringify(g.data, null, 1)}
${bio ? `\nHealth bio (private): ${JSON.stringify({ conditions: bio.conditions, medications: bio.medications, allergies: bio.allergies, dislikes: bio.dislikes, notes: bio.notes })}` : ""}`;
  let program: Program = mockMode()
    ? rec.program
    : cleanProgram(programFromWire((await ask(ProgramWire, { system: `${coachSystem("parent")}\n\n${TRAINER}`, messages: [{ role: "user", content }], effort: "high", maxTokens: 32000 })).data));
  if (!program.routines.length) throw new Error("The coach's new plan came back empty — try again.");
  if (!block) program = { ...program, blockWeeks: rec.program.blockWeeks, weeks: rec.program.weeks };
  // archive the old program, then switch
  const archive = (await db().get<ProgramRecord[]>(`program-history:${user.id}`)) ?? [];
  await db().set(`program-history:${user.id}`, [rec, ...archive].slice(0, 12));
  const next: ProgramRecord = { program, startDate: start, createdAt: new Date().toISOString() };
  await saveProgram(user.id, next);
  // targets set for routines that changed no longer apply
  const changed = rec.program.routines.filter((r) => JSON.stringify(r.exercises) !== JSON.stringify(program.routines.find((x) => x.key === r.key)?.exercises)).map((r) => r.key);
  await clearSessionPlans(user.id, block ? rec.program.routines.map((r) => r.key) : changed);
  await store(user.id, { ...review, status: "applied", appliedAt: new Date().toISOString(), feedback: feedback.trim() || undefined });
  return next;
}

export async function keepPlan(user: User, id: string) {
  const r = await getCurrentReview(user.id);
  if (r && r.id === id) await store(user.id, { ...r, status: "kept" });
}

/** Which check-in is due now, if any: weekly from Sunday afternoon (or Mon/Tue if missed); the block review in the block's last week. */
export async function reviewDue(user: User, localDate: string, minutes: number): Promise<{ kind: "week" | "block"; to: string } | null> {
  const [profile, rec] = await Promise.all([getProfile(user.id), getProgram(user.id)]);
  if (!coachProgresses(profile) || !rec) return null;
  const dowNow = new Date(`${localDate}T12:00:00Z`).getUTCDay();
  const to = dowNow === 0 ? localDate : addDays(mondayOf(localDate), -1); // the Sunday that ends the week being reviewed
  if (dowNow === 0 && minutes < 16 * 60) return null;
  if (![0, 1, 2].includes(dowNow)) return null;
  if (to < addDays(rec.startDate, 5)) return null; // not even a week in yet
  const last = await getCurrentReview(user.id);
  if (last && last.to >= to) return null;
  const week = Math.floor((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${rec.startDate}T12:00:00Z`)) / 864e5 / 7) + 1;
  return { kind: week >= rec.program.blockWeeks ? "block" : "week", to };
}
