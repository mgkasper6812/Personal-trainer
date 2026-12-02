import { blobMode, canSee, localFile, signedPlayUrl } from "@/lib/clips-data";
import { bad } from "@/lib/http";
import { get } from "@vercel/blob";

// Plays a clip: a short-lived signed link to Blob storage (or, with ?proxy=1, same-origin bytes so frames can be read).
export async function GET(req: Request) {
  const c = await canSee(req);
  if (c instanceof Response) return c;
  const proxy = new URL(req.url).searchParams.get("proxy") === "1";
  if (blobMode()) {
    if (!proxy) return Response.redirect(await signedPlayUrl(c), 302);
    const r = await get(c.pathname, { access: "private" });
    if (!r) return bad("Not found", 404);
    return new Response(r.stream, { headers: { "content-type": c.contentType, "cache-control": "private, no-store" } });
  }
  const f = await localFile(c.pathname);
  if (!f) return bad("Not found", 404);
  const range = req.headers.get("range")?.match(/bytes=(\d*)-(\d*)/);
  const head = { "content-type": c.contentType, "accept-ranges": "bytes", "cache-control": "private, no-store" };
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), f.size - 1) : f.size - 1;
    return new Response(new Uint8Array(await f.read(start, end)), { status: 206, headers: { ...head, "content-range": `bytes ${start}-${end}/${f.size}`, "content-length": String(end - start + 1) } });
  }
  return new Response(new Uint8Array(await f.read(0, f.size - 1)), { headers: { ...head, "content-length": String(f.size) } });
}
