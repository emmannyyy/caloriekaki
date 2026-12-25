/// <reference types="jest" />
import { ACTIVITIES } from '../src/data/activities';
import { buildQuickActivitySession } from '../src/services/dayLog';
import {
  estimateWorkoutCalories,
  parseCustomCalories,
  resolveWorkoutCalories,
} from '../src/services/workoutEngine';

describe('custom exercise calories', () => {
  it('parses positive whole numbers and ignores empty or invalid input', () => {
    expect(parseCustomCalories('')).toBeNull();
    expect(parseCustomCalories('   ')).toBeNull();
    expect(parseCustomCalories('0')).toBeNull();
    expect(parseCustomCalories('abc')).toBeNull();
    expect(parseCustomCalories('425')).toBe(425);
    expect(parseCustomCalories('425 kcal')).toBe(425);
    expect(parseCustomCalories('99999')).toBe(5000);
  });

  it('prefers a valid typed number over the estimate and falls back cleanly', () => {
    expect(resolveWorkoutCalories(300, '')).toEqual({ caloriesBurned: 300, isCustom: false });
    expect(resolveWorkoutCalories(300, '0')).toEqual({ caloriesBurned: 300, isCustom: false });
    expect(resolveWorkoutCalories(300, '480')).toEqual({ caloriesBurned: 480, isCustom: true });
    // Changing minutes changes the estimate, while a typed value still wins.
    expect(resolveWorkoutCalories(450, '480')).toEqual({ caloriesBurned: 480, isCustom: true });
  });

  it('saves typed calories on quick activity sessions when provided', () => {
    const badminton = ACTIVITIES.find((a) => a.name === 'Badminton') ?? ACTIVITIES[0];
    const estimated = estimateWorkoutCalories('other', 45, 70, 'moderate', badminton.met);

    const fromEstimate = buildQuickActivitySession({
      activity: badminton,
      durationMin: 45,
      effort: 'moderate',
      dateKey: '2026-12-25',
      todayDateKey: '2026-12-25',
      weightKg: 70,
    });
    expect(fromEstimate.caloriesBurned).toBe(estimated);

    const fromWatch = buildQuickActivitySession({
      activity: badminton,
      durationMin: 45,
      effort: 'moderate',
      dateKey: '2026-12-25',
      todayDateKey: '2026-12-25',
      weightKg: 70,
      caloriesOverride: 512,
    });
    expect(fromWatch.caloriesBurned).toBe(512);
    expect(fromWatch.xpEarned).toBe(fromEstimate.xpEarned);

    const invalidOverride = buildQuickActivitySession({
      activity: badminton,
      durationMin: 45,
      effort: 'moderate',
      dateKey: '2026-12-25',
      todayDateKey: '2026-12-25',
      weightKg: 70,
      caloriesOverride: 0,
    });
    expect(invalidOverride.caloriesBurned).toBe(estimated);
  });
});
