"use client";
import { ClipSheet, ClipThumb, useClips } from "./Clips";
import RecordButton from "./ClipRecorder";
import type { Clip } from "@/lib/clips";
import { useMemo, useState } from "react";
import { api } from "@/lib/client";
import { EXERCISES, getExercise, isCustomId, registerCustomExercises, type Exercise } from "@/lib/exercises";
import { fmtTime, FOCUSES, LOCATION_LABEL, LOCATIONS, sessionTitle, type Location, type Session } from "@/lib/schedule";
import { startWorkout } from "@/lib/workout-client";
import { ExerciseListEditor, newTarget } from "./RoutineEditor";
import { Sheet } from "./ScheduleEditor";
import { Chips, Segmented, Stepper } from "./ui";
import RecapForm from "./Recap";
import { localDate } from "@/lib/client";

const CATS = ["hitting", "fielding", "throwing", "speed", "mobility"] as const;
const CAT_LABEL: Record<string, string> = { all: "All", hitting: "Hitting", fielding: "Fielding", throwing: "Throwing", speed: "Speed / running", mobility: "Warm-up", mine: "Our drills" };
const KIND_LABEL: Record<string, string> = { swings: "Swings", throws: "Throws", reps: "Reps", duration: "Time", sprint: "Sprints" };
const isDrill = (e: Exercise) => e.tags.some((t) => (CATS as readonly string[]).includes(t)) && !e.tags.includes("test");

/** The family's drill library: browse, add to a plan, or create a new drill. */
export function DrillLibrary({ athleteId, onAdd: addToPlan, onPlan, onClose, added: addedToPlan = [] }: { athleteId: string; onAdd?: (e: Exercise) => void; onPlan?: (drills: Exercise[]) => void; onClose: () => void; added?: string[] }) {
  // Opened from a practice: Add puts the drill in its plan. Opened on its own (with onPlan): Add picks drills for a new practice.
  const [picked, setPicked] = useState<Exercise[]>([]);
  const onAdd = addToPlan ?? (onPlan ? (e: Exercise) => setPicked((x) => (x.some((y) => y.id === e.id) ? x.filter((y) => y.id !== e.id) : [...x, e])) : undefined);
  const added = addToPlan ? addedToPlan : picked.map((e) => e.id);
  const [q, setQ] = useState("");
  const [f, setF] = useState<string>("all");
  const [creating, setCreating] = useState(false);
  const [n, setN] = useState({ name: "", category: "hitting", kind: "swings", cue: "", equipment: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return EXERCISES.filter((e) => isDrill(e) && (f === "all" || (f === "mine" ? isCustomId(e.id) : e.tags.includes(f)))
      && (!t || `${e.name} ${e.cue} ${e.equipment.join(" ")}`.toLowerCase().includes(t)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, f, tick]);

  async function create() {
    setBusy(true); setErr("");
    try {
      const r = await api<{ exercise: Exercise }>(`/api/practice?athlete=${athleteId}`, { body: { action: "drill", drill: { ...n, equipment: n.equipment.split(",").map((x) => x.trim()).filter(Boolean) } } });
      registerCustomExercises([r.exercise]);
      onAdd?.(r.exercise);
      setCreating(false); setN({ name: "", category: n.category, kind: n.kind, cue: "", equipment: "" }); setF("mine"); setTick((x) => x + 1);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  return (
    <Sheet title={addToPlan ? "Add drills" : onPlan ? "Plan a practice" : "Drill library"} onClose={onClose}>
      {onPlan && !creating && <p className="small muted" style={{ marginTop: 0 }}>Tap Add on the drills you want, then plan the day and time.</p>}
      {creating ? (
        <div className="new-drill">
          <input placeholder="Drill name, e.g. Inside-pitch tee work" value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} autoFocus />
          <div className="field-label" style={{ marginTop: 10 }}>Type</div>
          <Chips options={CATS} value={n.category as (typeof CATS)[number]} labels={CAT_LABEL}
            onChange={(v) => { const c = v as string; setN({ ...n, category: c, kind: c === "hitting" ? "swings" : c === "throwing" ? "throws" : c === "speed" ? "sprint" : "reps" }); }} />
          <div className="field-label" style={{ marginTop: 10 }}>Counted in</div>
          <Segmented options={["swings", "throws", "reps", "duration", "sprint"] as const} value={n.kind as "swings"} labels={KIND_LABEL} onChange={(k) => setN({ ...n, kind: k })} />
          <textarea rows={3} style={{ marginTop: 10 }} placeholder="How to run it / the cue" value={n.cue} onChange={(e) => setN({ ...n, cue: e.target.value })} />
          <input style={{ marginTop: 8 }} placeholder="Equipment (comma separated) — optional" value={n.equipment} onChange={(e) => setN({ ...n, equipment: e.target.value })} />
          {err && <p className="error">{err}</p>}
          <button className="primary wide" style={{ marginTop: 10 }} disabled={busy || !n.name.trim()} onClick={create}>{busy ? "Saving…" : onAdd ? "Save drill and add it" : "Save drill"}</button>
          <button className="link wide" style={{ marginTop: 6 }} onClick={() => setCreating(false)}>Cancel</button>
        </div>
      ) : (<>
        <input placeholder="Search drills" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips" style={{ margin: "10px 0" }}>
          {["all", ...CATS, "mine"].map((x) => <button key={x} className={`chip ${f === x ? "on" : ""}`} onClick={() => setF(x)}>{CAT_LABEL[x]}</button>)}
        </div>
        <button className="wide" onClick={() => setCreating(true)}>+ New drill</button>
        <ul className="drill-list">
          {list.map((e) => {
            const on = added.includes(e.id);
            return (
              <li key={e.id}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{e.name}</b>{isCustomId(e.id) && <span className="tag-new">ours</span>}
                  <div className="small muted">{e.cue}</div>
                </div>
                {onAdd && <button className={on ? "" : "primary"} aria-label={`Add ${e.name}`} onClick={() => onAdd(e)}>{on ? "Added ✓" : "Add"}</button>}
              </li>
            );
          })}
          {!list.length && <li className="small muted">No drills match. Add your own with + New drill.</li>}
        </ul>
        {onPlan && picked.length > 0 && (
          <div className="drill-plan-bar">
            <button className="primary wide" onClick={() => onPlan(picked)}>Plan a practice with {picked.length === 1 ? picked[0].name : `these ${picked.length} drills`} ›</button>
          </div>
        )}
      </>)}
    </Sheet>
  );
}

/** One practice session: when, where, what to work on, and the drill plan. */
export default function SessionEditor({ athleteId, initial, canStart, readOnly = false, onClose, onChanged }: {
  athleteId: string; initial: Session; canStart: boolean; readOnly?: boolean; onClose: () => void; onChanged: () => void;
}) {
  if (readOnly) return <SessionView athleteId={athleteId} initial={initial} canStart={canStart} onClose={onClose} onChanged={onChanged} />;
  return <SessionEdit athleteId={athleteId} initial={initial} canStart={canStart} onClose={onClose} onChanged={onChanged} />;
}

/** Her view of a practice Dad planned: what, where, the drills — read-only. She can start it, record it and rate it. */
function SessionView({ athleteId, initial, canStart, onClose, onChanged }: { athleteId: string; initial: Session; canStart: boolean; onClose: () => void; onChanged: () => void }) {
  const [s, setS] = useState<Session>(initial);
  const plan = s.plan;
  const dateLabel = new Date(`${s.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  const end = (() => { const [h, m] = s.start.split(":").map(Number); const t = h * 60 + m + s.minutes; return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; })();
  return (
    <Sheet title={`Practice · ${dateLabel}`} onClose={onClose}>
      <p style={{ margin: "0 0 4px" }}><b>{fmtTime(s.start)}–{fmtTime(end)}</b> · {LOCATION_LABEL[s.location]}</p>
      {s.focus.length > 0 && <p className="small muted" style={{ margin: 0 }}>Working on: {s.focus.join(", ")}</p>}
      {s.status !== "planned" && <span className={`pill ${s.status === "done" ? "green" : ""}`} style={{ marginTop: 6 }}>{s.status === "done" ? "Done" : "Skipped"}</span>}
      <h3 style={{ margin: "14px 0 4px" }}>{plan?.name || "Drill plan"}</h3>
      {plan?.purpose && <p className="small muted" style={{ marginTop: 0 }}>{plan.purpose}</p>}
      {plan?.exercises.length ? (
        <ol className="small" style={{ paddingLeft: 18, margin: "4px 0" }}>
          {plan.exercises.map((e, i) => {
            const x = getExercise(e.exerciseId);
            const amount = [e.sets && !(e.seconds && e.seconds >= 60) ? `${e.sets}×` : "", e.count ?? e.repsMax ?? e.repsMin ?? (e.seconds ? (e.seconds >= 60 ? `${Math.round(e.seconds / 60)} min` : `${e.seconds}s`) : e.minutes ? `${e.minutes} min` : "")].join("");
            return <li key={e.exerciseId + i}><b>{x?.name ?? e.exerciseId}</b>{amount ? ` · ${amount}` : ""}{e.notes ? <span className="muted"> — {e.notes}</span> : null}</li>;
          })}
        </ol>
      ) : <p className="small muted">Dad hasn&rsquo;t added drills yet.</p>}
      {s.notes && <p className="small"><b>{s.createdBy === athleteId ? "Notes" : "Dad’s notes"}:</b> {s.notes}</p>}
      {canStart && plan && plan.exercises.length > 0 && s.status === "planned" && (
        <button className="primary wide" style={{ marginTop: 8 }} onClick={() => startWorkout({ ...plan, key: `practice-${s.id}`, name: plan.name || sessionTitle(s), estMinutes: s.minutes }, s.date)}>Start this practice</button>
      )}
      <SessionClips athleteId={athleteId} session={s} />
      {(s.status === "done" || s.date <= localDate()) && s.status !== "skipped" && (
        <RecapForm athleteId={athleteId} session={s} mine={canStart} onSaved={(x) => { setS((cur) => ({ ...cur, status: x.status, recap: x.recap })); onChanged(); }} />
      )}
      <p className="small muted" style={{ marginTop: 12 }}>Need a different time? Ask Dad to move it.</p>
    </Sheet>
  );
}

function SessionEdit({ athleteId, initial, canStart, onClose, onChanged }: {
  athleteId: string; initial: Session; canStart: boolean; onClose: () => void; onChanged: () => void;
}) {
  const [s, setS] = useState<Session>(initial);
  const [lib, setLib] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [dirty, setDirty] = useState(false);
  const q = `/api/practice?athlete=${athleteId}`;
  const set = (p: Partial<Session>) => { setS((x) => ({ ...x, ...p })); setDirty(true); };
  const plan = s.plan;

  async function call(action: string, extra: Record<string, unknown> = {}) {
    return api<{ session?: Session }>(q, { body: { action, id: s.id, date: initial.date, ...extra } });
  }
  async function save(close = true) {
    setBusy("save"); setErr("");
    try {
      await call("update", { start: s.start, minutes: s.minutes, location: s.location, focus: s.focus, plan: s.plan, notes: s.notes, ...(s.date !== initial.date ? { newDate: s.date } : {}) });
      setDirty(false);
      if (s.date !== initial.date && window.location.pathname.startsWith("/w/practice/")) { window.location.href = `/w/practice/${s.date}.${s.id}${window.location.search}`; return; }
      onChanged(); if (close) onClose();
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }
  async function draft() {
    if (plan?.exercises.length && !confirm("Replace this plan with a new one from the coach?")) return;
    setBusy("draft"); setErr("");
    try {
      await call("update", { start: s.start, minutes: s.minutes, location: s.location, focus: s.focus, notes: s.notes });
      const r = await call("draft", { focus: s.focus });
      if (r.session) setS(r.session);
      setDirty(false); onChanged();
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }
  async function status(v: Session["status"]) {
    setBusy(v); setErr("");
    try { await call("update", { status: v }); onChanged(); onClose(); } catch (e) { setErr((e as Error).message); setBusy(null); }
  }
  async function remove() {
    if (!confirm("Remove this practice?")) return;
    try { await call("remove"); onChanged(); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  async function start() {
    if (!plan) return;
    if (dirty) await save(false);
    startWorkout({ ...plan, key: `practice-${s.id}`, name: plan.name || sessionTitle(s), estMinutes: s.minutes }, s.date);
  }
  async function keep() {
    if (!plan?.exercises.length) return;
    const name = prompt("Save as (name it to reuse it):", plan.name || sessionTitle(s));
    if (!name) return;
    try {
      await api(`/api/practice/saved?athlete=${athleteId}`, { body: { action: "save", today: localDate(), template: { name, minutes: s.minutes, location: s.location, focus: s.focus, exercises: plan.exercises, notes: s.notes, repeat: null } } });
      alert(`Saved "${name}". Find it under Practices to schedule it again or set it to repeat.`);
    } catch (e) { setErr((e as Error).message); }
  }
  const addDrill = (e: Exercise) => {
    const p = plan ?? { key: "practice", name: s.focus.length ? s.focus.join(" + ") : "Practice", purpose: "", estMinutes: s.minutes, exercises: [] };
    set({ plan: { ...p, exercises: [...p.exercises, newTarget(e)] }, planBy: "dad" });
  };
  const dateLabel = new Date(`${s.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

  return (
    <Sheet title={`Practice · ${dateLabel}`} onClose={() => { if (!dirty || confirm("Close without saving?")) onClose(); }}>
      <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}>
        {s.status !== "done" && <label className="small" style={{ flex: 1.3 }}>Day<input type="date" value={s.date} onChange={(e) => e.target.value && set({ date: e.target.value })} /></label>}
        <label className="small" style={{ flex: 1 }}>Starts<input type="time" value={s.start} onChange={(e) => e.target.value && set({ start: e.target.value })} /></label>
        <label className="small" style={{ flex: 1 }}>Minutes<Stepper value={s.minutes} step={15} min={20} max={180} onChange={(v) => set({ minutes: v ?? 60 })} /></label>
      </div>
      <div className="field-label" style={{ marginTop: 12 }}>Where</div>
      <Chips options={LOCATIONS} value={s.location} labels={LOCATION_LABEL} onChange={(v) => set({ location: v as Location })} />
      <div className="field-label" style={{ marginTop: 12 }}>Work on</div>
      <Chips multi options={FOCUSES} value={s.focus as (typeof FOCUSES)[number][]} onChange={(v) => set({ focus: v as string[] })} />

      <div className="row between" style={{ marginTop: 16 }}>
        <h3 style={{ margin: 0 }}>Drill plan</h3>
        {plan && <span className="small muted">{s.planBy === "coach" ? "Drafted by the coach" : "Your plan"}</span>}
      </div>
      {plan ? (<>
        <input className="title-input" style={{ margin: "8px 0" }} value={plan.name} aria-label="Plan name" onChange={(e) => set({ plan: { ...plan, name: e.target.value } })} />
        {plan.purpose && <p className="small muted" style={{ marginTop: 0 }}>{plan.purpose}</p>}
        <ExerciseListEditor exercises={plan.exercises} onChange={(exercises) => set({ plan: { ...plan, exercises }, planBy: "dad" })} />
      </>) : <p className="small muted">No drills yet. Build it from the drill library, or have the coach draft one you can edit.</p>}
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <button style={{ flex: 1 }} onClick={() => setLib(true)}>+ Add drills</button>
        <button style={{ flex: 1 }} onClick={draft} disabled={!!busy}>{busy === "draft" ? <><span className="spinner" />Drafting…</> : plan ? "Coach: redo it" : "Coach: draft it"}</button>
      </div>
      <textarea rows={2} style={{ marginTop: 12 }} placeholder="Notes for this session (what to watch for, cues)" value={s.notes} onChange={(e) => set({ notes: e.target.value })} />

      <SessionClips athleteId={athleteId} session={s} />

      {(s.status === "done" || s.date <= localDate()) && s.status !== "skipped" && (
        <RecapForm athleteId={athleteId} session={s} mine={canStart} onSaved={(x) => { setS((cur) => ({ ...cur, status: x.status, recap: x.recap })); onChanged(); }} />
      )}
      {err && <p className="error">{err}</p>}
      <button className="primary wide" style={{ marginTop: 12 }} disabled={!!busy || !dirty} onClick={() => save()}>{busy === "save" ? "Saving…" : dirty ? "Save" : "Saved"}</button>
      {canStart && plan && plan.exercises.length > 0 && s.status !== "done" && <button className="wide" style={{ marginTop: 8 }} onClick={start}>Start this practice</button>}
      <div className="row between" style={{ marginTop: 12 }}>
        {s.status === "planned"
          ? <><button className="link" onClick={() => status("done")}>Mark done</button><button className="link" onClick={() => status("skipped")}>Skip</button></>
          : <button className="link" onClick={() => status("planned")}>{s.status === "done" ? "Not done yet" : "Un-skip"}</button>}
        <button className="link danger-text" onClick={remove}>Remove</button>
      </div>
      {s.occ && <p className="small muted" style={{ margin: "8px 0 0" }}>↻ Part of a weekly practice. Changes here are just for this day. Edit the saved practice under Practices to change every week.</p>}
      {plan && plan.exercises.length > 0 && !s.templateId && <button className="link wide" style={{ marginTop: 8 }} onClick={keep}>Save these drills to reuse</button>}
      {lib && <DrillLibrary athleteId={athleteId} added={plan?.exercises.map((e) => e.exerciseId) ?? []} onAdd={addDrill} onClose={() => setLib(false)} />}
    </Sheet>
  );
}

/** Clips from this practice, plus Record (tagged to the drill you pick). */
function SessionClips({ athleteId, session }: { athleteId: string; session: Session }) {
  const { data, load, q } = useClips(athleteId);
  const drills = session.plan?.exercises ?? [];
  const [drill, setDrill] = useState<string>(drills[0]?.exerciseId ?? "");
  const [open, setOpen] = useState<Clip | null>(null);
  const clips = data?.clips.filter((c) => c.sessionId === session.id) ?? [];
  return (
    <section className="session-clips">
      <div className="row between"><h3 style={{ margin: 0 }}>Videos</h3>{clips.length > 0 && <span className="small muted">{clips.length} clip{clips.length > 1 ? "s" : ""}</span>}</div>
      {drills.length > 0 && <select aria-label="Drill for the clip" value={drill} onChange={(e) => setDrill(e.target.value)} style={{ margin: "8px 0" }}>
        {drills.map((d, i) => <option key={d.exerciseId + i} value={d.exerciseId}>{getExercise(d.exerciseId)?.name ?? d.exerciseId}</option>)}
        <option value="">Other</option>
      </select>}
      <RecordButton athleteId={athleteId} link={{ sessionId: session.id, date: session.date, exerciseId: drill || null }} label="Record" onAdded={() => load()} />
      {clips.length > 0 && <div className="clip-grid" style={{ marginTop: 10 }}>{clips.map((c) => <ClipThumb key={c.id} c={c} onClick={() => setOpen(c)} />)}</div>}
      {open && <ClipSheet clip={open} q={q} canEdit onClose={() => setOpen(null)} onChanged={() => load()} />}
    </section>
  );
}
