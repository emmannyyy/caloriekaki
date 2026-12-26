/**
 * Apple Health. Watches and bands (Apple Watch, WHOOP, Fitbit, Garmin and
 * others) save here, so one connection covers them all. Nothing read from
 * Health leaves the phone.
 */
import { Linking, Platform } from 'react-native';
import { addDaysToDateKey, getSgtDateKey } from '../db/repository';
import type { WorkoutSession } from '../types';
import { nightsFrom } from '../features/body/sleep';
import type { HealthWorkout } from './healthMerge';
import { FOOD_KEYS, FOOD_TYPES } from './healthFood';
import { sourceName } from './healthSource';
import {
  clearStagedRunTrack,
  getStagedRunTrack,
  hasRunTrack,
  isHeartRateDense,
  removeWorkoutFromHealth,
  saveRunToHealth,
} from './healthRun';

export interface HealthDay {
  dateKey: string;
  steps: number | null;
  activeKcal: number | null;
  asleepMin: number | null;
  restingHr: number | null;
}

export interface HealthSnapshot {
  workouts: HealthWorkout[];
  /** Set when the person shares only recent workouts (iOS 27). */
  readableFrom: Date | null;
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
  // Body
  'HKQuantityTypeIdentifierHeartRateVariabilitySDNN',
  'HKQuantityTypeIdentifierVO2Max',
  'HKQuantityTypeIdentifierWalkingHeartRateAverage',
  'HKQuantityTypeIdentifierHeartRateRecoveryOneMinute',
  'HKQuantityTypeIdentifierRespiratoryRate',
  'HKQuantityTypeIdentifierOxygenSaturation',
  'HKQuantityTypeIdentifierAppleSleepingWristTemperature',
  'HKQuantityTypeIdentifierBodyFatPercentage',
  'HKQuantityTypeIdentifierLeanBodyMass',
  'HKQuantityTypeIdentifierWaistCircumference',
  'HKQuantityTypeIdentifierAppleExerciseTime',
  // Runs
  'HKWorkoutRouteTypeIdentifier',
] as const;
/** Food has its own list and its own question. See `requestFoodAccess`. */
const WRITE = ['HKWorkoutTypeIdentifier', 'HKWorkoutRouteTypeIdentifier', 'HKQuantityTypeIdentifierActiveEnergyBurned', 'HKQuantityTypeIdentifierDistanceWalkingRunning'] as const;
const DAY_MS = 86_400_000;

const load = () => import('@kingstinct/react-native-healthkit');
const loadAndroid = () => import('./healthAndroid');

export async function isHealthAvailable(): Promise<boolean> {
  if (Platform.OS === 'android') {
    return (await loadAndroid()).isHealthAvailableAndroid();
  }
  if (Platform.OS !== 'ios') return false;
  try {
    return (await load()).isHealthDataAvailable();
  } catch {
    return false;
  }
}

/** Shows Apple's permission sheet or Android Health Connect permissions. */
export async function requestHealthAccess(foodOn: boolean): Promise<boolean> {
  if (Platform.OS === 'android') {
    return (await loadAndroid()).requestHealthAccessAndroid(foodOn);
  }
  return (await load()).requestAuthorization(accessList(foodOn));
}

/** True when the last Android Health Connect prompt resolved with zero permissions granted (user declined). */
export async function wasLastHealthAccessDenied(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  return (await loadAndroid()).wasLastHealthAccessDeniedAndroid();
}

const WEIGHT = 'HKQuantityTypeIdentifierBodyMass';
/**
 * Seen in testing on iOS 26, not something Apple documents: asking for only one of
 * reading and writing a type dropped the other. So once food is on, weight is
 * always asked for both ways.
 */
const accessList = (foodOn: boolean) => ({ toRead: READ, toShare: foodOn ? [...WRITE, WEIGHT] as const : WRITE });

/** True when the sheet would ask about something new. Never opens it. */
export async function hasMoreToShare(foodOn: boolean): Promise<boolean> {
  if (Platform.OS === 'android') {
    return (await loadAndroid()).hasMoreToShareAndroid(foodOn);
  }
  try {
    const hk = await load();
    return (await hk.getRequestStatusForAuthorization(accessList(foodOn))) === hk.AuthorizationRequestStatus.shouldRequest;
  } catch {
    return false;
  }
}

/** Asks to add meals and weight. False when none of it was allowed; Apple does say so for writing. */
export async function requestFoodAccess(): Promise<boolean> {
  if (Platform.OS === 'android') {
    return (await loadAndroid()).requestFoodAccessAndroid();
  }
  const hk = await load();
  const types = FOOD_KEYS.map((key) => FOOD_TYPES[key].type);
  // Weight both ways: see `accessList`.
  await hk.requestAuthorization({ toRead: [WEIGHT], toShare: types });
  return types.some((type) => hk.authorizationStatusFor(type) === hk.AuthorizationStatus.sharingAuthorized);
}

export async function openHealthSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    await (await loadAndroid()).openHealthConnectSettingsAndroid();
    return;
  }
  try {
    await Linking.openURL('x-apple-health://');
  } catch {
    // Ignore unsupported runtime.
  }
}

/** One failed or unshared data type should never hide the others. */
async function optional<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch {
    return null;
  }
}

const WORKOUTS_AT_ONCE = 8;
type HealthKit = Awaited<ReturnType<typeof load>>;

/** How far back workouts may be read, on iOS 27 with limited history. Older builds of the library don't have the call. */
async function workoutsReadableFrom(hk: HealthKit): Promise<Date | null> {
  if (typeof hk.getEarliestAuthorizedSampleDates !== 'function') return null;
  const dates = await optional(hk.getEarliestAuthorizedSampleDates(['HKWorkoutTypeIdentifier']));
  const from = dates?.HKWorkoutTypeIdentifier;
  return from ? new Date(from) : null;
}

async function readWorkout(hk: HealthKit, item: Awaited<ReturnType<HealthKit['queryWorkoutSamples']>>[number]): Promise<HealthWorkout> {
  const activity = hk.WorkoutActivityType[item.workoutActivityType] ?? 'other';
  const [kcal, distance, heart] = await Promise.all([
    optional(item.getStatistic('HKQuantityTypeIdentifierActiveEnergyBurned', 'kcal')),
    optional(item.getStatistic('HKQuantityTypeIdentifierDistanceWalkingRunning', 'km')),
    optional(item.getStatistic('HKQuantityTypeIdentifierHeartRate', 'count/min')),
  ]);
  const seconds = item.duration.unit === 'min' ? item.duration.quantity * 60 : item.duration.quantity;
  // Only runs show an average, so only runs are checked. Garmin's high and low would make a made-up one.
  const average = activity === 'running' ? heart?.averageQuantity?.quantity : undefined;
  return {
    uuid: item.uuid,
    activity,
    start: item.startDate,
    end: item.endDate,
    minutes: seconds / 60,
    kcal: kcal?.sumQuantity?.quantity,
    distanceKm: distance?.sumQuantity?.quantity,
    avgHr: average !== undefined && (await isHeartRateDense(item.startDate, item.endDate)) ? average : undefined,
    source: item.sourceRevision.productType?.startsWith('Watch') ? 'Apple Watch' : sourceName(item.sourceRevision.source),
  };
}

export async function readHealth(since: Date, now = new Date()): Promise<HealthSnapshot> {
  if (Platform.OS === 'android') {
    return (await loadAndroid()).readHealthAndroid(since, now);
  }
  const hk = await load();
  const todayKey = getSgtDateKey(now);
  const today = new Date(`${todayKey}T00:00:00+08:00`);
  // Far enough back to hold a whole night, and yesterday's to tell them apart.
  const lastNight = new Date(`${addDaysToDateKey(todayKey, -1)}T12:00:00+08:00`);
  const ours = hk.currentAppSource().bundleIdentifier;

  const [found, steps, energy, resting, sleep, weights, readableFrom] = await Promise.all([
    hk.queryWorkoutSamples({ filter: { date: { startDate: since } }, limit: 0, ascending: true }),
    optional(hk.queryStatisticsForQuantity('HKQuantityTypeIdentifierStepCount', ['cumulativeSum'], { unit: 'count', filter: { date: { startDate: today, endDate: now } } })),
    optional(hk.queryStatisticsForQuantity('HKQuantityTypeIdentifierActiveEnergyBurned', ['cumulativeSum'], { unit: 'kcal', filter: { date: { startDate: today, endDate: now } } })),
    optional(hk.queryQuantitySamples('HKQuantityTypeIdentifierRestingHeartRate', { unit: 'count/min', limit: 1, ascending: false, filter: { date: { startDate: new Date(+now - 2 * DAY_MS) } } })),
    optional(hk.queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', { limit: 0, ascending: true, filter: { date: { startDate: lastNight, endDate: now } } })),
    optional(hk.queryQuantitySamples('HKQuantityTypeIdentifierBodyMass', { unit: 'kg', limit: 60, ascending: false, filter: { date: { startDate: since } } })),
    optional(workoutsReadableFrom(hk)),
  ]);

  const theirs = found.filter((item) => item.sourceRevision.source.bundleIdentifier !== ours);
  const workouts: HealthWorkout[] = [];
  // A few at a time: the first look back covers 90 days.
  for (let i = 0; i < theirs.length; i += WORKOUTS_AT_ONCE) {
    workouts.push(...(await Promise.all(theirs.slice(i, i + WORKOUTS_AT_ONCE).map((item) => readWorkout(hk, item)))));
  }

  const byDay = new Map<string, number>();
  for (const sample of weights ?? []) {
    // A weight we wrote is already in the log.
    if (sample.sourceRevision.source.bundleIdentifier === ours) continue;
    const dateKey = getSgtDateKey(sample.startDate);
    if (!byDay.has(dateKey)) byDay.set(dateKey, sample.quantity);
  }
  // The same rules as the Body view, so the two never disagree.
  const night = nightsFrom(
    (sleep ?? []).map((s) => ({
      start: s.startDate,
      end: s.endDate,
      value: Number(s.value),
      sourceId: s.sourceRevision.source.bundleIdentifier,
      source: sourceName(s.sourceRevision.source),
    })),
  ).find((n) => n.dateKey === todayKey);
  const whole = (value: number | undefined) => (value ? Math.round(value) : null);
  return {
    workouts,
    readableFrom,
    weights: [...byDay].map(([dateKey, kg]) => ({ dateKey, kg })),
    day: {
      dateKey: todayKey,
      steps: whole(steps?.sumQuantity?.quantity),
      activeKcal: whole(energy?.sumQuantity?.quantity),
      asleepMin: night?.asleepMin ?? null,
      restingHr: whole(resting?.[0]?.quantity),
    },
  };
}

/** Adds a workout logged here to Apple Health or Health Connect. Null when writing isn't allowed. */
export async function saveToHealth(session: WorkoutSession): Promise<string | null> {
  if (Platform.OS === 'android') {
    const track = hasRunTrack(session.id) ? getStagedRunTrack(session.id) : null;
    const uuid = await (await loadAndroid()).saveWorkoutAndroid(session, track);
    if (uuid && track) clearStagedRunTrack(session.id);
    return uuid;
  }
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
    : session.category === 'f45'
      ? (session.f45Metrics?.classType === 'Strength' ? type.functionalStrengthTraining : type.highIntensityIntervalTraining)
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

const HEALTH_ACTIVITY: Record<string, 'walking' | 'cycling' | 'swimming' | 'badminton' | 'soccer' | 'basketball' | 'tennis' | 'pickleball' | 'hiking' | 'yoga' | 'pilates' | 'highIntensityIntervalTraining' | 'climbing' | 'cardioDance' | 'boxing' | 'rowing' | 'elliptical' | 'stairs' | 'volleyball' | 'tableTennis' | 'squash' | 'barre' | 'martialArts' | 'paddleSports' | 'discSports' | 'rugby' | 'hockey' | 'skatingSports' | 'jumpRope' | 'golf' | 'taiChi' | undefined> = {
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
  Volleyball: 'volleyball',
  'Table tennis': 'tableTennis',
  Squash: 'squash',
  Barre: 'barre',
  'Martial arts': 'martialArts',
  'Dragon boat': 'paddleSports',
  Kayaking: 'paddleSports',
  Frisbee: 'discSports',
  'Touch rugby': 'rugby',
  Floorball: 'hockey',
  Skating: 'skatingSports',
  'Jump rope': 'jumpRope',
  Golf: 'golf',
  'Tai chi': 'taiChi',
};

export async function removeFromHealth(uuid: string): Promise<void> {
  await removeWorkoutFromHealth(uuid);
}
