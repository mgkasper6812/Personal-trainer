import { actsAsParent, requireUser } from "@/lib/auth";
import { draftPracticePlan } from "@/lib/coach";
import { addCustomExercises } from "@/lib/custom-exercises";
import { getProfile, getProgram, getWorkout, listWorkouts } from "@/lib/data";
import { addDays, isDate, mondayOf } from "@/lib/dates";
import { EXERCISE_BY_ID, EXERCISES, getExercise } from "@/lib/exercises";
import { bad, body, handle, ok } from "@/lib/http";
import { getPracticeSettings, getSchedule, getSessions, getTemplates, getTrainerPlan, practicePair, savePracticeSettings, saveSessions, saveTemplates } from "@/lib/practice-data";
import {
  blocksOn, BLOCK_LABEL, DAY_SHORT, DEFAULT_PRACTICE, DOW, fmtRange, fromMin, isTime, LOCATION_LABEL, LOCATIONS, sessionTitle, suggestSlots, sunsetMin,
  type Location, type PracticeSettings, type Recap, type Session,
} from "@/lib/schedule";
import type { Routine } from "@/lib/schemas";
import { radarFor } from "@/lib/radar";
import { getSpencer, progress as spProgress, startOf, weekSlots } from "@/lib/spencer-data";

export const maxDuration = 120;

const SKILL_TAGS = ["hitting", "fielding", "throwing", "speed", "mobility"];
const EQUIPMENT: Record<Location, string> = {
  home: "net, tee, bats (incl. weighted/light), balls, bands, med ball, short throws only — no long toss",
  cage: "batting cage, pitching machine, tee, net, bats, balls, bands; room for catch play and moderate throws",
  field: "full field: tee, bats, balls, gloves, bases, room for long toss and fly balls",
  gym: "open floor: ground balls, short hops, footwork ladder, agility, med ball; no live hitting",
};

async function ctx(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return { err: me };
  const { athlete, parent } = await practicePair(me, new URL(req.url).searchParams.get("athlete"));
  if (!athlete) return { err: bad("Add Maicie to the family first.", 404) };
  if (me.role !== "parent" && me.id !== athlete.id) return { err: bad("Not allowed", 403) };
  return { me, athlete, parent };
}

async function weekView(athleteId: string, parentId: string | null, monday: string, today: string) {
  const [aSched, pSched, rec, settings, sessions, trainer] = await Promise.all([
    getSchedule(athleteId), parentId ? getSchedule(parentId) : null, getProgram(athleteId), getPracticeSettings(athleteId), getSessions(athleteId, monday), getTrainerPlan(athleteId),
  ]);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const p = rec?.program;
  // Spencer's block replaces the old weekday trainer routines
  const sp = await getSpencer(athleteId);
  const slots = sp ? await weekSlots(athleteId, sp, monday, today) : [];
  const homeWorkout = (d: string) => {
    const sl = slots.find((x) => x.date === d);
    if (sl) return `Spencer Day ${sl.day}`;
    if (rec && d < rec.startDate) return null;
    const s = p?.schedule.find((x) => x.dayOfWeek === DOW(d));
    if (sp) return null; // Spencer's block replaces the app's weekday routines
    return s?.routineKey ? p!.routines.find((r) => r.key === s.routineKey)?.name ?? null : null;
  };
  const days = dates.map((date) => {
    const a = blocksOn(aSched, date); const pa = blocksOn(pSched, date);
    const s = p?.schedule.find((x) => x.dayOfWeek === DOW(date));
    const spencer = slots.filter((x) => x.date === date);
    return { date, athlete: a.blocks, athleteChanged: a.changed, parent: pa.blocks, parentChanged: pa.changed, homeWorkout: spencer.length ? null : homeWorkout(date),
      homeWorkoutKey: s?.routineKey ?? null, trainerRoutine: !!s?.routineKey?.startsWith("t-"), sunset: fromMin(sunsetMin(date)), spencer };
  });
  const picked = sessions.filter((s) => s.status !== "skipped");
  const suggestions = suggestSlots({ dates, today, settings, picked, homeWorkout,
    athlete: (d) => blocksOn(aSched, d).blocks, parent: (d) => blocksOn(pSched, d).blocks }).slice(0, 5);
  return { days, settings, sessions, suggestions, hasSchedule: aSched.usual.some((d) => d.length) || Object.keys(aSched.overrides).length > 0,
    parentHasSchedule: !!pSched && (pSched.usual.some((d) => d.length) || Object.keys(pSched.overrides).length > 0),
    spencer: sp ? { title: sp.block.title, done: spProgress(sp).done, total: spProgress(sp).total, next: spProgress(sp).next, startDate: startOf(sp) } : null,
    trainer: sp ? null : trainer ? { title: trainer.title, notes: trainer.notes, importedAt: trainer.importedAt, sheetUrl: trainer.sheetUrl,
      days: trainer.days.map((d) => ({ dow: d.dayOfWeek, name: trainer.routines.find((r) => r.key === d.routineKey)?.name ?? "" })) } : null };
}

export const GET = handle(async (req) => {
  const c = await ctx(req);
  if (c.err) return c.err;
  const q = new URL(req.url).searchParams;
  const today = isDate(q.get("today")) ? q.get("today")! : new Date().toISOString().slice(0, 10);
  const monday = mondayOf(isDate(q.get("week")) ? q.get("week")! : today);
  return ok({
    me: { id: c.me.id, role: c.me.role }, viewing: !!c.me.viewedBy,
    athlete: { id: c.athlete.id, name: c.athlete.name },
    parent: c.parent ? { id: c.parent.id, name: c.parent.name } : null,
    monday,
    ...(await weekView(c.athlete.id, c.parent?.id ?? null, monday, today)),
  });
});

const cleanLoc = (l: unknown): Location => (LOCATIONS.includes(l as Location) ? (l as Location) : "home");
function cleanPlan(r: unknown): Routine | null {
  if (!r || typeof r !== "object") return null;
  const x = r as Routine;
  const exercises = (Array.isArray(x.exercises) ? x.exercises : []).filter((e) => EXERCISE_BY_ID.has(e.exerciseId)).slice(0, 30);
  return { key: "practice", name: String(x.name ?? "Practice").slice(0, 60) || "Practice", purpose: String(x.purpose ?? "").slice(0, 160),
    estMinutes: Math.max(10, Math.min(240, Number(x.estMinutes) || 60)), exercises };
}

export const POST = handle(async (req) => {
  const c = await ctx(req);
  if (c.err) return c.err;
  const { athlete } = c;
  const b = await body<{ action: string; id: string; date: string; start: string; minutes: number; location: Location; focus: string[]; plan: Routine | null;
    notes: string; status: Session["status"]; recap: Partial<Recap>; settings: Partial<PracticeSettings>; drill: { name: string; kind: string; category: string; cue: string; equipment: string[] }; today: string; newDate: string }>(req);
  // Dad plans and edits any practice. She can add her own (and edit or remove those); Dad's are read-only for her
  // apart from starting, recording and rating them.
  const me = c.me!;
  const dad = actsAsParent(me);
  const by = dad ? (me.viewedBy ?? me.id) : me.id;
  if (!dad && !["update", "remove", "pick", "drill", "draft"].includes(String(b.action))) return bad("Ask Dad to change this.", 403);

  if (b.action === "settings") {
    const cur = await getPracticeSettings(athlete.id);
    const s = b.settings ?? {};
    const win = (w: unknown, d: [string, string]): [string, string] => (Array.isArray(w) && isTime(w[0]) && isTime(w[1]) && w[1] > w[0] ? [w[0], w[1]] : d);
    const next: PracticeSettings = {
      perWeek: Math.max(1, Math.min(5, Number(s.perWeek ?? cur.perWeek) || 2)),
      minutes: Math.max(20, Math.min(180, Number(s.minutes ?? cur.minutes) || 60)),
      locations: Array.isArray(s.locations) ? s.locations.filter((l): l is Location => LOCATIONS.includes(l)) : cur.locations,
      weekday: win(s.weekday, cur.weekday ?? DEFAULT_PRACTICE.weekday),
      weekend: win(s.weekend, cur.weekend ?? DEFAULT_PRACTICE.weekend),
    };
    if (!next.locations.length) next.locations = ["home"];
    await savePracticeSettings(athlete.id, next);
    return ok({ settings: next });
  }

  // Add a drill to the family drill library.
  if (b.action === "drill") {
    const d = b.drill;
    if (!d?.name?.trim()) return bad("Give the drill a name.");
    const cat = SKILL_TAGS.includes(String(d.category)) ? String(d.category) : "hitting";
    const kind = ["swings", "throws", "reps", "duration", "sprint"].includes(d.kind) ? d.kind : cat === "hitting" ? "swings" : cat === "throwing" ? "throws" : "reps";
    const [id] = await addCustomExercises([{ name: d.name, kind, cue: d.cue, equipment: d.equipment, tags: [cat, "drill"],
      regions: cat === "throwing" ? ["shoulder", "elbow"] : cat === "hitting" ? ["back", "wrist"] : ["knee", "ankle"] }]);
    return ok({ exercise: getExercise(id) });
  }

  if (!isDate(b.date)) return bad("Missing date");
  const monday = mondayOf(b.date);
  const list = await getSessions(athlete.id, monday);

  if (b.action === "pick") {
    if (!isTime(b.start)) return bad("Pick a time");
    const settings = await getPracticeSettings(athlete.id);
    const s: Session = { id: crypto.randomUUID().slice(0, 8), date: b.date, start: b.start, minutes: Math.max(20, Math.min(180, Number(b.minutes) || settings.minutes)),
      location: cleanLoc(b.location), focus: (b.focus ?? []).map(String).slice(0, 4), plan: b.plan ? cleanPlan(b.plan) : null, planBy: b.plan ? "dad" : null,
      notes: typeof b.notes === "string" ? b.notes.slice(0, 500) : "", status: "planned", createdBy: by };
    await saveSessions(athlete.id, monday, [...list, s]);
    return ok({ session: s });
  }

  const i = list.findIndex((s) => s.id === b.id);
  if (i < 0) return bad("That session is gone", 404);
  let s = list[i];
  const canEdit = dad || s.createdBy === me.id;
  if (!canEdit) {
    if (b.action !== "update") return bad("Dad planned this one — ask him to change it.", 403);
    for (const k of ["start", "minutes", "location", "focus", "plan", "notes", "status", "newDate"] as const) delete (b as Record<string, unknown>)[k];
  }
  // A repeating saved practice: once an occurrence is removed or moved off its day, don't make it again.
  const skipOcc = async () => {
    if (!s.templateId || !s.occ) return;
    const ts = await getTemplates(athlete.id);
    const t = ts.find((x) => x.id === s.templateId);
    if (t && !t.skip.includes(s.occ)) { t.skip = [...t.skip, s.occ].slice(-200); await saveTemplates(athlete.id, ts); }
  };

  if (b.action === "remove") {
    await skipOcc();
    await saveSessions(athlete.id, monday, list.filter((x) => x.id !== b.id));
    return ok({ removed: true });
  }

  if (b.action === "draft") {
    const [profile, sched, rec, workouts] = await Promise.all([getProfile(athlete.id), getSchedule(athlete.id), getProgram(athlete.id), listWorkouts(athlete.id)]);
    const focus = b.focus ? b.focus.map(String).slice(0, 4) : s.focus;
    const week = Array.from({ length: 7 }, (_, k) => addDays(monday, k)).map((d) => {
      const bl = blocksOn(sched, d).blocks.map((x) => `${x.label || BLOCK_LABEL[x.kind]} ${fmtRange(x)}`);
      const slot = rec?.program.schedule.find((x) => x.dayOfWeek === DOW(d));
      const hw = slot?.routineKey ? rec!.program.routines.find((r) => r.key === slot.routineKey)?.name : null;
      const ss = list.filter((x) => x.date === d).map((x) => `practice: ${sessionTitle(x)}`);
      return `${DAY_SHORT[DOW(d)]} ${d}${d === s.date ? " (THIS SESSION)" : ""}: ${[...bl, hw ? `home workout ${hw}` : "", ...ss].filter(Boolean).join(", ") || "free"}`;
    });
    const since = addDays(s.date, -7);
    const recent = await Promise.all(workouts.filter((w) => w.date >= since && w.date <= s.date).slice(0, 8).map((w) => getWorkout(athlete.id, w.id)));
    const recentThrowing = recent.flatMap((w) => (w ? w.exercises.filter((e) => getExercise(e.exerciseId)?.kind === "throws")
      .map((e) => `${w.date} ${getExercise(e.exerciseId)?.name}: ${e.sets.reduce((a, x) => a + (x.count ?? 0), 0)} throws`) : []));
    const drills = EXERCISES.filter((e) => e.tags.some((t) => SKILL_TAGS.includes(t)) || ["dynamic_warmup", "band_arm_care"].includes(e.id))
      .map((e) => `${e.id} | ${e.name} | ${e.kind}`).join("\n");
    const plan = await draftPracticePlan({ profile, minutes: s.minutes, location: LOCATION_LABEL[s.location], equipment: EQUIPMENT[s.location], focus, week, recentThrowing, drills });
    const drafted = cleanPlan(plan);
    // They have a Pocket Radar Coach: measure exit velo and throw velo on the drills that suit it.
    if (drafted) drafted.exercises = drafted.exercises.map((e) => ({ ...e, radar: radarFor(e.exerciseId) }));
    s = { ...s, focus, plan: drafted, planBy: "coach" };
  }

  if (b.action === "update") {
    s = {
      ...s,
      ...(isTime(b.start) ? { start: b.start } : {}),
      ...(b.minutes ? { minutes: Math.max(20, Math.min(180, Number(b.minutes))) } : {}),
      ...(b.location ? { location: cleanLoc(b.location) } : {}),
      ...(Array.isArray(b.focus) ? { focus: b.focus.map(String).slice(0, 4) } : {}),
      ...(b.plan !== undefined ? { plan: cleanPlan(b.plan), planBy: b.plan ? "dad" as const : null } : {}),
      ...(typeof b.notes === "string" ? { notes: b.notes.slice(0, 500) } : {}),
      ...(b.status && ["planned", "done", "skipped"].includes(b.status) ? { status: b.status } : {}),
    };
    // Recap: Maicie rates it and taps what clicked; Dad adds one note. Saving a recap marks the session done.
    if (b.recap && typeof b.recap === "object") {
      const prev: Recap = s.recap ?? { rating: null, clicked: [], note: "", dadNote: "", at: "" };
      const r = b.recap;
      const mine = c.me.id === athlete.id && !c.me.viewedBy;
      s = { ...s, status: s.status === "skipped" ? "skipped" : "done", recap: {
        rating: mine && r.rating !== undefined ? (Number(r.rating) >= 1 && Number(r.rating) <= 5 ? Math.round(Number(r.rating)) : null) : prev.rating,
        clicked: mine && Array.isArray(r.clicked) ? r.clicked.map((x) => String(x).slice(0, 40)).slice(0, 8) : prev.clicked,
        note: mine && typeof r.note === "string" ? r.note.slice(0, 300) : prev.note,
        dadNote: !mine && typeof r.dadNote === "string" ? r.dadNote.slice(0, 300) : prev.dadNote,
        at: new Date().toISOString(),
      } };
    }
  }
  // Move to another day (possibly another week)
  if (b.action === "update" && isDate(b.newDate) && b.newDate !== s.date) {
    if (s.status === "done") return bad("It's already done — log it on the day you did it.");
    const nd = b.newDate;
    if (nd !== s.occ) await skipOcc();
    s = { ...s, date: nd };
    if (mondayOf(nd) === monday) { list[i] = s; await saveSessions(athlete.id, monday, list); }
    else {
      await saveSessions(athlete.id, monday, list.filter((x) => x.id !== s.id));
      const other = await getSessions(athlete.id, mondayOf(nd));
      await saveSessions(athlete.id, mondayOf(nd), [...other, s]);
    }
    return ok({ session: s });
  }
  list[i] = s;
  await saveSessions(athlete.id, monday, list);
  return ok({ session: s });
});
