import { requireUser } from "@/lib/auth";
import { MAX_CLIP_MB } from "@/lib/clips";
import { blobMode, writeLocal } from "@/lib/clips-data";
import { bad, ok } from "@/lib/http";

// Development only: stores the video in a local folder when Blob storage isn't connected.
export async function PUT(req: Request) {
  if (blobMode() || process.env.NODE_ENV === "production") return bad("Not available", 404);
  const me = await requireUser();
  if (me instanceof Response) return me;
  const name = new URL(req.url).searchParams.get("name") ?? "";
  if (!/^clips\/[\w.-]+$/.test(name)) return bad("Bad name");
  const data = await req.arrayBuffer();
  if (data.byteLength > MAX_CLIP_MB * 1024 * 1024) return bad("Too big");
  const pathname = name.replace(/(\.\w+)?$/, (ext) => `-${crypto.randomUUID().slice(0, 8)}${ext}`);
  await writeLocal(pathname, data);
  return ok({ pathname });
}
