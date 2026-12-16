import { athleteMorning, motivationPush, unloggedNudge } from "./motivation";
import * as webpush from "web-push";
import { listUsers } from "./auth";
import { idleNudge } from "./active";
import { getCheckIn, getEvening, getMealPlan, getProfile, getProgram, getRecipe } from "./data";
import { db } from "./db";
import { addDays, mondayOf } from "./dates";
import { getReview } from "./review";
import { middayNote } from "./nudges";
import { normalizeEvening } from "./evening";
import { getWaterLog, getWaterSettings, paceOz, waterGoal, waterTotal } from "./water";
import type { User } from "./types";

export type PushPrefs = {
  subscriptions: webpush.PushSubscription[];
  tz: string; // IANA zone from the phone, e.g. America/Chicago
  morning: { on: boolean; time: string };
  midday?: { on: boolean; time: string };
  evening: { on: boolean; time: string | null }; // null = 15 min before TV
  water?: { on: boolean }; // reminders at 10:30, 2:00 and 5:00 — only when you're behind pace
};

// VAPID keys are generated once and kept in the database, so there's nothing to configure.
export async function vapid() {
  let k = await db().get<{ publicKey: string; privateKey: string }>("push:vapid");
  if (!k) {
    k = webpush.generateVAPIDKeys();
    await db().set("push:vapid", k);
  }
  return k;
}

export const getPrefs = async (uid: string): Promise<PushPrefs> =>
  (await db().get<PushPrefs>(`push:${uid}`)) ?? { subscriptions: [], tz: "America/New_York", morning: { on: true, time: "07:00" }, midday: { on: true, time: "12:30" }, evening: { on: true, time: null } };
export const savePrefs = (uid: string, p: PushPrefs) => db().set(`push:${uid}`, p);

/** Local date and HH:MM for a time zone. */
export function localNow(tz: string, at = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(at).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: (Number(parts.hour) % 24) * 60 + Number(parts.minute) };
}
const toMin = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const t12 = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`; };

export async function send(uid: string, payload: { title: string; body: string; url: string; tag: string }) {
  const prefs = await getPrefs(uid);
  if (!prefs.subscriptions.length) return 0;
  const k = await vapid();
  const subject = process.env.VAPID_SUBJECT ?? (process.env.APP_URL ? process.env.APP_URL : "https://family-trainer.vercel.app");
  let sent = 0;
  const keep: webpush.PushSubscription[] = [];
  for (const sub of prefs.subscriptions) {
    try {
      await webpush.sendNotification(sub, JSON.stringify(payload), { vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 3600 });
      sent++; keep.push(sub);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code !== 404 && code !== 410) keep.push(sub); // 404/410 = the phone unsubscribed; drop it
      else console.warn("push: dropping expired subscription");
    }
  }
  if (keep.length !== prefs.subscriptions.length) await savePrefs(uid, { ...prefs, subscriptions: keep });
  return sent;
}

export async function morningMessage(user: User, date: string) {
  const [profile, rec, checkIn] = await Promise.all([getProfile(user.id), getProgram(user.id), getCheckIn(user.id, date)]);
  if (!rec) return null;
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  const slot = date < rec.startDate ? null : rec.program.schedule.find((s) => s.dayOfWeek === dow);
  const rt = slot?.routineKey ? rec.program.routines.find((r) => r.key === slot.routineKey) : null;
  const parts: string[] = [];
  try {
    const rv = await getReview(user, addDays(date, -1));
    if (rv) parts.push(`Yesterday: ${rv.grade} — ${rv.headline}`);
  } catch (e) { console.warn("review for push failed", e); }
  parts.push(rt ? `Today: ${rt.name} · ~${rt.estMinutes} min.` : `Today: ${slot?.note ?? "rest day"}.`);
  if (!checkIn) parts.push("Check in first — 30 sec.");
  if (profile?.kind === "adult") {
    const plan = await getMealPlan(user.id, mondayOf(date));
    const rid = plan.days[date];
    const r = rid ? await getRecipe(rid) : null;
    if (r) parts.push(`Dinner: ${r.title}.`);
  }
  return { title: `Morning, ${user.name}`, body: parts.join(" "), url: "/today", tag: `morning-${date}` };
}

export async function eveningMessage(user: User, date: string) {
  const [profile, rec, logged] = await Promise.all([getProfile(user.id), getProgram(user.id), getEvening(user.id, date)]);
  if (profile?.kind !== "adult" || logged) return null; // already logged tonight: no nudge
  const plan = normalizeEvening(rec?.program.nutrition?.eveningPlan);
  const snack = plan?.snackOptions[0] ?? profile.eveningSwaps[0];
  const swap = plan?.ifThen[0];
  const parts = [`TV at ${t12(profile.tvTime)}${profile.kitchenCloses ? ` — kitchen closes ${t12(profile.kitchenCloses)}` : ""}.`];
  if (snack) parts.push(`Your snack: ${snack}.`);
  if (swap) parts.push(`Craving ${swap.craving.toLowerCase()}? ${swap.instead}.`);
  return { title: "Tonight's plan", body: parts.join(" "), url: "/today", tag: `evening-${date}` };
}

const WATER_TIMES = [10 * 60 + 30, 14 * 60, 17 * 60];
/** A water reminder, only if you're at least a glass behind where you'd want to be by now. */
export async function waterMessage(user: User, date: string, minutes: number) {
  const [log, s, { goalOz }] = await Promise.all([getWaterLog(user.id, date), getWaterSettings(user.id), waterGoal(user.id)]);
  const oz = waterTotal(log);
  const behind = paceOz(goalOz, minutes) - oz;
  if (oz >= goalOz || behind < s.cupOz) return null;
  const left = goalOz - oz;
  const glasses = Math.ceil(left / s.cupOz);
  return { title: "Water check 💧", body: `${oz} of ${goalOz} oz so far — ${behind} oz behind pace. Drink a ${s.cupOz} oz glass now; ${glasses} to go today. Tap to log it.`, url: "/today", tag: `water-${date}` };
}

/** Called every ~15 min: send anything due (once per person, per kind, per day; skip if more than 2 h late). */
export async function dispatch(now = new Date()) {
  const results: string[] = [];
  for (const user of await listUsers()) {
    const prefs = await getPrefs(user.id);
    if (!prefs.subscriptions.length) continue;
    const { date, minutes } = localNow(prefs.tz, now);
    const profile = await getProfile(user.id);
    const due: { kind: "morning" | "midday" | "evening"; at: number }[] = [];
    if (prefs.morning.on) due.push({ kind: "morning", at: toMin(prefs.morning.time) });
    const midday = prefs.midday ?? { on: true, time: "12:30" };
    if (midday.on) due.push({ kind: "midday", at: toMin(midday.time) });
    if (prefs.evening.on && profile?.kind === "adult") {
      const at = prefs.evening.time ? toMin(prefs.evening.time) : Math.max(0, toMin(profile.tvTime) - 15);
      due.push({ kind: "evening", at });
    }
    if (prefs.water?.on ?? true) {
      const slot = WATER_TIMES.findIndex((t) => minutes >= t && minutes <= t + 90);
      const key = `pushsent:${user.id}:water${slot}:${date}`;
      if (slot >= 0 && !(await db().get(key))) {
        await db().set(key, true);
        const msg = await waterMessage(user, date, minutes).catch((e) => { console.warn("water push failed", e); return null; });
        if (msg) results.push(`${user.name}:water:${await send(user.id, msg)}`);
      }
    }
    for (const d of due) {
      if (minutes < d.at || minutes > d.at + 120) continue;
      const key = `pushsent:${user.id}:${d.kind}:${date}`;
      if (await db().get(key)) continue;
      let msg: { title: string; body: string; url: string; tag: string } | null = null;
      if (d.kind === "morning") msg = user.role === "athlete" ? await athleteMorning(user, date, !!(await getCheckIn(user.id, date))) : await morningMessage(user, date);
      else if (d.kind === "evening") msg = await eveningMessage(user, date);
      else {
        const hh = String(Math.floor(minutes / 60)).padStart(2, "0"), mm = String(minutes % 60).padStart(2, "0");
        const note = await middayNote(user, date, `${hh}:${mm}`).catch((e) => { console.warn("midday note failed", e); return null; });
        if (note) msg = { title: "Coach", body: note.message, url: "/coach", tag: `midday-${date}` };
      }
      await db().set(key, true); // mark first so a slow send can't double-fire
      if (msg) results.push(`${user.name}:${d.kind}:${await send(user.id, msg)}`);
    }
    // a workout left open (forgot to tap Finish): "still going?"
    { const msg = await idleNudge(user.id, prefs.tz, now.getTime()).catch(() => null); if (msg) results.push(`${user.name}:idle:${await send(user.id, msg)}`); }
    // her side: smart motivation (one a day at most, each with a real reason) and the unlogged-session nudge
    if (user.role === "athlete") {
      for (const [kind, fn] of [["motiv", motivationPush], ["evening-sp", unloggedNudge]] as const) {
        const msg = await fn(user, date, minutes).catch((e) => { console.warn(`${kind} push failed`, e); return null; });
        if (msg) results.push(`${user.name}:${kind}:${await send(user.id, msg)}`);
      }
    }
    // her side: right after a gym session, lesson or team practice, a nudge to add notes and videos while it's fresh
    if (user.role === "athlete") {
      const { blocksOn } = await import("./schedule");
      const { getSchedule } = await import("./practice-data");
      const { getSessionLog } = await import("./session-page");
      const types: Record<string, "gym" | "lesson" | "team"> = { trainer: "gym", lesson: "lesson", team: "team" };
      for (const b of blocksOn(await getSchedule(user.id), date).blocks) {
        const type = types[b.kind];
        if (!type) continue;
        const end = toMin(b.end);
        if (minutes < end + 5 || minutes > end + 90) continue;
        const key = `pushsent:${user.id}:after-${type}:${date}`;
        if (await db().get(key) || await getSessionLog(user.id, type, date)) continue;
        await db().set(key, true);
        const title = b.label || (type === "gym" ? "Gym with Spencer" : type === "lesson" ? "your lesson" : "team practice");
        results.push(`${user.name}:after-${type}:${await send(user.id, { title: "How'd it go?", body: `20 seconds: tap what you worked on at ${title} and add any videos.`, url: `/w/${type}/${date}`, tag: `after-${type}-${date}` })}`);
      }
    }
  }
  return results;
}
