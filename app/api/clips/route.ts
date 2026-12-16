import { clipSessions } from "@/lib/session-page";
import { head } from "@vercel/blob";
import { requireUser } from "@/lib/auth";
import { ALL_CLIP_KINDS, CLIP_KIND_LABEL, clipTitle, kindForExercise, MAX_CLIP_MB, metricForExercise, type Clip, type ClipKind } from "@/lib/clips";
import { r2Delete, r2Head } from "@/lib/r2";
import { addClip, blobMode, uploadStore, findClip, getClips, getFrames, localFile, removeClip, storageReady, updateClip } from "@/lib/clips-data";
import { draftReel, reviewClip } from "@/lib/coach";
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
  const today = new Date().toISOString().slice(0, 10);
  return ok({ athlete: { id: w.athlete.id, name: w.athlete.name }, clips, sessions: await clipSessions(w.athlete.id, clips, today), share: await getShareToken(w.athlete.id), storage: storageReady() });
});

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const metricOk = (v: unknown): MetricKey | null => (typeof v === "string" && METRIC_BY_KEY.has(v as MetricKey) ? (v as MetricKey) : null);

/** Only the fields a person can edit. */
function patchOf(b: Record<string, unknown>): Partial<Clip> {
  const p: Partial<Clip> = {};
  if (typeof b.kind === "string" && ALL_CLIP_KINDS.includes(b.kind as ClipKind)) p.kind = b.kind as ClipKind;
  if ("exerciseId" in b) p.exerciseId = typeof b.exerciseId === "string" && EXERCISE_BY_ID.has(b.exerciseId) ? b.exerciseId : null;
  if ("metric" in b) p.metric = metricOk(b.metric);
  if ("value" in b) p.value = num(b.value);
  if ("mark" in b) p.mark = num(b.mark);
  if (typeof b.note === "string") p.note = b.note.slice(0, 500);
  if ("detail" in b) p.detail = typeof b.detail === "string" && b.detail.trim() ? b.detail.trim().slice(0, 60) : null;
  if (typeof b.starred === "boolean") p.starred = b.starred;
  if (typeof b.highlight === "boolean") p.highlight = b.highlight;
  if ("sessionId" in b) p.sessionId = typeof b.sessionId === "string" && b.sessionId ? b.sessionId.slice(0, 80) : null; // attach to / detach from a workout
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
    const store = uploadStore();
    if (store === "r2") {
      const h = await r2Head(pathname);
      if (!h) return bad("The upload didn't finish — try again.");
      if (h.size > MAX_CLIP_MB * 1024 * 1024) { await r2Delete(pathname); return bad(`That clip is over ${MAX_CLIP_MB} MB. Trim it in Photos and try again.`); }
      size = h.size; contentType = h.contentType;
    } else if (blobMode()) {
      const h = await head(pathname).catch(() => null);
      if (!h) return bad("The upload didn't finish — try again.");
      size = h.size; contentType = h.contentType;
    } else if (!(await localFile(pathname))) return bad("The upload didn't finish — try again.");
    const exerciseId = typeof b.exerciseId === "string" && EXERCISE_BY_ID.has(b.exerciseId) ? b.exerciseId : null;
    const kind = ALL_CLIP_KINDS.includes(b.kind as ClipKind) ? (b.kind as ClipKind) : kindForExercise(exerciseId);
    const poster = typeof b.poster === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.poster) && b.poster.length < 400_000 ? b.poster : null;
    const clip: Clip = {
      id: crypto.randomUUID(), athleteId: athlete.id, by: me.id, createdAt: new Date().toISOString(),
      date: isDate(b.date) ? (b.date as string) : new Date().toISOString().slice(0, 10),
      pathname, ...(store === "r2" ? { store: "r2" as const } : {}), contentType, size, duration: num(b.duration),
      kind, exerciseId,
      workoutId: typeof b.workoutId === "string" ? b.workoutId.slice(0, 80) : null,
      sessionId: typeof b.sessionId === "string" ? b.sessionId.slice(0, 80) : null,
      metric: "metric" in b ? metricOk(b.metric) : metricForExercise(exerciseId, kind),
      value: num(b.value), mark: null, note: typeof b.note === "string" ? b.note.slice(0, 500) : "",
      detail: typeof b.detail === "string" && b.detail.trim() ? b.detail.trim().slice(0, 60) : null,
      starred: kind === "reel", // finished highlight videos are kept
      highlight: false, keep: false, expiresAt: null, review: null,
    };
    const frames = (Array.isArray(b.frames) ? b.frames : []).slice(0, 6)
      .filter((f): f is { t: number; img: string } => !!f && typeof f === "object" && typeof (f as { t: unknown }).t === "number" && typeof (f as { img: unknown }).img === "string"
        && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test((f as { img: string }).img) && (f as { img: string }).img.length < 120_000);
    if (frames.length) clip.frames = frames.length;
    return ok({ clip: await addClip(clip, poster, frames) });
  }

  if (b.action === "reelDraft") return ok(await reelDraft(athlete.id, b));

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

/** The coach's first cut of a highlight video: which seconds of each clip, in what order, with on-screen labels and an X caption. */
async function reelDraft(athleteId: string, b: Record<string, unknown>) {
  const ids = Array.isArray(b.ids) ? b.ids.map(String).slice(0, 10) : [];
  const all = await getClips(athleteId);
  const clips = ids.map((id) => all.find((c) => c.id === id)).filter((c): c is Clip => !!c);
  if (!clips.length) throw new Error("Pick at least one clip.");
  const frames = (b.frames && typeof b.frames === "object" ? b.frames : {}) as Record<string, { t: number[]; images: unknown }>;
  const items = await Promise.all(clips.map(async (c, i) => {
    const f = frames[c.id];
    let imgs = f ? dataImages(f.images, 3) : [];
    let times = Array.isArray(f?.t) ? f.t.filter((x) => typeof x === "number").slice(0, imgs.length) : [];
    if (!imgs.length) {
      // stills saved when the clip was uploaded
      const st = await getFrames(c.id);
      imgs = dataImages(st.map((x) => x.img), 5); times = st.slice(0, imgs.length).map((x) => x.t);
    }
    return { c, i, imgs, times };
  }));
  const r = await draftReel(items.map(({ c, i, imgs, times }) => ({
    n: i + 1, title: untagged(c) ? "Untagged clip" : clipTitle(c), kind: untagged(c) ? "unknown" : CLIP_KIND_LABEL[c.kind], duration: c.duration ?? 6, mark: c.mark,
    number: clipNumber(c), detail: c.detail ?? "", note: c.note, frameTimes: times, images: imgs,
  })), String(b.profile ?? "").slice(0, 300));
  // keep the cut honest: real clips, real times, short segments
  const segments = r.segments.map((s) => {
    const it = items[s.clip - 1];
    if (!it) return null;
    const d = it.c.duration ?? 6;
    let start = Math.max(0, Math.min(s.start, d - 0.5));
    let end = Math.min(d, Math.max(s.end, start + 0.8));
    if (end - start > 6) end = start + 6;
    return { clipId: it.c.id, start: Math.round(start * 100) / 100, end: Math.round(end * 100) / 100, slowMo: !!s.slowMo, label: s.label.slice(0, 50) };
  }).filter((s): s is NonNullable<typeof s> => !!s);
  // any clip the coach skipped goes at the end, around its mark
  for (const it of items) if (!segments.some((s) => s.clipId === it.c.id)) {
    const d = it.c.duration ?? 4, m = it.c.mark;
    const start = m != null ? Math.max(0, m - 1.5) : 0;
    segments.push({ clipId: it.c.id, start, end: Math.min(d, start + 3.5), slowMo: false, label: [untagged(it.c) ? "" : clipTitle(it.c), clipNumber(it.c) || it.c.detail].filter(Boolean).join(" · ") });
  }
  return { segments, caption: r.caption.slice(0, 280) };
}

const untagged = (c: Clip) => c.kind === "other" && !c.exerciseId;

function clipNumber(c: Clip) {
  const m = c.metric ? METRIC_BY_KEY.get(c.metric) : null;
  return m && c.value != null ? `${fmtNum(c.value, m.decimals)} ${m.unit} ${m.short}` : "";
}
