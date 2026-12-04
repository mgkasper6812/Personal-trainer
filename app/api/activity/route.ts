import { requireUser } from "@/lib/auth";
import { activityLog } from "@/lib/activity";
import { getClips, updateClip } from "@/lib/clips-data";
import { db } from "@/lib/db";
import { addDays, isDate } from "@/lib/dates";
import { bad, body, handle, ok } from "@/lib/http";
import { practicePair } from "@/lib/practice-data";

async function who(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return { err: me };
  const { athlete } = await practicePair(me, new URL(req.url).searchParams.get("user"));
  if (!athlete) return { err: bad("No athlete", 404) };
  if (me.role !== "parent" && me.id !== athlete.id) return { err: bad("Not allowed", 403) };
  return { me, athlete };
}

/** Activity log, 30 days at a time (?before= to load older). */
export const GET = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const q = new URL(req.url).searchParams;
  const to = isDate(q.get("before")) ? addDays(q.get("before")!, -1) : isDate(q.get("today")) ? q.get("today")! : new Date().toISOString().slice(0, 10);
  const from = addDays(to, -29);
  return ok({ items: await activityLog(w.athlete.id, from, to), from });
});

/** Delete one item: her own session, a session's notes, or a check-in. (Workouts delete through /api/workouts/[id].) */
export const POST = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const b = await body<{ what: string; id: string; type: string }>(req);
  const aid = w.athlete.id;
  if (b.what === "own") {
    const list = (await db().get<{ id: string }[]>(`ownsess:${aid}`)) ?? [];
    if (!list.some((x) => x.id === b.id)) return bad("Not found", 404);
    await db().set(`ownsess:${aid}`, list.filter((x) => x.id !== b.id));
    await db().del(`sesslog:${aid}:own:${b.id}`);
    // its videos stay, just no longer tied to the session
    for (const c of (await getClips(aid)).filter((c) => c.sessionId === `own:${b.id}`)) await updateClip(aid, c.id, { sessionId: null });
    return ok({ ok: true });
  }
  if (b.what === "notes" && ["gym", "lesson", "team"].includes(b.type ?? "") && isDate(b.id)) {
    await db().del(b.type === "gym" ? `gymlog:${aid}:${b.id}` : `sesslog:${aid}:${b.type}:${b.id}`);
    return ok({ ok: true });
  }
  if (b.what === "checkin" && isDate(b.id)) { await db().del(`checkin2:${aid}:${b.id}`); return ok({ ok: true }); }
  return bad("Unknown item");
});
