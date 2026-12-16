"use client";
import { useCallback, useEffect, useState } from "react";
import BackButton from "./BackButton";
import { api, localDate } from "@/lib/client";
import { getExercise, type Exercise } from "@/lib/exercises";
import {
  DAY_SHORT, DOW, fmtTime, FOCUSES, LOCATION_LABEL, LOCATION_SHORT, LOCATIONS, repeatText, sessionTitle,
  type Location, type PracticeTemplate, type Session,
} from "@/lib/schedule";
import type { RoutineExercise } from "@/lib/schemas";
import SessionEditor, { DrillLibrary } from "./PracticeSession";
import { ExerciseListEditor, newTarget } from "./RoutineEditor";
import { Sheet } from "./ScheduleEditor";
import { Chips, Segmented, Stepper } from "./ui";

type Hub = {
  me: { id: string; dad: boolean; viewing: boolean; by: string }; athlete: { id: string; name: string };
  templates: PracticeTemplate[]; upcoming: Session[]; recent: Session[];
};
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const FOCUS_OF: Record<string, string> = { hitting: "Hitting", fielding: "Fielding", throwing: "Throwing / long toss", speed: "Base running" };
const focusFrom = (ex: RoutineExercise[]) => [...new Set(ex.flatMap((e) => (getExercise(e.exerciseId)?.tags ?? []).map((t) => FOCUS_OF[t]).filter(Boolean)))].slice(0, 4);

/** Everything practice in one place: what's coming up, saved (repeatable) practices, and what's been done. */
export default function Practices({ athleteParam }: { athleteParam: string | null }) {
  const today = localDate();
  const [d, setD] = useState<Hub | null>(null);
  const [err, setErr] = useState("");
  const [sheet, setSheet] = useState<null | { k: "new" } | { k: "tpl"; t: PracticeTemplate } | { k: "once"; t: PracticeTemplate } | { k: "session"; s: Session }>(null);
  const q = `athlete=${athleteParam ?? ""}&today=${today}`;
  const load = useCallback(async () => {
    try { setD(await api<Hub>(`/api/practice/saved?${q}`)); } catch (e) { setErr((e as Error).message); }
  }, [q]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <main><BackButton fallback="/week" />{err ? <p className="error">{err}</p> : <p className="muted"><span className="spinner" />Loading…</p>}</main>;

  const her = d.athlete.name;
  const mineView = !d.me.dad; // she's signed in as herself
  const canEdit = (x: { createdBy?: string }) => d.me.dad || x.createdBy === d.me.id;
  const who = (x: { createdBy?: string }) => (x.createdBy === d.athlete.id ? (mineView ? "Yours" : her) : "Dad");
  const byDate = d.upcoming.filter((s) => s.status !== "skipped");

  return (
    <main className="week-page practices">
      <BackButton fallback="/week" />
      <header style={{ marginTop: 6 }}>
        <div className="eyebrow">{mineView ? "Your practices" : `${her}'s practices`}</div>
        <h1 style={{ margin: "2px 0 0" }}>Practices</h1>
      </header>
      <p className="small muted" style={{ margin: "4px 0 12px" }}>Plan a practice from drills, save it to reuse (like tee work), and set it to repeat every week.</p>
      {err && <p className="error">{err}</p>}
      <button className="primary wide" onClick={() => setSheet({ k: "new" })}>+ New practice</button>

      <div className="section-label row between" style={{ marginTop: 18 }}><span>Saved practices</span></div>
      {d.templates.length ? (
        <section className="practice-list">
          {d.templates.map((t) => (
            <div key={t.id} className="tpl-card">
              <button className="tpl-main" onClick={() => setSheet({ k: "tpl", t })}>
                <b>{t.name}</b>
                <span className="small muted">{t.exercises.length} drill{t.exercises.length === 1 ? "" : "s"} · {t.minutes} min · {LOCATION_SHORT[t.location]} · {who(t)}</span>
                <span className={`small ${t.repeat ? "tpl-repeat" : "muted"}`}>{repeatText(t.repeat)}</span>
              </button>
              <button className="small" onClick={() => setSheet({ k: "once", t })}>Schedule</button>
            </div>
          ))}
        </section>
      ) : <p className="small muted">None yet. Make one with + New practice and pick &ldquo;Save to reuse&rdquo; or &ldquo;Every week&rdquo;.</p>}

      <div className="section-label" style={{ marginTop: 18 }}>Coming up · next 4 weeks</div>
      <section className="practice-list">
        {byDate.map((s) => <SessionRow key={s.id} s={s} label={who(s)} onClick={() => setSheet({ k: "session", s })} />)}
        {!byDate.length && <p className="small muted">Nothing planned yet.</p>}
      </section>

      {d.recent.length > 0 && (<>
        <div className="section-label" style={{ marginTop: 18 }}>Last 3 weeks</div>
        <section className="practice-list">
          {d.recent.map((s) => <SessionRow key={s.id} s={s} label={who(s)} past onClick={() => { window.location.href = `/w/practice/${s.date}.${s.id}${athleteParam ? `?user=${athleteParam}` : ""}`; }} />)}
        </section>
      </>)}

      {sheet?.k === "new" && <TemplateEditor hub={d} initial={null} today={today} onClose={() => setSheet(null)} onSaved={load} />}
      {sheet?.k === "tpl" && <TemplateEditor hub={d} initial={sheet.t} today={today} readOnly={!canEdit(sheet.t)} onClose={() => setSheet(null)} onSaved={load}
        onSchedule={() => setSheet({ k: "once", t: sheet.t })} />}
      {sheet?.k === "once" && <ScheduleOnce hub={d} t={sheet.t} today={today} onClose={() => setSheet(null)} onSaved={load} />}
      {sheet?.k === "session" && <SessionEditor key={sheet.s.id} athleteId={d.athlete.id} initial={sheet.s} canStart={mineView} readOnly={!canEdit(sheet.s)}
        onClose={() => setSheet(null)} onChanged={load} />}
    </main>
  );
}

function SessionRow({ s, label, past, onClick }: { s: Session; label: string; past?: boolean; onClick: () => void }) {
  const n = s.plan?.exercises.length ?? 0;
  const missed = past && s.status === "planned";
  return (
    <button className={`practice-card ${s.status}`} onClick={onClick}>
      <div className="pc-when"><b>{DAY_SHORT[DOW(s.date)]}</b><span>{dayLabel(s.date).replace(/^\w+,?\s*/, "")}</span></div>
      <div className="pc-main">
        <b>{sessionTitle(s)}{s.occ ? " ↻" : ""}</b>
        <span className="small muted">{fmtTime(s.start)} · {LOCATION_SHORT[s.location]} · {s.minutes} min · {n ? `${n} drill${n === 1 ? "" : "s"}` : "No drills yet"} · {label}</span>
      </div>
      <span className={`pill ${s.status === "done" ? "green" : missed ? "" : n ? "green" : "yellow"}`}>
        {s.status === "done" ? (s.recap?.rating ? "★".repeat(s.recap.rating) : "Done") : s.status === "skipped" ? "Skipped" : missed ? "Missed" : n ? "Ready" : "Add drills"}</span>
    </button>
  );
}

type Draft = { name: string; minutes: number; location: Location; focus: string[]; exercises: RoutineExercise[]; notes: string };

/** New or saved practice: drills, details, and when — once, every week, or just saved to reuse. */
function TemplateEditor({ hub, initial, today, readOnly = false, onClose, onSaved, onSchedule }: {
  hub: Hub; initial: PracticeTemplate | null; today: string; readOnly?: boolean; onClose: () => void; onSaved: () => void; onSchedule?: () => void;
}) {
  const [t, setT] = useState<Draft>(() => initial
    ? { name: initial.name, minutes: initial.minutes, location: initial.location, focus: initial.focus, exercises: initial.exercises, notes: initial.notes }
    : { name: "", minutes: 45, location: "home", focus: [], exercises: [], notes: "" });
  const [when, setWhen] = useState<"once" | "weekly" | "save">(initial ? (initial.repeat ? "weekly" : "save") : "once");
  const [days, setDays] = useState<number[]>(initial?.repeat?.days ?? []);
  const [start, setStart] = useState(initial?.repeat?.start ?? "17:30");
  const [date, setDate] = useState(today);
  const [keep, setKeep] = useState(false); // "once": also save it to reuse
  const [lib, setLib] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [dirty, setDirty] = useState(false);
  const set = (p: Partial<Draft>) => { setT((x) => ({ ...x, ...p })); setDirty(true); };
  const athleteQ = `athlete=${hub.athlete.id}`;

  const addDrill = (e: Exercise) => {
    const has = t.exercises.some((x) => x.exerciseId === e.id);
    const exercises = has ? t.exercises.filter((x) => x.exerciseId !== e.id) : [...t.exercises, newTarget(e)];
    set({ exercises, name: t.name || (exercises.length === 1 ? e.name : t.name), focus: t.focus.length ? t.focus : focusFrom(exercises) });
  };

  async function save() {
    setErr("");
    if (!t.exercises.length) return setErr("Add at least one drill.");
    const name = t.name.trim() || (t.exercises.length === 1 ? getExercise(t.exercises[0].exerciseId)?.name ?? "Practice" : "Practice");
    const focus = t.focus.length ? t.focus : focusFrom(t.exercises);
    if (when === "weekly" && !days.length) return setErr("Pick the days it repeats.");
    setBusy(true);
    try {
      if (when === "once" && !initial) {
        if (date < today) throw new Error("Pick today or later.");
        const plan = { key: "practice", name, purpose: "", estMinutes: t.minutes, exercises: t.exercises };
        if (keep) await api(`/api/practice/saved?${athleteQ}`, { body: { action: "save", today, template: { ...t, name, focus, repeat: null } } });
        await api(`/api/practice?${athleteQ}`, { body: { action: "pick", date, start, minutes: t.minutes, location: t.location, focus, plan, notes: t.notes } });
      } else {
        const r = await api<{ updated: number }>(`/api/practice/saved?${athleteQ}`, { body: { action: "save", today,
          template: { ...(initial ? { id: initial.id } : {}), ...t, name, focus, repeat: when === "weekly" ? { days, start } : null } } });
        void r;
      }
      onSaved(); onClose();
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function remove() {
    if (!initial || !confirm(`Delete "${initial.name}"? Its upcoming practices come off the schedule too. Done ones stay.`)) return;
    try { await api(`/api/practice/saved?${athleteQ}`, { body: { action: "delete", id: initial.id, today } }); onSaved(); onClose(); } catch (e) { setErr((e as Error).message); }
  }

  if (readOnly && initial) return (
    <Sheet title={initial.name} onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>{initial.minutes} min · {LOCATION_LABEL[initial.location]} · {repeatText(initial.repeat)}</p>
      <ol className="small" style={{ paddingLeft: 18 }}>{initial.exercises.map((e, i) => <li key={e.exerciseId + i}><b>{getExercise(e.exerciseId)?.name ?? e.exerciseId}</b>{e.notes ? <span className="muted"> — {e.notes}</span> : null}</li>)}</ol>
      {initial.notes && <p className="small"><b>Notes:</b> {initial.notes}</p>}
      <button className="primary wide" onClick={onSchedule}>Put it on my schedule</button>
      <p className="small muted">Dad made this one. Ask him to change it.</p>
    </Sheet>
  );

  return (
    <Sheet title={initial ? "Saved practice" : "New practice"} onClose={() => { if (!dirty || confirm("Close without saving?")) onClose(); }}>
      <input className="title-input" placeholder="Name, e.g. Tee work" value={t.name} aria-label="Practice name" onChange={(e) => set({ name: e.target.value })} />

      <div className="row between" style={{ marginTop: 14 }}><h3 style={{ margin: 0 }}>Drills</h3><span className="small muted">{t.exercises.length}</span></div>
      {t.exercises.length > 0
        ? <ExerciseListEditor exercises={t.exercises} onChange={(exercises) => set({ exercises })} />
        : <p className="small muted">Add the drills, then set sets and reps for each.</p>}
      <button className="wide" onClick={() => setLib(true)}>+ Add drills</button>

      <div className="row" style={{ gap: 10, flexWrap: "nowrap", marginTop: 14 }}>
        <label className="small" style={{ flex: 1 }}>Minutes<Stepper value={t.minutes} step={15} min={15} max={180} onChange={(v) => set({ minutes: v ?? 45 })} /></label>
      </div>
      <div className="field-label" style={{ marginTop: 12 }}>Where</div>
      <Chips options={LOCATIONS} value={t.location} labels={LOCATION_LABEL} onChange={(v) => set({ location: v as Location })} />
      <div className="field-label" style={{ marginTop: 12 }}>Work on</div>
      <Chips multi options={FOCUSES} value={t.focus as (typeof FOCUSES)[number][]} onChange={(v) => set({ focus: v as string[] })} />
      <textarea rows={2} style={{ marginTop: 12 }} placeholder="Notes (cues, what to watch for)" value={t.notes} onChange={(e) => set({ notes: e.target.value })} />

      <div className="field-label" style={{ marginTop: 14 }}>When</div>
      <Segmented options={(initial ? ["weekly", "save"] : ["once", "weekly", "save"]) as ("once" | "weekly" | "save")[]} value={when}
        labels={{ once: "Once", weekly: "Every week", save: initial ? "Not repeating" : "Save to reuse" }} onChange={(v) => { setWhen(v); setDirty(true); }} />
      {when === "once" && (<>
        <div className="row" style={{ gap: 10, flexWrap: "nowrap", marginTop: 10 }}>
          <label className="small" style={{ flex: 1 }}>Day<input type="date" min={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
          <label className="small" style={{ flex: 1 }}>Starts<input type="time" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} /></label>
        </div>
        <label className="row small" style={{ gap: 8, marginTop: 10 }}><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} style={{ width: "auto" }} />Also save it to reuse</label>
      </>)}
      {when === "weekly" && (<>
        <div className="day-toggle" style={{ marginTop: 10 }}>
          {WEEK.map((x) => <button key={x} className={`chip ${days.includes(x) ? "on" : ""}`} onClick={() => { setDays((ds) => (ds.includes(x) ? ds.filter((y) => y !== x) : [...ds, x])); setDirty(true); }}>{DAY_SHORT[x]}</button>)}
        </div>
        <label className="small" style={{ display: "block", marginTop: 10 }}>Starts<input type="time" value={start} onChange={(e) => { if (e.target.value) { setStart(e.target.value); setDirty(true); } }} /></label>
        <p className="small muted" style={{ margin: "6px 0 0" }}>It goes on {hub.me.dad ? `${hub.athlete.name}'s` : "your"} schedule every week on these days. Move or remove a single one from its page.</p>
      </>)}
      {when === "save" && <p className="small muted" style={{ margin: "8px 0 0" }}>Saved to reuse. Tap Schedule on it whenever you want it on the calendar.</p>}

      {err && <p className="error">{err}</p>}
      <button className="primary wide" style={{ marginTop: 14 }} disabled={busy} onClick={save}>
        {busy ? "Saving…" : !initial && when === "once" ? "Add to the schedule" : initial ? "Save changes" : when === "weekly" ? "Save and repeat weekly" : "Save practice"}</button>
      {initial && (
        <div className="row between" style={{ marginTop: 10 }}>
          <button className="link" onClick={onSchedule}>Schedule it once</button>
          <button className="link danger-text" onClick={remove}>Delete</button>
        </div>
      )}
      {lib && <DrillLibrary athleteId={hub.athlete.id} added={t.exercises.map((e) => e.exerciseId)} onAdd={addDrill} onClose={() => setLib(false)} />}
    </Sheet>
  );
}

function ScheduleOnce({ hub, t, today, onClose, onSaved }: { hub: Hub; t: PracticeTemplate; today: string; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(today);
  const [start, setStart] = useState(t.repeat?.start ?? "17:30");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go() {
    setBusy(true); setErr("");
    try { await api(`/api/practice/saved?athlete=${hub.athlete.id}`, { body: { action: "schedule", id: t.id, date, start, today } }); onSaved(); onClose(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet title={`Schedule ${t.name}`} onClose={onClose}>
      <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
        <label className="small" style={{ flex: 1 }}>Day<input type="date" min={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <label className="small" style={{ flex: 1 }}>Starts<input type="time" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} /></label>
      </div>
      <p className="small muted">{t.exercises.length} drills · {t.minutes} min · {LOCATION_SHORT[t.location]}</p>
      {err && <p className="error">{err}</p>}
      <button className="primary wide" disabled={busy || date < today} onClick={go}>{busy ? "Adding…" : "Add to the schedule"}</button>
    </Sheet>
  );
}
