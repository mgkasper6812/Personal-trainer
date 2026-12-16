// Spencer's block: storage, progress, the plan for a session, and syncing results back into his sheet.
import { listUsers } from "./auth";
import { addCustomExercises, patchCustomExercises } from "./custom-exercises";
import { addAlert, getWorkout } from "./data";
import { db } from "./db";
import { getExercise, type ExerciseKind } from "./exercises";
import { send } from "./push";
import { getSchedule, getSessions } from "./practice-data";
import { blocksOn } from "./schedule";
import { mondayOf } from "./dates";
import {
  csvGrid, dayKey, diffBlocks, e1rm, loadFor, maxFor, parseBlock, sessions,
  type BlockEx, type Grid, type Loads, type Section, type SheetBlock,
} from "./spencer";
import { spencerDemo } from "./spencer-demos";
import type { Workout } from "./types";

export type SyncStatus = { at: string; ok: boolean; msg: string; wrote: number; skipped: string[] };
export type SpencerRecord = {
  sheetUrl: string;
  sheetId: string;
  scriptUrl: string | null;
  secret: string;
  blockId: string;
  block: SheetBlock;
  exerciseIds: Record<string, string>; // BlockEx.key → exercise id
  done: Record<string, string>; // "w1d1" → workout id
  moves?: Record<string, string>; // "w1d2" → date she/Dad moved it to
  held?: Record<string, string>; // sessions kept on their day when another one was moved (not shown as "moved")
  startDate?: string | null; // first day of home sessions (defaults to "Date Start" on his sheet)
  order?: string[]; // custom session order when real life went out of sequence (e.g. ["w1d4","w1d1","w1d2"]); the rest follow in order
  days?: number[]; // weekdays Spencer set for her sessions (0 = Sun … 6 = Sat); empty/missing = app picks the best days
  covered?: Record<string, Covered>; // sessions done with Spencer at the gym ("skip" is legacy and ignored: sessions are never skipped, they push)
  next: SheetBlock | null; // a newer tab (Block 2) waiting for Week 3 to finish
  loads: Loads;
  written: Record<string, string>; // cell → what the app last wrote there
  sync: SyncStatus | null;
  pending: boolean; // results not yet in the sheet
  changes: { at: string; items: string[] }[];
  refreshedOn: string | null;
  importedAt: string;
};

const key = (athleteId: string) => `spencer:${athleteId}`;
export const getSpencer = (athleteId: string) => db().get<SpencerRecord>(key(athleteId));
export const saveSpencer = (athleteId: string, r: SpencerRecord) => db().set(key(athleteId), r);
export const sheetIdOf = (url: string) => url.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]{20,})/)?.[1] ?? null;
const gidOf = (url: string) => { const g = url.match(/[#&?]gid=(\d+)/)?.[1]; return g ? Number(g) : null; };
const newSecret = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, "0")).join("");

// ---------- reading the sheet

type ScriptRead = { title?: string; tabs: { name: string; gid: number; values: string[][]; merges: string[] }[] };

async function viaScript(scriptUrl: string, secret: string): Promise<Grid[]> {
  const r = await fetch(`${scriptUrl}?key=${encodeURIComponent(secret)}&action=read`, { redirect: "follow", cache: "no-store" });
  const t = await r.text();
  let j: ScriptRead & { error?: string };
  try { j = JSON.parse(t); } catch { throw new Error("The sheet's script didn't answer — check the web app link (it should end in /exec) and that access is set to Anyone."); }
  if (j.error) throw new Error(`The sheet's script said: ${j.error}`);
  return j.tabs.map((x) => ({ name: x.name, gid: x.gid, values: x.values, merges: x.merges ?? [] }));
}

async function viaCsv(sheetUrl: string): Promise<Grid[]> {
  const id = sheetIdOf(sheetUrl); if (!id) throw new Error("That doesn't look like a Google Sheets link.");
  const gid = gidOf(sheetUrl);
  const r = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=csv${gid != null ? `&gid=${gid}` : ""}`, { redirect: "follow", cache: "no-store" });
  if (!r.ok || (r.headers.get("content-type") ?? "").includes("text/html")) throw new Error("Couldn't open the sheet. Set Share → General access → Anyone with the link (Viewer), or connect the script.");
  return [csvGrid(await r.text(), "Sheet", gid)];
}

export async function readGrids(sheetUrl: string, scriptUrl: string | null, secret: string) {
  return scriptUrl ? viaScript(scriptUrl, secret) : viaCsv(sheetUrl);
}

/** The block to follow, and a newer one (another tab) if Spencer added it. */
function pickBlocks(grids: Grid[], current?: SheetBlock | null) {
  const blocks = grids.map((g) => parseBlock(g)).filter((b): b is SheetBlock => !!b && b.days.length > 0);
  if (!blocks.length) return { block: null, next: null };
  const same = current ? blocks.find((b) => (current.gid != null && b.gid === current.gid) || b.tab === current.tab) : null;
  const block = same ?? blocks[0];
  const idx = blocks.indexOf(block);
  const next = blocks.find((b, i) => i !== idx && b.sig !== block.sig && (!current || b.tab !== current.tab)) ?? null;
  return { block, next };
}

// ---------- exercises in the app's library (her names, his demos)

function kindFor(e: BlockEx): ExerciseKind {
  const d = spencerDemo(e.name);
  if (d?.kind) return d.kind;
  if (e.section === "warmup") return "reps";
  if (/\b(BB|DB|MB)\b|weighted|loaded|machine|press|curl|row|rdl|squat|bench|shrug|good morning|ext/i.test(e.raw)) return "weight_reps";
  return "reps";
}

function equipmentFor(raw: string): string[] {
  const out: string[] = [];
  if (/\bBB\b|barbell|good morning/i.test(raw)) out.push("barbell");
  if (/\bDB\b|dumbbell|loaded lunge|ael/i.test(raw)) out.push("dumbbell");
  if (/\bMB\b|med ball|medicine/i.test(raw)) out.push("med ball");
  if (/TRX/i.test(raw)) out.push("TRX");
  if (/machine|ext\./i.test(raw)) out.push("machine");
  if (/bench|box|rfess|sit up/i.test(raw)) out.push("bench/box");
  if (/chin|hang|leg raise/i.test(raw)) out.push("pull-up bar");
  if (/dips/i.test(raw)) out.push("dip bars");
  return out.length ? out : ["bodyweight"];
}

async function ensureExercises(b: SheetBlock): Promise<Record<string, string>> {
  const all = b.days.flatMap((d) => d.exercises);
  const names = [...new Map(all.map((e) => [e.name, e])).values()];
  const ids = await addCustomExercises(names.map((e) => {
    const d = spencerDemo(e.name);
    return { name: e.name, kind: kindFor(e), equipment: d?.equipment ?? equipmentFor(e.raw), regions: d?.regions, tags: ["spencer", e.section === "warmup" ? "mobility" : e.section === "plyo" ? "plyo" : "strength"], cue: d?.cues[0] ?? e.note };
  }));
  const byName = new Map(names.map((e, i) => [e.name, ids[i]]));
  // demos and cues — never overwrite a video Spencer sent
  await patchCustomExercises(names.map((e, i) => {
    const d = spencerDemo(e.name); const cur = getExercise(ids[i]);
    const keepHis = cur?.demo?.channel === "Spencer";
    return { id: ids[i], kind: kindFor(e), equipment: d?.equipment ?? equipmentFor(e.raw), ...(keepHis ? {} : { demo: d?.video ?? null, draft: d?.draft ?? false }), cues: d?.cues, about: d?.about ?? (e.note ? `Spencer's note: ${e.note}` : undefined) };
  }).filter((p) => p.id));
  return Object.fromEntries(all.map((e) => [e.key, byName.get(e.name) ?? ""]));
}

// ---------- import / connect

export async function importSheet(athleteId: string, sheetUrl: string): Promise<SpencerRecord> {
  const sheetId = sheetIdOf(sheetUrl);
  if (!sheetId) throw new Error("That doesn't look like a Google Sheets link.");
  const prev = await getSpencer(athleteId);
  const same = prev?.sheetId === sheetId;
  const grids = await readGrids(sheetUrl, same ? prev!.scriptUrl : null, prev?.secret ?? "");
  const { block, next } = pickBlocks(grids, same ? prev!.block : null);
  if (!block) throw new Error("Couldn't find Spencer's day layout (\"DAY 1 (…)\") in that sheet.");
  const exerciseIds = await ensureExercises(block);
  const keep = same && prev!.block.tab === block.tab;
  const rec: SpencerRecord = {
    sheetUrl, sheetId,
    scriptUrl: same ? prev!.scriptUrl : null,
    secret: prev?.secret ?? newSecret(),
    blockId: keep ? prev!.blockId : `b${Date.now().toString(36)}`,
    block, exerciseIds,
    done: keep ? prev!.done : {},
    next,
    loads: prev?.loads ?? {},
    written: keep ? prev!.written : {},
    sync: keep ? prev!.sync : null,
    pending: keep ? prev!.pending : false,
    changes: keep ? prev!.changes : [],
    refreshedOn: new Date().toISOString().slice(0, 10),
    importedAt: new Date().toISOString(),
  };
  await saveSpencer(athleteId, rec);
  return rec;
}

/** Save the web app link and check it can read the sheet (and see the merged cells). */
export async function connectScript(athleteId: string, scriptUrl: string) {
  const rec = await getSpencer(athleteId);
  if (!rec) throw new Error("Import the sheet first.");
  const u = scriptUrl.trim();
  const devOk = process.env.NODE_ENV !== "production" && /^http:\/\/localhost:\d+\//.test(u); // test stand-in
  if (!devOk && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(u)) throw new Error("Paste the Web app URL — it starts with https://script.google.com/macros/s/ and ends with /exec.");
  const grids = await viaScript(u, rec.secret);
  const { block, next } = pickBlocks(grids, rec.block);
  if (!block) throw new Error("The script works, but no tab looks like Spencer's block.");
  const exerciseIds = await ensureExercises(block);
  const next2: SpencerRecord = { ...rec, scriptUrl: u, block, next, exerciseIds: { ...rec.exerciseIds, ...exerciseIds }, pending: Object.keys(rec.done).length > 0 };
  await saveSpencer(athleteId, next2);
  return next2;
}

// ---------- progress & the plan for one session

export type Covered = { date: string | null; how: "gym" | "skip" };
/** Done = logged in the app, or done with Spencer at the gym. Skipped ones don't count but aren't "next" either. */
export const isDone = (rec: SpencerRecord, k: string) => !!rec.done[k] || rec.covered?.[k]?.how === "gym";
const isPast = (rec: SpencerRecord, k: string) => isDone(rec, k);
/** Sessions in the order she'll do them: Dad's custom order first (where it applies), then the sheet's order. */
export function ordered<T extends { week: number; day: number }>(rec: SpencerRecord, list: T[]): T[] {
  const o = rec.order ?? [];
  const rank = (x: T) => { const i = o.indexOf(dayKey(x.week, x.day)); return i < 0 ? Infinity : i; };
  const firstCustom = list.findIndex((x) => rank(x) < Infinity);
  if (firstCustom < 0) return list;
  const custom = list.filter((x) => rank(x) < Infinity).sort((a, b) => rank(a) - rank(b));
  const rest = list.filter((x) => rank(x) === Infinity);
  // custom ones slot in where the first of them sat in the sheet's order
  const before = rest.filter((x) => list.indexOf(x) < firstCustom);
  return [...before, ...custom, ...rest.filter((x) => !before.includes(x))];
}
export function progress(rec: SpencerRecord) {
  const list = ordered(rec, sessions(rec.block));
  const k = (s: { week: number; day: number }) => dayKey(s.week, s.day);
  const next = list.find((s) => !isPast(rec, k(s))) ?? null;
  return {
    total: list.length, done: list.filter((s) => isDone(rec, k(s))).length, next,
    list: list.map((s) => ({ ...s, done: isDone(rec, k(s)), how: rec.done[k(s)] ? "app" as const : rec.covered?.[k(s)]?.how ?? null })),
  };
}

/**
 * Pick up the plan at `nextKey` on `date`. `gym` = a day done with Spencer at the gym.
 * Earlier days she hasn't done yet come right after `nextKey`; everything else follows in order.
 */
export function resumeAt(rec: SpencerRecord, nextKey: string, date: string, gym: { key: string; date: string } | null, caughtUp = false): SpencerRecord {
  const keys = sessions(rec.block).map((s) => dayKey(s.week, s.day));
  const at = keys.indexOf(nextKey);
  if (at < 0) throw new Error("Not a session in this block");
  const covered: Record<string, Covered> = { ...(rec.covered ?? {}) };
  for (const k of Object.keys(covered)) if (covered[k].how !== "gym") delete covered[k]; // nothing is ever skipped
  if (gym && keys.includes(gym.key) && !rec.done[gym.key]) covered[gym.key] = { date: gym.date, how: "gym" };
  // caughtUp: Dad says everything before `nextKey` is behind her (done with Spencer), so none of it comes back up
  if (caughtUp) for (const k of keys.slice(0, at)) if (!rec.done[k] && !covered[k]) covered[k] = { date: null, how: "gym" };
  const earlier = keys.slice(0, at).filter((k) => !rec.done[k] && !covered[k]);
  const begin = startOf(rec);
  return { ...rec, covered, order: [nextKey, ...earlier], moves: { [nextKey]: date }, held: {}, startDate: begin && begin <= date ? begin : date };
}
export const routineKeyFor = (rec: SpencerRecord, week: number, day: number) => `sp:${rec.blockId}:${dayKey(week, day)}`;
export function parseRoutineKey(k: string | null | undefined) {
  const m = k?.match(/^sp:([\w]+):w(\d+)d(\d+)$/);
  return m ? { blockId: m[1], week: Number(m[2]), day: Number(m[3]) } : null;
}

export type PlanSet = { reps: string; lo: number | null; hi: number | null; each: boolean; amrap: boolean };
export type PlanExercise = {
  key: string; exerciseId: string; name: string; section: Section; note: string;
  text: string; sets: PlanSet[]; rir: string | null; pct: number | null; load: { lb: number | null; label: string | null };
};
export type SessionPlan = { routineKey: string; name: string; week: number; day: number; title: string; targets: string[]; exercises: PlanExercise[]; done: boolean; scale: import("./spencer").Scale | null };

/** Her estimated max for a speed lift when none is entered (from her heaviest logged set). */
async function estimatedMax(athleteId: string, rec: SpencerRecord, which: "benchMax" | "squatMax") {
  let best = 0;
  for (const wid of Object.values(rec.done)) {
    const w = await getWorkout(athleteId, wid);
    for (const e of w?.exercises ?? []) {
      const name = getExercise(e.exerciseId)?.name ?? "";
      if (maxFor(name) !== which || /speed/i.test(name)) continue;
      for (const s of e.sets) if (s.weight && s.reps && s.type !== "warmup") best = Math.max(best, e1rm(s.weight, s.reps));
    }
  }
  return best ? Math.round(best / 5) * 5 : null;
}

export async function sessionPlan(athleteId: string, rec: SpencerRecord, week: number, dayN: number): Promise<SessionPlan | null> {
  const day = rec.block.days.find((d) => d.n === dayN);
  if (!day || week < 1 || week > rec.block.weeks) return null;
  const loads: Loads = { ...rec.loads };
  if (!loads.squatMax) loads.squatMax = await estimatedMax(athleteId, rec, "squatMax");
  if (!loads.benchMax) loads.benchMax = await estimatedMax(athleteId, rec, "benchMax");
  const exercises: PlanExercise[] = day.exercises.map((e) => {
    const w = e.weeks[week - 1];
    return {
      key: e.key, exerciseId: rec.exerciseIds[e.key] ?? "", name: e.name, section: e.section, note: e.note,
      text: (w?.text ?? "").replace(/\s*@\s*[\d.]+\s*%\s*BW/i, ""), sets: (w?.sets ?? []).map(({ cell: _c, ...s }) => s), rir: w?.rir ?? null, pct: w?.pct ?? null,
      load: w ? loadFor(e, w, loads) : { lb: null, label: null },
    };
  }).filter((e) => e.exerciseId && (e.sets.length || e.section === "warmup"));
  return {
    routineKey: routineKeyFor(rec, week, dayN), name: `Spencer · Week ${week} · Day ${dayN}`, week, day: dayN, title: day.title,
    targets: day.targets, exercises, done: isDone(rec, dayKey(week, dayN)), scale: day.scale ?? null,
  };
}

/** Called after a workout saves: mark the session done and push results to the sheet. */
export async function onWorkoutSaved(athleteId: string, w: Workout) {
  const k = parseRoutineKey(w.routineKey);
  if (!k) return null;
  const rec = await getSpencer(athleteId);
  if (!rec || rec.blockId !== k.blockId) return null;
  rec.done[dayKey(k.week, k.day)] = w.id;
  if (rec.covered) delete rec.covered[dayKey(k.week, k.day)];
  rec.pending = true;
  await saveSpencer(athleteId, rec);
  return syncSheet(athleteId);
}

// ---------- writing results into his sheet

export type CellWrite = { cell: string; value: string; op: "set" | "suffix"; prev: string | null };
const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1).replace(/\.0$/, ""));
const shortDate = (d: string) => { const [, m, dd] = d.split("-"); return `${Number(m)}/${Number(dd)}`; };

/** Everything the sheet should show from her logged sessions (recomputed in full each time; the script only fills his empty cells). */
export async function buildWrites(athleteId: string, rec: SpencerRecord): Promise<CellWrite[]> {
  const sets = new Map<string, string>(); // weight / date cells
  const notes = new Map<string, string[]>(); // notes + reflection cells (appended under his text)
  const push = (cell: string | null, line: string) => { if (!cell || !line) return; notes.set(cell, [...(notes.get(cell) ?? []), line]); };
  for (const day of rec.block.days) {
    const dates: string[] = [];
    for (let week = 1; week <= rec.block.weeks; week++) {
      const wid = rec.done[dayKey(week, day.n)];
      const w = wid ? await getWorkout(athleteId, wid) : null;
      if (!w) continue;
      dates.push(`W${week} ${shortDate(w.date)}`);
      if (w.notes?.trim()) push(day.reflectionCell, `W${week}: ${w.notes.trim()}`);
      const sharedNotes = new Map<string, number>();
      day.exercises.forEach((e) => e.notesCell && sharedNotes.set(e.notesCell, (sharedNotes.get(e.notesCell) ?? 0) + 1));
      for (const e of day.exercises) {
        const plan = e.weeks[week - 1];
        const logged = w.exercises.find((x) => x.blockKey === e.key) ?? null;
        const kind = getExercise(rec.exerciseIds[e.key])?.kind;
        const done = (logged?.sets ?? []).filter((s) => s.type !== "warmup");
        // weight cells
        if (plan && done.length) {
          const val = (i: number) => {
            const s = done[i]; const p = plan.sets[i];
            if (!s) return "";
            const offPlan = p && s.reps != null && (p.amrap || (p.lo != null && (s.reps < p.lo || s.reps > (p.hi ?? p.lo))));
            const wt = s.weight ? fmt(s.weight) : kind === "weight_reps" ? "BW" : "";
            if (!wt) return s.reps != null ? String(s.reps) : "✓";
            return offPlan ? `${wt} × ${s.reps}` : wt;
          };
          if (plan.oneRow) {
            const cell = plan.sets[0]?.cell;
            const ws = [...new Set(done.map((s) => (s.weight ? fmt(s.weight) : kind === "weight_reps" ? "BW" : "")))].filter(Boolean);
            const reps = done.map((s) => s.reps).filter((r): r is number => r != null);
            const target = plan.sets[0]?.hi ?? null;
            const repsOff = reps.some((r) => target != null && r !== target) ? ` (${reps.join(",")})` : "";
            const v = ws.length ? `${ws.join("/")}${repsOff}` : reps.length && repsOff ? reps.join(",") : "✓";
            if (cell) sets.set(cell, v);
          } else {
            plan.sets.forEach((p, i) => { if (p.cell) { const v = val(i); if (v) sets.set(p.cell, v); } });
            // extra sets beyond his rows go to notes
            if (done.length > plan.sets.length) push(e.notesCell, `W${week}: +${done.length - plan.sets.length} extra set${done.length - plan.sets.length > 1 ? "s" : ""} (${done.slice(plan.sets.length).map((s) => `${s.weight ? fmt(s.weight) + "×" : ""}${s.reps ?? ""}`).join(", ")})`);
          }
        }
        // notes: RIR, her note, plyo loads, skipped
        const bits: string[] = [];
        if (logged?.rir != null) bits.push(`RIR ${logged.rir}`);
        if (e.section === "plyo" && done.some((s) => s.weight)) bits.push(`${fmt(Math.max(...done.map((s) => s.weight ?? 0)))} lb`);
        if (e.section !== "warmup" && plan?.sets.length && !done.length) bits.push("skipped");
        if (logged?.notes?.trim()) bits.push(logged.notes.trim());
        if (bits.length) {
          const prefix = (sharedNotes.get(e.notesCell ?? "") ?? 0) > 1 ? `${e.name} ` : "";
          if (e.section === "warmup") push(day.reflectionCell, `W${week} ${e.name}: ${bits.join(" · ")}`);
          else push(e.notesCell, `W${week} ${prefix}${bits.join(" · ")}`.replace(/\s+/g, " "));
        }
      }
    }
    if (day.dateCell && dates.length) sets.set(day.dateCell, dates.join(" · "));
  }
  return [
    ...[...sets].map(([cell, value]) => ({ cell, value, op: "set" as const, prev: rec.written[cell] ?? null })),
    ...[...notes].map(([cell, lines]) => ({ cell, value: lines.join("\n"), op: "suffix" as const, prev: rec.written[cell] ?? null })),
  ];
}

export async function syncSheet(athleteId: string): Promise<SyncStatus> {
  const rec = await getSpencer(athleteId);
  if (!rec) throw new Error("No sheet connected.");
  const at = new Date().toISOString();
  if (!rec.scriptUrl) {
    const s: SyncStatus = { at, ok: false, msg: "Saved in the app. Connect the sheet script to send results to Spencer's sheet.", wrote: 0, skipped: [] };
    await saveSpencer(athleteId, { ...rec, sync: s, pending: true });
    return s;
  }
  const writes = (await buildWrites(athleteId, rec)).filter((w) => w.value !== rec.written[w.cell]);
  if (!writes.length) {
    const s: SyncStatus = { at, ok: true, msg: "Spencer's sheet is up to date.", wrote: 0, skipped: rec.sync?.skipped ?? [] };
    await saveSpencer(athleteId, { ...rec, sync: s, pending: false });
    return s;
  }
  let status: SyncStatus;
  try {
    const r = await fetch(rec.scriptUrl, {
      method: "POST", redirect: "follow", cache: "no-store",
      headers: { "content-type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: rec.secret, action: "write", gid: rec.block.gid, tab: rec.block.tab, writes }),
    });
    const j = JSON.parse(await r.text()) as { error?: string; results?: { cell: string; ok: boolean; reason?: string }[] };
    if (j.error) throw new Error(j.error);
    const written = { ...rec.written };
    const skipped: string[] = [];
    for (const x of j.results ?? []) {
      const w = writes.find((y) => y.cell === x.cell);
      if (x.ok && w) written[x.cell] = w.value;
      else skipped.push(`${x.cell}: ${x.reason ?? "skipped"}`);
    }
    const wrote = (j.results ?? []).filter((x) => x.ok).length;
    status = { at, ok: true, msg: `Updated ${wrote} cell${wrote === 1 ? "" : "s"} in Spencer's sheet${skipped.length ? `; left ${skipped.length} alone (he'd already written there)` : ""}.`, wrote, skipped };
    await saveSpencer(athleteId, { ...rec, written, sync: status, pending: false });
  } catch (e) {
    status = { at, ok: false, msg: `Couldn't reach Spencer's sheet (${(e as Error).message}). It'll retry tonight.`, wrote: 0, skipped: [] };
    await saveSpencer(athleteId, { ...rec, sync: status, pending: true });
  }
  return status;
}

// ---------- nightly: re-read his sheet, note changes, roll to the next block, retry results

export async function refreshOne(u: { id: string; name: string }, today: string): Promise<string[]> {
  const rec = await getSpencer(u.id);
  if (!rec) return [];
  try {
    const grids = await readGrids(rec.sheetUrl, rec.scriptUrl, rec.secret);
    const { block, next } = pickBlocks(grids, rec.block);
    let r: SpencerRecord = { ...rec, refreshedOn: today };
    const notify: string[] = [];
    if (block && block.sig !== rec.block.sig) {
      const items = diffBlocks(rec.block, block);
      r = { ...r, block, exerciseIds: { ...r.exerciseIds, ...(await ensureExercises(block)) }, ...(items.length ? { changes: [{ at: today, items }, ...r.changes].slice(0, 20) } : {}) };
      if (items.length) notify.push(`Spencer updated the plan: ${items.slice(0, 3).join(" ")}${items.length > 3 ? ` (+${items.length - 3} more)` : ""}`);
    }
    if (next && (!rec.next || rec.next.sig !== next.sig)) { r.next = next; notify.push(`Spencer added a new block ("${next.tab}"). It starts after Week ${r.block.weeks} is done.`); }
    // finished? move to the next block
    if (r.next && progress(r).next == null) {
      const exerciseIds = await ensureExercises(r.next);
      r = { ...r, block: r.next, next: null, blockId: `b${Date.now().toString(36)}`, exerciseIds, done: {}, written: {}, pending: false };
      notify.push(`New block from Spencer starts now: ${r.block.title}.`);
    }
    await saveSpencer(u.id, r);
    if (r.pending && r.scriptUrl) await syncSheet(u.id);
    for (const msg of notify) {
      await addAlert({ athleteId: u.id, athleteName: u.name, date: today, level: "info", message: msg });
      for (const x of await listUsers()) await send(x.id, { title: "Spencer's plan", body: msg, url: "/spencer", tag: "spencer" }).catch(() => {});
    }
    return notify;
  } catch (e) {
    await saveSpencer(u.id, { ...rec, refreshedOn: today });
    throw e;
  }
}

export async function nightly(today: string) {
  const out: string[] = [];
  for (const u of (await listUsers()).filter((x) => x.role === "athlete")) {
    const rec = await getSpencer(u.id);
    if (!rec || rec.refreshedOn === today) continue;
    try { const n = await refreshOne(u, today); out.push(`${u.name}: ${n.length ? n.join(" | ") : "no changes"}`); }
    catch (e) { out.push(`${u.name}: ${(e as Error).message}`); }
  }
  return out;
}

// ---------- the script Dad pastes into the sheet

/** The script; with a sheet id it's the standalone version (made at script.google.com, pointed at his sheet by id). */
export function appsScript(secret: string, sheetId?: string) {
  const open = sheetId ? `SpreadsheetApp.openById("${sheetId}")` : "SpreadsheetApp.getActive()";
  return `// Family Trainer → Spencer's sheet. Lets the app read this sheet and fill in Maicie's results.
// It only writes into empty cells (or cells it filled before), and adds her notes UNDER any text already there.
const KEY = "${secret}";
const MARK = "— Maicie (app):";

function doGet(e) {
  if (!e || !e.parameter || e.parameter.key !== KEY) return out({ error: "bad key" });
  const ss = ${open};
  return out({ title: ss.getName(), tabs: ss.getSheets().map(function (sh) {
    const r = sh.getDataRange();
    return { name: sh.getName(), gid: sh.getSheetId(), values: r.getDisplayValues(), merges: r.getMergedRanges().map(function (m) { return m.getA1Notation(); }) };
  }) });
}

function doPost(e) {
  const b = JSON.parse(e.postData.contents);
  if (b.key !== KEY) return out({ error: "bad key" });
  const ss = ${open};
  const sh = ss.getSheets().filter(function (s) { return s.getSheetId() === b.gid || s.getName() === b.tab; })[0];
  if (!sh) return out({ error: "tab not found: " + b.tab });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const results = (b.writes || []).map(function (w) {
      const r = sh.getRange(w.cell);
      const cur = String(r.getDisplayValue());
      let v = String(w.value || "");
      if (/^[=+\\-@]/.test(v)) v = "'" + v;
      if (w.op === "suffix") {
        const base = cur.split(MARK)[0].replace(/\\s+$/, "");
        r.setValue(v ? (base.trim() ? base + "\\n" : "") + MARK + "\\n" + v : base);
        return { cell: w.cell, ok: true };
      }
      if (cur.trim() !== "" && cur !== String(w.prev || "")) return { cell: w.cell, ok: false, reason: "already has: " + cur.slice(0, 40) };
      r.setValue(/^\\d+(\\.\\d+)?$/.test(v) ? Number(v) : v);
      return { cell: w.cell, ok: true };
    });
    return out({ results: results });
  } finally { lock.releaseLock(); }
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
`;
}

/** Plain summary to text Spencer: how the app reads his sheet, with the unclear spots. */
export function summaryFor(rec: SpencerRecord) {
  const b = rec.block;
  const lines = [
    `Hi Spencer — this is how Maicie's training app reads your "${b.tab}" sheet (${b.title}${b.start ? `, starting ${b.start}` : ""}). Anything wrong, just tell us and we'll fix it.`, "",
  ];
  for (const d of b.days) {
    lines.push(`DAY ${d.n} — ${d.title}${d.targets.length ? ` (${d.targets.join("; ")})` : ""}`);
    for (const e of d.exercises) {
      const wk = e.weeks.map((w, i) => `W${i + 1} ${w.sets.length && !w.oneRow ? w.sets.map((s) => s.reps).join("-") : w.text || "—"}${w.rir ? ` RIR ${w.rir}` : ""}${w.pct ? ` @${w.pct}%` : ""}`).join(" | ");
      lines.push(`• ${e.name}: ${e.section === "warmup" ? e.weeks[0].text || "as written" : wk}${e.note ? ` — "${e.note}"` : ""}`);
    }
    lines.push("");
  }
  const drafts = [...new Set(b.days.flatMap((d) => d.exercises).map((e) => e.name))]
    .map((n) => ({ n, d: spencerDemo(n) })).filter((x) => x.d?.draft).map((x) => `• ${x.n}: ${x.d!.about}`);
  if (b.unclear.length || drafts.length) {
    lines.push("PLEASE CHECK:");
    lines.push(...b.unclear.map((u) => `• ${u}`), ...drafts, "");
  }
  lines.push("Where her results go: weights in your RECORD WEIGHTS cells (reps added only when she's off the plan, e.g. \"95 × 4\"), the date on each DATE line, RIR and her notes under your NOTES text, and her reflection in the reflection box. If you have demo videos you'd rather she use, send the links.");
  return lines.join("\n");
}

/** A deleted workout frees its session again (its sheet cells stay; the next sync rewrites what's still logged). */
export async function onWorkoutDeleted(athleteId: string, workoutId: string) {
  const rec = await getSpencer(athleteId);
  if (!rec) return;
  const k = Object.entries(rec.done).find(([, id]) => id === workoutId)?.[0];
  if (!k) return;
  const done = { ...rec.done }; delete done[k];
  await saveSpencer(athleteId, { ...rec, done, pending: true });
}

// ---------- pencilling sessions into her week

export type WeekSlot = { key: string; week: number; day: number; title: string; lower: boolean; date: string; done: boolean; moved: boolean };
type DayInfo = { date: string; blocks: { kind: string; start: string; end: string }[]; practice: boolean };
const isLower = (t: string) => /lower/i.test(t);
const addD = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const gap = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/** How good a day is for one of Spencer's sessions (higher = better). */
function dayScore(d: DayInfo, next: DayInfo | undefined, lower: boolean) {
  let s = 0;
  if (d.blocks.some((b) => b.kind === "trainer")) s -= 6; // already in the gym with him
  if (d.blocks.some((b) => b.kind === "team")) s -= 3; // team practice / games
  if (d.blocks.some((b) => b.kind === "lesson")) s -= 1;
  if (d.practice) s -= 1;
  if (lower && next?.blocks.some((b) => b.kind === "team")) s -= 1; // legs fresh for team practice
  const dow = new Date(`${d.date}T12:00:00Z`).getUTCDay();
  if (dow === 0 || dow === 6) s += 1;
  return s;
}

/**
 * Sessions for the week of `monday`: done ones on the day she did them, the rest pencilled in order on the best open days
 * (lower-body days never back to back). Later weeks continue the sequence as if the earlier weeks go to plan.
 */
export async function planWeeks(athleteId: string, rec: SpencerRecord, monday: string, today: string, dayInfo: (d: string) => DayInfo): Promise<WeekSlot[]> {
  const list = ordered(rec, sessions(rec.block)).map((x) => ({ ...x, key: dayKey(x.week, x.day), lower: isLower(x.title) }));
  const doneDates: Record<string, string> = {};
  for (const [k, id] of Object.entries(rec.done)) { const w = await getWorkout(athleteId, id); if (w) doneDates[k] = w.date; }
  for (const [k, c] of Object.entries(rec.covered ?? {})) if (c.how === "gym" && c.date && !doneDates[k]) doneDates[k] = c.date;
  const perWeek = rec.block.days.length;
  const thisMonday = mondaysOf(today);
  let queue = list.filter((x) => !doneDates[x.key] && rec.covered?.[x.key]?.how !== "gym");
  let out: WeekSlot[] = [];
  let carry: { date: string; lower: boolean }[] = []; // last week's sessions, so rules hold across the weekend
  // walk week by week from the current week to the one asked for
  for (let m = thisMonday; m <= monday; m = addD(m, 7)) {
    const dates = Array.from({ length: 7 }, (_, i) => addD(m, i));
    const doneHere = list.filter((x) => doneDates[x.key] && dates.includes(doneDates[x.key]))
      .map((x) => ({ ...x, date: doneDates[x.key], done: true, moved: false }));
    const begin = startOf(rec);
    const fixed7 = rec.days?.length ? new Set(rec.days) : null; // Spencer's set days: sessions go only there (a moved session keeps its day)
    const movedTo = new Set([...Object.values(rec.moves ?? {}), ...Object.values(rec.held ?? {})]);
    const open = dates.filter((d) => d >= today && (!begin || d >= begin) && !doneHere.some((x) => x.date === d)
      && (!fixed7 || fixed7.has(new Date(`${d}T12:00:00Z`).getUTCDay()) || movedTo.has(d)));
    const room = Math.max(0, perWeek - doneHere.length);
    // a session pinned to a later week holds the line: it, and everything after it, waits for that week
    const pinOf = (k: string) => rec.moves?.[k] ?? rec.held?.[k] ?? null;
    const cut = queue.findIndex((x) => { const p = pinOf(x.key); return !!p && p >= addD(m, 7); });
    const want = (cut < 0 ? queue : queue.slice(0, cut)).slice(0, Math.min(room, open.length));
    // pins (moved by hand, or held where they were when another one moved) keep their day while it's open and in sequence
    const pins = new Map<string, string>();
    { let last = ""; for (const x of want) { const d = pinOf(x.key); if (d && open.includes(d) && d > last) { pins.set(x.key, d); last = d; } } }
    const info = new Map(dates.concat(addD(m, 7)).map((d) => [d, dayInfo(d)]));
    const gymHere = dates.filter((d) => info.get(d)!.blocks.some((b) => b.kind === "trainer") && !doneHere.some((x) => x.date === d) && !carry.some((x) => x.date === d));
    // best in-order assignment of the first n of `want` to increasing dates (pins fixed); the rest roll to next week
    let best: { score: number; pick: string[] } = { score: -Infinity, pick: [] };
    const fixed = doneHere.map((x) => ({ date: x.date, lower: x.lower }));
    const nextPin = (i: number, n: number) => { for (let j = i + 1; j < n; j++) { const p = pins.get(want[j].key); if (p) return p; } return null; };
    const go = (i: number, prev: string, pick: string[], score: number, n: number) => {
      if (i === n) {
        score -= want.slice(n).reduce((t, x) => t + (pins.has(x.key) ? 50 : 5), 0); // a dropped pin costs far more than a rolled session
        let pen = 0;
        if (!fixed7) {
          const all = [...carry, ...fixed, ...pick.map((d, j) => ({ date: d, lower: want[j].lower }))].sort((a, b) => a.date.localeCompare(b.date));
          for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
            const g = Math.abs(gap(all[a].date, all[b].date));
            if (all[a].lower && all[b].lower && g <= 1) pen += 8;
            if (g === 1) pen += 1; // prefer a day off between sessions
          }
          // never three of his sessions on three days in a row (gym days with him count)
          for (let a = 0; a + 2 < all.length; a++) if (gap(all[a].date, all[a + 2].date) === 2) pen += 6;
          // softer: avoid three in a row counting gym days with him (don't drop a session over it)
          const withGym = [...all.map((x) => x.date), ...gymHere].sort();
          for (let a = 0; a + 2 < withGym.length; a++) if (gap(withGym[a], withGym[a + 2]) === 2) pen += 2;
        }
        if (score - pen > best.score) best = { score: score - pen, pick: [...pick] };
        return;
      }
      const x = want[i], p = pins.get(x.key);
      if (p) { if (p > prev) go(i + 1, p, [...pick, p], score, n); return; }
      const hi = nextPin(i, n);
      const taken = new Set(pins.values());
      for (const d of open) {
        if (taken.has(d) || d <= prev || (hi && d >= hi) || pick.includes(d)) continue;
        // on Spencer's set days: earliest open day wins (a missed one pushes to the next)
        go(i + 1, d, [...pick, d], score + (fixed7 ? -open.indexOf(d) * 0.01 : dayScore(info.get(d)!, info.get(addD(d, 1)), x.lower)), n);
      }
    };
    // a pin that can't hold (a session before it has no day left ahead of it) gives way, and the run flows from there
    for (;;) {
      best = { score: -Infinity, pick: [] };
      for (let n = want.length; n >= 0; n--) go(0, "", [], 0, n);
      const lost = want.slice(best.pick.length).find((x) => pins.has(x.key));
      if (!lost) break;
      pins.delete(lost.key);
    }
    const placed = want.map((x, j) => ({ ...x, date: best.pick[j], done: false, moved: !!rec.moves?.[x.key] && best.pick[j] === rec.moves[x.key] })).filter((x) => x.date);
    const weekSlots = [...doneHere, ...placed].sort((a, b) => a.date.localeCompare(b.date));
    if (m === monday) out = weekSlots.map(({ key, week, day, title, lower, date, done, moved }) => ({ key, week, day, title, lower, date, done, moved }));
    queue = queue.filter((x) => !placed.some((y) => y.key === x.key));
    // gym days with him count toward "three in a row" too
    const gymDays = dates.filter((d) => info.get(d)?.blocks.some((b) => b.kind === "trainer") && !weekSlots.some((x) => x.date === d)).map((d) => ({ date: d, lower: false }));
    carry = [...weekSlots.map((x) => ({ date: x.date, lower: x.lower })), ...gymDays].filter((x) => x.date >= addD(m, 5));
  }
  if (monday < thisMonday) {
    // past weeks: only what she did
    const dates = Array.from({ length: 7 }, (_, i) => addD(monday, i));
    out = list.filter((x) => doneDates[x.key] && dates.includes(doneDates[x.key])).map((x) => ({ key: x.key, week: x.week, day: x.day, title: x.title, lower: x.lower, date: doneDates[x.key], done: true, moved: false }));
  }
  return out;
}
const mondaysOf = (d: string) => { const x = new Date(`${d}T12:00:00Z`); const dow = (x.getUTCDay() + 6) % 7; return addD(d, -dow); };

/** Her week with Spencer's sessions pencilled in, using her schedule and practices with Dad. */
export async function weekSlots(athleteId: string, rec: SpencerRecord, monday: string, today: string) {
  const sched = await getSchedule(athleteId);
  const practice = new Set<string>();
  for (let m = mondayOf(today); m <= monday; m = addD(m, 7)) for (const x of await getSessions(athleteId, m)) if (x.status !== "skipped") practice.add(x.date);
  return planWeeks(athleteId, rec, monday, today, (d) => ({ date: d, blocks: blocksOn(sched, d).blocks, practice: practice.has(d) }));
}

/** First day of home sessions: Dad's choice, else "Date Start" on Spencer's sheet (M/D/YYYY). */
export function startOf(rec: SpencerRecord): string | null {
  if (rec.startDate) return rec.startDate;
  const m = rec.block.start?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

/** Where each upcoming session sits now (key → date), from this week through `until`'s week. */
async function upcomingDates(athleteId: string, rec: SpencerRecord, today: string, until: string) {
  const out = new Map<string, string>();
  for (let m = mondaysOf(today); m <= mondaysOf(until); m = addD(m, 7)) for (const s of await weekSlots(athleteId, rec, m, today)) if (!s.done) out.set(s.key, s.date);
  return out;
}

/**
 * Move one session to `date` (null = back to the suggested day). The others in the weeks it touches stay on their days;
 * if it lands before (or on the day of) one that comes earlier in the sequence, it goes first from now on.
 * Returns the new record and those weeks before and after, so the app can show what changes before saving.
 */
export async function moveSession(athleteId: string, rec: SpencerRecord, key: string, date: string | null, today: string) {
  const seq = progress(rec).list.filter((x) => !x.done).map((x) => dayKey(x.week, x.day));
  if (!seq.includes(key)) throw new Error("That session is already done.");
  if (date && date < today) throw new Error("Pick today or a later day.");
  const cur0 = await upcomingDates(athleteId, rec, today, addD(today, 21));
  const from = cur0.get(key) ?? null;
  const span = [from, date].filter((x): x is string => !!x);
  const cur = span.some((d) => d > addD(today, 21)) ? await upcomingDates(athleteId, rec, today, span.sort().at(-1)!) : cur0;
  const moves = { ...(rec.moves ?? {}) }, held = { ...(rec.held ?? {}) };
  let order = rec.order;
  if (!date) { delete moves[key]; delete held[key]; }
  else {
    const weeks = new Set(span.map(mondaysOf));
    for (const k of seq) {
      const d = cur.get(k);
      if (k === key || !d || !weeks.has(mondaysOf(d))) continue;
      if (d === date) { delete moves[k]; delete held[k]; continue; } // whatever was on that day makes room
      if (!moves[k]) held[k] = d;
    }
    moves[key] = date; delete held[key];
    // keep the sequence matching the calendar: it goes ahead of anything that now sits on or after its day
    const rest = seq.filter((k) => k !== key);
    const at = rest.findIndex((k) => (cur.get(k) ?? "9999") >= date);
    const next = at < 0 ? [...rest, key] : [...rest.slice(0, at), key, ...rest.slice(at)];
    if (next.join() !== seq.join()) order = next;
  }
  const after: SpencerRecord = { ...rec, moves, held, order };
  const weeks = [...new Set([from, date, today].filter((x): x is string => !!x).map(mondaysOf))].sort();
  const view = async (r: SpencerRecord) => (await Promise.all(weeks.map((m) => weekSlots(athleteId, r, m, today)))).flat();
  return { rec: after, before: await view(rec), after: await view(after) };
}
