// One page per session — Spencer at home, gym with Spencer, practice with Dad, a hitting lesson, team practice,
// or a session she starts herself. Everything about it lives there: the plan, the logged sets, videos, notes and the rating.
// Also: the agenda of every session in a date range (Today, Train, Videos and the calendar all read it).
import { getClips } from "./clips-data";
import type { Clip } from "./clips";
import { getProfile, getWorkout, listWorkouts } from "./data";
import { addDays, mondayOf } from "./dates";
import { db } from "./db";
import { getSchedule, getSessions } from "./practice-data";
import { blocksOn, LOCATION_LABEL, LOCATION_SHORT, sessionTitle, type Session } from "./schedule";
import { getSpencer, progress, routineKeyFor, sessionPlan, weekSlots, type SessionPlan } from "./spencer-data";
import type { Workout } from "./types";

// ---------- quick session notes (gym days, lessons, team practice, her own sessions)

export type GymLog = {
  date: string; worked: string[]; note: string; feel: number | null;
  lifts: { name: string; weight: number | null; reps: number | null }[];
  dadNote: string; at: string;
};
export type BlockType = "gym" | "lesson" | "team";
export type NoteType = BlockType | "own";
const logKey = (aid: string, type: NoteType, ref: string) => (type === "gym" ? `gymlog:${aid}:${ref}` : `sesslog:${aid}:${type}:${ref}`);
export const getSessionLog = (aid: string, type: NoteType, ref: string) => db().get<GymLog>(logKey(aid, type, ref));
export const saveSessionLog = (aid: string, type: NoteType, ref: string, g: GymLog) => db().set(logKey(aid, type, ref), g);
// kept for older callers
export const getGymLog = (aid: string, date: string) => getSessionLog(aid, "gym", date);

export const GYM_WORKED = ["Squat", "Bench", "Deadlift / hinge", "Olympic lifts", "Jumps / plyos", "Speed", "Upper body", "Arm care", "Core", "Mobility", "Conditioning"];
export const WORKED: Record<string, string[]> = {
  gym: GYM_WORKED,
  lesson: ["Load / stride", "Bat path", "Contact point", "Timing", "Hands", "Approach", "Tee work", "Front toss", "Live pitching", "Machine"],
  team: ["Hitting", "Fielding", "Throwing", "Baserunning", "Outfield reads", "Scrimmage", "Conditioning", "Game"],
  hitting: ["Tee", "Front toss", "Machine", "Live", "Dry swings", "Weighted bat", "Pocket Radar"],
  throwing: ["Long toss", "Crow hops", "Arm care", "Accuracy", "Pocket Radar"],
  fielding: ["Fly balls", "Ground balls", "Drop steps", "Footwork", "Do-or-die", "Fence work"],
  speed: ["Sprints", "Home to 1st", "First step", "Agility", "Base running"],
  strength: GYM_WORKED,
  other: ["Mobility", "Recovery", "Video review", "Other"],
};

// ---------- her own sessions (+ → Start a session)

export const OWN_KINDS = ["hitting", "throwing", "fielding", "speed", "strength", "other"] as const;
export type OwnKind = (typeof OWN_KINDS)[number];
export const OWN_LABEL: Record<OwnKind, string> = { hitting: "Hitting", throwing: "Throwing", fielding: "Fielding", speed: "Speed & running", strength: "Strength", other: "Other" };
export type OwnSession = { id: string; date: string; kind: OwnKind; title: string; createdAt: string };
const ownKey = (aid: string) => `ownsess:${aid}`;
export const listOwn = async (aid: string) => (await db().get<OwnSession[]>(ownKey(aid))) ?? [];
export async function startOwn(aid: string, kind: OwnKind, date: string, title?: string) {
  const s: OwnSession = { id: crypto.randomUUID().slice(0, 12), date, kind, title: (title?.trim() || `${OWN_LABEL[kind]} session`).slice(0, 60), createdAt: new Date().toISOString() };
  await db().set(ownKey(aid), [s, ...(await listOwn(aid))].slice(0, 300));
  return s;
}

// ---------- one session's page

export type PageType = "gym" | "lesson" | "team" | "sp" | "practice" | "own";
export type WorkoutPageData = {
  type: PageType; ref: string; title: string; when: string; where: string | null; date: string | null;
  status: "planned" | "done" | "skipped";
  sessionKey: string; // what clips recorded here are tagged with
  spPlan: SessionPlan | null; moved: boolean;
  block?: { kind: string; start: string; end: string; label?: string } | null; // gym / lesson / team: the schedule block (to move it)
  spCount?: { done: number; total: number; next: string | null }; // Spencer block progress (on his session pages)
  spGym: { picked: string | null; options: { key: string; label: string }[] } | null; // gym with Spencer: which of his days
  practice: Session | null;
  workout: Workout | null;
  gym: GymLog | null; // quick notes (gym, lesson, team, own)
  worked: string[]; // the chips offered for "what we worked on"
  clipKind: string | null; // default clip kind for recordings here
  clips: Clip[];
  sheet: string | null; // Spencer's sheet sync status
};

const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
export const fmtT = (t: string) => { const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`; };
const BLOCK_KIND: Record<BlockType, string> = { gym: "trainer", lesson: "lesson", team: "team" };
const BLOCK_TITLE: Record<BlockType, string> = { gym: "Gym with Spencer", lesson: "Hitting lesson", team: "Team practice" };
export const sessionKeyFor = (type: BlockType, date: string) => `${type}:${date}`;

export async function workoutPage(aid: string, type: PageType, ref: string, today: string): Promise<WorkoutPageData | null> {
  const all = await getClips(aid);
  const base = { spGym: null as { picked: string | null; options: { key: string; label: string }[] } | null, spPlan: null, moved: false, practice: null, workout: null, gym: null, worked: [] as string[], clipKind: null as string | null, sheet: null };
  if (type === "gym" || type === "lesson" || type === "team") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ref)) return null;
    const b = blocksOn(await getSchedule(aid), ref).blocks.find((x) => x.kind === BLOCK_KIND[type]);
    const sessionKey = sessionKeyFor(type, ref);
    const gym = await getSessionLog(aid, type, ref);
    const clips = all.filter((c) => c.sessionId === sessionKey);
    // gym with Spencer: which of his days they did (Dad sets it; the home plan re-flows around it)
    let spGym: { picked: string | null; options: { key: string; label: string }[] } | null = null;
    const rec = type === "gym" ? await getSpencer(aid) : null;
    if (rec) {
      const picked = Object.entries(rec.covered ?? {}).find(([, c]) => c.how === "gym" && c.date === ref)?.[0] ?? null;
      spGym = { picked, options: progress(rec).list.filter((x) => !x.done || `w${x.week}d${x.day}` === picked).map((x) => ({ key: `w${x.week}d${x.day}`, label: `Wk ${x.week} Day ${x.day}: ${x.title}` })) };
    }
    return {
      ...base, spGym, block: b ?? null, type, ref, title: b?.label || BLOCK_TITLE[type], when: `${fmtDate(ref)}${b ? ` · ${fmtT(b.start)}–${fmtT(b.end)}` : ""}`, where: null, date: ref,
      status: gym || clips.length || ref < today ? "done" : "planned", sessionKey, gym, clips, worked: WORKED[type], clipKind: type === "lesson" ? "swing" : type === "gym" ? "workout" : null,
    };
  }
  if (type === "own") {
    const s = (await listOwn(aid)).find((x) => x.id === ref);
    if (!s) return null;
    const sessionKey = `own:${s.id}`;
    return {
      ...base, type, ref, title: s.title, when: fmtDate(s.date), where: OWN_LABEL[s.kind], date: s.date, status: "done", sessionKey,
      gym: await getSessionLog(aid, "own", s.id), clips: all.filter((c) => c.sessionId === sessionKey), worked: WORKED[s.kind] ?? WORKED.other,
      clipKind: s.kind === "hitting" ? "swing" : s.kind === "throwing" ? "throw" : s.kind === "fielding" ? "fielding" : s.kind === "speed" ? "run" : s.kind === "strength" ? "workout" : null,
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
    const cov = wid || rec.covered?.[ref]?.how !== "gym" ? null : rec.covered[ref];
    let date = workout?.date ?? cov?.date ?? null;
    if (!date && !cov) for (let mo = mondayOf(today), i = 0; i < 6 && !date; mo = addDays(mo, 7), i++) date = (await weekSlots(aid, rec, mo, today)).find((x) => x.key === ref)?.date ?? null;
    const sessionKey = routineKeyFor(rec, week, day);
    return {
      ...base, type, ref, title: `Spencer · Week ${week} Day ${day}`, when: cov?.how === "gym" ? `${date ? fmtDate(date) : ""} · done with Spencer at the gym` : date ? `${fmtDate(date)}${workout ? "" : " · pencilled in"}` : "Not scheduled yet", where: plan.title, date,
      spCount: ((p) => ({ done: p.done, total: p.total, next: p.next ? `Week ${p.next.week} Day ${p.next.day}: ${p.next.title}` : null }))(progress(rec)),
      status: workout || cov?.how === "gym" ? "done" : "planned", sessionKey, spPlan: plan, moved: !!rec.moves?.[ref], workout, clipKind: "workout",
      clips: all.filter((c) => c.sessionId === sessionKey || (wid && c.workoutId === wid)), sheet: workout ? rec.sync?.msg ?? null : null,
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
  return {
    ...base, type, ref, title: `Practice with Dad · ${sessionTitle(s)}`, when: `${fmtDate(s.date)} · ${fmtT(s.start)}–${fmtT(endOf(s.start, s.minutes))}`, where: LOCATION_LABEL[s.location], date: s.date,
    status: s.status, sessionKey: s.id, practice: s, workout,
    clips: all.filter((c) => c.sessionId === s.id || (workout && c.workoutId === workout.id)),
  };
}
const endOf = (start: string, min: number) => { const [h, mm] = start.split(":").map(Number); const t = h * 60 + mm + min; return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
export const pageHref = (type: PageType, ref: string) => `/w/${type}/${ref}`;

// ---------- the agenda: every session in a date range

export type AgendaType = PageType | "event" | "school";
export type AgendaItem = {
  key: string; type: AgendaType; date: string; start: string | null; end: string | null;
  title: string; sub: string; href: string | null; done: boolean; lower?: boolean; moved?: boolean;
};

export async function agenda(aid: string, from: string, to: string, today: string): Promise<AgendaItem[]> {
  const out: AgendaItem[] = [];
  const sched = await getSchedule(aid);
  const clips = await getClips(aid);
  const rec = await getSpencer(aid);
  const gymDay = (d: string) => { const k = Object.entries(rec?.covered ?? {}).find(([, c]) => c.how === "gym" && c.date === d)?.[0]; return k ? `Spencer Wk ${k[1]} Day ${k[3]}` : ""; };
  const gymDates = new Set<string>();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const b of blocksOn(sched, d).blocks) {
      if (b.kind === "school") { out.push({ key: `school:${d}`, type: "school", date: d, start: b.start, end: b.end, title: "School", sub: "", href: null, done: d < today }); continue; }
      const type = (Object.entries(BLOCK_KIND).find(([, k]) => k === b.kind)?.[0] ?? null) as BlockType | null;
      if (!type) continue;
      const log = await getSessionLog(aid, type, d);
      const n = clips.filter((c) => c.sessionId === sessionKeyFor(type, d)).length;
      out.push({ key: sessionKeyFor(type, d), type, date: d, start: b.start, end: b.end, title: b.label || BLOCK_TITLE[type],
        sub: [type === "gym" ? gymDay(d) : "", log?.worked.slice(0, 2).join(", "), n ? `${n} clip${n > 1 ? "s" : ""}` : "", !log && !n && d <= today ? "Add notes or videos" : ""].filter(Boolean).join(" · "),
        href: pageHref(type, d), done: !!log || n > 0 || d < today || (type === "gym" && !!gymDay(d)) });
      if (type === "gym") gymDates.add(d);
    }
  }
  for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) {
    for (const s of await getSessions(aid, m)) {
      if (s.date < from || s.date > to || s.status === "skipped") continue;
      out.push({ key: `practice:${s.id}`, type: "practice", date: s.date, start: s.start, end: endOf(s.start, s.minutes), title: "Practice with Dad",
        sub: `${LOCATION_SHORT[s.location]}${s.plan?.exercises.length ? ` · ${s.plan.exercises.length} drills` : ""}${s.status === "done" && s.recap?.rating ? ` · ${["", "Rough", "Meh", "Solid", "Good", "Great"][s.recap.rating]}` : ""}`,
        href: pageHref("practice", `${s.date}.${s.id}`), done: s.status === "done" });
    }
  }
  if (rec) for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) {
    for (const sl of await weekSlots(aid, rec, m, today)) {
      if (sl.date < from || sl.date > to) continue;
      if (sl.done && !rec.done[sl.key] && gymDates.has(sl.date)) continue; // shown on the gym row instead
      out.push({ key: `sp:${sl.key}`, type: "sp", date: sl.date, start: null, end: null, title: `Spencer · Wk ${sl.week} Day ${sl.day}`, sub: `${sl.lower ? "Lower" : "Upper"} · at home`,
        href: pageHref("sp", sl.key), done: sl.done, lower: sl.lower, moved: sl.moved });
    }
  }
  for (const o of await listOwn(aid)) {
    if (o.date < from || o.date > to) continue;
    const n = clips.filter((c) => c.sessionId === `own:${o.id}`).length;
    out.push({ key: `own:${o.id}`, type: "own", date: o.date, start: null, end: null, title: o.title, sub: `${OWN_LABEL[o.kind]}${n ? ` · ${n} clip${n > 1 ? "s" : ""}` : ""}`, href: pageHref("own", o.id), done: true });
  }
  const prof = await getProfile(aid);
  if (prof?.kind === "athlete") for (const e of prof.events) if (e.date >= from && e.date <= to) out.push({ key: `event:${e.date}:${e.name}`, type: "event", date: e.date, start: null, end: null, title: e.name, sub: "", href: null, done: e.date < today });
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? "99").localeCompare(b.start ?? "99"));
}

export type PastItem = { href: string; date: string; title: string; sub: string; type: AgendaType | "other" };
/** Everything she's done, newest first. */
export async function pastWorkouts(aid: string, today: string, limit = 60): Promise<PastItem[]> {
  const from = addDays(today, -84);
  const items = (await agenda(aid, from, addDays(today, -1), today))
    .filter((x) => x.type !== "school" && x.type !== "event" && x.href)
    // block sessions are on her usual week: only show ones she logged something for, or the last week's
    .filter((x) => !["gym", "lesson", "team"].includes(x.type) || !x.sub.includes("Add notes") || x.date >= addDays(today, -7))
    .filter((x) => x.type !== "sp" || x.done)
    .map((x): PastItem => ({ href: x.href!, date: x.date, title: x.title, sub: x.sub, type: x.type }));
  // today's finished ones too
  for (const x of await agenda(aid, today, today, today)) if (x.done && x.href && (x.type === "sp" || x.type === "practice" || x.type === "own")) items.push({ href: x.href, date: x.date, title: x.title, sub: x.sub, type: x.type });
  const rec = await getSpencer(aid);
  const known = new Set([...Object.values(rec?.done ?? {})]);
  for (const w of (await listWorkouts(aid)).filter((w) => w.date <= today && w.date >= from)) {
    if (known.has(w.id) || w.routineKey?.startsWith("practice-")) continue;
    items.push({ href: `/history/${w.id}`, date: w.date, title: w.name, sub: `${w.sets} sets${w.volume ? ` · ${w.volume.toLocaleString()} lb` : ""}`, type: "other" });
  }
  return items.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

/** Title, date and page for each clip's session (Videos groups clips by these). */
export async function clipSessions(aid: string, clips: Clip[], today: string) {
  const keys = new Set(clips.map((c) => c.sessionId).filter(Boolean) as string[]);
  const out: Record<string, { title: string; date: string; href: string; type: string }> = {};
  if (!keys.size) return out;
  const dates = clips.filter((c) => c.sessionId).map((c) => c.date).sort();
  const items = await agenda(aid, addDays(dates[0], -1), addDays(dates[dates.length - 1], 1), today);
  const rec = await getSpencer(aid);
  for (const k of keys) {
    const sp = k.match(/^sp:\w+:(w\d+d\d+)$/);
    const want = sp ? `sp:${sp[1]}` : k.includes(":") ? k : `practice:${k}`;
    const it = items.find((x) => x.key === want);
    if (it?.href) { out[k] = { title: it.title, date: it.date, href: it.href, type: it.type }; continue; }
    if (sp && rec) { out[k] = { title: `Spencer · ${sp[1].replace("w", "Wk ").replace("d", " Day ")}`, date: clips.find((c) => c.sessionId === k)?.date ?? today, href: pageHref("sp", sp[1]), type: "sp" }; continue; }
    const c = clips.find((x) => x.sessionId === k)!;
    const t = k.split(":")[0];
    if (["gym", "lesson", "team"].includes(t)) out[k] = { title: BLOCK_TITLE[t as BlockType], date: k.slice(t.length + 1), href: pageHref(t as BlockType, k.slice(t.length + 1)), type: t };
    else if (t === "own") out[k] = { title: "Session", date: c.date, href: pageHref("own", k.slice(4)), type: "own" };
    else out[k] = { title: "Practice with Dad", date: c.date, href: pageHref("practice", `${c.date}.${k}`), type: "practice" };
  }
  return out;
}

export { progress };
