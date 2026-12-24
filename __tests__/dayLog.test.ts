import { describe, expect, it } from '@jest/globals';
import { ACTIVITIES } from '../src/data/activities';
import {
  buildDayEntries,
  buildQuickActivitySession,
  clampQuickMinutes,
  formatSgtTime,
  getLastQuickWorkout,
  getQuickLogDefaults,
  getWorkoutRowDetail,
  logTimestampForDate,
  orderActivitiesByRecent,
  workoutBadgeLabel,
} from '../src/services/dayLog';
import { trainNav } from '../src/services/trainNavigation';
import { computeWorkoutXp, estimateWorkoutCalories } from '../src/services/workoutEngine';
import type { MealLog, WorkoutSession } from '../src/types';

function makeMeal(id: string, loggedAt: string, dateKey = '2026-12-24'): MealLog {
  return {
    id,
    loggedAt,
    dateKey,
    mealType: 'lunch',
    title: `Meal ${id}`,
    totalCalories: 500,
    totalProteinG: 30,
    totalCarbsG: 50,
    totalFatG: 15,
    uncertaintyPct: 8,
    aiProvider: 'local_heuristic',
    aiModel: 'test',
    items: [],
  };
}

function makeWorkout(overrides: Partial<WorkoutSession> & { id: string }): WorkoutSession {
  return {
    loggedAt: '2026-12-24T09:00:00+08:00',
    dateKey: '2026-12-24',
    category: 'other',
    title: 'Walk',
    durationMin: 30,
    caloriesBurned: 120,
    xpEarned: 30,
    exercises: [],
    ...overrides,
  };
}

describe('dayLog', () => {
  describe('buildDayEntries', () => {
    it('merges meals and workouts in chronological order', () => {
      const meals = [
        makeMeal('b', '2026-12-24T08:00:00+08:00'),
        makeMeal('d', '2026-12-24T19:00:00+08:00'),
      ];
      const workouts = [
        makeWorkout({ id: 'run', category: 'running', title: 'Morning run', loggedAt: '2026-12-24T06:30:00+08:00' }),
        makeWorkout({ id: 'gym', category: 'gym', title: 'Push Day', loggedAt: '2026-12-24T17:15:00+08:00' }),
      ];

      const entries = buildDayEntries(meals, workouts);
      expect(entries.map((e) => e.key)).toEqual([
        'workout:run',
        'meal:b',
        'workout:gym',
        'meal:d',
      ]);
    });

    it('breaks timestamp ties deterministically with meal before workout', () => {
      const sameTime = '2026-12-24T12:00:00+08:00';
      const entries = buildDayEntries(
        [makeMeal('m2', sameTime), makeMeal('m1', sameTime)],
        [makeWorkout({ id: 'w1', loggedAt: sameTime })],
      );
      expect(entries.map((e) => e.key)).toEqual(['meal:m1', 'meal:m2', 'workout:w1']);
    });

    it('pushes invalid timestamps to the end', () => {
      const entries = buildDayEntries(
        [makeMeal('bad', 'not-a-date')],
        [makeWorkout({ id: 'ok', loggedAt: '2026-12-24T10:00:00+08:00' })],
      );
      expect(entries.map((e) => e.key)).toEqual(['workout:ok', 'meal:bad']);
    });

    it('handles empty inputs', () => {
      expect(buildDayEntries([], [])).toEqual([]);
    });
  });

  describe('formatSgtTime & workout row helpers', () => {
    it('formats SGT time cleanly and returns empty string for invalid dates', () => {
      expect(formatSgtTime('2026-12-24T00:05:00.000Z')).toBe('8:05 AM');
      expect(formatSgtTime('2026-12-24T11:30:00.000Z')).toBe('7:30 PM');
      expect(formatSgtTime('2026-12-24T16:00:00.000Z')).toBe('12:00 AM');
      expect(formatSgtTime('invalid')).toBe('');
    });

    it('formats badge labels and details for different workout types', () => {
      expect(workoutBadgeLabel('running')).toBe('RUN');
      expect(workoutBadgeLabel('other')).toBe('SPORT');

      expect(
        getWorkoutRowDetail(
          makeWorkout({
            id: 'r',
            category: 'running',
            runMetrics: { distanceKm: 5, durationSec: 1650, paceSecPerKm: 330, runType: '5k' },
          }),
        ),
      ).toBe('5 km · 5:30/km');

      expect(
        getWorkoutRowDetail(
          makeWorkout({ id: 'g', category: 'gym', totalVolumeKg: 4200 }),
        ),
      ).toBe('4,200 kg lifted');

      expect(
        getWorkoutRowDetail(
          makeWorkout({ id: 'o', category: 'other', activity: 'Badminton' }),
        ),
      ).toBe('');
    });
  });

  describe('past-day timestamps & quick activity session builder', () => {
    it('keeps now.toISOString() for today and uses SGT dateKey for past days', () => {
      const now = new Date('2026-12-24T11:25:00.000Z'); // 19:25 SGT
      expect(logTimestampForDate('2026-12-24', '2026-12-24', now)).toBe(now.toISOString());
      expect(logTimestampForDate('2026-12-22', '2026-12-24', now)).toBe('2026-12-22T19:25:00+08:00');
    });

    it('builds a quick activity session targeting the selected past day', () => {
      const badminton = ACTIVITIES.find((a) => a.name === 'Badminton')!;
      const now = new Date('2026-12-24T11:00:00.000Z'); // 19:00 SGT
      const session = buildQuickActivitySession({
        activity: badminton,
        durationMin: 60,
        effort: 'high',
        dateKey: '2026-12-20',
        todayDateKey: '2026-12-24',
        weightKg: 72,
        now,
      });

      expect(session.dateKey).toBe('2026-12-20');
      expect(session.loggedAt).toBe('2026-12-20T19:00:00+08:00');
      expect(session.category).toBe('other');
      expect(session.activity).toBe('Badminton');
      expect(session.title).toBe('Badminton');
      expect(session.durationMin).toBe(60);
      expect(session.caloriesBurned).toBe(
        estimateWorkoutCalories('other', 60, 72, 'high', badminton.met),
      );
      expect(session.xpEarned).toBe(computeWorkoutXp({ category: 'other', durationMin: 60 }));
      expect(session.exercises).toEqual([]);
    });

    it('clamps invalid or extreme quick-log durations', () => {
      expect(clampQuickMinutes(0)).toBe(5);
      expect(clampQuickMinutes(900)).toBe(600);
      expect(clampQuickMinutes(Number.NaN)).toBe(30);
      expect(clampQuickMinutes(42.4)).toBe(42);
    });
  });

  describe('quick-log defaults & recent ordering', () => {
    it('falls back to first activity, 30 min and moderate effort with no history', () => {
      expect(getLastQuickWorkout([])).toBeNull();
      expect(getQuickLogDefaults([])).toEqual({
        activity: ACTIVITIES[0],
        durationMin: 30,
        effort: 'moderate',
      });
    });

    it('puts recent non-imported quick activities first without duplicates', () => {
      const history: WorkoutSession[] = [
        makeWorkout({ id: 'old-swim', activity: 'Swimming', title: 'Swimming', dateKey: '2026-12-10', loggedAt: '2026-12-10T08:00:00+08:00' }),
        makeWorkout({ id: 'gym', category: 'gym', title: 'Push Day', dateKey: '2026-12-23', loggedAt: '2026-12-23T18:00:00+08:00' }),
        makeWorkout({ id: 'imp', activity: 'Boxing', title: 'Boxing', dateKey: '2026-12-24', loggedAt: '2026-12-24T09:00:00+08:00', health: { uuid: 'u1', source: 'Apple Watch', imported: true } }),
        makeWorkout({ id: 'badm-1', activity: 'Badminton', title: 'Badminton', dateKey: '2026-12-22', loggedAt: '2026-12-22T20:00:00+08:00' }),
        makeWorkout({ id: 'swim-new', activity: 'Swimming', title: 'Swimming', dateKey: '2026-12-23', loggedAt: '2026-12-23T07:00:00+08:00' }),
      ];

      const ordered = orderActivitiesByRecent(history);
      expect(ordered.slice(0, 4).map((a) => a.name)).toEqual([
        'Swimming',
        'Badminton',
        'Walk',
        'Cycling',
      ]);
      expect(ordered.length).toBe(ACTIVITIES.length);
    });

    it('returns last quick workout and infers effort for defaults and one-tap repeat', () => {
      const cycling = ACTIVITIES.find((a) => a.name === 'Cycling')!;
      const highKcal = estimateWorkoutCalories('other', 45, 70, 'high', cycling.met);
      const history: WorkoutSession[] = [
        makeWorkout({
          id: 'imp',
          activity: 'Walk',
          title: 'Walk',
          dateKey: '2026-12-24',
          loggedAt: '2026-12-24T09:00:00+08:00',
          health: { uuid: 'u1', source: 'Apple Watch', imported: true },
        }),
        makeWorkout({
          id: 'c1',
          activity: 'Cycling',
          title: 'Cycling',
          durationMin: 45,
          caloriesBurned: highKcal,
          dateKey: '2026-12-23',
          loggedAt: '2026-12-23T18:00:00+08:00',
        }),
      ];

      const last = getLastQuickWorkout(history, 70);
      expect(last).not.toBeNull();
      expect(last?.activity.name).toBe('Cycling');
      expect(last?.durationMin).toBe(45);
      expect(last?.effort).toBe('high');

      const defaults = getQuickLogDefaults(history, 70);
      expect(defaults).toEqual({
        activity: cycling,
        durationMin: 45,
        effort: 'high',
      });
    });

    it('matches quick-log aliases when activity field is missing', () => {
      const history: WorkoutSession[] = [
        makeWorkout({
          id: 'alias',
          activity: undefined,
          title: 'bouldering',
          durationMin: 75,
          caloriesBurned: 0,
          dateKey: '2026-12-21',
          loggedAt: '2026-12-21T19:00:00+08:00',
        }),
      ];
      const last = getLastQuickWorkout(history, 70);
      expect(last?.activity.name).toBe('Climbing');
      expect(last?.durationMin).toBe(75);
      expect(last?.effort).toBe('moderate');
    });
  });

  describe('trainNav', () => {
    it('increments seq and clears cleanly', () => {
      trainNav.clear();
      expect(trainNav.peek()).toBeNull();
      trainNav.request({ kind: 'start_run', resume: true });
      const first = trainNav.peek();
      expect(first?.kind).toBe('start_run');
      expect(first && first.kind === 'start_run' ? first.resume : undefined).toBe(true);
      trainNav.request({ kind: 'gym' });
      const second = trainNav.peek();
      expect(second?.kind).toBe('gym');
      expect((second?.seq ?? 0) > (first?.seq ?? 0)).toBe(true);
      trainNav.clear();
      expect(trainNav.peek()).toBeNull();
    });
  });
});
