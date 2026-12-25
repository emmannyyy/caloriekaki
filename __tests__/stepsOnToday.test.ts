/// <reference types="jest" />
import { Platform } from 'react-native';
import { formatStepsLine, stepsForDate } from '../src/features/body/steps';
import type { BodyHistory } from '../src/features/body/history';
import { buildEnergySummary } from '../src/services/energy';
import { connectHealthForStepsCopy } from '../src/services/platformCopy';

function makeHistory(days: Array<{ dateKey: string; value: number }>): BodyHistory {
  return {
    series: {
      steps: {
        days,
        comparable: days,
        source: 'Apple Watch',
        sourceId: 'watch',
      },
    },
    nights: [],
    nightsFrom: '2026-12-01',
    full: false,
  };
}

describe('steps on Today and energy sheet', () => {
  const originalOs = Platform.OS;
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
  });

  it('reads today and past days from in-memory body history', () => {
    const history = makeHistory([
      { dateKey: '2026-12-23', value: 8412 },
      { dateKey: '2026-12-24', value: 6240 },
    ]);
    expect(stepsForDate(history, '2026-12-24')).toBe(6240);
    expect(stepsForDate(history, '2026-12-23')).toBe(8412);
    expect(stepsForDate(history, '2026-12-22')).toBeNull();
    expect(stepsForDate(null, '2026-12-24')).toBeNull();
  });

  it('falls back to today quick health read only for the matching day', () => {
    expect(stepsForDate(null, '2026-12-25', { dateKey: '2026-12-25', steps: 3200 })).toBe(3200);
    expect(stepsForDate(null, '2026-12-24', { dateKey: '2026-12-25', steps: 3200 })).toBeNull();
    expect(stepsForDate(null, '2026-12-25', { dateKey: '2026-12-25', steps: 0 })).toBeNull();
    const history = makeHistory([{ dateKey: '2026-12-25', value: 5100 }]);
    expect(stepsForDate(history, '2026-12-25', { dateKey: '2026-12-25', steps: 3200 })).toBe(5100);
  });

  it('formats compact lines for today and past days', () => {
    expect(formatStepsLine(6240, true)).toBe('6,240 steps today');
    expect(formatStepsLine(6240, false)).toBe('6,240 steps');
  });

  it('uses platform-specific connect wording', () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    expect(connectHealthForStepsCopy()).toBe('Connect Apple Health to see your steps');
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    expect(connectHealthForStepsCopy()).toBe('Connect Health Connect to see your steps');
  });

  it('never adds step calories to the energy breakdown', () => {
    const summary = buildEnergySummary({
      biometrics: {
        sex: 'male',
        age: 30,
        heightCm: 175,
        currentWeightKg: 70,
        targetWeightKg: 70,
        activityLevel: 'moderate',
        goalType: 'maintain',
        weeklyRateKg: 0,
        trainingStyles: ['gym'],
        sgPrefs: { hawkerRegular: true, highProtein: true, kosongDrinks: true },
        eatBackWorkouts: false,
        bmrKcal: 1649,
        tdeeKcal: 2556,
      },
      latestWeightKg: 70,
      eatenKcal: 1800,
      exerciseKcal: 300,
      targetKcal: 2556,
      adaptiveTdee: null,
    });
    expect(summary.formulaBurnKcal).toBe(summary.current!.bmrKcal + summary.current!.dailyMovementKcal);
  });
});
