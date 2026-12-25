/**
 * Brings workouts measured by a watch or another app into the log without
 * counting the same session twice. Pure, so every rule can be tested.
 */
import { getSgtDateKey } from '../db/repository';
import type { TrainingStyle, WorkoutSession } from '../types';
import { computeWorkoutXp, estimateRunCalories, estimateWorkoutCalories } from './workoutEngine';

export interface HealthWorkout {
  uuid: string;
  /** Apple's activity name, e.g. "traditionalStrengthTraining". */
  activity: string;
  start: Date;
  end: Date;
  minutes: number;
  kcal?: number;
  distanceKm?: number;
  avgHr?: number;
  source: string;
}

const GYM = new Set(['traditionalStrengthTraining', 'functionalStrengthTraining', 'coreTraining']);
const NAMES: Record<string, string> = {
  traditionalStrengthTraining: 'Strength training',
  functionalStrengthTraining: 'Functional strength',
  coreTraining: 'Core training',
  highIntensityIntervalTraining: 'HIIT',
  mixedCardio: 'Mixed cardio',
  mixedMetabolicCardioTraining: 'Mixed cardio',
  running: 'Run',
  walking: 'Walk',
  hiking: 'Hike',
  soccer: 'Football',
  stairClimbing: 'Stairs',
  socialDance: 'Dance',
  cardioDance: 'Dance',
  other: 'Workout',
};

/** "tableTennis" → "Table tennis". */
export function activityName(activity: string): string {
  const spaced = activity.replace(/([A-Z])/g, ' $1').toLowerCase().trim();
  return NAMES[activity] ?? spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Garmin's app calls itself just "Connect" in Apple Health. */
const sourceName = (source: string) => (/^(garmin )?connect$/i.test(source.trim()) ? 'Garmin' : source);

function categoryOf(activity: string): TrainingStyle {
  return activity === 'running' ? 'running' : GYM.has(activity) ? 'gym' : 'other';
}

/** Share of the shorter session that both cover, 0 to 1. */
function overlap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const shared = Math.min(aEnd, bEnd) - Math.max(aStart, bStart);
  const shorter = Math.min(aEnd - aStart, bEnd - bStart);
  return shorter > 0 ? Math.max(0, shared) / shorter : 0;
}

/**
 * When a watch and a band both record one session, keep the better record. One
 * already in the log, or already deleted from it, comes first however good the
 * other is, so a device that syncs late can't add the session a second time.
 */
function withoutDoubles(workouts: readonly HealthWorkout[], settled: (uuid: string) => number): HealthWorkout[] {
  const detail = (w: HealthWorkout) => (w.kcal ? 2 : 0) + (w.distanceKm ? 1 : 0) + (w.activity === 'other' ? 0 : 1);
  const ranked = [...workouts].sort((a, b) => settled(b.uuid) - settled(a.uuid) || detail(b) - detail(a) || b.minutes - a.minutes || a.uuid.localeCompare(b.uuid));
  const kept: HealthWorkout[] = [];
  for (const workout of ranked) {
    const doubled = kept.some(
      (other) =>
        other.source !== workout.source &&
        overlap(+workout.start, +workout.end, +other.start, +other.end) >= 0.5,
    );
    if (!doubled) kept.push(workout);
  }
  return kept;
}

function runMetricsFor(workout: HealthWorkout): WorkoutSession['runMetrics'] {
  if (workout.activity !== 'running' || !workout.distanceKm || workout.distanceKm < 0.1) return undefined;
  const durationSec = Math.round(workout.minutes * 60);
  return {
    distanceKm: Math.round(workout.distanceKm * 100) / 100,
    durationSec,
    paceSecPerKm: Math.round(durationSec / workout.distanceKm),
    runType: workout.distanceKm >= 12 ? 'long' : 'easy',
    ...(workout.avgHr ? { avgHr: Math.round(workout.avgHr) } : {}),
  };
}

function newSession(workout: HealthWorkout, weightKg: number): WorkoutSession {
  const category = categoryOf(workout.activity);
  const durationMin = Math.max(1, Math.round(workout.minutes));
  const runMetrics = runMetricsFor(workout);
  const estimate = runMetrics
    ? estimateRunCalories({ distanceKm: runMetrics.distanceKm, movingSec: runMetrics.durationSec, weightKg })
    : estimateWorkoutCalories(category, durationMin, weightKg, 'low');
  return {
    id: `health_${workout.uuid}`,
    loggedAt: workout.end.toISOString(),
    dateKey: getSgtDateKey(workout.start),
    category,
    title: activityName(workout.activity),
    ...(category === 'other' ? { activity: activityName(workout.activity) } : {}),
    durationMin,
    caloriesBurned: Math.round(workout.kcal ?? estimate),
    xpEarned: computeWorkoutXp({ category, durationMin, runMetrics, exercises: [] }),
    exercises: [],
    ...(runMetrics ? { runMetrics } : {}),
    health: { uuid: workout.uuid, source: sourceName(workout.source), imported: true },
  };
}

/** Recorded here with GPS, so its times are real. */
const isRecordedRun = (session: WorkoutSession) => session.id.startsWith('wo_run_gps_');

/** The watch and the phone were both running at the same time. */
function ranTogether(session: WorkoutSession, workout: HealthWorkout): boolean {
  const end = Date.parse(session.loggedAt);
  return overlap(end - session.durationMin * 60000, end, +workout.start, +workout.end) >= 0.3;
}

/** Is this hand-logged session the one the watch recorded? */
function isSameSession(session: WorkoutSession, workout: HealthWorkout): boolean {
  const kind = categoryOf(workout.activity);
  const isClass = ['hyrox', 'bft', 'revel', 'f45', 'ippt'].includes(session.category);
  const sameKind = session.category === kind || (isClass && kind !== 'running') || workout.activity === 'other';
  const end = Date.parse(session.loggedAt);
  if (ranTogether(session, workout)) return sameKind || isClass;
  // Its times are exact, so a run of the same length earlier that day is a different run.
  if (isRecordedRun(session)) return false;
  // Logged later in the day, so compare what was done instead of when.
  if (!sameKind || session.dateKey !== getSgtDateKey(workout.start) || end < +workout.end) return false;
  if (session.category === 'other' && session.activity !== activityName(workout.activity)) return false;
  if (session.runMetrics && workout.distanceKm) {
    return Math.abs(session.runMetrics.distanceKm - workout.distanceKm) <= session.runMetrics.distanceKm * 0.1;
  }
  return Math.abs(session.durationMin - workout.minutes) <= Math.max(5, session.durationMin * 0.2);
}

export interface HealthMerge {
  save: WorkoutSession[];
  remove: string[];
}

export function mergeHealthWorkouts(input: {
  /** Sessions already logged in the same window. */
  existing: readonly WorkoutSession[];
  workouts: readonly HealthWorkout[];
  /** Apple Health shares nothing from before this. From iOS 27 people can limit how far back an app sees. */
  readableFrom?: Date | null;
  /** Workouts the person deleted here; never bring them back. */
  ignored: ReadonlySet<string>;
  weightKg: number;
}): HealthMerge {
  const save: WorkoutSession[] = [];
  const replaced: string[] = [];
  const linked = new Map(input.existing.flatMap((s) => (s.health ? [[s.health.uuid, s] as const] : [])));
  const matched = new Set<string>();
  // Logged by hand and linked, then imported, then deleted here, then new.
  const settled = (uuid: string) => {
    const session = linked.get(uuid);
    return session ? (session.health?.imported ? 2 : 3) : input.ignored.has(uuid) ? 1 : 0;
  };
  const kept = withoutDoubles(input.workouts.filter((w) => w.minutes >= 5), settled).filter((w) => !input.ignored.has(w.uuid));

  for (const workout of kept) {
    const known = linked.get(workout.uuid);
    // The watch's copy can arrive while the phone is still recording. The phone's has the route, so it stays.
    const recorded =
      known?.health?.imported &&
      input.existing.find((s) => !s.health && !matched.has(s.id) && isRecordedRun(s) && isSameSession(s, workout));
    if (known && recorded) replaced.push(known.id);
    else if (known) {
      // A watch keeps adding calories for a while after the session ends.
      const kcal = Math.round(workout.kcal ?? 0);
      if (kcal > 0 && kcal !== known.caloriesBurned) save.push({ ...known, caloriesBurned: kcal });
      continue;
    }
    const candidates = input.existing.filter((s) => !s.health && !matched.has(s.id) && isSameSession(s, workout));
    const byHand = candidates.find((s) => ranTogether(s, workout)) ?? candidates[0];
    if (!byHand) {
      save.push(newSession(workout, input.weightKg));
      continue;
    }
    matched.add(byHand.id);
    save.push({
      ...byHand,
      ...(workout.kcal ? { caloriesBurned: Math.round(workout.kcal) } : {}),
      // A recorded run keeps its own heart rate, read from the whole run rather than a workout's summary.
      ...(byHand.runMetrics && workout.avgHr && !byHand.runMetrics.avgHr && !isRecordedRun(byHand)
        ? { runMetrics: { ...byHand.runMetrics, avgHr: Math.round(workout.avgHr) } }
        : {}),
      health: { uuid: workout.uuid, source: sourceName(workout.source), imported: false },
    });
  }

  // Health hides what it won't share as "no data". Missing only means deleted for
  // the stretch it clearly still shows, so an empty answer removes nothing.
  const current = new Set(kept.map((w) => w.uuid));
  const shownFrom = Math.max(input.workouts.reduce((first, w) => Math.min(first, +w.start), Infinity), +(input.readableFrom ?? -Infinity));
  const remove = input.existing
    .filter((s) => s.health?.imported && !current.has(s.health.uuid) && Date.parse(s.loggedAt) > shownFrom)
    .map((s) => s.id);
  return { save, remove: [...replaced, ...remove] };
}
