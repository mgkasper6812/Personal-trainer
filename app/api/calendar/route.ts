import { requireUser } from "@/lib/auth";
import { calendarToken } from "@/lib/calendar";
import { bad, handle, ok } from "@/lib/http";
import { practicePair } from "@/lib/practice-data";

/** The private calendar link for her training (for her iPhone, or Dad's). */
export const GET = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const { athlete } = await practicePair(me, new URL(req.url).searchParams.get("user"));
  if (!athlete) return bad("No athlete", 404);
  if (me.role !== "parent" && me.id !== athlete.id) return bad("Not allowed", 403);
  const u = new URL(req.url);
  const host = process.env.APP_URL ? new URL(process.env.APP_URL).host : u.host;
  const path = `/api/cal/${await calendarToken(athlete.id)}.ics`;
  return ok({ webcal: `webcal://${host}${path}`, https: `https://${host}${path}` });
});
