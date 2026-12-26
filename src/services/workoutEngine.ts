import { addDaysToDateKey } from '../db/repository';
import type {
  StrictDaySummary,
  TrainingStyle,
  WorkoutExerciseLog,
  WorkoutSession,
} from '../types';

/* -------------------------------------------------------------------------- */
/*  v2.0 hybrid workout engine: calories, 1RM, race prediction, XP and ranks  */
/* -------------------------------------------------------------------------- */

export type WorkoutIntensity = 'low' | 'moderate' | 'high';

/** Average MET per training style at moderate intensity. */
export const CATEGORY_BASE_MET: Record<TrainingStyle, number> = {
  gym: 5.0,
  running: 9.8,
  hyrox: 9.5,
  bft: 8.0,
  revel: 8.5,
  f45: 7.5,
  ippt: 8.0,
  other: 5.0,
};

export const INTENSITY_MULTIPLIER: Record<WorkoutIntensity, number> = {
  low: 0.8,
  moderate: 1.0,
  high: 1.2,
};

/** Who is exercising. A bare number is just their weight in kg. */
export type Burner = number | { weightKg: number; /** Their resting burn a day, from height, age, sex and weight. */ restingKcal?: number };

/**
 * Active (net) calories burned: MET x bodyweight(kg) x hours, less what this person would
 * burn at rest in that time. Rest is left out because TDEE already counts it, so this value
 * is safe to "eat back". Without a plan, rest is taken as 1 MET.
 */
export function estimateWorkoutCalories(
  category: TrainingStyle,
  durationMin: number,
  burner: Burner,
  intensity: WorkoutIntensity = 'moderate',
  baseMet: number = CATEGORY_BASE_MET[category],
): number {
  const { weightKg, restingKcal } = typeof burner === 'number' ? { weightKg: burner, restingKcal: undefined } : burner;
  if (!(durationMin > 0) || !(weightKg > 0)) return 0;
  const met = baseMet * INTENSITY_MULTIPLIER[intensity];
  const restingPerHour = restingKcal && restingKcal > 0 ? restingKcal / 24 : weightKg;
  return Math.round(Math.max(met * weightKg - restingPerHour, 0) * (durationMin / 60));
}

/** Parses a typed workout calorie count; returns null for empty, zero or invalid text. */
export function parseCustomCalories(text: string): number | null {
  const cleaned = text.replace(/[^\d]/g, '');
  if (!cleaned) return null;
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.min(parsed, 5000);
}

/** Uses the user's typed calorie figure when valid, otherwise falls back to the estimate. */
export function resolveWorkoutCalories(
  estimatedKcal: number,
  customText: string,
): { caloriesBurned: number; isCustom: boolean } {
  const custom = parseCustomCalories(customText);
  if (custom !== null) return { caloriesBurned: custom, isCustom: true };
  return { caloriesBurned: estimatedKcal, isCustom: false };
}

/** Below this pace people walk, above it they run, in metres a minute (10:00/km and 7:28/km). */
const WALK_M_PER_MIN = 100;
const RUN_M_PER_MIN = 134;
const KCAL_PER_LITRE_O2 = 5;

/**
 * Active (net) calories for ground covered on foot, from the ACSM equations
 * (Guidelines for Exercise Testing and Prescription), leaving out their 3.5 ml/kg/min
 * at rest because TDEE already counts it:
 *   running  0.2 ml oxygen per kg per metre, plus 0.9 per metre climbed
 *   walking  0.1 ml oxygen per kg per metre, plus 1.8 per metre climbed
 * Running on the flat comes to about 1 kcal per kg per km. Speeds between a walk and a run blend the two.
 */
export function estimateRunCalories(input: {
  distanceKm: number;
  movingSec: number;
  weightKg: number;
  climbM?: number;
}): number {
  const { distanceKm, movingSec, weightKg, climbM = 0 } = input;
  if (!(distanceKm > 0) || !(movingSec > 0) || !(weightKg > 0)) return 0;
  const metres = distanceKm * 1000;
  const speed = metres / (movingSec / 60);
  const run = Math.min(1, Math.max(0, (speed - WALK_M_PER_MIN) / (RUN_M_PER_MIN - WALK_M_PER_MIN)));
  const oxygenMl = metres * (0.1 + 0.1 * run) + Math.max(0, climbM) * (1.8 - 0.9 * run);
  return Math.round((oxygenMl / 1000) * KCAL_PER_LITRE_O2 * weightKg);
}

/** Epley estimated one-rep max, rounded to 0.1 kg. A single rep returns the weight lifted. */
export function calculateEpley1RM(weightKg: number, reps: number): number {
  if (!(weightKg > 0) || !(reps > 0)) return 0;
  if (reps === 1) return Math.round(weightKg * 10) / 10;
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

/** Riegel race-time predictor: T2 = T1 x (D2 / D1)^1.06. Returns whole seconds. */
export function predictRaceTimeRiegel(
  knownDistKm: number,
  knownTimeSec: number,
  targetDistKm: number,
  exponent = 1.06,
): number {
  if (!(knownDistKm > 0) || !(knownTimeSec > 0) || !(targetDistKm > 0)) {
    throw new RangeError('Distances and time must be positive numbers');
  }
  return Math.round(knownTimeSec * Math.pow(targetDistKm / knownDistKm, exponent));
}

export const RACE_DISTANCES_KM = {
  '5k': 5,
  '10k': 10,
  half_marathon: 21.0975,
  marathon: 42.195,
} as const;

/** Formats seconds as h:mm:ss (or m:ss under an hour). */
export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** Total lifted volume (kg x reps) over completed weighted sets, rounded to 0.1 kg. */
export function computeWorkoutVolumeKg(exercises: readonly WorkoutExerciseLog[]): number {
  let total = 0;
  for (const exercise of exercises) {
    for (const set of exercise.sets) {
      if (set.completed && set.weightKg && set.reps) total += set.weightKg * set.reps;
    }
  }
  return Math.round(total * 10) / 10;
}

/* ------------------------------------ XP ------------------------------------ */

export type WorkoutXpInput = Pick<WorkoutSession, 'category' | 'durationMin'> &
  Partial<Omit<WorkoutSession, 'category' | 'durationMin'>>;

const IPPT_AWARD_XP = { Gold: 100, Silver: 60, 'Pass (Incentive)': 30, Pass: 15, Fail: 0 } as const;
const BFT_MEDAL_XP = { Gold: 30, Silver: 20, Bronze: 10 } as const;

/**
 * XP for a finished session: 1 XP per minute (max 120), +1 per 100 kg lifted (max 150),
 * +25 per PR set, +10 per run km (max 300), +15 per finished HYROX split (+50 for all 8),
 * IPPT points + award bonus, BFT medal / Revel round bonuses. Any real session earns >= 10 XP.
 */
export function computeWorkoutXp(session: WorkoutXpInput): number {
  if (!(session.durationMin > 0)) return 0;
  let xp = Math.min(session.durationMin, 120);

  const exercises = session.exercises ?? [];
  const volume = session.totalVolumeKg ?? computeWorkoutVolumeKg(exercises);
  xp += Math.min(Math.floor(volume / 100), 150);

  for (const exercise of exercises) {
    for (const set of exercise.sets) {
      if (set.completed && set.isPr) xp += 25;
    }
  }

  if (session.runMetrics) {
    xp += Math.min(Math.round(session.runMetrics.distanceKm * 10), 300);
  }

  if (session.hyroxSplits) {
    const done = session.hyroxSplits.filter((s) => s.completed).length;
    xp += done * 15;
    if (done >= 8) xp += 50;
  }

  if (session.ipptResult) {
    xp += session.ipptResult.totalPts + IPPT_AWARD_XP[session.ipptResult.award];
  }

  if (session.bftMetrics?.medal) xp += BFT_MEDAL_XP[session.bftMetrics.medal];
  if (session.revelMetrics?.rounds) xp += Math.min(session.revelMetrics.rounds, 10) * 3;

  return Math.max(10, Math.round(xp));
}

export interface AthleteRankDefinition {
  title: 'Rookie' | 'Kaki' | 'Grinder' | 'Hybrid' | 'Iron Kaki' | 'Gold Standard';
  minXp: number;
}

export const ATHLETE_RANKS: readonly AthleteRankDefinition[] = [
  { title: 'Rookie', minXp: 0 },
  { title: 'Kaki', minXp: 500 },
  { title: 'Grinder', minXp: 1500 },
  { title: 'Hybrid', minXp: 3500 },
  { title: 'Iron Kaki', minXp: 7500 },
  { title: 'Gold Standard', minXp: 15000 },
];

export interface AthleteRank {
  title: AthleteRankDefinition['title'];
  level: number; // 1..6
  xpTotal: number;
  xpIntoRank: number;
  /** XP still needed for the next rank (null at max rank). */
  xpToNext: number | null;
  nextTitle: AthleteRankDefinition['title'] | null;
  /** Progress through the current rank, 0..1 (1 at max rank). */
  progress: number;
}

export function getAthleteRank(xpTotal: number): AthleteRank {
  const xp = Math.max(0, Number.isFinite(xpTotal) ? Math.floor(xpTotal) : 0);
  let idx = 0;
  for (let i = 0; i < ATHLETE_RANKS.length; i += 1) {
    if (xp >= ATHLETE_RANKS[i].minXp) idx = i;
  }
  const current = ATHLETE_RANKS[idx];
  const next = ATHLETE_RANKS[idx + 1];
  if (!next) {
    return {
      title: current.title,
      level: idx + 1,
      xpTotal: xp,
      xpIntoRank: xp - current.minXp,
      xpToNext: null,
      nextTitle: null,
      progress: 1,
    };
  }
  const span = next.minXp - current.minXp;
  return {
    title: current.title,
    level: idx + 1,
    xpTotal: xp,
    xpIntoRank: xp - current.minXp,
    xpToNext: next.minXp - xp,
    nextTitle: next.title,
    progress: (xp - current.minXp) / span,
  };
}

/* ------------------------------- strict day -------------------------------- */

export const STRICT_MIN_MEALS = 3;
export const STRICT_MIN_HABIT_RATIO = 0.8;

/**
 * A "strict" day = at least 3 meals logged, a workout done and >= 80% of habits completed.
 * `strictDateKeys` are earlier days already marked strict; the streak counts consecutive
 * strict days ending today (or yesterday, if today is not complete yet).
 */
export function computeStrictDaySummary(args: {
  dateKey: string;
  mealsLogged: number;
  workouts: readonly Pick<WorkoutSession, 'dateKey'>[];
  habitsRatio: number;
  xpTotal: number;
  strictDateKeys?: Iterable<string>;
}): StrictDaySummary {
  const habitsRatio = Math.min(1, Math.max(0, args.habitsRatio));
  const workoutDone = args.workouts.some((w) => w.dateKey === args.dateKey);
  const isStrictComplete =
    args.mealsLogged >= STRICT_MIN_MEALS && workoutDone && habitsRatio >= STRICT_MIN_HABIT_RATIO;

  const strict = new Set(args.strictDateKeys ?? []);
  if (isStrictComplete) strict.add(args.dateKey);
  let cursor = strict.has(args.dateKey) ? args.dateKey : addDaysToDateKey(args.dateKey, -1);
  let strictStreakDays = 0;
  while (strict.has(cursor)) {
    strictStreakDays += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }

  const rank = getAthleteRank(args.xpTotal);
  return {
    dateKey: args.dateKey,
    mealsLogged: args.mealsLogged,
    workoutDone,
    habitsRatio,
    isStrictComplete,
    strictStreakDays,
    xpTotal: rank.xpTotal,
    rankTitle: rank.title,
    rankProgress: rank.progress,
  };
}
