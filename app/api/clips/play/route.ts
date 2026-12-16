import { blobMode, canSee, localFile, signedPlayUrl } from "@/lib/clips-data";
import { bad } from "@/lib/http";

// Plays a clip: a short-lived signed link to Blob storage (or, with ?proxy=1, same-origin bytes so frames can be read).
export async function GET(req: Request) {
  const c = await canSee(req);
  if (c instanceof Response) return c;
  const proxy = new URL(req.url).searchParams.get("proxy") === "1";
  if (c.store === "r2" || blobMode()) {
    if (!proxy) return Response.redirect(await signedPlayUrl(c), 302);
    // same-origin bytes (so frames can be read from a canvas), with byte ranges — iPhone Safari needs them to load video
    const range = req.headers.get("range");
    const r = await fetch(await signedPlayUrl(c), { headers: range ? { range } : {}, cache: "no-store" });
    if (!r.ok || !r.body) return bad("Not found", 404);
    const h = new Headers({ "content-type": c.contentType, "cache-control": "private, no-store", "accept-ranges": "bytes" });
    for (const k of ["content-range", "content-length"]) { const v = r.headers.get(k); if (v) h.set(k, v); }
    return new Response(r.body, { status: r.status, headers: h });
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
