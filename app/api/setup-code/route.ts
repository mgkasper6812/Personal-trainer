import { requireUser } from "@/lib/auth";
import { generateProgram } from "@/lib/coach";
import { getHealthBio, getProfile, getProgram, saveProfile, saveProgram } from "@/lib/data";
import { isDate, mondayOf } from "@/lib/dates";
import { bad, body, handle, ok } from "@/lib/http";
import { METRIC_BY_KEY, type MetricKey } from "@/lib/numbers";
import { getGoals, saveGoals } from "@/lib/numbers-data";
import { applyTrainer, getSchedule, getTrainerPlan, practicePair, saveSchedule } from "@/lib/practice-data";
import { cleanBlocks } from "@/lib/schedule";
import { decodeSetup, mergeProfile } from "@/lib/setup-code";
import type { AthleteProfile } from "@/lib/types";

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
    ...(p.usualWeek ? ["Sets her usual week (school, work, trainer)"] : []),
    ...(p.buildProgram || !(await getProgram(target.id)) ? [target.role === "athlete" ? "Builds her training program (keeps the trainer's routines)" : "Builds the training program"] : []),
  ];
  if (!b.apply) return ok({ summary });

  await saveProfile(target.id, profile);
  if (goals.length) await saveGoals(target.id, { ...(await getGoals(target.id)), ...Object.fromEntries(goals) });
  if (Array.isArray(p.usualWeek) && p.usualWeek.length === 7) {
    const sched = await getSchedule(target.id);
    await saveSchedule(target.id, { ...sched, usual: p.usualWeek.map((d) => cleanBlocks(d)) });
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
