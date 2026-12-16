import { actsAsParent, requireUser } from "@/lib/auth";
import { patchCustomExercises } from "@/lib/custom-exercises";
import { getExercise } from "@/lib/exercises";
import { bad, body, handle, ok } from "@/lib/http";
import { practicePair } from "@/lib/practice-data";
import { youtubeId } from "@/lib/spencer-demos";
import {
  appsScript, connectScript, refreshOne, startOf, getSpencer, importSheet, progress, saveSpencer, sessionPlan, summaryFor, syncSheet, type SpencerRecord, resumeAt, moveSession } from "@/lib/spencer-data";

export const maxDuration = 120;

async function who(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return { err: me };
  const { athlete } = await practicePair(me, new URL(req.url).searchParams.get("user"));
  if (!athlete) return { err: bad("Add Maicie to the family first.", 404) };
  if (me.role !== "parent" && me.id !== athlete.id) return { err: bad("Not allowed", 403) };
  return { me, athlete };
}

async function view(rec: SpencerRecord | null, athleteId: string, parent: boolean, plan?: string | null) {
  if (!rec) return { connected: false };
  const p = progress(rec);
  const pick = plan?.match(/^w(\d)d(\d)$/);
  const target = pick ? { week: Number(pick[1]), day: Number(pick[2]) } : p.next;
  return {
    connected: true,
    sheetUrl: rec.sheetUrl,
    scriptConnected: !!rec.scriptUrl,
    title: rec.block.title, tab: rec.block.tab, start: rec.block.start, startDate: startOf(rec), trainDays: rec.days ?? [], weeks: rec.block.weeks,
    days: rec.block.days.map((d) => ({ n: d.n, title: d.title, exercises: d.exercises.map((e) => ({ key: e.key, name: e.name, section: e.section, exerciseId: rec.exerciseIds[e.key] ?? "", weeks: e.weeks.map((w) => w.text) })) })),
    progress: { total: p.total, done: p.done, next: p.next, list: p.list },
    plan: target ? await sessionPlan(athleteId, rec, target.week, target.day) : null,
    sync: rec.sync, pending: rec.pending,
    changes: rec.changes.slice(0, 5),
    nextBlock: rec.next ? { tab: rec.next.tab, title: rec.next.title } : null,
    loads: parent ? rec.loads : { benchMax: rec.loads.benchMax ?? null, squatMax: rec.loads.squatMax ?? null }, // her weight never goes to her
    ...(parent ? {
      unclear: rec.block.unclear,
      script: appsScript(rec.secret),
      scriptStandalone: appsScript(rec.secret, rec.sheetId),
      summary: summaryFor(rec),
      drafts: [...new Set(Object.values(rec.exerciseIds))].map((id) => getExercise(id)).filter((e) => e && (e.draft || e.demo?.channel === "Spencer"))
        .map((e) => ({ id: e!.id, name: e!.name, about: e!.about ?? "", draft: !!e!.draft, his: e!.demo?.channel === "Spencer" })),
    } : {}),
  };
}

export const GET = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const rec = await getSpencer(w.athlete.id);
  return ok({ athlete: { id: w.athlete.id, name: w.athlete.name }, ...(await view(rec, w.athlete.id, actsAsParent(w.me), new URL(req.url).searchParams.get("plan"))) });
});

const lb = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max ? Math.round(v * 10) / 10 : null);

export const POST = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const { me, athlete } = w;
  const b = await body<Record<string, unknown>>(req);
  const parentOnly = () => (actsAsParent(me) ? null : bad("Dad sets this up from his own login.", 403));

  if (b.action === "move") {
    // move a pencilled-in session to another day (or back to the suggestion with date null)
    const rec = await getSpencer(athlete.id);
    if (!rec) return bad("No plan yet");
    const k = String(b.session ?? ""); if (!/^w\dd\d$/.test(k)) return bad("Bad session");
    const date = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : null;
    const today = typeof b.today === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.today) ? b.today : new Date().toISOString().slice(0, 10);
    let r; try { r = await moveSession(athlete.id, rec, k, date, today); } catch (e) { return bad((e as Error).message); }
    if (!b.preview) await saveSpencer(athlete.id, r.rec);
    return ok({ ok: true, before: r.before, after: r.after });
  }
  if (b.action === "sync") { const s = await syncSheet(athlete.id); return ok({ sync: s, ...(await view(await getSpencer(athlete.id), athlete.id, actsAsParent(me))) }); }

  const deny = parentOnly(); if (deny) return deny;
  if (b.action === "import") {
    const rec = await importSheet(athlete.id, String(b.url ?? ""));
    return ok(await view(rec, athlete.id, true));
  }
  const rec = await getSpencer(athlete.id);
  if (!rec) return bad("Import Spencer's sheet first.");
  if (b.action === "connect") { const r = await connectScript(athlete.id, String(b.scriptUrl ?? "")); if (r.pending) await syncSheet(athlete.id); return ok(await view(await getSpencer(athlete.id), athlete.id, true)); }
  if (b.action === "refresh") {
    const notes = await refreshOne(athlete, new Date().toISOString().slice(0, 10));
    return ok({ ...(await view(await getSpencer(athlete.id), athlete.id, true)), refreshed: notes });
  }
  if (b.action === "loads") {
    const loads = { benchMax: lb(b.benchMax, 600), squatMax: lb(b.squatMax, 800), bodyweightLb: lb(b.bodyweightLb, 400) };
    await saveSpencer(athlete.id, { ...rec, loads });
    return ok(await view(await getSpencer(athlete.id), athlete.id, true));
  }
  if (b.action === "start") {
    const d = typeof b.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : null;
    await saveSpencer(athlete.id, { ...rec, startDate: d, moves: {}, held: {} });
    return ok(await view(await getSpencer(athlete.id), athlete.id, true));
  }
  if (b.action === "days") {
    // Dad: the weekdays Spencer set for her sessions (none = let the app pick the best days)
    const days = Array.isArray(b.days) ? [...new Set((b.days as unknown[]).filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))].sort() : [];
    await saveSpencer(athlete.id, { ...rec, days });
    return ok(await view(await getSpencer(athlete.id), athlete.id, true));
  }
  if (b.action === "gymDay") {
    // Dad: which of Spencer's days they did at the gym on `date` (key null = none). The home plan re-flows.
    const date = String(b.date ?? ""), k = b.key == null || b.key === "" ? null : String(b.key);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (k && !/^w\dd\d$/.test(k))) return bad("Bad day");
    if (k && rec.done[k]) return bad("She already logged that one in the app");
    const covered = Object.fromEntries(Object.entries(rec.covered ?? {}).filter(([kk, c]) => c.how === "gym" && c.date !== date && kk !== k));
    if (k) covered[k] = { date, how: "gym" };
    const moves = { ...(rec.moves ?? {}) }; if (k) delete moves[k];
    const held = { ...(rec.held ?? {}) }; if (k) delete held[k];
    const order = (rec.order ?? []).filter((x) => x !== k);
    await saveSpencer(athlete.id, { ...rec, covered, moves, held, order });
    return ok({ ok: true });
  }
  if (b.action === "resume") {
    // Dad: "she did Day 3 with Spencer yesterday, Day 4 is today" — pick the plan up from there
    const k = String(b.next ?? ""), date = String(b.date ?? "");
    if (!/^w\dd\d$/.test(k) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return bad("Pick the next session and a date");
    const gk = String(b.gymKey ?? ""), gd = String(b.gymDate ?? "");
    const gym = /^w\dd\d$/.test(gk) && /^\d{4}-\d{2}-\d{2}$/.test(gd) ? { key: gk, date: gd } : null;
    try { await saveSpencer(athlete.id, resumeAt(rec, k, date, gym)); } catch (e) { return bad((e as Error).message); }
    return ok(await view(await getSpencer(athlete.id), athlete.id, true));
  }
  if (b.action === "undo") {
    // un-mark a session (e.g. logged by mistake) so it comes up again
    const k = String(b.day ?? "");
    if (!/^w\dd\d$/.test(k)) return bad("Bad day");
    const done = { ...rec.done }; delete done[k];
    const covered = { ...(rec.covered ?? {}) }; delete covered[k];
    await saveSpencer(athlete.id, { ...rec, done, covered });
    return ok(await view(await getSpencer(athlete.id), athlete.id, true));
  }
  if (b.action === "video" || b.action === "confirm") {
    const id = String(b.exerciseId ?? "");
    if (!Object.values(rec.exerciseIds).includes(id)) return bad("Not one of Spencer's exercises");
    if (b.action === "confirm") await patchCustomExercises([{ id, draft: false }]);
    else {
      const yt = youtubeId(String(b.url ?? ""));
      if (!yt) return bad("Paste a YouTube link (youtube.com/watch?v=…, youtu.be/…, or a Shorts link).");
      await patchCustomExercises([{ id, demo: { youtubeId: yt, title: `${getExercise(id)?.name ?? "Demo"} — from Spencer`, channel: "Spencer", seconds: 0 }, draft: false }]);
    }
    return ok(await view(await getSpencer(athlete.id), athlete.id, true));
  }
  return bad("Unknown action");
});

