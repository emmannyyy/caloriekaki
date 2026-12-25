/**
 * Kaki's weekly vibe, worked out purely from the last 7 Singapore calendar days.
 *
 * ED-safety rule: never inspects calories, deficits, or low intake. Kaki is
 * warm and kind on quiet weeks — never sad, thinner, heavier, or ashamed.
 */
import type { WeeklyVibe } from '../../components/kaki/types';
import type { DailyGoals, MealLog, WorkoutSession } from '../../types';
import { toDay } from './engine';

export interface WeeklyVibeResult {
  vibe: WeeklyVibe;
  activeDays: number;
  workoutDays: number;
  proteinDays: number;
  badgeLabel: string;
  shortLine: string;
}

export interface WeeklyVibeInput {
  meals: readonly MealLog[];
  workouts: readonly WorkoutSession[];
  activeDateKeys: readonly string[];
  goals: Pick<DailyGoals, 'proteinG'>;
  todayDateKey: string;
}

export function computeWeeklyVibe(input: WeeklyVibeInput): WeeklyVibeResult {
  const today = toDay(input.todayDateKey);
  if (today === null) {
    return {
      vibe: 'rested',
      activeDays: 0,
      workoutDays: 0,
      proteinDays: 0,
      badgeLabel: 'Cosy',
      shortLine: 'Whenever you’re ready, Kaki’s here with kopi.',
    };
  }
  const start = today - 6;

  const activeSet = new Set<number>();
  for (const key of input.activeDateKeys) {
    const day = toDay(key);
    if (day !== null && day >= start && day <= today) activeSet.add(day);
  }

  const proteinByDay = new Map<number, number>();
  for (const meal of input.meals) {
    const day = toDay(meal.dateKey);
    if (day === null || day < start || day > today) continue;
    activeSet.add(day);
    proteinByDay.set(day, (proteinByDay.get(day) ?? 0) + (Number.isFinite(meal.totalProteinG) ? meal.totalProteinG : 0));
  }

  const workoutSet = new Set<number>();
  for (const workout of input.workouts) {
    const day = toDay(workout.dateKey);
    if (day === null || day < start || day > today) continue;
    activeSet.add(day);
    workoutSet.add(day);
  }

  const proteinGoal = Number.isFinite(input.goals.proteinG) ? input.goals.proteinG : 0;
  let proteinDays = 0;
  if (proteinGoal > 0) {
    for (const total of proteinByDay.values()) {
      if (total >= proteinGoal) proteinDays += 1;
    }
  }

  const activeDays = activeSet.size;
  const workoutDays = workoutSet.size;

  if (activeDays >= 5 || (activeDays >= 4 && workoutDays + proteinDays >= 2)) {
    return {
      vibe: 'radiant',
      activeDays,
      workoutDays,
      proteinDays,
      badgeLabel: 'Glowing',
      shortLine: `What a week — ${activeDays} active days! Kaki is buzzing.`,
    };
  }
  if (activeDays >= 3) {
    return {
      vibe: 'steady',
      activeDays,
      workoutDays,
      proteinDays,
      badgeLabel: 'Steady',
      shortLine: `${activeDays} active days this week. Nice rhythm, steady lah.`,
    };
  }
  if (activeDays >= 1) {
    return {
      vibe: 'cozy',
      activeDays,
      workoutDays,
      proteinDays,
      badgeLabel: 'Cosy',
      shortLine: 'Taking it easy this week — every small check-in counts.',
    };
  }
  return {
    vibe: 'rested',
    activeDays: 0,
    workoutDays: 0,
    proteinDays: 0,
    badgeLabel: 'Rested',
    shortLine: 'Quiet week, all good. Kaki’s rested and ready whenever you are.',
  };
}
