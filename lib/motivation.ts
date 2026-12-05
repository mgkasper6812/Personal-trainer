// Motivation for her side: real numbers only — her gap to the D1 range, her streak, what Spencer sees.
// Pushes are smart (~3–4 a week, never more than one a day): a session-day nudge, a new best, a Sunday recap.
import { getProfile } from "./data";
import { addDays, mondayOf } from "./dates";
import { db } from "./db";
import { fmtNum, type MetricView } from "./numbers";
import { metricsFor } from "./numbers-data";
import { agenda } from "./session-page";
import { getSpencer, progress } from "./spencer-data";
import type { AthleteProfile, User } from "./types";

export type D1Gap = { key: string; label: string; unit: string; best: number; target: number; gap: number; decimals: number; lower: boolean; pct: number; level: string };

/** For each number with a D1 (or college) range: where she is, the line, and how far. */
export function d1Gaps(metrics: MetricView[]): D1Gap[] {
  const out: D1Gap[] = [];
  for (const m of metrics) {
    if (m.best == null || !m.levels?.length) continue;
    const lvl = m.levels.find((l) => l.label === "D1") ?? m.levels[m.levels.length - 1];
    const target = m.lower ? (lvl.hi ?? lvl.lo) : lvl.lo;
    const gap = Math.max(0, Math.round((m.lower ? m.best - target : target - m.best) * 100) / 100);
    const lo = m.lower ? (m.levels[0].hi ?? m.levels[0].lo) : m.levels[0].lo; // the bottom of the chart
    const pct = m.lower ? Math.min(1, Math.max(0, (lo - m.best) / Math.max(0.01, lo - target)))
      : Math.min(1, Math.max(0, (m.best - lo) / Math.max(0.01, target - lo)));
    out.push({ key: m.key, label: m.short, unit: m.unit, best: m.best, target, gap, decimals: m.decimals, lower: m.lower, pct, level: lvl.label });
  }
  return out.sort((a, b) => a.gap - b.gap);
}

const pick = <T,>(list: T[], seed: string) => { let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0; return list[Math.abs(h) % list.length]; };
const gapLine = (g: D1Gap) => g.gap === 0 ? `${g.label} ${fmtNum(g.best, g.decimals)} ${g.unit} is already in the ${g.level} range.` : `${g.label}: ${fmtNum(g.gap, g.decimals)} ${g.unit} from the ${g.level} range.`;

/** A short hype line for Today (changes daily, always built on her numbers). */
export function hypeLine(name: string, gaps: D1Gap[], streak: number, spencer: { done: number; total: number } | null, date: string) {
  const g = gaps.find((x) => x.gap > 0) ?? gaps[0];
  const options = [
    g && (g.gap > 0 ? `${fmtNum(g.gap, g.decimals)} ${g.unit} of ${g.label} between you and the ${g.level} range. Every rep counts.` : `${g.label} is already ${g.level}-level. Keep stacking.`),
    spencer && `${spencer.done} of ${spencer.total} Spencer sessions done. He sees every set in his sheet.`,
    streak > 0 && `${streak}-week streak of 3+ sessions. D1 players show up every week.`,
    `D1 is built on days nobody's watching, ${name}. Except Spencer. He's watching the sheet.`,
  ].filter(Boolean) as string[];
  return pick(options, date);
}

// ---------- pushes

type Msg = { title: string; body: string; url: string; tag: string };

/** At most one motivation push a day; returns null when there's nothing worth sending. */
export async function motivationPush(user: User, date: string, minutes: number): Promise<Msg | null> {
  if (user.role !== "athlete") return null;
  const sentKey = `motiv:${user.id}:${date}`;
  if (await db().get(sentKey)) return null;
  const profile = await getProfile(user.id);
  if (profile?.kind !== "athlete") return null;
  const metrics = await metricsFor(user.id, profile as AthleteProfile);
  const gaps = d1Gaps(metrics);
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  let msg: Msg | null = null;

  // 1. a new best since yesterday (any time after 4pm, once)
  const fresh = metrics.find((m) => m.bestDate && m.bestDate >= addDays(date, -1) && m.points.length > 1);
  const bestKey = fresh ? `motiv-best:${user.id}:${fresh.key}:${fresh.bestDate}` : null;
  if (fresh && bestKey && minutes >= 16 * 60 && !(await db().get(bestKey))) {
    const g = gaps.find((x) => x.key === fresh.key);
    await db().set(bestKey, true);
    msg = { title: "New best 🔥", body: `${fresh.label}: ${fmtNum(fresh.best, fresh.decimals)} ${fresh.unit}.${g ? ` ${gapLine(g)}` : ""} That's the D1 work paying off.`, url: "/numbers", tag: `best-${date}` };
  }

  // 2. session day, after school: what's on, and that Spencer sees it
  // (at most 2 a week, so with the recap and any new bests it's ~3–4 a week)
  const weekKey = `motiv-sessions:${user.id}:${mondayOf(date)}`;
  const sentThisWeek = (await db().get<number>(weekKey)) ?? 0;
  if (!msg && sentThisWeek < 2 && minutes >= 15 * 60 + 30 && minutes <= 17 * 60 + 30) {
    const today = (await agenda(user.id, date, date, date)).filter((x) => !x.done && (x.type === "sp" || x.type === "practice"));
    const s = today[0] ? { ...today[0], title: today[0].title.replace("Spencer · ", "Spencer's ") } : null;
    if (s) {
      await db().set(weekKey, sentThisWeek + 1);
      const g = pick(gaps.filter((x) => x.gap > 0), date);
      const body = s.type === "sp"
        ? pick([
            `${s.title} is today. Spencer sees every set in his sheet tonight, so log them all.`,
            `${s.title} today. Log every set: Spencer tracks your progress from the sheet.`,
            `Today's work: ${s.title}.${g ? ` ${gapLine(g)}` : ""} Spencer sees it all once you log it.`,
          ], date)
        : `Practice with Dad today${s.start ? ` at ${s.start}` : ""}.${g ? ` ${gapLine(g)}` : ""} Record a rep or two.`;
      msg = { title: pick(["Let's go 💜", "Game plan", "Today's work"], date), body, url: s.href ?? "/today", tag: `session-${date}` };
    }
  }

  // 3. Sunday evening recap
  if (!msg && dow === 0 && minutes >= 18 * 60 && minutes <= 20 * 60) {
    const mon = mondayOf(date);
    const week = (await agenda(user.id, mon, date, date)).filter((x) => x.done && x.type !== "school" && x.type !== "event" && (!["gym", "lesson", "team"].includes(x.type) || !x.sub.includes("Add notes")));
    const rec = await getSpencer(user.id);
    const sp = rec ? progress(rec) : null;
    const g = gaps.find((x) => x.gap > 0);
    const first = sp?.next ? `Spencer's Wk ${sp.next.week} Day ${sp.next.day}` : null;
    msg = week.length
      ? { title: "Your week", body: `${week.length} session${week.length === 1 ? "" : "s"} this week${sp ? ` · Spencer ${sp.done}/${sp.total}` : ""}. ${g ? `Closest gap: ${gapLine(g)}` : "Keep stacking weeks."} New week tomorrow, let's go.`, url: "/numbers?tab=habits", tag: `recap-${date}` }
      : { title: "Fresh week tomorrow", body: `New week, clean slate.${first ? ` ${first} is first up.` : ""}${g ? ` ${gapLine(g)}` : ""} D1 is built one week at a time 💜`, url: "/week", tag: `recap-${date}` };
  }

  if (msg) await db().set(sentKey, true);
  return msg;
}

/** Her morning push: today's real sessions (Spencer, gym, practice, lessons) instead of the old weekday routines. */
export async function athleteMorning(user: User, date: string, checkedIn: boolean): Promise<Msg | null> {
  const items = (await agenda(user.id, date, date, date)).filter((x) => x.type !== "school" && x.type !== "event" && !x.done);
  const parts: string[] = [];
  parts.push(items.length ? `Today: ${items.map((x) => x.title + (x.start ? ` ${x.start}` : "")).join(" · ")}.` : "Off today. Recovery is part of the plan.");
  if (!checkedIn) parts.push("Check in: 30 sec.");
  return { title: `Morning, ${user.name}`, body: parts.join(" "), url: "/today", tag: `morning-${date}` };
}

/** Evening: a planned Spencer session today that isn't logged yet (once, ~7:30–9pm). Not counted toward the daily motivation cap. */
export async function unloggedNudge(user: User, date: string, minutes: number): Promise<Msg | null> {
  if (user.role !== "athlete" || minutes < 19 * 60 + 30 || minutes > 21 * 60) return null;
  const key = `motiv-evening:${user.id}:${date}`;
  if (await db().get(key)) return null;
  const s = (await agenda(user.id, date, date, date)).find((x) => x.type === "sp" && !x.done);
  if (!s) return null;
  await db().set(key, true);
  return { title: "Still time 💜", body: `${s.title.replace("Spencer · ", "Spencer's ")} isn't logged yet. Spencer checks his sheet for it. Done it already? Log it in 2 min. If not, it moves to the next open day.`, url: s.href ?? "/today", tag: `evening-sp-${date}` };
}
