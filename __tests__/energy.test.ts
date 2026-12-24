import { describe, expect, it } from '@jest/globals';
import {
  buildEnergySummary,
  formatWeightKg,
  resolveCurrentEnergy,
} from '../src/services/energy';
import type { UserBiometrics } from '../src/types';

function makeBiometrics(overrides: Partial<UserBiometrics> = {}): UserBiometrics {
  return {
    sex: 'male',
    age: 30,
    heightCm: 180,
    currentWeightKg: 80,
    targetWeightKg: 75,
    activityLevel: 'moderate',
    goalType: 'lose_fat',
    weeklyRateKg: -0.5,
    trainingStyles: ['gym'],
    sgPrefs: {
      hawkerRegular: true,
      highProtein: true,
      kosongDrinks: false,
    },
    eatBackWorkouts: false,
    bmrKcal: 1780,
    tdeeKcal: 2759,
    ...overrides,
  };
}

describe('resolveCurrentEnergy', () => {
  it('returns null when onboarding details are missing or invalid', () => {
    expect(resolveCurrentEnergy(null, 70)).toBeNull();
    expect(resolveCurrentEnergy(makeBiometrics({ age: 0 }), null)).toBeNull();
    expect(resolveCurrentEnergy(makeBiometrics({ heightCm: Number.NaN }), null)).toBeNull();
    expect(resolveCurrentEnergy(makeBiometrics({ currentWeightKg: 0 }), null)).toBeNull();
  });

  it('uses the plan weight when no weigh-in exists', () => {
    const res = resolveCurrentEnergy(makeBiometrics(), null);
    expect(res).toEqual({
      weightKg: 80,
      weightSource: 'plan',
      bmrKcal: 1780,
      tdeeKcal: 2759,
      dailyMovementKcal: 979,
      activityLevel: 'moderate',
      activityLabel: 'moderate activity',
      eatBackWorkouts: false,
    });
  });

  it('uses the latest logged or Health weight so Today and Profile agree', () => {
    const res = resolveCurrentEnergy(makeBiometrics({ currentWeightKg: 80 }), 74.4);
    expect(res?.weightKg).toBe(74.4);
    expect(res?.weightSource).toBe('latest_log');
    // 10*74.4 + 6.25*180 - 5*30 + 5 = 744 + 1125 - 150 + 5 = 1724
    expect(res?.bmrKcal).toBe(1724);
    expect(res?.tdeeKcal).toBe(Math.round(1724 * 1.55));
    expect(res?.dailyMovementKcal).toBe(res!.tdeeKcal - res!.bmrKcal);
  });

  it('ignores non-positive or non-finite latest weights', () => {
    expect(resolveCurrentEnergy(makeBiometrics(), 0)?.weightSource).toBe('plan');
    expect(resolveCurrentEnergy(makeBiometrics(), Number.NaN)?.weightSource).toBe('plan');
  });

  it('handles female and unspecified profiles', () => {
    const female = resolveCurrentEnergy(
      makeBiometrics({ sex: 'female', currentWeightKg: 60, heightCm: 165, age: 28, activityLevel: 'light' }),
      null,
    );
    expect(female?.bmrKcal).toBe(1330);
    expect(female?.tdeeKcal).toBe(Math.round(1330.25 * 1.375));

    const unspecified = resolveCurrentEnergy(
      makeBiometrics({ sex: 'unspecified', currentWeightKg: 70, heightCm: 170, age: 25, activityLevel: 'sedentary' }),
      null,
    );
    expect(unspecified?.bmrKcal).toBe(1560);
    expect(unspecified?.tdeeKcal).toBe(Math.round(1559.5 * 1.2));
  });
});

describe('formatWeightKg', () => {
  it('omits trailing .0 for whole numbers and keeps one decimal otherwise', () => {
    expect(formatWeightKg(70)).toBe('70');
    expect(formatWeightKg(70.04)).toBe('70');
    expect(formatWeightKg(72.46)).toBe('72.5');
  });
});

describe('buildEnergySummary', () => {
  it('does not invent numbers when onboarding was skipped', () => {
    const summary = buildEnergySummary({
      biometrics: null,
      latestWeightKg: null,
      eatenKcal: 1200,
      exerciseKcal: 250,
      targetKcal: 2000,
      adaptiveTdee: null,
    });
    expect(summary.hasPlan).toBe(false);
    expect(summary.current).toBeNull();
    expect(summary.formulaBurnKcal).toBeNull();
    expect(summary.goalLine).toBeNull();
    expect(summary.targetBelowBmr).toBe(false);
    expect(summary.eatenKcal).toBe(1200);
    expect(summary.exerciseKcal).toBe(250);
    expect(summary.barMaxKcal).toBe(2000);
  });

  it('does not double-count logged exercise when eatBackWorkouts is off', () => {
    const summary = buildEnergySummary({
      biometrics: makeBiometrics({ eatBackWorkouts: false }),
      latestWeightKg: null,
      eatenKcal: 1400,
      exerciseKcal: 420,
      targetKcal: 2210,
      adaptiveTdee: null,
    });
    expect(summary.exerciseCountedInTotal).toBe(false);
    expect(summary.formulaBurnKcal).toBe(2759);
    expect(summary.exerciseNote).toMatch(/not added on top/i);
    expect(summary.goalLine).toBe(
      'Eating 2,210 is about 549 less than you burn, for losing about 0.5 kg a week.',
    );
  });

  it('explains movement allowance when no workout is logged and eatBackWorkouts is off', () => {
    const summary = buildEnergySummary({
      biometrics: makeBiometrics({ eatBackWorkouts: false }),
      latestWeightKg: null,
      eatenKcal: 0,
      exerciseKcal: 0,
      targetKcal: 2759,
      adaptiveTdee: null,
    });
    expect(summary.exerciseNote).toMatch(/already allows for normal movement and workouts/i);
    expect(summary.goalLine).toBe(
      'Eating 2,759 is about what you burn, to hold your weight steady.',
    );
  });

  it('adds logged exercise on top when eatBackWorkouts is on', () => {
    const summary = buildEnergySummary({
      biometrics: makeBiometrics({ eatBackWorkouts: true, goalType: 'race_performance', weeklyRateKg: 0 }),
      latestWeightKg: null,
      eatenKcal: 2100,
      exerciseKcal: 500,
      targetKcal: 2759,
      adaptiveTdee: null,
    });
    expect(summary.exerciseCountedInTotal).toBe(true);
    expect(summary.formulaBurnKcal).toBe(2759 + 500);
    expect(summary.effectiveTargetKcal).toBe(2759 + 500);
    expect(summary.comparisonBurnKcal).toBe(2759);
    expect(summary.exerciseNote).toMatch(/adds logged workouts on top/i);
    expect(summary.goalLine).toBe(
      'Eating 2,759 is about what you burn, to hold your weight steady.',
    );
  });

  it('uses adaptive estimate as the comparison burn when available', () => {
    const summary = buildEnergySummary({
      biometrics: makeBiometrics(),
      latestWeightKg: 79.2,
      eatenKcal: 1600,
      exerciseKcal: 300,
      targetKcal: 2010,
      adaptiveTdee: {
        estimatedTdeeKcal: 2560,
        daysLogged: 14,
        confidence: 'confident',
      },
    });
    expect(summary.adaptive).toEqual({
      estimatedTdeeKcal: 2560,
      daysLogged: 14,
      confidence: 'confident',
    });
    expect(summary.comparisonBurnKcal).toBe(2560);
    expect(summary.goalLine).toBe(
      'Eating 2,010 is about 550 less than you burn, for losing about 0.5 kg a week.',
    );
  });

  it('describes gaining and small gradual differences plainly', () => {
    const bulk = buildEnergySummary({
      biometrics: makeBiometrics({ goalType: 'lean_bulk', weeklyRateKg: 0.25 }),
      latestWeightKg: null,
      eatenKcal: 2000,
      exerciseKcal: 0,
      targetKcal: 3035,
      adaptiveTdee: null,
    });
    expect(bulk.goalLine).toBe(
      'Eating 3,035 is about 276 more than you burn, for gaining about 0.3 kg a week.',
    );

    const gradualLoss = buildEnergySummary({
      biometrics: makeBiometrics(),
      latestWeightKg: null,
      eatenKcal: 1000,
      exerciseKcal: 0,
      targetKcal: 2705,
      adaptiveTdee: null,
    });
    expect(gradualLoss.goalLine).toBe(
      'Eating 2,705 is about 54 less than you burn, for gradual weight loss.',
    );
  });

  it('calmly flags a daily target below resting burn without em dashes or earned language', () => {
    const summary = buildEnergySummary({
      biometrics: makeBiometrics(),
      latestWeightKg: null,
      eatenKcal: 900,
      exerciseKcal: 200,
      targetKcal: 1500,
      adaptiveTdee: null,
    });
    expect(summary.targetBelowBmr).toBe(true);
    expect(summary.lowTargetNote).toBe(
      'Your daily target (1,500 kcal) is below your resting burn (1,780 kcal). That is quite low for everyday energy. Review it in Update my details.',
    );
    const copy = [summary.exerciseNote, summary.goalLine, summary.lowTargetNote].filter(Boolean).join(' ');
    expect(copy).not.toMatch(/[—–]/);
    expect(copy).not.toMatch(/earned/i);
  });

  it('clamps negative and non-finite inputs safely', () => {
    const summary = buildEnergySummary({
      biometrics: makeBiometrics(),
      latestWeightKg: null,
      eatenKcal: -100,
      exerciseKcal: Number.NaN,
      targetKcal: -50,
      adaptiveTdee: null,
    });
    expect(summary.eatenKcal).toBe(0);
    expect(summary.exerciseKcal).toBe(0);
    expect(summary.targetKcal).toBe(0);
    expect(summary.goalLine).toBeNull();
    expect(summary.targetBelowBmr).toBe(false);
  });
});
