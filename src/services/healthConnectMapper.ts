/**
 * Pure mappers and bucketing helpers between Otterly Fit types and Android Health Connect records.
 * Zero native imports so Jest can test every conversion directly.
 */
import { addDaysToDateKey, getSgtClock, getSgtDateKey } from '../db/repository';
import type { SourceDay } from '../features/body/history';
import type { ReadMetric } from '../features/body/reader';
import { SLEEP_VALUE, type HeartBucket, type SleepSample } from '../features/body/sleep';
import type { WorkoutSession } from '../types';
import type { HealthEntry } from './healthFood';

export const OUR_ANDROID_PACKAGE = 'com.emmannyyy.caloriekaki';

/** Health Connect does not have direct equivalents for these Apple Health metrics. */
export const UNSUPPORTED_ANDROID_METRICS: ReadonlySet<ReadMetric> = new Set<ReadMetric>([
  'walkingHr',
  'hrRecovery',
  'waist',
  'exercise',
]);

const KNOWN_ANDROID_SOURCES: ReadonlyArray<readonly [string, string]> = [
  ['com.sec.android.app.shealth', 'Samsung Health'],
  ['com.fitbit.FitbitMobile', 'Fitbit'],
  ['com.google.android.apps.fitness', 'Google Fit'],
  ['com.garmin.android.apps.connectmobile', 'Garmin Connect'],
  ['com.garmin', 'Garmin Connect'],
  ['com.whoop.android', 'WHOOP'],
  ['com.ouraring.oura', 'Oura'],
  ['com.polar.beat', 'Polar'],
  ['com.polar.flow', 'Polar'],
  ['com.huami.watch.hmwatchmanager', 'Zepp'],
  ['com.coros.coros', 'COROS'],
  ['com.strava', 'Strava'],
  [OUR_ANDROID_PACKAGE, 'Otterly Fit'],
];

export function androidSourceName(packageName?: string): string {
  if (!packageName) return 'Health Connect';
  for (const [prefix, label] of KNOWN_ANDROID_SOURCES) {
    if (packageName === prefix || packageName.startsWith(`${prefix}.`)) return label;
  }
  if (packageName.startsWith('com.garmin')) return 'Garmin Connect';
  const last = packageName.split('.').filter(Boolean).pop();
  if (!last) return packageName;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

const STRENGTH_TYPES = new Set<number>([
  1, 3, 6, 7, 13, 15, 17, 18, 19, 20, 21, 22, 23, 24, 42, 43, 49, 67, 70, 81,
]);

export function exerciseTypeToActivity(exerciseType: number): string {
  if (exerciseType === 56 || exerciseType === 57) return 'running';
  if (exerciseType === 79) return 'walking';
  if (exerciseType === 8 || exerciseType === 9) return 'cycling';
  if (exerciseType === 73 || exerciseType === 74) return 'swimming';
  if (STRENGTH_TYPES.has(exerciseType)) return 'traditionalStrengthTraining';
  if (exerciseType === 36 || exerciseType === 10 || exerciseType === 12 || exerciseType === 40) {
    return 'highIntensityIntervalTraining';
  }
  switch (exerciseType) {
    case 2:
      return 'badminton';
    case 64:
      return 'soccer';
    case 5:
      return 'basketball';
    case 76:
      return 'tennis';
    case 37:
      return 'hiking';
    case 83:
      return 'yoga';
    case 48:
      return 'pilates';
    case 51:
      return 'climbing';
    case 16:
      return 'cardioDance';
    case 11:
    case 44:
      return 'boxing';
    case 53:
    case 54:
      return 'rowing';
    case 25:
      return 'elliptical';
    case 68:
    case 69:
      return 'stairs';
    default:
      return 'other';
  }
}

const OTHER_ACTIVITY_TO_EXERCISE_TYPE: Record<string, number> = {
  Walk: 79,
  Cycling: 8,
  Swimming: 74,
  Badminton: 2,
  Football: 64,
  Basketball: 5,
  Tennis: 76,
  Pickleball: 0,
  Hiking: 37,
  Yoga: 83,
  Pilates: 48,
  HIIT: 36,
  Climbing: 51,
  Dance: 16,
  Boxing: 11,
  Rowing: 54,
  Elliptical: 25,
  Stairs: 69,
  Volleyball: 78,
  'Table tennis': 75,
  Squash: 66,
  'Martial arts': 44,
  'Dragon boat': 46,
  Kayaking: 46,
  Frisbee: 31,
  'Touch rugby': 55,
  Skating: 60,
  Golf: 32,
};

export function sessionToExerciseType(session: Pick<WorkoutSession, 'category' | 'activity' | 'f45Metrics'>): number {
  if (session.category === 'running') return 56;
  if (session.category === 'gym') return 70;
  if (session.category === 'revel') return 9;
  if (session.category === 'f45') {
    return session.f45Metrics?.classType === 'Strength' ? 70 : 36;
  }
  if (session.category === 'hyrox' || session.category === 'bft' || session.category === 'ippt') {
    return 36;
  }
  if (session.category === 'other' && session.activity) {
    return OTHER_ACTIVITY_TO_EXERCISE_TYPE[session.activity] ?? 0;
  }
  return 0;
}

const SLEEP_STAGE_MAP: Record<number, number | undefined> = {
  1: SLEEP_VALUE.awake,
  2: SLEEP_VALUE.asleep,
  4: SLEEP_VALUE.core,
  5: SLEEP_VALUE.deep,
  6: SLEEP_VALUE.rem,
};

export interface RawSleepSession {
  startTime: string;
  endTime: string;
  stages?: ReadonlyArray<{ startTime: string; endTime: string; stage: number }>;
  metadata?: { dataOrigin?: string };
}

export function mapSleepSessionToSamples(session: RawSleepSession): SleepSample[] {
  const sourceId = session.metadata?.dataOrigin ?? 'unknown';
  const source = androidSourceName(session.metadata?.dataOrigin);
  if (session.stages && session.stages.length > 0) {
    return session.stages.flatMap((stage) => {
      const value = SLEEP_STAGE_MAP[stage.stage];
      if (value === undefined) return [];
      const start = new Date(stage.startTime);
      const end = new Date(stage.endTime);
      if (!(end > start)) return [];
      return [{ start, end, value, sourceId, source }];
    });
  }
  const start = new Date(session.startTime);
  const end = new Date(session.endTime);
  if (!(end > start)) return [];
  return [{ start, end, value: SLEEP_VALUE.asleep, sourceId, source }];
}

function inferHcMealType(at: Date): number {
  const { hour } = getSgtClock(at);
  if (hour >= 5 && hour <= 10) return 1; // BREAKFAST
  if (hour >= 11 && hour <= 14) return 2; // LUNCH
  if (hour >= 17 && hour <= 21) return 3; // DINNER
  return 4; // SNACK
}

export interface HcNutritionRecordPayload {
  recordType: 'Nutrition';
  startTime: string;
  endTime: string;
  mealType: number;
  name?: string;
  energy?: { value: number; unit: 'kilocalories' };
  protein?: { value: number; unit: 'grams' };
  totalCarbohydrate?: { value: number; unit: 'grams' };
  totalFat?: { value: number; unit: 'grams' };
  dietaryFiber?: { value: number; unit: 'grams' };
  sugar?: { value: number; unit: 'grams' };
  sodium?: { value: number; unit: 'milligrams' };
  metadata: {
    clientRecordId: string;
    clientRecordVersion: number;
    recordingMethod: 3;
  };
}

export function mapNutritionRecord(entry: HealthEntry, version: number): HcNutritionRecordPayload {
  const at = new Date(entry.at);
  const v = entry.values;
  return {
    recordType: 'Nutrition',
    startTime: at.toISOString(),
    endTime: new Date(at.getTime() + 60_000).toISOString(),
    mealType: inferHcMealType(at),
    ...(entry.name ? { name: entry.name } : {}),
    ...(v.kcal !== undefined ? { energy: { value: v.kcal, unit: 'kilocalories' } } : {}),
    ...(v.protein !== undefined ? { protein: { value: v.protein, unit: 'grams' } } : {}),
    ...(v.carbs !== undefined ? { totalCarbohydrate: { value: v.carbs, unit: 'grams' } } : {}),
    ...(v.fat !== undefined ? { totalFat: { value: v.fat, unit: 'grams' } } : {}),
    ...(v.fibre !== undefined ? { dietaryFiber: { value: v.fibre, unit: 'grams' } } : {}),
    ...(v.sugar !== undefined ? { sugar: { value: v.sugar, unit: 'grams' } } : {}),
    ...(v.sodium !== undefined ? { sodium: { value: v.sodium, unit: 'milligrams' } } : {}),
    metadata: {
      clientRecordId: `otterlyfit:${entry.id}`,
      clientRecordVersion: version,
      recordingMethod: 3,
    },
  };
}

export interface HcWeightRecordPayload {
  recordType: 'Weight';
  time: string;
  weight: { value: number; unit: 'kilograms' };
  metadata: {
    clientRecordId: string;
    clientRecordVersion: number;
    recordingMethod: 3;
  };
}

export function mapWeightRecord(
  entry: Pick<HealthEntry, 'id' | 'at'>,
  weightKg: number,
  version: number,
): HcWeightRecordPayload {
  const at = new Date(entry.at);
  return {
    recordType: 'Weight',
    time: at.toISOString(),
    weight: { value: weightKg, unit: 'kilograms' },
    metadata: {
      clientRecordId: `otterlyfit:${entry.id}`,
      clientRecordVersion: version,
      recordingMethod: 3,
    },
  };
}

export interface TimestampedValue {
  time: Date;
  value: number;
  sourceId: string;
  source: string;
}

export function dayKeyForSample(
  time: Date,
  day?: 'night' | 'halves',
): { dateKey: string; night?: boolean } {
  const dateKey = getSgtDateKey(time);
  const { hour } = getSgtClock(time);
  if (day === 'night') {
    return { dateKey: hour >= 12 ? addDaysToDateKey(dateKey, 1) : dateKey };
  }
  if (day === 'halves') {
    if (hour >= 22) return { dateKey: addDaysToDateKey(dateKey, 1), night: true };
    if (hour < 10) return { dateKey, night: true };
    return { dateKey, night: false };
  }
  return { dateKey };
}

export function bucketDailySamples(
  samples: readonly TimestampedValue[],
  options: { take: 'sum' | 'average' | 'latest'; day?: 'night' | 'halves' },
): SourceDay[] {
  const { take, day } = options;
  if (take === 'sum') {
    const groups = new Map<
      string,
      { dateKey: string; night?: boolean; sum: number; sources: Set<string> }
    >();
    for (const s of samples) {
      if (!Number.isFinite(s.value)) continue;
      const bucket = dayKeyForSample(s.time, day);
      const key = `${bucket.dateKey}|${bucket.night ?? ''}`;
      const existing = groups.get(key) ?? {
        ...bucket,
        sum: 0,
        sources: new Set<string>(),
      };
      existing.sum += s.value;
      existing.sources.add(s.source);
      groups.set(key, existing);
    }
    return [...groups.values()].map((g) => ({
      dateKey: g.dateKey,
      ...(g.night !== undefined ? { night: g.night } : {}),
      value: g.sum,
      sourceId: 'all',
      source: [...g.sources].join(' and '),
    }));
  }

  const groups = new Map<
    string,
    {
      dateKey: string;
      night?: boolean;
      sourceId: string;
      source: string;
      sum: number;
      count: number;
      latestMs: number;
      latestVal: number;
    }
  >();

  for (const s of samples) {
    if (!Number.isFinite(s.value)) continue;
    const bucket = dayKeyForSample(s.time, day);
    const key = `${bucket.dateKey}|${bucket.night ?? ''}|${s.sourceId}`;
    const ms = s.time.getTime();
    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, {
        ...bucket,
        sourceId: s.sourceId,
        source: s.source,
        sum: s.value,
        count: 1,
        latestMs: ms,
        latestVal: s.value,
      });
    } else {
      existing.sum += s.value;
      existing.count += 1;
      if (ms >= existing.latestMs) {
        existing.latestMs = ms;
        existing.latestVal = s.value;
      }
    }
  }

  return [...groups.values()].map((g) => ({
    dateKey: g.dateKey,
    ...(g.night !== undefined ? { night: g.night } : {}),
    value: take === 'latest' ? g.latestVal : g.sum / g.count,
    sourceId: g.sourceId,
    source: g.source,
  }));
}

const HALF_HOUR_MS = 30 * 60_000;

export function bucketHeartRateHalfHours(
  records: ReadonlyArray<{
    samples: ReadonlyArray<{ time: string; beatsPerMinute: number }>;
    metadata?: { dataOrigin?: string };
  }>,
): HeartBucket[] {
  const groups = new Map<
    string,
    { startMs: number; sourceId: string; source: string; sum: number; count: number }
  >();
  for (const record of records) {
    const sourceId = record.metadata?.dataOrigin ?? 'unknown';
    const source = androidSourceName(record.metadata?.dataOrigin);
    for (const sample of record.samples ?? []) {
      const bpm = sample.beatsPerMinute;
      if (!Number.isFinite(bpm) || bpm <= 0) continue;
      const ms = Date.parse(sample.time);
      if (!Number.isFinite(ms)) continue;
      const startMs = Math.floor(ms / HALF_HOUR_MS) * HALF_HOUR_MS;
      const key = `${sourceId}|${startMs}`;
      const existing = groups.get(key);
      if (existing) {
        existing.sum += bpm;
        existing.count += 1;
      } else {
        groups.set(key, { startMs, sourceId, source, sum: bpm, count: 1 });
      }
    }
  }
  return [...groups.values()]
    .sort((a, b) => a.startMs - b.startMs)
    .map((g) => ({
      start: new Date(g.startMs),
      value: g.sum / g.count,
      sourceId: g.sourceId,
      source: g.source,
    }));
}
