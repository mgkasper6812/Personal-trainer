"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { AgendaItem, PastItem } from "@/lib/session-page";
import { addDaysLocal } from "@/lib/week-client";
import CalendarLink from "./CalendarLink";
import { EventsCard } from "./Numbers";
import { Sheet, UsualWeekEditor } from "./ScheduleEditor";
import StartSession from "./StartSession";
import { PlanPractices, type WeekRes } from "./Week";
import { MoveDay } from "./WorkoutPage";
import { IconChevron } from "./icons";

const D3 = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const D1 = ["S", "M", "T", "W", "T", "F", "S"];
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const fmtT = (t: string | null) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`; };
const dow = (d: string) => new Date(`${d}T12:00:00`).getDay();
const mondayOf = (d: string) => addDaysLocal(d, -((dow(d) + 6) % 7));

/** Her Train tab: Plan (week strip + agenda), Log (every past session, week by week), Program (Spencer's block). */
export default function Train({ d, today, load, setMonday, err }: { d: WeekRes; today: string; load: () => void; setMonday: (m: string) => void; err: string }) {
  const [seg, setSeg] = useState<"plan" | "log" | "program">("plan");
  const [items, setItems] = useState<AgendaItem[] | null>(null);
  const [school, setSchool] = useState(false);
  const [menu, setMenu] = useState<null | "menu" | "usual" | "events" | "calendar" | "start">(null);
  const [move, setMove] = useState<AgendaItem | null>(null);
  const sunday = addDaysLocal(d.monday, 6);
  const loadItems = useCallback(() => api<{ items: AgendaItem[] }>(`/api/w?from=${d.monday}&to=${sunday}&today=${today}`).then((r) => setItems(r.items), () => setItems([])), [d.monday, sunday, today]);
  useEffect(() => { loadItems(); }, [loadItems]);
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t === "log" || t === "program") setSeg(t); }, []);
  const thisWeek = d.monday <= today && today <= sunday;
  const reload = () => { load(); loadItems(); };

  return (
    <main className="week-page">
      <div className="row between" style={{ marginTop: 6 }}>
        <h1 style={{ margin: 0 }}>Train</h1>
        <button className="icon-btn" aria-label="More: schedule, events, calendar" onClick={() => setMenu("menu")}>⋯</button>
      </div>
      <div className="seg-tabs" role="tablist" style={{ marginTop: 10 }}>
        {(["plan", "log", "program"] as const).map((t) => <button key={t} role="tab" aria-selected={seg === t} className={seg === t ? "on" : ""} onClick={() => setSeg(t)}>{t === "plan" ? "Plan" : t === "log" ? "Log" : "Program"}</button>)}
      </div>
      {err && <p className="error">{err}</p>}

      {seg === "plan" && (<>
        <div className="row between" style={{ margin: "12px 0 6px" }}>
          <div className="row week-nav" style={{ gap: 4 }}>
            <button aria-label="Previous week" onClick={() => setMonday(addDaysLocal(d.monday, -7))}>‹</button>
            <span className="small">{thisWeek ? "This week" : `${short(d.monday)} – ${short(sunday)}`}</span>
            <button aria-label="Next week" onClick={() => setMonday(addDaysLocal(d.monday, 7))}>›</button>
          </div>
          <button className={`chip ${school ? "on" : ""}`} onClick={() => setSchool(!school)}>School</button>
        </div>
        <div className="card wk-strip">
          <div className="wk7">
            {Array.from({ length: 7 }, (_, i) => addDaysLocal(d.monday, i)).map((x) => {
              const its = (items ?? []).filter((y) => y.date === x && y.type !== "school" && y.type !== "event");
              return (
                <button key={x} className={x === today ? "on" : ""} onClick={() => document.getElementById(`ag-${x}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                  <span>{D1[dow(x)]}</span><b>{Number(x.slice(8))}</b>
                  <span className="dots">{its.length ? its.slice(0, 3).map((y, k) => <i key={k} className={`t-${y.type} ${y.done ? "f" : ""}`} />) : <i className="none" />}</span>
                </button>
              );
            })}
          </div>
        </div>
        {items && !items.some((y) => y.type === "sp") && (() => {
          const sp = d.spencer;
          const msg = !sp
            ? (d.viewing ? "Spencer's sheet isn't connected yet, so his home sessions can't be pencilled in." : "No program from Spencer yet. Dad connects his sheet.")
            : sp.next == null ? `${sp.title} is finished — every session done.`
            : sp.startDate && sp.startDate > sunday ? `Spencer's home sessions start ${new Date(`${sp.startDate}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}.`
            : "No room left this week for Spencer's sessions — the rest start next week.";
          return (
            <div className="card sp-hint">
              <span className="small">{msg}</span>
              {!sp && d.viewing && <Link href="/spencer" className="small">Connect Spencer&rsquo;s sheet ›</Link>}
              {sp && <Link href="/week?tab=program" onClick={() => setSeg("program")} className="small">Program ›</Link>}
            </div>
          );
        })()}
        {d.viewing && <PlanPractices d={d} today={today} load={reload} />}
        {!items ? <p className="muted"><span className="spinner" />Loading…</p> : (
          <section className="ag-list">
            {Array.from({ length: 7 }, (_, i) => addDaysLocal(d.monday, i)).map((x) => {
              const its = items.filter((y) => y.date === x && (school || y.type !== "school"));
              const past = x < today;
              return (
                <div key={x} id={`ag-${x}`} className={`ag-day ${x === today ? "today" : ""} ${past ? "past" : ""}`}>
                  <div className="ag-head"><b>{D3[dow(x)]}</b><span>{short(x)}{x === today ? " · today" : ""}</span></div>
                  {its.length ? its.map((y) => <AgendaRow key={y.key} y={y} onHold={y.type === "sp" && !y.done ? () => setMove(y) : undefined} />) : <p className="small muted" style={{ margin: "2px 0 0" }}>Free</p>}
                </div>
              );
            })}
          </section>
        )}
        <p className="small muted">Tap a session for its plan, videos and notes. Hold a Spencer session to move it.</p>
      </>)}

      {seg === "log" && <Log today={today} />}
      {seg === "program" && <Program />}

      {menu === "menu" && (
        <Sheet title="Train" onClose={() => setMenu(null)}>
          <div className="card menu" style={{ margin: 0 }}>
            <button className="menu-row" onClick={() => setMenu("start")}><span>Start a session (not on the plan)</span><IconChevron size={18} /></button>
            <button className="menu-row" onClick={() => setMenu("usual")}><span>My usual schedule (school, gym, lessons)</span><IconChevron size={18} /></button>
            <button className="menu-row" onClick={() => setMenu("events")}><span>Tournaments &amp; showcases</span><IconChevron size={18} /></button>
            <button className="menu-row" onClick={() => setMenu("calendar")}><span>Put it on my iPhone calendar</span><IconChevron size={18} /></button>
            <Link className="menu-row" href="/spencer"><span>Spencer&rsquo;s plan {d.viewing ? "& setup" : ""}</span><IconChevron size={18} /></Link>
          </div>
        </Sheet>
      )}
      {menu === "usual" && <UsualWeekEditor user={d.athlete.id} name={d.athlete.name} parent={false} onClose={() => setMenu(null)} onSaved={reload} />}
      {menu === "events" && <Sheet title="Tournaments & showcases" onClose={() => setMenu(null)}><EventsCard /></Sheet>}
      {menu === "calendar" && <Sheet title="iPhone calendar" onClose={() => setMenu(null)}><CalendarLink athleteId={d.athlete.id} dad={false} /></Sheet>}
      {menu === "start" && <StartSession onClose={() => setMenu(null)} />}
      {move && <MoveDay current={move.date} ref_={move.key.slice(3)} moved={!!move.moved} athleteId={d.athlete.id} onClose={() => setMove(null)} onSaved={reload} />}
    </main>
  );
}

function AgendaRow({ y, onHold }: { y: AgendaItem; onHold?: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const start = () => { if (!onHold) return; held.current = false; timer.current = setTimeout(() => { held.current = true; navigator.vibrate?.(15); onHold(); }, 450); };
  const stop = () => { if (timer.current) clearTimeout(timer.current); };
  const inner = (<>
    <span className="at-when">{y.start ? fmtT(y.start) : y.type === "event" ? "All day" : "Any time"}</span>
    <span className={`at-bar t-${y.type}`} />
    <span className="at-t"><b>{y.title}{y.done && y.type !== "school" && y.type !== "event" ? " ✓" : ""}</b>{y.sub && <small>{y.sub}{y.moved ? " · moved" : ""}</small>}</span>
    {y.href && <IconChevron size={16} />}
  </>);
  if (!y.href) return <div className={`at-row ${y.type === "school" ? "school" : ""}`}>{inner}</div>;
  return (
    <Link href={y.href} className="at-row" onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onContextMenu={(e) => { if (onHold) e.preventDefault(); }}
      onClick={(e) => { if (held.current) { e.preventDefault(); held.current = false; } }}>{inner}</Link>
  );
}

function Log({ today }: { today: string }) {
  const [list, setList] = useState<PastItem[] | null>(null);
  useEffect(() => { api<{ past: PastItem[] }>(`/api/w?past=1&today=${today}`).then((r) => setList(r.past), () => setList([])); }, [today]);
  if (!list) return <p className="muted"><span className="spinner" />Loading…</p>;
  if (!list.length) return <p className="muted" style={{ marginTop: 14 }}>Nothing logged yet. Finished sessions show up here, week by week.</p>;
  const weeks = [...new Set(list.map((x) => mondayOf(x.date)))];
  return (
    <section style={{ marginTop: 12 }}>
      {weeks.map((m) => {
        const its = list.filter((x) => mondayOf(x.date) === m);
        return (
          <div key={m} className="card log-week">
            <div className="row between"><b>{m === mondayOf(today) ? "This week" : `Week of ${short(m)}`}</b>
              <span className="row" style={{ gap: 4 }}>{its.map((x, i) => <i key={i} className={`log-dot t-${x.type}`} />)}<span className="small muted" style={{ marginLeft: 6 }}>{its.length}</span></span></div>
            {its.map((x) => (
              <Link key={x.href + x.date} href={x.href} className="at-row">
                <span className="at-when">{D3[dow(x.date)]} {Number(x.date.slice(8))}</span><span className={`at-bar t-${x.type}`} />
                <span className="at-t"><b>{x.title}</b>{x.sub && <small>{x.sub}</small>}</span><IconChevron size={16} />
              </Link>
            ))}
          </div>
        );
      })}
    </section>
  );
}

type SpData = { connected: boolean; title?: string; days?: { n: number; title: string }[]; weeks?: number; progress?: { done: number; total: number; next: { week: number; day: number } | null; list: { week: number; day: number; done: boolean }[] }; sync?: { msg: string } | null };
function Program() {
  const [d, setD] = useState<SpData | null>(null);
  useEffect(() => { api<SpData>("/api/spencer").then(setD, () => setD({ connected: false })); }, []);
  if (!d) return <p className="muted"><span className="spinner" />Loading…</p>;
  if (!d.connected || !d.progress) return <p className="muted" style={{ marginTop: 14 }}>No program from Spencer yet.</p>;
  return (
    <section className="card" style={{ marginTop: 12 }}>
      <div className="row between"><b>{d.title}</b><span className="small muted">{d.progress.done}/{d.progress.total}</span></div>
      <div className="sp-grid" style={{ marginTop: 10 }}>
        <span />
        {d.days!.map((x) => <b key={x.n} className="small" style={{ textAlign: "center" }}>Day {x.n}</b>)}
        {Array.from({ length: d.weeks! }, (_, wi) => [
          <b key={`w${wi}`} className="small">Wk {wi + 1}</b>,
          ...d.days!.map((x) => {
            const s = d.progress!.list.find((y) => y.week === wi + 1 && y.day === x.n);
            const isNext = d.progress!.next?.week === wi + 1 && d.progress!.next?.day === x.n;
            return <Link key={`${wi}-${x.n}`} href={`/w/sp/w${wi + 1}d${x.n}`} className={`cell ${s?.done ? "done" : ""} ${isNext ? "next" : ""}`}>{s?.done ? "✓" : isNext ? "Next" : "·"}</Link>;
          }),
        ])}
      </div>
      <p className="small muted" style={{ margin: "10px 0 6px" }}>{d.days!.map((x) => `Day ${x.n}: ${x.title}`).join(" · ")}</p>
      {d.sync && <p className="small muted" style={{ margin: "0 0 6px" }}>Spencer&rsquo;s sheet: {d.sync.msg}</p>}
      <Link href="/spencer" className="small">Whole block, demos &amp; sheet ›</Link>
    </section>
  );
}

