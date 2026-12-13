// Setup happens in chat with Claude: answers become a setup code that a parent pastes into the app.
// Base64 so phone keyboards can't curl the quotes. Pure — safe on client and server.
import type { AdultProfile, AthleteProfile, Profile } from "./types";
import type { MetricKey } from "./numbers";
import type { Block } from "./schedule";

export const ADULT_DEFAULT: AdultProfile = {
  kind: "adult", goals: ["Lose weight", "Improve blood sugar"], pace: "steady", sex: "male", age: 45, heightIn: 70, weightLb: 230,
  targetWeightLb: null, glucoseStatus: "not_sure", a1c: null, meds: [], conditions: [], toughestTime: "Late-night TV", tvTime: "20:00",
  snacks: [], snackFrequency: "most", eveningSwaps: [], kitchenCloses: "20:30", trackingStyle: "evenings", dinners: ["Home-cooked"],
  daysPerWeek: 4, minutes: 30, busyDays: [], cardioDay: null, equipment: ["Dumbbells"], experience: "returning", limitations: [], avoid: "", devices: ["Apple Watch"],
  tone: "direct", proactive: "important", notes: "",
};
export const ATHLETE_DEFAULT: AthleteProfile = {
  kind: "athlete", position: "CF", secondary: [], bats: "R", throws: "R", slapper: false, gradYear: 2028,
  priorities: [], events: [], practiceDays: [], lessonDays: [], daysPerWeek: 4, minutes: 60, gear: [], liftingBackground: "team",
  comfortableLifts: [], supervised: false, numbers: {}, homeToFirstMethod: null, hittingFocus: [], hittingCues: "", pastInjuries: [],
  painNow: false, tone: "direct", proactive: "important", notes: "",
};
const OPTIONAL_ATHLETE = ["targetLevel", "recruiting", "seasons", "arm", "contacts"];

export type SetupPayload = {
  v: 1;
  for: "athlete" | "parent";
  profile: Partial<AthleteProfile> | Partial<AdultProfile>;
  goals?: Partial<Record<MetricKey, number>>;
  usualWeek?: Block[][]; // Sun..Sat
  tests?: { date: string; name: string; values: Partial<Record<MetricKey, number>>; note?: string }[]; // past test results, logged on their date
  buildProgram?: boolean;
  spencerPlan?: {
    order?: string[]; moves?: Record<string, string>; covered?: Record<string, { date: string | null; how: "gym" | "skip" }>; startDate?: string; // line Spencer's block up with real life
    days?: number[]; // weekdays Spencer set for her sessions (0 = Sun … 6 = Sat)
    resume?: { next: string; date: string; gym?: { key: string; date: string }; caughtUp?: boolean }; // "she's at Week 2 Day 2 on Monday": keeps what's logged, sets the rest in order from there
  };
  clearRoutines?: boolean; // remove the app-made routines (and old weekday trainer copies); her logged workouts stay
};

const PREFIX = "FTSETUP1.";
const b64 = {
  enc: (s: string) => (typeof Buffer !== "undefined" ? Buffer.from(s, "utf8").toString("base64") : btoa(String.fromCharCode(...new TextEncoder().encode(s)))),
  dec: (s: string) => (typeof Buffer !== "undefined" ? Buffer.from(s, "base64").toString("utf8") : new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)))),
};
export const encodeSetup = (p: SetupPayload) => PREFIX + b64.enc(JSON.stringify(p)).replace(/(.{76})/g, "$1\n");

export function decodeSetup(code: string): SetupPayload {
  const s = code.replace(/\s+/g, "");
  if (!s.startsWith(PREFIX)) throw new Error("That isn't a setup code — it should start with FTSETUP1.");
  let p: SetupPayload;
  try { p = JSON.parse(b64.dec(s.slice(PREFIX.length))); } catch { throw new Error("The setup code is incomplete — copy the whole block and try again."); }
  if (p?.v !== 1 || (p.for !== "athlete" && p.for !== "parent") || typeof p.profile !== "object") throw new Error("Unrecognized setup code.");
  return p;
}

/** Merge the code's answers over what's there now. Only known fields; nothing weight-related on an athlete profile. */
export function mergeProfile(existing: Profile | null, p: SetupPayload): Profile {
  const base: Profile = p.for === "athlete" ? ATHLETE_DEFAULT : ADULT_DEFAULT;
  const cur = existing && existing.kind === base.kind ? existing : base;
  const allowed = new Set([...Object.keys(base), ...(p.for === "athlete" ? OPTIONAL_ATHLETE : [])]);
  const out: Record<string, unknown> = { ...cur };
  for (const [k, v] of Object.entries(p.profile ?? {})) if (allowed.has(k) && k !== "kind" && v !== undefined) out[k] = v;
  out.kind = base.kind;
  if (base.kind === "athlete") delete out.weightLb;
  return out as Profile;
}

/** Current season phase for the coach and her card. */
export function seasonPhase(p: AthleteProfile | null, date: string) {
  const s = [...(p?.seasons ?? [])].sort((a, b) => a.start.localeCompare(b.start));
  const now = s.find((x) => x.start <= date && date <= x.end);
  const next = s.find((x) => x.start > date) ?? null;
  const days = (d: string) => Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${date}T12:00:00Z`)) / 86400000);
  return now ? { phase: now.name, inSeason: true, endsIn: days(now.end), next } : { phase: "Off-season", inSeason: false, endsIn: next ? days(next.start) : null, next };
}
