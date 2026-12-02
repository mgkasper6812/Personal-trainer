import { head } from "@vercel/blob";
import { requireUser } from "@/lib/auth";
import { CLIP_KINDS, CLIP_KIND_LABEL, clipTitle, kindForExercise, metricForExercise, type Clip, type ClipKind } from "@/lib/clips";
import { addClip, blobMode, findClip, getClips, localFile, removeClip, storageReady, updateClip } from "@/lib/clips-data";
import { reviewClip } from "@/lib/coach";
import { isDate } from "@/lib/dates";
import { EXERCISE_BY_ID } from "@/lib/exercises";
import { bad, body, dataImages, handle, ok } from "@/lib/http";
import { METRIC_BY_KEY, fmtNum, type MetricKey } from "@/lib/numbers";
import { getShareToken } from "@/lib/numbers-data";
import { practicePair } from "@/lib/practice-data";

export const maxDuration = 60;

async function who(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return { err: me };
  const { athlete } = await practicePair(me, new URL(req.url).searchParams.get("user"));
  if (!athlete) return { err: bad("No athlete in the family yet.", 404) };
  if (me.role !== "parent" && me.id !== athlete.id) return { err: bad("Not allowed", 403) };
  return { me, athlete };
}

export const GET = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const clips = await getClips(w.athlete.id);
  return ok({ athlete: { id: w.athlete.id, name: w.athlete.name }, clips, share: await getShareToken(w.athlete.id), storage: storageReady() });
});

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const metricOk = (v: unknown): MetricKey | null => (typeof v === "string" && METRIC_BY_KEY.has(v as MetricKey) ? (v as MetricKey) : null);

/** Only the fields a person can edit. */
function patchOf(b: Record<string, unknown>): Partial<Clip> {
  const p: Partial<Clip> = {};
  if (typeof b.kind === "string" && CLIP_KINDS.includes(b.kind as ClipKind)) p.kind = b.kind as ClipKind;
  if ("exerciseId" in b) p.exerciseId = typeof b.exerciseId === "string" && EXERCISE_BY_ID.has(b.exerciseId) ? b.exerciseId : null;
  if ("metric" in b) p.metric = metricOk(b.metric);
  if ("value" in b) p.value = num(b.value);
  if ("mark" in b) p.mark = num(b.mark);
  if (typeof b.note === "string") p.note = b.note.slice(0, 500);
  if (typeof b.starred === "boolean") p.starred = b.starred;
  if (typeof b.highlight === "boolean") p.highlight = b.highlight;
  return p;
}

export const POST = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const { me, athlete } = w;
  const b = await body<Record<string, unknown>>(req);

  if (b.action === "add") {
    const notReady = storageReady();
    if (notReady) return bad(notReady, 503);
    const pathname = String(b.pathname ?? "");
    if (!/^clips\/[\w.-]+$/.test(pathname)) return bad("Bad upload");
    let size = num(b.size) ?? 0, contentType = String(b.contentType ?? "video/mp4");
    if (blobMode()) {
      const h = await head(pathname).catch(() => null);
      if (!h) return bad("The upload didn't finish — try again.");
      size = h.size; contentType = h.contentType;
    } else if (!(await localFile(pathname))) return bad("The upload didn't finish — try again.");
    const exerciseId = typeof b.exerciseId === "string" && EXERCISE_BY_ID.has(b.exerciseId) ? b.exerciseId : null;
    const kind = CLIP_KINDS.includes(b.kind as ClipKind) ? (b.kind as ClipKind) : kindForExercise(exerciseId);
    const poster = typeof b.poster === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.poster) && b.poster.length < 400_000 ? b.poster : null;
    const clip: Clip = {
      id: crypto.randomUUID(), athleteId: athlete.id, by: me.id, createdAt: new Date().toISOString(),
      date: isDate(b.date) ? (b.date as string) : new Date().toISOString().slice(0, 10),
      pathname, contentType, size, duration: num(b.duration),
      kind, exerciseId,
      workoutId: typeof b.workoutId === "string" ? b.workoutId.slice(0, 80) : null,
      sessionId: typeof b.sessionId === "string" ? b.sessionId.slice(0, 80) : null,
      metric: "metric" in b ? metricOk(b.metric) : metricForExercise(exerciseId, kind),
      value: num(b.value), mark: null, note: typeof b.note === "string" ? b.note.slice(0, 500) : "",
      starred: false, highlight: false, keep: false, expiresAt: null, review: null,
    };
    return ok({ clip: await addClip(clip, poster) });
  }

  const id = String(b.id ?? "");
  const cur = await findClip(id);
  if (!cur || cur.athleteId !== athlete.id) return bad("Clip not found", 404);

  if (b.action === "update") return ok({ clip: await updateClip(athlete.id, id, patchOf(b)) });
  if (b.action === "remove") { await removeClip(athlete.id, id); return ok({ ok: true }); }
  if (b.action === "review") {
    const images = dataImages(b.images, 8);
    if (images.length < 2) return bad("Couldn't grab frames from that clip.");
    const m = cur.metric ? METRIC_BY_KEY.get(cur.metric) : null;
    const r = await reviewClip(images, {
      drill: clipTitle(cur), kind: CLIP_KIND_LABEL[cur.kind], note: cur.note,
      value: m && cur.value != null ? `${m.label} ${fmtNum(cur.value, m.decimals)} ${m.unit}` : "",
    });
    if (!r.usable) return bad("The coach couldn't make out the movement in those frames — try a clip with her fully in view.");
    const review = { observations: r.observations.slice(0, 6), checkWith: r.checkWith, at: new Date().toISOString() };
    return ok({ clip: await updateClip(athlete.id, id, { review }) });
  }
  return bad("Unknown action");
});
