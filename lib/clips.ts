// Practice video clips. Pure — safe on client and server.
// The family's shared iCloud album is the full archive; the app keeps its own copy of each clip
// (Vercel Blob, private) so the player, compare, radar links and highlights work on every phone.
import { getExercise } from "./exercises";
import { METRICS, type MetricKey } from "./numbers";

export const KEEP_DAYS = 60; // unstarred clips leave the app after this (they stay in the album)
export const MAX_CLIP_MB = 300;

export type ClipKind = "swing" | "throw" | "fielding" | "run" | "workout" | "other" | "reel";
/** Kinds a person picks for a recorded clip ("reel" is a finished highlight video). */
export const CLIP_KINDS: ClipKind[] = ["swing", "throw", "fielding", "run", "workout", "other"];
export const ALL_CLIP_KINDS: ClipKind[] = [...CLIP_KINDS, "reel"];
export const CLIP_KIND_LABEL: Record<ClipKind, string> = { swing: "Swing", throw: "Throw", fielding: "Fielding", run: "Running", workout: "Workout", other: "Other", reel: "Highlight video" };

export type ClipReview = { observations: string[]; checkWith: string; at: string };

export type Clip = {
  id: string;
  athleteId: string;
  by: string; // uploader user id
  createdAt: string;
  date: string; // YYYY-MM-DD it was recorded
  pathname: string; // storage key
  store?: "r2"; // where the video lives: Cloudflare R2, or (unset) Vercel Blob / the dev folder
  contentType: string;
  size: number;
  duration: number | null; // seconds
  kind: ClipKind;
  exerciseId: string | null;
  workoutId: string | null;
  sessionId: string | null; // practice session
  metric: MetricKey | null; // which number this rep counts for (radar / stopwatch)
  value: number | null; // mph or seconds
  mark: number | null; // seconds — the moment that matters (contact, release); lines up compares and the coach's frames
  note: string;
  frames?: number; // small stills saved at upload (used instead of reloading the video)
  detail?: string | null; // what the set was, e.g. "135 lb × 5" (workout clips)
  starred: boolean;
  highlight: boolean; // shows on her recruiting share page
  keep: boolean; // kept past KEEP_DAYS (starred, highlight, or her best on video for a number)
  expiresAt: string | null;
  review: ClipReview | null;
};

export function kindForExercise(id: string | null | undefined): ClipKind {
  const e = id ? getExercise(id) : null;
  if (!e) return "other";
  if (e.kind === "swings") return "swing";
  if (e.kind === "throws") return "throw";
  if (e.kind === "sprint" || id === "base_running") return "run";
  if (e.tags?.includes("fielding")) return "fielding";
  return "workout";
}

/** The number a clip of this drill most likely counts for. */
export function metricForExercise(id: string | null | undefined, kind: ClipKind): MetricKey | null {
  if (id) {
    if (kind === "swing") {
      const ev = METRICS.find((m) => (m.key === "teeEV" || m.key === "frontTossEV") && m.ids.includes(id));
      if (ev) return ev.key;
    }
    const m = METRICS.find((x) => x.ids.includes(id) && x.key !== "batSpeed");
    if (m) return m.key;
  }
  return kind === "swing" ? "frontTossEV" : kind === "throw" ? "throwVelo" : null;
}

/** Metrics a clip of this kind can be tagged with. */
export function metricsForKind(kind: ClipKind): MetricKey[] {
  if (kind === "swing") return ["teeEV", "frontTossEV", "batSpeed"];
  if (kind === "throw") return ["throwVelo"];
  if (kind === "run") return ["homeToFirst", "dash60"];
  return [];
}

export const clipTitle = (c: Pick<Clip, "exerciseId" | "kind">) => (c.exerciseId && getExercise(c.exerciseId)?.name) || CLIP_KIND_LABEL[c.kind];
export const playSrc = (c: Pick<Clip, "id">, share?: string) => `/api/clips/play?id=${c.id}${share ? `&t=${share}` : ""}`;
export const posterSrc = (c: Pick<Clip, "id">, share?: string) => `/api/clips/poster?id=${c.id}${share ? `&t=${share}` : ""}`;

/** The workout page a clip belongs to (gym day, Spencer session, practice with Dad), if any. */
export function clipHome(c: Pick<Clip, "sessionId" | "date">): string | null {
  const sid = c.sessionId;
  if (!sid) return null;
  const blk = sid.match(/^(gym|lesson|team):(\d{4}-\d{2}-\d{2})$/);
  if (blk) return `/w/${blk[1]}/${blk[2]}`;
  if (sid.startsWith("own:")) return `/w/own/${sid.slice(4)}`;
  const sp = sid.match(/^sp:\w+:w(\d+)d(\d+)$/);
  if (sp) return `/w/sp/w${sp[1]}d${sp[2]}`;
  return `/w/practice/${c.date}.${sid}`;
}
