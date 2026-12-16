import { actsAsParent, requireUser } from "@/lib/auth";
import { addDays, isDate, mondayOf } from "@/lib/dates";
import { EXERCISE_BY_ID } from "@/lib/exercises";
import { bad, body, handle, ok } from "@/lib/http";
import { fromTemplate, getSessions, getTemplates, practicePair, saveSessions, saveTemplates } from "@/lib/practice-data";
import { DOW, isTime, LOCATIONS, type Location, type PracticeTemplate, type Session } from "@/lib/schedule";

// Saved practices ("Tee work", …): reusable drills + details, optionally repeating every week.
// The hub reads them with the upcoming and recent sessions so everything practice-related is managed in one place.

const WEEKS_AHEAD = 9;

async function ctx(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return { err: me };
  const { athlete } = await practicePair(me, new URL(req.url).searchParams.get("athlete"));
  if (!athlete) return { err: bad("Add Maicie to the family first.", 404) };
  if (me.role !== "parent" && me.id !== athlete.id) return { err: bad("Not allowed", 403) };
  const dad = actsAsParent(me);
  return { me, athlete, dad, by: dad ? (me.viewedBy ?? me.id) : me.id };
}

const todayOf = (q: string | null | undefined) => (isDate(q) ? q! : new Date().toISOString().slice(0, 10));

/** Every session from `from` to `to`, reading week by week. */
async function sessionsBetween(aid: string, from: string, to: string) {
  const out: Session[] = [];
  for (let m = mondayOf(from); m <= to; m = addDays(m, 7)) out.push(...(await getSessions(aid, m)).filter((s) => s.date >= from && s.date <= to));
  return out;
}

export const GET = handle(async (req) => {
  const c = await ctx(req);
  if (c.err) return c.err;
  const today = todayOf(new URL(req.url).searchParams.get("today"));
  const [templates, upcoming, recent] = await Promise.all([
    getTemplates(c.athlete!.id),
    sessionsBetween(c.athlete!.id, today, addDays(today, 27)),
    sessionsBetween(c.athlete!.id, addDays(today, -21), addDays(today, -1)),
  ]);
  return ok({
    me: { id: c.me!.id, dad: c.dad, viewing: !!c.me!.viewedBy, by: c.by }, athlete: { id: c.athlete!.id, name: c.athlete!.name },
    templates, upcoming, recent: recent.reverse(),
  });
});

function clean(x: Partial<PracticeTemplate>, prev: PracticeTemplate | null, by: string, today: string): PracticeTemplate | string {
  const name = String(x.name ?? prev?.name ?? "").trim().slice(0, 60);
  if (!name) return "Give it a name, e.g. Tee work.";
  const exercises = (Array.isArray(x.exercises) ? x.exercises : prev?.exercises ?? []).filter((e) => EXERCISE_BY_ID.has(e.exerciseId)).slice(0, 30);
  let repeat: PracticeTemplate["repeat"] = prev?.repeat ?? null;
  if (x.repeat !== undefined) {
    const r = x.repeat;
    const days = r && Array.isArray(r.days) ? [...new Set(r.days.map(Number).filter((d) => d >= 0 && d <= 6))] : [];
    if (r && days.length) {
      if (!isTime(r.start)) return "Pick a start time for the repeat.";
      const same = prev?.repeat && prev.repeat.start === r.start && prev.repeat.days.join() === [...days].sort().join();
      repeat = { days: days.sort(), start: r.start, from: same ? prev!.repeat!.from : today };
    } else repeat = null;
  }
  return {
    id: prev?.id ?? crypto.randomUUID().slice(0, 8), name,
    minutes: Math.max(10, Math.min(240, Number(x.minutes ?? prev?.minutes) || 60)),
    location: LOCATIONS.includes(x.location as Location) ? (x.location as Location) : prev?.location ?? "home",
    focus: (Array.isArray(x.focus) ? x.focus : prev?.focus ?? []).map(String).slice(0, 4),
    exercises, notes: String(x.notes ?? prev?.notes ?? "").slice(0, 500), repeat, skip: prev?.skip ?? [],
    createdBy: prev?.createdBy ?? by, updatedAt: new Date().toISOString(),
  };
}

export const POST = handle(async (req) => {
  const c = await ctx(req);
  if (c.err) return c.err;
  const aid = c.athlete!.id;
  const b = await body<{ action: string; template: Partial<PracticeTemplate>; id: string; date: string; start: string; today: string; sessionId: string; sessionDate: string }>(req);
  const today = todayOf(b.today);
  const list = await getTemplates(aid);
  const mayEdit = (t: PracticeTemplate) => c.dad || t.createdBy === c.me!.id;

  if (b.action === "save") {
    const prev = b.template?.id ? list.find((t) => t.id === b.template!.id) ?? null : null;
    if (b.template?.id && !prev) return bad("That saved practice is gone.", 404);
    if (prev && !mayEdit(prev)) return bad("Dad made this one — ask him to change it.", 403);
    const t = clean(b.template ?? {}, prev, c.by, today);
    if (typeof t === "string") return bad(t);
    await saveTemplates(aid, prev ? list.map((x) => (x.id === t.id ? t : x)) : [...list, t]);
    // Bring its upcoming, not-yet-done sessions in line (new repeat days fill in as the weeks are read).
    let updated = 0;
    if (prev) {
      for (let k = 0, m = mondayOf(today); k < WEEKS_AHEAD; k++, m = addDays(m, 7)) {
        const ss = await getSessions(aid, m);
        let changed = false;
        const next = ss.flatMap((s) => {
          if (s.templateId !== t.id || s.date < today || s.status !== "planned" || s.workoutId) return [s];
          changed = true;
          if (s.occ && (!t.repeat || !t.repeat.days.includes(DOW(s.occ)) || s.occ < t.repeat.from)) return []; // no longer one of its days
          updated++;
          const fresh = fromTemplate(t, s.date, s.occ && s.date === s.occ && t.repeat ? t.repeat.start : s.start, s.createdBy ?? t.createdBy, s.occ);
          return [{ ...fresh, id: s.id, recap: s.recap }];
        });
        if (changed) await saveSessions(aid, m, next);
      }
    } else if (t.repeat) for (let k = 0, m = mondayOf(today); k < 2; k++, m = addDays(m, 7)) await getSessions(aid, m); // fill the first weeks now
    return ok({ template: t, updated });
  }

  const t = list.find((x) => x.id === b.id);
  if (!t) return bad("That saved practice is gone.", 404);

  if (b.action === "delete") {
    if (!mayEdit(t)) return bad("Dad made this one — ask him to remove it.", 403);
    await saveTemplates(aid, list.filter((x) => x.id !== t.id));
    let removed = 0;
    for (let k = 0, m = mondayOf(today); k < WEEKS_AHEAD; k++, m = addDays(m, 7)) {
      const ss = await getSessions(aid, m);
      const keep = ss.filter((s) => !(s.templateId === t.id && s.date >= today && s.status === "planned" && !s.workoutId));
      if (keep.length !== ss.length) { removed += ss.length - keep.length; await saveSessions(aid, m, keep); }
    }
    return ok({ removed });
  }

  // Put it on the schedule once (she can do this with Dad's saved practices too).
  if (b.action === "schedule") {
    if (!isDate(b.date) || !isTime(b.start)) return bad("Pick a day and time.");
    const m = mondayOf(b.date);
    const s = fromTemplate(t, b.date, b.start, c.by);
    await saveSessions(aid, m, [...(await getSessions(aid, m)), s]);
    return ok({ session: s });
  }
  return bad("Unknown action");
});
