import { dispatch, getPrefs, localNow, send } from "@/lib/push";
import { listUsers } from "@/lib/auth";
import { db } from "@/lib/db";
import { reviewDue, writeReview } from "@/lib/coach-review";
import { nightly } from "@/lib/spencer-data";
import { ensureNotifySchedule } from "@/lib/qstash";

export const maxDuration = 300; // morning reports and the coach's weekly check-in are written here

// Hit every 15 minutes by Upstash QStash (set up by lib/qstash.ts), daily by Vercel's cron, and whenever GitHub Actions gets to it
// (.github/workflows/notify.yml) — all with `Authorization: Bearer $CRON_SECRET`. Sends are de-duplicated, so extra hits are harmless.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const sent = await dispatch();
  // Once a day, overnight (US Central ~2–4am): re-read Spencer's sheet, note his changes, retry results that didn't send.
  const ct = new Date(Date.now() - 6 * 3600_000);
  const spencer = ct.getUTCHours() >= 2 && ct.getUTCHours() < 4 ? await nightly(ct.toISOString().slice(0, 10)).catch((e) => [String(e)]) : [];
  const qstash = await ensureNotifySchedule(new Date().toISOString().slice(0, 10)).catch((e) => `qstash: ${(e as Error).message}`);
  const coach = await coachCheckIns().catch((e) => [`coach: ${(e as Error).message}`]);
  return Response.json({ ok: true, sent, spencer, qstash, coach });
}

/** The coach's weekly check-in (and the end-of-block review) for anyone whose program the coach runs. */
async function coachCheckIns() {
  const out: string[] = [];
  for (const user of await listUsers()) {
    if (user.role !== "parent") continue;
    const { date, minutes } = localNow((await getPrefs(user.id)).tz);
    const due = await reviewDue(user, date, minutes);
    if (!due) continue;
    const lock = `coach-review-lock:${user.id}:${due.to}`;
    if (await db().get(lock)) continue;
    await db().set(lock, true);
    try {
      const r = await writeReview(user, due.kind, due.to);
      await send(user.id, { title: due.kind === "block" ? "Your block review is ready" : "Coach check-in", body: r.headline, url: "/coach-review", tag: "coach-review" }).catch(() => null);
      out.push(`${user.name}:${due.kind}`);
    } catch (e) { await db().del(lock); out.push(`${user.name}: ${(e as Error).message}`); }
  }
  return out;
}
