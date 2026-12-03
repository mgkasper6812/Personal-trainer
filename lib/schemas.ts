import { z } from "zod";

// What the AI coach returns when it builds a program (enforced with structured outputs).

const Target = z.object({
  exerciseId: z.string().describe("An id from the exercise library"),
  sets: z.number().describe("Working sets (not counting warm-ups)"),
  warmupSets: z.number(),
  repsMin: z.number().nullable(),
  repsMax: z.number().nullable(),
  seconds: z.number().nullable().describe("For timed exercises"),
  minutes: z.number().nullable().describe("For cardio"),
  count: z.number().nullable().describe("Swings or throws per set"),
  weightLb: z.number().nullable().describe("Suggested starting load in lb for weighted exercises (required for weight_reps); null for bodyweight/time/cardio"),
  targetRpe: z.number().nullable().describe("Target effort 1–10 (RPE) for working sets, e.g. 7 = about 3 reps left"),
  tempo: z.string().nullable().describe("Lifting tempo like '3-1-1' (down-pause-up) when it matters, else null"),
  restSec: z.number(),
  superset: z.string().nullable().describe("Same letter = superset (e.g. 'A'); null if none"),
  notes: z.string().nullable().describe("One short coaching note or cue"),
  radar: z.enum(["ev", "throw"]).nullable().optional().describe("Measured with the Pocket Radar: exit velo or throw velo"),
});

export const Program = z.object({
  title: z.string(),
  summary: z.string().describe("2–4 sentences: what this block is for and why, tied to their profile"),
  blockWeeks: z.number(),
  emphasis: z.array(z.object({ area: z.string(), percent: z.number() })),
  weeks: z.array(z.object({ week: z.number(), theme: z.string(), progression: z.string(), deload: z.boolean() })),
  routines: z.array(
    z.object({
      key: z.string().describe("short slug, e.g. 'strength-a'"),
      name: z.string(),
      purpose: z.string().describe("One line: why this session matters for their goals"),
      estMinutes: z.number(),
      exercises: z.array(Target),
    }),
  ),
  schedule: z
    .array(z.object({ dayOfWeek: z.number().describe("0=Sun … 6=Sat"), routineKey: z.string().nullable(), note: z.string().nullable() }))
    .describe("Exactly 7 entries; routineKey null on rest days"),
  dailyHabits: z.array(z.string()).describe("Short daily habits, e.g. post-dinner walk"),
  nutrition: z
    .object({
      calories: z.number(),
      proteinG: z.number(),
      carbApproach: z.string(),
      eveningPlan: z.object({
        beforeTv: z.array(z.string()).describe("Short actions before/at TV time, each under 12 words"),
        snackBudget: z.string().nullable().describe("e.g. '200–250 kcal, before 8:30'"),
        snackOptions: z.array(z.string()).describe("3–5 specific snack options, each under 10 words"),
        ifThen: z.array(z.object({ craving: z.string().describe("e.g. 'Chips'"), instead: z.string().describe("Short replacement, under 14 words") })),
        afterCutoff: z.string().nullable().describe("What to do if hungry after the kitchen closes"),
        note: z.string().nullable(),
      }),
    })
    .nullable()
    .describe("Adults only; null for athletes"),
  fueling: z.string().nullable().describe("Athletes only: performance fueling guidance; null for adults"),
  rules: z.array(z.string()),
});
export type Program = z.infer<typeof Program>;
export type Routine = Program["routines"][number];
export type RoutineExercise = Routine["exercises"][number];

export const AISLES = ["Produce", "Meat & Seafood", "Dairy & Eggs", "Bakery & Bread", "Pantry & Grains", "Canned & Jarred", "Spices & Oils", "Frozen", "Other"] as const;

export const RecipeBatch = z.object({
  recipes: z.array(
    z.object({
      title: z.string(),
      description: z.string().describe("One appetizing sentence"),
      timeMin: z.number().describe("Total minutes, prep + cook"),
      tags: z.array(z.string()).describe("2–4 tags, e.g. sheet-pan, slow cooker, grill, 30-min, tacos, kid-friendly"),
      ingredients: z.array(
        z.object({
          item: z.string().describe("Grocery item as you'd find it in the store, e.g. 'boneless skinless chicken thighs'"),
          qty: z.number().nullable(),
          unit: z.string().describe("US units: lb, oz, cup, tbsp, tsp, each, can, bunch… ('' if none)"),
          aisle: z.enum(AISLES),
          note: z.string().nullable().describe("prep note, e.g. 'diced'"),
        }),
      ),
      steps: z.array(z.string()).describe("Short numbered steps, 4–8"),
      nutrition: z.object({ calories: z.number(), proteinG: z.number(), carbsG: z.number(), fiberG: z.number(), fatG: z.number() })
        .describe("Estimated per serving of the main recipe (without family add-ons)"),
      plateTip: z.string().describe("How Mike builds his plate for blood sugar, e.g. 'half veg, 6 oz chicken, ½ cup rice max'"),
      familyTip: z.string().nullable().describe("Optional add-on for the rest of the family, e.g. 'warm tortillas and rice for the kids'"),
    }),
  ),
});
export type RecipeBatch = z.infer<typeof RecipeBatch>;

export const ProteinEstimate = z.object({
  items: z.array(z.object({
    label: z.string().describe("Short label with the amount, e.g. '2 large eggs' or 'Fairlife shake (11.5 oz)'"),
    grams: z.number().describe("Estimated grams of protein, whole number"),
    assumed: z.boolean().describe("True if you had to assume the portion size"),
  })),
});

export const ExerciseGuide = z.object({
  summary: z.string().describe("One sentence: what it trains and why it matters"),
  setup: z.array(z.string()).describe("2–4 setup points"),
  steps: z.array(z.string()).describe("3–6 numbered steps"),
  cues: z.array(z.string()).describe("3 short coaching cues"),
  mistakes: z.array(z.string()).describe("2–4 common mistakes and the fix"),
  easier: z.string().describe("An easier variation"),
  harder: z.string().describe("A harder variation"),
  breathing: z.string(),
  safety: z.string().nullable().describe("A safety note if relevant, else null"),
});
export type ExerciseGuide = z.infer<typeof ExerciseGuide>;

// ---- What the coach actually returns for a program.
// Strict structured output allows only a few nullable (union-typed) fields per request, so the wire format uses
// 0 / "" for "not applicable" and programFromWire() converts back to the nullable Program shape the app uses.
export const TargetWire = z.object({
  exerciseId: z.string().describe("An id from the exercise library"),
  sets: z.number().describe("Working sets (not counting warm-ups)"),
  warmupSets: z.number(),
  repsMin: z.number().describe("0 if not a reps exercise"),
  repsMax: z.number().describe("0 if not a reps exercise"),
  seconds: z.number().describe("For timed exercises; 0 otherwise"),
  minutes: z.number().describe("For cardio; 0 otherwise"),
  count: z.number().describe("Swings or throws per set; 0 otherwise"),
  weightLb: z.number().describe("Suggested starting load in lb (required for weight_reps; dumbbells per hand); 0 for bodyweight/time/cardio"),
  targetRpe: z.number().describe("Target effort 1–10 for working sets (e.g. 7 ≈ 3 reps left); 0 if not applicable"),
  tempo: z.string().describe("Tempo like '3-1-1' (down-pause-up) when control matters, else ''"),
  restSec: z.number(),
  superset: z.string().describe("Same letter = superset (e.g. 'A'); '' if none"),
  notes: z.string().describe("One concrete coaching cue, or ''"),
});
export const ProgramWire = z.object({
  title: z.string(),
  summary: z.string().describe("2–4 sentences: what this block is for and why, tied to their profile"),
  blockWeeks: z.number(),
  emphasis: z.array(z.object({ area: z.string(), percent: z.number() })),
  weeks: z.array(z.object({ week: z.number(), theme: z.string(), progression: z.string(), deload: z.boolean() })),
  routines: z.array(z.object({
    key: z.string().describe("short slug, e.g. 'strength-a'"),
    name: z.string(),
    purpose: z.string().describe("One line: why this session matters for their goals"),
    estMinutes: z.number(),
    exercises: z.array(TargetWire),
  })),
  schedule: z.array(z.object({ dayOfWeek: z.number().describe("0=Sun … 6=Sat"), routineKey: z.string().describe("'' on rest days"), note: z.string().describe("Short note or ''") }))
    .describe("Exactly 7 entries"),
  dailyHabits: z.array(z.string()).describe("Short daily habits, e.g. post-dinner walk"),
  nutrition: z.object({
    calories: z.number(), proteinG: z.number(), carbApproach: z.string(),
    eveningPlan: z.object({
      beforeTv: z.array(z.string()).describe("Short actions before/at TV time, each under 12 words"),
      snackBudget: z.string().describe("e.g. '200–250 kcal, before 8:30', or ''"),
      snackOptions: z.array(z.string()).describe("3–5 specific snack options, each under 10 words"),
      ifThen: z.array(z.object({ craving: z.string(), instead: z.string().describe("Short replacement, under 14 words") })),
      afterCutoff: z.string().describe("What to do if hungry after the kitchen closes, or ''"),
      note: z.string(),
    }),
  }).nullable().describe("Adults only; null for athletes"),
  fueling: z.string().describe("Athletes: performance fueling guidance; '' for adults"),
  rules: z.array(z.string()),
});
type ProgramWire = z.infer<typeof ProgramWire>;

const nz = (n: number) => (n ? n : null);
const ns = (s: string) => (s.trim() ? s.trim() : null);
export function programFromWire(w: ProgramWire): Program {
  return {
    ...w,
    routines: w.routines.map((r) => ({
      ...r,
      exercises: r.exercises.map((e) => ({
        ...e, repsMin: nz(e.repsMin), repsMax: nz(e.repsMax), seconds: nz(e.seconds), minutes: nz(e.minutes), count: nz(e.count),
        weightLb: nz(e.weightLb), targetRpe: nz(e.targetRpe), tempo: ns(e.tempo), superset: ns(e.superset), notes: ns(e.notes),
      })),
    })),
    schedule: w.schedule.map((s) => ({ dayOfWeek: s.dayOfWeek, routineKey: ns(s.routineKey), note: ns(s.note) })),
    nutrition: w.nutrition ? {
      ...w.nutrition,
      eveningPlan: { ...w.nutrition.eveningPlan, snackBudget: ns(w.nutrition.eveningPlan.snackBudget), afterCutoff: ns(w.nutrition.eveningPlan.afterCutoff), note: ns(w.nutrition.eveningPlan.note) },
    } : null,
    fueling: ns(w.fueling),
  };
}

// Workout numbers read from a fitness-app screenshot (0 / '' = not shown on the screenshot).
export const ScreenshotWorkout = z.object({
  found: z.boolean().describe("False if the image isn't a workout summary"),
  source: z.enum(["Apple Fitness", "Apple Health", "Strava", "Garmin", "Other"]),
  activity: z.string().describe("e.g. 'Outdoor Walk', 'Traditional Strength Training', 'Run', 'Indoor Cycle'"),
  date: z.string().describe("YYYY-MM-DD if visible, else ''"),
  startTime: z.string().describe("HH:MM 24h if visible, else ''"),
  durationMin: z.number(),
  distanceMi: z.number().describe("Miles (convert km); 0 if none"),
  activeCalories: z.number(),
  totalCalories: z.number(),
  avgHR: z.number(),
  maxHR: z.number(),
  elevationFt: z.number(),
  avgPace: z.string().describe("e.g. '14:32 /mi', else ''"),
  zoneMinutes: z.array(z.object({ zone: z.number(), minutes: z.number() })).describe("Heart-rate zone minutes if shown"),
});
export type ScreenshotWorkout = z.infer<typeof ScreenshotWorkout>;

// Food read from words, a plate photo, or a nutrition label (per item; for a label, per one serving).
export const FoodEstimate = z.object({
  kind: z.enum(["meal", "label", "none"]).describe("meal = food described or pictured; label = a Nutrition Facts panel; none = no food"),
  servingSize: z.string().describe("For a label: the serving size as printed (e.g. '2/3 cup (55g)'); else ''"),
  items: z.array(z.object({
    label: z.string().describe("Short name with amount, e.g. '2 large eggs', 'Grilled chicken (~6 oz)'"),
    calories: z.number(), proteinG: z.number(), carbsG: z.number(), fiberG: z.number(), fatG: z.number(),
    assumed: z.boolean().describe("True if the portion size was assumed or estimated from a photo"),
  })),
});
export type FoodEstimate = z.infer<typeof FoodEstimate>;

// The coach's morning report on yesterday.
export const DailyReview = z.object({
  grade: z.enum(["A", "B", "C", "D", "F"]).describe("A = nailed it, C = mixed, F = off the rails or nothing logged"),
  headline: z.string().describe("One blunt sentence verdict with a number, e.g. 'Protein short by 70 g and the evening got away from you.'"),
  wins: z.array(z.string()).describe("0–3 specific things that went well, with numbers"),
  misses: z.array(z.string()).describe("0–3 specific misses, stated plainly with numbers and why they matter"),
  todayFocus: z.array(z.string()).describe("1–3 concrete actions for today"),
  advice: z.array(z.string()).describe("1–3 practical coaching tips or suggestions tailored to what happened (how to fix the miss, swaps, timing, prep)"),
  replies: z.array(z.string()).describe("2–3 short things the user might tap to reply to you, e.g. 'Plan tonight's dinner', 'Why did I miss protein?'"),
  closer: z.string().describe("One short encouraging line"),
});
export type DailyReview = z.infer<typeof DailyReview>;

// A short proactive message from the coach (midday check-in, post-workout feedback).
export const CoachNote = z.object({
  message: z.string().describe("2–4 short sentences: what you see, one specific suggestion, and why"),
  replies: z.array(z.string()).describe("2–3 short replies the user might tap"),
});
export type CoachNote = z.infer<typeof CoachNote>;

// Work shifts read from a schedule screenshot.
export const ShiftRead = z.object({
  found: z.boolean().describe("False if the image isn't a work schedule"),
  shifts: z.array(z.object({
    date: z.string().describe("YYYY-MM-DD"),
    start: z.string().describe("HH:MM 24h"),
    end: z.string().describe("HH:MM 24h"),
    label: z.string().describe("Role or place if shown, else ''"),
  })),
});
export type ShiftRead = z.infer<typeof ShiftRead>;

// The trainer's at-home program, read from his sheet.
const WEEKDAY = z.enum(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", ""]);
export const TrainerSheet = z.object({
  title: z.string().describe("Short title for the plan, e.g. 'Winter home program'"),
  notes: z.string().describe("General instructions from the trainer (warm-up, progression, rest), or ''"),
  workouts: z.array(z.object({
    day: WEEKDAY.describe("The weekday this workout is assigned to, or '' if the sheet gives none"),
    name: z.string().describe("Workout name as the trainer wrote it, e.g. 'Lower Body' or 'Day 1'"),
    purpose: z.string().describe("One line on what this session trains"),
    estMinutes: z.number(),
    exercises: z.array(z.object({
      libraryId: z.string().describe("The library id ONLY if it is the same exercise; '' otherwise"),
      name: z.string().describe("Exercise name exactly as the trainer wrote it"),
      kind: z.enum(["weight_reps", "reps", "duration", "cardio", "swings", "sprint", "throws", "jump"]),
      equipment: z.array(z.string()),
      regions: z.array(z.enum(["shoulder", "elbow", "wrist", "back", "hip", "knee", "ankle", "neck"])).describe("Body areas it loads"),
      sets: z.number(),
      repsMin: z.number().describe("0 if not reps"),
      repsMax: z.number().describe("0 if not reps"),
      seconds: z.number().describe("0 if not timed"),
      minutes: z.number().describe("0 if not cardio"),
      weightLb: z.number().describe("0 if not given"),
      restSec: z.number().describe("Rest if given, else a sensible default"),
      superset: z.string().describe("Same letter for exercises he groups together (A1/A2 → 'A'); '' otherwise"),
      notes: z.string().describe("His notes for this exercise (tempo, cues, per-side), or ''"),
    })),
  })),
});
export type TrainerSheet = z.infer<typeof TrainerSheet>;

// A drill plan for one practice session with Dad.
export const PracticePlanWire = z.object({
  name: z.string().describe("Short session name, e.g. 'Hitting + Long Toss'"),
  purpose: z.string().describe("One line: what this session builds"),
  estMinutes: z.number(),
  exercises: z.array(TargetWire),
});

// Speeds read from a Pocket Radar app screenshot.
export const RadarRead = z.object({
  found: z.boolean().describe("False if the image doesn't show radar speed readings"),
  readings: z.array(z.number()).describe("Every speed reading shown, in mph, in the order listed (convert km/h)"),
});

export const ClipReviewRead = z.object({
  usable: z.boolean().describe("False if the frames don't show an athlete doing the movement clearly enough to describe"),
  observations: z.array(z.string()).describe("3–5 plain, neutral observations of what the frames show — positions and timing, not fixes"),
  checkWith: z.string().describe("One line: what to look at with her hitting/position coach, phrased as a question"),
});

export const ReelDraftRead = z.object({
  segments: z.array(z.object({
    clip: z.number().int().describe("Clip number as given (1-based)"),
    start: z.number().describe("Start time in seconds within that clip"),
    end: z.number().describe("End time in seconds within that clip (2–5 s after start)"),
    slowMo: z.boolean().describe("Play this part at half speed (only for the key moment of a swing or throw, and only if the segment is short)"),
    label: z.string().describe("Short on-screen label: drill or exercise plus the real number or set if given, e.g. 'Tee · 63 mph EV' or 'Trap bar deadlift · 185 lb × 3'. Never a number that wasn't given. For an untagged clip, name the drill or exercise only if the frames make it obvious (e.g. 'Tee work', 'Box jumps'); otherwise leave it empty."),
  })).describe("One segment per clip worth showing, in the order to show them"),
  caption: z.string().describe("Post text for X: one or two short plain sentences in her voice, the facts given (class, position, real numbers), at most 2 hashtags. No em dashes, no hype words."),
});
