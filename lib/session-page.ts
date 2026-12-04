// One page per workout: a gym day with Spencer, a Spencer home session, or a practice with Dad.
// Everything about it lives there: the plan, the logged sets, videos, notes and the rating.
import { getClips } from "./clips-data";
import type { Clip } from "./clips";
import { getWorkout, listWorkouts } from "./data";
import { addDays, mondayOf } from "./dates";
import { db } from "./db";
import { getSchedule, getSessions } from "./practice-data";
import { blocksOn, LOCATION_LABEL, sessionTitle, type Session } from "./schedule";
import { getSpencer, progress, routineKeyFor, sessionPlan, weekSlots, type SessionPlan } from "./spencer-data";
import type { Workout } from "./types";

export type GymLog = {
  date: string; worked: string[]; note: string; feel: number | null;
  lifts: { name: string; weight: number | null; reps: number | null }[];
  dadNote: string; at: string;
};
const gymKey = (aid: string, date: string) => `gymlog:${aid}:${date}`;
export const getGymLog = (aid: string, date: string) => db().get<GymLog>(gymKey(aid, date));
export const saveGymLog = (aid: string, g: GymLog) => db().set(gymKey(aid, g.date), g);
export const GYM_WORKED = ["Squat", "Bench", "Deadlift / hinge", "Olympic lifts", "Jumps / plyos", "Speed", "Upper body", "Arm care", "Core", "Mobility", "Conditioning"];

export type PageType = "gym" | "sp" | "practice";
export type WorkoutPageData = {
  type: PageType; ref: string; title: string; when: string; where: string | null; date: string | null;
  status: "planned" | "done" | "skipped";
  sessionKey: string; // what clips recorded here are tagged with
  spPlan: SessionPlan | null; moved: boolean;
  practice: Session | null;
  workout: Workout | null;
  gym: GymLog | null;
  clips: Clip[];
  sheet: string | null; // Spencer's sheet sync status
};

const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const fmtT = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`; };

export async function workoutPage(aid: string, type: PageType, ref: string, today: string): Promise<WorkoutPageData | null> {
  const all = await getClips(aid);
  if (type === "gym") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ref)) return null;
    const b = blocksOn(await getSchedule(aid), ref).blocks.find((x) => x.kind === "trainer");
    const sessionKey = `gym:${ref}`;
    const gym = await getGymLog(aid, ref);
    const clips = all.filter((c) => c.sessionId === sessionKey);
    return {
      type, ref, title: b?.label || "Gym with Spencer", when: `${fmtDate(ref)}${b ? ` · ${fmtT(b.start)}–${fmtT(b.end)}` : ""}`, where: null, date: ref,
      status: gym || clips.length || ref < today ? "done" : "planned", sessionKey, spPlan: null, moved: false, practice: null, workout: null, gym, clips, sheet: null,
    };
  }
  if (type === "sp") {
    const rec = await getSpencer(aid);
    const m = ref.match(/^w(\d)d(\d)$/);
    if (!rec || !m) return null;
    const week = Number(m[1]), day = Number(m[2]);
    const plan = await sessionPlan(aid, rec, week, day);
    if (!plan) return null;
    const wid = rec.done[ref];
    const workout = wid ? await getWorkout(aid, wid) : null;
    let date = workout?.date ?? null;
    if (!date) for (let mo = mondayOf(today), i = 0; i < 6 && !date; mo = addDays(mo, 7), i++) date = (await weekSlots(aid, rec, mo, today)).find((x) => x.key === ref)?.date ?? null;
    const sessionKey = routineKeyFor(rec, week, day);
    return {
      type, ref, title: `Spencer · Week ${week} Day ${day}`, when: date ? `${fmtDate(date)}${workout ? "" : " · pencilled in"}` : "Not scheduled yet", where: plan.title, date,
      status: workout ? "done" : "planned", sessionKey, spPlan: plan, moved: !!rec.moves?.[ref], practice: null, workout,
      gym: null, clips: all.filter((c) => c.sessionId === sessionKey || (wid && c.workoutId === wid)), sheet: workout ? rec.sync?.msg ?? null : null,
    };
  }
  // practice with Dad: ref = "<date>.<id>"
  const [date, id] = ref.split(".");
  if (!date || !id) return null;
  const s = (await getSessions(aid, mondayOf(date))).find((x) => x.id === id);
  if (!s) return null;
  let workout = s.workoutId ? await getWorkout(aid, s.workoutId) : null;
  if (!workout && s.status === "done") {
    const w = (await listWorkouts(aid)).find((x) => x.date === s.date && x.routineKey === `practice-${s.id}`);
    workout = w ? await getWorkout(aid, w.id) : null;
  }
  const end = (() => { const [h, mm] = s.start.split(":").map(Number); const t = h * 60 + mm + s.minutes; return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; })();
  return {
    type, ref, title: `Practice with Dad · ${sessionTitle(s)}`, when: `${fmtDate(s.date)} · ${fmtT(s.start)}–${fmtT(end)}`, where: LOCATION_LABEL[s.location], date: s.date,
    status: s.status, sessionKey: s.id, spPlan: null, moved: false, practice: s, workout, gym: null,
    clips: all.filter((c) => c.sessionId === s.id || (workout && c.workoutId === workout.id)), sheet: null,
  };
}

export const pageHref = (type: PageType, ref: string) => `/w/${type}/${ref}`;
export type PastItem = { href: string; date: string; title: string; sub: string; type: PageType | "other" };
/** Everything she's done, newest first: Spencer sessions, gym days, practices, and any other logged workout. */
export async function pastWorkouts(aid: string, today: string, limit = 40): Promise<PastItem[]> {
  const out: PastItem[] = [];
  const rec = await getSpencer(aid);
  const summaries = (await listWorkouts(aid)).filter((w) => w.date <= today).slice(0, 60);
  const spDone = new Map(Object.entries(rec?.done ?? {}).map(([k, id]) => [id, k]));
  for (const w of summaries) {
    const k = spDone.get(w.id);
    if (k) { out.push({ href: pageHref("sp", k), date: w.date, title: w.name.replace(/ — .*/, ""), sub: `${w.sets} sets${w.volume ? ` · ${w.volume.toLocaleString()} lb` : ""}`, type: "sp" }); continue; }
    if (w.routineKey?.startsWith("practice-")) continue; // listed from the practice itself below
    out.push({ href: `/history/${w.id}`, date: w.date, title: w.name, sub: `${w.sets} sets${w.volume ? ` · ${w.volume.toLocaleString()} lb` : ""}`, type: "other" });
  }
  const sched = await getSchedule(aid);
  const clipDays = new Set((await getClips(aid)).filter((c) => c.sessionId?.startsWith("gym:")).map((c) => c.sessionId!.slice(4)));
  for (let d = addDays(today, -56); d <= today; d = addDays(d, 1)) {
    const b = blocksOn(sched, d).blocks.find((x) => x.kind === "trainer");
    if (b && d < today) {
      const g = await getGymLog(aid, d);
      // the gym block is on her usual week, so only show days she actually logged something, or the last week's
      if (!g && !clipDays.has(d) && d < addDays(today, -7)) continue;
      out.push({ href: pageHref("gym", d), date: d, title: b.label || "Gym with Spencer", sub: g ? [g.worked.slice(0, 3).join(", "), g.feel ? `felt ${g.feel}/5` : ""].filter(Boolean).join(" · ") || "Notes added" : "Add notes or videos", type: "gym" });
    }
  }
  for (let m = mondayOf(addDays(today, -56)); m <= today; m = addDays(m, 7)) {
    for (const s of await getSessions(aid, m)) {
      if (s.date >= today || s.status === "skipped") continue;
      out.push({ href: pageHref("practice", `${s.date}.${s.id}`), date: s.date, title: `Practice with Dad · ${sessionTitle(s)}`, sub: s.status === "done" ? `Done${s.recap?.rating ? ` · ${["", "Rough", "Meh", "Solid", "Good", "Great"][s.recap.rating]}` : ""}` : "Not marked done", type: "practice" });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

export { progress };
