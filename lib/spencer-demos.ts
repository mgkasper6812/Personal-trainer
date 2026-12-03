// Demo videos and cues for the exercises in Spencer's sheet, keyed by his wording (normalized).
// Videos are short, clear demos from coaches/PTs. "draft" means the exercise is his own shorthand —
// our reading is shown as a draft until he confirms it or sends his own video.
import type { ExerciseVideo } from "./exercise-videos";
import type { ExerciseKind } from "./exercises";

export type SpencerDemo = { video?: ExerciseVideo; cues: string[]; about?: string; draft?: boolean; kind?: ExerciseKind; regions?: string[]; equipment?: string[] };

const V = (youtubeId: string, title: string, channel: string, seconds: number): ExerciseVideo => ({ youtubeId, title, channel, seconds });
export const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const D: Record<string, SpencerDemo> = {
  // ---- warm-up / mobility
  "game": { cues: ["A few minutes of a movement game to get warm (tag, catch, ball pickups).", "Move in all directions, not just forward."], about: "A short warm-up game. Ask Spencer which one he wants.", draft: true, kind: "duration" },
  "frc hip pail rail": { video: V("ZNr7cv7VzZI", "90 90 Hip Internal Rotation PAILs & RAILs", "Northwest Spine and Sport", 78),
    cues: ["Sit in 90/90 and ease into the stretch for about 2 minutes.", "PAILs: press the leg into the floor ~20% then build, 10–15 s.", "RAILs: lift the leg away from the floor in the same spot, 10–15 s.", "Stay tall; do both hips."],
    about: "FRC hip PAILs/RAILs: isometric contractions at the end of a hip stretch (usually 90/90) to own new range.", draft: true, kind: "duration", regions: ["hip"] },
  "frc hip cars": { video: V("NNMW_h-fzLg", "Hip CAR (Controlled Articular Rotation)", "The FARM with Dr. Beau Beard", 80),
    cues: ["Brace everything that isn't moving.", "Draw the biggest, slowest circle the hip can make.", "No twisting the pelvis or low back.", "3–5 slow circles each way, each leg."], kind: "reps", regions: ["hip"] },
  "hangs": { video: V("no_ZdiJsLu4", "Build Hanging From Zero! Great for beginners!", "Tom Morrison", 213),
    cues: ["Full grip, arms straight.", "Relax and breathe, or pull shoulders slightly down (active).", "Step down before your grip gives out."], kind: "reps", regions: ["shoulder"] },
  "handstand roll": { video: V("0Lxq3JVa-OM", "How To Do A HANDSTAND FORWARD ROLL - Step by Step", "OneHowto", 141),
    cues: ["Kick up to a handstand (against a wall is fine).", "Tuck the chin to the chest before you roll.", "Round the back and roll out to standing.", "Soft surface only."], about: "Read as: kick up to a handstand, then tuck and forward roll out.", draft: true, kind: "reps", regions: ["shoulder", "neck", "wrist"] },
  "t spine bridge": { video: V("RkUAm8o7ab4", "Thoracic Bridge", "Testosterone Nation", 74),
    cues: ["Start seated or in a crab position, one hand down behind you.", "Drive the hips up and reach the free arm over toward the floor.", "Turn through the upper back, not the low back.", "Slow; both sides."], kind: "reps", regions: ["back", "shoulder"] },
  "frc shoulder cars": { video: V("kI0XzmjYuZU", "Shoulder CARs - Simple Shoulder Mobility Exercise", "Tom Morrison", 130),
    cues: ["Make a tight fist and brace the body.", "Reach up and draw the biggest slow circle the shoulder allows.", "Don't let the ribs flare or the torso twist.", "3–5 each way, each arm."], kind: "reps", regions: ["shoulder"] },
  "frc spine cars": { video: V("r1giAoma80k", "FRC Global Spine CARs", "Shire Fitness", 40),
    cues: ["Soft knees, hips still.", "Curl down one vertebra at a time, then roll through side, arch and other side.", "Slow and controlled; 3 each way."], kind: "reps", regions: ["back", "neck"] },

  // ---- jumps & plyos
  "depth drop jump": { video: V("gpXV2dzZ-oA", "Depth Drop To Vertical Jump", "DuquesneSportsPerformance", 5),
    cues: ["Step (don't jump) off the box.", "Land on both feet, then jump straight up as fast as you can.", "Quick, quiet ground contact; full rest between reps."], about: "Read as: step off a low box and rebound into a vertical jump.", draft: true, kind: "reps", regions: ["knee", "ankle"] },
  "db ael vert jump": { video: V("_hCO7bSwROk", "Accentuated Eccentric Loaded Jump", "IFPE Academy", 32),
    cues: ["Hold the dumbbells and drop fast into the dip.", "Let go of the bells at the bottom.", "Explode straight up; land soft.", "Load is set for you each week."], about: "AEL = accentuated eccentric loading: dumbbells on the way down, released at the bottom, then jump.", kind: "weight_reps", regions: ["knee", "ankle", "hip"] },
  "db power shrug": { video: V("i1HkDdxamnA", "Dumbbell Power Shrug - Train For Explosive Ability", "Breaking Muscle", 24),
    cues: ["Small dip at the knees and hips.", "Drive up hard onto the toes and shrug fast.", "Arms stay long; it's a jump, not a curl."], kind: "weight_reps", regions: ["shoulder", "back"] },
  "oh med ball throws": { video: V("JJoL9RDK7aM", "Med Ball Overhead Backwards Throw", "Foran Strength", 19),
    cues: ["Hinge and load the ball between the legs.", "Snap the hips and throw it up and back over your head.", "Full effort every rep; reset between."], about: "Read as the overhead backward toss for distance.", draft: true, kind: "weight_reps", regions: ["back", "shoulder"] },
  "repeated broad jump": { video: V("5Oq8KeqqPLw", "Continuous Broad Jump", "University of Denver Sports Performance", 6),
    cues: ["Swing the arms and jump out as far as you can.", "Land and bounce right into the next one.", "Stick the last landing."], kind: "reps", regions: ["knee", "ankle", "hip"] },
  "loaded lunge jump": { video: V("qVXhPeDBztc", "DB Jump Lunge", "Functional Bodybuilding", 14),
    cues: ["Light dumbbells at your sides.", "Drop into a lunge and explode up, switching legs in the air.", "Land soft with the front knee over the toes."], kind: "weight_reps", regions: ["knee", "hip", "ankle"] },
  "deep push up catches": { video: V("kUycIu7qM4o", "Depth Plyo Pushup", "Testosterone Nation", 88),
    cues: ["Hands up on plates or low boxes.", "Drop your hands to the floor and catch yourself in a deep push-up.", "Push back up explosively; body stays stiff."], kind: "reps", regions: ["shoulder", "wrist", "elbow"] },
  "mb scoop throw": { video: V("b7ix5GglVjE", "Med Ball Scoop Toss", "Suarez Sport and Orthopedic Physical Therapy", 57),
    cues: ["Stand sideways to a wall, ball at the back hip.", "Load the back hip, then rotate hard like a swing and throw.", "Each side."], kind: "weight_reps", regions: ["back", "hip"] },

  // ---- block 1
  "bb back squat": { video: V("aOzrA4FgnM0", "How to do the BARBELL BACK SQUAT! | 2 Minute Tutorial", "Max Euceda", 121),
    cues: ["Brace before every rep.", "Sit down between the hips, knees track over toes.", "Drive up through the middle of the foot.", "Use safeties or a spotter on heavy sets."], kind: "weight_reps", regions: ["knee", "hip", "back"] },
  "bb speed bench press": { video: V("Z6cR_KvRiBk", "How to Speed Bench Press with Bands (Full Progression)", "Fitness Culture", 510),
    cues: ["Light bar, bands for extra resistance at the top.", "Lower under control, then press as FAST as you can.", "Every rep should move fast; stop the set if it slows."], kind: "weight_reps", regions: ["shoulder", "elbow"] },
  "speed squat to box": { video: V("JYxj9fSe5yw", "How to Box Squat Correctly", "Westside Barbell", 76),
    cues: ["Sit back to the box, stay tight, don't relax on it.", "Explode up as fast as you can.", "Light weight; speed is the point."], kind: "weight_reps", regions: ["knee", "hip", "back"] },
  "dips": { video: V("TrJVszDm7ik", "How to do the BODYWEIGHT DIP! | 2 Minute Tutorial", "Max Euceda", 120),
    cues: ["Shoulders down and back.", "Lower until the shoulders are just below the elbows.", "Press up to straight arms; add weight once bodyweight is easy."], kind: "weight_reps", regions: ["shoulder", "elbow"] },
  "hip motor control or mobility": { video: V("Ot6EsGs1Wj8", "Hip Mobility - The 90/90 Transition", "Dr. Jacob, DPT", 113),
    cues: ["Slow, controlled reps, 8 each side.", "Move only from the hips; keep the torso tall."], about: "His sheet says 'hip motor control or mobility' — our pick is 90/90 transitions. Spencer can name the drill.", draft: true, kind: "reps", regions: ["hip"] },
  "trx face pull to eccentric y": { video: V("zWPx32zEri8", "TRX Face Pull to Y-Raise", "RINK Testify Performance", 12),
    cues: ["Lean back holding the straps, arms straight.", "Pull the handles to your face, elbows high.", "Press up into a Y, then lower SLOWLY (3–4 s) back out."], kind: "reps", regions: ["shoulder"] },

  // ---- block 2
  "db rdls": { video: V("hQgFixeXdZo", "Dumbbell Romanian (RDL) Deadlift | TECHNIQUE for Beginners", "Mike | J2FIT Strength & Conditioning", 79),
    cues: ["Soft knees, push the hips back.", "Bells slide down the thighs; flat back.", "Stand up by squeezing the glutes."], kind: "weight_reps", regions: ["back", "hip"] },
  "rfess 5 sec ecc": { video: V("h7Ym4UqRlDk", "Rear Foot Elevated (RFE) Split Squat Eccentric", "Fitness Pain Free", 25),
    cues: ["Back foot on the bench, most weight on the front leg.", "Take 5 full seconds to lower.", "Drive up through the front heel. Reps are each leg."], kind: "weight_reps", regions: ["knee", "hip"] },
  "assisted chin up": { video: V("JPqcDSeAEPM", "Band Assisted Chin Up", "Girls Gone Strong", 78),
    cues: ["Loop a band on the bar, knee or foot in it.", "Palms facing you; pull the chest to the bar.", "Lower all the way under control. Use a lighter band as you get stronger."], kind: "reps", regions: ["shoulder", "elbow"] },
  "seated db oh press": { video: V("rO_iEImwHyo", "How to do the SEATED DUMBBELL SHOULDER PRESS! | 2 Minute Tutorial", "Max Euceda", 120),
    cues: ["Back against the bench, ribs down.", "Press up and slightly in; don't arch.", "Lower to about ear height."], kind: "weight_reps", regions: ["shoulder", "elbow"] },
  "b stance bb rdl": { video: V("GK7aZGipTj0", "Barbell B stance Romanian Deadlift", "Flux Functional", 25),
    cues: ["Back foot's toes in line with the front heel; it's a kickstand.", "Most weight on the front leg.", "Hinge back, flat back; both sides."], kind: "weight_reps", regions: ["back", "hip"] },
  "quad ext machine": { video: V("swZQC689o9U", "How to Use Leg Extension Machine for Best Results", "David Duncan", 155),
    cues: ["Line the knee up with the machine's pivot.", "Kick up and squeeze at the top for a second.", "Lower slowly."], kind: "weight_reps", regions: ["knee"] },
  "sa db row w t spine rot": { video: V("dFzUjzfih7k", "How to do the SINGLE ARM DUMBBELL ROW!", "Max Euceda", 120),
    cues: ["Pull the bell to the hip.", "At the top, let the chest turn open toward the ceiling.", "Lower and let the upper back turn down."], about: "Note on the sheet: 'Badger protocol' — ask Spencer what he means (tempo, rep scheme?).", draft: true, kind: "weight_reps", regions: ["back", "shoulder"] },
  "db bench": { video: V("5Y3VZsLb1Ys", "How To Do Dumbbell Bench Press Correctly", "Jack Hanrahan Fitness", 603),
    cues: ["Shoulder blades pinned to the bench.", "Big range of motion: lower deep, bells by the chest.", "Press up and slightly in."], kind: "weight_reps", regions: ["shoulder", "elbow"] },

  // ---- block 3
  "weighted dead bugs": { video: V("oSExv5Iiu80", "Dead Bug with Dumbbell", "Shift Human Performance - Coach Jen Kates", 25),
    cues: ["Low back pressed into the floor the whole time.", "Hold the weight over the chest; lower opposite arm and leg slowly.", "Breathe out as you reach."], kind: "weight_reps", regions: [] },
  "hanging leg raises": { video: V("_jLskVdzS4o", "Hanging leg raise tutorial", "The Movement Collective", 45),
    cues: ["Hang still; no swinging.", "Curl the pelvis up as the legs rise.", "Lower slowly. Bent knees is fine to start."], kind: "reps", regions: ["shoulder", "back"] },
  "standing calf raises": { video: V("k8ipHzKeAkQ", "Exercises with an Athletic Trainer: Standing Calf Raises", "Children's Hospital Colorado", 62),
    cues: ["Balls of the feet on a step.", "All the way up, pause, all the way down.", "Hold a dumbbell when bodyweight is easy."], kind: "weight_reps", regions: ["ankle"] },
  "oh prone shldr 45 er raises": { video: V("RRjKNPyeKmE", "Dumbbell Incline Bench Y Raise (Shoulder Stability)", "Athletes Authority", 44),
    cues: ["Chest down on an incline bench.", "Thumbs up, raise the arms overhead at about 45° (a Y).", "Light weight; slow; no shrugging."], about: "Read as a prone 45° 'Y' raise with external rotation (thumbs up).", draft: true, kind: "weight_reps", regions: ["shoulder"] },
  "rolling db tricep ext": { video: V("j1t0nQhB6Ec", "Rolling Tricep Extensions | Exercise Demo", "Red Dot Fitness", 25),
    cues: ["Lie on a bench, bells over the chest.", "Bend the elbows and roll the bells back behind your head.", "Roll back and press up to straight arms."], kind: "weight_reps", regions: ["elbow", "shoulder"] },
  "rot core": { video: V("DttZ5JU-b_U", "How to Perform Rotational Med Ball Throws", "CORE Strong Fitness", 50),
    cues: ["Rotate from the hips and trunk together.", "Control both directions."], about: "'Rot. core' isn't a specific exercise — our pick is rotational med ball throws. Spencer can name his.", draft: true, kind: "reps", regions: ["back"] },
  "good mornings": { video: V("0Syp9iyINZ4", "Good Mornings Tutorial - Proper Form and Technique", "Runna", 44),
    cues: ["Bar on the upper back, soft knees.", "Push the hips back until you feel the hamstrings; flat back.", "Start light."], kind: "weight_reps", regions: ["back", "hip"] },
  "weighted bench sit ups": { video: V("nDMylg0X9qQ", "Decline Bench Plate Sit Up", "Avid Fitness", 52),
    cues: ["Hold the plate at the chest.", "Curl up, then lower slowly.", "Don't yank on the neck."], kind: "weight_reps", regions: ["back"] },
  "core": { cues: ["Spencer's choice of core exercise for the day."], about: "His sheet just says 'Core' — ask which exercise.", draft: true, kind: "reps" },
  "trx face pull to y raise": { video: V("zWPx32zEri8", "TRX Face Pull to Y-Raise", "RINK Testify Performance", 12),
    cues: ["Lean back, arms straight.", "Pull to the face with elbows high, then press into a Y.", "Control the way back out."], kind: "reps", regions: ["shoulder"] },
  "db seated bicep curls": { video: V("BsULGO70tcU", "Seated Dumbbell Curl", "ChadMollickDotCom", 39),
    cues: ["Sit tall, elbows pinned at the sides.", "Curl up, squeeze, lower slowly."], kind: "weight_reps", regions: ["elbow"] },
  "side bends": { video: V("BDXhn8ta3Vo", "Dumbbell Side Bends", "The Barbell Physio", 25),
    cues: ["Dumbbell in one hand, stand tall.", "Bend straight to the side as far as you can, then come back up.", "Note says 'get bendy': use the full range. Both sides."], kind: "weight_reps", regions: ["back"] },
};

export function spencerDemo(name: string): SpencerDemo | null {
  const n = normName(name);
  return D[n] ?? null;
}

/** Parse a YouTube link Spencer sends (watch, youtu.be, shorts, embed). */
export function youtubeId(url: string) {
  const m = url.match(/(?:youtu\.be\/|v=|\/shorts\/|\/embed\/|\/live\/)([\w-]{11})/);
  return m ? m[1] : null;
}
