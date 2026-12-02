// Pocket Radar readings: parse, summarize, and put them into logged sets. Pure.
import type { LoggedSet } from "./types";

export type RadarKind = "ev" | "throw";
export const RADAR_LABEL: Record<RadarKind, string> = { ev: "Exit velo", throw: "Throw velo" };
/** Default exercise for a stand-alone radar session. */
export const RADAR_EXERCISE: Record<RadarKind, string> = { ev: "front_toss", throw: "of_velo_test" };
const EV_IDS = ["tee_work", "tee_locations", "two_tee", "front_toss", "soft_toss", "high_low_toss", "machine_bp"];
const THROW_IDS = ["of_velo_test", "crow_hop_throws", "long_toss", "do_or_die", "cut_relay_throws"];
/** Which radar reading a drill naturally takes (null = not a radar drill). */
export const radarFor = (exerciseId: string): RadarKind | null => (EV_IDS.includes(exerciseId) ? "ev" : THROW_IDS.includes(exerciseId) ? "throw" : null);

/** Pull speeds out of typed text or a CSV export (keeps plausible mph values: 15–130). */
export function parseReadings(text: string): number[] {
  const out: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    // In a CSV row, prefer a column that looks like a speed; skip dates/times.
    const cleaned = line.replace(/\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/g, " ").replace(/\d{1,2}:\d{2}(:\d{2})?/g, " ");
    for (const m of cleaned.matchAll(/(\d{1,3}(?:\.\d+)?)/g)) {
      const v = Number(m[1]);
      if (v >= 15 && v <= 130) out.push(Math.round(v * 10) / 10);
    }
  }
  return out.slice(0, 200);
}

export const radarSummary = (r: number[]) => r.length ? { best: Math.max(...r), avg: Math.round((r.reduce((a, b) => a + b, 0) / r.length) * 10) / 10, n: r.length } : null;
export const radarNote = (kind: RadarKind, r: number[]) => {
  const s = radarSummary(r);
  return s ? `Pocket Radar ${RADAR_LABEL[kind].toLowerCase()}: ${r.join(", ")} (best ${s.best}, avg ${s.avg}, ${s.n} readings)` : "";
};

/** Spread readings across the sets in order (top value per set = best of its chunk). Extra sets are added if needed. */
export function applyReadings(sets: LoggedSet[], kind: RadarKind, r: number[]): LoggedSet[] {
  if (!r.length) return sets;
  const field = kind === "ev" ? "topEV" : "topSpeed";
  const working = sets.filter((s) => s.type !== "warmup");
  const n = Math.max(1, Math.min(working.length || 1, r.length));
  const size = Math.ceil(r.length / n);
  const chunks = Array.from({ length: n }, (_, i) => r.slice(i * size, (i + 1) * size)).filter((c) => c.length);
  let k = 0;
  const next = sets.map((s) => {
    if (s.type === "warmup" || k >= chunks.length) return s;
    const c = chunks[k++];
    return { ...s, [field]: Math.max(...c), count: s.count || c.length, done: true };
  });
  while (k < chunks.length) { const c = chunks[k++]; next.push({ type: "normal", [field]: Math.max(...c), count: c.length, done: true }); }
  return next;
}
