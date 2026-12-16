import { requireUser } from "@/lib/auth";
import { applyReview, getCurrentReview, keepPlan, reviewHistory, writeReview } from "@/lib/coach-review";
import { getProfile, getProgram } from "@/lib/data";
import { isDate } from "@/lib/dates";
import { bad, body, handle, ok } from "@/lib/http";
import { coachProgresses } from "@/lib/progression";

export const maxDuration = 300;

// Mike's coach check-ins: read the latest, ask for one now, apply the changes, or keep the plan.
export const GET = handle(async () => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const [profile, rec] = await Promise.all([getProfile(me.id), getProgram(me.id)]);
  const enabled = coachProgresses(profile) && !!rec && !me.viewedBy;
  if (!enabled) return ok({ enabled: false });
  const [current, history] = await Promise.all([getCurrentReview(me.id), reviewHistory(me.id)]);
  return ok({ enabled, current, history: history.filter((h) => h.id !== current?.id).slice(0, 12),
    program: { title: rec!.program.title, startDate: rec!.startDate, blockWeeks: rec!.program.blockWeeks } });
});

export const POST = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  if (me.viewedBy || !coachProgresses(await getProfile(me.id))) return bad("Not available", 403);
  const b = await body<{ action: string; kind: "week" | "block"; id: string; feedback: string; today: string }>(req);
  const today = isDate(b.today) ? b.today : new Date().toISOString().slice(0, 10);
  try {
    if (b.action === "write") return ok({ review: await writeReview(me, b.kind === "block" ? "block" : "week", today) });
    if (b.action === "apply") return ok({ record: await applyReview(me, String(b.id ?? ""), String(b.feedback ?? ""), today) });
    if (b.action === "keep") { await keepPlan(me, String(b.id ?? "")); return ok({ ok: true }); }
  } catch (e) { return bad((e as Error).message); }
  return bad("Unknown action");
});
