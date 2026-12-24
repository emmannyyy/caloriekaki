/**
 * Everything the Train tab shows about progress. Pure functions over logged
 * sessions, so the numbers on screen can be tested without a phone.
 */
import { getExerciseById } from '../data/exercises';
import { addDaysToDateKey } from '../db/repository';
import type { ExerciseDefinition, WorkoutSession, WorkoutSet } from '../types';
import { calculateEpley1RM, computeWorkoutVolumeKg } from './workoutEngine';

const round1 = (value: number) => Math.round(value * 10) / 10;
/** By day first, so a workout added late sits where it happened. */
export const newestFirst = (a: WorkoutSession, b: WorkoutSession) =>
  b.dateKey.localeCompare(a.dateKey) || b.loggedAt.localeCompare(a.loggedAt);

/* ---------------------------------- weeks --------------------------------- */

/** The Monday of the week a date falls in. */
export function weekStartKey(dateKey: string): string {
  const day = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return addDaysToDateKey(dateKey, -((day + 6) % 7));
}

export interface WeekTotals {
  weekStart: string;
  workouts: number;
  minutes: number;
  distanceKm: number;
  volumeKg: number;
}

/** The last `count` weeks, oldest first, including weeks with nothing logged. */
export function weeklyTotals(sessions: readonly WorkoutSession[], todayKey: string, count = 12): WeekTotals[] {
  const current = weekStartKey(todayKey);
  const weeks = Array.from({ length: count }, (_, index): WeekTotals => ({
    weekStart: addDaysToDateKey(current, -7 * (count - 1 - index)),
    workouts: 0,
    minutes: 0,
    distanceKm: 0,
    volumeKg: 0,
  }));
  const byStart = new Map(weeks.map((week) => [week.weekStart, week]));
  for (const session of sessions) {
    const week = byStart.get(weekStartKey(session.dateKey));
    if (!week) continue;
    week.workouts += 1;
    week.minutes += Math.max(0, session.durationMin || 0);
    week.distanceKm = round1(week.distanceKm + (session.runMetrics?.distanceKm ?? 0));
    week.volumeKg += session.totalVolumeKg ?? computeWorkoutVolumeKg(session.exercises);
  }
  return weeks;
}

/** Weeks in a row that reached the goal. This week only counts once it is reached. */
export function weeksInARow(weeks: readonly WeekTotals[], goal: number): number {
  let index = weeks.length - 1;
  if (index >= 0 && weeks[index].workouts < goal) index -= 1;
  let streak = 0;
  while (index >= 0 && weeks[index].workouts >= goal) {
    streak += 1;
    index -= 1;
  }
  return streak;
}

/* -------------------------------- exercises ------------------------------- */

const isDone = (set: WorkoutSet) => set.completed && Boolean(set.reps || set.durationSec);

/** Completed sets from the most recent session that included this exercise. */
export function lastPerformance(
  sessions: readonly WorkoutSession[],
  exerciseId: string,
): { dateKey: string; sets: WorkoutSet[] } | null {
  for (const session of [...sessions].sort(newestFirst)) {
    const sets = session.exercises.find((entry) => entry.exerciseId === exerciseId)?.sets.filter(isDone) ?? [];
    if (sets.length > 0) return { dateKey: session.dateKey, sets };
  }
  return null;
}

export function describeSet(set: WorkoutSet): string {
  if (set.durationSec) return `${set.durationSec}s`;
  if (set.weightKg) return `${set.weightKg}×${set.reps ?? 0}`;
  return `${set.reps ?? 0}`;
}

/** The rep range in a target such as "3 x 8-10" or "4 x 5". Null for "3 x max" and timed work. */
export function targetReps(target?: string): { low: number; high: number } | null {
  const match = /x\s*(\d+)(?:\s*-\s*(\d+))?(?!\d*\s*s\b)/i.exec(target ?? '');
  if (!match || /\d+\s*s\b/i.test(target ?? '')) return null;
  const low = Number(match[1]);
  return { low, high: match[2] ? Number(match[2]) : low };
}

/**
 * The next step, using double progression: add reps until every set reaches the
 * top of the range, then add the smallest useful weight.
 */
export function suggestNext(
  definition: Pick<ExerciseDefinition, 'trackingType' | 'defaultTarget' | 'muscleGroup' | 'equipment'>,
  last: readonly WorkoutSet[],
): string | null {
  const done = last.filter(isDone);
  if (done.length === 0) return null;
  if (definition.trackingType === 'time_only') {
    return `Best last time was ${Math.max(...done.map((set) => set.durationSec ?? 0))}s. Try 5s more.`;
  }
  if (definition.trackingType !== 'weight_reps') {
    return `Best last time was ${Math.max(...done.map((set) => set.reps ?? 0))} reps. Try one more.`;
  }
  const weight = Math.max(...done.map((set) => set.weightKg ?? 0));
  if (weight <= 0) return null;
  const heaviest = done.filter((set) => set.weightKg === weight);
  const range = targetReps(definition.defaultTarget) ?? { low: 8, high: 10 };
  if (done.length >= 2 && heaviest.length === done.length && heaviest.every((set) => (set.reps ?? 0) >= range.high)) {
    const lowerBody = ['Legs', 'Glutes', 'Calves'].includes(definition.muscleGroup);
    const step = definition.equipment === 'dumbbell' ? 2 : lowerBody ? 5 : 2.5;
    return `You hit ${range.high}+ reps on every set. Try ${round1(weight + step)} kg for ${range.low}.`;
  }
  return `Stay at ${weight} kg and aim for one more rep than last time.`;
}

export type ProgressUnit = 'kg' | 'reps' | 's';

export interface ExercisePoint {
  dateKey: string;
  value: number;
  /** The set behind the value, e.g. "80×6". */
  label: string;
}

export interface ExerciseProgress {
  exerciseId: string;
  name: string;
  unit: ProgressUnit;
  /** One point per session, oldest first. */
  points: ExercisePoint[];
  best: ExercisePoint;
  /** Latest minus first. */
  change: number;
}

function scoreSet(set: WorkoutSet): { unit: ProgressUnit; value: number } | null {
  if (!isDone(set)) return null;
  if (set.durationSec) return { unit: 's', value: set.durationSec };
  if (set.weightKg && set.reps) return { unit: 'kg', value: calculateEpley1RM(set.weightKg, set.reps) };
  return set.reps ? { unit: 'reps', value: set.reps } : null;
}

/** Progress per exercise, most-trained first. Weighted lifts use estimated one-rep max. */
export function exerciseProgress(sessions: readonly WorkoutSession[]): ExerciseProgress[] {
  const byId = new Map<string, ExerciseProgress>();
  for (const session of [...sessions].sort(newestFirst).reverse()) {
    for (const entry of session.exercises) {
      let top: { unit: ProgressUnit; point: ExercisePoint } | null = null;
      for (const set of entry.sets) {
        const score = scoreSet(set);
        if (score && (!top || score.value > top.point.value)) {
          top = { unit: score.unit, point: { dateKey: session.dateKey, value: score.value, label: describeSet(set) } };
        }
      }
      if (!top) continue;
      const known = byId.get(entry.exerciseId);
      if (!known) {
        byId.set(entry.exerciseId, {
          exerciseId: entry.exerciseId,
          name: entry.name,
          unit: top.unit,
          points: [top.point],
          best: top.point,
          change: 0,
        });
      } else if (known.unit === top.unit) {
        known.points.push(top.point);
        if (top.point.value > known.best.value) known.best = top.point;
        known.change = round1(top.point.value - known.points[0].value);
      }
    }
  }
  return [...byId.values()].sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name));
}

export interface PersonalBest {
  name: string;
  dateKey: string;
  label: string;
  gain: string;
}

/** Times someone beat their own earlier best, newest first. A first attempt is not a record. */
export function personalBests(progress: readonly ExerciseProgress[], limit = 5): PersonalBest[] {
  const found: PersonalBest[] = [];
  for (const item of progress) {
    let best = item.points[0].value;
    for (const point of item.points.slice(1)) {
      if (point.value <= best) continue;
      const by = round1(point.value - best);
      found.push({
        name: item.name,
        dateKey: point.dateKey,
        label: item.unit === 'kg' ? point.label.replace('×', ' kg × ') : item.unit === 'reps' ? `${point.label} reps` : point.label,
        gain: item.unit === 'kg' ? `+${by} kg est. max` : `+${by}${item.unit === 's' ? 's' : ' reps'}`,
      });
      best = point.value;
    }
  }
  return found.sort((a, b) => b.dateKey.localeCompare(a.dateKey)).slice(0, limit);
}

/* --------------------------------- muscles -------------------------------- */

export const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Glutes', 'Core'] as const;
export type Muscle = (typeof MUSCLES)[number];

/** Evidence-based weekly target for growth: around ten hard sets per muscle. */
export const WEEKLY_SET_TARGET = 10;

function musclesFor(definition: ExerciseDefinition): { main?: Muscle; helpers: Muscle[] } {
  const group = definition.muscleGroup;
  const main = (MUSCLES as readonly string[]).includes(group)
    ? (group as Muscle)
    : group === 'Calves' ? 'Legs' : group === 'Traps' ? 'Shoulders' : group === 'Posterior Chain' ? 'Glutes' : undefined;
  const id = definition.id;
  if (/deadlift/.test(id)) return { main, helpers: main === 'Back' ? ['Legs', 'Glutes'] : ['Glutes', 'Back'] };
  if (/squat|lunge|leg-press/.test(id)) return { main, helpers: ['Glutes'] };
  if (/hip-thrust|kettlebell-swing/.test(id)) return { main, helpers: ['Legs'] };
  if (group === 'Chest' && /press|push-up|dip/.test(id)) return { main, helpers: ['Triceps', 'Shoulders'] };
  if (group === 'Shoulders' && /press/.test(id)) return { main, helpers: ['Triceps'] };
  if (group === 'Triceps' && /bench|dip|push-up/.test(id)) return { main, helpers: ['Chest'] };
  if (group === 'Back' && /row|pull|chin/.test(id) && !/straight-arm/.test(id)) return { main, helpers: ['Biceps'] };
  if (/thruster|clean/.test(id)) return { main, helpers: ['Legs', 'Shoulders'] };
  return { main, helpers: [] };
}

/** Sets per muscle in one week: a full set for the main muscle, half for helpers. */
export function weeklyMuscleSets(sessions: readonly WorkoutSession[], dateKey: string): Array<{ muscle: Muscle; sets: number }> {
  const week = weekStartKey(dateKey);
  const totals = new Map<Muscle, number>(MUSCLES.map((muscle) => [muscle, 0]));
  for (const session of sessions) {
    if (weekStartKey(session.dateKey) !== week) continue;
    for (const entry of session.exercises) {
      const definition = getExerciseById(entry.exerciseId);
      if (!definition) continue;
      const sets = entry.sets.filter(isDone).length;
      const { main, helpers } = musclesFor(definition);
      if (main) totals.set(main, totals.get(main)! + sets);
      for (const helper of helpers) totals.set(helper, totals.get(helper)! + sets / 2);
    }
  }
  return MUSCLES.map((muscle) => ({ muscle, sets: totals.get(muscle)! }));
}

/* ---------------------------------- runs ---------------------------------- */

export interface RunPoint {
  dateKey: string;
  distanceKm: number;
  paceSecPerKm: number;
}

/** Runs of at least 1 km, oldest first. */
export function runHistory(sessions: readonly WorkoutSession[]): RunPoint[] {
  return [...sessions]
    .sort(newestFirst)
    .reverse()
    .flatMap(({ dateKey, runMetrics }) =>
      runMetrics && runMetrics.distanceKm >= 1 && runMetrics.paceSecPerKm > 0
        ? [{ dateKey, distanceKm: runMetrics.distanceKm, paceSecPerKm: runMetrics.paceSecPerKm }]
        : [],
    );
}

/* ----------------------------- workout duration --------------------------- */

/**
 * Minutes for a gym session. Uses the clock when sets were ticked off live, and
 * about three minutes a set when someone fills it in afterwards. The clock can't
 * run far past the work done, so a workout left open doesn't burn calories all day.
 */
export function gymMinutes(input: { startedAt: number | null; now: number; completedSets: number; manual: number | null }): number {
  if (input.manual !== null) return input.manual;
  const elapsed = input.startedAt === null ? 0 : Math.floor((input.now - input.startedAt) / 60000);
  const live = elapsed >= input.completedSets && elapsed <= 240;
  return live ? Math.min(elapsed, 15 + input.completedSets * 8) : Math.max(1, Math.round(input.completedSets * 3));
}
