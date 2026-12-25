/**
 * Clams currency calculation.
 *
 * Earned clams are computed purely from logged history (meals, protein, water,
 * workouts, streak milestones, badges, and server-verified invite bonuses).
 * Only spending lives in the SQLite `clam_ledger` table.
 *
 * ED-safety rule: calorie deficits and low intake never earn clams.
 */
import type { ClamLedgerEntry, DailyGoals, Habit, HabitLog, MealLog, WorkoutSession } from '../../types';
import type { BadgeEvaluation } from './badges';
import { MILESTONES, toDay, type Journey } from './engine';

export const CLAM_RULES = {
  firstMeal: 2,
  secondMeal: 1,
  thirdMeal: 1,
  proteinHit: 3,
  waterHit: 2,
  workout: 3,
} as const;

export const STREAK_CLAM_REWARDS: Readonly<Record<(typeof MILESTONES)[number], number>> = {
  3: 10,
  7: 20,
  14: 30,
  30: 50,
  50: 75,
  100: 120,
  200: 180,
  365: 300,
};

export interface ClamBreakdown {
  meals: number;
  protein: number;
  water: number;
  workouts: number;
  streaks: number;
  badges: number;
  referrals: number;
}

export interface ClamSummary {
  earned: number;
  spent: number;
  balance: number;
  todayEarned: number;
  breakdown: ClamBreakdown;
}

export interface ComputeClamsInput {
  meals: readonly MealLog[];
  workouts: readonly WorkoutSession[];
  habitLogs: readonly HabitLog[];
  habits: readonly Habit[];
  goals: Pick<DailyGoals, 'proteinG'>;
  journey: Pick<Journey, 'best'>;
  badges: Pick<BadgeEvaluation, 'earnedClams'>;
  ledger: readonly ClamLedgerEntry[];
  referralBonusClams?: number;
  todayDateKey: string;
}

const isWaterHabit = (habit: Habit) => /water|hydrat/i.test(`${habit.name} ${habit.id}`);

function mealClamsForCount(count: number): number {
  if (count <= 0) return 0;
  if (count === 1) return CLAM_RULES.firstMeal;
  if (count === 2) return CLAM_RULES.firstMeal + CLAM_RULES.secondMeal;
  return CLAM_RULES.firstMeal + CLAM_RULES.secondMeal + CLAM_RULES.thirdMeal;
}

export function computeClams(input: ComputeClamsInput): ClamSummary {
  const today = toDay(input.todayDateKey);
  const validDay = (dateKey: string): number | null => {
    if (today === null) return null;
    const day = toDay(dateKey);
    return day !== null && day <= today ? day : null;
  };

  const mealCountByDay = new Map<number, number>();
  const proteinByDay = new Map<number, number>();
  for (const meal of input.meals) {
    const day = validDay(meal.dateKey);
    if (day === null) continue;
    mealCountByDay.set(day, (mealCountByDay.get(day) ?? 0) + 1);
    proteinByDay.set(day, (proteinByDay.get(day) ?? 0) + (Number.isFinite(meal.totalProteinG) ? meal.totalProteinG : 0));
  }

  let mealsClams = 0;
  let todayMeals = 0;
  for (const [day, count] of mealCountByDay.entries()) {
    const amount = mealClamsForCount(count);
    mealsClams += amount;
    if (today !== null && day === today) todayMeals = amount;
  }

  const proteinGoal = Number.isFinite(input.goals.proteinG) ? input.goals.proteinG : 0;
  let proteinClams = 0;
  let todayProtein = 0;
  if (proteinGoal > 0) {
    for (const [day, grams] of proteinByDay.entries()) {
      if (grams >= proteinGoal) {
        proteinClams += CLAM_RULES.proteinHit;
        if (today !== null && day === today) todayProtein = CLAM_RULES.proteinHit;
      }
    }
  }

  const waterTargets = new Map<string, number>();
  for (const habit of input.habits) {
    if (!habit.archived && isWaterHabit(habit)) {
      waterTargets.set(habit.id, Math.max(1, habit.targetCount));
    }
  }
  const waterHitDays = new Set<number>();
  for (const log of input.habitLogs) {
    const day = validDay(log.dateKey);
    if (day === null) continue;
    const target = waterTargets.get(log.habitId);
    if (target !== undefined && log.count >= target) {
      waterHitDays.add(day);
    }
  }
  const waterClams = waterHitDays.size * CLAM_RULES.waterHit;
  const todayWater = today !== null && waterHitDays.has(today) ? CLAM_RULES.waterHit : 0;

  const workoutDays = new Set<number>();
  for (const workout of input.workouts) {
    const day = validDay(workout.dateKey);
    if (day !== null) workoutDays.add(day);
  }
  const workoutsClams = workoutDays.size * CLAM_RULES.workout;
  const todayWorkouts = today !== null && workoutDays.has(today) ? CLAM_RULES.workout : 0;

  let streaksClams = 0;
  for (const days of MILESTONES) {
    if (input.journey.best >= days) {
      streaksClams += STREAK_CLAM_REWARDS[days];
    }
  }

  const badgesClams = Math.max(0, Math.floor(input.badges.earnedClams));
  const referralsClams = Math.max(0, Math.floor(input.referralBonusClams ?? 0));

  const earned =
    mealsClams + proteinClams + waterClams + workoutsClams + streaksClams + badgesClams + referralsClams;

  let spent = 0;
  for (const entry of input.ledger) {
    if (!Number.isFinite(entry.amount) || entry.amount <= 0) continue;
    spent += entry.kind === 'spend' ? Math.round(entry.amount) : -Math.round(entry.amount);
  }
  spent = Math.max(0, spent);

  return {
    earned,
    spent,
    balance: Math.max(0, earned - spent),
    todayEarned: todayMeals + todayProtein + todayWater + todayWorkouts,
    breakdown: {
      meals: mealsClams,
      protein: proteinClams,
      water: waterClams,
      workouts: workoutsClams,
      streaks: streaksClams,
      badges: badgesClams,
      referrals: referralsClams,
    },
  };
}
