/** Reads body measures from Apple Health or Health Connect, already added up per day so a year stays small. */
import { Platform } from 'react-native';
import { addDaysToDateKey, getSgtDateKey } from '../../db/repository';
import type { SourceDay } from './history';
import type { MetricId } from './metrics';
import type { HeartBucket, SleepSample } from './sleep';
import { sourceName } from '../../services/healthSource';

/** Sleep is read on its own, and the lowest heart rate asleep is worked out from it. */
export type ReadMetric = Exclude<MetricId, 'sleep' | 'sleepHr'>;

export interface BodyReader {
  /** One value per day and device, from the first day to now. */
  daily(id: ReadMetric, fromDay: string, now: Date): Promise<SourceDay[]>;
  sleep(from: Date, to: Date): Promise<SleepSample[]>;
  /** Average heart rate for each half hour. */
  heartRate(from: Date, to: Date): Promise<HeartBucket[]>;
}

/** Midnight in Singapore. */
export const sgtTime = (dateKey: string, hour = 0): Date => new Date(Date.parse(`${dateKey}T00:00:00+08:00`) + hour * 3_600_000);

interface Source {
  type:
    | 'HKQuantityTypeIdentifierRestingHeartRate' | 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN' | 'HKQuantityTypeIdentifierVO2Max'
    | 'HKQuantityTypeIdentifierWalkingHeartRateAverage' | 'HKQuantityTypeIdentifierHeartRateRecoveryOneMinute'
    | 'HKQuantityTypeIdentifierRespiratoryRate' | 'HKQuantityTypeIdentifierOxygenSaturation' | 'HKQuantityTypeIdentifierAppleSleepingWristTemperature'
    | 'HKQuantityTypeIdentifierBodyMass' | 'HKQuantityTypeIdentifierBodyFatPercentage' | 'HKQuantityTypeIdentifierLeanBodyMass' | 'HKQuantityTypeIdentifierWaistCircumference'
    | 'HKQuantityTypeIdentifierStepCount' | 'HKQuantityTypeIdentifierAppleExerciseTime' | 'HKQuantityTypeIdentifierActiveEnergyBurned';
  unit: string;
  /** sum: the day's total. average: over the day. latest: the last reading. */
  take: 'sum' | 'average' | 'latest';
  /** Apple stores percentages as 0 to 1. */
  times?: number;
  /** night: noon to noon, counted for the morning. halves: overnight and daytime kept apart. */
  day?: 'night' | 'halves';
}

export const SOURCES: Record<ReadMetric, Source> = {
  restingHr: { type: 'HKQuantityTypeIdentifierRestingHeartRate', unit: 'count/min', take: 'average' },
  hrv: { type: 'HKQuantityTypeIdentifierHeartRateVariabilitySDNN', unit: 'ms', take: 'average', day: 'halves' },
  vo2: { type: 'HKQuantityTypeIdentifierVO2Max', unit: 'ml/(kg*min)', take: 'average' },
  walkingHr: { type: 'HKQuantityTypeIdentifierWalkingHeartRateAverage', unit: 'count/min', take: 'average' },
  hrRecovery: { type: 'HKQuantityTypeIdentifierHeartRateRecoveryOneMinute', unit: 'count/min', take: 'average' },
  breathing: { type: 'HKQuantityTypeIdentifierRespiratoryRate', unit: 'count/min', take: 'average', day: 'night' },
  oxygen: { type: 'HKQuantityTypeIdentifierOxygenSaturation', unit: '%', take: 'average', times: 100 },
  wristTemp: { type: 'HKQuantityTypeIdentifierAppleSleepingWristTemperature', unit: 'degC', take: 'average', day: 'night' },
  weight: { type: 'HKQuantityTypeIdentifierBodyMass', unit: 'kg', take: 'latest' },
  bodyFat: { type: 'HKQuantityTypeIdentifierBodyFatPercentage', unit: '%', take: 'latest', times: 100 },
  leanMass: { type: 'HKQuantityTypeIdentifierLeanBodyMass', unit: 'kg', take: 'latest' },
  waist: { type: 'HKQuantityTypeIdentifierWaistCircumference', unit: 'cm', take: 'latest' },
  steps: { type: 'HKQuantityTypeIdentifierStepCount', unit: 'count', take: 'sum' },
  exercise: { type: 'HKQuantityTypeIdentifierAppleExerciseTime', unit: 'min', take: 'sum' },
  activeEnergy: { type: 'HKQuantityTypeIdentifierActiveEnergyBurned', unit: 'kcal', take: 'sum' },
};

/** Which day, and which half, a bucket starting here belongs to. */
export function dayOfBucket(start: Date, day: Source['day']): { dateKey: string; night?: boolean } {
  if (day === 'night') return { dateKey: addDaysToDateKey(getSgtDateKey(start), 1) };
  if (day === 'halves') {
    const overnight = getSgtDateKey(new Date(+start + 12 * 3_600_000)) !== getSgtDateKey(start);
    return { dateKey: overnight ? addDaysToDateKey(getSgtDateKey(start), 1) : getSgtDateKey(start), night: overnight };
  }
  return { dateKey: getSgtDateKey(start) };
}

const load = () => import('@kingstinct/react-native-healthkit');

const health: BodyReader = {
  async daily(id, fromDay, now) {
    const hk = await load();
    const { type, unit, take, times = 1, day } = SOURCES[id];
    // Hours, not days: Singapore has no clock changes, but the phone may be set to a place that does.
    const anchor = day === 'night' ? sgtTime(fromDay, -12) : day === 'halves' ? sgtTime(fromDay, -2) : sgtTime(fromDay);
    const every = { hour: day === 'halves' ? 12 : 24 };
    const options = { unit, filter: { date: { startDate: anchor, endDate: now } } } as const;
    if (take === 'sum') {
      // Apple counts a walk once here, even when the phone and the watch both saw it.
      const buckets = await hk.queryStatisticsCollectionForQuantity(type, ['cumulativeSum'], anchor, every, options);
      return buckets.flatMap((bucket) =>
        bucket.sumQuantity && bucket.startDate
          ? [{
              ...dayOfBucket(bucket.startDate, day),
              value: bucket.sumQuantity.quantity * times,
              sourceId: 'all',
              source: [...new Set(bucket.sources.map(sourceName))].join(' and '),
            }]
          : [],
      );
    }
    const buckets = await hk.queryStatisticsCollectionForQuantitySeparateBySource(type, [take === 'latest' ? 'mostRecent' : 'discreteAverage'], anchor, every, options);
    return buckets.flatMap((bucket) => {
      const quantity = take === 'latest' ? bucket.mostRecentQuantity : bucket.averageQuantity;
      return quantity && bucket.startDate
        ? [{
            ...dayOfBucket(bucket.startDate, day),
            value: quantity.quantity * times,
            sourceId: bucket.source.bundleIdentifier,
            source: sourceName(bucket.source),
          }]
        : [];
    });
  },

  async sleep(from, to) {
    const hk = await load();
    const samples = await hk.queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', {
      limit: 0,
      ascending: true,
      filter: { date: { startDate: from, endDate: to } },
    });
    return samples.map((sample) => ({
      start: sample.startDate,
      end: sample.endDate,
      value: Number(sample.value),
      sourceId: sample.sourceRevision.source.bundleIdentifier,
      source: sourceName(sample.sourceRevision.source),
    }));
  },

  async heartRate(from, to) {
    const hk = await load();
    const buckets = await hk.queryStatisticsCollectionForQuantitySeparateBySource('HKQuantityTypeIdentifierHeartRate', ['discreteAverage'], from, { minute: 30 }, {
      unit: 'count/min',
      filter: { date: { startDate: from, endDate: to } },
    });
    return buckets.flatMap((bucket) =>
      bucket.averageQuantity && bucket.startDate
        ? [{ start: bucket.startDate, value: bucket.averageQuantity.quantity, sourceId: bucket.source.bundleIdentifier, source: sourceName(bucket.source) }]
        : [],
    );
  },
};

const lazyAndroidBodyReader: BodyReader = {
  async daily(id, fromDay, now) {
    return (await import('../../services/healthAndroid')).androidBodyReader.daily(id, fromDay, now);
  },
  async sleep(from, to) {
    return (await import('../../services/healthAndroid')).androidBodyReader.sleep(from, to);
  },
  async heartRate(from, to) {
    return (await import('../../services/healthAndroid')).androidBodyReader.heartRate(from, to);
  },
};

let override: BodyReader | null = null;
export const bodyReader = (): BodyReader => override ?? (Platform.OS === 'android' ? lazyAndroidBodyReader : health);
/** For tests and the simulator's sample data. Nothing in the app itself calls this. */
export function setBodyReader(reader: BodyReader | null): void {
  override = reader;
}
