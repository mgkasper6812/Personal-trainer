import { athleteForCalendar, buildCalendar } from "@/lib/calendar";

// Subscribed calendar feed: /api/cal/<token>.ics (the token is the only key — like a shared iCloud calendar link).
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const token = (await params).file.replace(/\.ics$/, "");
  const athleteId = await athleteForCalendar(token);
  if (!athleteId) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const origin = process.env.APP_URL || `${url.protocol}//${url.host}`;
  return new Response(await buildCalendar(athleteId, origin), {
    headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "no-store", "content-disposition": "inline; filename=training.ics" },
  });
}
