import { measuredBurn } from '../src/features/body/burn';
import type { BodyHistory } from '../src/features/body/history';
import { calculateBmr } from '../src/services/biometrics';
import { buildQuickActivitySession } from '../src/services/dayLog';
import { findActivity } from '../src/data/activities';
import { estimateWorkoutCalories } from '../src/services/workoutEngine';

describe('exercise calories fit the person', () => {
  const tennis = findActivity('tennis')!.met;
  const at = (sex: 'male' | 'female', weightKg: number, heightCm: number, age: number) =>
    estimateWorkoutCalories('other', 60, { weightKg, restingKcal: calculateBmr(sex, weightKg, heightCm, age) }, 'moderate', tennis);

  it('takes off their own resting burn, not an average one', () => {
    const resting = calculateBmr('female', 56, 162, 27);
    expect(at('female', 56, 162, 27)).toBe(Math.round(6.8 * 56 - resting / 24));
  });

  it('is higher for a heavier person, and changes with height, age and sex', () => {
    expect(at('male', 85, 175, 30)).toBeGreaterThan(at('male', 65, 175, 30));
    expect(at('male', 70, 190, 30)).toBeLessThan(at('male', 70, 165, 30));
    expect(at('male', 70, 175, 60)).toBeGreaterThan(at('male', 70, 175, 25));
    expect(at('female', 70, 175, 30)).toBeGreaterThan(at('male', 70, 175, 30));
  });

  it('is unchanged for someone without a plan, and never negative', () => {
    expect(estimateWorkoutCalories('gym', 60, 70)).toBe(280);
    expect(estimateWorkoutCalories('gym', 60, { weightKg: 70 })).toBe(280);
    expect(estimateWorkoutCalories('other', 60, { weightKg: 40, restingKcal: 3000 }, 'low', 2)).toBe(0);
  });

  it('is what gets saved', () => {
    const session = buildQuickActivitySession({
      activity: findActivity('pilates')!, durationMin: 50, effort: 'moderate', dateKey: '2026-12-26', todayDateKey: '2026-12-26',
      burner: { weightKg: 56, restingKcal: 1276 },
    });
    expect(session.caloriesBurned).toBe(Math.round((2.8 * 56 - 1276 / 24) * (50 / 60)));
  });
});

describe('what a watch says about a day', () => {
  const days = (values: number[]) => values.map((value, i) => ({ dateKey: `2026-12-${String(25 - i).padStart(2, '0')}`, value })).reverse();
  const history = (active: number[], wearable = true): BodyHistory => {
    const series = (values: number[]) => ({ days: days(values), comparable: days(values), source: 'Watch' });
    return { series: { activeEnergy: series(active), ...(wearable ? { restingHr: series(active.map(() => 58)) } : {}) }, nights: [], nightsFrom: '2026-12-01', full: false } as unknown as BodyHistory;
  };

  it('averages the last two weeks and adds their resting burn', () => {
    expect(measuredBurn(history(Array(10).fill(700)), '2026-12-26', 1600, 2300)).toEqual({ activeKcal: 700, totalKcal: 2300, days: 10, comparedToPlan: 'close' });
  });

  it('says when the plan looks too low or too high', () => {
    expect(measuredBurn(history(Array(8).fill(1100)), '2026-12-26', 1600, 2300)?.comparedToPlan).toBe('higher');
    expect(measuredBurn(history(Array(8).fill(300)), '2026-12-26', 1600, 2300)?.comparedToPlan).toBe('lower');
  });

  it('leaves out days it was not worn, and stays quiet without enough days or a wearable', () => {
    expect(measuredBurn(history([700, 10, 700, 700, 700, 700, 700, 700]), '2026-12-26', 1600, 2300)?.days).toBe(7);
    expect(measuredBurn(history(Array(6).fill(700)), '2026-12-26', 1600, 2300)).toBeNull();
    expect(measuredBurn(history(Array(10).fill(700), false), '2026-12-26', 1600, 2300)).toBeNull();
    expect(measuredBurn(null, '2026-12-26', 1600, 2300)).toBeNull();
  });
});
