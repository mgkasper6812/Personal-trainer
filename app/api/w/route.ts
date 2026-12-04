import { actsAsParent, requireUser } from "@/lib/auth";
import { isDate } from "@/lib/dates";
import { bad, body, handle, ok } from "@/lib/http";
import { practicePair } from "@/lib/practice-data";
import { agenda, GYM_WORKED, getSessionLog, listOwn, OWN_KINDS, pastWorkouts, saveSessionLog, startOwn, workoutPage, type GymLog, type NoteType, type OwnKind, type PageType } from "@/lib/session-page";
import { addDays } from "@/lib/dates";

async function who(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return { err: me };
  const { athlete } = await practicePair(me, new URL(req.url).searchParams.get("user"));
  if (!athlete) return { err: bad("No athlete yet", 404) };
  if (me.role !== "parent" && me.id !== athlete.id) return { err: bad("Not allowed", 403) };
  return { me, athlete };
}

export const GET = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const q = new URL(req.url).searchParams;
  const today = isDate(q.get("today")) ? q.get("today")! : new Date().toISOString().slice(0, 10);
  if (q.get("past")) return ok({ past: await pastWorkouts(w.athlete.id, today) });
  const type = q.get("type") as PageType;
  if (q.get("from") && isDate(q.get("from")) && isDate(q.get("to"))) return ok({ items: await agenda(w.athlete.id, q.get("from")!, q.get("to")!, today) });
  if (!["gym", "lesson", "team", "sp", "practice", "own"].includes(type)) return bad("Bad type");
  const page = await workoutPage(w.athlete.id, type, String(q.get("ref") ?? ""), today);
  if (!page) return bad("Not found", 404);
  return ok({ page, athlete: { id: w.athlete.id, name: w.athlete.name }, me: { id: w.me.id, role: w.me.role, viewing: !!w.me.viewedBy }, gymWorked: GYM_WORKED });
});

const n = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 10) / 10 : null);

/** Session notes (gym, lesson, team practice, her own sessions), and starting a session of her own. */
export const POST = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const b = await body<Partial<GymLog> & { action: string; type: NoteType; ref: string; kind: OwnKind; title: string }>(req);
  if (b.action === "start") {
    if (!OWN_KINDS.includes(b.kind as OwnKind)) return bad("Pick what kind of session");
    const s = await startOwn(w.athlete.id, b.kind as OwnKind, isDate(b.date) ? b.date! : new Date().toISOString().slice(0, 10), typeof b.title === "string" ? b.title : undefined);
    return ok({ session: s, href: `/w/own/${s.id}` });
  }
  // "gym" = the original action (gym day); "notes" = any session type
  const type: NoteType = b.action === "gym" ? "gym" : (b.type as NoteType);
  if (!["gym", "lesson", "team", "own"].includes(type)) return bad("Bad request");
  const ref = type === "own" ? String(b.ref ?? "") : String(b.ref ?? b.date ?? "");
  if (type === "own" ? !(await listOwn(w.athlete.id)).some((x) => x.id === ref) : !isDate(ref)) return bad("Bad request");
  const cur: GymLog = (await getSessionLog(w.athlete.id, type, ref)) ?? { date: type === "own" ? new Date().toISOString().slice(0, 10) : ref, worked: [], note: "", feel: null, lifts: [], dadNote: "", at: "" };
  const mine = w.me.id === w.athlete.id && !w.me.viewedBy;
  const next: GymLog = {
    ...cur,
    ...(mine || actsAsParent(w.me) ? {
      worked: Array.isArray(b.worked) ? b.worked.map(String).filter((x) => x.length <= 40).slice(0, 12) : cur.worked,
      note: typeof b.note === "string" ? b.note.slice(0, 1000) : cur.note,
      feel: b.feel === null ? null : n(b.feel, 5) ?? cur.feel,
      lifts: Array.isArray(b.lifts) ? b.lifts.slice(0, 10).map((l) => ({ name: String(l?.name ?? "").slice(0, 60), weight: n(l?.weight, 1500), reps: n(l?.reps, 100) })).filter((l) => l.name) : cur.lifts,
    } : {}),
    ...(actsAsParent(w.me) && typeof b.dadNote === "string" ? { dadNote: b.dadNote.slice(0, 500) } : {}),
    at: new Date().toISOString(),
  };
  await saveSessionLog(w.athlete.id, type, ref, next);
  return ok({ gym: next });
});
void addDays; void GYM_WORKED;
