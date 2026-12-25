/**
 * Android Health Connect backend. Mirrors the iOS Apple Health interface in
 * `health.ts`, `healthRun.ts`, `healthWriter.ts`, and `features/body/reader.ts`.
 * Nothing read from Health Connect leaves the phone.
 */
import { Linking } from 'react-native';
import { addDaysToDateKey, getSgtDateKey } from '../db/repository';
import type { BodyReader, ReadMetric } from '../features/body/reader';
import { sgtTime } from '../features/body/reader';
import { nightsFrom } from '../features/body/sleep';
import {
  bucketHeart,
  chooseMaxHr,
  summariseHeart,
  sustainedPeak,
  type HeartSample,
} from '../features/running/engine/heart';
import type { RecordedRun, RunBody, RunTrack } from '../features/running/types';
import type { WorkoutSession } from '../types';
import type { HealthDay, HealthSnapshot } from './health';
import {
  androidSourceName,
  bucketDailySamples,
  bucketHeartRateHalfHours,
  exerciseTypeToActivity,
  mapNutritionRecord,
  mapSleepSessionToSamples,
  mapWeightRecord,
  OUR_ANDROID_PACKAGE,
  sessionToExerciseType,
  UNSUPPORTED_ANDROID_METRICS,
  type TimestampedValue,
} from './healthConnectMapper';
import type { HealthWorkout } from './healthMerge';
import type { FoodStore } from './healthWriter';

type HC = typeof import('react-native-health-connect');
type HcPermission = Parameters<HC['requestPermission']>[0][number];
type HcRecordType = Parameters<HC['readRecords']>[0];
type HcRecordInput = Parameters<HC['insertRecords']>[0][number];

const DAY_MS = 86_400_000;
const WORKOUTS_AT_ONCE = 8;
const MIN_DIFFERENT_MINUTES = 4;
const ROUTE_ACCURACY_M = 30;
const DISTANCE_PIECE_MS = 60_000;
const YEAR_MS = 365 * DAY_MS;

const load = () => import('react-native-health-connect');

let initPromise: Promise<boolean> | null = null;

async function ensureInitialized(): Promise<HC | null> {
  try {
    const hc = await load();
    const status = await hc.getSdkStatus();
    if (status !== hc.SdkAvailabilityStatus.SDK_AVAILABLE) return null;
    if (!initPromise) {
      initPromise = hc.initialize().catch(() => {
        initPromise = null;
        return false;
      });
    }
    const ok = await initPromise;
    if (!ok) {
      initPromise = null;
      return null;
    }
    return hc;
  } catch {
    return null;
  }
}

const READ_TYPES: ReadonlyArray<HcRecordType> = [
  'ExerciseSession',
  'Steps',
  'ActiveCaloriesBurned',
  'Distance',
  'HeartRate',
  'RestingHeartRate',
  'HeartRateVariabilityRmssd',
  'Vo2Max',
  'RespiratoryRate',
  'OxygenSaturation',
  'SkinTemperature',
  'SleepSession',
  'Weight',
  'BodyFat',
  'LeanBodyMass',
  'ElevationGained',
];

const BASE_PERMISSIONS: HcPermission[] = [
  ...READ_TYPES.map((recordType) => ({ accessType: 'read' as const, recordType })),
  { accessType: 'write', recordType: 'ExerciseSession' },
  { accessType: 'write', recordType: 'ActiveCaloriesBurned' },
  { accessType: 'write', recordType: 'Distance' },
  { accessType: 'write', recordType: 'ExerciseRoute' },
];

const FOOD_PERMISSIONS: HcPermission[] = [
  { accessType: 'write', recordType: 'Nutrition' },
  { accessType: 'write', recordType: 'Weight' },
  { accessType: 'read', recordType: 'Weight' },
];

function hasPermission(
  granted: ReadonlyArray<{ accessType: string; recordType: string }>,
  accessType: 'read' | 'write',
  recordType: string,
): boolean {
  return granted.some((p) => p.accessType === accessType && p.recordType === recordType);
}

async function optional<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}

async function readAllRecords<T extends HcRecordType>(
  hc: HC,
  recordType: T,
  startTime: Date,
  endTime: Date,
  dataOriginFilter?: string[],
): Promise<Awaited<ReturnType<HC['readRecords']>>['records']> {
  const out: Array<unknown> = [];
  let pageToken: string | undefined;
  do {
    const res = await hc.readRecords(recordType, {
      timeRangeFilter: {
        operator: 'between',
        startTime: startTime.toISOString(),
        endTime: endTime.toISOString(),
      },
      ...(dataOriginFilter ? { dataOriginFilter } : {}),
      pageSize: 1000,
      ...(pageToken ? { pageToken } : {}),
    });
    out.push(...res.records);
    pageToken = res.pageToken;
  } while (pageToken);
  return out as Awaited<ReturnType<HC['readRecords']>>['records'];
}

function distancePiecesLocal(track: RunTrack): Array<{ startMs: number; endMs: number; metres: number }> {
  type Piece = { startMs: number; endMs: number; metres: number };
  const pieces: Piece[] = [];
  let open: Piece | null = null;
  const close = () => {
    if (open && open.metres > 0 && open.endMs > open.startMs) pieces.push(open);
    open = null;
  };
  for (let i = 1; i < track.points.length; i += 1) {
    const a = track.points[i - 1];
    const b = track.points[i];
    const metres = b.cumulativeDistanceM - a.cumulativeDistanceM;
    const pause = track.pauses.find((p) => p.startMs < b.timestampMs && p.endMs > a.timestampMs);
    if (pause) close();
    if (metres <= 0) continue;
    const current = open as Piece | null;
    const from: number = current
      ? current.endMs
      : Math.max(a.timestampMs, Math.min(b.timestampMs - 1, pause?.endMs ?? 0));
    const start = Math.max(track.startMs, from);
    const end = Math.min(track.endMs, b.timestampMs);
    if (end <= start) continue;
    open = current
      ? { startMs: current.startMs, endMs: end, metres: current.metres + metres }
      : { startMs: start, endMs: end, metres };
    if (open.endMs - open.startMs >= DISTANCE_PIECE_MS) close();
  }
  close();
  return pieces;
}

function cadenceFromMinutes(
  minutes: ReadonlyArray<{ startMs: number; steps: number }>,
  run: Pick<RecordedRun, 'pauses' | 'endedAt'>,
): number | undefined {
  const whole = minutes
    .filter((m) => m.startMs + 60_000 <= Date.parse(run.endedAt))
    .filter((m) => !(run.pauses ?? []).some((p) => p.startMs < m.startMs + 60_000 && p.endMs > m.startMs))
    .map((m) => m.steps)
    .sort((a, b) => a - b);
  if (whole.length < 3) return undefined;
  const typical = Math.round(whole[Math.floor(whole.length / 2)]);
  return typical >= 80 && typical <= 230 ? typical : undefined;
}

export async function isHealthAvailableAndroid(): Promise<boolean> {
  return (await ensureInitialized()) !== null;
}

let lastAccessDenied = false;

export function wasLastHealthAccessDeniedAndroid(): boolean {
  return lastAccessDenied;
}

export async function requestHealthAccessAndroid(foodOn: boolean): Promise<boolean> {
  lastAccessDenied = false;
  const hc = await ensureInitialized();
  if (!hc) return false;
  const wanted: HcPermission[] = foodOn
    ? [...BASE_PERMISSIONS, ...FOOD_PERMISSIONS]
    : BASE_PERMISSIONS;
  try {
    const granted = await hc.requestPermission(wanted);
    if (granted.length === 0) lastAccessDenied = true;
    return granted.length > 0;
  } catch {
    // Older Health Connect versions may reject ExerciseRoute; retry without it.
    const fallback = wanted.filter((p) => p.recordType !== 'ExerciseRoute');
    try {
      const granted = await hc.requestPermission(fallback);
      if (granted.length === 0) lastAccessDenied = true;
      return granted.length > 0;
    } catch {
      return false;
    }
  }
}

export async function hasMoreToShareAndroid(foodOn: boolean): Promise<boolean> {
  const hc = await ensureInitialized();
  if (!hc) return false;
  try {
    const granted = await hc.getGrantedPermissions();
    const expected = foodOn ? [...BASE_PERMISSIONS, ...FOOD_PERMISSIONS] : BASE_PERMISSIONS;
    return expected.some((p) => !hasPermission(granted, p.accessType, p.recordType));
  } catch {
    return false;
  }
}

export async function requestFoodAccessAndroid(): Promise<boolean> {
  const hc = await ensureInitialized();
  if (!hc) return false;
  try {
    const granted = await hc.requestPermission(FOOD_PERMISSIONS);
    return (
      hasPermission(granted, 'write', 'Nutrition') ||
      hasPermission(granted, 'write', 'Weight')
    );
  } catch {
    return false;
  }
}

export async function openHealthConnectSettingsAndroid(): Promise<void> {
  try {
    const hc = await load();
    hc.openHealthConnectSettings();
  } catch {
    try {
      await Linking.openSettings();
    } catch {
      // Ignore if Settings cannot be opened.
    }
  }
}

async function readHeartSamples(hc: HC, startMs: number, endMs: number): Promise<HeartSample[]> {
  const records = (await optional(() =>
    readAllRecords(hc, 'HeartRate', new Date(startMs), new Date(endMs)),
  )) as Array<{
    samples: Array<{ time: string; beatsPerMinute: number }>;
    metadata?: { dataOrigin?: string };
  }> | null;
  if (!records) return [];

  const byOrigin = new Map<string, HeartSample[]>();
  for (const record of records) {
    const origin = record.metadata?.dataOrigin ?? 'unknown';
    const list = byOrigin.get(origin) ?? [];
    for (const s of record.samples ?? []) {
      const t = Date.parse(s.time);
      if (Number.isFinite(t) && Number.isFinite(s.beatsPerMinute) && s.beatsPerMinute > 0) {
        list.push({ startMs: t, endMs: t, bpm: s.beatsPerMinute });
      }
    }
    byOrigin.set(origin, list);
  }
  const best = [...byOrigin.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  return best.sort((a, b) => a.startMs - b.startMs);
}

export async function isHeartRateDenseAndroid(startDate: Date, endDate: Date): Promise<boolean> {
  const hc = await ensureInitialized();
  if (!hc) return false;
  const samples = await readHeartSamples(hc, +startDate, +endDate);
  if (samples.length === 0) return false;
  const byMinute = new Map<number, { sum: number; count: number }>();
  for (const s of samples) {
    const minute = Math.floor(s.startMs / 60_000);
    const prev = byMinute.get(minute) ?? { sum: 0, count: 0 };
    prev.sum += s.bpm;
    prev.count += 1;
    byMinute.set(minute, prev);
  }
  const values = [...byMinute.values()].map((m) => (m.sum / m.count).toFixed(2));
  const durationMin = Math.max(1, (+endDate - +startDate) / 60_000);
  return (
    values.length >= 0.7 * durationMin &&
    new Set(values).size >= Math.min(MIN_DIFFERENT_MINUTES, Math.floor(durationMin))
  );
}

export async function readHealthAndroid(since: Date, now = new Date()): Promise<HealthSnapshot> {
  const hc = await ensureInitialized();
  const todayKey = getSgtDateKey(now);
  const emptyDay: HealthDay = {
    dateKey: todayKey,
    steps: null,
    activeKcal: null,
    asleepMin: null,
    restingHr: null,
  };
  if (!hc) return { workouts: [], readableFrom: null, day: emptyDay, weights: [] };

  const today = new Date(`${todayKey}T00:00:00+08:00`);
  const lastNight = new Date(`${addDaysToDateKey(todayKey, -1)}T12:00:00+08:00`);

  const [sessions, stepsAgg, energyAgg, restingRecs, sleepRecs, weightRecs] = await Promise.all([
    optional(() => readAllRecords(hc, 'ExerciseSession', since, now)),
    optional(() =>
      hc.aggregateRecord({
        recordType: 'Steps',
        timeRangeFilter: { operator: 'between', startTime: today.toISOString(), endTime: now.toISOString() },
      }),
    ),
    optional(() =>
      hc.aggregateRecord({
        recordType: 'ActiveCaloriesBurned',
        timeRangeFilter: { operator: 'between', startTime: today.toISOString(), endTime: now.toISOString() },
      }),
    ),
    optional(() =>
      readAllRecords(hc, 'RestingHeartRate', new Date(+now - 2 * DAY_MS), now),
    ),
    optional(() => readAllRecords(hc, 'SleepSession', lastNight, now)),
    optional(() => readAllRecords(hc, 'Weight', since, now)),
  ]);

  const rawSessions = (sessions ?? []) as Array<{
    startTime: string;
    endTime: string;
    exerciseType: number;
    metadata?: { id?: string; dataOrigin?: string };
  }>;
  const theirs = rawSessions.filter((item) => item.metadata?.dataOrigin !== OUR_ANDROID_PACKAGE);

  const readWorkout = async (item: (typeof theirs)[number]): Promise<HealthWorkout> => {
    const start = new Date(item.startTime);
    const end = new Date(item.endTime);
    const activity = exerciseTypeToActivity(item.exerciseType);
    const timeRangeFilter = {
      operator: 'between' as const,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
    };
    const [kcal, distance, hrAgg] = await Promise.all([
      optional(() => hc.aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter })),
      optional(() => hc.aggregateRecord({ recordType: 'Distance', timeRangeFilter })),
      activity === 'running'
        ? optional(() => hc.aggregateRecord({ recordType: 'HeartRate', timeRangeFilter }))
        : Promise.resolve(null),
    ]);
    const avgHrRaw = hrAgg?.BPM_AVG;
    const avgHr =
      activity === 'running' &&
      typeof avgHrRaw === 'number' &&
      avgHrRaw > 0 &&
      (await isHeartRateDenseAndroid(start, end))
        ? avgHrRaw
        : undefined;
    return {
      uuid: item.metadata?.id ?? `${item.metadata?.dataOrigin ?? 'hc'}:${item.startTime}`,
      activity,
      start,
      end,
      minutes: Math.max(0, (+end - +start) / 60_000),
      kcal: kcal?.ACTIVE_CALORIES_TOTAL?.inKilocalories,
      distanceKm:
        distance?.DISTANCE?.inKilometers ??
        (distance?.DISTANCE?.inMeters !== undefined ? distance.DISTANCE.inMeters / 1000 : undefined),
      avgHr,
      source: androidSourceName(item.metadata?.dataOrigin),
    };
  };

  const workouts: HealthWorkout[] = [];
  for (let i = 0; i < theirs.length; i += WORKOUTS_AT_ONCE) {
    workouts.push(...(await Promise.all(theirs.slice(i, i + WORKOUTS_AT_ONCE).map(readWorkout))));
  }

  const rawWeights = (weightRecs ?? []) as Array<{
    time: string;
    weight: { inKilograms: number };
    metadata?: { dataOrigin?: string };
  }>;
  rawWeights.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const byDay = new Map<string, number>();
  for (const sample of rawWeights) {
    if (sample.metadata?.dataOrigin === OUR_ANDROID_PACKAGE) continue;
    const dateKey = getSgtDateKey(new Date(sample.time));
    if (!byDay.has(dateKey)) byDay.set(dateKey, sample.weight.inKilograms);
  }

  const rawSleep = (sleepRecs ?? []) as Array<{
    startTime: string;
    endTime: string;
    stages?: Array<{ startTime: string; endTime: string; stage: number }>;
    metadata?: { dataOrigin?: string };
  }>;
  const night = nightsFrom(rawSleep.flatMap(mapSleepSessionToSamples)).find((n) => n.dateKey === todayKey);

  const rawResting = (restingRecs ?? []) as Array<{ time: string; beatsPerMinute: number }>;
  rawResting.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const whole = (value: number | undefined) => (value && Number.isFinite(value) ? Math.round(value) : null);

  return {
    workouts,
    readableFrom: null,
    weights: [...byDay].map(([dateKey, kg]) => ({ dateKey, kg })),
    day: {
      dateKey: todayKey,
      steps: whole(stepsAgg?.COUNT_TOTAL),
      activeKcal: whole(energyAgg?.ACTIVE_CALORIES_TOTAL?.inKilocalories),
      asleepMin: night?.asleepMin ?? null,
      restingHr: whole(rawResting[0]?.beatsPerMinute),
    },
  };
}

export async function saveWorkoutAndroid(
  session: WorkoutSession,
  track?: RunTrack | null,
): Promise<string | null> {
  const hc = await ensureInitialized();
  if (!hc) return null;
  const granted = await optional(() => hc.getGrantedPermissions());
  if (!granted || !hasPermission(granted, 'write', 'ExerciseSession')) return null;

  const canWriteEnergy = hasPermission(granted, 'write', 'ActiveCaloriesBurned');
  const canWriteDistance = hasPermission(granted, 'write', 'Distance');
  const canWriteRoute = hasPermission(granted, 'write', 'ExerciseRoute');

  const isRecordedRun = Boolean(track && session.runMetrics && track.endMs > track.startMs);
  const start = isRecordedRun ? new Date(track!.startMs) : new Date(Date.parse(session.loggedAt) - session.durationMin * 60_000);
  const end = isRecordedRun ? new Date(track!.endMs) : new Date(session.loggedAt);
  const clientRecordId = `otterlyfit:workout:${session.id}`;
  const version = Math.max(Date.now(), 1);

  const routePoints =
    isRecordedRun && canWriteRoute
      ? track!.points
          .filter(
            (p) =>
              p.timestampMs >= track!.startMs &&
              p.timestampMs <= track!.endMs &&
              (p.accuracyM ?? 10) <= ROUTE_ACCURACY_M,
          )
          .map((p) => ({
            time: new Date(p.timestampMs).toISOString(),
            latitude: p.lat,
            longitude: p.lng,
            horizontalAccuracy: {
              value: p.accuracyM && p.accuracyM > 0 ? p.accuracyM : 10,
              unit: 'meters' as const,
            },
            ...(p.altitudeM != null && Number.isFinite(p.altitudeM)
              ? { altitude: { value: p.altitudeM, unit: 'meters' as const } }
              : {}),
            ...(p.verticalAccuracyM != null && Number.isFinite(p.verticalAccuracyM)
              ? { verticalAccuracy: { value: Math.max(1, p.verticalAccuracyM), unit: 'meters' as const } }
              : {}),
          }))
      : [];

  const baseSessionRecord: HcRecordInput = {
    recordType: 'ExerciseSession',
    exerciseType: isRecordedRun ? 56 : sessionToExerciseType(session),
    title: session.title,
    startTime: start.toISOString(),
    endTime: end.toISOString(),
    ...(routePoints.length >= 2 ? { exerciseRoute: { route: routePoints } } : {}),
    metadata: {
      clientRecordId,
      clientRecordVersion: version,
      recordingMethod: isRecordedRun ? 1 : 3,
    },
  };

  let insertedIds: string[] = [];
  try {
    insertedIds = await hc.insertRecords([baseSessionRecord]);
  } catch {
    if (routePoints.length >= 2) {
      // Retry without route so a rejected route never loses the workout itself.
      const withoutRoute: HcRecordInput = {
        recordType: 'ExerciseSession',
        exerciseType: isRecordedRun ? 56 : sessionToExerciseType(session),
        title: session.title,
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        metadata: {
          clientRecordId,
          clientRecordVersion: version + 1,
          recordingMethod: isRecordedRun ? 1 : 3,
        },
      };
      insertedIds = await optional(() => hc.insertRecords([withoutRoute])) ?? [];
    }
  }

  const companionRecords: HcRecordInput[] = [];
  if (isRecordedRun && track) {
    const pieces = distancePiecesLocal(track);
    const totalMetres = pieces.reduce((sum, p) => sum + p.metres, 0);
    if (canWriteEnergy && session.caloriesBurned > 0) {
      if (pieces.length > 0 && totalMetres > 0) {
        pieces.forEach((p, idx) => {
          companionRecords.push({
            recordType: 'ActiveCaloriesBurned',
            startTime: new Date(p.startMs).toISOString(),
            endTime: new Date(p.endMs).toISOString(),
            energy: {
              value: session.caloriesBurned * (p.metres / totalMetres),
              unit: 'kilocalories',
            },
            metadata: {
              clientRecordId: `${clientRecordId}:kcal:${idx}`,
              clientRecordVersion: version,
              recordingMethod: 1,
            },
          });
        });
      } else {
        companionRecords.push({
          recordType: 'ActiveCaloriesBurned',
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          energy: { value: session.caloriesBurned, unit: 'kilocalories' },
          metadata: { clientRecordId: `${clientRecordId}:kcal`, clientRecordVersion: version, recordingMethod: 1 },
        });
      }
    }
    if (canWriteDistance && session.runMetrics && session.runMetrics.distanceKm > 0) {
      if (pieces.length > 0 && totalMetres > 0) {
        pieces.forEach((p, idx) => {
          companionRecords.push({
            recordType: 'Distance',
            startTime: new Date(p.startMs).toISOString(),
            endTime: new Date(p.endMs).toISOString(),
            distance: {
              value: session.runMetrics!.distanceKm * 1000 * (p.metres / totalMetres),
              unit: 'meters',
            },
            metadata: {
              clientRecordId: `${clientRecordId}:dist:${idx}`,
              clientRecordVersion: version,
              recordingMethod: 1,
            },
          });
        });
      } else {
        companionRecords.push({
          recordType: 'Distance',
          startTime: start.toISOString(),
          endTime: end.toISOString(),
          distance: { value: session.runMetrics.distanceKm * 1000, unit: 'meters' },
          metadata: { clientRecordId: `${clientRecordId}:dist`, clientRecordVersion: version, recordingMethod: 1 },
        });
      }
    }
  } else {
    if (canWriteEnergy && session.caloriesBurned > 0) {
      companionRecords.push({
        recordType: 'ActiveCaloriesBurned',
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        energy: { value: session.caloriesBurned, unit: 'kilocalories' },
        metadata: { clientRecordId: `${clientRecordId}:kcal`, clientRecordVersion: version, recordingMethod: 3 },
      });
    }
    if (canWriteDistance && session.runMetrics && session.runMetrics.distanceKm > 0) {
      companionRecords.push({
        recordType: 'Distance',
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        distance: { value: session.runMetrics.distanceKm * 1000, unit: 'meters' },
        metadata: { clientRecordId: `${clientRecordId}:dist`, clientRecordVersion: version, recordingMethod: 3 },
      });
    }
  }

  if (companionRecords.length > 0) {
    await optional(() => hc.insertRecords(companionRecords));
  }

  return insertedIds[0] ?? null;
}

export async function removeWorkoutAndroid(uuid: string): Promise<void> {
  const hc = await ensureInitialized();
  if (!hc) return;
  try {
    await hc.deleteRecordsByUuids('ExerciseSession', [uuid], []);
  } catch {
    // Already removed or permission revoked.
  }
}

let peakCache: { day: string; peaks: number[] } | null = null;

async function recentPeaks(hc: HC, nowMs: number): Promise<number[]> {
  const day = new Date(nowMs).toDateString();
  if (peakCache?.day === day) return peakCache.peaks;
  // Health Connect defaults to 30 days of history without READ_HEALTH_DATA_HISTORY.
  const from = new Date(Math.max(nowMs - YEAR_MS, nowMs - 30 * DAY_MS));
  const sessions = (await optional(() =>
    readAllRecords(hc, 'ExerciseSession', from, new Date(nowMs)),
  )) as Array<{ startTime: string; endTime: string }> | null;
  if (!sessions) return [];

  const tops: Array<{ startMs: number; endMs: number; top: number }> = [];
  for (const s of sessions.slice(-20)) {
    const agg = await optional(() =>
      hc.aggregateRecord({
        recordType: 'HeartRate',
        timeRangeFilter: { operator: 'between', startTime: s.startTime, endTime: s.endTime },
      }),
    );
    const top = agg?.BPM_MAX;
    if (top) tops.push({ startMs: Date.parse(s.startTime), endMs: Date.parse(s.endTime), top });
  }
  const peaks: number[] = [];
  for (const { startMs, endMs } of tops.sort((a, b) => b.top - a.top).slice(0, 3)) {
    const until = Math.min(endMs, startMs + 3 * 3_600_000);
    const peak = sustainedPeak(bucketHeart(await readHeartSamples(hc, startMs, until), startMs, until, 15));
    if (peak !== null) peaks.push(peak);
  }
  peakCache = { day, peaks };
  return peaks;
}

export async function readRunBodyAndroid(
  run: RecordedRun,
  age: number | null,
  nowMs = Date.now(),
): Promise<Partial<RecordedRun>> {
  const hc = await ensureInitialized();
  const startMs = Date.parse(run.startedAt);
  const endMs = Date.parse(run.endedAt);
  if (!hc || !(endMs > startMs)) return { body: { checkedAtMs: nowMs } };

  const start = new Date(startMs);
  const end = new Date(endMs);
  const [samples, stepsRecs, elevRecs] = await Promise.all([
    readHeartSamples(hc, startMs, endMs),
    optional(() => readAllRecords(hc, 'Steps', start, end)),
    optional(() => readAllRecords(hc, 'ElevationGained', start, end)),
  ]);

  const before = run.body;
  const body: RunBody = { checkedAtMs: nowMs };
  const summary = summariseHeart(samples, startMs, endMs, run.pauses ?? []);
  if (summary?.detail && summary.detail.coverage >= (before?.heart?.detail?.coverage ?? 0)) {
    const peak = sustainedPeak(summary.detail.bpm);
    const max = chooseMaxHr([...(await recentPeaks(hc, nowMs)), ...(peak ? [peak] : [])], age);
    body.heart = { highest: summary.highest, detail: { ...summary.detail, ...(max ? { max } : {}) } };
  } else if (before?.heart?.detail) {
    body.heart = before.heart;
  } else if (summary) {
    body.heart = { highest: summary.highest };
  } else if (before?.heart) {
    body.heart = before.heart;
  }

  const byMinute = new Map<number, number>();
  for (const r of (stepsRecs ?? []) as Array<{ startTime: string; endTime: string; count: number }>) {
    const rStart = Date.parse(r.startTime);
    const rEnd = Date.parse(r.endTime);
    const mins = Math.max(1, (rEnd - rStart) / 60_000);
    const firstMin = Math.floor(rStart / 60_000) * 60_000;
    for (let m = firstMin; m < rEnd; m += 60_000) {
      const overlap = Math.max(0, Math.min(rEnd, m + 60_000) - Math.max(rStart, m)) / 60_000;
      const portion = (r.count * overlap) / mins;
      byMinute.set(m, (byMinute.get(m) ?? 0) + portion);
    }
  }
  const cadence = cadenceFromMinutes(
    [...byMinute].map(([mStart, steps]) => ({ startMs: mStart, steps })),
    run,
  );
  const cadenceSpm = cadence ?? before?.cadenceSpm;
  if (cadenceSpm) body.cadenceSpm = cadenceSpm;

  const watchElev = ((elevRecs ?? []) as Array<{
    elevation: { inMeters: number };
    metadata?: { dataOrigin?: string };
  }>).filter((e) => e.metadata?.dataOrigin !== OUR_ANDROID_PACKAGE);
  const totalClimbM = watchElev.reduce((sum, e) => sum + (e.elevation?.inMeters ?? 0), 0);

  return {
    body,
    ...(watchElev.length > 0 && totalClimbM >= 0
      ? { elevationGainM: Math.round(totalClimbM), climbBasis: 'watch' as const }
      : {}),
  };
}

export async function androidFoodStore(): Promise<FoodStore> {
  const hc = await ensureInitialized();
  const granted = hc ? (await optional(() => hc.getGrantedPermissions())) ?? [] : [];
  const canWriteNutrition = hasPermission(granted, 'write', 'Nutrition');
  const canWriteWeight = hasPermission(granted, 'write', 'Weight');

  return {
    allowed: (key) => (key === 'weight' ? canWriteWeight : canWriteNutrition),
    async saveMeal(entry, version) {
      if (!hc) throw new Error('Health Connect is unavailable');
      await hc.insertRecords([mapNutritionRecord(entry, version)]);
    },
    async removeMeal(entryId) {
      if (!hc) return;
      await hc.deleteRecordsByUuids('Nutrition', [], [`otterlyfit:${entryId}`]);
    },
    async save(key, value, at, metadata) {
      if (!hc) throw new Error('Health Connect is unavailable');
      if (key !== 'weight') return;
      const rawSyncId = String(metadata.HKMetadataKeySyncIdentifier ?? '');
      const entryId = rawSyncId.startsWith('otterlyfit:')
        ? rawSyncId.slice('otterlyfit:'.length).replace(/:weight$/, '')
        : `weight:${getSgtDateKey(at)}`;
      const version = Number(metadata.HKMetadataKeySyncVersion ?? Date.now());
      await hc.insertRecords([mapWeightRecord({ id: entryId, at: at.toISOString() }, value, version)]);
    },
    async remove(key, syncId) {
      if (!hc) return;
      if (syncId) {
        if (key === 'weight') {
          const clientId = syncId.replace(/:weight$/, '');
          await hc.deleteRecordsByUuids('Weight', [], [clientId]);
        }
        return;
      }
      // removeAll(): delete only records originating from Otterly Fit so other apps' data is untouched.
      const from = new Date('2020-01-01T00:00:00.000Z');
      const to = new Date(Date.now() + DAY_MS);
      if (key === 'weight') {
        const recs = (await readAllRecords(hc, 'Weight', from, to, [OUR_ANDROID_PACKAGE])) as Array<{
          metadata?: { id?: string };
        }>;
        const ids = recs.map((r) => r.metadata?.id).filter((id): id is string => Boolean(id));
        if (ids.length > 0) await hc.deleteRecordsByUuids('Weight', ids, []);
      } else if (key === 'kcal') {
        const recs = (await readAllRecords(hc, 'Nutrition', from, to, [OUR_ANDROID_PACKAGE])) as Array<{
          metadata?: { id?: string };
        }>;
        const ids = recs.map((r) => r.metadata?.id).filter((id): id is string => Boolean(id));
        if (ids.length > 0) await hc.deleteRecordsByUuids('Nutrition', ids, []);
      }
    },
    async otherWeights(from, to) {
      if (!hc) return [];
      const recs = (await readAllRecords(hc, 'Weight', from, to)) as Array<{
        weight: { inKilograms: number };
        metadata?: { dataOrigin?: string };
      }>;
      return recs
        .filter((r) => r.metadata?.dataOrigin !== OUR_ANDROID_PACKAGE)
        .map((r) => r.weight.inKilograms);
    },
  };
}

function toTimestamped(
  items: ReadonlyArray<{ time: string; value: number; dataOrigin?: string }>,
): TimestampedValue[] {
  return items.flatMap((item) => {
    const t = new Date(item.time);
    if (Number.isNaN(+t) || !Number.isFinite(item.value)) return [];
    return [
      {
        time: t,
        value: item.value,
        sourceId: item.dataOrigin ?? 'unknown',
        source: androidSourceName(item.dataOrigin),
      },
    ];
  });
}

export const androidBodyReader: BodyReader = {
  async daily(id: ReadMetric, fromDay: string, now: Date) {
    if (UNSUPPORTED_ANDROID_METRICS.has(id)) return [];
    const hc = await ensureInitialized();
    if (!hc) return [];

    const dayMode = id === 'breathing' || id === 'wristTemp' ? 'night' : id === 'hrv' ? 'halves' : undefined;
    const anchor =
      dayMode === 'night'
        ? sgtTime(fromDay, -12)
        : dayMode === 'halves'
          ? sgtTime(fromDay, -2)
          : sgtTime(fromDay);

    if (id === 'steps' || id === 'activeEnergy') {
      const recordType = id === 'steps' ? 'Steps' : 'ActiveCaloriesBurned';
      const buckets = await optional(() =>
        hc.aggregateGroupByDuration({
          recordType,
          timeRangeFilter: {
            operator: 'between',
            startTime: anchor.toISOString(),
            endTime: now.toISOString(),
          },
          timeRangeSlicer: { duration: 'HOURS', length: 24 },
        }),
      );
      if (buckets) {
        return buckets.flatMap((bucket) => {
          const val =
            id === 'steps'
              ? (bucket.result as { COUNT_TOTAL?: number }).COUNT_TOTAL
              : (bucket.result as { ACTIVE_CALORIES_TOTAL?: { inKilocalories?: number } })
                  .ACTIVE_CALORIES_TOTAL?.inKilocalories;
          if (!val || !Number.isFinite(val)) return [];
          return [
            {
              dateKey: getSgtDateKey(new Date(bucket.startTime)),
              value: val,
              sourceId: 'all',
              source: (bucket.result.dataOrigins ?? []).map(androidSourceName).filter((v, i, a) => a.indexOf(v) === i).join(' and ') || 'Health Connect',
            },
          ];
        });
      }
      const fallbackRecs = (await readAllRecords(hc, recordType, anchor, now)) as Array<{
        startTime: string;
        count?: number;
        energy?: { inKilocalories: number };
        metadata?: { dataOrigin?: string };
      }>;
      const samples = toTimestamped(
        fallbackRecs.map((r) => ({
          time: r.startTime,
          value: id === 'steps' ? (r.count ?? 0) : (r.energy?.inKilocalories ?? 0),
          dataOrigin: r.metadata?.dataOrigin,
        })),
      );
      return bucketDailySamples(samples, { take: 'sum' });
    }

    switch (id) {
      case 'restingHr': {
        const recs = (await readAllRecords(hc, 'RestingHeartRate', anchor, now)) as Array<{
          time: string;
          beatsPerMinute: number;
          metadata?: { dataOrigin?: string };
        }>;
        return bucketDailySamples(
          toTimestamped(recs.map((r) => ({ time: r.time, value: r.beatsPerMinute, dataOrigin: r.metadata?.dataOrigin }))),
          { take: 'average' },
        );
      }
      case 'hrv': {
        const recs = (await readAllRecords(hc, 'HeartRateVariabilityRmssd', anchor, now)) as Array<{
          time: string;
          heartRateVariabilityMillis: number;
          metadata?: { dataOrigin?: string };
        }>;
        return bucketDailySamples(
          toTimestamped(
            recs.map((r) => ({
              time: r.time,
              value: r.heartRateVariabilityMillis,
              dataOrigin: r.metadata?.dataOrigin,
            })),
          ),
          { take: 'average', day: 'halves' },
        );
      }
      case 'vo2': {
        const recs = (await readAllRecords(hc, 'Vo2Max', anchor, now)) as Array<{
          time: string;
          vo2MillilitersPerMinuteKilogram: number;
          metadata?: { dataOrigin?: string };
        }>;
        return bucketDailySamples(
          toTimestamped(
            recs.map((r) => ({
              time: r.time,
              value: r.vo2MillilitersPerMinuteKilogram,
              dataOrigin: r.metadata?.dataOrigin,
            })),
          ),
          { take: 'average' },
        );
      }
      case 'breathing': {
        const recs = (await readAllRecords(hc, 'RespiratoryRate', anchor, now)) as Array<{
          time: string;
          rate: number;
          metadata?: { dataOrigin?: string };
        }>;
        return bucketDailySamples(
          toTimestamped(recs.map((r) => ({ time: r.time, value: r.rate, dataOrigin: r.metadata?.dataOrigin }))),
          { take: 'average', day: 'night' },
        );
      }
      case 'oxygen': {
        const recs = (await readAllRecords(hc, 'OxygenSaturation', anchor, now)) as Array<{
          time: string;
          percentage: number;
          metadata?: { dataOrigin?: string };
        }>;
        return bucketDailySamples(
          toTimestamped(recs.map((r) => ({ time: r.time, value: r.percentage, dataOrigin: r.metadata?.dataOrigin }))),
          { take: 'average' },
        );
      }
      case 'wristTemp': {
        const recs = (await readAllRecords(hc, 'SkinTemperature', anchor, now)) as Array<{
          startTime: string;
          baseline?: { inCelsius: number };
          deltas?: Array<{ delta: { inCelsius: number } }>;
          metadata?: { dataOrigin?: string };
        }>;
        const rows = recs.flatMap((r) => {
          const base = r.baseline?.inCelsius;
          if (typeof base !== 'number' || !Number.isFinite(base)) return [];
          const deltas = (r.deltas ?? []).map((d) => d.delta.inCelsius).filter(Number.isFinite);
          const avgDelta = deltas.length > 0 ? deltas.reduce((s, d) => s + d, 0) / deltas.length : 0;
          return [{ time: r.startTime, value: base + avgDelta, dataOrigin: r.metadata?.dataOrigin }];
        });
        return bucketDailySamples(toTimestamped(rows), { take: 'average', day: 'night' });
      }
      case 'weight': {
        const recs = (await readAllRecords(hc, 'Weight', anchor, now)) as Array<{
          time: string;
          weight: { inKilograms: number };
          metadata?: { dataOrigin?: string };
        }>;
        return bucketDailySamples(
          toTimestamped(recs.map((r) => ({ time: r.time, value: r.weight.inKilograms, dataOrigin: r.metadata?.dataOrigin }))),
          { take: 'latest' },
        );
      }
      case 'bodyFat': {
        const recs = (await readAllRecords(hc, 'BodyFat', anchor, now)) as Array<{
          time: string;
          percentage: number;
          metadata?: { dataOrigin?: string };
        }>;
        return bucketDailySamples(
          toTimestamped(recs.map((r) => ({ time: r.time, value: r.percentage, dataOrigin: r.metadata?.dataOrigin }))),
          { take: 'latest' },
        );
      }
      case 'leanMass': {
        const recs = (await readAllRecords(hc, 'LeanBodyMass', anchor, now)) as Array<{
          time: string;
          mass: { inKilograms: number };
          metadata?: { dataOrigin?: string };
        }>;
        return bucketDailySamples(
          toTimestamped(recs.map((r) => ({ time: r.time, value: r.mass.inKilograms, dataOrigin: r.metadata?.dataOrigin }))),
          { take: 'latest' },
        );
      }
      default:
        return [];
    }
  },

  async sleep(from: Date, to: Date) {
    const hc = await ensureInitialized();
    if (!hc) return [];
    const recs = (await readAllRecords(hc, 'SleepSession', from, to)) as Array<{
      startTime: string;
      endTime: string;
      stages?: Array<{ startTime: string; endTime: string; stage: number }>;
      metadata?: { dataOrigin?: string };
    }>;
    return recs.flatMap(mapSleepSessionToSamples);
  },

  async heartRate(from: Date, to: Date) {
    const hc = await ensureInitialized();
    if (!hc) return [];
    const recs = (await readAllRecords(hc, 'HeartRate', from, to)) as Array<{
      samples: Array<{ time: string; beatsPerMinute: number }>;
      metadata?: { dataOrigin?: string };
    }>;
    return bucketHeartRateHalfHours(recs);
  },
};
