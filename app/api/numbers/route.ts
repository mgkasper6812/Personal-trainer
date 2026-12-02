import { requireUser } from "@/lib/auth";
import { getProfile, saveProfile } from "@/lib/data";
import { addDays, isDate, mondayOf } from "@/lib/dates";
import { bad, body, handle, ok } from "@/lib/http";
import { METRIC_BY_KEY, type MetricKey } from "@/lib/numbers";
import { athleteProfile, getGoals, getShareToken, metricsFor, newShareToken, progressFor, revokeShare, saveGoals, upcomingEvents } from "@/lib/numbers-data";
import { getSessions, practicePair } from "@/lib/practice-data";
import { sessionTitle } from "@/lib/schedule";
import { seasonPhase } from "@/lib/setup-code";

async function who(req: Request) {
  const me = await requireUser();
  if (me instanceof Response) return { err: me };
  const { athlete } = await practicePair(me, new URL(req.url).searchParams.get("user"));
  if (!athlete) return { err: bad("No athlete in the family yet.", 404) };
  if (me.role !== "parent" && me.id !== athlete.id) return { err: bad("Not allowed", 403) };
  return { me, athlete };
}

export const GET = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const { me, athlete } = w;
  const q = new URL(req.url).searchParams;
  const today = isDate(q.get("today")) ? q.get("today")! : new Date().toISOString().slice(0, 10);
  const profile = await athleteProfile(athlete);
  const metrics = await metricsFor(athlete.id, profile);
  const progress = await progressFor(athlete.id, today, metrics);
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(mondayOf(today), -7 * i));
  const recaps = (await Promise.all(weeks.map((wk) => getSessions(athlete.id, wk)))).flat()
    .filter((s) => s.recap).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10)
    .map((s) => ({ id: s.id, date: s.date, title: sessionTitle(s), ...s.recap! }));
  const events = upcomingEvents(profile, today);
  return ok({
    self: me.id === athlete.id, viewerRole: me.role,
    athlete: { id: athlete.id, name: athlete.name, position: profile?.position ?? "", secondary: profile?.secondary ?? [], gradYear: profile?.gradYear ?? null, bats: profile?.bats ?? null, throws: profile?.throws ?? null,
      targetLevel: profile?.targetLevel ?? null, recruiting: profile?.recruiting ?? null, season: seasonPhase(profile, today) },
    metrics, progress, events, allEvents: profile?.events ?? [], recaps, share: await getShareToken(athlete.id),
  });
});

export const POST = handle(async (req) => {
  const w = await who(req);
  if (w.err) return w.err;
  const { athlete } = w;
  const b = await body<{ action: string; key: MetricKey; value: number | null; events: { name: string; date: string }[]; on: boolean }>(req);
  if (b.action === "goal") {
    const m = b.key ? METRIC_BY_KEY.get(b.key) : null;
    if (!m) return bad("Unknown number");
    const g = await getGoals(athlete.id);
    const v = Number(b.value);
    if (b.value == null || !Number.isFinite(v) || v <= 0) delete g[m.key]; else g[m.key] = Math.round(v * 100) / 100;
    await saveGoals(athlete.id, g);
    return ok({ goals: g });
  }
  if (b.action === "events") {
    const p = await getProfile(athlete.id);
    if (p?.kind !== "athlete") return bad("Finish setup first.", 409);
    p.events = (b.events ?? []).filter((e) => e?.name?.trim() && isDate(e.date)).map((e) => ({ name: e.name.trim().slice(0, 60), date: e.date }))
      .sort((a, c) => a.date.localeCompare(c.date)).slice(0, 30);
    await saveProfile(athlete.id, p);
    return ok({ events: p.events });
  }
  if (b.action === "share") {
    if (b.on) return ok({ share: await newShareToken(athlete.id) });
    await revokeShare(athlete.id);
    return ok({ share: null });
  }
  return bad("Unknown action");
});
