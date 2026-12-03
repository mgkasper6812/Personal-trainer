import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { db } from "./db";
import { EXERCISE_BY_ID, libraryForPrompt } from "./exercises";
import { ExerciseGuide, FoodEstimate, PracticePlanWire, RadarRead, ClipReviewRead, ReelDraftRead, Program, ProgramWire, ShiftRead, TrainerSheet, ProteinEstimate, RecipeBatch, ScreenshotWorkout, programFromWire } from "./schemas";
import { GUIDE_SYSTEM, RECIPE_SYSTEM, coachSystem, programRequest, recipeRequest } from "./prompts";
import * as mock from "./mock";
import type { HealthBio, Profile, Role } from "./types";
import type { Routine } from "./schemas";

export const MODEL = process.env.COACH_MODEL ?? "claude-opus-5-5";
// Small, frequent jobs (logging) use the fast model.
export const FAST_MODEL = process.env.COACH_FAST_MODEL ?? "claude-haiku-5-5";

export class CoachError extends Error {}

type Effort = "low" | "medium" | "high";
type Msg = Anthropic.Beta.BetaMessageParam;

let _client: Anthropic | undefined;
export const client = () => (_client ??= new Anthropic());

export const mockMode = () =>
  process.env.NODE_ENV !== "production" && (process.env.COACH_MOCK === "1" || !process.env.ANTHROPIC_API_KEY);

// Per-million-token prices (USD) used for the in-app cost meter.
const PRICES: Record<string, { in: number; out: number; cacheRead: number }> = {
  "claude-opus-5-5": { in: 4, out: 20, cacheRead: 0.2 },
  "claude-opus-5": { in: 5, out: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { in: 5, out: 25, cacheRead: 0.5 },
  "claude-sonnet-5-5": { in: 2, out: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, cacheRead: 0.01 },
};

export async function recordUsage(model: string, u: Anthropic.Beta.BetaUsage) {
  const p = PRICES[model] ?? PRICES["claude-opus-5-5"];
  const write = u.cache_creation_input_tokens ?? 0;
  const read = u.cache_read_input_tokens ?? 0;
  const micros =
    (u.input_tokens * p.in + write * p.in * 1.25 + read * p.cacheRead + u.output_tokens * p.out); // = USD * 1e6 / 1e6 tokens
  const month = new Date().toISOString().slice(0, 7);
  await Promise.all([
    db().incrby(`usage:${month}:micros`, micros),
    db().incrby(`usage:${month}:calls`, 1),
    db().incrby(`usage:${month}:in`, u.input_tokens + write + read),
    db().incrby(`usage:${month}:out`, u.output_tokens),
  ]);
}

export async function usageThisMonth() {
  const month = new Date().toISOString().slice(0, 7);
  const [micros, calls, tin, tout] = await Promise.all(
    ["micros", "calls", "in", "out"].map((k) => db().get<number>(`usage:${month}:${k}`)),
  );
  return { month, usd: (micros ?? 0) / 1e6, calls: calls ?? 0, inputTokens: tin ?? 0, outputTokens: tout ?? 0 };
}

/** One structured call to Claude. Returns the parsed object and the raw content (for append-only replay). */
export async function ask<S extends z.ZodType>(
  schema: S,
  opts: { system: string; messages: Msg[]; effort: Effort; maxTokens?: number; model?: string },
): Promise<{ data: z.infer<S>; content: Anthropic.Beta.BetaContentBlockParam[] }> {
  let res;
  try {
    // Streamed so long answers (like a full program) don't hit the SDK's non-streaming limit.
    const model = opts.model ?? MODEL;
    // Server-side refusal fallback is offered for the main model; the fast model has none.
    const fallback = model === FAST_MODEL ? {} : { betas: ["server-side-fallback-2026-07-01"] as Anthropic.Beta.AnthropicBeta[], fallbacks: "default" as const };
    res = await client().beta.messages.stream({
      model,
      max_tokens: opts.maxTokens ?? 16000,
      system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
      messages: opts.messages,
      output_config: { effort: opts.effort, format: betaZodOutputFormat(schema) },
      // If a safety classifier declines, retry server-side on Anthropic's recommended fallback model.
      ...fallback,
    }).finalMessage();
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) throw new CoachError("The coach is busy right now. Try again in a minute.");
    if (e instanceof Anthropic.AuthenticationError) throw new CoachError("The Claude API key is missing or invalid.");
    if (e instanceof Anthropic.APIConnectionError) throw new CoachError("Couldn't reach the coach. Check your connection.");
    if (e instanceof Anthropic.APIError) {
      console.error("Claude API error", e.status, e.message);
      throw new CoachError(`Coach error (${e.status}): ${String(e.message).slice(0, 220)}`);
    }
    if (e instanceof Anthropic.AnthropicError) throw new CoachError(`Coach error: ${e.message}`);
    throw e;
  }
  await recordUsage(res.model, res.usage);
  if (res.stop_reason === "refusal") throw new CoachError("The coach couldn't answer that. Try rephrasing.");
  if (res.stop_reason === "max_tokens") throw new CoachError("The coach's answer was cut off. Try again.");
  if (!res.parsed_output) throw new CoachError("The coach's answer didn't come through right. Try again.");
  // Keep blocks as returned (thinking included) but drop SDK-only parse fields before replaying.
  const content = res.content.map((b) =>
    b.type === "text" ? ({ type: "text", text: b.text } as const) : (b as Anthropic.Beta.BetaContentBlockParam),
  );
  return { data: res.parsed_output as z.infer<S>, content };
}

// ---------------- Program ----------------

/** Ask the coach for a program, then keep only valid exercises and a full 7-day schedule. */
export async function generateProgram(role: Role, name: string, profile: Profile, startDate: string, bio: HealthBio | null = null): Promise<Program> {
  const raw = mockMode()
    ? mock.program(role)
    : programFromWire((
        await ask(ProgramWire, {
          system: coachSystem(role),
          messages: [{ role: "user", content: programRequest(role, name, profile, startDate, bio) }],
          effort: "high",
          maxTokens: 32000,
        })
      ).data);
  return cleanProgram(raw);
}

export function cleanProgram(p: Program): Program {
  const routines = p.routines
    .map((r) => ({ ...r, exercises: r.exercises.filter((e) => EXERCISE_BY_ID.has(e.exerciseId)) }))
    .filter((r) => r.exercises.length);
  const keys = new Set(routines.map((r) => r.key));
  const schedule = Array.from({ length: 7 }, (_, d) => {
    const s = p.schedule.find((x) => x.dayOfWeek === d);
    return { dayOfWeek: d, routineKey: s?.routineKey && keys.has(s.routineKey) ? s.routineKey : null, note: s?.note ?? null };
  });
  return { ...p, routines, schedule };
}

// ---------------- Recipes ----------------

export async function generateRecipes(input: {
  count: number; bio: HealthBio | null; profile: Profile | null; existing: string[]; liked: string[]; disliked: string[];
}): Promise<RecipeBatch["recipes"]> {
  if (mockMode()) return mock.recipes(input.existing);
  const { data } = await ask(RecipeBatch, {
    system: RECIPE_SYSTEM,
    messages: [{ role: "user", content: recipeRequest(input.count, input.bio, input.profile, input.existing, input.liked, input.disliked) }],
    effort: "medium",
    maxTokens: 32000,
  });
  const seen = new Set(input.existing.map((t) => t.toLowerCase()));
  return data.recipes.filter((r) => !seen.has(r.title.toLowerCase()));
}

// ---------------- Protein from plain words ----------------

const PROTEIN_SYSTEM = `Estimate grams of protein in foods someone describes in plain words (US portions).
Split the description into separate items. Use known label values for brand-name products (e.g. Fairlife, Premier, Chobani)
and standard USDA values otherwise. If an amount isn't given, assume one typical serving and set assumed to true.
Round to whole grams. Ignore anything that isn't food or drink. Return no items if nothing edible is described.`;

export async function estimateProtein(text: string) {
  if (mockMode()) return mock.protein(text);
  const { data } = await ask(ProteinEstimate, {
    system: PROTEIN_SYSTEM,
    messages: [{ role: "user", content: text }],
    effort: "low",
    maxTokens: 2000,
    model: FAST_MODEL,
  });
  return data.items.filter((i) => i.grams >= 0 && i.grams <= 300).slice(0, 15);
}

// ---------------- Exercise guides (written once, cached) ----------------

export async function writeExerciseGuide(e: { name: string; kind: string; equipment: string[]; cue: string }): Promise<ExerciseGuide> {
  if (mockMode()) return mock.guide(e.name);
  const { data } = await ask(ExerciseGuide, {
    system: GUIDE_SYSTEM,
    messages: [{ role: "user", content: `Exercise: ${e.name} (${e.kind}; equipment: ${e.equipment.join(", ")}). Our one-line cue: "${e.cue}".` }],
    effort: "low",
    maxTokens: 4000,
  });
  return data;
}

// ---------------- Workout screenshots (Apple Fitness, Strava…) ----------------

export async function readWorkoutScreenshot(mediaType: "image/jpeg" | "image/png" | "image/webp", base64: string, today: string): Promise<ScreenshotWorkout> {
  if (mockMode()) return mock.screenshot(today);
  const { data } = await ask(ScreenshotWorkout, {
    system: `Read workout summary screenshots from fitness apps (Apple Fitness/Activity, Apple Health, Strava, Garmin). Copy numbers exactly
as shown; convert km to miles and kJ to kcal. Use 0 or '' for anything not visible — never guess. Today is ${today}; resolve relative dates
like "Today" or "Yesterday" against it.`,
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
      { type: "text", text: "Extract the workout from this screenshot." },
    ] }],
    effort: "low",
    maxTokens: 3000,
    model: FAST_MODEL,
  });
  return data;
}

// ---------------- Food from words or photos ----------------

const FOOD_SYSTEM = `Estimate nutrition (calories, protein, carbs, fiber, fat) for food a person describes or photographs (US portions).
- Words or a plate photo: kind "meal". Split into separate items; estimate portions from the description or the photo (plate size, utensils,
  packaging). Use known label values for brand-name products and standard USDA values otherwise. If an amount isn't given or you're judging
  from a photo, set assumed to true.
- A Nutrition Facts label: kind "label". Copy the per-serving numbers exactly as printed into ONE item labeled with the product name if visible,
  and copy the serving size into servingSize.
- Nothing edible: kind "none" with no items. Round to whole numbers.`;

type Img = { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string };
export async function estimateFood(input: { text?: string; images?: Img[] }): Promise<FoodEstimate> {
  const images = input.images ?? [];
  if (mockMode()) return mock.food(input.text ?? "", images.length > 0);
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  images.forEach((img, i) => {
    if (images.length > 1) content.push({ type: "text", text: `Photo ${i + 1}:` });
    content.push({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } });
  });
  const multi = images.length > 1
    ? " These photos are all from one meal: they may show the same food from different angles, separate dishes, or a dish plus its nutrition label. List each distinct food once — never count the same food twice. If a label matches a pictured food, use the label's numbers for it."
    : "";
  content.push({ type: "text", text: (input.text?.trim() ? input.text.trim() : images.length ? "Estimate the nutrition of what's shown." : "") + multi });
  const { data } = await ask(FoodEstimate, { system: FOOD_SYSTEM, messages: [{ role: "user", content }], effort: "low", maxTokens: 3000, model: FAST_MODEL });
  return { ...data, items: data.items.filter((i) => i.calories >= 0 && i.calories <= 3000).slice(0, 15) };
}

// ---------------- Schedules, trainer sheet, practice plans ----------------

type ImgIn = { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string };
const imgBlocks = (images: ImgIn[]) => images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.mediaType, data: i.data } }));

/** Read work shifts from schedule screenshots (scheduling apps, texts, a photo of a posted schedule). */
export async function readShifts(images: ImgIn[], weekStart: string): Promise<ShiftRead> {
  if (mockMode()) return mock.shifts(weekStart);
  return (await ask(ShiftRead, {
    system: "You read work schedules from screenshots. Return only shifts for the person whose schedule this is (if several people are listed and it is unclear, return found=false). Use 24-hour times.",
    messages: [{ role: "user", content: [...imgBlocks(images), { type: "text", text: `The week starts Monday ${weekStart}. When the screenshot shows weekdays without full dates, use dates in that week. List every shift.` }] }],
    effort: "low", model: FAST_MODEL, maxTokens: 4000,
  })).data;
}

/** Turn the trainer's sheet (CSV text, pasted text, or screenshots) into structured workouts. */
export async function readTrainerSheet(input: { text?: string; images?: ImgIn[] }): Promise<TrainerSheet> {
  if (mockMode()) return mock.trainerSheet();
  const lib = libraryForPrompt("athlete");
  const content = [
    ...imgBlocks(input.images ?? []),
    { type: "text" as const, text: `This is a high school softball player's at-home program written by her strength trainer.
Transcribe it faithfully into workouts — do NOT add, remove or change exercises, sets, reps or loads. Keep his exercise names.
If an exercise is clearly the same as one in this library, put its id in libraryId; otherwise leave libraryId ''.
If the sheet has several weeks, use the CURRENT/most recent week only and mention the progression in notes.

Library (id | name | kind | equipment):
${lib}

${input.text ? `Sheet contents:\n${input.text.slice(0, 40000)}` : "The sheet is in the image(s)."}` },
  ];
  return (await ask(TrainerSheet, {
    system: "You transcribe a coach's written training program into structured data, exactly as written.",
    messages: [{ role: "user", content }], effort: "medium", maxTokens: 16000,
  })).data;
}

/** Draft a drill plan for one practice session with Dad. */
export async function draftPracticePlan(input: { profile: Profile | null; minutes: number; location: string; equipment: string; focus: string[];
  week: string[]; recentThrowing: string[]; drills: string }): Promise<Routine> {
  if (mockMode()) return mock.practicePlan(input.focus, input.minutes);
  const { data } = await ask(PracticePlanWire, {
    system: coachSystem("athlete"),
    messages: [{ role: "user", content: `Plan one ${input.minutes}-minute skill session that her dad runs with her.
Location: ${input.location} (equipment there: ${input.equipment}). Focus: ${input.focus.join(", ") || "your call — balance hitting, fielding and throwing for the week"}.
Her week: ${input.week.join("; ")}.
Recent throwing: ${input.recentThrowing.join("; ") || "none logged"}.
They have a Pocket Radar (Smart Coach) for exit velo and throw velo — include at least one measured hitting or throwing drill when it fits.
Rules: start with a dynamic warm-up and band arm care before any throwing; build throwing gradually (catch play before long toss);
long toss only where there's room (field or big cage); if her profile's arm.throwing is "ramping", keep throws easy-to-moderate with modest volume and skip max-velo throw tests; keep swing counts honest (quality over volume); reinforce her hitting cues,
never change mechanics. Fit the time including short breaks. Use ONLY these drill ids (id | name | kind):
${input.drills}

Profile: ${JSON.stringify(input.profile)}` }],
    effort: "medium", maxTokens: 8000,
  });
  return {
    key: "practice", name: data.name, purpose: data.purpose, estMinutes: data.estMinutes,
    exercises: programFromWire({ title: "", summary: "", blockWeeks: 1, emphasis: [], weeks: [], routines: [{ key: "p", name: "", purpose: "", estMinutes: 0, exercises: data.exercises }],
      schedule: [], dailyHabits: [], nutrition: null, fueling: "", rules: [] }).routines[0].exercises.filter((e) => EXERCISE_BY_ID.has(e.exerciseId)),
  };
}

/** Read speeds from a Pocket Radar app screenshot. */
export async function readRadar(images: ImgIn[]): Promise<{ found: boolean; readings: number[] }> {
  if (mockMode()) return { found: true, readings: [58.4, 61.2, 60.1, 63.5, 62.0, 59.8] };
  return (await ask(RadarRead, {
    system: "You read speed readings from Pocket Radar (Smart Coach Radar) app screenshots: session lists, history screens or video overlays. Report each listed speed in mph exactly as shown.",
    messages: [{ role: "user", content: [...imgBlocks(images), { type: "text", text: "List every speed reading shown." }] }],
    effort: "low", model: FAST_MODEL, maxTokens: 3000,
  })).data;
}

/** Describe what a few frames of a practice clip show. Observations only — swing and throwing changes belong to her coaches. */
export type ReelClipIn = { n: number; title: string; kind: string; duration: number; mark: number | null; number: string; detail: string; note: string; frameTimes: number[]; images: ImgIn[] };
/** First cut of a short vertical highlight video for X and recruiting emails. */
export async function draftReel(clips: ReelClipIn[], profile: string) {
  if (mockMode()) return mock.reelDraft(clips);
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const c of clips) {
    content.push({ type: "text", text: `Clip ${c.n}: ${c.title} (${c.kind}), ${c.duration.toFixed(1)} s long.` +
      (c.mark != null ? ` Marked moment (contact/release) at ${c.mark.toFixed(2)} s.` : "") +
      (c.number ? ` Measured: ${c.number}.` : "") + (c.detail ? ` Set: ${c.detail}.` : "") + (c.note ? ` Note: ${c.note}.` : "") +
      (c.frameTimes.length ? ` Frames below at ${c.frameTimes.map((t) => `${t.toFixed(1)} s`).join(", ")}.` : "") });
    content.push(...imgBlocks(c.images));
  }
  content.push({ type: "text", text: `Athlete: ${profile || "high school softball player"}. Cut the video.` });
  return (await ask(ReelDraftRead, {
    system: "You cut a short vertical video (20–40 seconds total) from a high school softball player's practice and workout clips. It goes on X and in emails to college coaches. " +
      "For each clip worth showing, pick the 2–5 seconds that show the rep: build-up, the moment, the finish. Center swings and throws on the marked moment when there is one. Skip dead time, walking, setup. Drop a clip only if nothing usable shows. " +
      "Order: a strong rep first, then mix skills and workouts, best rep last. Labels and caption use only facts given; never invent a number, weight or team. Plain words, no em dashes.",
    messages: [{ role: "user", content }],
    effort: "low", maxTokens: 3000,
  })).data;
}

export async function reviewClip(images: ImgIn[], ctx: { drill: string; kind: string; note: string; value: string }): Promise<{ usable: boolean; observations: string[]; checkWith: string }> {
  if (mockMode()) return mock.clipReview(ctx.kind);
  return (await ask(ClipReviewRead, {
    system: "You look at still frames from a high school softball player's practice video (in time order) and describe what you can see, for her and her dad. " +
      "Describe, don't fix: neutral observations of positions, balance, timing and where things happen (e.g. where contact looks to be relative to the front foot, head position at contact, finish balance, glove-side direction on a throw, the line of a crow hop). " +
      "Never prescribe mechanics changes or new cues — her hitting coach and trainer own technique. Be honest about what a few still frames can't show (speed, exact contact). " +
      "Plain words, short sentences. No praise filler.",
    messages: [{ role: "user", content: [...imgBlocks(images), { type: "text", text: `Drill: ${ctx.drill}. Type: ${ctx.kind}.${ctx.value ? ` Measured: ${ctx.value}.` : ""}${ctx.note ? ` Their note: ${ctx.note}.` : ""} Frames are in order.` }] }],
    effort: "medium", maxTokens: 4000,
  })).data;
}
