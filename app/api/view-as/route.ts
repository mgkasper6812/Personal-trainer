import { getUser, sessionUser, setViewAs } from "@/lib/auth";
import { db } from "@/lib/db";
import { bad, body, handle, ok } from "@/lib/http";

/** A parent switches the whole app to a family member's side (or back with id null). */
export const POST = handle(async (req) => {
  const me = await sessionUser();
  if (!me) return bad("Not signed in", 401);
  if (me.role !== "parent") return bad("Only a parent can switch sides.", 403);
  const { id } = await body<{ id: string | null }>(req);
  if (!id || id === me.id) { await setViewAs(null); return ok({ viewing: null }); }
  const ids = (await db().get<string[]>("family:members")) ?? [];
  const u = ids.includes(String(id)) ? await getUser(String(id)) : null;
  if (!u) return bad("Family member not found", 404);
  await setViewAs(u.id);
  return ok({ viewing: { id: u.id, name: u.name } });
});
