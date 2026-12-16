import { requireUser, resolveTarget } from "@/lib/auth";
import { isDate } from "@/lib/dates";
import { bad, body, handle, ok } from "@/lib/http";
import { getWaterLog, getWaterSettings, saveWaterLog, saveWaterSettings, waterView } from "@/lib/water";

export const GET = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const url = new URL(req.url);
  const date = url.searchParams.get("date");
  if (!isDate(date)) return bad("Missing date");
  const target = await resolveTarget(me, url.searchParams.get("user"));
  if (!target) return bad("Not allowed", 403);
  return ok(await waterView(target.id, date));
});

// add: ounces to log · undo: drop the last entry · remove: entry index · goalOz: set (null = automatic) · cupOz: your usual glass
export const POST = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const b = await body<{ date: string; add: number; undo: boolean; remove: number; goalOz: number | null; cupOz: number }>(req);
  if (b.goalOz !== undefined || b.cupOz !== undefined) {
    const s = await getWaterSettings(me.id);
    if (b.goalOz === null) s.goalOz = null;
    else if (b.goalOz !== undefined) { const g = Math.round(Number(b.goalOz)); if (!(g >= 16 && g <= 300)) return bad("Pick a goal between 16 and 300 oz"); s.goalOz = g; }
    if (b.cupOz !== undefined) { const c = Math.round(Number(b.cupOz)); if (!(c >= 4 && c <= 64)) return bad("Pick a glass size between 4 and 64 oz"); s.cupOz = c; }
    await saveWaterSettings(me.id, s);
  }
  if (isDate(b.date)) {
    let log = await getWaterLog(me.id, b.date);
    if (b.add !== undefined) {
      const oz = Math.round(Number(b.add));
      if (!(oz >= 1 && oz <= 64)) return bad("Add between 1 and 64 oz");
      log = [...log, { oz, at: new Date().toISOString() }].slice(-60);
    } else if (b.undo) log = log.slice(0, -1);
    else if (typeof b.remove === "number") log = log.filter((_, i) => i !== b.remove);
    await saveWaterLog(me.id, b.date, log);
    return ok(await waterView(me.id, b.date));
  }
  return ok({ ok: true });
});
