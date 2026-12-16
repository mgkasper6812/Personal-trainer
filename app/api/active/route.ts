import { requireUser } from "@/lib/auth";
import { clearActive, getActive, setActive } from "@/lib/active";
import { bad, body, handle, ok } from "@/lib/http";

// The phone reports the workout in progress (and when she last did anything in it); finishing or discarding clears it.
export const POST = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const b = await body<{ id?: string; name?: string; startedAt?: string; lastAt?: number }>(req);
  if (typeof b.id !== "string" || typeof b.startedAt !== "string" || isNaN(Date.parse(b.startedAt))) return bad("Bad workout");
  const lastAt = typeof b.lastAt === "number" && Number.isFinite(b.lastAt) ? Math.min(b.lastAt, Date.now()) : Date.now();
  const prev = await getActive(me.id);
  await setActive(me.id, { ...(prev?.id === b.id ? prev : {}), id: b.id, name: String(b.name ?? "Workout").slice(0, 80), startedAt: b.startedAt, lastAt });
  return ok({ ok: true });
});

export const DELETE = handle(async () => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  await clearActive(me.id);
  return ok({ ok: true });
});
