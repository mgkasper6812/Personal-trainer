import { issueSignedToken } from "@vercel/blob";
import { handleUpload, handleUploadPresigned, type HandleUploadBody } from "@vercel/blob/client";
import { requireUser } from "@/lib/auth";
import { MAX_CLIP_MB, KEEP_DAYS } from "@/lib/clips";
import { blobAuth, findClip, getClips, signedPlayUrl, uploadStore } from "@/lib/clips-data";
import { listUsers, actsAsParent } from "@/lib/auth";
import { r2Check, r2Head, r2Put, r2Url } from "@/lib/r2";
import { db } from "@/lib/db";
import type { Clip } from "@/lib/clips";

export const maxDuration = 300;
import { bad } from "@/lib/http";

const LIMITS = { allowedContentTypes: ["video/*"], maximumSizeInBytes: MAX_CLIP_MB * 1024 * 1024 };
const okPath = (p: string) => /^clips\/[\w.-]+$/.test(p);

// Lets the phone upload the video straight to Blob storage (too big to pass through a function).
// Stores connected the current way (Vercel signs in the app for you) use presigned URLs;
// stores with an older read-write token use client tokens.
export async function POST(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const body = await req.json();
  // Cloudflare R2: hand the phone a short-lived link to PUT the video straight into the bucket.
  if (body?.action === "r2") {
    if (uploadStore() !== "r2") return bad("R2 isn't set up.", 503);
    const pathname = String(body.pathname ?? "");
    if (!okPath(pathname)) return bad("Bad path");
    return Response.json({ url: r2Url("PUT", pathname, 3600), pathname });
  }
  // Dad: copy clips still in Vercel Blob over to R2 (run again until none are left).
  if (body?.action === "migrate") {
    if (!actsAsParent(me)) return bad("Dad only", 403);
    if (uploadStore() !== "r2") return bad("Set up R2 first.", 503);
    return Response.json(await migrate());
  }
  try {
    if (blobAuth() === "presigned") {
      const r = await handleUploadPresigned({
        request: req, body,
        getSignedToken: async (pathname) => {
          if (!okPath(pathname)) throw new Error("Bad path");
          const token = await issueSignedToken({ pathname, operations: ["put"], validUntil: Date.now() + 3600_000, ...LIMITS });
          return { token, urlOptions: { ...LIMITS, ttlDays: KEEP_DAYS } };
        },
      });
      return Response.json(r);
    }
    const r = await handleUpload({
      request: req, body: body as HandleUploadBody,
      onBeforeGenerateToken: async (pathname) => {
        if (!okPath(pathname)) throw new Error("Bad path");
        return { ...LIMITS, addRandomSuffix: true, ttlDays: KEEP_DAYS };
      },
    });
    return Response.json(r);
  } catch (e) {
    return bad((e as Error).message);
  }
}

/** Where uploads go: Blob storage (either sign-in style), or the local folder in development. */
export async function GET(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const a = blobAuth();
  const mode = uploadStore() === "r2" ? "r2" : a === "presigned" ? "presigned" : a === "token" ? "blob" : process.env.NODE_ENV === "production" ? "none" : "local";
  // ?check=1 — is R2 working, and how many clips are still in the old storage?
  const q = new URL(req.url).searchParams;
  if (q.get("check")) {
    const r2 = await r2Check();
    // &move=1 (Dad): also copy clips still in the old storage over to R2
    const moved = q.get("move") && r2.ok && actsAsParent(me) ? await migrate() : undefined;
    return Response.json({ mode, r2, clipsStillInOldStorage: (await oldClips()).length, ...(moved ? { moved } : {}) });
  }
  return Response.json({ mode });
}

async function oldClips(): Promise<Clip[]> {
  const users = await listUsers();
  return (await Promise.all(users.map((u) => getClips(u.id)))).flat().filter((c) => c.store !== "r2");
}

/** Copy old clips from Vercel Blob to R2, a few at a time within the time limit. */
async function migrate() {
  const t0 = Date.now();
  const done: string[] = [], failed: { id: string; error: string }[] = [];
  for (const c of await oldClips()) {
    if (Date.now() - t0 > 200_000) break;
    try {
      if (!(await r2Head(c.pathname))) {
        const r = await fetch(await signedPlayUrl(c), { cache: "no-store" });
        if (!r.ok) throw new Error(`old storage answered ${r.status}${r.status === 403 ? " (still suspended?)" : ""}`);
        await r2Put(c.pathname, new Uint8Array(await r.arrayBuffer()), c.contentType || "video/mp4");
      }
      // flip the record to R2 (re-read so a concurrent edit isn't lost)
      const cur = await findClip(c.id);
      if (cur) {
        const list = (await getClips(cur.athleteId)).map((x) => (x.id === c.id ? { ...x, store: "r2" as const } : x));
        await db().set(`clips:${cur.athleteId}`, list);
      }
      done.push(c.id);
    } catch (e) { failed.push({ id: c.id, error: (e as Error).message }); }
  }
  return { moved: done.length, failed, left: (await oldClips()).length };
}
