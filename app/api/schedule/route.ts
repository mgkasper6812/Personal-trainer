import { requireUser, resolveTarget } from "@/lib/auth";
import { readShifts } from "@/lib/coach";
import { addDays, isDate, mondayOf } from "@/lib/dates";
import { bad, body, dataImages, handle, ok } from "@/lib/http";
import { getSchedule, saveSchedule } from "@/lib/practice-data";
import { cleanBlocks, DOW, isTime, type Block } from "@/lib/schedule";

export const maxDuration = 60;

export const GET = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const target = await resolveTarget(me, new URL(req.url).searchParams.get("user"));
  if (!target) return bad("Not allowed", 403);
  return ok({ name: target.name, role: target.role, self: target.id === me.id, schedule: await getSchedule(target.id) });
});

// Edit the usual week, or change one date ("this week only"). Parents can edit Maicie's too.
export const PUT = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const b = await body<{ user: string; usual: Block[][]; date: string; blocks: Block[] | null; weekStart: string; shifts: { date: string; start: string; end: string; label?: string }[];
    move: { kind: string; from: string; to: string; start: string; end: string } }>(req);
  const target = await resolveTarget(me, b.user ?? null);
  if (!target) return bad("Not allowed", 403);
  const rec = await getSchedule(target.id);
  if (Array.isArray(b.usual)) rec.usual = Array.from({ length: 7 }, (_, i) => cleanBlocks(b.usual![i]));
  if (isDate(b.date)) {
    if (b.blocks === null) delete rec.overrides[b.date];
    else rec.overrides[b.date] = cleanBlocks(b.blocks);
  }
  // Apply a week of work shifts: each day keeps its usual non-work blocks plus that day's shifts.
  if (isDate(b.weekStart) && Array.isArray(b.shifts)) {
    const monday = mondayOf(b.weekStart);
    for (let i = 0; i < 7; i++) {
      const d = addDays(monday, i);
      const keep = (rec.overrides[d] ?? rec.usual[DOW(d)]).filter((x) => x.kind !== "work");
      const work = b.shifts.filter((s) => s.date === d && isTime(s.start) && isTime(s.end)).map((s) => ({ start: s.start, end: s.end, kind: "work" as const, label: s.label || undefined }));
      const next = cleanBlocks([...keep, ...work]);
      // Only keep an override when the day really differs from the usual week.
      if (JSON.stringify(next) === JSON.stringify(rec.usual[DOW(d)])) delete rec.overrides[d];
      else rec.overrides[d] = next;
    }
  }
  // Move one session (gym with Spencer, a lesson, team practice) to another day/time — that date only; the usual week stays.
  if (b.move) {
    const m = b.move;
    if (!isDate(m.from) || !isDate(m.to) || !isTime(m.start) || !isTime(m.end) || m.end <= m.start) return bad("Pick a day and a start and end time.");
    const day = (d: string) => rec.overrides[d] ?? rec.usual[DOW(d)];
    const from = day(m.from), i = from.findIndex((x) => x.kind === m.kind);
    if (i < 0) return bad("That session isn't on that day any more.");
    const moved = { ...from[i], start: m.start, end: m.end };
    const set = (d: string, list: Block[]) => { const c = cleanBlocks(list); if (JSON.stringify(c) === JSON.stringify(rec.usual[DOW(d)])) delete rec.overrides[d]; else rec.overrides[d] = c; };
    set(m.from, from.filter((_, j) => j !== i));
    set(m.to, [...day(m.to), moved]);
  }
  // Drop overrides older than 8 weeks.
  const cutoff = addDays(new Date().toISOString().slice(0, 10), -56);
  for (const k of Object.keys(rec.overrides)) if (k < cutoff) delete rec.overrides[k];
  await saveSchedule(target.id, rec);
  return ok({ schedule: rec });
});

// Read shifts from screenshots. Images are not stored.
export const POST = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const b = await body<{ images: string[]; weekStart: string }>(req);
  const images = dataImages(b.images);
  if (!images.length) return bad("Add a screenshot of the schedule.");
  const weekStart = mondayOf(isDate(b.weekStart) ? b.weekStart : new Date().toISOString().slice(0, 10));
  const r = await readShifts(images, weekStart);
  if (!r.found) return bad("That doesn't look like a work schedule.");
  const shifts = r.shifts.filter((s) => isDate(s.date) && isTime(s.start) && isTime(s.end));
  return ok({ weekStart, shifts });
});
