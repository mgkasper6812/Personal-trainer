import { requireUser } from "@/lib/auth";
import { getCheckIn, getProfile, getYesterdayCheckIn } from "@/lib/data";
import { addDays, isDate, mondayOf } from "@/lib/dates";
import { bad, handle, ok } from "@/lib/http";
import { metricsFor, progressFor } from "@/lib/numbers-data";
import { d1Gaps, hypeLine } from "@/lib/motivation";
import { fmtNum } from "@/lib/numbers";
import { getSessions, practicePair } from "@/lib/practice-data";
import { evaluate } from "@/lib/rules";
import { agenda, getSessionLog, type AgendaItem } from "@/lib/session-page";
import { getSpencer, progress as spProgress, sessionPlan } from "@/lib/spencer-data";
import type { AthleteProfile } from "@/lib/types";

/** Her Today: readiness, the next thing, the week at a glance, what's coming up, and the latest wins and notes. */
export const GET = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const q = new URL(req.url).searchParams;
  const { athlete } = await practicePair(me, q.get("user"));
  if (!athlete) return bad("No athlete", 404);
  if (me.role !== "parent" && me.id !== athlete.id) return bad("Not allowed", 403);
  const today = isDate(q.get("date")) ? q.get("date")! : new Date().toISOString().slice(0, 10);
  const monday = mondayOf(today);
  const [profile, checkIn, yesterday, items] = await Promise.all([
    getProfile(athlete.id), getCheckIn(athlete.id, today), getYesterdayCheckIn(athlete.id, today), agenda(athlete.id, monday, addDays(today, 21), today),
  ]);
  const readiness = profile && checkIn ? evaluate(profile, athlete.name, checkIn, yesterday, null) : null;
  const sessions = items.filter((x) => x.type !== "school" && x.type !== "event");

  // the next thing: today's first unfinished session, else what's done, else an off day
  const todays = sessions.filter((x) => x.date === today);
  const next = todays.find((x) => !x.done && (x.type !== "gym" && x.type !== "lesson" && x.type !== "team" || !x.end || x.end > nowHM(q.get("now")))) ?? null;
  const rec = await getSpencer(athlete.id);
  const sp = rec ? spProgress(rec) : null;
  let heroPlan = null;
  const spRef = (x: AgendaItem | null) => x?.type === "sp" ? x.key.slice(3) : null;
  if (rec && spRef(next)) { const m = spRef(next)!.match(/^w(\d)d(\d)$/)!; heroPlan = await sessionPlan(athlete.id, rec, Number(m[1]), Number(m[2])); }
  // on an off day she can pull the next Spencer session forward
  const pull = !next && rec && sp?.next ? await sessionPlan(athlete.id, rec, sp.next.week, sp.next.day) : null;
  const upcoming = sessions.filter((x) => x.date > today || (x.date === today && x !== next && !x.done)).concat(items.filter((x) => x.type === "event" && x.date >= today)).sort((a, b) => a.date.localeCompare(b.date) || (a.start ?? "99").localeCompare(b.start ?? "99")).slice(0, 4);

  // the week, Monday to Sunday
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i);
    return { date: d, items: sessions.filter((x) => x.date === d).map((x) => ({ type: x.type, done: x.done && (x.date < today || x.type === "sp" || x.type === "practice" || x.type === "own" || x.sub.length > 0 && !x.sub.includes("Add notes")), title: x.title, href: x.href })) };
  });
  const thisWeek = sessions.filter((x) => x.date >= monday && x.date <= addDays(monday, 6));
  const weekDone = thisWeek.filter((x) => x.done && x.date <= today && !(["gym", "lesson", "team"].includes(x.type) && x.sub.includes("Add notes") && x.date === today)).length;

  // latest: new bests, Spencer's changes, Dad's notes, finished sessions
  const latest: { date: string; kind: "best" | "spencer" | "dad" | "done"; text: string; href?: string }[] = [];
  const metrics = profile?.kind === "athlete" ? await metricsFor(athlete.id, profile as AthleteProfile) : [];
  for (const m of metrics) if (m.bestDate && m.bestDate >= addDays(today, -21) && m.points.length > 1)
    latest.push({ date: m.bestDate, kind: "best", text: `New best · ${m.label} ${fmtNum(m.best, m.decimals)} ${m.unit}`, href: "/numbers" });
  for (const c of rec?.changes.slice(0, 2) ?? []) latest.push({ date: c.at, kind: "spencer", text: `Spencer updated the plan: ${c.items[0]}${c.items.length > 1 ? ` (+${c.items.length - 1})` : ""}`, href: "/spencer" });
  for (let m = addDays(monday, -14); m <= monday; m = addDays(m, 7)) for (const s of await getSessions(athlete.id, m)) if (s.recap?.dadNote) latest.push({ date: s.date, kind: "dad", text: `Dad: “${s.recap.dadNote}”`, href: `/w/practice/${s.date}.${s.id}` });
  for (const x of items.filter((y) => ["gym", "lesson", "team"].includes(y.type) && y.date >= addDays(today, -14) && y.date <= today)) {
    const g = await getSessionLog(athlete.id, x.type as "gym", x.date);
    if (g?.dadNote) latest.push({ date: x.date, kind: "dad", text: `Dad on ${x.title}: “${g.dadNote}”`, href: x.href ?? undefined });
  }
  for (const x of sessions.filter((y) => y.done && y.date <= today && y.date >= addDays(today, -6) && (y.type === "sp" || y.type === "practice" || y.type === "own")).slice(-3))
    latest.push({ date: x.date, kind: "done", text: `Done · ${x.title}`, href: x.href ?? undefined });

  // the road to D1: her best vs the D1 line on each number that has one
  const gaps = d1Gaps(metrics);
  const streak = metrics.length ? (await progressFor(athlete.id, today, metrics)).streak : 0;
  const d1 = { gaps: gaps.slice(0, 4), hype: hypeLine(athlete.name, gaps, streak, sp ? { done: sp.done, total: sp.total } : null, today), streak, target: (profile as AthleteProfile | null)?.targetLevel ?? null };

  return ok({
    d1,
    athlete: { id: athlete.id, name: athlete.name },
    readiness: readiness ? { status: readiness.status, checkedIn: true } : { status: null, checkedIn: false },
    next, heroPlan, pull, todays, upcoming, week, weekDone, weekTotal: thisWeek.length,
    spencer: sp ? { done: sp.done, total: sp.total } : null,
    latest: latest.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5),
  });
});

function nowHM(v: string | null) {
  if (v && /^\d{2}:\d{2}$/.test(v)) return v;
  const d = new Date(Date.now() - 6 * 3600_000); // US Central-ish when the phone doesn't say
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
