"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { AgendaItem } from "@/lib/session-page";
import { addDaysLocal } from "@/lib/week-client";
import CalendarLink from "./CalendarLink";
import { EventsCard } from "./Numbers";
import { Sheet, UsualWeekEditor } from "./ScheduleEditor";
import StartSession from "./StartSession";
import ActivityLog from "./ActivityLog";
import { PlanPractices, type WeekRes } from "./Week";
import { ConfirmMove, MoveDay } from "./WorkoutPage";
import { IconChevron } from "./icons";

const D3 = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const D1 = ["S", "M", "T", "W", "T", "F", "S"];
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const fmtT = (t: string | null) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`; };
const dow = (d: string) => new Date(`${d}T12:00:00`).getDay();

/** Her Train tab: Plan (week strip + agenda), Log (every past session, week by week), Program (Spencer's block). */
export default function Train({ d, today, load, setMonday, err }: { d: WeekRes; today: string; load: () => void; setMonday: (m: string) => void; err: string }) {
  const [seg, setSeg] = useState<"plan" | "log" | "program">("plan");
  const [items, setItems] = useState<AgendaItem[] | null>(null);
  const [school, setSchool] = useState(false);
  const [menu, setMenu] = useState<null | "menu" | "usual" | "events" | "calendar" | "start">(null);
  const [move, setMove] = useState<AgendaItem | null>(null);
  const [drop, setDrop] = useState<{ y: AgendaItem; date: string } | null>(null);
  const drag = useDragMove<AgendaItem>(today, (y, date) => (date && date !== y.date ? setDrop({ y, date }) : setMove(y)));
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
                <button key={x} data-drop={x >= today ? x : undefined} className={`${x === today ? "on" : ""} ${drag.over === x ? "drop-over" : ""}`} onClick={() => document.getElementById(`ag-${x}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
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
        {d.viewing ? <PlanPractices d={d} today={today} load={reload} />
          : <Link href="/practices" className="week-link">Practices: add drills, tee work, repeat weekly <span>›</span></Link>}
        {!items ? <p className="muted"><span className="spinner" />Loading…</p> : (
          <section className="ag-list">
            {Array.from({ length: 7 }, (_, i) => addDaysLocal(d.monday, i)).map((x) => {
              const its = items.filter((y) => y.date === x && (school || y.type !== "school"));
              const past = x < today;
              return (
                <div key={x} id={`ag-${x}`} data-drop={past ? undefined : x} className={`ag-day ${x === today ? "today" : ""} ${past ? "past" : ""} ${drag.over === x ? "drop-over" : ""} ${drag.item?.date === x ? "drop-from" : ""}`}>
                  <div className="ag-head"><b>{D3[dow(x)]}</b><span>{short(x)}{x === today ? " · today" : ""}</span></div>
                  {its.length ? its.map((y) => <AgendaRow key={y.key} y={y} dragging={drag.item?.key === y.key} onHold={y.type === "sp" && !y.done ? (pt) => drag.start(y, pt) : undefined} />) : <p className="small muted" style={{ margin: "2px 0 0" }}>Free</p>}
                </div>
              );
            })}
          </section>
        )}
        <p className="small muted">Tap a session for its plan, videos and notes. Hold a Spencer session, then drag it to another day.</p>
        {drag.item && <div className="drag-ghost" style={{ left: drag.pt.x, top: drag.pt.y }}>{drag.item.title}{drag.over && drag.over !== drag.item.date ? ` → ${D3[dow(drag.over)]} ${short(drag.over)}` : ""}</div>}
      </>)}

      {seg === "log" && <ActivityLog />}
      {seg === "program" && <Program />}

      {menu === "menu" && (
        <Sheet title="Train" onClose={() => setMenu(null)}>
          <div className="card menu" style={{ margin: 0 }}>
            <Link className="menu-row" href="/practices"><span>Practices &amp; saved drills</span><IconChevron size={18} /></Link>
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
      {drop && <ConfirmMove ref_={drop.y.key.slice(3)} date={drop.date} athleteId={d.athlete.id} onClose={() => setDrop(null)} onSaved={reload} />}
      {move && <MoveDay current={move.date} ref_={move.key.slice(3)} moved={!!move.moved} athleteId={d.athlete.id} onClose={() => setMove(null)} onSaved={reload} />}
    </main>
  );
}

function AgendaRow({ y, onHold, dragging }: { y: AgendaItem; onHold?: (pt: { x: number; y: number }) => void; dragging?: boolean }) {
  const hold = useHold<HTMLAnchorElement>(onHold);
  const inner = (<>
    <span className="at-when">{y.start ? fmtT(y.start) : y.type === "event" ? "All day" : "Any time"}</span>
    <span className={`at-bar t-${y.type}`} />
    <span className="at-t"><b>{y.title}{y.done && y.type !== "school" && y.type !== "event" ? " ✓" : ""}</b>{y.sub && <small>{y.sub}{y.moved ? " · moved" : ""}</small>}</span>
    {y.href && <IconChevron size={16} />}
  </>);
  if (!y.href) return <div className={`at-row ${y.type === "school" ? "school" : ""}`}>{inner}</div>;
  return (
    <Link href={y.href} {...hold} className={`at-row ${onHold ? "draggable" : ""} ${dragging ? "dragging" : ""}`}>{inner}</Link>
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


/**
 * Hold-and-drag for her sessions: after the hold, the finger carries the session; the day under it lights up
 * (agenda days and the week strip are drop targets), the page scrolls near the edges, and letting go asks to confirm.
 * Letting go on the same day (or off any day) opens the day picker instead.
 */
export function useDragMove<T extends { key: string; date: string; title: string }>(today: string, onDrop: (y: T, date: string | null) => void) {
  const [item, setItem] = useState<T | null>(null);
  const [pt, setPt] = useState({ x: 0, y: 0 });
  const [over, setOver] = useState<string | null>(null);
  const live = useRef<{ item: T; x: number; y: number; over: string | null } | null>(null);
  const cb = useRef(onDrop); cb.current = onDrop;
  const hit = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest("[data-drop]") as HTMLElement | null;
    const d = el?.dataset.drop ?? null;
    return d && d >= today ? d : null;
  };
  useEffect(() => {
    if (!item) return;
    let raf = 0;
    const moveTo = (x: number, y: number) => { const l = live.current; if (!l) return; l.x = x; l.y = y; l.over = hit(x, y); setPt({ x, y }); setOver(l.over); };
    const tm = (e: TouchEvent) => { e.preventDefault(); const t = e.touches[0]; if (t) moveTo(t.clientX, t.clientY); };
    const pm = (e: PointerEvent | MouseEvent) => { if (!("pointerType" in e) || e.pointerType === "mouse") moveTo(e.clientX, e.clientY); };
    const end = () => { const l = live.current; live.current = null; setItem(null); setOver(null); if (l) cb.current(l.item, l.over); };
    const tick = () => {
      const l = live.current;
      if (l) {
        const edge = l.y < 90 ? -12 : l.y > window.innerHeight - 150 ? 12 : 0;
        if (edge) { window.scrollBy(0, edge); l.over = hit(l.x, l.y); setOver(l.over); }
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener("touchmove", tm, { passive: false });
    window.addEventListener("pointermove", pm); window.addEventListener("mousemove", pm);
    window.addEventListener("touchend", end); window.addEventListener("touchcancel", end); window.addEventListener("pointerup", end); window.addEventListener("mouseup", end);
    document.documentElement.classList.add("is-dragging");
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("touchmove", tm); window.removeEventListener("pointermove", pm); window.removeEventListener("mousemove", pm);
      window.removeEventListener("touchend", end); window.removeEventListener("touchcancel", end); window.removeEventListener("pointerup", end); window.removeEventListener("mouseup", end);
      document.documentElement.classList.remove("is-dragging");
    };
  }, [item]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    item, pt, over,
    start: (y: T, p: { x: number; y: number }) => { live.current = { item: y, x: p.x, y: p.y, over: y.date }; setPt(p); setOver(y.date); setItem(y); },
  };
}

/**
 * Press-and-hold on a link or button (for dragging). Returns props to spread on it. Phones decide at touchstart whether a
 * touch may scroll, so the element gets a non-passive touchmove listener from the start, blocking scroll only once held;
 * the browser's own link dragging is off, and the tap that ends a hold doesn't navigate.
 */
export function useHold<E extends HTMLElement>(onHold?: (pt: { x: number; y: number }) => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const at = useRef({ x: 0, y: 0 });
  const el = useRef<E | null>(null);
  const cb = useRef(onHold); cb.current = onHold;
  const on = !!onHold;
  useEffect(() => {
    const a = el.current; if (!a || !on) return;
    const tm = (e: TouchEvent) => { if (held.current) e.preventDefault(); };
    a.addEventListener("touchmove", tm, { passive: false });
    return () => a.removeEventListener("touchmove", tm);
  }, [on]);
  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  if (!on) return { ref: el };
  return {
    ref: el, draggable: false,
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onPointerDown: (e: React.PointerEvent) => {
      held.current = false; at.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => { held.current = true; navigator.vibrate?.(15); cb.current?.(at.current); }, 400);
    },
    onPointerMove: (e: React.PointerEvent) => { if (timer.current && Math.hypot(e.clientX - at.current.x, e.clientY - at.current.y) > 10) stop(); },
    onPointerUp: stop, onPointerCancel: stop,
    onClickCapture: (e: React.MouseEvent) => { if (held.current) { e.preventDefault(); e.stopPropagation(); held.current = false; } },
  };
}
