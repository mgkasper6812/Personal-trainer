// Maicie's key numbers: where they come from, and what college programs typically look for. Pure — safe on client and server.

export type MetricKey = "batSpeed" | "teeEV" | "frontTossEV" | "homeToFirst" | "dash60" | "broadJump" | "throwVelo";
export type Level = { label: string; lo: number; hi: number | null }; // a typical range at that level (hi null = "and up")
export type MetricDef = {
  key: MetricKey; label: string; short: string; unit: string; lower?: boolean; decimals: number;
  ids: string[]; field: "topSpeed" | "topEV" | "best";
  levels: Level[] | null; levelNote?: string;
};

const EV_LEVELS: Level[] = [{ label: "D3", lo: 55, hi: 60 }, { label: "D2", lo: 60, hi: 65 }, { label: "D1", lo: 65, hi: null }];

export const METRICS: MetricDef[] = [
  { key: "batSpeed", label: "Bat speed", short: "Bat speed", unit: "mph", decimals: 1, field: "topSpeed",
    ids: ["dry_swings", "tee_work", "tee_locations", "two_tee", "front_toss", "soft_toss", "high_low_toss", "machine_bp", "overload_swings", "underload_swings", "one_hand_drills"],
    levels: [{ label: "HS varsity", lo: 49, hi: 63 }, { label: "18U travel", lo: 54, hi: 66 }, { label: "College", lo: 58, hi: 70 }],
    levelNote: "Blast Motion softball ranges" },
  { key: "teeEV", label: "Exit velo · tee", short: "Tee EV", unit: "mph", decimals: 1, field: "topEV", ids: ["tee_work", "tee_locations", "two_tee"], levels: EV_LEVELS },
  { key: "frontTossEV", label: "Exit velo · front toss", short: "Toss EV", unit: "mph", decimals: 1, field: "topEV",
    ids: ["front_toss", "soft_toss", "high_low_toss", "machine_bp"], levels: EV_LEVELS },
  { key: "homeToFirst", label: "Home to first", short: "Home–1st", unit: "s", lower: true, decimals: 2, field: "best", ids: ["home_to_first"],
    levels: [{ label: "D3", lo: 3.1, hi: 3.3 }, { label: "D2", lo: 2.9, hi: 3.1 }, { label: "D1", lo: 2.7, hi: 2.9 }] },
  { key: "throwVelo", label: "Outfield throw", short: "OF arm", unit: "mph", decimals: 1, field: "topSpeed", ids: ["of_velo_test", "crow_hop_throws", "long_toss", "do_or_die"],
    levels: [{ label: "D3", lo: 52, hi: 56 }, { label: "D2", lo: 56, hi: 62 }, { label: "D1", lo: 62, hi: null }] },
  { key: "dash60", label: "60-yard dash", short: "60 yd", unit: "s", lower: true, decimals: 2, field: "best", ids: ["sprint_60"], levels: null },
  { key: "broadJump", label: "Broad jump", short: "Broad", unit: "in", decimals: 0, field: "best", ids: ["broad_jump"], levels: null },
];
export const METRIC_BY_KEY = new Map(METRICS.map((m) => [m.key, m]));
export const BENCH_NOTE = "Typical college ranges, approximate (recruiting guides like NCSA; bat speed from Blast Motion). Programs and positions vary — these are guideposts, not cutoffs.";

export type MetricView = {
  key: MetricKey; label: string; short: string; unit: string; lower: boolean; decimals: number;
  points: { date: string; v: number }[]; // best per day, logged
  baseline: number | null; // from her setup
  best: number | null; bestDate: string | null; latest: number | null; latestDate: string | null; change: number | null;
  goal: number | null; levels: Level[] | null; levelNote: string | null;
};

const better = (m: { lower?: boolean }, a: number, b: number) => (m.lower ? a < b : a > b);
export const fmtNum = (v: number | null, d: number) =>
  v == null ? "–" : d === 2 ? v.toFixed(2) : d === 1 ? (Number.isInteger(v) ? String(v) : v.toFixed(1)) : String(Math.round(v));

export function buildMetric(m: MetricDef, points: { date: string; v: number }[], baseline: number | null, goal: number | null): MetricView {
  const pts = [...points].sort((a, b) => a.date.localeCompare(b.date));
  let best: { date: string; v: number } | null = null;
  for (const p of pts) if (!best || better(m, p.v, best.v)) best = p;
  const bestV = best ? (baseline != null && better(m, baseline, best.v) ? baseline : best.v) : baseline;
  const latest = pts.at(-1) ?? null;
  const first = baseline ?? pts[0]?.v ?? null;
  const change = latest && first != null && (pts.length > 1 || baseline != null) ? Math.round((latest.v - first) * 100) / 100 : null;
  return {
    key: m.key, label: m.label, short: m.short, unit: m.unit, lower: !!m.lower, decimals: m.decimals,
    points: pts, baseline, best: bestV ?? null, bestDate: best && bestV === best.v ? best.date : null,
    latest: latest?.v ?? null, latestDate: latest?.date ?? null, change, goal, levels: m.levels, levelNote: m.levelNote ?? null,
  };
}

/** Where a value sits against the levels: the highest level reached, and the next one. */
export function levelStatus(m: Pick<MetricView, "levels" | "lower">, v: number | null) {
  if (!m.levels || v == null) return null;
  const reached = m.levels.filter((l) => (m.lower ? v <= (l.hi ?? l.lo) : v >= l.lo));
  const top = reached.at(-1) ?? null;
  const next = m.levels.find((l) => !reached.includes(l)) ?? null;
  const gap = next ? Math.round(Math.abs((m.lower ? next.hi ?? next.lo : next.lo) - v) * 100) / 100 : 0;
  return { reached: top, next, gap };
}
/** 0..1 position of v on a bar of equal-width level segments (inside the highest level reached). */
export function levelPos(m: Pick<MetricView, "levels" | "lower">, v: number) {
  const ls = m.levels;
  if (!ls?.length) return 0;
  const st = levelStatus(m, v);
  const i = st?.reached ? ls.indexOf(st.reached) : -1;
  if (i < 0) return 0.03;
  const l = ls[i];
  const span = (l.hi ?? l.lo + 5) - l.lo;
  let f = (v - l.lo) / span;
  if (m.lower) f = ((l.hi ?? l.lo) - v) / span;
  return Math.min(0.98, (i + Math.max(0.05, Math.min(1, f))) / ls.length);
}

/** Which drill and field a test number is logged as (the same ones Numbers reads). */
export const TEST_SET: Record<MetricKey, { id: string; field: string; count?: boolean }> = {
  batSpeed: { id: "dry_swings", field: "topSpeed", count: true }, teeEV: { id: "tee_work", field: "topEV", count: true },
  frontTossEV: { id: "front_toss", field: "topEV", count: true }, throwVelo: { id: "of_velo_test", field: "topSpeed", count: true },
  homeToFirst: { id: "home_to_first", field: "seconds" }, dash60: { id: "sprint_60", field: "seconds" }, broadJump: { id: "broad_jump", field: "distance" },
};
/** Test results → logged exercises (one set each) for a "Testing" workout. */
export function testExercises(values: Partial<Record<string, unknown>>) {
  return Object.entries(values).flatMap(([k, raw]) => {
    const t = TEST_SET[k as MetricKey]; const v = Number(raw);
    if (!t || !Number.isFinite(v) || v <= 0 || v > 400) return [];
    return [{ exerciseId: t.id, notes: "", restSec: 0, superset: null, sets: [{ type: "normal" as const, done: true, ...(t.count ? { count: 1 } : {}), [t.field]: Math.round(v * 100) / 100 }] }];
  });
}
