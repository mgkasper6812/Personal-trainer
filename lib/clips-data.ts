// Clip records (Redis) and the video files (Vercel Blob, private; a local folder in development).
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { del, issueSignedToken, presignUrl, setTtl } from "@vercel/blob";
import { db } from "./db";
import { getUser, requireUser } from "./auth";
import { athleteForShare } from "./numbers-data";
import { bad } from "./http";
import { KEEP_DAYS, type Clip } from "./clips";
import { METRIC_BY_KEY } from "./numbers";
import { r2Delete, r2Ready, r2Url } from "./r2";

const key = (athleteId: string) => `clips:${athleteId}`;
const posterKey = (id: string) => `clip-poster:${id}`;
const framesKey = (id: string) => `clip-frames:${id}`;
export type StoredFrame = { t: number; img: string };
export const getFrames = async (id: string) => (await db().get<StoredFrame[]>(framesKey(id))) ?? [];
const MAX_CLIPS = 400;

/** Vercel Blob when it's connected; otherwise a local folder (development only). */
// Vercel now connects stores by ID (the app signs in automatically); older stores use a read-write token.
export const blobAuth = (): "presigned" | "token" | null =>
  process.env.BLOB_STORE_ID ? "presigned" : process.env.BLOB_READ_WRITE_TOKEN ? "token" : null;
export const blobMode = () => blobAuth() !== null;
/** Where new uploads go: Cloudflare R2 when it's set up, else Vercel Blob, else the dev folder. */
export const uploadStore = (): "r2" | "blob" | "local" | "none" =>
  r2Ready() ? "r2" : blobMode() ? "blob" : process.env.NODE_ENV === "production" ? "none" : "local";
export function storageReady() {
  if (uploadStore() !== "none") return null;
  return "Video storage isn't connected yet. Dad: add the Cloudflare R2 keys in Vercel (see the setup steps), then redeploy.";
}
/** Delete a clip's video wherever it lives. */
async function deleteVideo(c: Clip) {
  if (c.store === "r2") await r2Delete(c.pathname);
  else if (blobMode()) await del(c.pathname).catch((e) => console.error("blob del", e));
  else await rm(localPath(c.pathname), { force: true });
}
export const localDir = () => path.join(os.tmpdir(), "ft-clips");
export const localPath = (pathname: string) => path.join(localDir(), pathname.replace(/[^a-zA-Z0-9._-]/g, "_"));

export async function getClips(athleteId: string): Promise<Clip[]> {
  const list = (await db().get<Clip[]>(key(athleteId))) ?? [];
  const now = new Date().toISOString();
  const live = list.filter((c) => !c.expiresAt || c.expiresAt > now);
  if (live.length !== list.length) {
    // expired in storage already (Blob TTL); drop the records
    await db().set(key(athleteId), live);
    // Blob expires its own files; R2 files are deleted here
    await Promise.all(list.filter((c) => !live.includes(c)).flatMap((c) => [db().del(posterKey(c.id)), db().del(framesKey(c.id)), ...(c.store === "r2" ? [r2Delete(c.pathname)] : [])]));
  }
  return live;
}

export async function findClip(id: string): Promise<Clip | null> {
  const owner = await db().get<string>(`clip-owner:${id}`);
  if (!owner) return null;
  return (await getClips(owner)).find((c) => c.id === id) ?? null;
}

/** Which clips stay past KEEP_DAYS: starred, highlights, and her best clip on video for each number. */
function keepers(list: Clip[]) {
  const keep = new Set(list.filter((c) => c.starred || c.highlight).map((c) => c.id));
  const best = new Map<string, Clip>();
  for (const c of list) {
    if (!c.metric || c.value == null) continue;
    const m = METRIC_BY_KEY.get(c.metric);
    const b = best.get(c.metric);
    if (!b || (m?.lower ? c.value < b.value! : c.value > b.value!)) best.set(c.metric, c);
  }
  for (const c of best.values()) keep.add(c.id);
  return keep;
}

const expiry = (c: Clip) => new Date(Date.parse(c.createdAt) + KEEP_DAYS * 86400000).toISOString();

/** Save the list, updating keep/expiry and the storage TTL for clips whose status changed. */
export async function saveClips(athleteId: string, list: Clip[]) {
  const keep = keepers(list);
  const flips: { c: Clip; keep: boolean }[] = [];
  const next = list.slice(0, MAX_CLIPS).map((c) => {
    const k = keep.has(c.id);
    if (k !== c.keep) flips.push({ c, keep: k });
    return { ...c, keep: k, expiresAt: k ? null : expiry(c) };
  });
  await db().set(key(athleteId), next);
  if (blobMode()) {
    await Promise.all(flips.filter(({ c }) => c.store !== "r2").map(({ c, keep: k }) => setTtl(c.pathname, { ttlDays: k ? null : KEEP_DAYS }).catch((e) => console.error("setTtl", e))));
  }
  return next;
}

export async function addClip(c: Clip, poster: string | null, frames: StoredFrame[] = []) {
  const list = await getClips(c.athleteId);
  await db().set(`clip-owner:${c.id}`, c.athleteId);
  if (poster) await db().set(posterKey(c.id), poster);
  if (frames.length) await db().set(framesKey(c.id), frames);
  const saved = await saveClips(c.athleteId, [c, ...list]);
  return saved.find((x) => x.id === c.id)!;
}

export async function updateClip(athleteId: string, id: string, patch: Partial<Clip>) {
  const list = await getClips(athleteId);
  const i = list.findIndex((c) => c.id === id);
  if (i < 0) return null;
  list[i] = { ...list[i], ...patch, id, athleteId };
  const saved = await saveClips(athleteId, list);
  return saved.find((x) => x.id === id) ?? null;
}

export async function removeClip(athleteId: string, id: string) {
  const list = await getClips(athleteId);
  const c = list.find((x) => x.id === id);
  if (!c) return;
  await saveClips(athleteId, list.filter((x) => x.id !== id));
  await db().del(posterKey(id));
  await db().del(framesKey(id));
  await db().del(`clip-owner:${id}`);
  await deleteVideo(c);
}

export const getPoster = (id: string) => db().get<string>(posterKey(id));

/** A short-lived link to play a private clip straight from storage. */
export async function signedPlayUrl(c: Clip) {
  if (c.store === "r2") return r2Url("GET", c.pathname, 3 * 3600);
  const validUntil = Date.now() + 3 * 3600 * 1000;
  const token = await issueSignedToken({ pathname: c.pathname, operations: ["get"], validUntil });
  return (await presignUrl(token, { operation: "get", pathname: c.pathname, access: "private", validUntil })).presignedUrl;
}

// ---- local development storage
export async function writeLocal(pathname: string, data: ArrayBuffer) {
  await mkdir(localDir(), { recursive: true });
  await writeFile(localPath(pathname), Buffer.from(data));
}
export async function localFile(pathname: string) {
  const p = localPath(pathname);
  const s = await stat(p).catch(() => null);
  return s ? { size: s.size, read: (start: number, end: number) => readFile(p).then((b) => b.subarray(start, end + 1)) } : null;
}

/** May this request see the clip? Family members, or anyone with her share link for a highlight. */
export async function canSee(req: Request): Promise<Clip | Response> {
  const q = new URL(req.url).searchParams;
  const c = await findClip(q.get("id") ?? "");
  if (!c) return bad("Not found", 404);
  const t = q.get("t");
  if (t) {
    if (c.highlight && /^[a-f0-9]{20}$/.test(t) && (await athleteForShare(t)) === c.athleteId) return c;
    return bad("Not found", 404);
  }
  const me = await requireUser();
  if (me instanceof Response) return me;
  const owner = await getUser(c.athleteId);
  if (!owner) return bad("Not found", 404);
  return c;
}

