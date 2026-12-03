import { issueSignedToken } from "@vercel/blob";
import { handleUpload, handleUploadPresigned, type HandleUploadBody } from "@vercel/blob/client";
import { requireUser } from "@/lib/auth";
import { MAX_CLIP_MB, KEEP_DAYS } from "@/lib/clips";
import { blobAuth } from "@/lib/clips-data";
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
export async function GET() {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const a = blobAuth();
  return Response.json({ mode: a === "presigned" ? "presigned" : a === "token" ? "blob" : process.env.NODE_ENV === "production" ? "none" : "local" });
}
