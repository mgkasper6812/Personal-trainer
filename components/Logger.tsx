"use client";
import Link from "next/link";
import HeartRateShots from "./HeartRateShots";
import { IconPlay } from "./icons";
import { cardioExerciseFor, cardioNotes, cardioSet, isStrengthActivity, type Watch } from "@/lib/cardio";
import BackButton from "./BackButton";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { ExerciseStats } from "@/lib/data";
import { getExercise } from "@/lib/exercises";
import type { LoggedSet, SetType, Workout } from "@/lib/types";
import {
  buildExercise, columns, fmtClock, formatSet, loadActive, saveActive, targetLabel,
  type ActiveExercise, type ActiveWorkout,
} from "@/lib/workout-client";
import ExercisePicker from "./ExercisePicker";
import { ExerciseSheet } from "./ExerciseInfo";
import { NumberInput } from "./ui";
import RadarImport from "./RadarImport";
import RecordButton from "./ClipRecorder";
import QuickCheckIn from "./QuickCheckIn";
import { scaleLabel } from "@/lib/spencer";
import { applyReadings, RADAR_LABEL, radarFor, radarNote } from "@/lib/radar";

const NEXT_TYPE: Record<SetType, SetType> = { normal: "warmup", warmup: "drop", drop: "failure", failure: "normal" };
const TYPE_LABEL: Record<SetType, string> = { warmup: "W", drop: "D", failure: "F", normal: "" };

function beep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.2, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
    });
  } catch {}
}

const IDLE_MS = 30 * 60000; // matches the server's "still going?" push

export default function Logger() {
  const [w, setW] = useState<ActiveWorkout | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [stats, setStats] = useState<Record<string, ExerciseStats>>({});
  const [now, setNow] = useState(Date.now());
  const [picker, setPicker] = useState<null | { mode: "add" } | { mode: "swap"; index: number }>(null);
  const [menu, setMenu] = useState<number | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [radar, setRadar] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ ei: number; si: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const rang = useRef<number | null>(null);

  useEffect(() => { setW(loadActive()); setLoaded(true); }, []);
  const update = useCallback((fn: (w: ActiveWorkout) => ActiveWorkout) => {
    setW((cur) => { if (!cur) return cur; const next = { ...fn(cur), lastAt: Date.now() }; saveActive(next); return next; });
  }, []);

  // Previous performance for each exercise
  const ids = w?.exercises.map((e) => e.exerciseId).join(",") ?? "";
  useEffect(() => {
    if (!ids) return;
    api<{ stats: Record<string, ExerciseStats> }>(`/api/exercises/stats?ids=${ids}`).then((r) => setStats((s) => ({ ...s, ...r.stats })), () => {});
  }, [ids]);

  // Clock + rest timer (timer stored as an end time, so it survives the phone sleeping)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (w?.restEndsAt && now >= w.restEndsAt && rang.current !== w.restEndsAt) { rang.current = w.restEndsAt; beep(); }
  }, [now, w?.restEndsAt]);

  // Keep the screen awake during a workout
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const get = () => nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    if (w) get();
    const vis = () => document.visibilityState === "visible" && w && get();
    document.addEventListener("visibilitychange", vis);
    return () => { document.removeEventListener("visibilitychange", vis); lock?.release().catch(() => {}); };
  }, [!!w]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!loaded) return <main><p className="muted"><span className="spinner" />Loading…</p></main>;
  if (!w) return (
    <main>
      <h1>No workout in progress</h1>
      <p className="muted">Start one from Today or Routines.</p>
      <div className="row"><Link href="/today">Today</Link> · <Link href="/routines">Routines</Link></div>
    </main>
  );

  const setField = (ei: number, si: number, patch: Partial<LoggedSet>) =>
    update((x) => ({ ...x, exercises: x.exercises.map((e, i) => i !== ei ? e : { ...e, sets: e.sets.map((s, j) => j !== si ? s : { ...s, ...patch }) }) }));

  const toggleDone = (ei: number, si: number) => {
    const ex = w.exercises[ei];
    const s = ex.sets[si];
    const done = !s.done;
    const e = getExercise(ex.exerciseId)!;
    // Fill blanks from previous / target when ticking, like Hevy
    const prev = stats[ex.exerciseId]?.last?.sets.filter((x) => x.type !== "warmup")[si] ?? stats[ex.exerciseId]?.last?.sets[0];
    const patch: Partial<LoggedSet> = { done };
    if (done) {
      for (const c of columns(e.kind)) {
        if (s[c.key] == null) {
          const planReps = c.key === "reps" && ex.plan ? Number((ex.plan.sets[ex.sets.slice(0, si + 1).filter((x) => x.type !== "warmup").length - 1] ?? "").match(/\d+/g)?.map(Number).sort((a, b) => b - a)[0]) || undefined : undefined;
          const fallback = planReps ?? (prev?.[c.key] as number | undefined) ?? (c.key === "reps" ? ex.target?.repsMax ?? ex.target?.repsMin ?? undefined : undefined);
          if (fallback != null) (patch as Record<string, unknown>)[c.key] = fallback;
        }
      }
    }
    update((x) => {
      if (!x.startedAt && x.mode !== "past") x = { ...x, startedAt: new Date().toISOString(), mode: "live" };
      const exercises = x.exercises.map((e2, i) => i !== ei ? e2 : { ...e2, sets: e2.sets.map((s2, j) => j !== si ? s2 : { ...s2, ...patch }) });
      // Supersets: rest only after the last exercise in the group
      const group = ex.superset;
      const nextInGroup = group ? exercises.findIndex((e2, i) => i > ei && e2.superset === group) : -1;
      const rest = done && ex.restSec > 0 && nextInGroup < 0 && x.mode !== "past";
      return { ...x, exercises, restEndsAt: rest ? Date.now() + ex.restSec * 1000 : x.restEndsAt, restTotal: rest ? ex.restSec : x.restTotal };
    });
  };

  const addSet = (ei: number) => update((x) => ({
    ...x, exercises: x.exercises.map((e, i) => {
      if (i !== ei) return e;
      const last = e.sets[e.sets.length - 1];
      return { ...e, sets: [...e.sets, { ...last, type: "normal", done: false, rpe: undefined }] };
    }),
  }));
  const removeSet = (ei: number, si: number) => update((x) => ({ ...x, exercises: x.exercises.map((e, i) => i !== ei ? e : { ...e, sets: e.sets.filter((_, j) => j !== si) }) }));
  const move = (ei: number, d: -1 | 1) => update((x) => {
    const a = [...x.exercises]; const j = ei + d; if (j < 0 || j >= a.length) return x; [a[ei], a[j]] = [a[j], a[ei]]; return { ...x, exercises: a };
  });

  const started = !!w.startedAt;
  const past = w.mode === "past";
  const elapsed = started && !past ? (now - Date.parse(w.startedAt)) / 1000 : 0;
  const startNow = () => update((x) => ({ ...x, startedAt: new Date().toISOString(), mode: "live" }));
  const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const estMin = w.exercises.reduce((a, e) => a + (getExercise(e.exerciseId)?.kind === "cardio" ? (e.sets[0]?.minutes ?? e.target?.minutes ?? 0) : 0), 0) || 45;
  const logPast = () => update((x) => ({ ...x, mode: "past", startedAt: "", restEndsAt: null,
    past: x.past ?? { start: hhmm(new Date(Date.now() - estMin * 60000)), minutes: estMin } }));
  const setPast = (p: Partial<NonNullable<ActiveWorkout["past"]>>) => update((x) => ({ ...x, past: { start: x.past?.start ?? "12:00", minutes: x.past?.minutes ?? null, ...p } }));
  const doneSets = w.exercises.flatMap((e) => e.sets).filter((s) => s.done && s.type !== "warmup");
  const volume = doneSets.reduce((a, s) => a + (s.weight ?? 0) * (s.reps ?? 0), 0);
  const restLeft = w.restEndsAt ? (w.restEndsAt - now) / 1000 : 0;

  /** Live: when you started → now. Already done: the time and length you entered (or the screenshot's). */
  function times(endAt?: number) {
    if (!past) return { startedAt: w!.startedAt || new Date().toISOString(), endedAt: new Date(endAt ?? Date.now()).toISOString() };
    const mins = w!.past?.minutes ?? w!.watch?.durationMin ?? estMin;
    const start = new Date(`${w!.date}T${w!.past?.start ?? "12:00"}:00`);
    return { startedAt: start.toISOString(), endedAt: new Date(start.getTime() + mins * 60000).toISOString() };
  }
  async function finish(endAt?: number) {
    if (!w) return;
    const open = w.exercises.flatMap((e) => e.sets).filter((s) => !s.done).length;
    if (!doneSets.length) return setErr("Tick off at least one set first — or discard the workout.");
    if (open && !confirm(`${open} set${open > 1 ? "s are" : " is"} not ticked off. Finish anyway? Unticked sets won't be saved.`)) return;
    setSaving(true); setErr("");
    try {
      const body: Partial<Workout> = {
        id: w.id, date: w.date, name: w.name, routineKey: w.routineKey, ...times(endAt),
        notes: w.notes, watch: w.watch,
        exercises: w.exercises.map(({ target: _t, hint: _h, section: _s, plan: _p, ...e }) => ({ ...e, sets: e.sets.filter((s) => s.done) }))
          // Spencer's plan: keep skipped exercises (no sets) so his sheet can show "skipped"
          .filter((e) => e.sets.length || (w.routineKey?.startsWith("sp:") && e.blockKey)),
      };
      const r = await api<{ workout: Workout }>("/api/workouts", { body });
      saveActive(null);
      const sp = w.routineKey?.match(/^sp:\w+:(w\d+d\d+)$/);
      window.location.href = sp ? `/w/sp/${sp[1]}?done=1` : `/history/${r.workout.id}?done=1`;
    } catch (e) {
      setErr((e as Error).message); setSaving(false);
    }
  }

  function discard() {
    if (!confirm("Discard this workout? Nothing will be saved.")) return;
    saveActive(null);
    window.location.href = "/today";
  }

  return (
    <main className="logger">
      <div className="logger-head">
        <div style={{ minWidth: 0 }}>
          <BackButton fallback="/today" label="Minimize" />
          <input className="title-input" value={w.name} onChange={(e) => update((x) => ({ ...x, name: e.target.value }))} aria-label="Workout name" />
          <div className="row small muted" style={{ gap: 14 }}>
            <span className="display">{past ? `Already done${w.past?.minutes ? ` · ${w.past.minutes} min` : ""}` : started ? fmtClock(elapsed) : "Not started"}</span><span>{doneSets.length} set{doneSets.length === 1 ? "" : "s"}</span>{volume > 0 && <span>{volume.toLocaleString()} lb</span>}
          </div>
        </div>
        <button className="primary" onClick={() => finish()} disabled={saving}>{saving ? "Saving…" : past ? "Save" : "Finish"}</button>
      </div>
      {err && <p className="error">{err}</p>}

      {/* left open by mistake? finish it when she actually stopped */}
      {started && !past && w.lastAt && now - w.lastAt > IDLE_MS && w.lastAt > Date.parse(w.startedAt) && (
        <section className="card idle-card">
          <b>Still going?</b>
          <p className="small muted" style={{ margin: "4px 0 10px" }}>Nothing logged since {new Date(w.lastAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}{new Date(w.lastAt).toDateString() !== new Date(now).toDateString() ? ` on ${new Date(w.lastAt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}` : ""}.</p>
          <div className="row" style={{ gap: 8 }}>
            <button className="primary" style={{ flex: 1 }} disabled={saving} onClick={() => finish(w.lastAt)}>Finish at {new Date(w.lastAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</button>
            <button style={{ flex: 1 }} onClick={() => update((x) => x)}>Keep going</button>
          </div>
        </section>
      )}

      {!started && !past && (
        <section className="card start-panel">
          <button className="primary big wide row" style={{ justifyContent: "center", gap: 8 }} onClick={startNow}><IconPlay size={18} />Start now</button>
          <button className="wide" onClick={logPast}>Already done? Log it from your Watch or another app</button>
          <p className="small muted" style={{ margin: "8px 0 0", textAlign: "center" }}>The clock starts when you tap Start — or when you tick your first set.</p>
          {w.routineKey?.startsWith("sp:") && <p className="small" style={{ margin: "8px 0 0", textAlign: "center" }}>👀 Spencer sees every set you tick, right in his sheet. Log them all.</p>}
          <QuickCheckIn />
        </section>
      )}
      {past && (
        <section className="card start-panel">
          <div className="row between"><span className="eyebrow">Already done</span><button className="link small" onClick={() => update((x) => ({ ...x, mode: undefined }))}>Do it live instead</button></div>
          <div className="row" style={{ gap: 10, flexWrap: "nowrap", marginTop: 10 }}>
            <label className="small" style={{ flex: 1 }}>Started at<input type="time" value={w.past?.start ?? ""} onChange={(e) => e.target.value && setPast({ start: e.target.value })} /></label>
            <label className="small" style={{ flex: 1 }}>Minutes<NumberInput value={w.past?.minutes ?? null} decimals={0} onChange={(v) => setPast({ minutes: v })} /></label>
          </div>
          <p className="small muted" style={{ margin: "10px 0 6px" }}>Fastest: add the summary screenshot from Apple Fitness, the Watch or Strava — it fills in the time, length, heart rate and cardio numbers.</p>
          <HeartRateShots value={w.watch} label="Add Watch / Strava screenshot" onChange={(v) => update((x) => ({
            ...x, watch: v, exercises: applyCardioShot(x.exercises, v),
            past: v?.durationMin || v?.startTime ? { start: v.startTime ?? x.past?.start ?? "12:00", minutes: v.durationMin ? Math.round(v.durationMin) : x.past?.minutes ?? null } : x.past,
          }))} />
          <p className="small muted" style={{ margin: "10px 0 0" }}>Then tick off what you did below and tap Save.</p>
        </section>
      )}

      {w.coachNote && <div className="card coach-note"><b>Coach</b><p className="small" style={{ margin: "4px 0 0" }}>{w.coachNote}</p></div>}
      {w.exercises.map((ex, ei) => <Fragment key={`${ex.exerciseId}-${ei}`}>
        {ex.section && ex.section !== w.exercises[ei - 1]?.section && <h3 className="lg-section">{ex.section}</h3>}
        <ExerciseCard ex={ex} ei={ei} stats={stats[ex.exerciseId]}
        onRir={(v) => update((x) => ({ ...x, exercises: x.exercises.map((e, i) => i === ei ? { ...e, rir: v } : e) }))}
        menuOpen={menu === ei} setMenu={(o) => setMenu(o ? ei : null)}
        onField={setField} onToggle={toggleDone} onAddSet={addSet} onRemoveSet={removeSet} onEditSet={(si) => setEdit({ ei, si })}
        onNotes={(v) => update((x) => ({ ...x, exercises: x.exercises.map((e, i) => i === ei ? { ...e, notes: v } : e) }))}
        onRest={(v) => update((x) => ({ ...x, exercises: x.exercises.map((e, i) => i === ei ? { ...e, restSec: v } : e) }))}
        onSuperset={(v) => update((x) => ({ ...x, exercises: x.exercises.map((e, i) => i === ei ? { ...e, superset: v } : e) }))}
        onMove={(d) => move(ei, d)} onSwap={() => setPicker({ mode: "swap", index: ei })}
        onRemove={() => update((x) => ({ ...x, exercises: x.exercises.filter((_, i) => i !== ei) }))}
        onInfo={() => setInfo(ex.exerciseId)}
        onRadar={() => setRadar(ei)}
        clipLink={{ exerciseId: ex.exerciseId, workoutId: w.id, date: w.date, sessionId: w.routineKey?.startsWith("practice-") ? w.routineKey.slice(9) : w.routineKey?.startsWith("sp:") ? w.routineKey : null }}
      /></Fragment>)}
      {radar !== null && w.exercises[radar] && <RadarImport kind={w.exercises[radar].target?.radar ?? radarFor(w.exercises[radar].exerciseId) ?? (getExercise(w.exercises[radar].exerciseId)?.kind === "throws" ? "throw" : "ev")}
        onClose={() => setRadar(null)} onDone={(r, kind) => update((x) => ({ ...x, exercises: x.exercises.map((e, i) => i === radar
          ? { ...e, sets: applyReadings(e.sets, kind, r), notes: [e.notes, radarNote(kind, r)].filter(Boolean).join(" · ") } : e) }))} />}
      {info && <ExerciseSheet id={info} onClose={() => setInfo(null)} />}
      {edit && w.exercises[edit.ei]?.sets[edit.si] && (() => {
        const ex = w.exercises[edit.ei]; const e = getExercise(ex.exerciseId)!; const st = ex.sets[edit.si];
        const working = ex.sets.slice(0, edit.si + 1).filter((x) => x.type !== "warmup").length;
        const prevSet = stats[ex.exerciseId]?.last?.sets.filter((x) => x.type !== "warmup")[working - 1];
        return <SetEditor name={e.name} kind={e.kind} n={edit.si + 1} set={st} prev={prevSet} target={ex.plan?.sets[working - 1] ?? (ex.target?.repsMax ?? ex.target?.repsMin ?? null)?.toString() ?? null}
          prevInWorkout={edit.si > 0 ? ex.sets[edit.si - 1] : undefined}
          onChange={(p) => setField(edit.ei, edit.si, p)}
          onDone={() => { if (!st.done) toggleDone(edit.ei, edit.si); const nx = ex.sets.findIndex((x, j) => j > edit.si && !x.done); setEdit(nx >= 0 ? { ei: edit.ei, si: nx } : null); }}
          onClose={() => setEdit(null)} />;
      })()}

      <button className="wide" onClick={() => setPicker({ mode: "add" })}>+ Add exercise</button>
      {!past && <section className="card" style={{ marginTop: 12 }}>
        <span className="eyebrow">Heart rate &amp; cardio</span>
        <div style={{ marginTop: 8 }}>
          <HeartRateShots value={w.watch} onChange={(v) => update((x) => ({ ...x, watch: v, exercises: applyCardioShot(x.exercises, v) }))} />
        </div>
      </section>}
      {w.routineKey?.startsWith("sp:") && <div className="field-label" style={{ marginTop: 12 }}>Reflection for Spencer (goes in his sheet)</div>}
      <div className="chips quick-tags" style={{ marginTop: 10 }}>
        {["Felt strong", "Heavy", "Easy", "Tired", "Tight", "Pain"].map((t) => {
          const on = w.notes.split(/ · |\n/).some((x) => x.trim() === t);
          return <button key={t} className={`chip ${on ? "on" : ""}`} onClick={() => update((x) => {
            const parts = x.notes ? x.notes.split(" · ").filter(Boolean) : [];
            const next = on ? parts.filter((p) => p.trim() !== t) : [...parts, t];
            return { ...x, notes: next.join(" · ") };
          })}>{t}</button>;
        })}
      </div>
      {w.notes.split(" · ").includes("Pain") && <p className="small why">Where does it hurt? Add it below (e.g. &ldquo;right shoulder, sharp on throws&rdquo;), and tell Dad.</p>}
      <textarea rows={w.routineKey?.startsWith("sp:") ? 3 : 2} placeholder={w.routineKey?.startsWith("sp:") ? "How did it feel? Anything hurt, too easy, too hard?" : "Workout notes"} value={w.notes} onChange={(e) => update((x) => ({ ...x, notes: e.target.value }))} style={{ marginTop: 12 }} />
      <button className="wide danger-text" onClick={discard} style={{ marginTop: 12 }}>Discard workout</button>

      {w.restEndsAt && restLeft > -3 && (
        <div className={`rest-bar ${restLeft <= 0 ? "done" : ""}`}>
          <div className="rest-fill" style={{ width: `${Math.max(0, Math.min(100, (restLeft / (w.restTotal || 1)) * 100))}%` }} />
          <button onClick={() => update((x) => ({ ...x, restEndsAt: (x.restEndsAt ?? Date.now()) - 15000 }))}>−15</button>
          <b>{restLeft > 0 ? `Rest ${fmtClock(restLeft)}` : "Rest done — go!"}</b>
          <button onClick={() => update((x) => ({ ...x, restEndsAt: (x.restEndsAt ?? Date.now()) + 15000, restTotal: x.restTotal + 15 }))}>+15</button>
          <button onClick={() => update((x) => ({ ...x, restEndsAt: null }))}>Skip</button>
        </div>
      )}

      {picker && <ExercisePicker title={picker.mode === "swap" ? "Swap exercise" : "Add exercise"} onClose={() => setPicker(null)} onPick={(e) => {
        const fresh = buildExercise({ exerciseId: e.id, sets: 3, warmupSets: 0, repsMin: e.kind === "weight_reps" || e.kind === "reps" ? 8 : null, repsMax: e.kind === "weight_reps" || e.kind === "reps" ? 12 : null, seconds: e.kind === "duration" ? 30 : null, minutes: e.kind === "cardio" ? 20 : null, count: e.kind === "swings" || e.kind === "throws" ? 10 : null, weightLb: null, targetRpe: null, tempo: null, restSec: 90, superset: null, notes: null }, stats[e.id]);
        update((x) => picker.mode === "swap"
          ? { ...x, exercises: x.exercises.map((ex, i) => i === picker.index ? { ...fresh, sets: fresh.sets.slice(0, Math.max(1, ex.sets.length)) } : ex) }
          : { ...x, exercises: [...x.exercises, fresh] });
        setPicker(null);
      }} />}
    </main>
  );
}

function ExerciseCard(props: {
  ex: ActiveExercise; ei: number; stats?: ExerciseStats; menuOpen: boolean; setMenu: (o: boolean) => void;
  onField: (ei: number, si: number, p: Partial<LoggedSet>) => void; onToggle: (ei: number, si: number) => void; onEditSet: (si: number) => void;
  onAddSet: (ei: number) => void; onRemoveSet: (ei: number, si: number) => void; onNotes: (v: string) => void;
  onRest: (v: number) => void; onSuperset: (v: string | null) => void; onMove: (d: -1 | 1) => void; onSwap: () => void; onRemove: () => void;
  onInfo: () => void;
  onRadar: () => void;
  onRir: (v: number | null) => void;
  clipLink: { exerciseId: string; workoutId: string; date: string; sessionId: string | null };
}) {
  const { ex, ei, stats } = props;
  const e = getExercise(ex.exerciseId)!;
  const cols = columns(e.kind);
  const prevSets = stats?.last?.sets ?? [];
  const prevWorking = prevSets.filter((s) => s.type !== "warmup");
  const prevWarm = prevSets.filter((s) => s.type === "warmup");
  let wi = 0, ni = 0;
  return (
    <section className={`card ex-card ${ex.superset ? "superset" : ""}`}>
      <div className="row between">
        <div>
          {ex.superset && <span className="pill green" style={{ marginRight: 6 }}>Superset {ex.superset}</span>}
          <button className="ex-name link" onClick={() => props.onInfo()} aria-label={`${e.name}: how-to and demo`}>{e.name} <span className="small" style={{ fontWeight: 600 }}>ⓘ</span></button>
          <div className="rx" style={{ marginTop: 4 }}>
            {targetLabel(e.kind, ex.target) && <span>{targetLabel(e.kind, ex.target)}</span>}
            {ex.target?.weightLb ? <span className="w">Start {ex.target.weightLb} lb</span> : null}
            {ex.target?.targetRpe ? <span>RPE {ex.target.targetRpe}</span> : null}
            {ex.target?.tempo ? <span>Tempo {ex.target.tempo}</span> : null}
            {ex.restSec > 0 && <span>Rest {fmtClock(ex.restSec)}</span>}
          </div>
        </div>
        <button className="link" aria-label="Exercise options" onClick={() => props.setMenu(!props.menuOpen)}>•••</button>
      </div>
      {props.menuOpen && (
        <div className="ex-menu">
          <button onClick={() => { props.onMove(-1); props.setMenu(false); }}>Move up</button>
          <button onClick={() => { props.onMove(1); props.setMenu(false); }}>Move down</button>
          <button onClick={() => { props.onSwap(); props.setMenu(false); }}>Swap exercise</button>
          <button onClick={() => { props.onSuperset(ex.superset ? null : "A"); props.setMenu(false); }}>{ex.superset ? "Remove superset" : "Superset with neighbors (A)"}</button>
          <label className="small">Rest
            <select value={ex.restSec} onChange={(ev) => props.onRest(Number(ev.target.value))}>
              {[0, 30, 45, 60, 90, 120, 150, 180, 240].map((s) => <option key={s} value={s}>{s ? fmtClock(s) : "Off"}</option>)}
            </select>
          </label>
          <button className="danger-text" onClick={() => { props.onRemove(); props.setMenu(false); }}>Remove exercise</button>
        </div>
      )}
      {ex.plan && (
        <div className="plan-line">
          {ex.plan.text && <span>Wk {ex.plan.week}: {ex.plan.text}</span>}
          {ex.plan.rir && <span>RIR {ex.plan.rir}</span>}
          {ex.plan.load && <span className="load">{ex.plan.load}</span>}
        </div>
      )}
      {ex.plan?.rir && (
        <div className="rir-pick"><span>Reps left in the tank on your last set:</span>
          {[0, 1, 2, 3, 4].map((v) => <button key={v} className={`chip ${ex.rir === v ? "on" : ""}`} onClick={() => props.onRir(ex.rir === v ? null : v)}>{v === 4 ? "4+" : v}</button>)}
          {ex.rir != null && scaleLabel(ex.plan.scale, ex.rir) && <span className="small" style={{ width: "100%" }}>= <b>{scaleLabel(ex.plan.scale, ex.rir)}</b> on Spencer&rsquo;s scale</span>}
        </div>
      )}
      {ex.hint && <p className="small hint">{ex.hint}</p>}
      {(e.kind === "swings" || e.kind === "throws") && (
        <button className={`radar-btn ${ex.target?.radar ? "on" : ""}`} onClick={() => props.onRadar()}>
          Pocket Radar{ex.target?.radar ? ` · ${RADAR_LABEL[ex.target.radar]}` : ""} — add readings
        </button>
      )}
      {(() => {
        const skill = e.kind === "swings" || e.kind === "throws" || e.kind === "sprint" || e.tags.includes("fielding");
        if (ex.section?.startsWith("Warm")) return null;
        return (
          <RecordButton className="in-card" link={props.clipLink} label={skill ? "Record a rep" : "Record a set"}
            values={skill ? ex.sets.map((s) => s.topEV ?? s.topSpeed ?? (e.kind === "sprint" ? s.seconds : undefined)).filter((v): v is number => typeof v === "number") : []}
            details={skill ? [] : ex.sets.filter((s) => s.type !== "warmup" && (s.reps != null || s.weight != null || s.seconds != null || s.distance != null)).map((s) => (e.kind === "weight_reps" && s.weight != null && s.reps != null ? `${s.weight} lb × ${s.reps}` : formatSet(e.kind, s))).filter(Boolean)} />
        );
      })()}
      <p className="small muted cue">{ex.target?.notes || e.cue}</p>
      <input className="note-input" placeholder="Add a note" value={ex.notes} onChange={(ev) => props.onNotes(ev.target.value)} />
      <table className="sets">
        <thead><tr><th>SET</th><th>PREVIOUS</th>{cols.map((c) => <th key={c.key}>{c.label}</th>)}<th>✓</th></tr></thead>
        <tbody>
          {ex.sets.map((s, si) => {
            const isWarm = s.type === "warmup";
            const label = isWarm ? "W" : s.type === "normal" ? String(++ni) : TYPE_LABEL[s.type];
            const prev = isWarm ? prevWarm[wi++] : prevWorking[ni - 1];
            return (
              <tr key={si} className={s.done ? "done" : ""}>
                <td><button className={`set-type ${s.type}`} title="Tap to change set type" onClick={() => props.onField(ei, si, { type: NEXT_TYPE[s.type] })}
                  onContextMenu={(ev) => { ev.preventDefault(); if (confirm("Delete this set?")) props.onRemoveSet(ei, si); }}>{label}</button></td>
                <td className="prev small muted">{prev ? <button className="link small prev-copy" title="Use last time's numbers" onClick={() => props.onField(ei, si, Object.fromEntries(cols.map((c) => [c.key, prev[c.key]]).filter(([, x]) => x != null)))}>{formatSet(e.kind, prev)}</button> : "—"}</td>
                {cols.map((c) => {
                  const ph = c.key === "reps" ? (ex.plan ? (ex.plan.sets[isWarm ? -1 : ni - 1] ?? "") : String(ex.target?.repsMax ?? ex.target?.repsMin ?? (prev?.reps ?? ""))) : prev?.[c.key] != null ? String(prev[c.key]) : "";
                  const v = s[c.key] as number | undefined;
                  return (
                    <td key={c.key}>
                      <button className={`cell cell-btn ${v == null ? "ph" : ""}`} onClick={() => props.onEditSet(si)} aria-label={`${c.label}, set ${si + 1}`}>{v != null ? v : ph || "–"}</button>
                    </td>
                  );
                })}
                <td><button className={`tick ${s.done ? "on" : ""}`} aria-label={s.done ? "Undo set" : "Complete set"} onClick={() => props.onToggle(ei, si)}>✓</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="row between">
        <button className="link" onClick={() => props.onAddSet(ei)}>+ Add set</button>
        {ex.sets.length > 1 && <button className="link small muted" onClick={() => props.onRemoveSet(ei, ex.sets.length - 1)}>Remove last set</button>}
      </div>
    </section>
  );
}

/**
 * Log everything a cardio screenshot shows (minutes, miles, heart rate, calories, pace, climb, zones) on the workout's cardio entry:
 * the plan's cardio exercise if it has one that isn't done yet, else a new one. Strength-workout screenshots only add heart rate.
 */
function applyCardioShot(exercises: ActiveExercise[], v: Watch | undefined): ActiveExercise[] {
  // undo what an earlier screenshot did, so re-reading or removing is clean
  const base = exercises.filter((e) => e.fromShot !== "added").map((e) => (e.fromShot === "filled"
    ? { ...e, fromShot: undefined, notes: "", sets: e.sets.map((s, i) => (i === 0 ? { ...s, done: false, miles: undefined, avgHR: undefined, maxHR: undefined, calories: undefined } : s)) } : e));
  if (!v || isStrengthActivity(v.activity) || !(v.durationMin || v.distanceMi)) return base;
  const notes = cardioNotes(v);
  const i = base.findIndex((e) => getExercise(e.exerciseId)?.kind === "cardio" && !e.sets.some((s) => s.done));
  if (i >= 0) {
    const e = base[i];
    return base.map((x, j) => (j === i ? { ...e, fromShot: "filled" as const, notes: [e.notes, notes].filter(Boolean).join(" · "), sets: [cardioSet(v, e.sets[0]), ...e.sets.slice(1).filter((s) => s.done)] } : x));
  }
  return [...base, { exerciseId: cardioExerciseFor(v.activity ?? ""), notes, restSec: 0, superset: null, sets: [cardioSet(v)], fromShot: "added" as const }];
}

const STEP: Partial<Record<keyof LoggedSet, number[]>> = { weight: [2.5, 5], reps: [1], seconds: [5], minutes: [1], count: [1], topSpeed: [0.5], topEV: [0.5], distance: [1], miles: [0.1], avgHR: [1] };
/** Big −/+ controls for one set, so she rarely needs the keyboard. "Done" ticks it and moves to the next set. */
function SetEditor({ name, kind, n, set, prev, prevInWorkout, target, onChange, onDone, onClose }: {
  name: string; kind: import("@/lib/exercises").ExerciseKind; n: number; set: LoggedSet; prev?: LoggedSet; prevInWorkout?: LoggedSet; target: string | null;
  onChange: (p: Partial<LoggedSet>) => void; onDone: () => void; onClose: () => void;
}) {
  const cols = columns(kind);
  const targetReps = target ? Number(target.match(/\d+/g)?.map(Number).sort((a, b) => b - a)[0]) || undefined : undefined;
  const fill = (src?: LoggedSet) => src && onChange(Object.fromEntries(cols.map((c) => [c.key, src[c.key]]).filter(([, x]) => x != null)));
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet set-ed" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${name} set ${n}`}>
        <div className="row between"><b>{name} · set {n}</b><button className="link" onClick={onClose}>Close</button></div>
        {target && <p className="small muted" style={{ margin: "2px 0 0" }}>Target: {target}{prev ? ` · last time ${formatSet(kind, prev)}` : ""}</p>}
        {cols.map((c) => {
          const v = set[c.key] as number | undefined;
          const steps = STEP[c.key] ?? [1];
          const base = v ?? (c.key === "reps" ? targetReps ?? (prev?.reps as number | undefined) : (prev?.[c.key] as number | undefined)) ?? 0;
          const bump = (d: number) => onChange({ [c.key]: Math.max(0, Math.round((base + d) * 100) / 100) });
          return (
            <div key={c.key} className="se-row">
              <span className="se-l">{c.label}</span>
              <div className="se-ctl" style={{ gridTemplateColumns: `repeat(${steps.length}, auto) minmax(90px, 1fr) repeat(${steps.length}, auto)` }}>
                {[...steps].reverse().map((st) => <button key={`m${st}`} onClick={() => bump(-st)}>−{st}</button>)}
                <NumberInput className="se-val" value={v ?? null} decimals={c.key === "weight" || c.key === "topSpeed" || c.key === "topEV" || c.key === "miles" ? 1 : 0} placeholder={String(base || "")} onChange={(x) => onChange({ [c.key]: x ?? undefined })} />
                {steps.map((st) => <button key={`p${st}`} onClick={() => bump(st)}>+{st}</button>)}
              </div>
            </div>
          );
        })}
        <div className="row" style={{ gap: 8, marginTop: 8 }}>
          {prev && <button className="small" style={{ flex: 1 }} onClick={() => fill(prev)}>Same as last time</button>}
          {prevInWorkout && <button className="small" style={{ flex: 1 }} onClick={() => fill(prevInWorkout)}>Same as set {n - 1}</button>}
        </div>
        <button className="primary big wide" style={{ marginTop: 10 }} onClick={() => {
          // fill blanks from the target / last time, like ticking the set does
          const p: Partial<LoggedSet> = {};
          for (const c of cols) if (set[c.key] == null) { const fb = c.key === "reps" ? targetReps ?? prev?.reps : prev?.[c.key]; if (fb != null) (p as Record<string, unknown>)[c.key] = fb; }
          if (Object.keys(p).length) onChange(p);
          onDone();
        }}>{set.done ? "Next set" : "Done ✓"}</button>
      </div>
    </div>
  );
}
