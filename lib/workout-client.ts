"use client";
import { getExercise, type ExerciseKind } from "./exercises";
import type { Routine, RoutineExercise } from "./schemas";
import type { ExerciseStats } from "./data";
import type { LoggedExercise, LoggedSet } from "./types";

// The in-progress workout lives in localStorage so it survives the app closing, a phone lock or a lost connection.

export type Target = { repsMin: number | null; repsMax: number | null; seconds: number | null; minutes: number | null; count: number | null;
  weightLb?: number | null; targetRpe?: number | null; tempo?: string | null; notes?: string | null; radar?: "ev" | "throw" | null };
export type ActiveExercise = LoggedExercise & { target?: Target; hint?: string; fromShot?: "filled" | "added";
  // from Spencer's sheet
  section?: string; // "Block 1"…
  plan?: { text: string; sets: string[]; rir: string | null; load: string | null; note: string; week: number; scale?: import("./spencer").Scale | null };
};
export type ActiveWorkout = {
  id: string;
  date: string;
  name: string;
  routineKey: string | null;
  startedAt: string; // "" until you tap Start (or choose "Already done")
  mode?: "live" | "past";
  past?: { start: string; minutes: number | null }; // "Already done": local HH:MM and length
  exercises: ActiveExercise[];
  restEndsAt: number | null;
  restTotal: number;
  notes: string;
  watch?: import("./types").Workout["watch"];
  coachNote?: string; // the coach's focus for this session
  lastAt?: number; // last time she did anything in it (ms) — for "still going?" and "finish at the last set"
};

const LEGACY_KEY = "ft-active-workout";
// Per person, so a parent viewing a family member's app never sees (or overwrites) their own workout in progress.
function keyFor() {
  const uid = typeof document !== "undefined" ? document.documentElement.dataset.uid : undefined;
  return uid ? `${LEGACY_KEY}:${uid}` : LEGACY_KEY;
}
export function loadActive(): ActiveWorkout | null {
  try {
    const KEY = keyFor();
    let s = localStorage.getItem(KEY);
    if (!s && KEY !== LEGACY_KEY && document.documentElement.dataset.viewing !== "1") {
      // one-time move of a workout saved before keys were per person
      s = localStorage.getItem(LEGACY_KEY);
      if (s) { localStorage.setItem(KEY, s); localStorage.removeItem(LEGACY_KEY); }
    }
    return s ? (JSON.parse(s) as ActiveWorkout) : null;
  } catch { return null; }
}
export function saveActive(w: ActiveWorkout | null) {
  try { const KEY = keyFor(); w ? localStorage.setItem(KEY, JSON.stringify(w)) : localStorage.removeItem(KEY); } catch {}
  beat(w);
}

// Tell the server a live workout is open (and when she last touched it) so a forgotten one gets a "still going?" push.
let beatTimer: ReturnType<typeof setTimeout> | null = null;
function beat(w: ActiveWorkout | null) {
  if (typeof window === "undefined" || document.documentElement.dataset.viewing === "1") return; // Dad looking at her app doesn't count
  if (beatTimer) clearTimeout(beatTimer);
  const live = w && w.startedAt && w.mode !== "past";
  beatTimer = setTimeout(() => {
    fetch("/api/active", live
      ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: w!.id, name: w!.name, startedAt: w!.startedAt, lastAt: w!.lastAt ?? Date.now() }), keepalive: true }
      : { method: "DELETE", keepalive: true }).catch(() => {});
  }, live ? 2000 : 0);
}

export const columns = (kind: ExerciseKind): { key: keyof LoggedSet; label: string; step?: number }[] => {
  switch (kind) {
    case "weight_reps": return [{ key: "weight", label: "LB", step: 2.5 }, { key: "reps", label: "REPS" }];
    case "reps": return [{ key: "reps", label: "REPS" }];
    case "duration": return [{ key: "seconds", label: "SEC" }];
    case "cardio": return [{ key: "minutes", label: "MIN" }, { key: "miles", label: "MI", step: 0.1 }, { key: "avgHR", label: "AVG HR" }];
    case "swings": return [{ key: "count", label: "SWINGS" }, { key: "topSpeed", label: "BAT MPH" }, { key: "topEV", label: "EV MPH" }];
    case "throws": return [{ key: "count", label: "THROWS" }, { key: "topSpeed", label: "MPH" }];
    case "sprint": return [{ key: "seconds", label: "SEC" }];
    case "jump": return [{ key: "distance", label: "IN" }];
  }
};

export function formatSet(kind: ExerciseKind, s: Partial<LoggedSet>) {
  switch (kind) {
    case "weight_reps": return s.weight != null && s.reps != null ? `${s.weight} × ${s.reps}` : "";
    case "reps": return s.reps != null ? `${s.reps} reps` : "";
    case "duration": return s.seconds != null ? `${s.seconds}s` : "";
    case "cardio": return [s.minutes && `${s.minutes} min`, s.miles && `${s.miles} mi`, s.avgHR && `avg ${s.avgHR} bpm`, s.maxHR && `max ${s.maxHR}`, s.calories && `${s.calories} kcal`].filter(Boolean).join(" · ");
    case "swings": return [s.count && `${s.count} sw`, s.topSpeed && `${s.topSpeed} mph`, s.topEV && `EV ${s.topEV}`].filter(Boolean).join(" · ");
    case "throws": return [s.count && `${s.count}`, s.topSpeed && `${s.topSpeed} mph`].filter(Boolean).join(" · ");
    case "sprint": return s.seconds != null ? `${s.seconds}s` : "";
    case "jump": return s.distance != null ? `${s.distance}"` : "";
  }
}

/** Expand a routine into loggable sets, pre-filled from last time (Hevy-style), with a progression hint. */
/** The coach's targets for this routine's next session (adults); `coach` false = the rule-based athlete path. */
export type CoachTargets = { coach: boolean; note: string | null; targets: Record<string, { decision: string; sets: number | null; repsMin: number | null; repsMax: number | null;
  weightLb: number | null; seconds: number | null; minutes: number | null; why: string }> };

export function fromRoutine(routine: Routine, date: string, stats: Record<string, ExerciseStats>, deload: boolean, coach?: CoachTargets): ActiveWorkout {
  return {
    id: crypto.randomUUID(),
    date,
    name: routine.name,
    routineKey: routine.key,
    startedAt: new Date().toISOString(),
    exercises: routine.exercises.map((r) => buildExercise(r, stats[r.exerciseId], deload, coach)),
    restEndsAt: null,
    restTotal: 0,
    notes: "",
    ...(coach?.note ? { coachNote: coach.note } : {}),
  };
}

export function buildExercise(r0: RoutineExercise, st: ExerciseStats | undefined, deload = false, coach?: CoachTargets): ActiveExercise {
  const e = getExercise(r0.exerciseId)!;
  const last = st?.last?.sets.filter((s) => s.type !== "warmup") ?? [];
  // Coach-set targets (adults): the coach decided next time's load, reps, time and sets after looking at how it's going.
  const ct = coach?.targets[r0.exerciseId];
  if (coach?.coach) {
    const r: RoutineExercise = { ...r0, sets: ct?.sets ?? r0.sets, repsMin: ct?.repsMin ?? r0.repsMin, repsMax: ct?.repsMax ?? r0.repsMax,
      seconds: ct?.seconds ?? (last.length && e.kind === "duration" ? Math.max(...last.map((s) => s.seconds ?? 0)) || r0.seconds : r0.seconds),
      minutes: ct?.minutes ?? r0.minutes, weightLb: ct?.weightLb ?? r0.weightLb };
    const lastW = last.length ? Math.max(...last.map((s) => s.weight ?? 0)) || undefined : undefined;
    const weight = ct?.weightLb ?? lastW ?? r.weightLb ?? undefined;
    const hint = ct ? `Coach: ${ct.why}` : last.length ? "Same as last time — your coach sets new targets after each workout." : undefined;
    return assemble(r, e, weight, hint);
  }
  const r = r0;
  let weight = last.length ? Math.max(...last.map((s) => s.weight ?? 0)) || undefined : r.weightLb ?? undefined;
  let hint: string | undefined;
  if (e.kind === "weight_reps" && last.length && r.repsMax && weight) {
    const allTop = last.every((s) => (s.reps ?? 0) >= r.repsMax!);
    if (allTop && !deload) { weight += 5; hint = `You hit ${r.repsMax} reps on every set last time — +5 lb today.`; }
  }
  if (deload && weight) { weight = Math.round((weight * 0.85) / 2.5) * 2.5; hint = "Lighter week: ~85% of your usual weight."; }
  return assemble(r, e, weight, hint);
}

function assemble(r: RoutineExercise, e: NonNullable<ReturnType<typeof getExercise>>, weight: number | undefined, hint: string | undefined): ActiveExercise {
  const target: Target = { repsMin: r.repsMin, repsMax: r.repsMax, seconds: r.seconds, minutes: r.minutes, count: r.count,
    weightLb: r.weightLb, targetRpe: r.targetRpe ?? null, tempo: r.tempo ?? null, notes: r.notes, radar: r.radar ?? null };
  const base = (): LoggedSet => ({
    type: "normal", done: false,
    weight: e.kind === "weight_reps" ? weight : undefined,
    seconds: r.seconds ?? undefined, minutes: r.minutes ?? undefined, count: r.count ?? undefined,
  });
  const warm: LoggedSet[] = Array.from({ length: r.warmupSets }, () => ({ ...base(), type: "warmup", weight: weight ? Math.round((weight * 0.5) / 5) * 5 : undefined }));
  return {
    exerciseId: r.exerciseId,
    notes: r.notes ?? "",
    restSec: r.restSec || 90,
    superset: r.superset,
    sets: [...warm, ...Array.from({ length: Math.max(1, r.sets) }, base)],
    target,
    hint,
  };
}

export function targetLabel(kind: ExerciseKind, t?: Target) {
  if (!t) return "";
  if (kind === "weight_reps" || kind === "reps" || kind === "jump")
    return t.repsMin ? (t.repsMax && t.repsMax !== t.repsMin ? `${t.repsMin}–${t.repsMax} reps` : `${t.repsMin} reps`) : "";
  if (kind === "duration") return t.seconds ? `${t.seconds}s` : "";
  if (kind === "cardio") return t.minutes ? `${t.minutes} min` : "";
  if (kind === "swings" || kind === "throws") return t.count ? `${t.count} per set` : "";
  return "";
}

export const fmtClock = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
};

/** Start a workout from a routine (or an empty one) and open the logger. */
export async function startWorkout(routine: Routine | null, date: string, deload = false, alreadyDone = false) {
  const active = loadActive();
  if (active && !confirm(`You have "${active.name}" in progress. Discard it and start a new workout?`)) {
    window.location.href = "/workout";
    return;
  }
  let stats: Record<string, ExerciseStats> = {};
  if (routine?.exercises.length) {
    try {
      const res = await fetch(`/api/exercises/stats?ids=${routine.exercises.map((e) => e.exerciseId).join(",")}`);
      if (res.ok) stats = (await res.json()).stats;
    } catch {}
  }
  let coach: CoachTargets | undefined;
  if (routine?.key && !routine.key.startsWith("practice-") && !routine.key.startsWith("sp:")) {
    try { const res = await fetch(`/api/progression?routine=${encodeURIComponent(routine.key)}`); if (res.ok) coach = await res.json(); } catch {}
  }
  const w: ActiveWorkout = routine
    ? fromRoutine(routine, date, stats, deload, coach)
    : { id: crypto.randomUUID(), date, name: "Workout", routineKey: null, startedAt: new Date().toISOString(), exercises: [], restEndsAt: null, restTotal: 0, notes: "" };
  // Opens ready to go; the clock starts when you tap Start. "Already done" opens straight into logging a finished session.
  const est = routine?.estMinutes ?? 30;
  const t = new Date(Date.now() - est * 60000);
  saveActive({ ...w, startedAt: "", ...(alreadyDone ? { mode: "past" as const, past: { start: `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`, minutes: est } } : {}) });
  window.location.href = "/workout";
}

/** Start a session from Spencer's plan: his sets and reps for this week, loads worked out, last time's weights filled in. */
export async function startPlanWorkout(plan: import("./spencer-data").SessionPlan, date: string) {
  const active = loadActive();
  if (active && !confirm(`You have "${active.name}" in progress. Discard it and start ${plan.name}?`)) { window.location.href = "/workout"; return; }
  let stats: Record<string, ExerciseStats> = {};
  try {
    const res = await fetch(`/api/exercises/stats?ids=${plan.exercises.map((e) => e.exerciseId).join(",")}`);
    if (res.ok) stats = (await res.json()).stats;
  } catch {}
  const LABEL: Record<string, string> = { warmup: "Warm-up / mobility", plyo: "Jumps & plyos", block1: "Block 1", block2: "Block 2", block3: "Block 3" };
  const exercises: ActiveExercise[] = plan.exercises.map((p) => {
    const e = getExercise(p.exerciseId);
    const kind = e?.kind ?? "reps";
    const last = stats[p.exerciseId]?.last?.sets.filter((s) => s.type !== "warmup") ?? [];
    const lastW = last.length ? Math.max(...last.map((s) => s.weight ?? 0)) || undefined : undefined;
    const sets: LoggedSet[] = (p.sets.length ? p.sets : [{ reps: "", lo: null, hi: null, each: false, amrap: false }]).map((x, i) => ({
      type: "normal", done: false,
      weight: kind === "weight_reps" ? p.load.lb ?? last[i]?.weight ?? lastW : undefined,
    }));
    const first = p.sets[0];
    return {
      exerciseId: p.exerciseId, notes: "", restSec: p.section === "warmup" ? 0 : p.section === "block1" ? 150 : p.section === "plyo" ? 60 : 90, superset: null,
      sets, blockKey: p.key, rir: null, section: LABEL[p.section] ?? p.section,
      target: { repsMin: first?.lo ?? null, repsMax: first?.hi ?? null, seconds: null, minutes: null, count: null, notes: p.note || null },
      plan: { text: p.text, sets: p.sets.map((x) => x.reps), rir: p.rir, load: p.load.label, note: p.note, week: plan.week, scale: p.rir ? plan.scale : null },
    };
  });
  saveActive({ id: crypto.randomUUID(), date, name: `${plan.name} — ${plan.title}`, routineKey: plan.routineKey, startedAt: "", exercises, restEndsAt: null, restTotal: 0, notes: "" });
  window.location.href = "/workout";
}

/** Center Start: resume a workout in progress, else start today's routine, else an empty workout. */
/** Start the day's planned workout (today by default). For a past day it opens in "already done" mode so he logs what he did. */
export async function startToday(day?: string) {
  const date = day ?? localDateStr();
  const past = date < localDateStr();
  if (loadActive()) { window.location.href = "/workout"; return; }
  try {
    const r = await fetch(`/api/today?date=${date}`);
    const d = (await r.json()) as { routine: Routine | null; workoutsToday: unknown[]; program: { weekInfo: { deload: boolean } | null } | null; spencer?: { plan: import("./spencer-data").SessionPlan | null; doneToday: boolean } | null };
    if (d.spencer?.plan && !d.spencer.doneToday) return startPlanWorkout(d.spencer.plan, date);
    if (d.routine && !d.workoutsToday?.length) return startWorkout(d.routine, date, !!d.program?.weekInfo?.deload, past);
  } catch {}
  return startWorkout(null, date, false, past);
}


function localDateStr(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
