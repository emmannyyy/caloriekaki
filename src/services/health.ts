/**
 * Apple Health. Watches and bands (Apple Watch, WHOOP, Fitbit, Garmin and
 * others) save here, so one connection covers them all. Nothing read from
 * Health leaves the phone.
 */
import { Platform } from 'react-native';
import { getSgtDateKey } from '../db/repository';
import type { WorkoutSession } from '../types';
import { minutesAsleep, type HealthWorkout } from './healthMerge';
import { hasRunTrack, saveRunToHealth } from './healthRun';

export interface HealthDay {
  dateKey: string;
  steps: number | null;
  activeKcal: number | null;
  asleepMin: number | null;
  restingHr: number | null;
}

export interface HealthSnapshot {
  workouts: HealthWorkout[];
  day: HealthDay;
  /** Newest weigh-in per day. */
  weights: Array<{ dateKey: string; kg: number }>;
}

const READ = [
  'HKWorkoutTypeIdentifier',
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierActiveEnergyBurned',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierHeartRate',
  'HKQuantityTypeIdentifierRestingHeartRate',
  'HKQuantityTypeIdentifierBodyMass',
  'HKCategoryTypeIdentifierSleepAnalysis',
] as const;
const WRITE = ['HKWorkoutTypeIdentifier', 'HKQuantityTypeIdentifierActiveEnergyBurned', 'HKQuantityTypeIdentifierDistanceWalkingRunning'] as const;
/** "Asleep" values, leaving out "in bed" (0) and "awake" (2). */
const ASLEEP = new Set([1, 3, 4, 5]);
const DAY_MS = 86_400_000;

const load = () => import('@kingstinct/react-native-healthkit');

export async function isHealthAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    return (await load()).isHealthDataAvailable();
  } catch {
    return false;
  }
}

/** Shows Apple's permission sheet the first time. */
export async function requestHealthAccess(): Promise<boolean> {
  return (await load()).requestAuthorization({ toRead: READ, toShare: WRITE });
}

/** One failed or unshared data type should never hide the others. */
async function optional<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch {
    return null;
  }
}

export async function readHealth(since: Date, now = new Date()): Promise<HealthSnapshot> {
  const hk = await load();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const lastNight = new Date(+today - 6 * 3_600_000);
  const ours = hk.currentAppSource().bundleIdentifier;

  const [found, steps, energy, resting, sleep, weights] = await Promise.all([
    hk.queryWorkoutSamples({ filter: { date: { startDate: since } }, limit: 0, ascending: true }),
    optional(hk.queryStatisticsForQuantity('HKQuantityTypeIdentifierStepCount', ['cumulativeSum'], { unit: 'count', filter: { date: { startDate: today, endDate: now } } })),
    optional(hk.queryStatisticsForQuantity('HKQuantityTypeIdentifierActiveEnergyBurned', ['cumulativeSum'], { unit: 'kcal', filter: { date: { startDate: today, endDate: now } } })),
    optional(hk.queryQuantitySamples('HKQuantityTypeIdentifierRestingHeartRate', { unit: 'count/min', limit: 1, ascending: false, filter: { date: { startDate: new Date(+now - 2 * DAY_MS) } } })),
    optional(hk.queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', { limit: 0, ascending: true, filter: { date: { startDate: lastNight, endDate: now } } })),
    optional(hk.queryQuantitySamples('HKQuantityTypeIdentifierBodyMass', { unit: 'kg', limit: 60, ascending: false, filter: { date: { startDate: since } } })),
  ]);

  const workouts: HealthWorkout[] = [];
  for (const item of found) {
    if (item.sourceRevision.source.bundleIdentifier === ours) continue;
    const [kcal, distance, heart] = await Promise.all([
      optional(item.getStatistic('HKQuantityTypeIdentifierActiveEnergyBurned', 'kcal')),
      optional(item.getStatistic('HKQuantityTypeIdentifierDistanceWalkingRunning', 'km')),
      optional(item.getStatistic('HKQuantityTypeIdentifierHeartRate', 'count/min')),
    ]);
    const seconds = item.duration.unit === 'min' ? item.duration.quantity * 60 : item.duration.quantity;
    const device = item.sourceRevision.productType?.startsWith('Watch') ? 'Apple Watch' : item.sourceRevision.source.name;
    workouts.push({
      uuid: item.uuid,
      activity: hk.WorkoutActivityType[item.workoutActivityType] ?? 'other',
      start: item.startDate,
      end: item.endDate,
      minutes: seconds / 60,
      kcal: kcal?.sumQuantity?.quantity,
      distanceKm: distance?.sumQuantity?.quantity,
      avgHr: heart?.averageQuantity?.quantity,
      source: device,
    });
  }

  const byDay = new Map<string, number>();
  for (const sample of weights ?? []) {
    const dateKey = getSgtDateKey(sample.startDate);
    if (!byDay.has(dateKey)) byDay.set(dateKey, sample.quantity);
  }
  const asleep = minutesAsleep(
    (sleep ?? []).filter((s) => ASLEEP.has(s.value as number)).map((s) => ({ start: s.startDate, end: s.endDate })),
  );
  const whole = (value: number | undefined) => (value ? Math.round(value) : null);
  return {
    workouts,
    weights: [...byDay].map(([dateKey, kg]) => ({ dateKey, kg })),
    day: {
      dateKey: getSgtDateKey(now),
      steps: whole(steps?.sumQuantity?.quantity),
      activeKcal: whole(energy?.sumQuantity?.quantity),
      asleepMin: asleep > 0 ? asleep : null,
      restingHr: whole(resting?.[0]?.quantity),
    },
  };
}

/** Adds a workout logged here to Apple Health. Null when writing isn't allowed. */
export async function saveToHealth(session: WorkoutSession): Promise<string | null> {
  const hk = await load();
  if (hk.authorizationStatusFor('HKWorkoutTypeIdentifier') !== hk.AuthorizationStatus.sharingAuthorized) return null;
  // A run recorded here has real times and a route; everything below is for sessions typed in.
  if (hasRunTrack(session.id)) return saveRunToHealth(hk, session);
  const type = hk.WorkoutActivityType;
  const activity =
    session.category === 'running' ? type.running
    : session.category === 'gym' ? type.traditionalStrengthTraining
    : session.category === 'other' ? (HEALTH_ACTIVITY[session.activity ?? ''] ? type[HEALTH_ACTIVITY[session.activity ?? '']!] : type.other)
    : session.category === 'revel' ? type.cycling
    : type.highIntensityIntervalTraining;
  const end = new Date(session.loggedAt);
  const start = new Date(+end - session.durationMin * 60000);
  const canShare = (id: (typeof WRITE)[number]) => hk.authorizationStatusFor(id) === hk.AuthorizationStatus.sharingAuthorized;
  const saved = await hk.saveWorkoutSample(
    activity,
    [
      ...(session.caloriesBurned > 0 && canShare('HKQuantityTypeIdentifierActiveEnergyBurned')
        ? [{ quantityType: 'HKQuantityTypeIdentifierActiveEnergyBurned' as const, unit: 'kcal', quantity: session.caloriesBurned, startDate: start, endDate: end }]
        : []),
      ...(session.runMetrics && canShare('HKQuantityTypeIdentifierDistanceWalkingRunning')
        ? [{ quantityType: 'HKQuantityTypeIdentifierDistanceWalkingRunning' as const, unit: 'km', quantity: session.runMetrics.distanceKm, startDate: start, endDate: end }]
        : []),
    ],
    start,
    end,
    undefined,
    { HKExternalUUID: session.id, HKWasUserEntered: true },
  );
  return saved.uuid;
}

const HEALTH_ACTIVITY: Record<string, 'walking' | 'cycling' | 'swimming' | 'badminton' | 'soccer' | 'basketball' | 'tennis' | 'pickleball' | 'hiking' | 'yoga' | 'pilates' | 'highIntensityIntervalTraining' | 'climbing' | 'cardioDance' | 'boxing' | 'rowing' | 'elliptical' | 'stairs' | undefined> = {
  Walk: 'walking',
  Cycling: 'cycling',
  Swimming: 'swimming',
  Badminton: 'badminton',
  Football: 'soccer',
  Basketball: 'basketball',
  Tennis: 'tennis',
  Pickleball: 'pickleball',
  Hiking: 'hiking',
  Yoga: 'yoga',
  Pilates: 'pilates',
  HIIT: 'highIntensityIntervalTraining',
  Climbing: 'climbing',
  Dance: 'cardioDance',
  Boxing: 'boxing',
  Rowing: 'rowing',
  Elliptical: 'elliptical',
  Stairs: 'stairs',
};

export async function removeFromHealth(uuid: string): Promise<void> {
  try {
    await (await load()).deleteObjects('HKWorkoutTypeIdentifier', { uuid });
  } catch {
    // Already gone, or access was turned off.
  }
}
