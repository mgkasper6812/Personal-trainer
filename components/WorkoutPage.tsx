"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, localDate } from "@/lib/client";
import type { Clip } from "@/lib/clips";
import { getExercise } from "@/lib/exercises";
import type { GymLog, WorkoutPageData } from "@/lib/session-page";
import { formatSet, startPlanWorkout, startWorkout } from "@/lib/workout-client";
import { sessionTitle } from "@/lib/schedule";
import BackButton from "./BackButton";
import RecordButton from "./ClipRecorder";
import { ClipSheet, ClipThumb, useClips } from "./Clips";
import { ExerciseSheet } from "./ExerciseInfo";
import SessionEditor from "./PracticeSession";
import RecapForm from "./Recap";
import { Sheet } from "./ScheduleEditor";
import { NumberInput } from "./ui";

type Res = { page: WorkoutPageData; athlete: { id: string; name: string }; me: { id: string; role: "parent" | "athlete"; viewing?: boolean }; gymWorked: string[] };
const SECTION: Record<string, string> = { warmup: "Warm-up / mobility", plyo: "Jumps & plyos", block1: "Block 1", block2: "Block 2", block3: "Block 3" };
const FEEL = ["", "Rough", "Meh", "Solid", "Good", "Great"];

export default function WorkoutPage({ type, refId, athleteId }: { type: string; refId: string; athleteId?: string }) {
  const [r, setR] = useState<Res | null>(null);
  const [justDone, setJustDone] = useState(false);
  useEffect(() => { setJustDone(new URLSearchParams(window.location.search).get("done") === "1"); }, []);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState<string | null>(null);
  const [clip, setClip] = useState<Clip | null>(null);
  const [sheet, setSheet] = useState<null | "move" | "edit" | "attach">(null);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const uq = athleteId ? `&user=${athleteId}` : "";
  const load = useCallback(() => api<Res>(`/api/w?type=${type}&ref=${encodeURIComponent(refId)}&today=${localDate()}${uq}`).then(setR, (e) => setErr(e.message)), [type, refId, uq]);
  useEffect(() => { load(); }, [load]);
  if (!r) return <main><BackButton fallback="/week" />{err ? <p className="error">{err}</p> : <p className="muted"><span className="spinner" />Loading…</p>}</main>;

  const { page: p, me } = r;
  const dad = me.role === "parent" || !!me.viewing; // Dad, signed in or viewing her app
  const her = me.id === r.athlete.id;
  const today = localDate();
  const q = athleteId ? `?user=${athleteId}` : "";

  return (
    <main>
      <BackButton fallback={dad ? `/week?athlete=${r.athlete.id}` : "/week"} />
      <span className="eyebrow">{({ gym: "Gym with Spencer", lesson: "Hitting lesson", team: "Team practice", own: `Own session${p.where ? ` · ${p.where}` : ""}`, practice: "Practice" } as Record<string, string>)[p.type] ?? `Spencer's plan${p.where ? ` · ${p.where}` : ""}`}</span>
      <h1 style={{ margin: "2px 0 4px" }}>{p.title}</h1>
      <p className="small muted" style={{ margin: 0 }}>{p.when}{p.type === "practice" && p.where ? ` · ${p.where}` : ""}</p>
      {p.type === "sp" && p.status === "planned" && (
        <label className="wp-date">
          <span className="small muted">Day</span>
          <input type="date" value={p.date ?? ""} min={today} onChange={(e) => { const v = e.target.value; if (v && v !== p.date) setMoveTo(v); }} aria-label="Move this session to another day" />
          {p.moved && <span className="small muted">moved</span>}
        </label>
      )}
      {["gym", "lesson", "team"].includes(p.type) && p.block && p.date && p.date >= today && !p.gym && !p.clips.length && (her || dad) && (
        <MoveBlock type={p.type} date={p.date} block={p.block} title={p.title} athleteId={r.athlete.id} q={q} />
      )}
      {p.status !== "planned" && <span className={`pill ${p.status === "done" ? "green" : ""}`} style={{ marginTop: 8, display: "inline-block" }}>{p.status === "done" ? "Done" : "Skipped"}</span>}
      {err && <p className="error">{err}</p>}

      {/* just finished one of Spencer's sessions */}
      {justDone && p.type === "sp" && p.status === "done" && p.spCount && (
        <section className="done-banner" role="status">
          <h2>{DONE_LINES[p.spCount.done % DONE_LINES.length]}</h2>
          <p>{p.sheet?.startsWith("Updated") || p.sheet?.includes("up to date") ? "✓ Sent to Spencer's sheet. He'll see every set." : p.sheet ?? "Saved. It goes to Spencer's sheet as soon as it connects."}</p>
          <p><b>{p.spCount.done} of {p.spCount.total}</b> sessions in this block{p.spCount.next ? ` · Next: ${p.spCount.next}` : " · Block complete! 🏆"}</p>
          <div className="bar"><i style={{ width: `${Math.round((p.spCount.done / p.spCount.total) * 100)}%` }} /></div>
        </section>
      )}

      {/* actions */}
      <div className="wp-actions">
        {her && p.type === "sp" && p.spPlan && p.status === "planned" && <button className="primary wide" onClick={() => startPlanWorkout(p.spPlan!, today)}>Start Day {p.spPlan.day}</button>}
        {her && p.type === "practice" && p.practice?.plan?.exercises.length && p.status === "planned" ? (
          <button className="primary wide" onClick={() => startWorkout({ ...p.practice!.plan!, key: `practice-${p.practice!.id}`, name: p.practice!.plan!.name || sessionTitle(p.practice!), estMinutes: p.practice!.minutes }, p.practice!.date)}>Start this practice</button>
        ) : null}
        {(dad || (her && p.practice?.createdBy === r.athlete.id)) && p.type === "practice" && <button className="wide" onClick={() => setSheet("edit")}>Edit practice (day, time, drills)</button>}
        {p.type === "sp" && p.status === "planned" && <button className="wide" onClick={() => setSheet("move")}>Move to another day</button>}
      </div>

      {/* videos */}
      <section className="card">
        <div className="row between"><h2 style={{ margin: 0 }}>Videos</h2>{p.clips.length > 0 && <span className="small muted">{p.clips.length}</span>}</div>
        <div style={{ marginTop: 10 }}>
          <RecordButton athleteId={athleteId} link={{ sessionId: p.sessionKey, date: p.date && p.date <= today ? p.date : today, kind: (p.clipKind ?? undefined) as never, note: ["gym", "lesson", "team"].includes(p.type) ? p.title : undefined }}
            label="Record a clip" onAdded={() => load()} />
          <button className="link small" style={{ marginTop: 8 }} onClick={() => setSheet("attach")}>+ Add from Videos (clips already in the app)</button>
          {p.clips.filter((c) => c.kind !== "reel").length > 0 && (
            <Link className="button wide primary" style={{ marginTop: 10 }}
              href={`/clips/reel?ids=${p.clips.filter((c) => c.kind !== "reel").slice(0, 10).map((c) => c.id).join(",")}${athleteId ? `&user=${athleteId}` : ""}`}>
              Make a highlight video from these</Link>
          )}
        </div>
        {p.clips.length > 0 && <div className="clip-grid" style={{ marginTop: 10 }}>{p.clips.map((c) => <ClipThumb key={c.id} c={c} onClick={() => setClip(c)} />)}</div>}
      </section>

      {/* gym with Spencer: which of his days */}
      {p.type === "gym" && p.spGym && <SpencerGymDay date={p.ref} sp={p.spGym} dad={dad} athleteId={r.athlete.id} onSaved={load} />}

      {/* gym day notes */}
      {["gym", "lesson", "team", "own"].includes(p.type) && <GymNotes type={p.type} refId={p.ref} date={p.date ?? today} gym={p.gym} worked={p.worked} canEdit={her || dad} dad={dad} uq={uq} onSaved={load} />}

      {/* what she logged */}
      {p.workout && (
        <section className="card">
          <div className="row between"><h2 style={{ margin: 0 }}>Logged</h2><Link href={`/history/${p.workout.id}${athleteId ? `?user=${athleteId}` : ""}`} className="small">Details &amp; edit ›</Link></div>
          <p className="small muted" style={{ margin: "2px 0 8px" }}>
            {new Date(p.workout.startedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–{new Date(p.workout.endedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} · {Math.round((Date.parse(p.workout.endedAt) - Date.parse(p.workout.startedAt)) / 60000)} min ·{" "}
            <Link href={`/history/${p.workout.id}?edit=time${athleteId ? `&user=${athleteId}` : ""}`}>Edit time</Link>
          </p>
          {p.workout.exercises.map((e, i) => {
            const x = getExercise(e.exerciseId);
            const sets = e.sets.filter((s) => s.type !== "warmup").map((s) => formatSet(x?.kind ?? "reps", s)).filter(Boolean);
            return (
              <div key={i} className="sp-ex">
                <span><b>{x?.name ?? e.exerciseId}</b>{e.rir != null ? <span className="small muted"> · RIR {e.rir}</span> : null}{e.notes ? <><br /><span className="small muted">{e.notes}</span></> : null}</span>
                <span className="small muted" style={{ textAlign: "right" }}>{sets.length ? sets.join(", ") : "skipped"}</span>
              </div>
            );
          })}
          {p.workout.notes && <p className="small" style={{ marginBottom: 0 }}><b>{p.type === "sp" ? "Reflection" : "Notes"}:</b> {p.workout.notes}</p>}
          {p.sheet && <p className="small muted" style={{ marginBottom: 0 }}>Spencer&rsquo;s sheet: {p.sheet}</p>}
        </section>
      )}

      {/* practice: plan + rating */}
      {p.type === "practice" && p.practice && (<>
        <section className="card">
          <h2 style={{ marginTop: 0 }}>{p.practice.plan?.name || "Drill plan"}</h2>
          {p.practice.focus.length > 0 && <p className="small muted" style={{ marginTop: 0 }}>Working on: {p.practice.focus.join(", ")}</p>}
          {p.practice.plan?.exercises.length ? p.practice.plan.exercises.map((e, i) => (
            <div key={i} className="sp-ex">
              <button className="link" onClick={() => setInfo(e.exerciseId)}>{getExercise(e.exerciseId)?.name ?? e.exerciseId} <span className="small" aria-hidden>ⓘ</span></button>
              <span className="small muted">{e.sets ? `${e.sets}×` : ""}{e.count ?? e.repsMax ?? (e.seconds ? (e.seconds >= 60 ? `${Math.round(e.seconds / 60)} min` : `${e.seconds}s`) : "")}</span>
            </div>
          )) : <p className="small muted">No drills yet{dad || p.practice.createdBy === r.athlete.id ? " — tap Edit practice." : "."}</p>}
          {p.practice.notes && <p className="small"><b>{p.practice.createdBy === r.athlete.id ? "Notes" : "Dad’s notes"}:</b> {p.practice.notes}</p>}
        </section>
        {p.practice.date <= today && p.practice.status !== "skipped" && (
          <section className="card"><RecapForm athleteId={r.athlete.id} session={p.practice} mine={her && !me.viewing} onSaved={() => load()} /></section>
        )}
      </>)}

      {/* Spencer: the plan for that day */}
      {p.type === "sp" && p.spPlan && (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>The plan</h2>
          {p.spPlan.targets.length > 0 && <p className="small muted" style={{ marginTop: 0 }}>{p.spPlan.targets.join(" · ")}</p>}
          {Object.entries(p.spPlan.exercises.reduce<Record<string, typeof p.spPlan.exercises>>((a, e) => { (a[e.section] ??= []).push(e); return a; }, {})).map(([sec, list]) => (
            <div key={sec}>
              <div className="eyebrow" style={{ margin: "10px 0 2px" }}>{SECTION[sec] ?? sec}</div>
              {list.map((e) => (
                <div key={e.key} className="sp-ex">
                  <button className="link" onClick={() => setInfo(e.exerciseId)}>{e.name} <span className="small" aria-hidden>ⓘ</span></button>
                  <span className="small muted" style={{ textAlign: "right" }}>{e.text}{e.rir ? ` · RIR ${e.rir}` : ""}{e.load.label ? <><br /><b className="accent-text">{e.load.label}</b></> : null}{e.note ? <><br /><i>{e.note}</i></> : null}</span>
                </div>
              ))}
            </div>
          ))}
          {p.spPlan.scale && (
            <details className="small" style={{ marginTop: 10 }}>
              <summary><b>Spencer&rsquo;s {p.spPlan.scale.kind} scale</b></summary>
              <div className="scale-grid">{p.spPlan.scale.rows.map((r) => <span key={r.label}><b>{r.value}</b> {r.label}</span>)}</div>
            </details>
          )}
          <Link href={`/spencer${q}`} className="small" style={{ display: "block", marginTop: 8 }}>Whole block ›</Link>
        </section>
      )}

      {/* delete what was logged here */}
      {(her || dad) && (p.workout || p.type === "own" || (p.gym && ["gym", "lesson", "team"].includes(p.type))) && (
        <button className="wide danger-text" style={{ marginTop: 16 }} onClick={async () => {
          const label = p.workout ? (p.type === "sp" ? "Delete the logged workout? This session comes back on her plan." : p.type === "practice" ? "Delete the logged practice? It goes back to planned." : "Delete the logged workout?")
            : p.type === "own" ? "Delete this session? Its videos stay in Videos." : "Clear these notes?";
          if (!confirm(label)) return;
          try {
            if (p.workout) await api(`/api/workouts/${p.workout.id}`, { method: "DELETE" });
            else await api(`/api/activity${athleteId ? `?user=${athleteId}` : ""}`, { body: p.type === "own" ? { what: "own", id: p.ref } : { what: "notes", type: p.type, id: p.ref } });
            if (p.type === "own") window.location.href = "/week?tab=log"; else load();
          } catch (e) { setErr((e as Error).message); }
        }}>{p.workout ? "Delete logged workout" : p.type === "own" ? "Delete this session" : "Clear notes"}</button>
      )}
      {info && <ExerciseSheet id={info} onClose={() => setInfo(null)} />}
      {clip && <ClipSheet clip={clip} q={athleteId ? `?user=${athleteId}` : ""} canEdit onClose={() => setClip(null)} onChanged={() => load()} />}
      {sheet === "edit" && p.practice && <SessionEditor athleteId={r.athlete.id} initial={p.practice} canStart={false} onClose={() => setSheet(null)} onChanged={() => load()} />}
      {sheet === "attach" && <AttachClips athleteId={athleteId} sessionKey={p.sessionKey} have={p.clips.map((c) => c.id)} onClose={() => setSheet(null)} onDone={() => { setSheet(null); load(); }} />}
      {moveTo && <ConfirmMove key={moveTo} ref_={p.ref} date={moveTo} athleteId={r.athlete.id} onClose={() => setMoveTo(null)} onSaved={() => load()} />}
      {sheet === "move" && <MoveDay current={p.date} ref_={p.ref} moved={p.moved} athleteId={r.athlete.id} onClose={() => setSheet(null)} onSaved={() => load()} />}
    </main>
  );
}

function GymNotes({ type, refId, date, gym, worked, canEdit, dad, uq, onSaved }: { type: string; refId: string; date: string; gym: GymLog | null; worked: string[]; canEdit: boolean; dad: boolean; uq: string; onSaved: () => void }) {
  const [g, setG] = useState<GymLog>(gym ?? { date, worked: [], note: "", feel: null, lifts: [], dadNote: "", at: "" });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (x: Partial<GymLog>) => { setG({ ...g, ...x }); setDirty(true); };
  async function save() {
    setBusy(true);
    try { const r = await api<{ gym: GymLog }>(`/api/w?${uq.slice(1)}`, { body: { action: "notes", type, ref: refId, ...g } }); setG(r.gym); setDirty(false); onSaved(); } finally { setBusy(false); }
  }
  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>What we worked on</h2>
      <div className="chips">{worked.map((w) => <button key={w} disabled={!canEdit} className={`chip ${g.worked.includes(w) ? "on" : ""}`} onClick={() => set({ worked: g.worked.includes(w) ? g.worked.filter((x) => x !== w) : [...g.worked, w] })}>{w}</button>)}</div>
      <div className="field-label" style={{ marginTop: 12 }}>How it felt</div>
      <div className="chips">{[1, 2, 3, 4, 5].map((v) => <button key={v} disabled={!canEdit} className={`chip ${g.feel === v ? "on" : ""}`} onClick={() => set({ feel: g.feel === v ? null : v })}>{FEEL[v]}</button>)}</div>
      <div className="field-label" style={{ marginTop: 12 }}>Key lifts or numbers (optional)</div>
      {g.lifts.map((l, i) => (
        <div key={i} className="lift-row">
          <input className="note-input" placeholder="e.g. Back squat" value={l.name} onChange={(e) => set({ lifts: g.lifts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
          <NumberInput aria-label="Weight (lb)" placeholder="lb" value={l.weight} decimals={1} onChange={(v) => set({ lifts: g.lifts.map((x, j) => (j === i ? { ...x, weight: v } : x)) })} />
          <NumberInput aria-label="Reps" placeholder="reps" value={l.reps} decimals={0} onChange={(v) => set({ lifts: g.lifts.map((x, j) => (j === i ? { ...x, reps: v } : x)) })} />
          <button className="link" aria-label="Remove lift" onClick={() => set({ lifts: g.lifts.filter((_, j) => j !== i) })}>✕</button>
        </div>
      ))}
      {canEdit && <button className="link small" onClick={() => set({ lifts: [...g.lifts, { name: "", weight: null, reps: null }] })}>+ Add a lift</button>}
      <textarea rows={3} style={{ marginTop: 10 }} disabled={!canEdit} placeholder={type === "gym" ? "What did Spencer have you do? Anything to remember?" : type === "lesson" ? "Cues to remember from the lesson" : "Anything to remember?"} value={g.note} onChange={(e) => set({ note: e.target.value })} />
      {(dad || g.dadNote) && <textarea rows={2} disabled={!dad} placeholder="Dad's note" value={g.dadNote} onChange={(e) => set({ dadNote: e.target.value })} />}
      {canEdit && <button className="primary wide" style={{ marginTop: 8 }} disabled={busy || !dirty} onClick={save}>{busy ? "Saving…" : dirty ? "Save" : g.at ? "Saved ✓" : "Save"}</button>}
    </section>
  );
}

export function MoveDay({ current, ref_, moved, athleteId, onClose, onSaved }: { current: string | null; ref_: string; moved: boolean; athleteId: string; onClose: () => void; onSaved: () => void }) {
  const [to, setTo] = useState<string | null | undefined>(undefined); // undefined = still picking; null = back to the suggested day
  const today = localDate();
  const days = Array.from({ length: 14 }, (_, i) => { const d = new Date(`${today}T12:00:00`); d.setDate(d.getDate() + i); return d.toLocaleDateString("en-CA"); });
  if (to !== undefined) return <ConfirmMove ref_={ref_} date={to} athleteId={athleteId} onClose={onClose} onBack={() => setTo(undefined)} onSaved={onSaved} />;
  return (
    <Sheet title="Move this session" onClose={onClose}>
      <div className="chips">
        {days.map((d) => <button key={d} className={`chip ${d === current ? "on" : ""}`} disabled={d === current} onClick={() => setTo(d)}>{new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</button>)}
      </div>
      {moved && <button className="wide" style={{ marginTop: 10 }} onClick={() => setTo(null)}>Back to the suggested day</button>}
    </Sheet>
  );
}

/** Gym with Spencer, a lesson or team practice: move this one to another day/time (that date only — the usual week stays). */
function MoveBlock({ type, date, block, title, athleteId, q }: { type: string; date: string; block: { kind: string; start: string; end: string }; title: string; athleteId: string; q: string }) {
  const [to, setTo] = useState({ date, start: block.start, end: block.end });
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const changed = to.date !== date || to.start !== block.start || to.end !== block.end;
  const t = (x: string) => { const [h, m] = x.split(":").map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`; };
  async function save() {
    setBusy(true); setErr("");
    try {
      await api("/api/schedule", { method: "PUT", body: { user: athleteId, move: { kind: block.kind, from: date, to: to.date, start: to.start, end: to.end } } });
      window.location.href = `/w/${type}/${to.date}${q}`;
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (<>
    <div className="wp-move">
      <input type="date" value={to.date} min={localDate()} onChange={(e) => e.target.value && setTo({ ...to, date: e.target.value })} aria-label="Day" />
      <input type="time" value={to.start} onChange={(e) => {
        const v = e.target.value; if (!v) return;
        // keep the same length when the start moves
        const mins = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
        const len = mins(to.end) - mins(to.start), e2 = Math.min(23 * 60 + 59, mins(v) + Math.max(15, len));
        setTo({ ...to, start: v, end: `${String(Math.floor(e2 / 60)).padStart(2, "0")}:${String(e2 % 60).padStart(2, "0")}` });
      }} aria-label="Starts" />
      <span className="small muted">to</span>
      <input type="time" value={to.end} onChange={(e) => e.target.value && setTo({ ...to, end: e.target.value })} aria-label="Ends" />
      {changed && <button className="primary small" disabled={to.end <= to.start} onClick={() => setConfirm(true)}>Move</button>}
    </div>
    {confirm && (
      <Sheet title={`Move ${title}?`} onClose={() => setConfirm(false)}>
        <p style={{ marginTop: 0 }}>From <b>{longDay(date)}, {t(block.start)}–{t(block.end)}</b><br />to <b>{longDay(to.date)}, {t(to.start)}–{t(to.end)}</b></p>
        <p className="small muted">Just this one — the usual week stays the same.{type === "gym" ? " Spencer's home sessions re-plan around it." : ""}</p>
        {err && <p className="error">{err}</p>}
        <div className="row" style={{ gap: 8, marginTop: 12 }}>
          <button style={{ flex: 1 }} onClick={() => setConfirm(false)} disabled={busy}>Cancel</button>
          <button className="primary" style={{ flex: 1 }} onClick={save} disabled={busy}>{busy ? "Moving…" : "Move it"}</button>
        </div>
      </Sheet>
    )}
  </>);
}

type MoveSlot = { key: string; week: number; day: number; title: string; date: string; done: boolean };
const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const slotName = (x: { week: number; day: number }) => `Week ${x.week} Day ${x.day}`;

/** Shows what a move changes (the app re-plans the rest) and saves it only when confirmed. */
export function ConfirmMove({ ref_, date, athleteId, onClose, onBack, onSaved }: { ref_: string; date: string | null; athleteId: string; onClose: () => void; onBack?: () => void; onSaved: () => void }) {
  const [prev, setPrev] = useState<{ before: MoveSlot[]; after: MoveSlot[] } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const today = localDate();
  useEffect(() => {
    api<{ before: MoveSlot[]; after: MoveSlot[] }>(`/api/spencer?user=${athleteId}`, { body: { action: "move", session: ref_, date, today, preview: true } })
      .then(setPrev, (e) => setErr((e as Error).message));
  }, [ref_, date, athleteId, today]);
  const was = (k: string, l: MoveSlot[]) => l.find((x) => x.key === k)?.date ?? null;
  const me = prev?.before.find((x) => x.key === ref_) ?? prev?.after.find((x) => x.key === ref_);
  const lands = prev ? was(ref_, prev.after) : null;
  const changes = prev ? [...new Set([...prev.before, ...prev.after].filter((x) => !x.done && x.key !== ref_).map((x) => x.key))]
    .map((k) => ({ x: [...prev.after, ...prev.before].find((y) => y.key === k)!, from: was(k, prev.before), to: was(k, prev.after) }))
    .filter((c) => c.from !== c.to) : [];
  const order = (l: MoveSlot[]) => l.filter((x) => !x.done).map((x) => x.key).join();
  const reordered = prev && order(prev.before.filter((x) => prev.after.some((y) => y.key === x.key))) !== order(prev.after.filter((x) => prev.before.some((y) => y.key === x.key)));
  async function save() {
    setBusy(true); setErr("");
    try { await api(`/api/spencer?user=${athleteId}`, { body: { action: "move", session: ref_, date, today } }); onSaved(); onClose(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet title={me ? `Move ${slotName(me)}?` : "Move this session?"} onClose={onClose}>
      {err ? <p className="error">{err}</p> : !prev ? <p className="muted small"><span className="spinner" />Checking the week…</p> : (<>
        <p style={{ marginTop: 0 }}>
          {me ? <b>{slotName(me)} · {me.title}</b> : "This session"} {date ? <>to <b>{longDay(date)}</b></> : <>back to the suggested day{lands ? <> (<b>{longDay(lands)}</b>)</> : null}</>}
          {date && lands !== date ? <span className="warn small"> — that day can&rsquo;t take it, so it lands {lands ? longDay(lands) : "later"}.</span> : null}
        </p>
        {changes.length ? (<>
          <p className="small muted" style={{ marginBottom: 4 }}>Also changes:</p>
          <ul className="small" style={{ margin: "0 0 8px", paddingLeft: 18 }}>
            {changes.map((c) => <li key={c.x.key}>{slotName(c.x)}: {c.from ? longDay(c.from) : "later"} → {c.to ? longDay(c.to) : "next week"}</li>)}
          </ul>
        </>) : <p className="small muted">Nothing else moves.</p>}
        {reordered && <p className="small warn">This changes the order of Spencer&rsquo;s sessions.</p>}
      </>)}
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <button style={{ flex: 1 }} onClick={onBack ?? onClose} disabled={busy}>{onBack ? "Back" : "Cancel"}</button>
        <button className="primary" style={{ flex: 1 }} disabled={!prev || busy} onClick={save}>{busy ? "Moving…" : "Move it"}</button>
      </div>
    </Sheet>
  );
}

/** Attach clips already in the app (e.g. ones taken before this page existed) to this workout. */
function AttachClips({ athleteId, sessionKey, have, onClose, onDone }: { athleteId?: string; sessionKey: string; have: string[]; onClose: () => void; onDone: () => void }) {
  const { data } = useClips(athleteId);
  const [pick, setPick] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const q = athleteId ? `?user=${athleteId}` : "";
  const list = (data?.clips ?? []).filter((c) => !have.includes(c.id) && c.kind !== "reel").slice(0, 60);
  async function attach() {
    setBusy(true);
    try { for (const id of pick) await api(`/api/clips${q}`, { body: { action: "update", id, sessionId: sessionKey } }); onDone(); } catch { setBusy(false); }
  }
  return (
    <Sheet title="Add clips to this workout" onClose={onClose}>
      {!data ? <p className="muted small"><span className="spinner" />Loading…</p> : !list.length ? <p className="small muted">No other clips yet.</p> : (<>
        <p className="small muted" style={{ marginTop: 0 }}>Tap the ones from this workout. Clips already on another workout move here.</p>
        <div className="clip-grid">{list.map((c) => <ClipThumb key={c.id} c={c} selected={pick.includes(c.id)} onClick={() => setPick((x) => (x.includes(c.id) ? x.filter((y) => y !== c.id) : [...x, c.id]))} />)}</div>
        <button className="primary wide" style={{ marginTop: 12 }} disabled={!pick.length || busy} onClick={attach}>{busy ? "Adding…" : `Add ${pick.length || ""} clip${pick.length === 1 ? "" : "s"}`}</button>
      </>)}
    </Sheet>
  );
}

const DONE_LINES = ["That's how D1 players are built. 💜", "Another one in the books. 🔥", "Banked. Future you says thanks.", "Work done. Spencer's going to like this one.", "One more step toward D1. ✓"];

function SpencerGymDay({ date, sp, dad, athleteId, onSaved }: { date: string; sp: { picked: string | null; options: { key: string; label: string }[] }; dad: boolean; athleteId: string; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const label = sp.options.find((x) => x.key === sp.picked)?.label;
  async function pick(key: string) {
    setBusy(true); setErr("");
    try { await api(`/api/spencer?user=${athleteId}`, { body: { action: "gymDay", date, key: key || null } }); onSaved(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="card">
      <h2 style={{ margin: 0 }}>Spencer&rsquo;s program</h2>
      {dad ? (<>
        <p className="small muted" style={{ margin: "4px 0 8px" }}>Which of his days did they do today? It counts as done, and her home sessions re-plan around it, in order.</p>
        <select value={sp.picked ?? ""} disabled={busy} onChange={(e) => pick(e.target.value)} aria-label="Spencer day done at the gym">
          <option value="">Not one of his program days</option>
          {sp.options.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </select>
        {err && <p className="error small">{err}</p>}
      </>) : <p className="small" style={{ margin: "4px 0 0" }}>{label ? <>Did <b>{label}</b> with Spencer. ✓</> : "Dad sets which of Spencer's days you did here."}</p>}
    </section>
  );
}
