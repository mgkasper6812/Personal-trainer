import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { requireUser } from "@/lib/auth";
import { MAX_CLIP_MB, KEEP_DAYS } from "@/lib/clips";
import { bad } from "@/lib/http";

// Issues a one-time token so the phone uploads the video straight to Blob storage (too big to pass through a function).
export async function POST(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const body = (await req.json()) as HandleUploadBody;
  try {
    const r = await handleUpload({
      request: req, body,
      onBeforeGenerateToken: async (pathname) => {
        if (!pathname.startsWith("clips/")) throw new Error("Bad path");
        return { allowedContentTypes: ["video/*"], maximumSizeInBytes: MAX_CLIP_MB * 1024 * 1024, addRandomSuffix: true, ttlDays: KEEP_DAYS };
      },
    });
    return Response.json(r);
  } catch (e) {
    return bad((e as Error).message);
  }
}

/** Where uploads go: Blob storage, or the local folder in development. */
export async function GET() {
  const me = await requireUser();
  if (me instanceof Response) return me;
  return Response.json({ mode: process.env.BLOB_READ_WRITE_TOKEN ? "blob" : process.env.NODE_ENV === "production" ? "none" : "local" });
}
