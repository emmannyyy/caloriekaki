import { describe, expect, it } from '@jest/globals';
import { InMemoryRepository, getSgtDateKey } from '../src/db/repository';
import {
  achievementsOf,
  computeJourney,
  describeCelebration,
  isComeback,
  isOutfitUnlocked,
  monthView,
  OUTFITS,
  shiftMonth,
  STAGES,
  toDateKey,
  toDay,
  weekView,
  nextUnlock,
  type Journey,
} from '../src/features/journey/engine';
import { celebrationsHeld, holdCelebrations } from '../src/features/journey/hold';
import { eveningMinutes, planReminders } from '../src/features/journey/reminders';
import { firstState, newAchievements, parseJourneyState, wornOutfit } from '../src/features/journey/state';
import { comebackLine, kakiNow, todaysThree } from '../src/features/journey/today';
import { DEFAULT_GOALS, DEFAULT_HABITS } from '../src/db/schema';
import type { ExportBundle, MealLog } from '../src/types';

const TODAY = '2026-12-24';
const today = toDay(TODAY)!;
/** Date keys for days counted back from today: 0 is today. */
const ago = (...days: number[]) => days.map((day) => toDateKey(today - day));
const run = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => toDateKey(today - from + i));
const at = (keys: string[]) => computeJourney(keys, TODAY);

describe('dates', () => {
  it('rejects anything that is not a real date', () => {
    expect(toDay('2026-02-29')).toBeNull();
    expect(toDay('2024-02-29')).not.toBeNull();
    expect(toDay('2026-13-01')).toBeNull();
    expect(toDay('2026-1-1')).toBeNull();
    expect(toDay('')).toBeNull();
    expect(at(['nonsense', TODAY]).total).toBe(1);
  });

  it('turns the day over at midnight in Singapore', () => {
    const before = new Date('2026-12-24T15:59:59Z');
    const after = new Date('2026-12-24T16:00:00Z');
    expect(getSgtDateKey(before)).toBe('2026-12-24');
    expect(getSgtDateKey(after)).toBe('2026-12-25');
    const logs = ['2026-12-23', '2026-12-24'];
    expect(computeJourney(logs, getSgtDateKey(before))).toMatchObject({ streak: 2, todayDone: true });
    expect(computeJourney(logs, getSgtDateKey(after))).toMatchObject({ streak: 2, todayDone: false });
  });
});

describe('streak', () => {
  it('starts empty', () => {
    expect(at([])).toMatchObject({ streak: 0, best: 0, total: 0, passes: 0, daysAway: null, stage: 'pup', nextMilestone: 3 });
  });

  it('counts a day once however much was logged', () => {
    expect(at([TODAY, TODAY, TODAY])).toMatchObject({ streak: 1, total: 1 });
  });

  it('is not broken, and spends nothing, while today is still open', () => {
    expect(at(run(3, 1))).toMatchObject({ streak: 3, todayDone: false, daysAway: 1 });
    expect(at(run(7, 1))).toMatchObject({ streak: 7, passes: 1 });
  });

  it('ends after a missed day without a pass', () => {
    expect(at(run(6, 2))).toMatchObject({ streak: 0, best: 5, total: 5 });
    expect(at([...run(6, 2), TODAY])).toMatchObject({ streak: 1, best: 5, total: 6 });
  });

  it('spends a pass on a missed day, which keeps the streak but adds nothing', () => {
    const journey = at([...run(9, 3), ...run(1, 0)]);
    expect(journey).toMatchObject({ streak: 9, passes: 0, total: 9 });
    expect([...journey.passed]).toEqual([today - 2]);
  });

  it('needs seven days in a row, so a passed day starts that count again', () => {
    // 7 days earn one, a miss spends it, then 6 more are not enough for another.
    expect(at([...run(13, 7), ...run(5, 0)])).toMatchObject({ streak: 13, passes: 0, daysToPass: 1 });
    expect(at([...run(14, 8), ...run(6, 0)])).toMatchObject({ streak: 14, passes: 1 });
  });

  it('holds two passes at most', () => {
    expect(at(run(13, 0)).passes).toBe(2);
    expect(at(run(40, 0)).passes).toBe(2);
  });

  it('covers two missed days with two passes and ends on the third', () => {
    expect(at([...run(16, 3), TODAY])).toMatchObject({ streak: 15, passes: 0 });
    expect(at([...run(17, 4), TODAY])).toMatchObject({ streak: 1, passes: 0, best: 14 });
    expect(at(run(17, 4))).toMatchObject({ streak: 0, passes: 0 });
  });

  it('ignores future dates until they arrive', () => {
    const keys = [...ago(1, 0), toDateKey(today + 1), toDateKey(today + 400)];
    expect(at(keys)).toMatchObject({ streak: 2, total: 2 });
    expect(computeJourney(keys, toDateKey(today + 1))).toMatchObject({ streak: 3, total: 3 });
  });

  it('joins streaks when a gap is filled in later, in any order', () => {
    expect(at(ago(0, 1, 3, 4)).streak).toBe(2);
    expect(at(ago(3, 0, 4, 2, 1)).streak).toBe(5);
  });

  it('follows deleted logs back down', () => {
    const keys = run(13, 0);
    expect(at(keys)).toMatchObject({ stage: 'athlete', best: 14 });
    expect(at(keys.slice(0, -1))).toMatchObject({ stage: 'paddler', best: 13, streak: 13 });
  });

  it('runs across leap days and new year', () => {
    expect(computeJourney(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-01').streak).toBe(3);
    expect(computeJourney(['2027-02-28', '2027-03-01'], '2027-03-01').streak).toBe(2);
    expect(computeJourney(['2026-12-31', '2027-01-01'], '2027-01-01').streak).toBe(2);
  });

  it('is quick with decades of logs and one stray ancient date', () => {
    const keys = ['0101-01-01', ...run(12_000, 0)];
    const start = Date.now();
    const journey = at(keys);
    expect(Date.now() - start).toBeLessThan(500);
    expect(journey).toMatchObject({ streak: 12_001, total: 12_002, nextMilestone: null, nextStage: null });
  });
});

describe('growth and unlocks', () => {
  it.each(STAGES.filter((stage) => stage.at > 0).map((stage) => [stage.id, stage.at] as const))('reaches %s at %i active days', (id, days) => {
    expect(at(run(days - 1, 0)).stage).toBe(id);
    expect(at(run(days - 2, 0)).stage).not.toBe(id);
  });

  it('grows on total days even when streaks keep ending', () => {
    const everyOther = Array.from({ length: 50 }, (_, i) => toDateKey(today - i * 2));
    expect(at(everyOther)).toMatchObject({ stage: 'champion', streak: 1 });
  });

  it('unlocks something often in the first month', () => {
    const daysWithNews = Array.from({ length: 30 }, (_, i) => i + 1).filter(
      (days) => achievementsOf(at(run(days - 1, 0))).length > achievementsOf(at(days > 1 ? run(days - 2, 0) : [])).length,
    );
    expect(daysWithNews).toEqual([2, 3, 5, 7, 10, 14, 21, 30]);
    expect(isOutfitUnlocked('headband', at([]))).toBe(true);
    expect(OUTFITS.every((outfit) => isOutfitUnlocked(outfit.id, at(run(99, 0))))).toBe(true);
  });
});

describe('calendar', () => {
  it('shows this week from Monday', () => {
    const week = weekView(at([...run(10, 4), ...ago(2, 1)])); // Thursday 24 Dec 2026
    expect(week.map((cell) => cell.dateKey)[0]).toBe('2026-12-21');
    expect(week.map((cell) => cell.status)).toEqual(['pass', 'done', 'done', 'open', 'future', 'future', 'future']);
    expect(week[3].isToday).toBe(true);
  });

  it('lays out any month, leap ones included', () => {
    const february = monthView(at([]), '2028-02');
    expect(february.label).toBe('February 2028');
    expect(february.weeks.flat().filter(Boolean)).toHaveLength(29);
    expect(february.weeks[0].indexOf(february.weeks[0].find(Boolean)!)).toBe(1); // a Tuesday
    expect(february.weeks.every((week) => week.length === 7)).toBe(true);
    expect(monthView(at(run(3, 0)), '2026-12').doneCount).toBe(4);
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
  });
});

describe('celebrations', () => {
  it('has nothing waiting for someone who updates with a long history', () => {
    const journey = at(run(60, 1));
    expect(newAchievements(firstState(journey), journey)).toEqual([]);
  });

  it('rolls everything one log reached into one celebration, once', () => {
    let state = firstState(at(run(2, 1)));
    const journey = at(run(2, 0));
    const ids = newAchievements(state, journey);
    expect(ids).toEqual(['streak-3', 'stage-paddler']);
    expect(describeCelebration(ids, journey)).toMatchObject({ title: '3 day streak!', milestone: 3, stage: 'paddler', outfit: null });
    state = { ...state, celebrated: [...state.celebrated, ...ids] };
    expect(newAchievements(state, journey)).toEqual([]);
    // Undo, then log again.
    expect(newAchievements(state, at(run(2, 1)))).toEqual([]);
    expect(newAchievements(state, journey)).toEqual([]);
  });

  it('names the biggest of many', () => {
    const journey = at(run(99, 0));
    expect(describeCelebration(achievementsOf(journey), journey)).toMatchObject({ title: '100 day streak!', stage: 'champion', outfit: 'crown' });
  });

  it('reads well for every stage', () => {
    const titles = STAGES.slice(1).map((stage) => describeCelebration([`stage-${stage.id}`], at([TODAY])).title);
    expect(titles).toEqual(['Kaki is now a Paddler!', 'Kaki is now an Athlete!', 'Kaki is now a Champion!', 'Kaki is now a Legend!']);
  });

  it('waits while anything else is open', () => {
    const first = holdCelebrations();
    const second = holdCelebrations();
    first();
    first();
    expect(celebrationsHeld()).toBe(true);
    second();
    expect(celebrationsHeld()).toBe(false);
  });
});

describe('saved choices', () => {
  it('drops damaged data and keeps good data', () => {
    expect(parseJourneyState(null)).toBeNull();
    expect(parseJourneyState({ outfit: 'cap' })).toBeNull();
    expect(parseJourneyState({ celebrated: ['streak-3', 4], outfit: 'tuxedo', reminders: 'yes' })).toEqual({
      v: 1, celebrated: ['streak-3'], outfit: 'none',
    });
  });

  it('shows the stage gear while a chosen outfit is locked again', () => {
    const state = { v: 1 as const, celebrated: [], outfit: 'cap' as const };
    expect(wornOutfit(state, at(run(4, 0)))).toBe('cap');
    expect(wornOutfit(state, at(run(3, 0)))).toBeUndefined();
    expect(wornOutfit({ ...state, outfit: 'none' }, at([]))).toBeUndefined();
  });

  it('counts meals and workouts, and travels with a backup and a wipe', async () => {
    const repo = new InMemoryRepository();
    await repo.saveMeal({ id: 'm', dateKey: TODAY, loggedAt: `${TODAY}T12:00:00+08:00`, items: [] } as unknown as MealLog);
    await repo.saveJourneyState({ v: 1, celebrated: ['outfit-towel'], outfit: 'towel', reminders: false });
    const bundle: ExportBundle = await repo.exportAllData();
    bundle.workouts.push({ id: 'w', dateKey: ago(1)[0], loggedAt: '', title: 'Run', activityType: 'run', durationMin: 20, caloriesBurned: 100 });

    const other = new InMemoryRepository();
    await other.importBundle(JSON.parse(JSON.stringify(bundle)) as ExportBundle);
    expect(await other.getStreakDays(TODAY)).toBe(2);
    expect((await other.getDailySummary(TODAY)).streakDays).toBe(2);
    expect(await other.getJourneyState()).toEqual({ v: 1, celebrated: ['outfit-towel'], outfit: 'towel', reminders: false });
    // A backup from before the journey existed starts it fresh.
    await other.importBundle({ ...bundle, journey: undefined });
    expect(await other.getJourneyState()).toBeNull();
    await repo.wipeAllLocalData();
    expect(await repo.getJourneyState()).toBeNull();
  });
});

describe('today', () => {
  const base = {
    journey: at(ago(1)),
    mealCount: 0,
    proteinG: 0,
    proteinGoalG: 140,
    workoutsToday: 0,
    workoutDays: [] as string[],
    habits: DEFAULT_HABITS,
    habitCounts: new Map<string, number>(),
  };

  it('gives three different goals and finishes all of them', () => {
    const goals = todaysThree(base);
    expect(goals).toHaveLength(3);
    expect(goals.some((goal) => goal.done)).toBe(false);
    const done = todaysThree({ ...base, mealCount: 2, proteinG: 150, workoutsToday: 1, habitCounts: new Map([['habit-water', 8]]) });
    expect(done.every((goal) => goal.done)).toBe(true);
  });

  it('never changes the goals because of what was logged today', () => {
    for (let day = 0; day < 4; day += 1) {
      const key = toDateKey(today + day);
      const past = run(9, 1);
      const before = todaysThree({ ...base, journey: computeJourney(past, key) });
      const after = todaysThree({
        ...base, journey: computeJourney([...past, key], key), mealCount: 3, proteinG: 200, workoutsToday: 1, workoutDays: [key],
      });
      expect(after.map((goal) => goal.kind)).toEqual(before.map((goal) => goal.kind));
    }
  });

  it('only ever cheers for habits that add something good', () => {
    const habit = (name: string) => ({ ...DEFAULT_HABITS[0], id: name, name });
    const habits = [habit('Skip dinner'), habit('Fasting 16h'), habit('No sugary drinks'), habit('Under 1500 kcal'), habit('Less walking snacks')];
    for (let day = 0; day < 4; day += 1) {
      const key = toDateKey(today + day);
      expect(todaysThree({ ...base, journey: computeJourney([], key), habits })[2].kind).toBe('move');
    }
    const kinds = [0, 1].map((day) => todaysThree({ ...base, journey: computeJourney([], toDateKey(today + day)), habits: [habit('Sleep by 11')] })[2].kind);
    expect(kinds.sort()).toEqual(['habit', 'move']);
  });

  it('asks for something gentler the day after a workout', () => {
    expect(todaysThree({ ...base, workoutDays: ago(1) })[2].kind).toBe('habit');
    expect(todaysThree({ ...base, workoutDays: ago(2) })[2].kind).toBe('move');
  });

  it('welcomes people back after a break and never on day one', () => {
    const away = at(run(12, 8));
    expect(isComeback(away)).toBe(true);
    expect(comebackLine(away)).toBe('Welcome back! Your best streak of 5 and all 5 active days still count.');
    expect(comebackLine(at([...run(12, 8), TODAY]))).toBe('You’re back! That’s 6 active days so far.');
    expect(comebackLine(at([]))).toBeNull();
    expect(comebackLine(at([TODAY]))).toBeNull();
    expect(comebackLine(at(run(3, 1)))).toBeNull();
    expect(comebackLine(at(ago(4)))).toBe('Welcome back! Your 1 active day still counts.');
  });
});

describe('what comes next', () => {
  it('names the closest unlock and whether today or tomorrow gets there', () => {
    expect(nextUnlock(at([]))?.text).toBe('Log anything to start your streak');
    expect(nextUnlock(at(run(2, 1)))?.text).toBe('Log today and Kaki becomes a Paddler');
    expect(nextUnlock(at(run(1, 0)))?.text).toBe('Log tomorrow and Kaki becomes a Paddler');
    expect(nextUnlock(at(run(8, 1)))?.text).toBe('2 more active days and Kaki gets an apron');
    expect(nextUnlock(at(run(400, 1)))).toBeNull();
  });
});

describe('Kaki on Today', () => {
  const day = { mealsCount: 0, caloriesEaten: 0, caloriesGoal: 2000, proteinG: 0, proteinGoalG: 120, fatG: 0, fatGoalG: 60, hasWorkout: false };
  const ate = { ...day, mealsCount: 1, caloriesEaten: 600, proteinG: 30 };
  const now = (journey: Journey, state: typeof day & { hour?: number }, just: 'meal' | 'workout' | null = null) => kakiNow({ journey, day: state, just });

  it('reacts to what was just logged, at any hour', () => {
    expect(now(at(run(3, 0)), { ...ate, hour: 2 }, 'meal').pose).toBe('eat');
    expect(now(at(run(3, 0)), { ...ate, hour: 20 }, 'workout').pose).toBe('lift');
  });

  it('greets the morning, sleeps at night, and stays up for an open streak', () => {
    expect(now(at(run(3, 1)), { ...day, hour: 8 }).line).toBe('Morning! Snap your breakfast and make it day 4.');
    expect(now(at(run(3, 0)), { ...ate, hour: 23 })).toMatchObject({ pose: 'sleep', mood: 'sleepy' });
    const open = now(at(run(8, 1)), { ...day, hour: 21 });
    expect(open).toMatchObject({ pose: 'wave', line: 'Anything you log makes it day 9. Resting? A pass has you covered.' });
    expect(now(at(run(3, 1)), { ...day, hour: 23 }).line).toBe('Anything you log makes it day 4. Any meal or workout counts.');
  });

  it('never looks worried and says nothing about now on another day', () => {
    for (const hour of [1, 8, 13, 20, 23]) {
      for (const journey of [at([]), at(ago(5)), at(run(8, 1)), at(run(3, 0))]) expect(now(journey, { ...day, hour }).mood).not.toBe('worried');
    }
    expect(now(at(run(8, 1)), day).line).toBe('Nothing logged on this day.');
  });
});

describe('reminders', () => {
  const noon = new Date(`${TODAY}T12:00:00+08:00`);
  const plan = (keys: string[], now = noon, minutes = 1230) =>
    planReminders({ journey: at(keys), dateKeys: keys, now, minutes });
  const days = (keys: string[], now?: Date) => plan(keys, now).map((reminder) => toDay(reminder.dateKey)! - today);

  it('reminds tonight when the streak is alive and today is open', () => {
    expect(days(run(3, 1))).toEqual([0, 2, 6]);
    expect(plan(run(3, 1))[0].at.toISOString()).toBe('2026-12-24T12:30:00.000Z');
  });

  it('moves on to tomorrow once something is logged', () => {
    expect(days(run(3, 0))).toEqual([1, 3, 7]);
  });

  it('keeps reminding while passes hold the streak, then only twice more', () => {
    expect(days(run(13, 0))).toEqual([1, 2, 3, 7]);
    expect(plan(run(13, 0)).map((reminder) => reminder.body.includes('pass'))).toEqual([true, true, false, false]);
  });

  it('leaves a one day streak alone but still says hi later', () => {
    expect(days(ago(0))).toEqual([3, 7]);
    expect(days(ago(4))).toEqual([3]);
    expect(days(ago(8))).toEqual([]);
    expect(days([])).toEqual([]);
  });

  it('never plans in the past, twice a day, or on a day already logged ahead', () => {
    expect(days(run(3, 1), new Date(`${TODAY}T21:00:00+08:00`))).toEqual([2, 6]);
    const all = days(run(30, 0));
    expect(new Set(all).size).toBe(all.length);
    expect(days([...run(3, 0), toDateKey(today + 1)])).toEqual([3, 7]);
  });

  it('stays clear of a late dinner reminder', () => {
    const withDinner = (hour: number, enabled = true) => ({ ...DEFAULT_GOALS.reminders, dinner: { enabled, hour, minute: 0 } });
    expect(eveningMinutes(withDinner(19))).toBe(20 * 60 + 30);
    expect(eveningMinutes(withDinner(20))).toBe(21 * 60);
    expect(eveningMinutes(withDinner(22))).toBe(21 * 60 + 30);
    expect(eveningMinutes(withDinner(22, false))).toBe(20 * 60 + 30);
  });
});
