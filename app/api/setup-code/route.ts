import { getSpencer, resumeAt, saveSpencer } from "@/lib/spencer-data";
import { requireUser } from "@/lib/auth";
import { generateProgram } from "@/lib/coach";
import { getHealthBio, getProfile, getProgram, listWorkouts, saveProfile, saveProgram } from "@/lib/data";
import { isDate, mondayOf } from "@/lib/dates";
import { bad, body, handle, ok } from "@/lib/http";
import { METRIC_BY_KEY, testExercises, type MetricKey } from "@/lib/numbers";
import { saveWorkout } from "@/lib/workout-save";
import { getGoals, saveGoals } from "@/lib/numbers-data";
import { applyTrainer, getSchedule, getTrainerPlan, practicePair, saveSchedule } from "@/lib/practice-data";
import { cleanBlocks } from "@/lib/schedule";
import { db } from "@/lib/db";
import { decodeSetup, mergeProfile } from "@/lib/setup-code";
import type { AthleteProfile, Workout } from "@/lib/types";

export const maxDuration = 300;

// A parent pastes a setup code (made in chat with Claude) — replaces the old in-app onboarding.
export const POST = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  if (me.role !== "parent") return bad("Ask Dad to apply setup codes.", 403);
  const b = await body<{ code: string; apply: boolean; today: string }>(req);
  let p;
  try { p = decodeSetup(String(b.code ?? "")); } catch (e) { return bad((e as Error).message); }
  const { athlete } = await practicePair(me);
  const target = p.for === "parent" ? me : athlete;
  if (!target) return bad("Add Maicie's account in Family first, then apply this code.", 404);
  const existing = await getProfile(target.id);
  const profile = mergeProfile(existing, p);
  const goals = Object.entries(p.goals ?? {}).filter(([k, v]) => METRIC_BY_KEY.has(k as MetricKey) && typeof v === "number" && v > 0) as [MetricKey, number][];
  const summary = [
    `For ${target.name}${existing ? " — updates the current setup" : " — first setup"}`,
    ...(profile.kind === "athlete" ? athleteLines(profile) : [`${profile.goals.join(", ")} · ${profile.daysPerWeek} days/week`]),
    ...(goals.length ? [`Goals: ${goals.map(([k, v]) => `${METRIC_BY_KEY.get(k)!.short} ${v}`).join(", ")}`] : []),
    ...(p.tests ?? []).filter((t) => isDate(t.date)).map((t) => `Logs ${t.name} (${t.date}): ${Object.entries(t.values).map(([k, v]) => `${METRIC_BY_KEY.get(k as MetricKey)?.short ?? k} ${v}`).join(", ")}`),
    ...(p.spencerPlan?.days?.length ? [`Spencer's sessions only on ${p.spencerPlan.days.map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ")} — the other days are rest`] : []),
    ...(p.spencerPlan?.resume ? [`Picks Spencer's plan up at ${p.spencerPlan.resume.next.toUpperCase()} on ${p.spencerPlan.resume.date}${p.spencerPlan.resume.gym ? ` (${p.spencerPlan.resume.gym.key.toUpperCase()} done ${p.spencerPlan.resume.gym.date})` : ""}${p.spencerPlan.resume.caughtUp ? "; everything before it counts as done" : ""}; keeps everything she's logged`] : []),
    ...(p.spencerPlan && !p.spencerPlan.resume && (p.spencerPlan.covered || p.spencerPlan.moves) ? [`Lines up Spencer's plan: ${[...Object.entries(p.spencerPlan.covered ?? {}).map(([k, c]) => `${k.toUpperCase()} ${c.how === "gym" ? `done with Spencer ${c.date}` : "skipped"}`), ...Object.entries(p.spencerPlan.moves ?? {}).map(([k, d]) => `${k.toUpperCase()} on ${d}`)].join(", ")}, then in order`] : []),
    ...(p.clearRoutines ? ["Removes the app's placeholder routines and the old weekday copies of the trainer's sheet (logged workouts stay)"] : []),
    ...(p.usualWeek ? [`Sets the usual week's ${[...new Set(p.usualWeek.flat().map((x) => x.kind))].join(" & ")} times (keeps anything else already there)`] : []),
    ...(p.buildProgram || !(await getProgram(target.id)) ? [target.role === "athlete" ? "Builds her training program (keeps the trainer's routines)" : "Builds the training program"] : []),
  ];
  if (!b.apply) return ok({ summary });

  await saveProfile(target.id, profile);
  if (goals.length) await saveGoals(target.id, { ...(await getGoals(target.id)), ...Object.fromEntries(goals) });
  if (Array.isArray(p.usualWeek) && p.usualWeek.length === 7) {
    // Replace only the kinds of blocks the code sets (e.g. school); keep work shifts, gym times etc. already entered.
    const sched = await getSchedule(target.id);
    const incoming = p.usualWeek.map((d) => cleanBlocks(d));
    const kinds = new Set(incoming.flat().map((x) => x.kind));
    const usual = incoming.map((d, i) => [...(sched.usual[i] ?? []).filter((x) => !kinds.has(x.kind)), ...d].sort((a, c) => a.start.localeCompare(c.start)));
    await saveSchedule(target.id, { ...sched, usual });
  }
  if (p.spencerPlan) {
    const rec = await getSpencer(target.id);
    if (rec) {
      const sp = p.spencerPlan, K = /^w\dd\d$/, D = /^\d{4}-\d{2}-\d{2}$/;
      const covered = Object.fromEntries(Object.entries(sp.covered ?? {}).filter(([k, c]) => K.test(k) && c.how === "gym" && (c.date == null || D.test(c.date))));
      const moves = Object.fromEntries(Object.entries(sp.moves ?? {}).filter(([k, d]) => K.test(k) && D.test(d)));
      const days = Array.isArray(sp.days) ? [...new Set(sp.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : null;
      const r = sp.resume;
      if (r && K.test(r.next) && D.test(r.date)) {
        // resume keeps what's already logged and done with Spencer; it only re-points the plan from `next`
        const gym = r.gym && K.test(r.gym.key) && D.test(r.gym.date) ? r.gym : null;
        try { await saveSpencer(target.id, { ...resumeAt(rec, r.next, r.date, gym, !!r.caughtUp), ...(days ? { days } : {}) }); } catch (e) { return bad((e as Error).message); }
      } else if (!sp.covered && !sp.moves && !sp.order) {
        await saveSpencer(target.id, { ...rec, ...(sp.startDate && D.test(sp.startDate) ? { startDate: sp.startDate } : {}), ...(days ? { days } : {}) }); // just the days: leave the plan's place alone
      } else {
        await saveSpencer(target.id, { ...rec, covered, moves, order: (sp.order ?? []).filter((k) => K.test(k)), ...(sp.startDate && D.test(sp.startDate) ? { startDate: sp.startDate } : {}), ...(days ? { days } : {}) });
      }
    }
  }
  if (p.clearRoutines) {
    const rec = await getProgram(target.id);
    if (rec) await saveProgram(target.id, { ...rec, program: { ...rec.program, routines: [], schedule: Array.from({ length: 7 }, (_, d) => ({ dayOfWeek: d, routineKey: null, note: null })) } });
    await db().del(`trainer:${target.id}`);
  }
  // Past test results, once each (skips any already logged with the same name and date)
  const have = await listWorkouts(target.id);
  for (const t of p.tests ?? []) {
    const name = String(t.name ?? "Testing").slice(0, 60);
    if (!isDate(t.date) || have.some((w) => w.date === t.date && w.name === name)) continue;
    const exercises = testExercises(t.values ?? {});
    if (!exercises.length) continue;
    const at = `${t.date}T12:00:00.000Z`;
    await saveWorkout(target.id, { date: t.date, name, routineKey: null, startedAt: at, endedAt: at, notes: String(t.note ?? "").slice(0, 500), exercises } as unknown as Workout);
  }
  const today = isDate(b.today) ? b.today : new Date().toISOString().slice(0, 10);
  if (p.buildProgram || !(await getProgram(target.id))) {
    const startDate = mondayOf(today);
    const program = await generateProgram(target.role, target.name, profile, startDate, target.role === "parent" ? await getHealthBio(target.id) : null);
    let record = { program, startDate, createdAt: new Date().toISOString() };
    const trainer = target.role === "athlete" ? await getTrainerPlan(target.id) : null;
    if (trainer) record = applyTrainer(record, trainer, today);
    await saveProgram(target.id, record);
  }
  return ok({ summary, applied: true, name: target.name });
});

function athleteLines(a: AthleteProfile) {
  const r = a.recruiting ?? {};
  return [
    `${a.position}${a.secondary.length ? ` (also ${a.secondary.join(", ")})` : ""} · Class of ${a.gradYear} · B ${a.bats} / T ${a.throws}`,
    a.priorities.length ? `Priorities: ${a.priorities.join(" › ")}` : "",
    r.heightIn || r.gpa || r.travelTeam || r.hsTeam ? `Recruiting: ${[r.heightIn && `${Math.floor(r.heightIn / 12)}′${r.heightIn % 12}″`, r.gpa && `GPA ${r.gpa}`, r.hsTeam, r.travelTeam].filter(Boolean).join(" · ")}` : "",
    a.targetLevel ? `Target level: ${a.targetLevel === "open" ? "open" : a.targetLevel}` : "",
    a.seasons?.length ? `Seasons: ${a.seasons.map((s) => `${s.name} ${s.start.slice(5)}→${s.end.slice(5)}`).join(", ")}` : "",
    a.arm ? `Arm: ${a.arm.status === "good" ? "feels good" : a.arm.status === "sore_after" ? "sore after big days" : "lingering soreness"}, throwing ${a.arm.throwing === "ramping" ? "— ramping up" : a.arm.throwing === "some" ? "1–2 days/week" : "3+ days/week"}` : "",
    a.contacts?.length ? `Coaches: ${a.contacts.map((c) => `${c.name} (${c.role})`).join(", ")}` : "",
    a.events.length ? `Events: ${a.events.map((e) => `${e.name} ${e.date.slice(5)}`).join(", ")}` : "",
  ].filter(Boolean);
}
