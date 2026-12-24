import { describe, expect, it } from '@jest/globals';
import {
  describeSet, exerciseProgress, gymMinutes, lastPerformance, personalBests, runHistory, suggestNext,
  targetReps, weeklyMuscleSets, weeklyTotals, weekStartKey, weeksInARow,
} from '../src/services/trainProgress';
import { activityName, mergeHealthWorkouts, minutesAsleep, type HealthWorkout } from '../src/services/healthMerge';
import { findActivity } from '../src/data/activities';
import { getExerciseById } from '../src/data/exercises';
import type { WorkoutSession, WorkoutSet } from '../src/types';

const set = (weightKg: number | undefined, reps: number, completed = true): WorkoutSet => ({ setNumber: 1, weightKg, reps, completed });
const session = (over: Partial<WorkoutSession>): WorkoutSession => ({
  id: 'a', loggedAt: '2026-12-22T10:00:00.000Z', dateKey: '2026-12-22', category: 'gym', title: 'Push Day',
  durationMin: 60, caloriesBurned: 300, xpEarned: 0, exercises: [], ...over,
});
const bench = (id: string, dateKey: string, sets: WorkoutSet[]) =>
  session({ id, dateKey, loggedAt: `${dateKey}T10:00:00.000Z`, exercises: [{ exerciseId: 'gym-barbell-bench-press', name: 'Barbell Bench Press', equipment: 'barbell', sets }] });

describe('weeks', () => {
  it('starts weeks on Monday', () => {
    expect(weekStartKey('2026-12-22')).toBe('2026-12-21');
    expect(weekStartKey('2026-12-21')).toBe('2026-12-21');
    expect(weekStartKey('2026-12-20')).toBe('2026-12-14');
  });
  it('fills empty weeks and ignores older ones', () => {
    const weeks = weeklyTotals([session({}), session({ dateKey: '2026-12-08' }), session({ dateKey: '2026-01-01' })], '2026-12-22', 3);
    expect(weeks.map((w) => w.workouts)).toEqual([1, 0, 1]);
  });
  it('keeps a streak alive until the week is over', () => {
    const week = (workouts: number) => ({ weekStart: '', workouts, minutes: 0, distanceKm: 0, volumeKg: 0 });
    expect(weeksInARow([week(1), week(3), week(4), week(1)], 3)).toBe(2);
    expect(weeksInARow([week(3), week(3)], 3)).toBe(2);
    expect(weeksInARow([week(3), week(0), week(1)], 3)).toBe(0);
  });
});

describe('gym progress', () => {
  const history = [
    bench('1', '2026-12-01', [set(60, 8), set(60, 8)]),
    bench('2', '2026-12-08', [set(60, 10), set(60, 10)]),
    bench('3', '2026-12-15', [set(100, 1, false)]),
  ];
  it('uses the latest session that was really done', () => {
    expect(lastPerformance(history, 'gym-barbell-bench-press')?.dateKey).toBe('2026-12-08');
    expect(lastPerformance(history, 'gym-deadlift')).toBeNull();
  });
  it('goes by the day of the workout, not when it was typed in', () => {
    const addedLate = { ...bench('4', '2026-12-02', [set(50, 8)]), loggedAt: '2026-12-20T10:00:00.000Z' };
    expect(lastPerformance([addedLate, ...history], 'gym-barbell-bench-press')?.dateKey).toBe('2026-12-08');
  });
  it('tracks estimated max and personal bests, not first attempts', () => {
    const [lift] = exerciseProgress(history);
    expect(lift.points.map((p) => p.value)).toEqual([76, 80]);
    expect(lift.change).toBe(4);
    expect(personalBests([lift])).toEqual([expect.objectContaining({ dateKey: '2026-12-08', gain: '+4 kg est. max' })]);
  });
  it('reads rep targets', () => {
    expect(targetReps('4 x 6-8')).toEqual({ low: 6, high: 8 });
    expect(targetReps('3 x 5')).toEqual({ low: 5, high: 5 });
    expect(targetReps('3 x max')).toBeNull();
    expect(targetReps('3 x 60s')).toBeNull();
  });
  it('adds weight only when every set reached the top of the range', () => {
    const def = getExerciseById('gym-barbell-bench-press')!; // 4 x 6-8
    expect(suggestNext(def, [set(60, 8), set(60, 8)])).toContain('62.5 kg');
    expect(suggestNext(def, [set(60, 8), set(60, 6)])).toContain('Stay at 60 kg');
    expect(suggestNext(def, [set(40, 12), set(60, 8)])).toContain('Stay at 60 kg');
    expect(suggestNext(def, [])).toBeNull();
  });
  it('gives helper muscles half a set', () => {
    const sets = Object.fromEntries(weeklyMuscleSets([bench('1', '2026-12-22', [set(60, 8), set(60, 8), set(60, 8, false)])], '2026-12-22').map((m) => [m.muscle, m.sets]));
    expect(sets).toMatchObject({ Chest: 2, Triceps: 1, Shoulders: 1, Back: 0 });
  });
  it('writes sets the way people say them', () => {
    expect(describeSet(set(62.5, 8))).toBe('62.5×8');
    expect(describeSet(set(undefined, 12))).toBe('12');
    expect(describeSet({ setNumber: 1, durationSec: 45, completed: true })).toBe('45s');
  });
});

describe('gymMinutes', () => {
  const at = (minutes: number, completedSets: number, manual: number | null = null) =>
    gymMinutes({ startedAt: 0, now: minutes * 60000, completedSets, manual });
  it('uses the clock live, an estimate afterwards, and a typed value above both', () => {
    expect(at(48, 12)).toBe(48);
    expect(at(1, 12)).toBe(36);
    expect(at(207, 2)).toBe(31); // left open after two sets
    expect(at(900, 10)).toBe(30); // left open overnight
    expect(at(48, 12, 55)).toBe(55);
  });
});

it('ignores runs under 1 km', () => {
  const run = (distanceKm: number) => session({ category: 'running', runMetrics: { distanceKm, durationSec: 300, paceSecPerKm: 300, runType: 'easy' } });
  expect(runHistory([run(0.4), run(5)])).toHaveLength(1);
});

it('finds sports by everyday names', () => {
  expect(findActivity('Muay Thai')?.name).toBe('Boxing');
  expect(findActivity('gym')).toBeUndefined();
});

describe('Apple Health merge', () => {
  const watch = (over: Partial<HealthWorkout> = {}): HealthWorkout => ({
    uuid: 'w1', activity: 'traditionalStrengthTraining', start: new Date('2026-12-22T09:00:00Z'), end: new Date('2026-12-22T10:00:00Z'),
    minutes: 60, kcal: 412, avgHr: 121, source: 'Apple Watch', ...over,
  });
  const merge = (existing: WorkoutSession[], workouts: HealthWorkout[], ignored: string[] = []) =>
    mergeHealthWorkouts({ existing, workouts, ignored: new Set(ignored), weightKg: 70 });

  it('imports a run with its pace', () => {
    const { save } = merge([], [watch({ activity: 'running', minutes: 30, distanceKm: 5 })]);
    expect(save).toHaveLength(1);
    expect(save[0]).toMatchObject({ category: 'running', title: 'Run', caloriesBurned: 412, runMetrics: { distanceKm: 5, paceSecPerKm: 360 } });
  });
  it('merges a session logged by hand instead of adding a second one', () => {
    const { save } = merge([session({ exercises: [{ exerciseId: 'x', name: 'x', equipment: 'barbell', sets: [] }] })], [watch()]);
    expect(save).toHaveLength(1);
    expect(save[0]).toMatchObject({ id: 'a', title: 'Push Day', caloriesBurned: 412, health: { source: 'Apple Watch', imported: false } });
    expect(save[0].exercises).toHaveLength(1);
  });
  it('matches a run logged hours later by distance', () => {
    const typed = (km: number) => session({ category: 'running', loggedAt: '2026-12-22T14:00:00.000Z', durationMin: 30, runMetrics: { distanceKm: km, durationSec: 1800, paceSecPerKm: 360, runType: 'easy' } });
    const run = watch({ activity: 'running', start: new Date('2026-12-22T00:00:00Z'), end: new Date('2026-12-22T00:30:00Z'), minutes: 30, distanceKm: 5.1 });
    expect(merge([typed(5)], [run]).save[0].id).toBe('a');
    expect(merge([typed(10)], [run]).save[0].id).toBe('health_w1');
  });
  it('keeps different sports apart', () => {
    const { save } = merge([session({})], [watch({ activity: 'running', start: new Date('2026-12-22T01:00:00Z'), end: new Date('2026-12-22T01:30:00Z'), minutes: 30, distanceKm: 5 })]);
    expect(save[0].id).toBe('health_w1');
  });
  it('counts a session once when two devices record it', () => {
    const { save } = merge([], [watch(), watch({ uuid: 'w2', source: 'WHOOP', kcal: undefined })]);
    expect(save.map((s) => s.health?.source)).toEqual(['Apple Watch']);
  });
  it('does nothing on a second sync, but follows late calories', () => {
    const [saved] = merge([], [watch()]).save;
    expect(merge([saved], [watch()])).toEqual({ save: [], remove: [] });
    expect(merge([saved], [watch({ kcal: 430 })]).save[0].caloriesBurned).toBe(430);
  });
  it('never brings back a deleted workout, and removes ones deleted in Health', () => {
    const [saved] = merge([], [watch()]).save;
    expect(merge([], [watch()], ['w1']).save).toEqual([]);
    expect(merge([saved], [watch({ uuid: 'w9', start: new Date('2026-12-20T01:00:00Z'), end: new Date('2026-12-20T02:00:00Z') })]).remove).toEqual(['health_w1']);
    expect(merge([saved], []).remove).toEqual([]); // access turned off looks like no data
  });
  it('names activities and adds up sleep once', () => {
    expect(activityName('tableTennis')).toBe('Table tennis');
    expect(activityName('other')).toBe('Workout');
    const t = (h: number) => new Date(Date.UTC(2026, 11, 21, h));
    expect(minutesAsleep([{ start: t(1), end: t(4) }, { start: t(2), end: t(5) }, { start: t(6), end: t(7) }])).toBe(300);
  });
});
