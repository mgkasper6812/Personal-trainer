import { requireUser } from "@/lib/auth";
import { CoachError, mockMode, readTrainerSheet } from "@/lib/coach";
import { addCustomExercises } from "@/lib/custom-exercises";
import { getProgram, saveProgram } from "@/lib/data";
import { EXERCISE_BY_ID } from "@/lib/exercises";
import { bad, body, dataImages, handle, ok } from "@/lib/http";
import { getTrainerPlan, practicePair, saveTrainerAndApply, type TrainerPlan } from "@/lib/practice-data";
import type { Routine, TrainerSheet } from "@/lib/schemas";
import { db } from "@/lib/db";

export const maxDuration = 300;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** A Google Sheets link → its CSV export URL (the tab in the link, or the first tab). */
function sheetCsvUrl(u: string): string | null {
  const pub = u.match(/docs\.google\.com\/spreadsheets\/d\/e\/([\w-]+)/);
  const gid = u.match(/[#&?]gid=(\d+)/)?.[1];
  if (pub) return `https://docs.google.com/spreadsheets/d/e/${pub[1]}/pub?output=csv${gid ? `&gid=${gid}` : ""}`;
  const m = u.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/);
  return m ? `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ""}` : null;
}

async function fetchSheet(url: string) {
  const csv = sheetCsvUrl(url);
  if (!csv) throw new CoachError("That doesn't look like a Google Sheets link.");
  const r = await fetch(csv, { redirect: "follow", cache: "no-store" });
  const type = r.headers.get("content-type") ?? "";
  if (!r.ok || type.includes("text/html")) {
    throw new CoachError("Couldn't open the sheet. In Google Sheets tap Share → General access → \"Anyone with the link\" (Viewer), then try again. Or paste the cells instead.");
  }
  const text = (await r.text()).trim();
  if (!text.replace(/[,\s]/g, "")) throw new CoachError("That sheet tab is empty. Link the tab with this week's workouts.");
  return text;
}

async function athleteFor(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return { err: me };
  const { athlete } = await practicePair(me, new URL(req.url).searchParams.get("athlete"));
  if (!athlete) return { err: bad("Add Maicie to the family first.", 404) };
  if (me.role !== "parent" && me.id !== athlete.id) return { err: bad("Not allowed", 403) };
  return { me, athlete };
}

export const GET = handle(async (req) => {
  const a = await athleteFor(req);
  if (a.err) return a.err;
  return ok({ athlete: { id: a.athlete.id, name: a.athlete.name }, plan: await getTrainerPlan(a.athlete.id) });
});

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "workout";

export const POST = handle(async (req) => {
  const a = await athleteFor(req);
  if (a.err) return a.err;
  const { athlete } = a;
  const b = await body<{ action: string; url: string; text: string; images: string[]; preview: TrainerSheet; sheetUrl: string | null; clearOthers: boolean; date: string }>(req);
  const today = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : new Date().toISOString().slice(0, 10);

  if (b.action === "preview" || b.action === "sync") {
    const prev = await getTrainerPlan(athlete.id);
    const url = b.action === "sync" ? prev?.sheetUrl ?? "" : (b.url ?? "").trim();
    const images = dataImages(b.images);
    let text = (b.text ?? "").trim();
    if (url && !mockMode()) text = await fetchSheet(url);
    if (!url && !text && !images.length) return bad("Paste his sheet link, the cells, or a screenshot.");
    const sheet = await readTrainerSheet({ text, images });
    if (!sheet.workouts.length) return bad("Couldn't find any workouts in that. Link the tab with the workouts, or paste the cells.");
    // Tell the UI which exercises are new to the app.
    const preview = { ...sheet, workouts: sheet.workouts.map((w) => ({ ...w, exercises: w.exercises.map((e) => ({ ...e, libraryId: EXERCISE_BY_ID.has(e.libraryId) ? e.libraryId : "" })) })) };
    return ok({ preview, sheetUrl: url || null, clearOthers: prev?.clearOthers ?? true });
  }

  if (b.action === "save") {
    const sheet = b.preview;
    if (!sheet?.workouts?.length) return bad("Nothing to save.");
    const workouts = sheet.workouts.slice(0, 7);
    // Exercises not in the library become family custom exercises.
    const fresh = workouts.flatMap((w) => w.exercises.filter((e) => !EXERCISE_BY_ID.has(e.libraryId)));
    const ids = await addCustomExercises(fresh.map((e) => ({ name: e.name, kind: e.kind, equipment: e.equipment, regions: e.regions, cue: e.notes })));
    const idFor = new Map(fresh.map((e, i) => [e, ids[i]]));
    const used = new Set<string>();
    const routines: Routine[] = workouts.map((w) => {
      let key = `t-${slug(w.name)}`;
      while (used.has(key)) key += "-2";
      used.add(key);
      return {
        key, name: String(w.name).slice(0, 60) || "Trainer workout", purpose: String(w.purpose ?? "").slice(0, 160) || "From her trainer.", estMinutes: Math.max(10, Math.min(120, Number(w.estMinutes) || 45)),
        exercises: w.exercises.map((e) => ({
          exerciseId: EXERCISE_BY_ID.has(e.libraryId) ? e.libraryId : idFor.get(e) ?? "",
          sets: Math.max(1, Math.min(10, Number(e.sets) || 3)), warmupSets: 0,
          repsMin: e.repsMin || null, repsMax: e.repsMax || e.repsMin || null, seconds: e.seconds || null, minutes: e.minutes || null, count: null,
          weightLb: e.weightLb || null, targetRpe: null, tempo: null, restSec: Math.max(0, Math.min(600, Number(e.restSec) || 60)),
          superset: e.superset || null,
          notes: [EXERCISE_BY_ID.has(e.libraryId) && e.name ? `Trainer: "${e.name}"` : "", e.notes].filter(Boolean).join(" · ") || null,
        })).filter((e) => e.exerciseId),
      };
    }).filter((r) => r.exercises.length);
    const days = workouts.flatMap((w, i) => (w.day && routines[i] ? [{ dayOfWeek: DAYS.indexOf(w.day), routineKey: routines[i].key }] : [])).filter((d) => d.dayOfWeek >= 0);
    const plan: TrainerPlan = {
      sheetUrl: b.sheetUrl ?? null, title: String(sheet.title ?? "Trainer's plan").slice(0, 60), notes: String(sheet.notes ?? "").slice(0, 600),
      routines, days, clearOthers: b.clearOthers !== false, importedAt: new Date().toISOString(),
    };
    const record = await saveTrainerAndApply(athlete.id, plan, today);
    return ok({ plan, record });
  }

  if (b.action === "remove") {
    await db().del(`trainer:${athlete.id}`);
    const rec = await getProgram(athlete.id);
    if (rec) {
      rec.program.routines = rec.program.routines.filter((r) => !r.key.startsWith("t-"));
      rec.program.schedule = rec.program.schedule.map((s) => (s.routineKey?.startsWith("t-") ? { ...s, routineKey: null, note: "Rest" } : s));
      await saveProgram(athlete.id, rec);
    }
    return ok({ plan: null });
  }
  return bad("Unknown action");
});
