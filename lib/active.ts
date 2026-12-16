// A workout in progress, as the phone last reported it — so a forgotten one (never finished) can be nudged.
import { db } from "./db";

export type ActiveBeat = { id: string; name: string; startedAt: string; lastAt: number; nudged?: number; nudgedLate?: number };
const key = (uid: string) => `active:${uid}`;
export const getActive = (uid: string) => db().get<ActiveBeat>(key(uid));
export const setActive = (uid: string, a: ActiveBeat) => db().set(key(uid), a);
export const clearActive = (uid: string) => db().del(key(uid));

export const IDLE_MIN = 30; // nothing logged this long → "still going?"
const LATE_MIN = 120; // a second, last reminder
const GIVE_UP_H = 10; // after this, stop tracking it (the app still offers to finish it when she opens it)

const clock = (ms: number, tz: string) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });

/** The push to send now for a forgotten workout, if any (marks it sent). */
export async function idleNudge(uid: string, tz: string, now = Date.now()) {
  const a = await getActive(uid);
  if (!a) return null;
  const idle = (now - a.lastAt) / 60000;
  if (idle > GIVE_UP_H * 60) { await clearActive(uid); return null; }
  const first = idle >= IDLE_MIN && !(a.nudged && a.nudged > a.lastAt);
  const late = idle >= LATE_MIN && !(a.nudgedLate && a.nudgedLate > a.lastAt);
  if (!first && !late) return null;
  await setActive(uid, { ...a, ...(first ? { nudged: now } : { nudgedLate: now }) });
  return {
    title: first ? "Still working out?" : `${a.name} is still running`,
    body: first
      ? `Nothing logged on ${a.name} since ${clock(a.lastAt, tz)}. Done? Tap to finish it at the right time.`
      : `It's been open since ${clock(Date.parse(a.startedAt), tz)}. Tap to finish it — you can set when it really ended.`,
    url: "/workout", tag: `idle-${a.id}`,
  };
}
