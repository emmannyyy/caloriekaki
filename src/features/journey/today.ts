/** Today's three small goals, and how Kaki feels right now. */
import type { KakiMood, KakiPose } from '../../components/kaki/types';
import type { DayMood } from '../../services/dayCoach';
import type { Habit } from '../../types';
import { isComeback, toDay, type Journey } from './engine';

export type ThreeKind = 'meal' | 'second_meal' | 'protein' | 'move' | 'habit';

export interface ThreeGoal {
  kind: ThreeKind;
  title: string;
  detail: string;
  done: boolean;
  habitId?: string;
  water?: boolean;
}

export const STEP_GOAL = 6000;
const isWater = (habit: Habit) => /water|hydrat/i.test(habit.name);
/**
 * Only habits that add something good. Someone's own "skip dinner" or fasting
 * habit must never become a goal we cheer for.
 */
const GOOD_HABIT = /water|hydrat|sleep|walk|stretch|step|vitamin|veg|fruit|meditat|breath/i;
const NOT_THIS = /\b(no|skip|less|avoid|fast|fasting|without|limit)\b/i;

/**
 * Picked from the date and what came before today, never from today's own
 * logs, so a goal can't change under someone halfway through the day.
 */
export function todaysThree(input: {
  journey: Journey;
  mealCount: number;
  proteinG: number;
  proteinGoalG: number;
  workoutsToday: number;
  /** Date keys of past workouts. */
  workoutDays: readonly string[];
  steps?: number;
  habits: readonly Habit[];
  habitCounts: ReadonlyMap<string, number>;
}): ThreeGoal[] {
  const { journey, mealCount, habits } = input;
  const odd = journey.today % 2 === 1;
  const daysBefore = journey.total - (journey.todayDone ? 1 : 0);

  const meal: ThreeGoal = { kind: 'meal', title: 'Log a meal', detail: mealCount > 0 ? 'Done' : 'Any meal counts', done: mealCount > 0 };

  const protein = daysBefore >= 7 && !odd && input.proteinGoalG > 0;
  const second: ThreeGoal = protein
    ? {
        kind: 'protein',
        title: 'Protein goal',
        detail: `${Math.round(input.proteinG).toLocaleString('en-SG')} of ${Math.round(input.proteinGoalG).toLocaleString('en-SG')}g`,
        done: input.proteinG >= input.proteinGoalG,
      }
    : { kind: 'second_meal', title: 'Log another', detail: mealCount > 1 ? 'Done' : 'A second meal', done: mealCount > 1 };

  const good = habits.filter((habit) => !habit.archived && GOOD_HABIT.test(habit.name) && !NOT_THIS.test(habit.name));
  const habit = good.find(isWater) ?? good[0];
  const past = input.workoutDays.map((key) => journey.today - (toDay(key) ?? 0)).filter((ago) => ago > 0 && ago <= 14);
  // The day after a workout asks for something gentler.
  const move = !habit || (past.length > 0 ? !past.includes(1) : odd);
  let third: ThreeGoal;
  if (move || !habit) {
    const done = input.workoutsToday > 0 || (input.steps ?? 0) >= STEP_GOAL;
    third = {
      kind: 'move',
      title: 'Get moving',
      detail: done ? 'Done' : input.steps ? `${input.steps.toLocaleString('en-SG')} steps so far` : 'Any run or workout',
      done,
    };
  } else {
    const target = Math.max(1, habit.targetCount);
    const count = Math.max(0, input.habitCounts.get(habit.id) ?? 0);
    third = {
      kind: 'habit',
      title: isWater(habit) ? 'Drink water' : habit.name,
      detail: `${count} of ${target}${isWater(habit) && habit.unit ? ` ${habit.unit}` : ''}`,
      done: count >= target,
      habitId: habit.id,
      water: isWater(habit),
    };
  }
  return [meal, second, third];
}

/** Kaki's face on the week strip. Never sad about a missed day. */
export function kakiFace(journey: Journey, hour: number): KakiMood {
  if (journey.todayDone) return journey.streak >= 3 ? 'proud' : 'happy';
  if (hour >= 23 || hour < 6) return 'sleepy';
  return 'happy';
}

/** The line under the week strip, only around a break. */
export function comebackLine(journey: Journey): string | null {
  const total = `${journey.total.toLocaleString('en-SG')} active ${journey.total === 1 ? 'day' : 'days'}`;
  if (isComeback(journey)) {
    return journey.best > 1
      ? `Welcome back! Your best streak of ${journey.best} and all ${total} still count.`
      : `Welcome back! Your ${total} still ${journey.total === 1 ? 'counts' : 'count'}.`;
  }
  // Older days exist, so this first day is a fresh start rather than someone's very first.
  if (journey.todayDone && journey.streak === 1 && journey.total > 1) return `You’re back! That’s ${total} so far.`;
  return null;
}

export const DAY_LOOK: Record<DayMood, { pose: KakiPose; mood: KakiMood }> = {
  hungry: { pose: 'eat', mood: 'happy' },
  cheering: { pose: 'wave', mood: 'happy' },
  proud: { pose: 'cheer', mood: 'proud' },
  happy: { pose: 'idle', mood: 'happy' },
};
