import { DEFAULT_GOALS } from '../db/schema';
import { addDaysToDateKey, getSgtDateKey } from '../db/repository';
import type {
  ActivityLevel,
  BiologicalSex,
  DailyGoals,
  TrainingStyle,
  UserBiometrics,
} from '../types';

/* -------------------------------------------------------------------------- */
/*  v2.0 Biometric engine: Mifflin-St Jeor BMR -> TDEE -> goal calories/macros */
/* -------------------------------------------------------------------------- */

export type BiometricPlanInput = Omit<
  UserBiometrics,
  'bmrKcal' | 'tdeeKcal' | 'projectedWeeks' | 'projectedDate'
>;

export interface BiometricPlan {
  biometrics: UserBiometrics;
  goals: DailyGoals;
  explanation: string[];
}

export const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very_active: 1.725,
  athlete: 1.9,
};

/** ~7700 kcal per kg of body-mass change. */
export const KCAL_PER_KG = 7700;

export const CALORIE_FLOOR_KCAL: Record<BiologicalSex, number> = {
  female: 1200,
  male: 1500,
  unspecified: 1350, // midpoint
};

const MIN_WATER_ML = 2000;
const MAX_WATER_ML = 4200;
/** Styles that are fuelled mainly by carbohydrate. */
const CARB_HEAVY_STYLES: ReadonlySet<TrainingStyle> = new Set<TrainingStyle>([
  'running',
  'hyrox',
  'bft',
  'revel',
  'f45',
  'ippt',
]);

/** Mifflin-St Jeor resting energy expenditure (kcal/day). */
export function calculateBmr(
  sex: BiologicalSex,
  weightKg: number,
  heightCm: number,
  age: number,
): number {
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  if (sex === 'male') return base + 5;
  if (sex === 'female') return base - 161;
  return base - 78; // midpoint of +5 and -161
}

export function calculateTdee(bmrKcal: number, activity: ActivityLevel): number {
  return bmrKcal * ACTIVITY_MULTIPLIERS[activity];
}

/** Daily calorie adjustment implied by a weekly rate of change (negative = deficit). */
export function dailyCalorieAdjustment(weeklyRateKg: number): number {
  return (weeklyRateKg * KCAL_PER_KG) / 7;
}

export function calculateWaterMl(weightKg: number, styleCount: number): number {
  const raw = Math.round(weightKg * 35 + styleCount * 250);
  return Math.min(MAX_WATER_ML, Math.max(MIN_WATER_ML, raw));
}

function proteinPerKg(goalType: UserBiometrics['goalType'], styles: TrainingStyle[]): number {
  const hasGym = styles.includes('gym');
  switch (goalType) {
    case 'lose_fat':
      return hasGym ? 2.2 : 2.0;
    case 'recomp':
      return hasGym ? 2.2 : 2.1;
    case 'lean_bulk':
      return 2.0;
    case 'maintain':
      return hasGym ? 2.0 : 1.8;
    case 'race_performance':
    default:
      return hasGym ? 1.8 : 1.7;
  }
}

function deriveGoalMode(
  weeklyRateKg: number,
  goalType: UserBiometrics['goalType'],
): DailyGoals['goalMode'] {
  if (weeklyRateKg < 0) return 'cut';
  if (weeklyRateKg > 0) return 'bulk';
  if (goalType === 'lose_fat') return 'cut';
  if (goalType === 'lean_bulk') return 'bulk';
  return 'maintain';
}

function assertPositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive number (got ${value})`);
  }
}

/**
 * Builds the full biometric plan: BMR, TDEE, goal calories, smart macros tailored to the
 * user's training styles, water target and (when applicable) a projected goal date.
 */
export function calculateBiometricPlan(
  input: BiometricPlanInput,
  now: Date = new Date(),
): BiometricPlan {
  assertPositive('age', input.age);
  assertPositive('heightCm', input.heightCm);
  assertPositive('currentWeightKg', input.currentWeightKg);
  assertPositive('targetWeightKg', input.targetWeightKg);
  if (!Number.isFinite(input.weeklyRateKg)) {
    throw new RangeError('weeklyRateKg must be a finite number');
  }

  const weight = input.currentWeightKg;
  const explanation: string[] = [];

  /* ---- BMR / TDEE ---- */
  const bmr = calculateBmr(input.sex, weight, input.heightCm, input.age);
  const tdee = calculateTdee(bmr, input.activityLevel);
  explanation.push(
    `Mifflin-St Jeor BMR (${input.sex}): ${Math.round(bmr)} kcal/day at ${weight} kg, ${input.heightCm} cm, age ${input.age}.`,
  );
  explanation.push(
    `TDEE = BMR x ${ACTIVITY_MULTIPLIERS[input.activityLevel]} (${input.activityLevel.replace('_', ' ')}) = ${Math.round(tdee)} kcal/day.`,
  );

  /* ---- goal calories (with safe floor) ---- */
  const adjustment = dailyCalorieAdjustment(input.weeklyRateKg);
  const floor = CALORIE_FLOOR_KCAL[input.sex];
  let caloriesKcal = tdee + adjustment;
  let floorApplied = false;
  if (caloriesKcal < floor) {
    caloriesKcal = floor;
    floorApplied = true;
  }
  caloriesKcal = Math.round(caloriesKcal);

  if (input.weeklyRateKg === 0) {
    explanation.push(`No weekly weight change targeted, so calories stay at maintenance (${caloriesKcal} kcal).`);
  } else {
    explanation.push(
      `A ${input.weeklyRateKg > 0 ? 'surplus' : 'deficit'} of ${Math.round(Math.abs(adjustment))} kcal/day (${input.weeklyRateKg > 0 ? '+' : ''}${input.weeklyRateKg} kg/week x ${KCAL_PER_KG} / 7) sets your target at ${caloriesKcal} kcal.`,
    );
  }
  if (floorApplied) {
    explanation.push(
      `Safety floor applied: calories never go below ${floor} kcal/day for ${input.sex} profiles, so your real weekly rate is slower than requested.`,
    );
  }
  if (Math.abs(input.weeklyRateKg) > weight * 0.01) {
    explanation.push(
      'Heads-up: that rate is above 1% of bodyweight per week, which is aggressive and hard to sustain. Consider easing it.',
    );
  }

  /* ---- macros ---- */
  const carbHeavy = input.trainingStyles.some((s) => CARB_HEAVY_STYLES.has(s));
  const proteinGPerKg = proteinPerKg(input.goalType, input.trainingStyles);
  const fatGPerKg = carbHeavy ? 0.8 : 0.9;

  let proteinG = proteinGPerKg * weight;
  // Keep protein from swallowing a small calorie budget (cap ~40% of kcal, never under 1.6 g/kg).
  proteinG = Math.min(proteinG, Math.max(1.6 * weight, (0.4 * caloriesKcal) / 4));
  const fatFloorG = (0.2 * caloriesKcal) / 9;
  let fatG = Math.max(fatGPerKg * weight, fatFloorG);
  let carbsG = (caloriesKcal - proteinG * 4 - fatG * 9) / 4;
  if (carbsG < 50) {
    // Squeeze fat down to its 20%-of-calories floor first.
    fatG = fatFloorG;
    carbsG = (caloriesKcal - proteinG * 4 - fatG * 9) / 4;
  }
  carbsG = Math.max(0, carbsG);

  proteinG = Math.round(proteinG);
  fatG = Math.round(fatG);
  carbsG = Math.round(carbsG);

  explanation.push(
    `Protein ${proteinG} g (~${(proteinG / weight).toFixed(1)} g/kg) to ${input.goalType === 'lose_fat' ? 'protect muscle in a deficit' : 'support training and recovery'}.`,
  );
  explanation.push(
    `Fat ${fatG} g (${fatGPerKg} g/kg, never under 20% of calories). Carbs ${carbsG} g fill the rest${carbHeavy ? ' - set higher to fuel your running / hybrid / class training' : ''}.`,
  );

  /* ---- water ---- */
  // Sports together count once: picking three doesn't mean three times the sweat.
  const styleCount = input.trainingStyles.length + (input.sports?.length ? 1 : 0);
  const waterMl = calculateWaterMl(weight, styleCount);
  explanation.push(
    `Water ${waterMl} ml/day: 35 ml/kg plus 250 ml for each of your ${styleCount} training style(s), clamped to ${MIN_WATER_ML}-${MAX_WATER_ML} ml. Add more on humid Singapore days.`,
  );

  /* ---- projection ---- */
  let projectedWeeks: number | undefined;
  let projectedDate: string | undefined;
  const diffKg = input.targetWeightKg - input.currentWeightKg;
  if (diffKg !== 0 && input.weeklyRateKg !== 0) {
    // Use the rate the calories actually deliver (the safety floor can slow it down).
    const effectiveRate = ((caloriesKcal - tdee) * 7) / KCAL_PER_KG;
    const sameDirection = Math.sign(effectiveRate) === Math.sign(diffKg);
    if (sameDirection && Math.abs(effectiveRate) >= 0.05) {
      projectedWeeks = Math.ceil(Math.abs(diffKg) / Math.abs(effectiveRate));
      projectedDate = addDaysToDateKey(getSgtDateKey(now), projectedWeeks * 7);
      explanation.push(
        `At ~${Math.abs(effectiveRate).toFixed(2)} kg/week you reach ${input.targetWeightKg} kg in about ${projectedWeeks} week(s) (around ${projectedDate}).`,
      );
    } else {
      explanation.push(
        'Your weekly rate does not move you toward your target weight, so no finish date can be projected.',
      );
    }
  }

  const biometrics: UserBiometrics = {
    ...input,
    bmrKcal: Math.round(bmr),
    tdeeKcal: Math.round(tdee),
    ...(projectedWeeks !== undefined ? { projectedWeeks, projectedDate } : {}),
  };

  const goals: DailyGoals = {
    caloriesKcal,
    proteinG,
    carbsG,
    fatG,
    waterMl,
    goalMode: deriveGoalMode(input.weeklyRateKg, input.goalType),
    reminders: JSON.parse(JSON.stringify(DEFAULT_GOALS.reminders)) as DailyGoals['reminders'],
  };

  if (input.eatBackWorkouts) {
    explanation.push(
      'Eat-back is ON: calories burned in logged workouts are added to your daily allowance on top of this base target.',
    );
  }

  return { biometrics, goals, explanation };
}
