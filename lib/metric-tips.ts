// How to test well and how to train each number. Compiled from coaching and research sources (listed per metric).
// Swing mechanics belong to her hitting coach: these are testing approach and training, not swing changes.
import type { MetricKey } from "./numbers";

export type MetricTips = {
  test: string[]; // approach on test day / when measuring
  train: { text: string; ids: string[] }[]; // what moves the number, with drills from the library
  caution?: string;
  sources: { label: string; url: string }[];
};

const EV_TEST = [
  "Radar directly behind her (or in front, behind the net), lined up with where the ball goes and level with it. Start the reading before she starts her swing.",
  "Aim for a hard line drive back through the middle — a slightly 'down-through' intent keeps contact centered. Centered contact puts the energy into ball speed; pop-ups and big lift trade speed for spin and angle.",
  "Set the tee where she'd hit a middle pitch, out in front of the plate. Same tee height, bat and balls every test so the numbers compare.",
  "Fully warmed up, then 5–10 max-intent swings with 20–30 seconds between. Count the best one; note the average too.",
  "Tee numbers run about 5–10 mph higher than live pitching — compare tee to tee, toss to toss.",
];
const EV_SOURCES = [
  { label: "Rapsodo — exit velocity and how to increase it", url: "https://rapsodo.com/what-is-exit-velocity-and-how-to-increase-it/" },
  { label: "Science Insights — exit velocity in softball", url: "https://scienceinsights.org/what-is-exit-velocity-in-softball-and-how-to-improve-it/" },
  { label: "Pocket Radar Ball Coach manual (radar placement, line drives)", url: "https://manuals.online/pocket-radar/fitness-electronic/ball-coach/user-manual/22phg" },
  { label: "WIN Reality — exit velo by age (tee vs live)", url: "https://winreality.com/blog/exit-velo-by-age" },
];
const EV_TRAIN = [
  { text: "Square it up more often — raises her average exit velo.", ids: ["tee_locations", "two_tee", "front_toss"] },
  { text: "Max exit velo follows bat speed: rotational power and max-intent swings.", ids: ["mb_rotational_throw", "dry_swings", "underload_swings", "overload_swings"] },
  { text: "Lower-body strength and power behind the swing.", ids: ["trap_bar_deadlift", "hip_thrust", "lateral_bound"] },
];

export const METRIC_TIPS: Record<MetricKey, MetricTips> = {
  teeEV: { test: EV_TEST, train: EV_TRAIN, sources: EV_SOURCES,
    caution: "If something feels off in the swing, that's her hitting coach's call — these are testing and training tips, not mechanics changes." },
  frontTossEV: {
    test: ["Same feeder, same distance and same toss speed every time — consistency in the feed is the whole test.", ...EV_TEST.slice(0, 2), EV_TEST[3]],
    train: EV_TRAIN, sources: EV_SOURCES,
    caution: "Mechanics belong to her hitting coach; reinforce her cues, don't change them.",
  },
  batSpeed: {
    test: ["Sensor snug on the knob; same bat every test.", "Full warm-up, then max-intent swings with 20–30 s rest. Bat speed drops when she's tired — stop when it does.", "Track the best and the average of the set."],
    train: [
      { text: "Strength and power training has the best evidence for bat speed.", ids: ["trap_bar_deadlift", "hip_thrust", "mb_rotational_throw", "mb_scoop_toss"] },
      { text: "Max-intent dry swings — every swing at full speed, full rest.", ids: ["dry_swings"] },
      { text: "Over/underload bats are popular, but the softball research is mixed — use them as a supplement, not the main plan.", ids: ["underload_swings", "overload_swings"] },
    ],
    sources: [
      { label: "Blast Motion — softball bat speed benchmarks", url: "https://blastmotion.com/blog/softball-bat-speed-by-age-youth-to-college-benchmarks/" },
      { label: "Brazier et al. 2025 — physical training and hitting performance (systematic review)", url: "https://repository.essex.ac.uk/43284/1/brazier-et-al-2025-the-effect-of-physical-training-on-hitting-performance-in-sport-a-systematic-review.pdf" },
      { label: "Weighted-bat research in softball (PMC)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7745898" },
    ],
  },
  homeToFirst: {
    test: [
      "Always time it the same way (from a swing or standing) — only compare like with like.",
      "First step drives straight down the line from her push leg.",
      "Pick up first base with her eyes early and keep long strides — no shuffle or lunge at the end.",
      "Run through the front of the bag; touching the middle or back of it costs time.",
    ],
    train: [
      { text: "First-step acceleration: short, explosive sprints out of her finish.", ids: ["home_to_first", "sprint_10", "base_running"] },
      { text: "Leg power for the push.", ids: ["broad_jump", "lateral_bound", "trap_bar_deadlift", "rfe_split_squat"] },
    ],
    sources: [
      { label: "Fastpitch News — base running basics", url: "https://fastpitchnews.com/core-softball-training/softball-base-running-basics/9698" },
      { label: "Coaches Insider — running home to first", url: "https://coachesinsider.com/softball/strategies-for-running-from-home-to-first-base-article" },
      { label: "STACK — first-step quickness", url: "https://www.stack.com/?p=182584" },
    ],
  },
  throwVelo: {
    test: [
      "Full warm-up and catch play first; band arm care before any max throws.",
      "Crow hop into the throw: get behind the ball, hop toward the target, glove shoulder pointed at it.",
      "Finish the throw — easing off at release can leave 2–3 mph on the table. Hips lead the arm.",
      "Radar behind the receiver (or behind her) in line with the throw. Best of 3–5.",
    ],
    train: [
      { text: "Footwork and the crow hop.", ids: ["crow_hop_footwork", "crow_hop_throws", "do_or_die"] },
      { text: "Build the arm gradually with a throwing progression.", ids: ["catch_play", "long_toss"] },
      { text: "Rotational and upper-body power, plus arm care.", ids: ["mb_shotput", "mb_rotational_throw", "band_arm_care", "face_pull"] },
    ],
    caution: "Arm pain while throwing is a stop sign — not something to push through.",
    sources: [
      { label: "Dan Blewett — 5 ways softball players can throw harder", url: "https://danblewett.com/5-easy-ways-softball-players-can-throw-harder/" },
      { label: "STACK — how the University of Houston crow-hops", url: "https://www.stack.com/?p=90268" },
      { label: "Dan Blewett — softball throwing mechanics guide", url: "https://danblewett.com/guide-fastpitch-softball-throwing-mechanics/" },
    ],
  },
  dash60: {
    test: [
      "The start matters most. Staggered stance, not square; roughly 40% of her weight on the front leg, 60% on the back.",
      "Stay low and push for the first 10 yards, big arm drive, then run tall.",
      "Full warm-up, two or three attempts with full rest; best time counts.",
    ],
    train: [
      { text: "Acceleration and top speed.", ids: ["sprint_10", "sprint_20_fly", "sprint_60"] },
      { text: "Power and strength.", ids: ["broad_jump", "box_jump", "trap_bar_deadlift", "hip_thrust"] },
    ],
    sources: [
      { label: "Prep Baseball Report — run your fastest 60", url: "https://www.prepbaseballreport.com/news/ON/PBR-Weekly-Blog-Speed-Training-Run-Your-Fastest-60-Yard-Dash-Ever-5601934782" },
      { label: "Overtime Athletes — 60-yard dash start", url: "https://blog.overtimeathletes.com/?p=3572" },
    ],
  },
  broadJump: {
    test: [
      "Balanced stance, big arm swing back, hinge, then swing and jump out (not up).",
      "Stick the landing — toes forward, knees not caving in. A fall-back measures from where she lands closest.",
      "Best of three with full rest.",
    ],
    train: [
      { text: "Jumps and landings.", ids: ["broad_jump", "box_jump", "lateral_bound"] },
      { text: "Hip and leg strength.", ids: ["hip_thrust", "trap_bar_deadlift", "goblet_squat"] },
    ],
    sources: [
      { label: "NFL — how to master the broad jump", url: "https://www.nfl.com/news/how-to-master-the-broad-jump-0ap2000000326888" },
      { label: "Journal of Athletic Training — landing mechanics", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC535528/figure/i1062-6050-39-4-352-f12" },
    ],
  },
};
