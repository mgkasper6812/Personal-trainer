import { canSee, getPoster } from "@/lib/clips-data";

export async function GET(req: Request) {
  const c = await canSee(req);
  if (c instanceof Response) return c;
  const p = await getPoster(c.id);
  const m = p?.match(/^data:(image\/jpeg);base64,(.+)$/);
  if (!m) return new Response(null, { status: 404 });
  return new Response(Buffer.from(m[2], "base64"), { headers: { "content-type": m[1], "cache-control": "private, max-age=86400" } });
}
