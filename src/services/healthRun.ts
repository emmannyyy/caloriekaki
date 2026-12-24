/**
 * One GPS run and Apple Health: writes the route, distance and true times of a
 * run recorded here, and reads what a watch measured during it. Nothing read
 * from Health leaves the phone.
 */
import { Platform } from 'react-native';
import type { WorkoutActivityType } from '@kingstinct/react-native-healthkit';
import {
  chooseMaxHr,
  summariseHeart,
  sustainedPeak,
  bucketHeart,
  type HeartSample,
} from '../features/running/engine/heart';
import type { RecordedRun, RunBody, RunTrack } from '../features/running/types';
import type { WorkoutSession } from '../types';

type HealthKit = typeof import('@kingstinct/react-native-healthkit');
const load = () => import('@kingstinct/react-native-healthkit');

const DISTANCE = 'HKQuantityTypeIdentifierDistanceWalkingRunning';
const ENERGY = 'HKQuantityTypeIdentifierActiveEnergyBurned';
const HEART = 'HKQuantityTypeIdentifierHeartRate';
const STEPS = 'HKQuantityTypeIdentifierStepCount';
const ROUTE = 'HKWorkoutRouteTypeIdentifier';
const WORKOUT = 'HKWorkoutTypeIdentifier';

/* --------------------------------- Writing -------------------------------- */

const staged = new Map<string, RunTrack>();

/** Keeps a finished run's points until the workout is written to Health. Memory only. */
export function stageRunTrack(sessionId: string, track: RunTrack): void {
  staged.clear();
  staged.set(sessionId, track);
}

/** True while a run recorded here still has its real times and route to write. */
export const hasRunTrack = (sessionId: string): boolean => staged.has(sessionId);

export const getStagedRunTrack = (sessionId: string): RunTrack | null => staged.get(sessionId) ?? null;

export const clearStagedRunTrack = (sessionId: string): void => {
  staged.delete(sessionId);
};

export interface DistancePiece {
  startMs: number;
  endMs: number;
  metres: number;
}

const PIECE_MS = 60_000;

/** The run's distance in pieces of about a minute, with nothing during pauses. */
export function distancePieces(track: RunTrack): DistancePiece[] {
  const pieces: DistancePiece[] = [];
  let open: DistancePiece | null = null;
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
    const from: number = open ? (open as DistancePiece).endMs : Math.max(a.timestampMs, Math.min(b.timestampMs - 1, pause?.endMs ?? 0));
    const start = Math.max(track.startMs, from);
    const end = Math.min(track.endMs, b.timestampMs);
    if (end <= start) continue;
    open = open
      ? { ...(open as DistancePiece), endMs: end, metres: (open as DistancePiece).metres + metres }
      : { startMs: start, endMs: end, metres };
    if (open.endMs - open.startMs >= PIECE_MS) close();
  }
  close();
  return pieces;
}

const ROUTE_ACCURACY_M = 30;

/** Points good enough for a map in the Health app, in Apple's shape. */
export function routeLocations(track: RunTrack) {
  return track.points
    .filter((p) => p.timestampMs >= track.startMs && p.timestampMs <= track.endMs && (p.accuracyM ?? 10) <= ROUTE_ACCURACY_M)
    .map((p) => {
      const hasAltitude = p.altitudeM != null && Number.isFinite(p.altitudeM);
      return {
        latitude: p.lat,
        longitude: p.lng,
        date: new Date(p.timestampMs),
        horizontalAccuracy: p.accuracyM && p.accuracyM > 0 ? p.accuracyM : 10,
        // Apple reads a negative accuracy, course or speed as "not known".
        altitude: hasAltitude ? p.altitudeM! : 0,
        verticalAccuracy: hasAltitude ? Math.max(1, p.verticalAccuracyM ?? 10) : -1,
        course: -1,
        speed: p.speedMps != null && p.speedMps >= 0 ? p.speedMps : -1,
      };
    });
}

/**
 * Writes a run recorded here, or returns null when this isn't one. The route
 * is added after the workout is safe, so a refused route never loses the run.
 */
export async function saveRunToHealth(hk: HealthKit, session: WorkoutSession): Promise<string | null> {
  const track = staged.get(session.id);
  if (!track || !session.runMetrics || track.endMs <= track.startMs) return null;
  const canShare = (id: typeof DISTANCE | typeof ENERGY | typeof ROUTE) => {
    try {
      return hk.authorizationStatusFor(id) === hk.AuthorizationStatus.sharingAuthorized;
    } catch {
      return false;
    }
  };
  const start = new Date(track.startMs);
  const end = new Date(track.endMs);
  const { distanceKm } = session.runMetrics;
  const kcal = session.caloriesBurned;
  const pieces = distancePieces(track);
  const metres = pieces.reduce((sum, p) => sum + p.metres, 0);
  const share = (p: DistancePiece) => (metres > 0 ? p.metres / metres : 0);
  const withDistance = distanceKm > 0 && canShare(DISTANCE);
  const withEnergy = kcal > 0 && canShare(ENERGY);
  const dates = (p: DistancePiece) => ({ startDate: new Date(p.startMs), endDate: new Date(p.endMs) });

  const saved = await hk.saveWorkoutSample(
    hk.WorkoutActivityType.running as WorkoutActivityType,
    [
      ...(withEnergy
        ? pieces.map((p) => ({ quantityType: ENERGY as typeof ENERGY, unit: 'kcal', quantity: kcal * share(p), ...dates(p) }))
        : []),
      ...(withDistance
        ? pieces.map((p) => ({ quantityType: DISTANCE as typeof DISTANCE, unit: 'km', quantity: distanceKm * share(p), ...dates(p) }))
        : []),
    ],
    start,
    end,
    // Without totals the library takes the last piece as the whole run.
    { ...(withDistance ? { distance: distanceKm * 1000 } : {}), ...(withEnergy ? { energyBurned: kcal } : {}) },
    { HKExternalUUID: session.id, HKIndoorWorkout: false, HKTimeZone: 'Asia/Singapore' },
  );
  staged.delete(session.id);
  const locations = canShare(ROUTE) ? routeLocations(track) : [];
  if (locations.length >= 2) {
    try {
      await saved.saveWorkoutRoute(locations);
    } catch {
      // The workout itself is saved; Health just has no map for it.
    }
  }
  return saved.uuid;
}

/** Removes a workout we wrote together with its route, distance and calories, which Health keeps otherwise. */
export async function removeWorkoutFromHealth(uuid: string): Promise<void> {
  if (Platform.OS === 'android') {
    await (await import('./healthAndroid')).removeWorkoutAndroid(uuid);
    return;
  }
  try {
    const hk = await load();
    const [workout] = await hk.queryWorkoutSamples({ filter: { uuid }, limit: 1 });
    if (workout) {
      for (const type of [ROUTE, DISTANCE, ENERGY] as const) {
        await hk.deleteObjects(type, { workout }).catch(() => 0);
      }
    }
    await hk.deleteObjects(WORKOUT, { uuid });
  } catch {
    // Already gone, or access was turned off.
  }
}

/* --------------------------------- Reading -------------------------------- */

/** One unshared or locked type should never hide the others. */
async function optional<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

/** A watch reads every few seconds: this covers more than five hours. */
const MAX_SAMPLES = 5000;
const MIN_DIFFERENT_MINUTES = 4;

async function readHeart(hk: HealthKit, startMs: number, endMs: number): Promise<HeartSample[]> {
  const date = { startDate: new Date(startMs), endDate: new Date(endMs) };
  const found = await optional(() =>
    hk.queryQuantitySamples(HEART, { unit: 'count/min', limit: MAX_SAMPLES, ascending: true, filter: { date } }),
  );
  // Two devices can disagree, so keep to the one that measured most.
  const bySource = new Map<string, HeartSample[]>();
  for (const sample of found ?? []) {
    const { source, productType } = sample.sourceRevision;
    const key = `${source.bundleIdentifier}|${productType ?? ''}`;
    const list = bySource.get(key) ?? [];
    list.push({ startMs: +sample.startDate, endMs: +sample.endDate, bpm: sample.quantity });
    bySource.set(key, list);
  }
  // Everything Health has for these minutes, so a lone high and low still count as readings.
  const samples = [...bySource.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  // Health later folds a workout's readings into a few long ones. Asking for a minute at a time opens them
  // up again. One genuine reading stretched over the whole run gives the same answer every minute instead.
  const folded = samples.some((s) => s.endMs - s.startMs > 120_000);
  if (!folded) return samples;
  const minutes = await optional(() =>
    hk.queryStatisticsCollectionForQuantity(HEART, ['discreteAverage'], date.startDate, { minute: 1 }, { unit: 'count/min', filter: { date } }),
  );
  const perMinute = (minutes ?? []).flatMap((m) =>
    m.averageQuantity && m.startDate && m.endDate
      ? [{ startMs: +m.startDate, endMs: +m.endDate, bpm: m.averageQuantity.quantity }]
      : [],
  );
  const different = new Set(perMinute.map((m) => m.bpm.toFixed(2))).size;
  return different >= MIN_DIFFERENT_MINUTES ? perMinute : samples;
}

/**
 * True when heart rate was measured throughout these minutes, so an average means
 * something. Garmin shares only a workout's high and low, whose average is not one.
 */
export async function isHeartRateDense(startDate: Date, endDate: Date): Promise<boolean> {
  if (Platform.OS === 'android') {
    return (await import('./healthAndroid')).isHeartRateDenseAndroid(startDate, endDate);
  }
  const hk = await load();
  const minutes = await optional(() =>
    hk.queryStatisticsCollectionForQuantity(HEART, ['discreteAverage'], startDate, { minute: 1 }, { unit: 'count/min', filter: { date: { startDate, endDate } } }),
  );
  const values = (minutes ?? []).flatMap((m) => (m.averageQuantity ? [m.averageQuantity.quantity.toFixed(2)] : []));
  const long = Math.max(1, (+endDate - +startDate) / 60_000);
  return values.length >= 0.7 * long && new Set(values).size >= Math.min(MIN_DIFFERENT_MINUTES, Math.floor(long));
}

const YEAR_MS = 365 * 86_400_000;
const RECENT_WORKOUTS = 300;
const HARDEST = 3;
const LONGEST_LOOK_MS = 3 * 3_600_000;
let peakCache: { day: string; peaks: number[] } | null = null;

/** Highest heart rates held in the year's three hardest workouts. Read once a day. */
async function yearPeaks(hk: HealthKit, nowMs: number): Promise<number[]> {
  const day = new Date(nowMs).toDateString();
  if (peakCache?.day === day) return peakCache.peaks;
  const workouts = await optional(() =>
    hk.queryWorkoutSamples({ filter: { date: { startDate: new Date(nowMs - YEAR_MS) } }, limit: RECENT_WORKOUTS, ascending: false }),
  );
  const tops: Array<{ startMs: number; endMs: number; top: number }> = [];
  for (const workout of workouts ?? []) {
    const stat = await optional(() => workout.getStatistic(HEART, 'count/min'));
    const top = stat?.maximumQuantity?.quantity;
    if (top) tops.push({ startMs: +workout.startDate, endMs: +workout.endDate, top });
  }
  const peaks: number[] = [];
  for (const { startMs, endMs } of tops.sort((a, b) => b.top - a.top).slice(0, HARDEST)) {
    const until = Math.min(endMs, startMs + LONGEST_LOOK_MS);
    const peak = sustainedPeak(bucketHeart(await readHeart(hk, startMs, until), startMs, until, 15));
    if (peak !== null) peaks.push(peak);
  }
  if (workouts) peakCache = { day, peaks };
  return peaks;
}

export function resetPeakCacheForTests(): void {
  peakCache = null;
}

/** Usual steps a minute while moving, or undefined when they don't add up to running or walking. */
export function cadenceFrom(minutes: ReadonlyArray<{ startMs: number; steps: number }>, run: Pick<RecordedRun, 'pauses' | 'endedAt'>): number | undefined {
  const whole = minutes
    .filter((m) => m.startMs + 60_000 <= Date.parse(run.endedAt))
    .filter((m) => !(run.pauses ?? []).some((p) => p.startMs < m.startMs + 60_000 && p.endMs > m.startMs))
    .map((m) => m.steps)
    .sort((a, b) => a - b);
  if (whole.length < 3) return undefined;
  const typical = Math.round(whole[Math.floor(whole.length / 2)]);
  return typical >= 80 && typical <= 230 ? typical : undefined;
}

const metresOf = (value: unknown): number | null => {
  const { quantity, unit } = (value ?? {}) as { quantity?: unknown; unit?: unknown };
  if (typeof quantity !== 'number' || !(quantity >= 0)) return null;
  if (unit === 'm') return quantity;
  return unit === 'cm' ? quantity / 100 : null;
};

/** What a watch says about the whole run, when one recorded it too: climb from its barometer and highest heart rate. */
async function readWatchWorkout(hk: HealthKit, startMs: number, endMs: number): Promise<{ climbM: number | null; highest: number | null }> {
  const ours = hk.currentAppSource().bundleIdentifier;
  const found = await optional(() =>
    hk.queryWorkoutSamples({ filter: { date: { startDate: new Date(startMs), endDate: new Date(endMs) } }, limit: 10 }),
  );
  for (const workout of found ?? []) {
    if (workout.sourceRevision.source.bundleIdentifier === ours) continue;
    const from = +workout.startDate;
    const to = +workout.endDate;
    const shared = Math.min(endMs, to) - Math.max(startMs, from);
    // Nearly the same run, not one leg of it or a longer ride around it.
    if (shared < 0.7 * Math.max(endMs - startMs, to - from)) continue;
    const climb = metresOf((workout.metadata as Record<string, unknown>).HKElevationAscended);
    const heart = await optional(() => workout.getStatistic(HEART, 'count/min'));
    const top = heart?.maximumQuantity?.quantity;
    return {
      climbM: climb === null ? null : Math.round(climb),
      highest: top && top >= 30 && top <= 230 ? Math.round(top) : null,
    };
  }
  return { climbM: null, highest: null };
}

/**
 * What a watch or phone measured during this run, as changes to the saved run.
 * Only the run's own minutes are read, plus three past workouts for the zones.
 */
export async function readRunBody(run: RecordedRun, age: number | null, nowMs = Date.now()): Promise<Partial<RecordedRun>> {
  if (Platform.OS === 'android') {
    return (await import('./healthAndroid')).readRunBodyAndroid(run, age, nowMs);
  }
  const hk = await load();
  const startMs = Date.parse(run.startedAt);
  const endMs = Date.parse(run.endedAt);
  if (!(endMs > startMs)) return { body: { checkedAtMs: nowMs } };
  const start = new Date(startMs);
  const date = { startDate: start, endDate: new Date(endMs) };
  const [samples, steps, watch] = await Promise.all([
    readHeart(hk, startMs, endMs),
    optional(() => hk.queryStatisticsCollectionForQuantity(STEPS, ['cumulativeSum'], start, { minute: 1 }, { unit: 'count', filter: { date } })),
    readWatchWorkout(hk, startMs, endMs),
  ]);

  const before = run.body;
  const body: RunBody = { checkedAtMs: nowMs };
  const summary = summariseHeart(samples, startMs, endMs, run.pauses ?? []);
  if (summary?.detail && summary.detail.coverage >= (before?.heart?.detail?.coverage ?? 0)) {
    const peak = sustainedPeak(summary.detail.bpm);
    const max = chooseMaxHr([...(await yearPeaks(hk, nowMs)), ...(peak ? [peak] : [])], age);
    body.heart = { highest: summary.highest, detail: { ...summary.detail, ...(max ? { max } : {}) } };
  } else if (before?.heart?.detail) {
    body.heart = before.heart;
  } else if (summary || watch.highest) {
    body.heart = { highest: Math.max(summary?.highest ?? 0, watch.highest ?? 0) };
  } else if (before?.heart) {
    // Nothing this time, perhaps because Health was locked. Keep what we already knew.
    body.heart = before.heart;
  }
  const cadence = cadenceFrom(
    (steps ?? []).flatMap((m) => (m.startDate && m.sumQuantity ? [{ startMs: +m.startDate, steps: m.sumQuantity.quantity }] : [])),
    run,
  );
  const cadenceSpm = cadence ?? before?.cadenceSpm;
  if (cadenceSpm) body.cadenceSpm = cadenceSpm;
  return { body, ...(watch.climbM !== null ? { elevationGainM: watch.climbM, climbBasis: 'watch' as const } : {}) };
}
