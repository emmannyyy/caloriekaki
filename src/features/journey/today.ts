/** Today's three small goals, and how Kaki feels right now. */
import type { KakiMood, KakiPose, WeeklyVibe } from '../../components/kaki/types';
import { describeDay, type DayMood, type DayState } from '../../services/dayCoach';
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

const DAY_LOOK: Record<DayMood, { pose: KakiPose; mood: KakiMood }> = {
  hungry: { pose: 'wave', mood: 'happy' },
  cheering: { pose: 'wave', mood: 'happy' },
  proud: { pose: 'cheer', mood: 'proud' },
  happy: { pose: 'idle', mood: 'happy' },
};

/** What Kaki is up to on Today, and what Kaki says. Leave `day.hour` out for another day. */
export function kakiNow(input: {
  journey: Journey | null;
  day: DayState;
  /** Something logged in the last few seconds. */
  just: 'meal' | 'workout' | null;
  byHand?: boolean;
  /** Optional 7-day vibe; gently softens copy on quiet weeks without shaming. */
  weeklyVibe?: WeeklyVibe;
}): { pose: KakiPose; mood: KakiMood; line: string } {
  const { journey, day, just, byHand = false, weeklyVibe } = input;
  const said = describeDay(day, { byHand });
  const look = { ...DAY_LOOK[said.mood], line: said.line };
  const hour = day.hour;
  if (hour === undefined) return look;
  if (just === 'meal') return { pose: 'eat', mood: 'wow', line: said.line };
  if (just === 'workout') return { pose: 'lift', mood: 'proud', line: said.line };

  const open = journey !== null && !journey.todayDone;
  const next = (journey?.streak ?? 0) + 1;
  // Late on a day that's still open, being useful beats being asleep.
  if (open && next > 2 && hour >= 19) {
    return {
      pose: 'wave',
      mood: 'happy',
      line: `Anything you log makes it day ${next}. ${journey.passes > 0 ? 'Resting? A pass has you covered.' : 'Any meal or workout counts.'}`,
    };
  }
  if (hour >= 23 || hour < 5) {
    return {
      pose: 'sleep',
      mood: 'sleepy',
      line: day.mealsCount > 0 ? 'Zzz… It’s all saved. Sleep well!' : byHand ? 'Zzz… Late night bite? Log it whenever you’re ready.' : 'Zzz… Late night bite? Snap it and I’ll count it.',
    };
  }
  if (open && next > 1 && hour < 11 && day.mealsCount === 0) {
    return {
      pose: 'wave',
      mood: 'happy',
      line: byHand ? `Morning! Log your breakfast and make it day ${next}.` : `Morning! Snap your breakfast and make it day ${next}.`,
    };
  }
  if (day.hasWorkout && look.pose !== 'cheer') return { ...look, pose: 'lift', mood: 'proud' };
  if (weeklyVibe === 'rested' && day.mealsCount === 0 && !day.hasWorkout) {
    return {
      pose: 'float',
      mood: 'sleepy',
      line: byHand
        ? 'Quiet week, all good! Kaki’s resting here whenever you want to log.'
        : 'Quiet week, all good! Kaki’s resting here whenever you want to snap.',
    };
  }
  if (weeklyVibe === 'cozy' && day.mealsCount === 0 && !day.hasWorkout) {
    return {
      pose: 'idle',
      mood: 'happy',
      line: byHand
        ? 'Welcome back! Log one small thing today — no rush, lah.'
        : 'Welcome back! Snap one small meal today — no rush, lah.',
    };
  }
  if (weeklyVibe === 'radiant' && day.mealsCount > 0 && look.mood !== 'proud') {
    return { ...look, mood: 'proud' };
  }
  return look;
}
