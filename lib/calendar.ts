// Her training calendar as an iCalendar feed her iPhone subscribes to (read-only; updates on its own).
import { getUser } from "./auth";
import { getProfile } from "./data";
import { addDays, mondayOf } from "./dates";
import { db } from "./db";
import { getExercise } from "./exercises";
import { getSchedule, getSessions } from "./practice-data";
import { localNow } from "./push";
import { blocksOn, LOCATION_LABEL, sessionTitle } from "./schedule";
import { getSpencer, weekSlots } from "./spencer-data";

const tokenKey = (uid: string) => `cal-token:${uid}`;
export async function calendarToken(athleteId: string) {
  let t = await db().get<string>(tokenKey(athleteId));
  if (!t) {
    t = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    await db().set(tokenKey(athleteId), t);
    await db().set(`cal:${t}`, athleteId);
  }
  return t;
}
export const athleteForCalendar = (token: string) => (/^[a-f0-9]{32}$/.test(token) ? db().get<string>(`cal:${token}`) : null);

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fold = (line: string) => { const out: string[] = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = " " + s.slice(74); } out.push(s); return out.join("\r\n"); };
const dt = (date: string, time: string) => `${date.replace(/-/g, "")}T${time.replace(":", "")}00`;
const addMin = (time: string, m: number) => { const t = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + m; return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };

type Ev = { uid: string; title: string; date: string; start?: string; end?: string; desc?: string; url?: string; location?: string };

export async function buildCalendar(athleteId: string, origin: string) {
  const user = await getUser(athleteId);
  const tz = (await db().get<{ tz?: string }>(`push:${athleteId}`))?.tz || "America/Chicago"; // her phone's zone once notifications are on
  const today = localNow(tz).date;
  const from = addDays(mondayOf(today), -14), to = addDays(mondayOf(today), 42);
  const events: Ev[] = [];

  // her schedule: gym with Spencer, team practice, lessons (school/work stay off her calendar)
  const sched = await getSchedule(athleteId);
  for (let d = from; d < to; d = addDays(d, 1)) {
    for (const b of blocksOn(sched, d).blocks) {
      if (!["trainer", "team", "lesson"].includes(b.kind)) continue;
      const title = b.label || (b.kind === "trainer" ? "Gym with Spencer" : b.kind === "team" ? "Team practice" : "Lesson");
      events.push({ uid: `blk-${b.kind}-${d}-${b.start}`, title, date: d, start: b.start, end: b.end, url: `${origin}/w/${b.kind === "trainer" ? "gym" : b.kind}/${d}` });
    }
  }
  // practices with Dad
  for (let m = mondayOf(from); m < to; m = addDays(m, 7)) {
    for (const s of await getSessions(athleteId, m)) {
      if (s.status === "skipped") continue;
      const drills = s.plan?.exercises.map((e) => getExercise(e.exerciseId)?.name).filter(Boolean).join(", ");
      events.push({ uid: `prac-${s.id}`, title: `Practice with Dad · ${sessionTitle(s)}${s.status === "done" ? " ✓" : ""}`, date: s.date, start: s.start, end: addMin(s.start, s.minutes),
        location: LOCATION_LABEL[s.location], desc: [drills && `Drills: ${drills}`, s.notes].filter(Boolean).join("\n"), url: `${origin}/w/practice/${s.date}.${s.id}` });
    }
  }
  // Spencer's home sessions (all-day: she picks the time)
  const sp = await getSpencer(athleteId);
  if (sp) {
    for (let m = mondayOf(from); m < to; m = addDays(m, 7)) {
      for (const sl of await weekSlots(athleteId, sp, m, today)) {
        events.push({ uid: `sp-${sp.blockId}-${sl.key}`, title: `Spencer home · Wk ${sl.week} Day ${sl.day} (${sl.lower ? "Lower" : "Upper"})${sl.done ? " ✓" : ""}`, date: sl.date,
          desc: `${sl.title}. Open the app to start it — demos for every exercise.`, url: `${origin}/w/sp/${sl.key}` });
      }
    }
  }
  // her events (tournaments, lessons, showcases)
  const prof = await getProfile(athleteId);
  if (prof?.kind === "athlete") for (const e of prof.events) if (e.date >= from && e.date < to) events.push({ uid: `evt-${e.date}-${e.name}`, title: e.name, date: e.date });

  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Family Trainer//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(`${user?.name ?? "Training"} · Training`)}`, `X-WR-TIMEZONE:${tz}`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${esc(e.uid.replace(/\s+/g, "_"))}@familytrainer`, `DTSTAMP:${stamp}`);
    if (e.start && e.end) lines.push(`DTSTART;TZID=${tz}:${dt(e.date, e.start)}`, `DTEND;TZID=${tz}:${dt(e.date, e.end)}`);
    else lines.push(`DTSTART;VALUE=DATE:${e.date.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${addDays(e.date, 1).replace(/-/g, "")}`, "TRANSP:TRANSPARENT");
    lines.push(`SUMMARY:${esc(e.title)}`);
    if (e.desc) lines.push(`DESCRIPTION:${esc(e.desc)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
