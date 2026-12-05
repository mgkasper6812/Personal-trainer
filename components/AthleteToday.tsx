"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, localDate } from "@/lib/client";
import type { AgendaItem } from "@/lib/session-page";
import type { SessionPlan } from "@/lib/spencer-data";
import { startPlanWorkout } from "@/lib/workout-client";
import RecordButton from "./ClipRecorder";
import { CheckInForm } from "./Today";
import StartSession from "./StartSession";
import { IconChat, IconChevron, IconPlay } from "./icons";

type Gap = { key: string; label: string; unit: string; best: number; target: number; gap: number; decimals: number; lower: boolean; pct: number; level: string };
type Home = {
  d1: { gaps: Gap[]; hype: string; streak: number; target: string | null };
  athlete: { id: string; name: string };
  readiness: { status: "green" | "yellow" | "red" | null; checkedIn: boolean };
  next: AgendaItem | null; heroPlan: SessionPlan | null; pull: SessionPlan | null;
  todays: AgendaItem[]; upcoming: AgendaItem[];
  week: { date: string; items: { type: string; done: boolean; title: string; href: string | null }[] }[];
  weekDone: number; weekTotal: number;
  spencer: { done: number; total: number } | null;
  latest: { date: string; kind: "best" | "spencer" | "dad" | "done"; text: string; href?: string }[];
};
const fmt = (v: number, d: number) => (d === 2 ? v.toFixed(2) : d === 1 ? (Number.isInteger(v) ? String(v) : v.toFixed(1)) : String(Math.round(v)));
const READY = { green: "Ready", yellow: "Take it easier", red: "Recovery day" } as const;
const D = ["S", "M", "T", "W", "T", "F", "S"];
const hm = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const fmtT = (t: string | null) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`; };
export const dayLabel = (d: string, today: string) => {
  const diff = Math.round((Date.parse(`${d}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / 86400000);
  if (diff === 0) return "Today"; if (diff === 1) return "Tomorrow";
  return new Date(`${d}T12:00:00`).toLocaleDateString(undefined, diff < 7 && diff > 0 ? { weekday: "short" } : { month: "short", day: "numeric" });
};
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Morning" : h < 17 ? "Hey" : "Evening"; };

/** Her Today: one glance — readiness, the next thing, the week, what's coming, the latest. */
export default function AthleteToday() {
  const [d, setD] = useState<Home | null>(null);
  const [err, setErr] = useState("");
  const [checkin, setCheckin] = useState(false);
  const [start, setStart] = useState(false);
  const [say, setSay] = useState("");
  const today = localDate();
  const load = useCallback(() => api<Home>(`/api/home?date=${today}&now=${hm()}`).then(setD, (e) => setErr(e.message)), [today]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (new URLSearchParams(window.location.search).get("checkin") === "1") { setCheckin(true); window.history.replaceState(null, "", "/today"); } }, []);
  if (!d) return <main>{err ? <p className="error">{err}</p> : <p className="muted"><span className="spinner" />Loading…</p>}</main>;

  const n = d.next;
  const dateLabel = new Date(`${today}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const r = d.readiness;
  return (
    <main className="at">
      <header className="home-head">
        <div style={{ flex: 1, minWidth: 0 }}><div className="eyebrow" suppressHydrationWarning>{dateLabel}</div><h1 style={{ margin: "2px 0 0" }} suppressHydrationWarning>{greeting()} {d.athlete.name}</h1></div>
        <button className={`ready-chip ${r.status ?? "none"}`} onClick={() => setCheckin(true)}>{r.checkedIn ? <>● {READY[r.status!]}</> : <>○ Check in</>}</button>
        <Link href="/me" className="me-btn" aria-label="Me: settings">{d.athlete.name.slice(0, 1).toUpperCase()}</Link>
      </header>

      {/* the next thing */}
      <section className="at-hero">
        {n ? (<>
          <small>{n.type === "sp" ? "NEXT · AT HOME" : `NEXT${n.start ? ` · ${fmtT(n.start)}${n.end ? `–${fmtT(n.end)}` : ""}` : ""}`}</small>
          <h2>{n.title}</h2>
          <p>{n.type === "sp" && d.heroPlan ? `${d.heroPlan.title} · ${d.heroPlan.exercises.length} exercises` : n.sub}</p>
          {n.type === "sp" && d.heroPlan && <button className="at-btn" onClick={() => startPlanWorkout(d.heroPlan!, today)}><IconPlay size={16} /> Start Day {d.heroPlan.day}</button>}
          {n.type === "sp" && <p className="at-note">👀 Spencer sees every set you log in his sheet.</p>}
          {n.type === "practice" && <Link className="at-btn" href={n.href!}>Open practice</Link>}
          {["gym", "lesson", "team"].includes(n.type) && <div className="at-rec"><RecordButton link={{ kind: n.type === "lesson" ? "swing" : n.type === "gym" ? "workout" : undefined, date: today, note: n.title, sessionId: n.key }} label="Record a clip" onAdded={() => load()} /></div>}
          {n.href && n.type !== "practice" && <Link href={n.href} className="at-link">{["gym", "lesson", "team"].includes(n.type) ? "Notes & videos ›" : "Plan, demos & videos ›"}</Link>}
        </>) : d.todays.some((x) => x.done) ? (<>
          <small>TODAY</small><h2>Done for today ✓</h2>
          <p>{d.todays.filter((x) => x.done).map((x) => x.title).join(" + ")}</p>
          {d.todays.filter((x) => x.done && x.href).slice(0, 1).map((x) => <Link key={x.key} href={x.href!} className="at-link">Add notes or videos ›</Link>)}
        </>) : (<>
          <small>TODAY</small><h2>Off today</h2>
          <p>{d.upcoming[0] ? `Next: ${d.upcoming[0].title}, ${((l) => (l === "Tomorrow" ? "tomorrow" : `on ${l}`))(dayLabel(d.upcoming[0].date, today))}.` : "Nothing planned this week."} Recovery is part of the plan.</p>
          {d.pull && <button className="at-btn" onClick={() => startPlanWorkout(d.pull!, today)}>Do Spencer Day {d.pull.day} today</button>}
          <button className="at-link" onClick={() => setStart(true)}>Or start a session (hitting, throwing…) ›</button>
        </>)}
      </section>

      {/* the week */}
      <Link href="/week" className="card at-week">
        <div className="card-label"><span>This week</span><span>{d.weekDone} of {d.weekTotal} done{d.spencer ? ` · Spencer ${d.spencer.done}/${d.spencer.total}` : ""}</span></div>
        <div className="wk7">
          {d.week.map((x) => {
            const dow = new Date(`${x.date}T12:00:00`).getDay();
            return (
              <div key={x.date} className={x.date === today ? "on" : ""}>
                <span>{D[dow]}</span>
                <span className="dots">{x.items.length ? x.items.slice(0, 3).map((i, k) => <i key={k} className={`t-${i.type} ${i.done ? "f" : ""}`} />) : <i className="none" />}</span>
              </div>
            );
          })}
        </div>
      </Link>

      {/* the road to D1 */}
      {d.d1.gaps.length > 0 ? (
        <Link href="/numbers" className="card at-d1">
          <div className="card-label"><span>Road to {d.d1.target && d.d1.target !== "open" ? d.d1.target : "D1"}</span>{d.d1.streak > 0 && <span>🔥 {d.d1.streak}-wk streak</span>}</div>
          <p className="at-hype">{d.d1.hype}</p>
          {d.d1.gaps.map((g) => (
            <div key={g.key} className="d1-row">
              <span className="d1-l">{g.label}</span>
              <span className="d1-bar"><i style={{ width: `${Math.round(g.pct * 100)}%` }} /></span>
              <span className="d1-v">{fmt(g.best, g.decimals)}{g.gap > 0 ? <small>{g.lower ? "−" : "+"}{fmt(g.gap, g.decimals)} to {g.level}</small> : <small className="ok">{g.level} ✓</small>}</span>
            </div>
          ))}
        </Link>
      ) : (
        <Link href="/numbers" className="card at-d1"><div className="card-label"><span>Road to D1</span></div><p className="at-hype">{d.d1.hype} Log a test (exit velo, arm, home-to-first) to see your gap to the D1 range.</p></Link>
      )}

      {/* coming up */}
      {d.upcoming.length > 0 && (<>
        <section className="card at-list">
          <div className="card-label"><span>Coming up</span></div>
          {d.upcoming.map((x) => {
            const inner = (<><span className="at-when">{dayLabel(x.date, today)}{x.start ? <><br />{fmtT(x.start)}</> : null}</span><span className={`at-bar t-${x.type}`} /><span className="at-t"><b>{x.title}</b>{x.sub && <small>{x.sub}</small>}</span>{x.href && <IconChevron size={16} />}</>);
            return x.href ? <Link key={x.key} href={x.href} className="at-row">{inner}</Link> : <div key={x.key} className="at-row">{inner}</div>;
          })}
        </section>
      </>)}

      {/* latest */}
      {d.latest.length > 0 && (<>
        <section className="card at-list">
          <div className="card-label"><span>Latest</span></div>
          {d.latest.map((x, i) => {
            const inner = (<><span className={`at-tag ${x.kind}`}>{x.kind === "best" ? "★" : x.kind === "spencer" ? "S" : x.kind === "dad" ? "D" : "✓"}</span><span className="at-t"><span>{x.text}</span><small>{dayLabel(x.date, today)}</small></span></>);
            return x.href ? <Link key={i} href={x.href} className="at-row">{inner}</Link> : <div key={i} className="at-row">{inner}</div>;
          })}
        </section>
      </>)}

      {/* coach */}
      <form className="coach-bar" onSubmit={(e) => { e.preventDefault(); if (say.trim()) window.location.href = `/coach?say=${encodeURIComponent(say.trim())}`; else window.location.href = "/coach"; }}>
        <IconChat size={18} />
        <input placeholder="Ask your coach, or log something…" value={say} onChange={(e) => setSay(e.target.value)} aria-label="Message the coach" />
        <button type="submit" className="link">{say.trim() ? "Send" : "Open"}</button>
      </form>

      {checkin && (
        <div className="sheet-backdrop" onClick={() => setCheckin(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Check in">
            <CheckInForm athlete date={today} initial={null} onSaved={() => { setCheckin(false); load(); }} onCancel={() => setCheckin(false)} />
          </div>
        </div>
      )}
      {start && <StartSession onClose={() => setStart(false)} />}
    </main>
  );
}
