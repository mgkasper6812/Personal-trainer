import { dispatch } from "@/lib/push";
import { nightly } from "@/lib/spencer-data";

export const maxDuration = 120; // morning reports are written on the first run of the day

// Hit every ~15 minutes by the GitHub Actions schedule (.github/workflows/notify.yml) with `Authorization: Bearer $CRON_SECRET`.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });
  const sent = await dispatch();
  // Once a day, overnight (US Central ~2–4am): re-read Spencer's sheet, note his changes, retry results that didn't send.
  const ct = new Date(Date.now() - 6 * 3600_000);
  const spencer = ct.getUTCHours() >= 2 && ct.getUTCHours() < 4 ? await nightly(ct.toISOString().slice(0, 10)).catch((e) => [String(e)]) : [];
  return Response.json({ ok: true, sent, spencer });
}
