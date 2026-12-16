// Weekly schedules (school, work, trainer) and practice-slot suggestions. Pure — safe on client and server.
import type { Routine } from "./schemas";

export type BlockKind = "school" | "work" | "trainer" | "team" | "lesson" | "busy";
export const BLOCK_KINDS: BlockKind[] = ["school", "work", "trainer", "team", "lesson", "busy"];
export const BLOCK_LABEL: Record<BlockKind, string> = {
  school: "School", work: "Work", trainer: "Trainer (gym)", team: "Team practice", lesson: "Lesson", busy: "Busy",
};
export type Block = { start: string; end: string; kind: BlockKind; label?: string };

/** usual[0..6] = Sun..Sat. overrides[date] replaces that day entirely ([] = a free day). */
export type ScheduleRecord = { usual: Block[][]; overrides: Record<string, Block[]>; updatedAt: string };
export const emptySchedule = (): ScheduleRecord => ({ usual: Array.from({ length: 7 }, () => []), overrides: {}, updatedAt: "" });

export const DOW = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const isTime = (s: unknown): s is string => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** "17:30" → "5:30p" */
export function fmtTime(t: string) {
  const m = toMin(t); const h = Math.floor(m / 60); const mm = m % 60;
  return `${h % 12 || 12}${mm ? `:${String(mm).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"}`;
}
export const fmtRange = (b: { start: string; end: string }) => `${fmtTime(b.start)}–${fmtTime(b.end)}`;

export function cleanBlocks(list: unknown): Block[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((b) => b as Partial<Block>)
    .filter((b) => isTime(b.start) && isTime(b.end) && toMin(b.end!) > toMin(b.start!) && BLOCK_KINDS.includes(b.kind as BlockKind))
    .map((b) => ({ start: b.start!, end: b.end!, kind: b.kind as BlockKind, ...(b.label ? { label: String(b.label).slice(0, 40) } : {}) }))
    .sort((a, b) => toMin(a.start) - toMin(b.start))
    .slice(0, 8);
}

export function blocksOn(rec: ScheduleRecord | null, date: string): { blocks: Block[]; changed: boolean } {
  if (!rec) return { blocks: [], changed: false };
  if (rec.overrides[date]) return { blocks: rec.overrides[date], changed: true };
  return { blocks: rec.usual[DOW(date)] ?? [], changed: false };
}

/** Rough sunset (minutes after midnight, local clock incl. DST) for the mid-US by month. Good enough to say "light" or "dark". */
const SUNSET = [17 * 60 + 5, 17 * 60 + 40, 19 * 60 + 10, 19 * 60 + 45, 20 * 60 + 15, 20 * 60 + 35, 20 * 60 + 30, 20 * 60, 19 * 60 + 15, 18 * 60 + 30, 16 * 60 + 55, 16 * 60 + 40];
export const sunsetMin = (date: string) => SUNSET[Number(date.slice(5, 7)) - 1];

/** Free windows inside [from, to] after removing everyone's blocks (+ a travel buffer after each). */
export function freeWindows(days: Block[][], from: string, to: string, bufferMin = 30): { start: number; end: number }[] {
  let free = [{ start: toMin(from), end: toMin(to) }];
  for (const b of days.flat()) {
    const s = toMin(b.start) - (b.kind === "school" ? 0 : 15);
    const e = toMin(b.end) + bufferMin;
    free = free.flatMap((w) => (e <= w.start || s >= w.end ? [w] : [
      ...(s > w.start ? [{ start: w.start, end: s }] : []),
      ...(e < w.end ? [{ start: e, end: w.end }] : []),
    ]));
  }
  return free.filter((w) => w.end > w.start);
}

// ---------------- Practice with Dad ----------------

export type Location = "home" | "cage" | "field" | "gym";
export const LOCATIONS: Location[] = ["home", "cage", "field", "gym"];
export const LOCATION_LABEL: Record<Location, string> = { home: "Home net / garage", cage: "Indoor cage", field: "Field", gym: "Gym floor" };
export const LOCATION_SHORT: Record<Location, string> = { home: "Home net", cage: "Cage", field: "Field", gym: "Gym" };
export const FOCUSES = ["Hitting", "Fielding", "Throwing / long toss", "Base running", "Footwork / agility"] as const;

export type PracticeSettings = {
  perWeek: number;
  minutes: number;
  locations: Location[];
  weekday: [string, string]; // window to look in on school days
  weekend: [string, string];
};
export const DEFAULT_PRACTICE: PracticeSettings = { perWeek: 2, minutes: 60, locations: ["home", "cage", "field", "gym"], weekday: ["15:30", "20:30"], weekend: ["09:00", "19:00"] };

export type Session = {
  id: string;
  date: string;
  start: string;
  minutes: number;
  location: Location;
  focus: string[];
  plan: Routine | null; // the drill plan (built by Dad, or drafted by the coach)
  planBy: "dad" | "coach" | null;
  notes: string;
  status: "planned" | "done" | "skipped";
  recap?: Recap;
  workoutId?: string; // the logged workout, once she's done it
  createdBy?: string; // who added it (Dad, or Maicie for her own)
  templateId?: string; // made from a saved session
  occ?: string; // for a repeating saved session: the date this occurrence was generated for
};

/** A saved practice (e.g. "Tee work"): drills and details to reuse, optionally repeating every week on set days. */
export type PracticeTemplate = {
  id: string;
  name: string;
  minutes: number;
  location: Location;
  focus: string[];
  exercises: Routine["exercises"];
  notes: string;
  repeat: { days: number[]; start: string; from: string } | null; // weekdays 0=Sun; starts on/after `from`
  skip: string[]; // occurrences removed or moved away, so they aren't made again
  createdBy: string;
  updatedAt: string;
};
export const repeatText = (r: PracticeTemplate["repeat"]) =>
  r && r.days.length ? `Every ${[...r.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAY_SHORT[d]).join(", ")} · ${fmtTime(r.start)}` : "Not repeating";
/** After a session: how it felt and what clicked (Maicie), plus one note from Dad. */
export type Recap = { rating: number | null; clicked: string[]; note: string; dadNote: string; at: string };
export const RECAP_TAGS = ["Timing", "Barrel on the ball", "Staying through it", "Footwork", "First step", "Glove work", "Arm felt good", "Confidence"];

export type Suggestion = { date: string; start: string; end: string; location: Location; score: number; reasons: string[] };

/** Rank open slots for the week. Avoids the trainer gym day, spaces sessions out, and prefers daylight for field work. */
export function suggestSlots(input: {
  dates: string[]; today: string; settings: PracticeSettings;
  athlete: (d: string) => Block[]; parent: (d: string) => Block[];
  homeWorkout: (d: string) => string | null; picked: Session[];
}): Suggestion[] {
  const { settings: st } = input;
  const out: Suggestion[] = [];
  const gymDays = input.dates.filter((d) => input.athlete(d).some((b) => b.kind === "trainer"));
  for (const date of input.dates) {
    if (date < input.today || input.picked.some((s) => s.date === date)) continue;
    const weekend = [0, 6].includes(DOW(date));
    const [from, to] = weekend ? st.weekend : st.weekday;
    const wins = freeWindows([input.athlete(date), input.parent(date)], from, to).filter((w) => w.end - w.start >= st.minutes);
    if (!wins.length) continue;
    const sunset = sunsetMin(date);
    // One slot per day: prefer one that finishes in daylight when the field is an option, else the earliest.
    const light = wins.find((w) => w.start + st.minutes <= sunset - 10);
    const w = st.locations.includes("field") && light ? light : wins[0];
    const start = w.start; const end = start + st.minutes;
    let score = 0; const reasons: string[] = [];
    const inLight = end <= sunset - 10;
    const location: Location = inLight && st.locations.includes("field") ? "field" : st.locations.includes("cage") && !weekend ? "cage" : st.locations.includes("home") ? "home" : st.locations[0] ?? "home";
    if (gymDays.includes(date)) { score -= 4; reasons.push("Gym day with her trainer"); }
    const prev = addDay(date, -1);
    if (gymDays.includes(prev)) { score -= 1; reasons.push("Day after the gym"); }
    const hw = input.homeWorkout(date);
    if (hw) { score -= 1; reasons.push(`Also her home workout (${hw})`); }
    if (input.picked.some((s) => Math.abs(dayDiff(s.date, date)) === 1)) { score -= 2; reasons.push("Back-to-back with another session"); }
    if (inLight && st.locations.includes("field")) { score += 2; reasons.push("Daylight for field work"); }
    if (weekend) { score += 1; reasons.push("Weekend — no rush"); }
    if (w.end - w.start >= st.minutes + 45) score += 1;
    if (!reasons.length) reasons.push("Both free");
    out.push({ date, start: fromMin(start), end: fromMin(end), location, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score || a.date.localeCompare(b.date));
}
const addDay = (d: string, n: number) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

export const sessionTitle = (s: Pick<Session, "focus" | "plan">) => s.plan?.name || (s.focus.length ? s.focus.join(" + ") : "Practice");
