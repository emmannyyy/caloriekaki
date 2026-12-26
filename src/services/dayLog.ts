import { ACTIVITIES, findActivity, type ActivityDefinition } from '../data/activities';
import { getSgtClock } from '../db/repository';
import type { MealLog, TrainingStyle, WorkoutSession } from '../types';
import { formatRunTime } from './ippt';
import { newestFirst } from './trainProgress';
import {
  computeWorkoutXp,
  estimateWorkoutCalories,
  type WorkoutIntensity,
} from './workoutEngine';

export const DEFAULT_QUICK_MINUTES = 30;
export const MIN_QUICK_MINUTES = 5;
export const MAX_QUICK_MINUTES = 600;

export type DayEntry =
  | { kind: 'meal'; key: string; sortMs: number; meal: MealLog }
  | { kind: 'workout'; key: string; sortMs: number; workout: WorkoutSession };

function parseLoggedMs(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
}

/** Formats an ISO timestamp as Singapore time, e.g. "7:15 AM". */
export function formatSgtTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const sgt = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const hours24 = sgt.getUTCHours();
  const minutes = sgt.getUTCMinutes();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(minutes).padStart(2, '0')} ${period}`;
}

/** Combines a day's meals and workouts in chronological order (earliest first). */
export function buildDayEntries(
  meals: readonly MealLog[],
  workouts: readonly WorkoutSession[],
): DayEntry[] {
  const entries: DayEntry[] = [
    ...meals.map((meal): DayEntry => ({
      kind: 'meal',
      key: `meal:${meal.id}`,
      sortMs: parseLoggedMs(meal.loggedAt),
      meal,
    })),
    ...workouts.map((workout): DayEntry => ({
      kind: 'workout',
      key: `workout:${workout.id}`,
      sortMs: parseLoggedMs(workout.loggedAt),
      workout,
    })),
  ];

  return entries.sort((a, b) => {
    if (a.sortMs !== b.sortMs) return a.sortMs - b.sortMs;
    if (a.kind !== b.kind) return a.kind === 'meal' ? -1 : 1;
    return a.key.localeCompare(b.key);
  });
}

/** Short label for a workout's discipline badge. */
export function workoutBadgeLabel(category: TrainingStyle): string {
  switch (category) {
    case 'gym':
      return 'GYM';
    case 'running':
      return 'RUN';
    case 'hyrox':
      return 'HYROX';
    case 'bft':
      return 'BFT';
    case 'revel':
      return 'REVEL';
    case 'f45':
      return 'F45';
    case 'ippt':
      return 'IPPT';
    case 'other':
      return 'SPORT';
  }
}

/** Concise one-line detail for a workout row on Today. */
export function getWorkoutRowDetail(session: WorkoutSession): string {
  if (session.runMetrics) {
    const { distanceKm, paceSecPerKm } = session.runMetrics;
    const dist = `${distanceKm.toFixed(distanceKm % 1 === 0 ? 0 : 1)} km`;
    return paceSecPerKm > 0 ? `${dist} · ${formatRunTime(paceSecPerKm)}/km` : dist;
  }
  if (session.ipptResult) {
    return `${session.ipptResult.totalPts}/100 · ${session.ipptResult.award}`;
  }
  if (session.hyroxSplits) {
    const stationsDone = session.hyroxSplits.filter(
      (s) => s.completed && !s.station.toLowerCase().startsWith('run '),
    ).length;
    return `${stationsDone}/8 stations`;
  }
  if (session.bftMetrics) {
    return [session.bftMetrics.classType, session.bftMetrics.medal].filter(Boolean).join(' · ');
  }
  if (session.revelMetrics) {
    return [
      session.revelMetrics.classType,
      session.revelMetrics.avgOutputW ? `${session.revelMetrics.avgOutputW}W` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }
  if (session.f45Metrics) {
    const effort =
      session.f45Metrics.effort === 'low'
        ? 'Easy'
        : session.f45Metrics.effort === 'high'
          ? 'Hard'
          : session.f45Metrics.effort === 'moderate'
            ? 'Moderate'
            : '';
    return [session.f45Metrics.classType, effort].filter(Boolean).join(' · ');
  }
  if (session.totalVolumeKg && session.totalVolumeKg > 0) {
    const vol =
      session.totalVolumeKg >= 1000
        ? session.totalVolumeKg.toLocaleString('en-SG', { maximumFractionDigits: 0 })
        : Number.isInteger(session.totalVolumeKg)
          ? String(session.totalVolumeKg)
          : session.totalVolumeKg.toFixed(1);
    return `${vol} kg lifted`;
  }
  if (session.exercises.length > 0) {
    return `${session.exercises.length} exercise${session.exercises.length === 1 ? '' : 's'}`;
  }
  return '';
}

/** Returns an ISO timestamp that sits on `dateKey` in SGT, matching meal relogging. */
export function logTimestampForDate(
  dateKey: string,
  todayDateKey: string,
  now: Date = new Date(),
): string {
  if (dateKey === todayDateKey) return now.toISOString();
  const clock = getSgtClock(now);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${dateKey}T${pad2(clock.hour)}:${pad2(clock.minute)}:00+08:00`;
}

export function clampQuickMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_QUICK_MINUTES;
  return Math.min(MAX_QUICK_MINUTES, Math.max(MIN_QUICK_MINUTES, Math.round(minutes)));
}

function matchActivity(
  session: WorkoutSession,
  activities: readonly ActivityDefinition[],
): ActivityDefinition | undefined {
  const candidates = [session.activity, session.title].filter(
    (v): v is string => typeof v === 'string' && v.trim().length > 0,
  );
  for (const raw of candidates) {
    const exact = activities.find((item) => item.name.toLowerCase() === raw.trim().toLowerCase());
    if (exact) return exact;
    if (activities === ACTIVITIES) {
      const viaAlias = findActivity(raw);
      if (viaAlias) return viaAlias;
    }
  }
  return undefined;
}

/** Orders quick-log activities with the person's most recent ones first, then the sports in their plan. */
export function orderActivitiesByRecent(
  recentWorkouts: readonly WorkoutSession[],
  activities: readonly ActivityDefinition[] = ACTIVITIES,
  sports: readonly string[] = [],
): ActivityDefinition[] {
  const seen = new Set<string>();
  const recent: ActivityDefinition[] = [];
  for (const session of [...recentWorkouts].sort(newestFirst)) {
    if (session.category !== 'other' || session.health?.imported) continue;
    const match = matchActivity(session, activities);
    if (!match) continue;
    const key = match.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    recent.push(match);
  }
  const rest = activities.filter((item) => !seen.has(item.name.toLowerCase()));
  const planned = rest.filter((item) => sports.includes(item.name));
  return [...recent, ...planned, ...rest.filter((item) => !planned.includes(item))];
}

export interface LastQuickWorkout {
  activity: ActivityDefinition;
  durationMin: number;
  effort: WorkoutIntensity;
  caloriesBurned: number;
  dateKey: string;
}

function inferEffort(
  activity: ActivityDefinition,
  durationMin: number,
  caloriesBurned: number,
  weightKg: number,
): WorkoutIntensity {
  if (!(caloriesBurned > 0) || !(durationMin > 0) || !(weightKg > 0)) return 'moderate';
  const candidates: WorkoutIntensity[] = ['low', 'moderate', 'high'];
  let best: WorkoutIntensity = 'moderate';
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const level of candidates) {
    const est = estimateWorkoutCalories('other', durationMin, weightKg, level, activity.met);
    const diff = Math.abs(est - caloriesBurned);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = level;
    }
  }
  return best;
}

/** Most recent logged quick-log ("other") workout, for one-tap repeat. */
export function getLastQuickWorkout(
  recentWorkouts: readonly WorkoutSession[],
  weightKg: number = 70,
  activities: readonly ActivityDefinition[] = ACTIVITIES,
): LastQuickWorkout | null {
  const safeWeight = weightKg > 0 ? weightKg : 70;
  for (const session of [...recentWorkouts].sort(newestFirst)) {
    if (session.category !== 'other' || session.health?.imported) continue;
    const activity = matchActivity(session, activities);
    if (!activity) continue;
    const durationMin = clampQuickMinutes(session.durationMin || DEFAULT_QUICK_MINUTES);
    return {
      activity,
      durationMin,
      effort: inferEffort(activity, durationMin, session.caloriesBurned, safeWeight),
      caloriesBurned: session.caloriesBurned,
      dateKey: session.dateKey,
    };
  }
  return null;
}

export function getQuickLogDefaults(
  recentWorkouts: readonly WorkoutSession[],
  weightKg: number = 70,
  activities: readonly ActivityDefinition[] = ACTIVITIES,
  sports: readonly string[] = [],
): { activity: ActivityDefinition; durationMin: number; effort: WorkoutIntensity } {
  const last = getLastQuickWorkout(recentWorkouts, weightKg, activities);
  if (last) {
    return {
      activity: last.activity,
      durationMin: last.durationMin,
      effort: last.effort,
    };
  }
  return {
    activity: activities.find((item) => sports.includes(item.name)) ?? activities[0] ?? ACTIVITIES[0],
    durationMin: DEFAULT_QUICK_MINUTES,
    effort: 'moderate',
  };
}

/** Builds a quick-log WorkoutSession using the same calorie and XP formulas as TrainScreen. */
export function buildQuickActivitySession(input: {
  activity: ActivityDefinition;
  durationMin: number;
  effort: WorkoutIntensity;
  dateKey: string;
  todayDateKey: string;
  weightKg: number;
  caloriesOverride?: number;
  now?: Date;
}): WorkoutSession {
  const now = input.now ?? new Date();
  const safeWeightKg = input.weightKg > 0 ? input.weightKg : 70;
  const durationMin = clampQuickMinutes(input.durationMin);
  const caloriesBurned =
    typeof input.caloriesOverride === 'number' &&
    Number.isFinite(input.caloriesOverride) &&
    input.caloriesOverride > 0
      ? Math.round(input.caloriesOverride)
      : estimateWorkoutCalories('other', durationMin, safeWeightKg, input.effort, input.activity.met);
  return {
    id: `wo_other_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
    loggedAt: logTimestampForDate(input.dateKey, input.todayDateKey, now),
    dateKey: input.dateKey,
    category: 'other',
    activity: input.activity.name,
    title: input.activity.name,
    durationMin,
    caloriesBurned,
    xpEarned: computeWorkoutXp({ category: 'other', durationMin }),
    exercises: [],
  };
}
