// Reliable 15-minute pings for notifications. GitHub's schedule is best effort (it ran ~2×/day) and Vercel's free plan
// allows only daily crons, so Upstash QStash calls /api/cron/notify. The app sets the schedule up itself once
// QSTASH_TOKEN is present (Vercel → Marketplace → Upstash QStash), and re-checks it once a day.
import { db } from "./db";

const SCHEDULE_ID = "family-trainer-notify";

export async function ensureNotifySchedule(today: string): Promise<string> {
  const token = process.env.QSTASH_TOKEN, secret = process.env.CRON_SECRET;
  const host = process.env.APP_URL?.replace(/^https?:\/\//, "").replace(/\/$/, "") ?? process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!token || !secret || !host) return "qstash: not set up (no QSTASH_TOKEN)";
  const mark = `qstash:checked:${host}`;
  if ((await db().get<string>(mark)) === today) return "qstash: ok";
  const base = (process.env.QSTASH_URL ?? "https://qstash.upstash.io").replace(/\/$/, "");
  const r = await fetch(`${base}/v2/schedules/https://${host}/api/cron/notify`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "Upstash-Cron": "*/15 * * * *",
      "Upstash-Method": "GET",
      "Upstash-Schedule-Id": SCHEDULE_ID, // same id = update in place, never a second schedule
      "Upstash-Retries": "0", // a missed ping is fine: the next one is 15 minutes away
      "Upstash-Forward-Authorization": `Bearer ${secret}`,
    },
  });
  if (!r.ok) return `qstash: couldn't set the schedule (${r.status} ${(await r.text()).slice(0, 120)})`;
  await db().set(mark, today);
  return "qstash: schedule set";
}
