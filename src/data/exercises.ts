import type {
  BftSessionMetrics,
  EquipmentType,
  ExerciseDefinition,
  ExerciseTrackingType,
  F45ClassType,
  F45SessionMetrics,
  RevelSessionMetrics,
  TrainingStyle,
  WorkoutSession,
} from '../types';

/* -------------------------------------------------------------------------- */
/*  v2.0 exercise library: gym, running, HYROX, BFT, Revel, F45, IPPT         */
/* -------------------------------------------------------------------------- */

export type HyroxDivision = NonNullable<WorkoutSession['hyroxDivision']>;

/** Official HYROX division standards (loads in kg; sled weights include the sled). */
export interface HyroxDivisionWeights {
  label: string;
  sledPushKg: number;
  sledPullKg: number;
  /** Per hand (two kettlebells). */
  farmersCarryKgPerHand: number;
  sandbagLungeKg: number;
  wallBallKg: number;
  wallBallReps: number;
  wallBallTargetM: number;
}

export const HYROX_DIVISION_WEIGHTS: Record<HyroxDivision, HyroxDivisionWeights> = {
  men_open: {
    label: 'Men Open',
    sledPushKg: 152,
    sledPullKg: 103,
    farmersCarryKgPerHand: 24,
    sandbagLungeKg: 20,
    wallBallKg: 6,
    wallBallReps: 100,
    wallBallTargetM: 3,
  },
  men_pro: {
    label: 'Men Pro',
    sledPushKg: 202,
    sledPullKg: 153,
    farmersCarryKgPerHand: 32,
    sandbagLungeKg: 30,
    wallBallKg: 9,
    wallBallReps: 100,
    wallBallTargetM: 3,
  },
  women_open: {
    label: 'Women Open',
    sledPushKg: 102,
    sledPullKg: 78,
    farmersCarryKgPerHand: 16,
    sandbagLungeKg: 10,
    wallBallKg: 4,
    wallBallReps: 75,
    wallBallTargetM: 2.7,
  },
  women_pro: {
    label: 'Women Pro',
    sledPushKg: 152,
    sledPullKg: 103,
    farmersCarryKgPerHand: 24,
    sandbagLungeKg: 20,
    wallBallKg: 6,
    wallBallReps: 100,
    wallBallTargetM: 2.7,
  },
};

export interface HyroxStation {
  order: number; // 1..8
  exerciseId: string;
  name: string;
  /** Distance in metres (undefined for wall balls). */
  distanceM?: number;
  /** Division-specific load/target description. */
  standards: Record<HyroxDivision, string>;
}

const DIVISIONS = Object.keys(HYROX_DIVISION_WEIGHTS) as HyroxDivision[];

function standardsFor(build: (w: HyroxDivisionWeights) => string): Record<HyroxDivision, string> {
  const out = {} as Record<HyroxDivision, string>;
  for (const d of DIVISIONS) out[d] = build(HYROX_DIVISION_WEIGHTS[d]);
  return out;
}

const SAME_FOR_ALL = (text: string) => standardsFor(() => text);

/** The 8 official HYROX stations, in race order (each follows a 1 km run). */
export const HYROX_STATIONS: HyroxStation[] = [
  {
    order: 1,
    exerciseId: 'hyrox-skierg',
    name: 'SkiErg',
    distanceM: 1000,
    standards: SAME_FOR_ALL('1000 m SkiErg'),
  },
  {
    order: 2,
    exerciseId: 'hyrox-sled-push',
    name: 'Sled Push',
    distanceM: 50,
    standards: standardsFor((w) => `50 m sled push, ${w.sledPushKg} kg total`),
  },
  {
    order: 3,
    exerciseId: 'hyrox-sled-pull',
    name: 'Sled Pull',
    distanceM: 50,
    standards: standardsFor((w) => `50 m sled pull, ${w.sledPullKg} kg total`),
  },
  {
    order: 4,
    exerciseId: 'hyrox-burpee-broad-jumps',
    name: 'Burpee Broad Jumps',
    distanceM: 80,
    standards: SAME_FOR_ALL('80 m burpee broad jumps'),
  },
  {
    order: 5,
    exerciseId: 'hyrox-rowing',
    name: 'Rowing',
    distanceM: 1000,
    standards: SAME_FOR_ALL('1000 m row'),
  },
  {
    order: 6,
    exerciseId: 'hyrox-farmers-carry',
    name: 'Farmers Carry',
    distanceM: 200,
    standards: standardsFor((w) => `200 m carry, 2 x ${w.farmersCarryKgPerHand} kg`),
  },
  {
    order: 7,
    exerciseId: 'hyrox-sandbag-lunges',
    name: 'Sandbag Lunges',
    distanceM: 100,
    standards: standardsFor((w) => `100 m lunges, ${w.sandbagLungeKg} kg sandbag`),
  },
  {
    order: 8,
    exerciseId: 'hyrox-wall-balls',
    name: 'Wall Balls',
    standards: standardsFor(
      (w) => `${w.wallBallReps} reps, ${w.wallBallKg} kg ball to ${w.wallBallTargetM} m target`,
    ),
  },
];

export interface BftClassDefinition {
  id: string;
  classType: BftSessionMetrics['classType'];
  name: string;
  focus: string;
  metValue: number;
}

/** The 9 BFT (Be Fit Training) class formats. */
export const BFT_CLASSES: BftClassDefinition[] = [
  { id: 'bft-cardio-u', classType: 'Cardio U', name: 'BFT Cardio U', focus: 'Cardio-led conditioning: intervals, machines and bodyweight work.', metValue: 8.5 },
  { id: 'bft-cardio-summit', classType: 'Cardio Summit', name: 'BFT Cardio Summit', focus: 'Longer cardio endurance session building to a high-effort finish.', metValue: 9.0 },
  { id: 'bft-strength', classType: 'Strength', name: 'BFT Strength', focus: 'Heavier compound lifting with lower reps and longer rests.', metValue: 5.5 },
  { id: 'bft-pump', classType: 'Pump', name: 'BFT Pump', focus: 'Moderate-load hypertrophy volume for muscle growth.', metValue: 5.5 },
  { id: 'bft-hyper', classType: 'Hyper', name: 'BFT Hyper', focus: 'High-intensity, fast-paced mixed conditioning.', metValue: 9.0 },
  { id: 'bft-shred', classType: 'Shred', name: 'BFT Shred', focus: 'Fat-loss circuits mixing strength and cardio stations.', metValue: 8.0 },
  { id: 'bft-power', classType: 'Power', name: 'BFT Power', focus: 'Explosive strength: jumps, throws, swings and fast lifts.', metValue: 7.5 },
  { id: 'bft-balanced', classType: 'Balanced', name: 'BFT Balanced', focus: 'Even blend of strength and cardio for all-round fitness.', metValue: 7.0 },
  { id: 'bft-8wl', classType: '8WL', name: 'BFT 8WL (8-Week Lifestyle)', focus: 'Structured 8-week body-transformation programme sessions.', metValue: 7.0 },
];

export interface RevelClassDefinition {
  id: string;
  classType: RevelSessionMetrics['classType'];
  name: string;
  focus: string;
  metValue: number;
}

export const REVEL_CLASSES: RevelClassDefinition[] = [
  { id: 'revel-spin', classType: 'Spin', name: 'Revel Spin', focus: 'Indoor cycling with climbs, sprints and output targets.', metValue: 8.5 },
  { id: 'revel-rhythm-ride', classType: 'Rhythm Ride', name: 'Revel Rhythm Ride', focus: 'Beat-matched cycling choreographed to the music.', metValue: 8.0 },
  { id: 'revel-hiit', classType: 'HIIT', name: 'Revel HIIT', focus: 'Work/rest interval blocks for peak heart rate.', metValue: 9.0 },
  { id: 'revel-strength-sweat', classType: 'Strength & Sweat', name: 'Revel Strength & Sweat', focus: 'Weights and conditioning blocks in one session.', metValue: 6.5 },
];

export interface F45ClassDefinition {
  id: string;
  classType: F45SessionMetrics['classType'];
  name: string;
  focus: string;
  metValue: number;
}

/** Three lasting F45 session types (quarterly class names change, so keep them free-text). */
export const F45_CLASSES: F45ClassDefinition[] = [
  { id: 'f45-cardio', classType: 'Cardio', name: 'F45 Cardio', focus: 'High-energy interval stations to push heart rate and stamina.', metValue: 8.5 },
  { id: 'f45-strength', classType: 'Strength', name: 'F45 Strength', focus: 'Resistance-led pods for full-body strength and muscle.', metValue: 5.5 },
  { id: 'f45-hybrid', classType: 'Hybrid', name: 'F45 Hybrid', focus: 'Mixed cardio and resistance stations in one 45 min class.', metValue: 7.5 },
];

export function formatF45Title(classType: F45ClassType, className?: string): string {
  const trimmed = className?.trim() ?? '';
  if (!trimmed) return `F45 ${classType}`;
  return /^f45\b/i.test(trimmed) ? trimmed : `F45 ${trimmed}`;
}

/* ---------------------------------- builders -------------------------------- */

function ex(
  id: string,
  name: string,
  category: TrainingStyle,
  muscleGroup: string,
  equipment: EquipmentType,
  trackingType: ExerciseTrackingType,
  metValue: number,
  defaultTarget?: string,
  cues?: string,
): ExerciseDefinition {
  const def: ExerciseDefinition = { id, name, category, muscleGroup, equipment, trackingType, metValue };
  if (defaultTarget) def.defaultTarget = defaultTarget;
  if (cues) def.cues = cues;
  return def;
}

const W: ExerciseTrackingType = 'weight_reps';
const BW: ExerciseTrackingType = 'bodyweight_reps';

function gym(
  id: string,
  name: string,
  muscle: string,
  equipment: EquipmentType,
  tracking: ExerciseTrackingType,
  met: number,
  target: string,
  cues: string,
): ExerciseDefinition {
  return ex(`gym-${id}`, name, 'gym', muscle, equipment, tracking, met, target, cues);
}

/* ------------------------------------ gym ----------------------------------- */

const GYM_EXERCISES: ExerciseDefinition[] = [
  // Chest
  gym('barbell-bench-press', 'Barbell Bench Press', 'Chest', 'barbell', W, 5.0, '4 x 6-8', 'Shoulder blades pinched, feet planted, bar to mid-chest.'),
  gym('incline-barbell-bench-press', 'Incline Barbell Bench Press', 'Chest', 'barbell', W, 5.0, '3 x 8', '30-degree bench, bar to upper chest.'),
  gym('decline-barbell-bench-press', 'Decline Barbell Bench Press', 'Chest', 'barbell', W, 5.0, '3 x 8', 'Control the descent to lower chest.'),
  gym('dumbbell-bench-press', 'Dumbbell Bench Press', 'Chest', 'dumbbell', W, 4.5, '3 x 8-10', 'Full stretch at the bottom, press in a slight arc.'),
  gym('incline-dumbbell-press', 'Incline Dumbbell Press', 'Chest', 'dumbbell', W, 4.5, '3 x 8-10', 'Elbows about 45 degrees from the torso.'),
  gym('dumbbell-fly', 'Dumbbell Fly', 'Chest', 'dumbbell', W, 3.5, '3 x 12', 'Soft elbows, stretch wide, squeeze together.'),
  gym('cable-crossover', 'Cable Crossover', 'Chest', 'cable', W, 3.5, '3 x 12-15', 'Step forward, hands meet in front of the chest.'),
  gym('low-to-high-cable-fly', 'Low-to-High Cable Fly', 'Chest', 'cable', W, 3.5, '3 x 12', 'Sweep up toward upper chest height.'),
  gym('machine-chest-press', 'Machine Chest Press', 'Chest', 'machine', W, 4.0, '3 x 10', 'Seat so handles line up with mid-chest.'),
  gym('pec-deck', 'Pec Deck Fly', 'Chest', 'machine', W, 3.5, '3 x 12-15', 'Pause and squeeze at full contraction.'),
  gym('push-up', 'Push-Up', 'Chest', 'bodyweight', BW, 4.0, '3 x max', 'Straight plank, chest to floor, full lockout.'),
  gym('chest-dip', 'Chest Dip', 'Chest', 'bodyweight', BW, 5.0, '3 x 8-10', 'Lean forward, elbows flared slightly.'),
  gym('landmine-press', 'Landmine Press', 'Chest', 'barbell', W, 4.5, '3 x 10', 'Press up and forward along the bar arc.'),
  // Back
  gym('deadlift', 'Conventional Deadlift', 'Back', 'barbell', W, 6.0, '3 x 5', 'Bar over mid-foot, brace, push the floor away.'),
  gym('barbell-row', 'Barbell Bent-Over Row', 'Back', 'barbell', W, 5.0, '4 x 8', 'Hinge to ~45 degrees, pull to lower ribs.'),
  gym('pendlay-row', 'Pendlay Row', 'Back', 'barbell', W, 5.0, '4 x 6', 'Bar returns to the floor every rep.'),
  gym('one-arm-dumbbell-row', 'One-Arm Dumbbell Row', 'Back', 'dumbbell', W, 4.5, '3 x 10 each', 'Drive the elbow to the hip, no torso twist.'),
  gym('chest-supported-row', 'Chest-Supported Row', 'Back', 'dumbbell', W, 4.0, '3 x 10-12', 'Chest on the pad, squeeze shoulder blades.'),
  gym('t-bar-row', 'T-Bar Row', 'Back', 'barbell', W, 5.0, '3 x 10', 'Neutral spine, pull to the upper stomach.'),
  gym('pull-up', 'Pull-Up', 'Back', 'bodyweight', BW, 5.5, '4 x max', 'Dead hang to chin over bar.'),
  gym('chin-up', 'Chin-Up', 'Back', 'bodyweight', BW, 5.5, '4 x max', 'Underhand grip, lead with the chest.'),
  gym('lat-pulldown', 'Lat Pulldown', 'Back', 'cable', W, 4.0, '3 x 10-12', 'Pull the bar to upper chest, elbows down.'),
  gym('close-grip-pulldown', 'Close-Grip Pulldown', 'Back', 'cable', W, 4.0, '3 x 10-12', 'Neutral grip handle, full stretch overhead.'),
  gym('seated-cable-row', 'Seated Cable Row', 'Back', 'cable', W, 4.0, '3 x 10-12', 'Tall chest, pull to the belly button.'),
  gym('straight-arm-pulldown', 'Straight-Arm Pulldown', 'Back', 'cable', W, 3.5, '3 x 12-15', 'Arms nearly straight, sweep to the thighs.'),
  gym('inverted-row', 'Inverted Row', 'Back', 'bodyweight', BW, 4.0, '3 x 12', 'Body rigid, chest to the bar.'),
  // Legs
  gym('back-squat', 'Barbell Back Squat', 'Legs', 'barbell', W, 6.0, '4 x 5-8', 'Brace, knees track over toes, hit depth.'),
  gym('front-squat', 'Barbell Front Squat', 'Legs', 'barbell', W, 6.0, '3 x 6', 'Elbows high, upright torso.'),
  gym('goblet-squat', 'Goblet Squat', 'Legs', 'dumbbell', W, 5.0, '3 x 12', 'Hold the weight at the chest, sit between the heels.'),
  gym('bulgarian-split-squat', 'Bulgarian Split Squat', 'Legs', 'dumbbell', W, 5.5, '3 x 8-10 each', 'Rear foot on a bench, drop straight down.'),
  gym('walking-lunge', 'Walking Lunge', 'Legs', 'dumbbell', W, 5.5, '3 x 20 steps', 'Long stride, back knee kisses the floor.'),
  gym('leg-press', 'Leg Press', 'Legs', 'machine', W, 5.0, '4 x 10-12', 'Do not lock the knees, keep hips down.'),
  gym('hack-squat', 'Hack Squat', 'Legs', 'machine', W, 5.0, '3 x 10', 'Feet shoulder-width, full depth.'),
  gym('leg-extension', 'Leg Extension', 'Legs', 'machine', W, 3.5, '3 x 12-15', 'Squeeze the quads at the top.'),
  gym('romanian-deadlift', 'Romanian Deadlift', 'Legs', 'barbell', W, 5.5, '3 x 8-10', 'Hips back, bar slides down the thighs.'),
  gym('lying-leg-curl', 'Lying Leg Curl', 'Legs', 'machine', W, 3.5, '3 x 12', 'Hips pinned, slow lowering.'),
  gym('seated-leg-curl', 'Seated Leg Curl', 'Legs', 'machine', W, 3.5, '3 x 12', 'Pad above the heels, full range.'),
  gym('hip-thrust', 'Barbell Hip Thrust', 'Glutes', 'barbell', W, 5.0, '3 x 8-10', 'Chin tucked, ribs down, squeeze at the top.'),
  gym('standing-calf-raise', 'Standing Calf Raise', 'Calves', 'machine', W, 3.5, '4 x 12-15', 'Full stretch, pause at the top.'),
  gym('seated-calf-raise', 'Seated Calf Raise', 'Calves', 'machine', W, 3.5, '3 x 15', 'Slow tempo, no bouncing.'),
  // Shoulders
  gym('overhead-press', 'Barbell Overhead Press', 'Shoulders', 'barbell', W, 5.0, '4 x 6-8', 'Glutes tight, head through at lockout.'),
  gym('seated-dumbbell-press', 'Seated Dumbbell Shoulder Press', 'Shoulders', 'dumbbell', W, 4.5, '3 x 8-10', 'Press straight up, ribs down.'),
  gym('arnold-press', 'Arnold Press', 'Shoulders', 'dumbbell', W, 4.5, '3 x 10', 'Rotate palms from facing you to facing forward.'),
  gym('lateral-raise', 'Dumbbell Lateral Raise', 'Shoulders', 'dumbbell', W, 3.5, '4 x 12-15', 'Lead with the elbows, stop at shoulder height.'),
  gym('cable-lateral-raise', 'Cable Lateral Raise', 'Shoulders', 'cable', W, 3.5, '3 x 12-15', 'Constant tension through the whole arc.'),
  gym('front-raise', 'Front Raise', 'Shoulders', 'dumbbell', W, 3.5, '3 x 12', 'Raise to eye level, no swinging.'),
  gym('rear-delt-fly', 'Rear Delt Fly', 'Shoulders', 'dumbbell', W, 3.5, '3 x 15', 'Hinge forward, wide sweep.'),
  gym('face-pull', 'Cable Face Pull', 'Shoulders', 'cable', W, 3.5, '3 x 15', 'Pull to the forehead, elbows high.'),
  gym('upright-row', 'Upright Row', 'Shoulders', 'barbell', W, 4.0, '3 x 10', 'Wide grip, pull to chest height only.'),
  gym('machine-shoulder-press', 'Machine Shoulder Press', 'Shoulders', 'machine', W, 4.0, '3 x 10', 'Handles at ear height at the start.'),
  gym('barbell-shrug', 'Barbell Shrug', 'Traps', 'barbell', W, 3.5, '3 x 12', 'Straight up and down, hold the top.'),
  // Arms
  gym('barbell-curl', 'Barbell Curl', 'Biceps', 'barbell', W, 3.5, '3 x 10', 'Elbows pinned to the sides.'),
  gym('ez-bar-curl', 'EZ-Bar Curl', 'Biceps', 'barbell', W, 3.5, '3 x 10', 'Comfortable angled grip, full range.'),
  gym('dumbbell-curl', 'Dumbbell Curl', 'Biceps', 'dumbbell', W, 3.5, '3 x 10-12', 'Supinate as you curl.'),
  gym('hammer-curl', 'Hammer Curl', 'Biceps', 'dumbbell', W, 3.5, '3 x 10-12', 'Neutral grip, targets brachialis.'),
  gym('incline-dumbbell-curl', 'Incline Dumbbell Curl', 'Biceps', 'dumbbell', W, 3.5, '3 x 12', 'Arms hang back for a deep stretch.'),
  gym('preacher-curl', 'Preacher Curl', 'Biceps', 'machine', W, 3.5, '3 x 10-12', 'Do not fully lock out at the bottom.'),
  gym('cable-curl', 'Cable Curl', 'Biceps', 'cable', W, 3.5, '3 x 12-15', 'Keep tension through the squeeze.'),
  gym('close-grip-bench-press', 'Close-Grip Bench Press', 'Triceps', 'barbell', W, 5.0, '3 x 8', 'Hands shoulder-width, elbows tucked.'),
  gym('skull-crusher', 'Skull Crusher', 'Triceps', 'barbell', W, 3.5, '3 x 10', 'Lower to the forehead, elbows fixed.'),
  gym('triceps-pushdown', 'Triceps Pushdown', 'Triceps', 'cable', W, 3.5, '3 x 12-15', 'Elbows locked at the sides.'),
  gym('overhead-triceps-extension', 'Overhead Triceps Extension', 'Triceps', 'cable', W, 3.5, '3 x 12', 'Long-head stretch behind the head.'),
  gym('triceps-dip', 'Triceps Dip', 'Triceps', 'bodyweight', BW, 5.0, '3 x 10', 'Upright torso, elbows back.'),
  gym('diamond-push-up', 'Diamond Push-Up', 'Triceps', 'bodyweight', BW, 4.0, '3 x max', 'Hands form a diamond under the chest.'),
  gym('wrist-curl', 'Wrist Curl', 'Forearms', 'dumbbell', W, 3.0, '3 x 15', 'Forearms on thighs, roll the bar to the fingertips.'),
  // Core
  gym('plank', 'Plank', 'Core', 'bodyweight', 'time_only', 3.3, '3 x 60s', 'Ribs down, squeeze glutes, neutral neck.'),
  gym('side-plank', 'Side Plank', 'Core', 'bodyweight', 'time_only', 3.3, '3 x 40s each', 'Hips stacked and lifted.'),
  gym('hanging-leg-raise', 'Hanging Leg Raise', 'Core', 'bodyweight', BW, 4.0, '3 x 10', 'No swinging, curl the pelvis up.'),
  gym('hanging-knee-raise', 'Hanging Knee Raise', 'Core', 'bodyweight', BW, 3.8, '3 x 12', 'Knees to chest with control.'),
  gym('cable-crunch', 'Cable Crunch', 'Core', 'cable', W, 3.5, '3 x 12-15', 'Round the spine, hips stay still.'),
  gym('ab-wheel-rollout', 'Ab Wheel Rollout', 'Core', 'bodyweight', BW, 4.5, '3 x 8-10', 'Posterior pelvic tilt, do not sag.'),
  gym('russian-twist', 'Russian Twist', 'Core', 'dumbbell', W, 3.5, '3 x 20', 'Rotate through the ribcage, feet up.'),
  gym('dead-bug', 'Dead Bug', 'Core', 'bodyweight', BW, 3.0, '3 x 10 each', 'Lower back glued to the floor.'),
  gym('bicycle-crunch', 'Bicycle Crunch', 'Core', 'bodyweight', BW, 3.8, '3 x 20', 'Elbow to opposite knee, slow.'),
  gym('sit-up', 'Sit-Up', 'Core', 'bodyweight', BW, 3.8, '3 x 20', 'Shoulder blades touch the mat each rep.'),
  gym('pallof-press', 'Pallof Press', 'Core', 'cable', W, 3.0, '3 x 12 each', 'Resist rotation, press straight out.'),
  gym('hollow-body-hold', 'Hollow Body Hold', 'Core', 'bodyweight', 'time_only', 3.5, '3 x 30s', 'Low back pressed down, legs low.'),
  gym('mountain-climber', 'Mountain Climber', 'Core', 'bodyweight', 'time_only', 8.0, '3 x 40s', 'Fast knees, hips level.'),
  // Kettlebell / full body
  gym('kettlebell-swing', 'Kettlebell Swing', 'Posterior Chain', 'kettlebell', W, 9.8, '4 x 15', 'Hip hinge snap, bell floats to chest height.'),
  gym('turkish-get-up', 'Turkish Get-Up', 'Full Body', 'kettlebell', W, 5.0, '3 x 3 each', 'Eyes on the bell, move in clear steps.'),
  gym('kettlebell-clean-press', 'Kettlebell Clean & Press', 'Full Body', 'kettlebell', W, 6.0, '3 x 6 each', 'Clean to rack, press with the legs braced.'),
  gym('power-clean', 'Barbell Power Clean', 'Full Body', 'barbell', W, 6.5, '5 x 3', 'Explosive triple extension, fast elbows.'),
  gym('dumbbell-thruster', 'Dumbbell Thruster', 'Full Body', 'dumbbell', W, 7.5, '3 x 10', 'Drive from the squat straight into the press.'),
];

/* --------------------------------- running ---------------------------------- */

function run(
  id: string,
  name: string,
  met: number,
  target: string,
  cues: string,
  equipment: EquipmentType = 'cardio',
): ExerciseDefinition {
  return ex(`run-${id}`, name, 'running', 'Cardio', equipment, 'distance_time', met, target, cues);
}

const RUNNING_EXERCISES: ExerciseDefinition[] = [
  run('easy', 'Easy Run', 8.3, '5-8 km, conversational pace', 'You should be able to speak full sentences.'),
  run('tempo', 'Tempo Run', 10.5, '20-30 min comfortably hard', 'Hold a steady, controlled effort near threshold.'),
  run('400m-track-intervals', '400m Track Intervals', 11.5, '8 x 400 m, 60-90s rest', 'Even splits, finish the last rep as fast as the first.'),
  run('threshold', 'Threshold Run', 10.8, '3 x 8 min at threshold, 2 min jog', 'Hard but controlled, about 1-hour race effort.'),
  run('long', 'Long Run', 9.0, '12-20 km easy', 'Stay relaxed, fuel and hydrate early.'),
  run('5k-time-trial', '5K Time Trial', 11.5, '5 km all-out', 'Start controlled, negative-split if you can.'),
  run('10k-race', '10K Race', 11.0, '10 km race pace', 'Settle in for the first 2 km, build from 6 km.'),
  run('half-marathon', 'Half Marathon (21.1K)', 10.5, '21.1 km race', 'Even pacing, take fuel every 5 km.'),
  run('full-marathon', 'Full Marathon (42.2K)', 10.0, '42.2 km race', 'Go out slower than feels right; the race starts at 30 km.'),
  run('treadmill-incline', 'Treadmill Incline Run', 9.8, '30 min at 4-6% incline', 'Short strides, drive the knees, no holding on.', 'machine'),
  run('fartlek', 'Fartlek Run', 10.0, '30-40 min with surges', 'Mix hard and easy surges by feel.'),
  run('hill-repeats', 'Hill Repeats', 11.0, '8 x 60s uphill, jog down', 'Drive the arms, stay tall on the climb.'),
];

/* ----------------------------------- HYROX ---------------------------------- */

function hyroxStationExercise(
  station: HyroxStation,
  equipment: EquipmentType,
  met: number,
  cues: string,
): ExerciseDefinition {
  return ex(
    station.exerciseId,
    `HYROX ${station.name}`,
    'hyrox',
    'Full Body',
    equipment,
    'hyrox_station',
    met,
    station.standards.men_open,
    cues,
  );
}

const station = (order: number): HyroxStation =>
  HYROX_STATIONS.find((s) => s.order === order) as HyroxStation;

const HYROX_EXERCISES: ExerciseDefinition[] = [
  hyroxStationExercise(station(1), 'erg', 8.0, 'Hinge and drive through the lats, steady rhythm.'),
  hyroxStationExercise(station(2), 'sled', 10.0, 'Low hips, short powerful steps, arms locked.'),
  hyroxStationExercise(station(3), 'sled', 9.0, 'Hand-over-hand, stay seated back on the heels.'),
  hyroxStationExercise(station(4), 'bodyweight', 11.0, 'Chest to floor, big jump, no wasted steps.'),
  hyroxStationExercise(station(5), 'erg', 8.5, 'Legs-back-arms sequence, control the recovery.'),
  hyroxStationExercise(station(6), 'kettlebell', 8.0, 'Tall posture, quick small steps, grip tight.'),
  hyroxStationExercise(station(7), 'sandbag', 9.0, 'Bag on the shoulders, trail knee taps down.'),
  hyroxStationExercise(station(8), 'sandbag', 9.0, 'Squat low, throw to the target, catch and flow.'),
  ex('hyrox-run-1km', 'HYROX 1 km Run', 'hyrox', 'Cardio', 'cardio', 'distance_time', 9.8, '1 km compromised running', 'Run the first 200 m controlled after each station.'),
  ex(
    'hyrox-full-sim',
    'Full HYROX Simulation',
    'hyrox',
    'Full Body',
    'cardio',
    'hyrox_station',
    9.5,
    '8 x (1 km run + station) with division standards',
    'Pace the first 3 runs conservatively; stations 5-8 decide the race.',
  ),
  ex(
    'hyrox-half-sim',
    'Half HYROX Simulation',
    'hyrox',
    'Full Body',
    'cardio',
    'hyrox_station',
    9.5,
    '4 x (1 km run + station): SkiErg, Sled Push, Sled Pull, Burpee Broad Jumps',
    'Race pace practice at roughly half the volume.',
  ),
];

/* ------------------------------ BFT / Revel / IPPT --------------------------- */

const BFT_EXERCISES: ExerciseDefinition[] = BFT_CLASSES.map((c) =>
  ex(c.id, c.name, 'bft', 'Full Body', 'bodyweight', 'time_only', c.metValue, '45-60 min class', c.focus),
);

const REVEL_EXERCISES: ExerciseDefinition[] = REVEL_CLASSES.map((c) =>
  ex(
    c.id,
    c.name,
    'revel',
    c.classType === 'Strength & Sweat' ? 'Full Body' : 'Cardio',
    c.classType === 'Spin' || c.classType === 'Rhythm Ride' ? 'cardio' : 'bodyweight',
    'time_only',
    c.metValue,
    '45 min class',
    c.focus,
  ),
);

const F45_EXERCISES: ExerciseDefinition[] = F45_CLASSES.map((c) =>
  ex(c.id, c.name, 'f45', 'Full Body', 'bodyweight', 'time_only', c.metValue, '45 min class', c.focus),
);

const IPPT_EXERCISES: ExerciseDefinition[] = [
  ex('ippt-pushup-60s', 'IPPT 60s Push-Up Test', 'ippt', 'Chest', 'bodyweight', 'bodyweight_reps', 8.0, 'Max reps in 60 s', 'Plank body, chest to a fist-height mark, full lockout.'),
  ex('ippt-situp-60s', 'IPPT 60s Sit-Up Test', 'ippt', 'Core', 'bodyweight', 'bodyweight_reps', 8.0, 'Max reps in 60 s', 'Hands behind the ears, shoulder blades touch the mat.'),
  ex('ippt-2400m-time-trial', 'IPPT 2.4km Time Trial', 'ippt', 'Cardio', 'cardio', 'distance_time', 11.5, '2.4 km (6 x 400 m) for time', 'Even laps, push the last 400 m.'),
  ex('ippt-400m-repeats', 'IPPT 400m Repeats', 'ippt', 'Cardio', 'cardio', 'distance_time', 11.0, '6-8 x 400 m at 2.4km goal pace', 'Hold goal lap time, 90s jog recovery.'),
  ex('ippt-pushup-pyramid', 'IPPT Push-Up Pyramid', 'ippt', 'Chest', 'bodyweight', 'bodyweight_reps', 6.0, '5-10-15-10-5 reps with short rests', 'Perfect form on every rep to avoid no-counts.'),
  ex('ippt-core-conditioning', 'IPPT Core Conditioning', 'ippt', 'Core', 'bodyweight', 'bodyweight_reps', 5.0, '4 rounds: sit-ups, plank, leg raises', 'Build sit-up endurance with strict reps.'),
];

/* --------------------------------- exports ---------------------------------- */

export const EXERCISES: ExerciseDefinition[] = [
  ...GYM_EXERCISES,
  ...RUNNING_EXERCISES,
  ...HYROX_EXERCISES,
  ...BFT_EXERCISES,
  ...REVEL_EXERCISES,
  ...F45_EXERCISES,
  ...IPPT_EXERCISES,
];

export function getExerciseById(id: string): ExerciseDefinition | undefined {
  return EXERCISES.find((e) => e.id === id);
}

export function getExercisesByCategory(category: TrainingStyle): ExerciseDefinition[] {
  return EXERCISES.filter((e) => e.category === category);
}

/**
 * Case-insensitive search across name, muscle group, equipment and id. Every word in the query
 * must match somewhere; name matches rank above the rest. An empty query returns the category
 * (or the whole library).
 */
export function searchExercises(query: string, category?: TrainingStyle): ExerciseDefinition[] {
  const pool = category ? getExercisesByCategory(category) : EXERCISES;
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [...pool];

  const scored: Array<{ exercise: ExerciseDefinition; score: number }> = [];
  for (const exercise of pool) {
    const name = exercise.name.toLowerCase();
    const haystack = `${name} ${exercise.muscleGroup} ${exercise.equipment} ${exercise.id}`.toLowerCase();
    if (!terms.every((t) => haystack.includes(t))) continue;
    let score = 0;
    for (const t of terms) {
      if (name.startsWith(t)) score += 3;
      else if (name.includes(t)) score += 2;
      else score += 1;
    }
    scored.push({ exercise, score });
  }
  scored.sort((a, b) => b.score - a.score || a.exercise.name.localeCompare(b.exercise.name));
  return scored.map((s) => s.exercise);
}
