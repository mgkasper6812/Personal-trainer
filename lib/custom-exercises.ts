import { db } from "./db";
import { EXERCISE_BY_ID, EXERCISE_KINDS, registerCustomExercises, type Exercise, type ExerciseKind, type Region } from "./exercises";

// Family-wide exercises that aren't in the built-in library (mostly from Maicie's trainer's sheet).
const KEY = "exercises:custom";
const REGIONS: Region[] = ["shoulder", "elbow", "wrist", "back", "hip", "knee", "ankle", "neck"];

let loadedAt = 0;
/** Load custom exercises into the in-memory library (cached briefly per server instance). */
export async function loadCustomExercises(force = false): Promise<Exercise[]> {
  if (!force && Date.now() - loadedAt < 20_000) return listLoaded();
  try {
    const list = (await db().get<Exercise[]>(KEY)) ?? [];
    registerCustomExercises(list);
    loadedAt = Date.now();
    return list;
  } catch {
    return [];
  }
}
const listLoaded = () => [...EXERCISE_BY_ID.values()].filter((e) => e.id.startsWith("c_"));

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "exercise";

export type NewExercise = { name: string; kind: string; equipment?: string[]; regions?: string[]; tags?: string[]; cue?: string; muscles?: string[] };

/** Add (or reuse by name) custom exercises; returns the id for each input, in order. */
export async function addCustomExercises(items: NewExercise[]): Promise<string[]> {
  const list = (await db().get<Exercise[]>(KEY)) ?? [];
  const byName = new Map(list.map((e) => [e.name.toLowerCase(), e]));
  const ids: string[] = [];
  let changed = false;
  for (const it of items) {
    const name = String(it.name ?? "").trim().slice(0, 60);
    if (!name) { ids.push(""); continue; }
    const kind = (EXERCISE_KINDS.includes(it.kind as ExerciseKind) ? it.kind : "reps") as ExerciseKind;
    const prev = byName.get(name.toLowerCase());
    if (prev) { ids.push(prev.id); continue; }
    let id = `c_${slug(name)}`;
    while (list.some((e) => e.id === id) || (EXERCISE_BY_ID.has(id) && !id.startsWith("c_"))) id += "_2";
    const e: Exercise = {
      id, name, kind,
      muscles: (it.muscles ?? []).map(String).slice(0, 4),
      equipment: (it.equipment?.length ? it.equipment : ["bodyweight"]).map(String).slice(0, 4),
      regions: (it.regions ?? []).filter((r): r is Region => REGIONS.includes(r as Region)),
      tags: [...new Set(["trainer", ...(it.tags ?? []).map(String)])].slice(0, 5),
      cue: String(it.cue ?? "").slice(0, 200) || "From your trainer's plan.",
    };
    list.push(e); byName.set(name.toLowerCase(), e); ids.push(id); changed = true;
  }
  if (changed) { await db().set(KEY, list); registerCustomExercises(list); loadedAt = Date.now(); }
  return ids;
}

export type ExercisePatch = Pick<Exercise, "id"> & Partial<Pick<Exercise, "kind" | "demo" | "cues" | "about" | "draft" | "regions" | "equipment" | "tags" | "cue">>;
/** Update custom exercises in place (demo, cues, Spencer's meaning). */
export async function patchCustomExercises(patches: ExercisePatch[]) {
  const list = (await db().get<Exercise[]>(KEY)) ?? [];
  let changed = false;
  for (const p of patches) {
    const e = list.find((x) => x.id === p.id);
    if (!e) continue;
    Object.assign(e, Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)));
    changed = true;
  }
  if (changed) { await db().set(KEY, list); registerCustomExercises(list); loadedAt = Date.now(); }
}
