import { describe, expect, it } from '@jest/globals';
import { DEFAULT_GOALS, DEFAULT_HABITS } from '../src/db/schema';
import { BADGE_DEFS, computeBadges } from '../src/features/journey/badges';
import { computeJourney, describeCelebration } from '../src/features/journey/engine';
import { computeWeeklyRecap } from '../src/features/journey/recap';
import type { HabitLog, MealLog, WorkoutSession } from '../src/types';

const TODAY = '2026-12-25';

const meal = (id: string, dateKey: string, title: string, extra: Partial<MealLog> = {}): MealLog => ({
  id,
  loggedAt: `${dateKey}T12:00:00+08:00`,
  dateKey,
  mealType: 'lunch',
  title,
  totalCalories: 550,
  totalProteinG: 35,
  totalCarbsG: 65,
  totalFatG: 15,
  uncertaintyPct: 10,
  aiProvider: 'local_heuristic',
  aiModel: 'test',
  items: [],
  ...extra,
});

const workout = (id: string, dateKey: string, extra: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id,
  loggedAt: `${dateKey}T08:00:00+08:00`,
  dateKey,
  category: 'gym',
  title: 'Training',
  durationMin: 40,
  caloriesBurned: 280,
  xpEarned: 50,
  exercises: [],
  ...extra,
});

describe('expanded badges', () => {
  it('awards hawker explorer for 10 unique SG dishes and ignores duplicates & future logs', () => {
    const dishes = [
      'Chicken rice',
      'Chicken Rice (steamed)',
      'Laksa',
      'Char kway teow',
      'Bak chor mee',
      'Hokkien mee',
      'Nasi lemak',
      'Roti prata',
      'Fishball noodles',
      'Wanton mee',
      'Ban mian',
    ];
    const meals = dishes.map((title, i) => meal(`h${i}`, TODAY, title));
    meals.push(meal('future', '2026-12-30', 'Satay'));
    const res = computeBadges({
      meals,
      workouts: [],
      habitLogs: [],
      habits: DEFAULT_HABITS,
      goals: DEFAULT_GOALS,
      journey: { best: 1 },
      todayDateKey: TODAY,
    });
    const hawker = res.badges.find((b) => b.id === 'hawker_explorer')!;
    expect(hawker.earned).toBe(true);
    expect(hawker.current).toBe(10);
  });

  it('awards rolling 5-of-7 window badges (protein, water, kopi siu dai) and deletes cleanly', () => {
    const week = ['2026-12-19', '2026-12-20', '2026-12-22', '2026-12-24', TODAY];
    const meals = week.map((d, i) => meal(`p${i}`, d, 'Kopi O Kosong + chicken rice', { totalProteinG: 150, mealType: 'breakfast' }));
    const habitLogs: HabitLog[] = week.map((d) => ({
      id: `w-${d}`,
      habitId: 'habit-water',
      dateKey: d,
      count: 8,
      updatedAt: `${d}T20:00:00Z`,
    }));

    const full = computeBadges({
      meals,
      workouts: [],
      habitLogs,
      habits: DEFAULT_HABITS,
      goals: { proteinG: 140 },
      journey: { best: 1 },
      todayDateKey: TODAY,
    });
    expect(full.earnedIds).toEqual(
      expect.arrayContaining(['badge-protein_day', 'badge-protein_week', 'badge-water_week', 'badge-kopi_siu_dai_week', 'badge-kopitiam_morning']),
    );

    // Delete 1 day -> drops to 4 of 7
    const trimmed = computeBadges({
      meals: meals.slice(0, 4),
      workouts: [],
      habitLogs: habitLogs.slice(0, 4),
      habits: DEFAULT_HABITS,
      goals: { proteinG: 140 },
      journey: { best: 1 },
      todayDateKey: TODAY,
    });
    expect(trimmed.badges.find((b) => b.id === 'protein_week')!.earned).toBe(false);
    expect(trimmed.badges.find((b) => b.id === 'water_week')!.earned).toBe(false);
    expect(trimmed.badges.find((b) => b.id === 'kopi_siu_dai_week')!.earned).toBe(false);
  });

  it('awards training badges including first run, IPPT, HYROX, and Weekend Warrior (Sat+Sun)', () => {
    // 2026-12-19 is Saturday, 2026-12-20 is Sunday
    const workouts: WorkoutSession[] = [
      workout('w1', '2026-12-19', { category: 'running' }),
      workout('w2', '2026-12-20', { category: 'ippt' }),
      workout('w3', '2026-12-22', {
        category: 'other',
        hyroxSplits: [
          { station: 'SkiErg', target: '1000m', durationSec: 250, completed: true },
          { station: 'Sled Push', target: '50m', durationSec: 180, completed: true },
          { station: 'Sled Pull', target: '50m', durationSec: 210, completed: true },
          { station: 'Row', target: '1000m', durationSec: 240, completed: true },
        ],
      }),
    ];
    const res = computeBadges({
      meals: [],
      workouts,
      habitLogs: [],
      habits: DEFAULT_HABITS,
      goals: DEFAULT_GOALS,
      journey: { best: 1 },
      todayDateKey: TODAY,
    });
    expect(res.earnedIds).toEqual(
      expect.arrayContaining(['badge-first_workout', 'badge-first_run', 'badge-first_ippt', 'badge-hyrox_set', 'badge-weekend_warrior']),
    );
  });

  it('never leaks weight on weekly recap unless includeWeight is explicitly true', () => {
    const base = {
      meals: [meal('m1', TODAY, 'Laksa')],
      workouts: [workout('w1', TODAY)],
      activeDateKeys: [TODAY],
      goals: { proteinG: 140 },
      journey: { streak: 3, best: 7, total: 10 },
      badges: [],
      todayDateKey: TODAY,
      weightKg: 68.4,
    };
    expect(computeWeeklyRecap(base).weightLabel).toBeNull();
    expect(computeWeeklyRecap({ ...base, includeWeight: false }).weightLabel).toBeNull();
    expect(computeWeeklyRecap({ ...base, includeWeight: true }).weightLabel).toBe('68.4 kg');
  });

  it('notes extra badges when describeCelebration batches multiple new badges', () => {
    const journey = computeJourney([TODAY], TODAY);
    const two = describeCelebration(['badge-first_run', 'badge-first_ippt'], journey, BADGE_DEFS);
    expect(two.title).toBe('IPPT Logged!');
    expect(two.message).toBe('Record an IPPT session or score (+ 1 more badge)');
    expect(two.clamsAwarded).toBe(25);
    const three = describeCelebration(['badge-first_workout', 'badge-first_run', 'badge-first_ippt'], journey, BADGE_DEFS);
    expect(three.message).toBe('Record an IPPT session or score (+ 2 more badges)');
  });
});
