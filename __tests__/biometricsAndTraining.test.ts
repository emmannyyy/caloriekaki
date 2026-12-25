/// <reference types="jest" />
import {
  ACTIVITY_MULTIPLIERS,
  calculateBiometricPlan,
  calculateBmr,
  calculateWaterMl,
} from '../src/services/biometrics';
import type { BiometricPlanInput } from '../src/services/biometrics';
import {
  IPPT_AGE_GROUPS,
  calculateIpptScore,
  get2400mSplits,
  getIpptAgeGroup,
  pushUpPoints,
  runPoints,
  sitUpPoints,
} from '../src/services/ippt';
import {
  BFT_CLASSES,
  EXERCISES,
  F45_CLASSES,
  HYROX_DIVISION_WEIGHTS,
  HYROX_STATIONS,
  REVEL_CLASSES,
  formatF45Title,
  getExercisesByCategory,
  searchExercises,
} from '../src/data/exercises';
import {
  ATHLETE_RANKS,
  calculateEpley1RM,
  computeStrictDaySummary,
  computeWorkoutVolumeKg,
  computeWorkoutXp,
  estimateWorkoutCalories,
  getAthleteRank,
  predictRaceTimeRiegel,
} from '../src/services/workoutEngine';
import {
  InMemoryWorkoutRepo,
  rowToWorkoutSession,
  serializeWorkoutSession,
} from '../src/db/workoutRepo';
import type { TrainingStyle, WorkoutSession } from '../src/types';

const NOW = new Date('2026-01-01T00:00:00.000Z'); // 2026-01-01 08:00 SGT

function profile(overrides: Partial<BiometricPlanInput> = {}): BiometricPlanInput {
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
    sgPrefs: { hawkerRegular: true, highProtein: true, kosongDrinks: false },
    eatBackWorkouts: false,
    ...overrides,
  };
}

/* -------------------------------------------------------------------------- */
describe('Biometrics: Mifflin-St Jeor BMR / TDEE / macros', () => {
  it('computes BMR for male, female and unspecified', () => {
    expect(calculateBmr('male', 80, 180, 30)).toBe(1780); // 800 + 1125 - 150 + 5
    expect(calculateBmr('female', 60, 165, 28)).toBeCloseTo(1330.25, 5);
    expect(calculateBmr('unspecified', 70, 170, 25)).toBeCloseTo(1559.5, 5); // midpoint -78
  });

  it('uses the documented activity multipliers', () => {
    expect(ACTIVITY_MULTIPLIERS).toEqual({
      sedentary: 1.2,
      light: 1.375,
      moderate: 1.55,
      very_active: 1.725,
      athlete: 1.9,
    });
  });

  it('male cut: deficit, macros, projection', () => {
    const { biometrics, goals, explanation } = calculateBiometricPlan(profile(), NOW);
    expect(biometrics.bmrKcal).toBe(1780);
    expect(biometrics.tdeeKcal).toBe(2759); // 1780 * 1.55
    expect(goals.caloriesKcal).toBe(2209); // 2759 - 550 (0.5 * 7700 / 7)
    expect(goals.goalMode).toBe('cut');
    expect(goals.proteinG).toBe(176); // 2.2 g/kg gym cut
    expect(goals.fatG).toBe(72); // 0.9 g/kg
    expect(goals.carbsG).toBe(214); // remainder
    const kcal = goals.proteinG * 4 + goals.fatG * 9 + goals.carbsG * 4;
    expect(Math.abs(kcal - goals.caloriesKcal)).toBeLessThanOrEqual(6);
    expect(biometrics.projectedWeeks).toBe(10);
    expect(biometrics.projectedDate).toBe('2026-03-12');
    expect(explanation.length).toBeGreaterThan(4);
    expect(goals.waterMl).toBe(Math.round(80 * 35 + 250));
  });

  it('enforces the safe calorie floor (female 1200, male 1500) and slows the projection', () => {
    const female = calculateBiometricPlan(
      profile({
        sex: 'female',
        age: 40,
        heightCm: 160,
        currentWeightKg: 55,
        targetWeightKg: 50,
        activityLevel: 'sedentary',
        weeklyRateKg: -1,
      }),
      NOW,
    );
    expect(female.goals.caloriesKcal).toBe(1200);
    expect(female.explanation.join(' ')).toMatch(/floor/i);
    // Real deficit is far below 1 kg/week, so the projection must take longer than 5 weeks.
    expect(female.biometrics.projectedWeeks).toBeGreaterThan(5);

    const male = calculateBiometricPlan(
      profile({
        currentWeightKg: 55,
        targetWeightKg: 50,
        heightCm: 160,
        age: 50,
        activityLevel: 'sedentary',
        weeklyRateKg: -1,
      }),
      NOW,
    );
    expect(male.goals.caloriesKcal).toBe(1500);
  });

  it('recomp: maintenance calories, no projection, high protein', () => {
    const { goals, biometrics } = calculateBiometricPlan(
      profile({ goalType: 'recomp', weeklyRateKg: 0, targetWeightKg: 80 }),
      NOW,
    );
    expect(goals.caloriesKcal).toBe(2759);
    expect(goals.goalMode).toBe('maintain');
    expect(goals.proteinG).toBe(176); // 2.2 g/kg with gym
    expect(biometrics.projectedWeeks).toBeUndefined();
    expect(biometrics.projectedDate).toBeUndefined();
  });

  it('lean bulk: surplus and bulk mode', () => {
    const { goals, biometrics } = calculateBiometricPlan(
      profile({
        age: 22,
        heightCm: 175,
        currentWeightKg: 70,
        targetWeightKg: 74,
        goalType: 'lean_bulk',
        weeklyRateKg: 0.25,
      }),
      NOW,
    );
    // BMR = 700 + 1093.75 - 110 + 5 = 1688.75 -> TDEE 2617.5625 -> +275
    expect(biometrics.tdeeKcal).toBe(2618);
    expect(goals.caloriesKcal).toBe(2893);
    expect(goals.goalMode).toBe('bulk');
    expect(goals.proteinG).toBe(140); // 2.0 g/kg
    expect(biometrics.projectedWeeks).toBe(16); // 4 / 0.25
  });

  it('marathon profile: lower protein, lower fat, more carbs than a gym profile', () => {
    const base = {
      goalType: 'race_performance' as const,
      weeklyRateKg: 0,
      targetWeightKg: 70,
      currentWeightKg: 70,
      activityLevel: 'athlete' as const,
    };
    const runner = calculateBiometricPlan(
      profile({ ...base, trainingStyles: ['running', 'ippt'] }),
      NOW,
    );
    const lifter = calculateBiometricPlan(profile({ ...base, trainingStyles: ['gym'] }), NOW);
    expect(runner.goals.proteinG).toBe(119); // 1.7 g/kg
    // 0.8 g/kg = 56 g, but the 20%-of-calories floor binds at athlete calorie levels.
    expect(runner.goals.fatG).toBe(Math.round(Math.max(0.8 * 70, (0.2 * runner.goals.caloriesKcal) / 9)));
    expect(runner.goals.fatG).toBeGreaterThanOrEqual(56);
    expect(runner.goals.carbsG).toBeGreaterThan(lifter.goals.carbsG);
    expect(runner.goals.waterMl).toBe(Math.round(70 * 35 + 2 * 250));
    expect(runner.goals.caloriesKcal).toBe(runner.biometrics.tdeeKcal);
  });

  it.each(['running', 'hyrox', 'bft', 'revel', 'f45', 'ippt'] as TrainingStyle[])(
    'carb-heavy style %s lifts carbs versus gym only',
    (style) => {
      const gym = calculateBiometricPlan(profile({ goalType: 'maintain', weeklyRateKg: 0 }), NOW);
      const other = calculateBiometricPlan(
        profile({ goalType: 'maintain', weeklyRateKg: 0, trainingStyles: [style] }),
        NOW,
      );
      expect(other.goals.carbsG).toBeGreaterThan(gym.goals.carbsG);
    },
  );

  it('keeps fat at or above 20% of calories', () => {
    const { goals } = calculateBiometricPlan(profile({ currentWeightKg: 50, targetWeightKg: 50, weeklyRateKg: 0 }), NOW);
    expect((goals.fatG * 9) / goals.caloriesKcal).toBeGreaterThanOrEqual(0.19);
  });

  it('clamps water to 2000-4200 ml', () => {
    expect(calculateWaterMl(40, 1)).toBe(2000);
    expect(calculateWaterMl(120, 6)).toBe(4200);
    expect(calculateWaterMl(70, 2)).toBe(2950);
  });

  it('skips the projection when the rate points away from the target', () => {
    const { biometrics } = calculateBiometricPlan(
      profile({ targetWeightKg: 90, weeklyRateKg: -0.5 }),
      NOW,
    );
    expect(biometrics.projectedWeeks).toBeUndefined();
  });

  it('rejects invalid inputs', () => {
    expect(() => calculateBiometricPlan(profile({ currentWeightKg: 0 }))).toThrow(RangeError);
    expect(() => calculateBiometricPlan(profile({ age: NaN }))).toThrow(RangeError);
  });
});

/* -------------------------------------------------------------------------- */
describe('IPPT scoring engine (MINDEF, 14 age groups)', () => {
  it('maps every age to the right group', () => {
    expect(IPPT_AGE_GROUPS).toHaveLength(14);
    for (const g of IPPT_AGE_GROUPS) {
      expect(getIpptAgeGroup(g.minAge).group).toBe(g.group);
      expect(getIpptAgeGroup(g.maxAge).group).toBe(g.group);
    }
    expect(getIpptAgeGroup(17).group).toBe(1);
    expect(getIpptAgeGroup(65).group).toBe(14);
    expect(getIpptAgeGroup(35).label).toBe('34-36');
  });

  it('awards a perfect 100 / Gold / $500 at Group 1 max standards', () => {
    const r = calculateIpptScore({ age: 20, pushUps: 60, sitUps: 60, runTimeSec: 510 });
    expect([r.pushUpPts, r.sitUpPts, r.runPts, r.totalPts]).toEqual([25, 25, 50, 100]);
    expect(r.ageGroup).toBe(1);
    expect(r.award).toBe('Gold');
    expect(r.cashAwardSgd).toBe(500);
    expect(r.nextTierTip).toMatch(/perfect 100/i);
  });

  it('matches published worked examples (age 25-27)', () => {
    const r = calculateIpptScore({ age: 26, pushUps: 16, sitUps: 30, runTimeSec: 12 * 60 + 40 });
    expect(r.pushUpPts).toBe(6);
    expect(r.sitUpPts).toBe(14);
    expect(r.runPts).toBe(31);
    expect(r.totalPts).toBe(51);
    expect(r.award).toBe('Pass');
    expect(r.cashAwardSgd).toBe(0);
  });

  it('gives the same 20 push-up points at fewer reps as you age', () => {
    expect(pushUpPoints(20, 40)).toBe(20); // group 1
    expect(pushUpPoints(35, 36)).toBe(20); // group 6
    expect(pushUpPoints(47, 31)).toBe(20); // group 10
    expect(pushUpPoints(20, 39)).toBeLessThan(20);
  });

  it('scores each station across multiple age brackets', () => {
    // Same raw performance, older bracket never scores lower.
    for (const [young, old] of [[20, 30], [30, 40], [40, 50], [50, 59]]) {
      expect(pushUpPoints(old, 35)).toBeGreaterThanOrEqual(pushUpPoints(young, 35));
      expect(sitUpPoints(old, 35)).toBeGreaterThanOrEqual(sitUpPoints(young, 35));
      expect(runPoints(old, 700)).toBeGreaterThanOrEqual(runPoints(young, 700));
    }
    expect(runPoints(20, 510)).toBe(50);
    expect(runPoints(20, 511)).toBe(49); // any extra second falls into the next 10s bucket
    expect(runPoints(20, 2000)).toBe(0);
    expect(runPoints(59, 650)).toBe(50);
  });

  it('fails when any single station scores 0, regardless of total', () => {
    const r = calculateIpptScore({ age: 20, pushUps: 5, sitUps: 60, runTimeSec: 510 });
    expect(r.pushUpPts).toBe(0);
    expect(r.totalPts).toBe(75);
    expect(r.award).toBe('Fail');
    expect(r.cashAwardSgd).toBe(0);
    expect(r.nextTierTip).toMatch(/automatic Fail/i);
    expect(r.nextTierTip).toMatch(/push-ups/);

    const slow = calculateIpptScore({ age: 20, pushUps: 60, sitUps: 60, runTimeSec: 1500 });
    expect(slow.runPts).toBe(0);
    expect(slow.award).toBe('Fail');
    expect(slow.nextTierTip).toMatch(/2\.4km/);

    const noSitUps = calculateIpptScore({ age: 40, pushUps: 40, sitUps: 0, runTimeSec: 600 });
    expect(noSitUps.award).toBe('Fail');
  });

  it('applies award thresholds and cash: Gold 85, Silver 75, Pass (Incentive) 61, Pass 51, Fail < 51', () => {
    const gold = calculateIpptScore({ age: 20, pushUps: 60, sitUps: 60, runTimeSec: 700 }); // 25+25+35
    expect(gold.totalPts).toBe(85);
    expect([gold.award, gold.cashAwardSgd]).toEqual(['Gold', 500]);

    const silver = calculateIpptScore({ age: 20, pushUps: 60, sitUps: 60, runTimeSec: 800 }); // 25+25+25
    expect(silver.totalPts).toBe(75);
    expect([silver.award, silver.cashAwardSgd]).toEqual(['Silver', 300]);

    const incentive = calculateIpptScore({ age: 20, pushUps: 40, sitUps: 40, runTimeSec: 840 }); // 20+20+21
    expect(incentive.totalPts).toBe(61);
    expect([incentive.award, incentive.cashAwardSgd]).toEqual(['Pass (Incentive)', 200]);

    const fail = calculateIpptScore({ age: 20, pushUps: 20, sitUps: 20, runTimeSec: 900 });
    expect(fail.totalPts).toBeLessThan(51);
    expect(fail.award).toBe('Fail');
  });

  it('requires 90 points for Gold for Commando / Diver / Guards', () => {
    const input = { age: 20, pushUps: 60, sitUps: 60, runTimeSec: 700 }; // 85 pts
    expect(calculateIpptScore(input).award).toBe('Gold');
    const cdg = calculateIpptScore({ ...input, vocation: 'commando_diver_guards' });
    expect(cdg.totalPts).toBe(85);
    expect(cdg.award).toBe('Silver');
    expect(cdg.cashAwardSgd).toBe(300);
    expect(cdg.nextTierTip).toMatch(/to Gold \(90\)/);

    const cdgGold = calculateIpptScore({ ...input, runTimeSec: 610, vocation: 'commando_diver_guards' });
    expect(cdgGold.totalPts).toBe(90);
    expect(cdgGold.award).toBe('Gold');
    expect(cdgGold.cashAwardSgd).toBe(500);
  });

  it('generates an actionable next-tier tip with exact run seconds / reps', () => {
    const r = calculateIpptScore({ age: 20, pushUps: 40, sitUps: 40, runTimeSec: 840 }); // 61 pts
    expect(r.nextTierTip).toMatch(/14 more pts to Silver \(75\)/);
    expect(r.nextTierTip).toMatch(/run 2\.4km in \d+:\d{2} \(\d+s faster\)/);

    // Verify the suggested run time really reaches Silver.
    const match = r.nextTierTip.match(/run 2\.4km in (\d+):(\d{2})/);
    const target = Number(match![1]) * 60 + Number(match![2]);
    const after = calculateIpptScore({ age: 20, pushUps: 40, sitUps: 40, runTimeSec: target });
    expect(after.totalPts).toBeGreaterThanOrEqual(75);
    expect(after.award).toBe('Silver');
    // ...and one bucket slower would not.
    expect(calculateIpptScore({ age: 20, pushUps: 40, sitUps: 40, runTimeSec: target + 10 }).totalPts).toBeLessThan(75);
  });

  it('builds the 2.4km pacing table', () => {
    const s = get2400mSplits(576); // 9:36
    expect(s.lap400Sec).toBe(96);
    expect(s.lap400Label).toBe('1:36');
    expect(s.paceSecPerKm).toBe(240);
    expect(s.paceLabel).toBe('4:00 /km');
    expect(s.laps).toHaveLength(6);
    expect(s.laps[5].cumulativeSec).toBe(576);
    expect(s.laps[5].distanceM).toBe(2400);
    expect(s.laps[2].cumulativeLabel).toBe('4:48');
  });
});

/* -------------------------------------------------------------------------- */
describe('Exercise library (120+ entries)', () => {
  it('has 120+ unique, well-formed exercises across all 6 categories', () => {
    expect(EXERCISES.length).toBeGreaterThanOrEqual(120);
    const ids = new Set(EXERCISES.map((e) => e.id));
    expect(ids.size).toBe(EXERCISES.length);
    for (const e of EXERCISES) {
      expect(e.name.length).toBeGreaterThan(0);
      expect(e.metValue).toBeGreaterThan(0);
      expect(e.muscleGroup.length).toBeGreaterThan(0);
    }
    const categories: TrainingStyle[] = ['gym', 'running', 'hyrox', 'bft', 'revel', 'ippt'];
    for (const c of categories) {
      expect(getExercisesByCategory(c).length).toBeGreaterThan(0);
    }
    expect(getExercisesByCategory('gym').length).toBeGreaterThanOrEqual(60);
    expect(getExercisesByCategory('running').length).toBeGreaterThanOrEqual(10);
  });

  it('covers every gym muscle group and equipment type', () => {
    const gym = getExercisesByCategory('gym');
    for (const group of ['Chest', 'Back', 'Legs', 'Shoulders', 'Biceps', 'Triceps', 'Core']) {
      expect(gym.some((e) => e.muscleGroup === group)).toBe(true);
    }
    for (const eq of ['barbell', 'dumbbell', 'cable', 'machine', 'kettlebell', 'bodyweight']) {
      expect(gym.some((e) => e.equipment === eq)).toBe(true);
    }
  });

  it('includes the required running templates', () => {
    const names = getExercisesByCategory('running').map((e) => e.name);
    for (const n of [
      'Easy Run',
      'Tempo Run',
      '400m Track Intervals',
      'Threshold Run',
      'Long Run',
      '5K Time Trial',
      '10K Race',
      'Half Marathon (21.1K)',
      'Full Marathon (42.2K)',
      'Treadmill Incline Run',
    ]) {
      expect(names).toContain(n);
    }
  });

  it('has all 8 official HYROX stations plus run and simulations', () => {
    expect(HYROX_STATIONS.map((s) => s.name)).toEqual([
      'SkiErg',
      'Sled Push',
      'Sled Pull',
      'Burpee Broad Jumps',
      'Rowing',
      'Farmers Carry',
      'Sandbag Lunges',
      'Wall Balls',
    ]);
    const hyrox = getExercisesByCategory('hyrox');
    for (const s of HYROX_STATIONS) {
      const found = hyrox.find((e) => e.id === s.exerciseId);
      expect(found?.trackingType).toBe('hyrox_station');
      for (const d of ['men_open', 'men_pro', 'women_open', 'women_pro'] as const) {
        expect(s.standards[d].length).toBeGreaterThan(0);
      }
    }
    expect(HYROX_STATIONS.find((s) => s.name === 'SkiErg')?.distanceM).toBe(1000);
    expect(HYROX_STATIONS.find((s) => s.name === 'Burpee Broad Jumps')?.distanceM).toBe(80);
    expect(HYROX_STATIONS.find((s) => s.name === 'Farmers Carry')?.distanceM).toBe(200);
    expect(HYROX_STATIONS.find((s) => s.name === 'Sandbag Lunges')?.distanceM).toBe(100);
    expect(hyrox.some((e) => e.id === 'hyrox-run-1km')).toBe(true);
    expect(hyrox.some((e) => e.id === 'hyrox-full-sim')).toBe(true);
    expect(hyrox.some((e) => e.id === 'hyrox-half-sim')).toBe(true);
  });

  it('has HYROX division weights for Men/Women Open and Pro', () => {
    expect(HYROX_DIVISION_WEIGHTS.men_open).toMatchObject({ sledPushKg: 152, sledPullKg: 103, wallBallKg: 6, wallBallReps: 100 });
    expect(HYROX_DIVISION_WEIGHTS.men_pro).toMatchObject({ sledPushKg: 202, sledPullKg: 153, wallBallKg: 9 });
    expect(HYROX_DIVISION_WEIGHTS.women_open).toMatchObject({ sledPushKg: 102, sledPullKg: 78, wallBallKg: 4, wallBallReps: 75 });
    expect(HYROX_DIVISION_WEIGHTS.women_pro).toMatchObject({ sledPushKg: 152, sledPullKg: 103, wallBallKg: 6, wallBallReps: 100 });
    expect(HYROX_STATIONS[1].standards.men_pro).toContain('202');
  });

  it('has all 9 BFT classes, 4 Revel classes and the IPPT drills', () => {
    expect(BFT_CLASSES.map((c) => c.classType).sort()).toEqual(
      ['8WL', 'Balanced', 'Cardio Summit', 'Cardio U', 'Hyper', 'Power', 'Pump', 'Shred', 'Strength'],
    );
    expect(getExercisesByCategory('bft')).toHaveLength(9);
    expect(REVEL_CLASSES.map((c) => c.classType).sort()).toEqual(
      ['HIIT', 'Rhythm Ride', 'Spin', 'Strength & Sweat'],
    );
    expect(getExercisesByCategory('revel')).toHaveLength(4);
    expect(F45_CLASSES.map((c) => c.classType)).toEqual(['Cardio', 'Strength', 'Hybrid']);
    expect(getExercisesByCategory('f45')).toHaveLength(3);
    expect(formatF45Title('Cardio')).toBe('F45 Cardio');
    expect(formatF45Title('Hybrid', 'Athletica')).toBe('F45 Athletica');
    expect(formatF45Title('Strength', 'F45 Romans')).toBe('F45 Romans');
    expect(formatF45Title('Cardio', '   ')).toBe('F45 Cardio');
    const ippt = getExercisesByCategory('ippt').map((e) => e.name);
    expect(ippt).toEqual(
      expect.arrayContaining([
        'IPPT 60s Push-Up Test',
        'IPPT 60s Sit-Up Test',
        'IPPT 2.4km Time Trial',
        'IPPT 400m Repeats',
        'IPPT Push-Up Pyramid',
        'IPPT Core Conditioning',
      ]),
    );
  });

  it('searches by name, muscle, equipment and category', () => {
    expect(searchExercises('bench press').map((e) => e.name)).toContain('Barbell Bench Press');
    expect(searchExercises('BENCH')[0].name.toLowerCase()).toContain('bench');
    expect(searchExercises('kettlebell').every((e) => `${e.name} ${e.equipment}`.toLowerCase().includes('kettlebell'))).toBe(true);
    expect(searchExercises('sled', 'hyrox').length).toBe(2);
    expect(searchExercises('sled', 'gym')).toHaveLength(0);
    expect(searchExercises('', 'bft')).toHaveLength(9);
    expect(searchExercises('zzzz-nope')).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
function session(overrides: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id: 'w1',
    loggedAt: '2026-01-01T10:00:00.000Z',
    dateKey: '2026-01-01',
    category: 'gym',
    title: 'Push Day',
    durationMin: 60,
    caloriesBurned: 280,
    xpEarned: 100,
    exercises: [],
    ...overrides,
  };
}

describe('Workout engine', () => {
  it('estimates active calories from MET, bodyweight, duration and intensity', () => {
    expect(estimateWorkoutCalories('gym', 60, 70)).toBe(280); // (5 - 1) * 70 * 1h
    expect(estimateWorkoutCalories('running', 30, 70, 'high')).toBe(377);
    expect(estimateWorkoutCalories('running', 30, 70, 'low')).toBeLessThan(
      estimateWorkoutCalories('running', 30, 70),
    );
    expect(estimateWorkoutCalories('hyrox', 0, 70)).toBe(0);
    expect(estimateWorkoutCalories('bft', 45, -1)).toBe(0);
  });

  it('computes Epley 1RM', () => {
    expect(calculateEpley1RM(100, 5)).toBe(116.7);
    expect(calculateEpley1RM(100, 1)).toBe(100);
    expect(calculateEpley1RM(60, 10)).toBe(80);
    expect(calculateEpley1RM(100, 0)).toBe(0);
  });

  it('predicts race times with Riegel', () => {
    const tenK = predictRaceTimeRiegel(5, 1200, 10); // 20:00 5K
    expect(tenK).toBeGreaterThan(2490);
    expect(tenK).toBeLessThan(2515);
    expect(predictRaceTimeRiegel(5, 1200, 5)).toBe(1200);

    const half = predictRaceTimeRiegel(10, 3000, 21.0975); // 50:00 10K
    expect(half).toBeGreaterThan(6550);
    expect(half).toBeLessThan(6700);

    const marathon = predictRaceTimeRiegel(21.0975, half, 42.195);
    expect(marathon).toBeGreaterThan(half * 2); // fatigue factor
    expect(() => predictRaceTimeRiegel(0, 1200, 10)).toThrow(RangeError);
  });

  it('sums completed volume only', () => {
    const volume = computeWorkoutVolumeKg([
      {
        exerciseId: 'gym-barbell-bench-press',
        name: 'Bench',
        equipment: 'barbell',
        sets: [
          { setNumber: 1, reps: 5, weightKg: 100, completed: true },
          { setNumber: 2, reps: 5, weightKg: 100, completed: true },
          { setNumber: 3, reps: 5, weightKg: 100, completed: false },
        ],
      },
      {
        exerciseId: 'gym-push-up',
        name: 'Push-Up',
        equipment: 'bodyweight',
        sets: [{ setNumber: 1, reps: 20, completed: true }],
      },
    ]);
    expect(volume).toBe(1000);
  });

  it('computes XP and rewards PRs, runs, HYROX and IPPT', () => {
    const plain = computeWorkoutXp({ category: 'gym', durationMin: 60, exercises: [] });
    expect(plain).toBe(60);
    const withPr = computeWorkoutXp({
      category: 'gym',
      durationMin: 60,
      exercises: [
        { exerciseId: 'x', name: 'x', equipment: 'barbell', sets: [{ setNumber: 1, reps: 5, weightKg: 100, completed: true, isPr: true }] },
      ],
    });
    expect(withPr).toBe(60 + 5 + 25); // +floor(500/100) volume +25 PR
    const run = computeWorkoutXp({
      category: 'running',
      durationMin: 30,
      runMetrics: { distanceKm: 5, durationSec: 1800, paceSecPerKm: 360, runType: '5k' },
    });
    expect(run).toBe(30 + 50);
    const hyrox = computeWorkoutXp({
      category: 'hyrox',
      durationMin: 70,
      hyroxSplits: Array.from({ length: 8 }, (_, i) => ({ station: `S${i}`, target: '', durationSec: 200, completed: true })),
    });
    expect(hyrox).toBe(70 + 8 * 15 + 50);
    const ippt = computeWorkoutXp({
      category: 'ippt',
      durationMin: 20,
      ipptResult: calculateIpptScore({ age: 20, pushUps: 60, sitUps: 60, runTimeSec: 510 }),
    });
    expect(ippt).toBe(20 + 100 + 100);
    expect(computeWorkoutXp({ category: 'gym', durationMin: 5 })).toBe(10); // floor
    expect(computeWorkoutXp({ category: 'gym', durationMin: 0 })).toBe(0);
  });

  it('progresses through the six athlete ranks', () => {
    expect(ATHLETE_RANKS.map((r) => r.title)).toEqual(['Rookie', 'Kaki', 'Grinder', 'Hybrid', 'Iron Kaki', 'Gold Standard']);
    expect(getAthleteRank(0).title).toBe('Rookie');
    expect(getAthleteRank(499).title).toBe('Rookie');
    expect(getAthleteRank(500).title).toBe('Kaki');
    expect(getAthleteRank(1500).title).toBe('Grinder');
    expect(getAthleteRank(3500).title).toBe('Hybrid');
    expect(getAthleteRank(7500).title).toBe('Iron Kaki');
    const top = getAthleteRank(20000);
    expect(top.title).toBe('Gold Standard');
    expect(top.level).toBe(6);
    expect(top.xpToNext).toBeNull();
    expect(top.progress).toBe(1);

    const mid = getAthleteRank(1000); // halfway Kaki -> Grinder
    expect(mid.title).toBe('Kaki');
    expect(mid.nextTitle).toBe('Grinder');
    expect(mid.xpToNext).toBe(500);
    expect(mid.progress).toBeCloseTo(0.5, 5);
    expect(getAthleteRank(-50).title).toBe('Rookie');
  });

  it('computes the strict-day summary and streak', () => {
    const done = computeStrictDaySummary({
      dateKey: '2026-01-03',
      mealsLogged: 3,
      workouts: [session({ dateKey: '2026-01-03' })],
      habitsRatio: 1,
      xpTotal: 1600,
      strictDateKeys: ['2026-01-01', '2026-01-02'],
    });
    expect(done.isStrictComplete).toBe(true);
    expect(done.strictStreakDays).toBe(3);
    expect(done.rankTitle).toBe('Grinder');

    const notYet = computeStrictDaySummary({
      dateKey: '2026-01-03',
      mealsLogged: 2,
      workouts: [],
      habitsRatio: 0.5,
      xpTotal: 0,
      strictDateKeys: ['2026-01-01', '2026-01-02'],
    });
    expect(notYet.isStrictComplete).toBe(false);
    expect(notYet.workoutDone).toBe(false);
    expect(notYet.strictStreakDays).toBe(2); // streak survives until the day ends

    const broken = computeStrictDaySummary({
      dateKey: '2026-01-05',
      mealsLogged: 0,
      workouts: [],
      habitsRatio: 0,
      xpTotal: 0,
      strictDateKeys: ['2026-01-01'],
    });
    expect(broken.strictStreakDays).toBe(0);
  });
});

/* -------------------------------------------------------------------------- */
describe('Workout persistence', () => {
  it('InMemoryWorkoutRepo supports save / list / recent / delete / total XP', async () => {
    const repo = new InMemoryWorkoutRepo();
    await repo.saveWorkoutSession(session({ id: 'a', loggedAt: '2026-01-01T08:00:00.000Z', xpEarned: 100 }));
    await repo.saveWorkoutSession(session({ id: 'b', loggedAt: '2026-01-01T18:00:00.000Z', category: 'running', xpEarned: 80 }));
    await repo.saveWorkoutSession(session({ id: 'c', loggedAt: '2026-01-02T08:00:00.000Z', dateKey: '2026-01-02', xpEarned: 50 }));

    const day = await repo.listWorkoutsByDate('2026-01-01');
    expect(day.map((s) => s.id)).toEqual(['a', 'b']);
    expect((await repo.listRecentWorkouts(2)).map((s) => s.id)).toEqual(['c', 'b']);
    expect(await repo.getTotalWorkoutXp()).toBe(230);

    // upsert replaces
    await repo.saveWorkoutSession(session({ id: 'a', loggedAt: '2026-01-01T08:00:00.000Z', xpEarned: 120 }));
    expect(await repo.getTotalWorkoutXp()).toBe(250);

    // returned objects are copies
    day[0].title = 'mutated';
    expect((await repo.listWorkoutsByDate('2026-01-01'))[0].title).toBe('Push Day');

    await repo.deleteWorkoutSession('b');
    expect((await repo.listWorkoutsByDate('2026-01-01')).map((s) => s.id)).toEqual(['a']);
    expect(await repo.getTotalWorkoutXp()).toBe(170);
    await repo.deleteWorkoutSession('missing'); // no throw
  });

  it('round-trips a session through the SQLite JSON envelope and tolerates legacy rows', () => {
    const s = session({
      category: 'hyrox',
      hyroxDivision: 'men_open',
      hyroxSplits: [{ station: 'SkiErg', target: '1000 m', durationSec: 240, completed: true }],
    });
    const row = {
      id: s.id,
      logged_at: s.loggedAt,
      date_key: s.dateKey,
      title: s.title,
      activity_type: 'other' as const,
      duration_min: s.durationMin,
      calories_burned: s.caloriesBurned,
      photo_uri: null,
      exercises_json: serializeWorkoutSession(s),
    };
    expect(rowToWorkoutSession(row)).toEqual(s);

    const legacy = rowToWorkoutSession({ ...row, activity_type: 'run', exercises_json: '[]' });
    expect(legacy.category).toBe('running');
    expect(legacy.xpEarned).toBe(0);
    expect(rowToWorkoutSession({ ...row, exercises_json: null }).exercises).toEqual([]);
  });
});
