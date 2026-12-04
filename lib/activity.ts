// Her activity log: everything she logged, newest first, each with a way to open and delete it.
import { getClips } from "./clips-data";
import { CLIP_KIND_LABEL } from "./clips";
import { getCheckIn, getWorkout, listWorkouts } from "./data";
import { addDays } from "./dates";
import { TEST_SET } from "./numbers";
import { getSessions } from "./practice-data";
import { mondayOf } from "./dates";
import { getSchedule } from "./practice-data";
import { blocksOn, sessionTitle } from "./schedule";
import { getSessionLog, listOwn, OWN_LABEL } from "./session-page";
import { getSpencer } from "./spencer-data";

export type ActivityKind = "session" | "test" | "checkin" | "video";
export type Activity = {
  id: string; kind: ActivityKind; date: string; at: string | null;
  title: string; sub: string; href: string | null;
  del: { what: "workout" | "own" | "notes" | "checkin"; id: string; type?: string; label: string } | null;
};
const TEST_IDS = new Set(Object.values(TEST_SET).map((t) => t.id));

export async function activityLog(aid: string, from: string, to: string): Promise<Activity[]> {
  const out: Activity[] = [];
  const rec = await getSpencer(aid);
  const spByWorkout = new Map(Object.entries(rec?.done ?? {}).map(([k, id]) => [id, k]));
  // workouts (Spencer sessions, practices, tests, Pocket Radar, anything else logged)
  for (const s of (await listWorkouts(aid)).filter((w) => w.date >= from && w.date <= to)) {
    const w = await getWorkout(aid, s.id);
    const ex = w?.exercises ?? [];
    const isTest = ex.length > 0 && ex.every((e) => TEST_IDS.has(e.exerciseId)) || /pocket radar/i.test(s.name);
    const sp = spByWorkout.get(s.id);
    const practice = s.routineKey?.startsWith("practice-") ? s.routineKey.slice(9) : null;
    const href = sp ? `/w/sp/${sp}` : practice ? `/w/practice/${s.date}.${practice}` : `/history/${s.id}`;
    out.push({
      id: `w:${s.id}`, kind: isTest ? "test" : "session", date: s.date, at: s.startedAt,
      title: s.name.replace(/ — .*/, ""), sub: [`${s.sets} set${s.sets === 1 ? "" : "s"}`, s.volume ? `${s.volume.toLocaleString()} lb` : "", w?.notes ? `“${w.notes.slice(0, 60)}”` : ""].filter(Boolean).join(" · "),
      href, del: { what: "workout", id: s.id, label: sp ? "Delete this logged session (it comes back on her plan)" : practice ? "Delete the logged practice (it goes back to planned)" : "Delete this workout" },
    });
  }
  // her own sessions
  for (const o of (await listOwn(aid)).filter((x) => x.date >= from && x.date <= to)) {
    const log = await getSessionLog(aid, "own", o.id);
    out.push({ id: `own:${o.id}`, kind: "session", date: o.date, at: o.createdAt, title: o.title, sub: [OWN_LABEL[o.kind], log?.worked.slice(0, 3).join(", ")].filter(Boolean).join(" · "),
      href: `/w/own/${o.id}`, del: { what: "own", id: o.id, label: "Delete this session (its videos stay in Videos)" } });
  }
  // notes from gym days, lessons and team practice
  const sched = await getSchedule(aid);
  const kinds: Record<string, "gym" | "lesson" | "team"> = { trainer: "gym", lesson: "lesson", team: "team" };
  for (let d = from; d <= to; d = addDays(d, 1)) {
    for (const b of blocksOn(sched, d).blocks) {
      const t = kinds[b.kind]; if (!t) continue;
      const g = await getSessionLog(aid, t, d); if (!g) continue;
      out.push({ id: `notes:${t}:${d}`, kind: "session", date: d, at: g.at || null, title: b.label || (t === "gym" ? "Gym with Spencer" : t === "lesson" ? "Hitting lesson" : "Team practice"),
        sub: [g.worked.slice(0, 3).join(", "), g.feel ? ["", "Rough", "Meh", "Solid", "Good", "Great"][g.feel] : "", g.note ? `“${g.note.slice(0, 50)}”` : ""].filter(Boolean).join(" · ") || "Notes",
        href: `/w/${t}/${d}`, del: { what: "notes", id: d, type: t, label: "Clear these notes" } });
    }
  }
  // practices with Dad she rated without logging a workout
  for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) for (const s of await getSessions(aid, m)) {
    if (s.date < from || s.date > to || s.workoutId || s.status !== "done") continue;
    out.push({ id: `practice:${s.id}`, kind: "session", date: s.date, at: s.recap?.at ?? null, title: `Practice with Dad · ${sessionTitle(s)}`, sub: s.recap?.rating ? ["", "Rough", "Meh", "Solid", "Good", "Great"][s.recap.rating] : "Marked done", href: `/w/practice/${s.date}.${s.id}`, del: null });
  }
  // check-ins
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const c = await getCheckIn(aid, d); if (!c) continue;
    out.push({ id: `ci:${d}`, kind: "checkin", date: d, at: null, title: "Check-in",
      sub: [c.sleepHours != null ? `${c.sleepHours}h sleep` : "", c.energy ? `energy ${c.energy}/5` : "", c.soreness ? `sore ${c.soreness}/5` : "", c.pain ? `pain${c.painRegion ? `: ${c.painRegion}` : ""}` : ""].filter(Boolean).join(" · "),
      href: null, del: { what: "checkin", id: d, label: "Delete this check-in" } });
  }
  // videos added (one line per day and session)
  const clips = (await getClips(aid)).filter((c) => c.date >= from && c.date <= to);
  const groups = new Map<string, typeof clips>();
  for (const c of clips) { const k = `${c.date}|${c.sessionId ?? ""}`; groups.set(k, [...(groups.get(k) ?? []), c]); }
  for (const [k, cs] of groups) {
    const [date] = k.split("|");
    const kinds2 = [...new Set(cs.map((c) => CLIP_KIND_LABEL[c.kind]))].join(", ");
    out.push({ id: `v:${k}`, kind: "video", date, at: cs[0].createdAt, title: `${cs.length} video${cs.length > 1 ? "s" : ""} added`, sub: kinds2, href: "/clips", del: null });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || (b.at ?? "").localeCompare(a.at ?? ""));
}
