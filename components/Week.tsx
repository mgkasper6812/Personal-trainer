"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import BackButton from "./BackButton";
import { api, localDate } from "@/lib/client";
import { addDaysLocal } from "@/lib/week-client";
import {
  DAY_SHORT, DOW, fmtRange, fmtTime, LOCATION_LABEL, LOCATION_SHORT, LOCATIONS, sessionTitle,
  type Block, type Location, type PracticeSettings, type Session, type Suggestion,
} from "@/lib/schedule";
import { blockText, DayEditor, ShiftReader, Sheet, UsualWeekEditor } from "./ScheduleEditor";
import SessionEditor, { DrillLibrary } from "./PracticeSession";
import TrainerImport from "./TrainerImport";
import RecordButton from "./ClipRecorder";
import CalendarLink from "./CalendarLink";
import { EventsCard } from "./Numbers";
import { Chips, Stepper } from "./ui";

type Slot = { key: string; week: number; day: number; title: string; lower: boolean; date: string; done: boolean; moved: boolean };
type Day = { date: string; athlete: Block[]; athleteChanged: boolean; parent: Block[]; parentChanged: boolean; homeWorkout: string | null; trainerRoutine: boolean; sunset: string; spencer: Slot[] };
type WeekRes = {
  me: { id: string; role: "parent" | "athlete" }; viewing?: boolean;
  athlete: { id: string; name: string }; parent: { id: string; name: string } | null;
  monday: string; days: Day[]; settings: PracticeSettings; sessions: Session[]; suggestions: Suggestion[];
  hasSchedule: boolean; parentHasSchedule: boolean;
  spencer: { title: string; done: number; total: number; next: { week: number; day: number; title: string } | null } | null;
  trainer: { title: string; notes: string; importedAt: string; sheetUrl: string | null; days: { dow: number; name: string }[] } | null;
};

const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export default function Week({ athleteParam }: { athleteParam: string | null }) {
  const [monday, setMonday] = useState<string | null>(null);
  const [d, setD] = useState<WeekRes | null>(null);
  const [err, setErr] = useState("");
  const [sheet, setSheet] = useState<null | { k: "usual"; parent: boolean } | { k: "day"; date: string; parent: boolean } | { k: "shifts" } | { k: "trainer"; sync: boolean }
    | { k: "session"; s: Session } | { k: "settings" } | { k: "drills" } | { k: "custom" } | { k: "move"; slot: Slot }>(null);
  const today = localDate();

  const load = useCallback(async () => {
    setErr("");
    try {
      const x = await api<WeekRes>(`/api/practice?today=${today}${monday ? `&week=${monday}` : ""}${athleteParam ? `&athlete=${athleteParam}` : ""}`);
      setD(x); if (!monday) setMonday(x.monday);
    } catch (e) { setErr((e as Error).message); }
  }, [monday, athleteParam, today]);
  useEffect(() => { load(); }, [load]);
  // Deep link: /week?session=<id> opens that session once loaded.
  useEffect(() => {
    if (!d) return;
    const id = new URLSearchParams(window.location.search).get("session");
    const s = id ? d.sessions.find((x) => x.id === id) : null;
    if (s) { setSheet({ k: "session", s }); window.history.replaceState(null, "", "/week"); }
  }, [d]);

  if (!d) return <main><BackButton fallback="/today" />{err ? <p className="error">{err}</p> : <p className="muted"><span className="spinner" />Loading…</p>}</main>;

  const dad = d.me.role === "parent";
  if (!dad) return <AthleteWeek d={d} today={today} load={load} setMonday={setMonday} err={err} />;
  const her = d.athlete.name;
  const dadName = dad ? "you" : d.parent?.name ?? "Dad";
  const planned = d.sessions.filter((s) => s.status !== "skipped");
  const need = Math.max(0, d.settings.perWeek - planned.length);
  const weekLabel = `${shortDate(d.monday)} – ${shortDate(addDaysLocal(d.monday, 6))}`;
  const thisWeek = d.monday <= today && today <= addDaysLocal(d.monday, 6);

  async function pick(s: { date: string; start: string; location: Location }) {
    try {
      const r = await api<{ session: Session }>(`/api/practice?athlete=${d!.athlete.id}`, { body: { action: "pick", ...s } });
      await load(); setSheet({ k: "session", s: r.session });
    } catch (e) { setErr((e as Error).message); }
  }

  return (
    <main className="week-page">
      <BackButton fallback="/today" />
      <header className="row between" style={{ marginTop: 6 }}>
        <div>
          <div className="eyebrow">{thisWeek ? "This week" : "Week of"}</div>
          <h1 style={{ margin: "2px 0 0" }}>{dad ? `${her}'s week` : "My week"}</h1>
        </div>
        <div className="row week-nav" style={{ gap: 4 }}>
          <button aria-label="Previous week" onClick={() => setMonday(addDaysLocal(d.monday, -7))}>‹</button>
          <span className="small">{weekLabel}</span>
          <button aria-label="Next week" onClick={() => setMonday(addDaysLocal(d.monday, 7))}>›</button>
        </div>
      </header>
      <div className="week-links"><Link href={`/clips?user=${d.athlete.id}`}>{her}&rsquo;s videos</Link><Link href={`/spencer?user=${d.athlete.id}`}>Spencer&rsquo;s plan</Link></div>
      {err && <p className="error">{err}</p>}
      {!dad && <Link href="/routines" className="week-link">My routines &amp; training plan <span>›</span></Link>}

      {!d.hasSchedule && (
        <section className="card setup-card">
          <h2 style={{ marginTop: 0 }}>Start with {dad ? `${her}'s` : "your"} usual week</h2>
          <p className="small muted">School, work and Thursday gym with the trainer. Practice times are suggested around it.</p>
          <button className="primary wide" onClick={() => setSheet({ k: "usual", parent: false })}>Set the usual week</button>
        </section>
      )}

      {/* ---- Practice with Dad ---- */}
      <div className="section-label row between"><span>Practice with {dad ? her : "Dad"} · {planned.length}/{d.settings.perWeek}</span>
        <button className="link small" onClick={() => setSheet({ k: "settings" })}>Settings</button></div>
      <section className="practice-list">
        {d.sessions.map((s) => (
          <button key={s.id} className={`practice-card ${s.status}`} onClick={() => setSheet({ k: "session", s })}>
            <div className="pc-when"><b>{DAY_SHORT[DOW(s.date)]}</b><span>{fmtTime(s.start)}</span></div>
            <div className="pc-main">
              <b>{sessionTitle(s)}</b>
              <span className="small muted">{LOCATION_SHORT[s.location]} · {s.minutes} min · {s.plan?.exercises.length ? `${s.plan.exercises.length} drills` : "No plan yet"}</span>
            </div>
            <span className={`pill ${s.status === "done" ? "green" : s.status === "skipped" ? "" : s.plan?.exercises.length ? "green" : "yellow"}`}>
              {s.status === "done" ? "Done" : s.status === "skipped" ? "Skipped" : s.plan?.exercises.length ? "Ready" : "Plan it"}</span>
          </button>
        ))}
        {need > 0 && d.suggestions.length > 0 && <div className="small muted" style={{ margin: "4px 2px 8px" }}>Suggested times — both of you are free{dad && !d.parentHasSchedule ? " (add your work hours to sharpen these)" : ""}:</div>}
        {need > 0 && d.suggestions.map((g) => (
          <div key={g.date} className="suggest-card">
            <div className="pc-when"><b>{DAY_SHORT[DOW(g.date)]}</b><span>{shortDate(g.date)}</span></div>
            <div className="pc-main">
              <b>{fmtTime(g.start)}–{fmtTime(g.end)} · {LOCATION_SHORT[g.location]}</b>
              <span className="small muted">{g.reasons.join(" · ")}</span>
            </div>
            <button className="primary" onClick={() => pick(g)}>Pick</button>
          </div>
        ))}
        {need > 0 && !d.suggestions.length && <p className="small muted">No shared open time left this week{!d.hasSchedule ? " — set the usual week first" : ""}.</p>}
        <div className="row" style={{ gap: 8 }}>
          <button className="small" style={{ flex: 1 }} onClick={() => setSheet({ k: "custom" })}>+ Pick another time</button>
          <button className="small" style={{ flex: 1 }} onClick={() => setSheet({ k: "drills" })}>Drill library</button>
        </div>
      </section>

      {/* ---- The week, day by day ---- */}
      <div className="section-label">Day by day</div>
      <section className="week-days">
        {d.days.map((x) => {
          const ss = d.sessions.filter((s) => s.date === x.date && s.status !== "skipped");
          return (
            <div key={x.date} className={`wday ${x.date === today ? "today" : ""}`}>
              <div className="wday-head">
                <b>{DAY_SHORT[DOW(x.date)]}</b><span className="small muted">{shortDate(x.date)}</span>
                <button className="link small" style={{ marginLeft: "auto" }} onClick={() => setSheet({ k: "day", date: x.date, parent: false })}>Edit{x.athleteChanged ? " · changed" : ""}</button>
              </div>
              <div className="wday-items">
                {x.athlete.map((b, i) => <span key={i} className={`wchip k-${b.kind}`}>{blockText(b)}</span>)}
                {x.spencer.map((sl) => (
                  <button key={sl.key} className={`wchip k-workout trainer ${sl.done ? "done" : ""}`} onClick={() => { window.location.href = `/w/sp/${sl.key}?user=${d.athlete.id}`; }}>
                    {sl.done ? "✓ " : ""}Spencer · Wk {sl.week} Day {sl.day} · {sl.lower ? "Lower" : "Upper"}{sl.moved ? " (moved)" : ""}
                  </button>
                ))}
                {x.homeWorkout && <span className={`wchip k-workout ${x.trainerRoutine ? "trainer" : ""}`}>{x.trainerRoutine ? "Trainer · " : ""}{x.homeWorkout}</span>}
                {ss.map((s) => <button key={s.id} className="wchip k-practice" onClick={() => setSheet({ k: "session", s })}>Practice {fmtTime(s.start)} · {LOCATION_SHORT[s.location]}</button>)}
                {!x.athlete.length && !x.homeWorkout && !ss.length && !x.spencer.length && <span className="small muted">Free</span>}
              </div>
              {dad && x.parent.length > 0 && <div className="small muted" style={{ marginTop: 4 }}>You: {x.parent.map(blockText).join(", ")}</div>}
            </div>
          );
        })}
      </section>
      <div className="row" style={{ gap: 8, marginBottom: 14 }}>
        <button className="small" style={{ flex: 1 }} onClick={() => setSheet({ k: "usual", parent: false })}>{dad ? `${her}'s` : "My"} usual week</button>
        <button className="small" style={{ flex: 1 }} onClick={() => setSheet({ k: "shifts" })}>Work shifts from screenshot</button>
      </div>
      {dad && <button className="small wide" style={{ marginBottom: 14 }} onClick={() => setSheet({ k: "usual", parent: true })}>Your availability (work hours)</button>}

      {/* ---- Trainer ---- */}
      <div className="section-label">{d.spencer ? "Spencer's plan" : "Trainer's home plan"}</div>
      <section className="card">
        {d.spencer ? (<>
          <div className="row between"><b>{d.spencer.title}</b><span className="small muted">{d.spencer.done}/{d.spencer.total} done</span></div>
          <p className="small muted" style={{ margin: "6px 0" }}>{d.spencer.next ? `Next: Week ${d.spencer.next.week} Day ${d.spencer.next.day} — ${d.spencer.next.title}. ` : "Block finished. "}Sessions are pencilled in around school, team practice and practice with {dad ? "you" : "Dad"}, in order, never two lower-body days in a row. Tap one to move it.</p>
          <Link href={dad ? `/spencer?user=${d.athlete.id}` : "/spencer"} className="small">Whole block, demos &amp; sheet →</Link>
        </>) : d.trainer ? (<>
          <div className="row between"><b>{d.trainer.title}</b><span className="small muted">Updated {shortDate(d.trainer.importedAt.slice(0, 10))}</span></div>
          <ul className="plain-list" style={{ margin: "8px 0" }}>
            {d.trainer.days.map((t) => <li key={t.dow}><b>{DAY_SHORT[t.dow]}</b> · {t.name}</li>)}
            {!d.trainer.days.length && <li className="small muted">No days set — find his routines on the Train tab.</li>}
          </ul>
          {d.trainer.notes && <p className="small muted">{d.trainer.notes}</p>}
          <div className="row" style={{ gap: 8 }}>
            {d.trainer.sheetUrl && <button className="primary" style={{ flex: 1 }} onClick={() => setSheet({ k: "trainer", sync: true })}>Pull latest</button>}
            <button style={{ flex: 1 }} onClick={() => setSheet({ k: "trainer", sync: false })}>{d.trainer.sheetUrl ? "Change source" : "Update"}</button>
          </div>
          <Link href={dad ? `/routines?user=${d.athlete.id}` : "/routines"} className="small" style={{ display: "block", marginTop: 10 }}>See his routines →</Link>
        </>) : (<>
          <p className="small muted" style={{ marginTop: 0 }}>He leads her strength work. Link his Google Sheet and his workouts land on her days, ready to log.</p>
          <button className="primary wide" onClick={() => setSheet({ k: "trainer", sync: false })}>Link his sheet</button>
        </>)}
      </section>

      <PastList athleteId={d.athlete.id} today={today} dad />
      <CalendarLink athleteId={d.athlete.id} dad />

      {/* ---- Sheets ---- */}
      {sheet?.k === "usual" && <UsualWeekEditor user={sheet.parent ? d.me.id : d.athlete.id} name={her} parent={sheet.parent} onClose={() => setSheet(null)} onSaved={load} />}
      {sheet?.k === "day" && (() => { const x = d.days.find((y) => y.date === sheet.date)!; return (
        <DayEditor user={d.athlete.id} name={her} date={x.date} blocks={x.athlete} changed={x.athleteChanged} onClose={() => setSheet(null)} onSaved={load} />); })()}
      {sheet?.k === "shifts" && <ShiftReader user={d.athlete.id} name={dad ? her : "your"} weekStart={d.monday} onClose={() => setSheet(null)} onSaved={load} />}
      {sheet?.k === "trainer" && <TrainerImport athleteId={d.athlete.id} name={her} initialUrl={d.trainer?.sheetUrl} sync={sheet.sync} onClose={() => setSheet(null)} onSaved={load} />}
      {sheet?.k === "session" && <SessionEditor key={sheet.s.id} athleteId={d.athlete.id} initial={sheet.s} canStart={!dad} readOnly={!dad} onClose={() => setSheet(null)} onChanged={load} />}
      {sheet?.k === "drills" && <DrillLibrary athleteId={d.athlete.id} onClose={() => setSheet(null)} />}
      {sheet?.k === "settings" && <PracticeSettingsSheet athleteId={d.athlete.id} s={d.settings} dadName={dadName} onClose={() => setSheet(null)} onSaved={load} />}
      {sheet?.k === "move" && <MoveSheet slot={sheet.slot} days={d.days} today={today} athleteId={d.athlete.id} onClose={() => setSheet(null)} onSaved={load} />}
      {sheet?.k === "custom" && <CustomPick days={d.days} minutes={d.settings.minutes} today={today} onPick={(x) => { setSheet(null); pick(x); }} onClose={() => setSheet(null)} />}
    </main>
  );
}

function PracticeSettingsSheet({ athleteId, s, dadName, onClose, onSaved }: { athleteId: string; s: PracticeSettings; dadName: string; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState(s);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await api(`/api/practice?athlete=${athleteId}`, { body: { action: "settings", settings: v } }); onSaved(); onClose(); } catch { setBusy(false); }
  }
  return (
    <Sheet title="Practice settings" onClose={onClose}>
      <label className="small">Sessions per week<Stepper value={v.perWeek} min={1} max={5} onChange={(x) => setV({ ...v, perWeek: x ?? 2 })} /></label>
      <label className="small" style={{ marginTop: 10 }}>Usual length<Stepper value={v.minutes} step={15} min={30} max={180} unit="min" onChange={(x) => setV({ ...v, minutes: x ?? 60 })} /></label>
      <div className="field-label" style={{ marginTop: 12 }}>Where you can practice</div>
      <Chips multi options={LOCATIONS} value={v.locations} labels={LOCATION_LABEL} onChange={(x) => setV({ ...v, locations: x as Location[] })} />
      <div className="field-label" style={{ marginTop: 12 }}>Look for times — school days</div>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <input type="time" aria-label="Weekday from" value={v.weekday[0]} onChange={(e) => setV({ ...v, weekday: [e.target.value, v.weekday[1]] })} />
        <span className="muted">–</span>
        <input type="time" aria-label="Weekday to" value={v.weekday[1]} onChange={(e) => setV({ ...v, weekday: [v.weekday[0], e.target.value] })} />
      </div>
      <div className="field-label" style={{ marginTop: 12 }}>Weekends</div>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <input type="time" aria-label="Weekend from" value={v.weekend[0]} onChange={(e) => setV({ ...v, weekend: [e.target.value, v.weekend[1]] })} />
        <span className="muted">–</span>
        <input type="time" aria-label="Weekend to" value={v.weekend[1]} onChange={(e) => setV({ ...v, weekend: [v.weekend[0], e.target.value] })} />
      </div>
      <p className="small muted">Suggestions avoid school, work, her gym day and {dadName === "you" ? "your" : `${dadName}'s`} work hours, and prefer daylight for field work.</p>
      <button className="primary wide" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save"}</button>
    </Sheet>
  );
}

function CustomPick({ days, minutes, today, onPick, onClose }: { days: Day[]; minutes: number; today: string; onPick: (x: { date: string; start: string; location: Location }) => void; onClose: () => void }) {
  const open = days.filter((x) => x.date >= today);
  const [date, setDate] = useState(open[0]?.date ?? days[0].date);
  const [start, setStart] = useState("17:30");
  const [loc, setLoc] = useState<Location>("home");
  const day = days.find((x) => x.date === date);
  const end = (() => { const m = Number(start.slice(0, 2)) * 60 + Number(start.slice(3)) + minutes; return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; })();
  const clash = day?.athlete.find((b) => b.start < end && b.end > start);
  return (
    <Sheet title="Pick a time" onClose={onClose}>
      <Chips options={(open.length ? open : days).map((x) => x.date)} value={date} labels={Object.fromEntries(days.map((x) => [x.date, `${DAY_SHORT[DOW(x.date)]} ${shortDate(x.date)}`]))} onChange={(v) => setDate(v as string)} />
      <label className="small" style={{ marginTop: 10 }}>Starts<input type="time" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} /></label>
      <div className="field-label" style={{ marginTop: 10 }}>Where</div>
      <Chips options={LOCATIONS} value={loc} labels={LOCATION_LABEL} onChange={(v) => setLoc(v as Location)} />
      {clash && <p className="small warn">Overlaps {blockText(clash)}.</p>}
      {day && <p className="small muted">{fmtRange({ start, end })} · sunset about {fmtTime(day.sunset)}</p>}
      <button className="primary wide" onClick={() => onPick({ date, start, location: loc })}>Add practice</button>
    </Sheet>
  );
}

function MoveSheet({ slot, days, today, athleteId, onClose, onSaved }: { slot: Slot; days: Day[]; today: string; athleteId: string; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  async function move(date: string | null) {
    setBusy(true);
    try { await api(`/api/spencer?user=${athleteId}`, { body: { action: "move", session: slot.key, date } }); onSaved(); onClose(); } catch { setBusy(false); }
  }
  return (
    <Sheet title={`Week ${slot.week} · Day ${slot.day}`} onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>{slot.title}. Move it to:</p>
      <div className="chips">
        {days.filter((x) => x.date >= today).map((x) => (
          <button key={x.date} disabled={busy} className={`chip ${x.date === slot.date ? "on" : ""}`} onClick={() => move(x.date)}>
            {DAY_SHORT[DOW(x.date)]} {shortDate(x.date)}{x.spencer.some((y) => y.key !== slot.key) ? " ·" : ""}
          </button>
        ))}
      </div>
      <p className="small muted">Days with a dot already have a Spencer session.</p>
      {slot.moved && <button className="wide" disabled={busy} onClick={() => move(null)}>Back to the suggested day</button>}
      <Link href="/spencer" className="small" style={{ display: "block", marginTop: 10 }}>See the session →</Link>
    </Sheet>
  );
}

// ---------- her view: one list, day by day; practices with Dad are read-only

const KIND_TITLE: Record<string, string> = { school: "School", work: "Work", trainer: "Gym with Spencer", team: "Team practice", lesson: "Lesson", busy: "Busy" };
type Item = { sort: string; time: string; title: string; sub?: string; cls: string; onClick?: () => void; extra?: React.ReactNode; done?: boolean };

function AthleteWeek({ d, today, load, setMonday, err }: { d: WeekRes; today: string; load: () => void; setMonday: (m: string) => void; err: string }) {
  const [sheet, setSheet] = useState<null | { k: "session"; s: Session } | { k: "move"; slot: Slot } | { k: "usual" } | { k: "day"; date: string }>(null);
  const weekLabel = `${shortDate(d.monday)} – ${shortDate(addDaysLocal(d.monday, 6))}`;
  const thisWeek = d.monday <= today && today <= addDaysLocal(d.monday, 6);
  useEffect(() => { if (thisWeek) setTimeout(() => document.getElementById(`day-${today}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 150); }, [thisWeek, today]);

  const itemsFor = (x: Day): Item[] => {
    const past = x.date < today;
    const go = (href: string) => () => { window.location.href = href; };
    const items: Item[] = x.athlete.map((b) => ({
      sort: b.start, time: fmtRange(b), title: b.kind === "trainer" ? b.label || KIND_TITLE.trainer : b.label && b.kind !== "school" ? b.label : KIND_TITLE[b.kind] ?? b.kind, cls: `k-${b.kind}`,
      sub: b.kind === "trainer" ? (x.date <= today ? "Videos & notes" : undefined) : undefined,
      onClick: b.kind === "trainer" ? go(`/w/gym/${x.date}`) : undefined,
    }));
    for (const sl of x.spencer) items.push({
      sort: "99", time: "", title: `Spencer at home · Wk ${sl.week} Day ${sl.day}`, sub: `${sl.lower ? "Lower" : "Upper"}${sl.done ? " · done ✓" : sl.moved ? " · moved" : ""}`,
      cls: "k-workout", done: sl.done, onClick: go(`/w/sp/${sl.key}`),
    });
    for (const s of d.sessions.filter((y) => y.date === x.date && y.status !== "skipped")) items.push({
      sort: s.start, time: fmtTime(s.start), title: `Practice with Dad · ${LOCATION_SHORT[s.location]}`,
      sub: `${s.minutes} min${s.plan?.exercises.length ? ` · ${s.plan.exercises.length} drills` : ""}${s.status === "done" ? " · done ✓" : ""}`, cls: "k-practice", done: s.status === "done",
      onClick: go(`/w/practice/${s.date}.${s.id}`),
    });
    return items.sort((a, b) => a.sort.localeCompare(b.sort));
  };

  return (
    <main className="week-page">
      <BackButton fallback="/today" />
      <header className="row between" style={{ marginTop: 6 }}>
        <div><div className="eyebrow">{thisWeek ? "This week" : "Week of"}</div><h1 style={{ margin: "2px 0 0" }}>My week</h1></div>
        <div className="row week-nav" style={{ gap: 4 }}>
          <button aria-label="Previous week" onClick={() => setMonday(addDaysLocal(d.monday, -7))}>‹</button>
          <span className="small">{weekLabel}</span>
          <button aria-label="Next week" onClick={() => setMonday(addDaysLocal(d.monday, 7))}>›</button>
        </div>
      </header>
      {d.spencer && <Link href="/spencer" className="week-link" style={{ marginTop: 10 }}>Spencer&rsquo;s plan · {d.spencer.done}/{d.spencer.total} done <span>›</span></Link>}
      {d.viewing && <PlanPractices d={d} today={today} load={load} />}
      {err && <p className="error">{err}</p>}
      <section className="aw-list">
        {d.days.map((x) => {
          const items = itemsFor(x);
          return (
            <div key={x.date} id={`day-${x.date}`} className={`aw-day ${x.date === today ? "today" : ""} ${x.date < today ? "past" : ""}`}>
              <div className="aw-head"><b>{DAY_SHORT[DOW(x.date)]}</b><span className="small muted">{shortDate(x.date)}{x.date === today ? " · today" : ""}</span></div>
              {items.length ? items.map((it, i) => (
                <div key={i} className={`aw-item ${it.cls} ${it.done ? "done" : ""}`}>
                  {it.onClick
                    ? <button className="aw-main" onClick={it.onClick}><span className="aw-time">{it.time}</span><span className="aw-title">{it.title}{it.sub && <small>{it.sub}</small>}</span><span className="aw-chev">›</span></button>
                    : <div className="aw-main"><span className="aw-time">{it.time}</span><span className="aw-title">{it.title}{it.sub && <small>{it.sub}</small>}</span></div>}
                  {it.extra}
                </div>
              )) : <p className="small muted" style={{ margin: "4px 0 0" }}>Free</p>}
            </div>
          );
        })}
      </section>
      <div className="row" style={{ gap: 8, margin: "12px 0" }}>
        <button className="small" style={{ flex: 1 }} onClick={() => setSheet({ k: "usual" })}>Edit my usual schedule</button>
      </div>
      <PastList athleteId={d.athlete.id} today={today} dad={false} />
      <EventsCard />
      <CalendarLink athleteId={d.athlete.id} dad={false} />
      <p className="small muted">Tap anything for its page: plan, videos, notes. Practices are planned by Dad; Spencer&rsquo;s home sessions are pencilled in around school and the gym.</p>
      {sheet?.k === "session" && <SessionEditor key={sheet.s.id} athleteId={d.athlete.id} initial={sheet.s} canStart readOnly onClose={() => setSheet(null)} onChanged={load} />}
      {sheet?.k === "move" && <MoveSheet slot={sheet.slot} days={d.days} today={today} athleteId={d.athlete.id} onClose={() => setSheet(null)} onSaved={load} />}
      {sheet?.k === "usual" && <UsualWeekEditor user={d.athlete.id} name={d.athlete.name} parent={false} onClose={() => setSheet(null)} onSaved={load} />}
    </main>
  );
}

type Past = { href: string; date: string; title: string; sub: string; type: string };
function PastList({ athleteId, today, dad }: { athleteId: string; today: string; dad: boolean }) {
  const [list, setList] = useState<Past[] | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => { api<{ past: Past[] }>(`/api/w?past=1&today=${today}${dad ? `&user=${athleteId}` : ""}`).then((r) => setList(r.past), () => setList([])); }, [athleteId, today, dad]);
  if (!list?.length) return null;
  const shown = all ? list : list.slice(0, 8);
  const withUser = (h: string) => (dad ? `${h}${h.includes("?") ? "&" : "?"}user=${athleteId}` : h);
  return (<>
    <div className="section-label">Past</div>
    <section className="card aw-past">
      {shown.map((x) => (
        <Link key={x.href + x.date} href={withUser(x.href)} className={`aw-item k-${x.type === "gym" ? "trainer" : x.type === "sp" ? "workout" : x.type === "practice" ? "practice" : "busy"}`}>
          <span className="aw-main"><span className="aw-time">{DAY_SHORT[DOW(x.date)]} {shortDate(x.date)}</span><span className="aw-title">{x.title}<small>{x.sub}</small></span><span className="aw-chev">›</span></span>
        </Link>
      ))}
      {list.length > 8 && <button className="link small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>}
    </section>
  </>);
}

/** Dad's practice planning, shown inside her Week while he's viewing her app. */
function PlanPractices({ d, today, load }: { d: WeekRes; today: string; load: () => void }) {
  const [sheet, setSheet] = useState<null | "settings" | "drills" | "custom">(null);
  const [err, setErr] = useState("");
  const planned = d.sessions.filter((s) => s.status !== "skipped");
  const need = Math.max(0, d.settings.perWeek - planned.length);
  async function pick(x: { date: string; start: string; location: Location }) {
    try {
      const r = await api<{ session: Session }>(`/api/practice`, { body: { action: "pick", ...x } });
      window.location.href = `/w/practice/${r.session.date}.${r.session.id}`;
    } catch (e) { setErr((e as Error).message); }
  }
  return (
    <section className="card plan-practices">
      <div className="row between"><h2 style={{ margin: 0 }}>Plan practices · {planned.length}/{d.settings.perWeek}</h2><span className="pill">Dad only</span></div>
      <p className="small muted" style={{ margin: "4px 0 10px" }}>{need ? "Suggested times when you're both free:" : "This week is planned. Tap a practice below to edit it."}</p>
      {err && <p className="error">{err}</p>}
      {need > 0 && d.suggestions.map((g) => (
        <div key={g.date} className="suggest-card">
          <div className="pc-when"><b>{DAY_SHORT[DOW(g.date)]}</b><span>{shortDate(g.date)}</span></div>
          <div className="pc-main"><b>{fmtTime(g.start)}–{fmtTime(g.end)} · {LOCATION_SHORT[g.location]}</b><span className="small muted">{g.reasons.join(" · ")}</span></div>
          <button className="primary" onClick={() => pick(g)}>Pick</button>
        </div>
      ))}
      <div className="row" style={{ gap: 8 }}>
        <button className="small" style={{ flex: 1 }} onClick={() => setSheet("custom")}>+ Another time</button>
        <button className="small" style={{ flex: 1 }} onClick={() => setSheet("drills")}>Drill library</button>
        <button className="small" style={{ flex: 1 }} onClick={() => setSheet("settings")}>Settings</button>
      </div>
      {sheet === "settings" && <PracticeSettingsSheet athleteId={d.athlete.id} s={d.settings} dadName="you" onClose={() => setSheet(null)} onSaved={load} />}
      {sheet === "drills" && <DrillLibrary athleteId={d.athlete.id} onClose={() => setSheet(null)} />}
      {sheet === "custom" && <CustomPick days={d.days} minutes={d.settings.minutes} today={today} onPick={(x) => { setSheet(null); pick(x); }} onClose={() => setSheet(null)} />}
    </section>
  );
}
