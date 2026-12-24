import type { AdaptiveTdeeEstimate } from './adaptiveTdee';
import { calculateBmr, calculateTdee, KCAL_PER_KG } from './biometrics';
import type { ActivityLevel, UserBiometrics } from '../types';

export interface CurrentEnergy {
  weightKg: number;
  weightSource: 'latest_log' | 'plan';
  bmrKcal: number;
  tdeeKcal: number;
  dailyMovementKcal: number;
  activityLevel: ActivityLevel;
  activityLabel: string;
  eatBackWorkouts: boolean;
}

export interface AdaptiveEnergyInfo {
  estimatedTdeeKcal: number;
  daysLogged: number;
  confidence: AdaptiveTdeeEstimate['confidence'];
}

export interface EnergySummary {
  hasPlan: boolean;
  eatenKcal: number;
  exerciseKcal: number;
  targetKcal: number;
  effectiveTargetKcal: number;
  current: CurrentEnergy | null;
  exerciseCountedInTotal: boolean;
  formulaBurnKcal: number | null;
  adaptive: AdaptiveEnergyInfo | null;
  comparisonBurnKcal: number | null;
  barMaxKcal: number;
  exerciseNote: string | null;
  goalLine: string | null;
  targetBelowBmr: boolean;
  lowTargetNote: string | null;
}

export const ACTIVITY_PLAIN_LABELS: Record<ActivityLevel, string> = {
  sedentary: 'mostly seated',
  light: 'light activity',
  moderate: 'moderate activity',
  very_active: 'active days',
  athlete: 'heavy training',
};

function fmt(kcal: number): string {
  return Math.round(kcal).toLocaleString('en-SG');
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function nonNegativeInt(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function hasPositiveNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Resolves live BMR and TDEE using the latest logged/Health weight when available,
 * falling back to the plan's starting weight so Today and Profile always agree.
 */
export function resolveCurrentEnergy(
  biometrics: UserBiometrics | null,
  latestWeightKg: number | null | undefined,
): CurrentEnergy | null {
  if (!biometrics) return null;
  if (
    !hasPositiveNumber(biometrics.age) ||
    !hasPositiveNumber(biometrics.heightCm) ||
    !hasPositiveNumber(biometrics.currentWeightKg)
  ) {
    return null;
  }

  const useLatest = hasPositiveNumber(latestWeightKg);
  const weightKg = round1(useLatest ? latestWeightKg : biometrics.currentWeightKg);
  const bmrRaw = calculateBmr(biometrics.sex, weightKg, biometrics.heightCm, biometrics.age);
  const bmrKcal = Math.round(bmrRaw);
  const tdeeKcal = Math.round(calculateTdee(bmrRaw, biometrics.activityLevel));
  const dailyMovementKcal = Math.max(0, tdeeKcal - bmrKcal);

  return {
    weightKg,
    weightSource: useLatest ? 'latest_log' : 'plan',
    bmrKcal,
    tdeeKcal,
    dailyMovementKcal,
    activityLevel: biometrics.activityLevel,
    activityLabel: ACTIVITY_PLAIN_LABELS[biometrics.activityLevel] ?? 'daily activity',
    eatBackWorkouts: Boolean(biometrics.eatBackWorkouts),
  };
}

/** Formats a weight cleanly: 70 for 70.0, 72.4 for 72.4. */
export function formatWeightKg(kg: number): string {
  const rounded = round1(kg);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Builds the plain-English daily energy breakdown shown on Today and in the
 * "Your energy today" sheet. Logged workouts are only added on top of TDEE when
 * eatBackWorkouts is on, because the activity multipliers already allow for
 * usual training and everyday movement.
 */
export function buildEnergySummary(params: {
  biometrics: UserBiometrics | null;
  latestWeightKg: number | null | undefined;
  eatenKcal: number;
  exerciseKcal: number;
  targetKcal: number;
  adaptiveTdee?: Pick<AdaptiveTdeeEstimate, 'estimatedTdeeKcal' | 'daysLogged' | 'confidence'> | null;
}): EnergySummary {
  const eatenKcal = nonNegativeInt(params.eatenKcal);
  const exerciseKcal = nonNegativeInt(params.exerciseKcal);
  const targetKcal = nonNegativeInt(params.targetKcal);
  const current = resolveCurrentEnergy(params.biometrics, params.latestWeightKg);

  const adaptive =
    params.adaptiveTdee && hasPositiveNumber(params.adaptiveTdee.estimatedTdeeKcal)
      ? {
          estimatedTdeeKcal: Math.round(params.adaptiveTdee.estimatedTdeeKcal),
          daysLogged: Math.max(0, Math.round(params.adaptiveTdee.daysLogged)),
          confidence: params.adaptiveTdee.confidence,
        }
      : null;

  if (!current) {
    return {
      hasPlan: false,
      eatenKcal,
      exerciseKcal,
      targetKcal,
      effectiveTargetKcal: targetKcal,
      current: null,
      exerciseCountedInTotal: false,
      formulaBurnKcal: null,
      adaptive,
      comparisonBurnKcal: adaptive?.estimatedTdeeKcal ?? null,
      barMaxKcal: Math.max(1, eatenKcal, targetKcal, adaptive?.estimatedTdeeKcal ?? 0),
      exerciseNote: null,
      goalLine: null,
      targetBelowBmr: false,
      lowTargetNote: null,
    };
  }

  const exerciseCountedInTotal = current.eatBackWorkouts;
  const effectiveTargetKcal = exerciseCountedInTotal ? targetKcal + exerciseKcal : targetKcal;
  const formulaBurnKcal = exerciseCountedInTotal
    ? current.bmrKcal + current.dailyMovementKcal + exerciseKcal
    : current.bmrKcal + current.dailyMovementKcal;

  // Compare the base daily target against the usual daily burn (adaptive when available,
  // otherwise base TDEE) so logging a workout on a race plan does not look like an extra deficit.
  const comparisonBurnKcal = adaptive?.estimatedTdeeKcal ?? current.tdeeKcal;

  const exerciseNote = exerciseCountedInTotal
    ? 'Your plan adds logged workouts on top of your usual daily burn.'
    : exerciseKcal > 0
      ? 'Your activity level already allows for usual workouts, so this is not added on top.'
      : 'Your activity level already allows for normal movement and workouts.';

  let goalLine: string | null = null;
  if (targetKcal > 0 && comparisonBurnKcal > 0) {
    const diff = targetKcal - comparisonBurnKcal;
    const absDiff = Math.abs(diff);
    const weeklyKg = round1((absDiff * 7) / KCAL_PER_KG);
    if (absDiff < 50) {
      goalLine = `Eating ${fmt(targetKcal)} is about what you burn, to hold your weight steady.`;
    } else if (diff < 0) {
      goalLine =
        weeklyKg >= 0.1
          ? `Eating ${fmt(targetKcal)} is about ${fmt(absDiff)} less than you burn, for losing about ${weeklyKg.toFixed(1)} kg a week.`
          : `Eating ${fmt(targetKcal)} is about ${fmt(absDiff)} less than you burn, for gradual weight loss.`;
    } else {
      goalLine =
        weeklyKg >= 0.1
          ? `Eating ${fmt(targetKcal)} is about ${fmt(absDiff)} more than you burn, for gaining about ${weeklyKg.toFixed(1)} kg a week.`
          : `Eating ${fmt(targetKcal)} is about ${fmt(absDiff)} more than you burn, for gradual weight gain.`;
    }
  }

  const targetBelowBmr = targetKcal > 0 && targetKcal < current.bmrKcal;
  const lowTargetNote = targetBelowBmr
    ? `Your daily target (${fmt(targetKcal)} kcal) is below your resting burn (${fmt(current.bmrKcal)} kcal). That is quite low for everyday energy. Review it in Update my details.`
    : null;

  return {
    hasPlan: true,
    eatenKcal,
    exerciseKcal,
    targetKcal,
    effectiveTargetKcal,
    current,
    exerciseCountedInTotal,
    formulaBurnKcal,
    adaptive,
    comparisonBurnKcal,
    barMaxKcal: Math.max(
      1,
      formulaBurnKcal,
      adaptive?.estimatedTdeeKcal ?? 0,
      eatenKcal,
      effectiveTargetKcal,
    ),
    exerciseNote,
    goalLine,
    targetBelowBmr,
    lowTargetNote,
  };
}
