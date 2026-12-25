/// <reference types="jest" />
import { F45_CLASSES, formatF45Title, getExercisesByCategory } from '../src/data/exercises';
import { rowToWorkoutSession, serializeWorkoutSession } from '../src/db/workoutRepo';
import { COACH_TOOL_DEFINITIONS } from '../src/ai/coachTools';
import { buildFallbackOnboardingPlan } from '../src/services/cloudSession';
import { getWorkoutRowDetail, workoutBadgeLabel } from '../src/services/dayLog';
import { mergeHealthWorkouts } from '../src/services/healthMerge';
import { computeWorkoutXp, estimateWorkoutCalories } from '../src/services/workoutEngine';
import type { WorkoutSession } from '../src/types';

describe('F45 training style', () => {
  it('exposes exactly the three lasting types without quarterly class names', () => {
    expect(F45_CLASSES.map((c) => c.classType)).toEqual(['Cardio', 'Strength', 'Hybrid']);
    expect(getExercisesByCategory('f45').map((e) => e.name)).toEqual([
      'F45 Cardio',
      'F45 Strength',
      'F45 Hybrid',
    ]);
    expect(F45_CLASSES.find((c) => c.classType === 'Cardio')?.metValue).toBe(8.5);
    expect(F45_CLASSES.find((c) => c.classType === 'Strength')?.metValue).toBe(5.5);
    expect(F45_CLASSES.find((c) => c.classType === 'Hybrid')?.metValue).toBe(7.5);
  });

  it('formats F45 titles from optional class name or lasting type', () => {
    expect(formatF45Title('Cardio')).toBe('F45 Cardio');
    expect(formatF45Title('Strength', 'Romans')).toBe('F45 Romans');
    expect(formatF45Title('Hybrid', '  Redline  ')).toBe('F45 Redline');
    expect(formatF45Title('Hybrid', 'F45 Hollywood')).toBe('F45 Hollywood');
  });

  it('computes calories, XP, badge label and row details', () => {
    const cardio = F45_CLASSES.find((c) => c.classType === 'Cardio')!;
    const strength = F45_CLASSES.find((c) => c.classType === 'Strength')!;
    expect(estimateWorkoutCalories('f45', 45, 70, 'moderate', cardio.metValue)).toBeGreaterThan(
      estimateWorkoutCalories('f45', 45, 70, 'moderate', strength.metValue),
    );
    expect(computeWorkoutXp({ category: 'f45', durationMin: 45 })).toBe(45);
    expect(workoutBadgeLabel('f45')).toBe('F45');

    const s: WorkoutSession = {
      id: 'wo_f45_1',
      loggedAt: '2026-12-25T01:00:00.000Z',
      dateKey: '2026-12-25',
      category: 'f45',
      title: 'F45 Redline',
      durationMin: 45,
      caloriesBurned: 341,
      xpEarned: 45,
      exercises: [],
      f45Metrics: { classType: 'Cardio', className: 'Redline', effort: 'high' },
    };
    expect(getWorkoutRowDetail(s)).toBe('Cardio · Hard');
    expect(
      getWorkoutRowDetail({
        ...s,
        f45Metrics: undefined,
      }),
    ).toBe('');
  });

  it('round-trips F45 sessions in SQLite and still loads legacy sessions without f45Metrics', () => {
    const s: WorkoutSession = {
      id: 'wo_f45_rt',
      loggedAt: '2026-12-25T01:00:00.000Z',
      dateKey: '2026-12-25',
      category: 'f45',
      title: 'F45 Hybrid',
      durationMin: 45,
      caloriesBurned: 341,
      xpEarned: 45,
      exercises: [],
      f45Metrics: { classType: 'Hybrid', effort: 'moderate' },
    };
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

    const legacyBft = rowToWorkoutSession({
      ...row,
      id: 'wo_bft_old',
      title: 'BFT Cardio U',
      exercises_json: JSON.stringify({
        v: 2,
        session: { ...s, id: 'wo_bft_old', category: 'bft', title: 'BFT Cardio U', f45Metrics: undefined, bftMetrics: { classType: 'Cardio U' } },
      }),
    });
    expect(legacyBft.category).toBe('bft');
    expect(legacyBft.f45Metrics).toBeUndefined();
  });

  it('includes f45 in onboarding fallback plans, coach tools and health merge class matching', () => {
    const plan = buildFallbackOnboardingPlan({ trainingStyles: ['f45'] });
    expect(plan.dailyStrategy.join(' ')).toContain('F45');

    const logWorkout = COACH_TOOL_DEFINITIONS.find((t) => t.function.name === 'log_workout');
    const props = logWorkout?.function.parameters.properties as { activity_type?: { enum?: string[] } };
    expect(props.activity_type?.enum).toContain('f45');

    const start = new Date('2026-12-25T00:00:00.000Z');
    const end = new Date('2026-12-25T00:45:00.000Z');
    const existing: WorkoutSession = {
      id: 'wo_f45_match',
      loggedAt: end.toISOString(),
      dateKey: '2026-12-25',
      category: 'f45',
      title: 'F45 Cardio',
      durationMin: 45,
      caloriesBurned: 350,
      xpEarned: 45,
      exercises: [],
      f45Metrics: { classType: 'Cardio' },
    };
    const merged = mergeHealthWorkouts({
      existing: [existing],
      workouts: [
        {
          uuid: 'hk-1',
          activity: 'highIntensityIntervalTraining',
          start,
          end,
          minutes: 45,
          kcal: 410,
          source: 'Apple Watch',
        },
      ],
      ignored: new Set(),
      weightKg: 70,
    });
    expect(merged.save).toHaveLength(1);
    expect(merged.save[0].id).toBe('wo_f45_match');
    expect(merged.save[0].caloriesBurned).toBe(410);
  });
});
