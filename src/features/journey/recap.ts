/**
 * Weekly recap summary for shareable 4:5 Post & 9:16 Story cards.
 *
 * Privacy rule: weight is ALWAYS null unless `includeWeight === true`.
 */
import type { WeeklyVibe } from '../../components/kaki/types';
import type { DailyGoals, MealLog, WorkoutSession } from '../../types';
import type { BadgeProgress } from './badges';
import { toDateKey, toDay, type Journey } from './engine';
import { computeWeeklyVibe } from './weeklyVibe';

export interface RecapStat {
  label: string;
  value: string;
}

export interface WeeklyRecap {
  dateRangeLabel: string;
  vibe: WeeklyVibe;
  vibeLabel: string;
  vibeLine: string;
  activeDays: number;
  streak: number;
  mealsLogged: number;
  workoutsCount: number;
  proteinDays: number;
  topBadges: BadgeProgress[];
  stats: RecapStat[];
  weightLabel: string | null;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortDay(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number);
  return `${d} ${SHORT_MONTHS[(m || 1) - 1] ?? ''}`;
}

export interface ComputeWeeklyRecapInput {
  meals: readonly MealLog[];
  workouts: readonly WorkoutSession[];
  activeDateKeys: readonly string[];
  goals: Pick<DailyGoals, 'proteinG'>;
  journey: Pick<Journey, 'streak' | 'best' | 'total'>;
  badges: readonly BadgeProgress[];
  todayDateKey: string;
  includeWeight?: boolean;
  weightKg?: number | null;
}

export function computeWeeklyRecap(input: ComputeWeeklyRecapInput): WeeklyRecap {
  const today = toDay(input.todayDateKey);
  const start = today !== null ? today - 6 : null;
  const startKey = start !== null ? toDateKey(start) : input.todayDateKey;
  const dateRangeLabel = `${formatShortDay(startKey)} – ${formatShortDay(input.todayDateKey)}`;

  const vibeResult = computeWeeklyVibe({
    meals: input.meals,
    workouts: input.workouts,
    activeDateKeys: input.activeDateKeys,
    goals: input.goals,
    todayDateKey: input.todayDateKey,
  });

  let mealsLogged = 0;
  if (today !== null && start !== null) {
    for (const meal of input.meals) {
      const day = toDay(meal.dateKey);
      if (day !== null && day >= start && day <= today) mealsLogged += 1;
    }
  }

  let workoutsCount = 0;
  if (today !== null && start !== null) {
    for (const workout of input.workouts) {
      const day = toDay(workout.dateKey);
      if (day !== null && day >= start && day <= today) workoutsCount += 1;
    }
  }

  const topBadges = input.badges.filter((b) => b.earned).slice(-3).reverse();

  const stats: RecapStat[] = [
    { label: 'Days', value: `${vibeResult.activeDays}/7` },
    { label: 'Streak', value: `${input.journey.streak}` },
    { label: 'Meals', value: `${mealsLogged}` },
    { label: 'Workouts', value: `${workoutsCount}` },
  ];

  // Never include weight unless explicitly opted in.
  const weightLabel =
    input.includeWeight === true && typeof input.weightKg === 'number' && Number.isFinite(input.weightKg) && input.weightKg > 0
      ? `${(Math.round(input.weightKg * 10) / 10).toFixed(1)} kg`
      : null;

  return {
    dateRangeLabel,
    vibe: vibeResult.vibe,
    vibeLabel: vibeResult.badgeLabel,
    vibeLine: vibeResult.shortLine,
    activeDays: vibeResult.activeDays,
    streak: input.journey.streak,
    mealsLogged,
    workoutsCount,
    proteinDays: vibeResult.proteinDays,
    topBadges,
    stats,
    weightLabel,
  };
}
