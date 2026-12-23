/// <reference types="jest" />
import {
  InMemoryRepository,
  addDaysToDateKey,
  getSgtDateKey,
} from '../src/db/repository';
import { DEFAULT_GOALS, DEFAULT_HABITS } from '../src/db/schema';
import {
  buildAppleHealthPayload,
  escapeCsvField,
  exportBundleToJson,
  exportMealsToCsv,
} from '../src/services/exportData';
import { getCurrentMealNudge } from '../src/services/notifications';
import {
  getExpenseTrackingEnabled,
  setExpenseTrackingEnabled,
} from '../src/services/secureKeys';
import type { ExportBundle, MealLog } from '../src/types';

function makeMeal(overrides: Partial<MealLog> = {}): MealLog {
  return {
    id: 'meal-1',
    loggedAt: '2026-05-01T04:30:00.000Z',
    dateKey: '2026-05-01',
    mealType: 'lunch',
    title: 'Chicken Rice',
    totalCalories: 620,
    totalProteinG: 32,
    totalCarbsG: 78,
    totalFatG: 18,
    uncertaintyPct: 8,
    aiProvider: 'gemini_byok',
    aiModel: 'gemini-2.5-flash',
    items: [
      {
        id: 'item-1',
        name: 'Hainanese Chicken Rice',
        portionLabel: '1 plate',
        portionMultiplier: 1,
        grams: 350,
        calories: 620,
        proteinG: 32,
        carbsG: 78,
        fatG: 18,
        source: 'hpb_sg_foodid',
        sourceLabel: 'HPB Singapore',
        confidence: 0.92,
        uncertaintyPct: 8,
      },
    ],
    ...overrides,
  };
}

describe('getSgtDateKey', () => {
  it('formats dates in Singapore time (UTC+8)', () => {
    // 2026-01-01 23:30 UTC is already 2026-01-02 07:30 in Singapore
    expect(getSgtDateKey(new Date('2026-01-01T23:30:00.000Z'))).toBe('2026-01-02');
    expect(getSgtDateKey(new Date('2026-01-01T15:59:59.000Z'))).toBe('2026-01-01');
    expect(getSgtDateKey(new Date('2026-01-01T16:00:00.000Z'))).toBe('2026-01-02');
  });

  it('adds days across month boundaries', () => {
    expect(addDaysToDateKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysToDateKey('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('InMemoryRepository meals CRUD & summaries', () => {
  it('seeds default goals and Singapore starter habits', async () => {
    const repo = new InMemoryRepository();
    expect(await repo.getGoals()).toEqual(DEFAULT_GOALS);
    expect(DEFAULT_GOALS.caloriesKcal).toBe(2000);
    expect(DEFAULT_GOALS.proteinG).toBe(140);
    expect(DEFAULT_GOALS.reminders).toEqual({
      breakfast: { enabled: true, hour: 8, minute: 30 },
      lunch: { enabled: true, hour: 12, minute: 30 },
      dinner: { enabled: true, hour: 19, minute: 0 },
    });

    const habits = await repo.listHabits();
    expect(habits.map((h) => h.name)).toEqual([
      'Drink 2.5L Water',
      'Hit Protein Target',
      'No Sugary Drinks (Kosong)',
      'Log All 3 Meals',
    ]);
    expect(habits.map((h) => h.targetCount)).toEqual([8, 1, 1, 3]);
    expect(habits).toEqual(DEFAULT_HABITS);
  });

  it('saves, updates and deletes meals', async () => {
    const repo = new InMemoryRepository();
    const meal = makeMeal();
    await repo.saveMeal(meal);
    expect(await repo.getMealsByDate('2026-05-01')).toHaveLength(1);
    expect((await repo.getMealsByDate('2026-05-01'))[0].title).toBe('Chicken Rice');

    await repo.updateMeal({ ...meal, title: 'Roasted Chicken Rice', totalCalories: 700 });
    const updated = await repo.getMealsByDate('2026-05-01');
    expect(updated[0].title).toBe('Roasted Chicken Rice');
    expect(updated[0].totalCalories).toBe(700);

    await repo.deleteMeal(meal.id);
    expect(await repo.getMealsByDate('2026-05-01')).toHaveLength(0);
  });

  it('returns meals in range and computes daily totals + goals', async () => {
    const repo = new InMemoryRepository();
    await repo.saveMeal(makeMeal({ id: 'b1', mealType: 'breakfast', title: 'Kaya Toast', loggedAt: '2026-05-01T00:15:00.000Z', totalCalories: 380, totalProteinG: 10, totalCarbsG: 52, totalFatG: 14 }));
    await repo.saveMeal(makeMeal({ id: 'l1', mealType: 'lunch', totalCalories: 620, totalProteinG: 32, totalCarbsG: 78, totalFatG: 18 }));
    await repo.saveMeal(makeMeal({ id: 'd1', dateKey: '2026-05-02', mealType: 'dinner', loggedAt: '2026-05-02T11:30:00.000Z', totalCalories: 540, totalProteinG: 28, totalCarbsG: 60, totalFatG: 20 }));

    const summary = await repo.getDailySummary('2026-05-01');
    expect(summary.mealCount).toBe(2);
    expect(summary.totalCalories).toBe(1000);
    expect(summary.totalProteinG).toBe(42);
    expect(summary.totalCarbsG).toBe(130);
    expect(summary.totalFatG).toBe(32);
    expect(summary.goals).toEqual(DEFAULT_GOALS);
    expect(summary.meals.map((m) => m.id)).toEqual(['b1', 'l1']);

    const range = await repo.getMealsRange('2026-05-01', '2026-05-02');
    expect(range.map((m) => m.id)).toEqual(['b1', 'l1', 'd1']);
  });

  it('persists updated goals', async () => {
    const repo = new InMemoryRepository();
    const goals = {
      ...DEFAULT_GOALS,
      caloriesKcal: 1800,
      proteinG: 150,
      goalMode: 'cut' as const,
      reminders: {
        ...DEFAULT_GOALS.reminders,
        lunch: { enabled: false, hour: 12, minute: 30 },
      },
    };
    await repo.saveGoals(goals);
    expect(await repo.getGoals()).toEqual(goals);
  });

  it('calculates multi-day streak ending today, or alive from yesterday', async () => {
    const repo = new InMemoryRepository();
    await repo.saveMeal(makeMeal({ id: 'd1', dateKey: '2026-05-01', loggedAt: '2026-05-01T04:00:00.000Z' }));
    await repo.saveMeal(makeMeal({ id: 'd2', dateKey: '2026-05-02', loggedAt: '2026-05-02T04:00:00.000Z' }));
    await repo.saveMeal(makeMeal({ id: 'd3', dateKey: '2026-05-03', loggedAt: '2026-05-03T04:00:00.000Z' }));
    await repo.saveMeal(makeMeal({ id: 'd4', dateKey: '2026-05-03', loggedAt: '2026-05-03T09:00:00.000Z', mealType: 'dinner' }));

    expect(await repo.getStreakDays('2026-05-03')).toBe(3);
    // Today not logged yet, but yesterday was -> streak is still alive.
    expect(await repo.getStreakDays('2026-05-04')).toBe(3);
    // Gap of a full day breaks the streak.
    expect(await repo.getStreakDays('2026-05-05')).toBe(0);
    // Older day only counts from that day backwards.
    expect(await repo.getStreakDays('2026-05-02')).toBe(2);
  });
});

describe('InMemoryRepository habits', () => {
  it('increments, decrements and floors habit counts at zero', async () => {
    const repo = new InMemoryRepository();
    const first = await repo.toggleOrIncrementHabit('habit-water', '2026-05-01', 1);
    expect(first.count).toBe(1);
    const second = await repo.toggleOrIncrementHabit('habit-water', '2026-05-01', 1);
    expect(second.count).toBe(2);
    const down = await repo.toggleOrIncrementHabit('habit-water', '2026-05-01', -1);
    expect(down.count).toBe(1);

    const logs = await repo.getHabitLogsByDate('2026-05-01');
    expect(logs).toHaveLength(1);
    expect(logs[0].count).toBe(1);

    const zero = await repo.toggleOrIncrementHabit('habit-water', '2026-05-01', -5);
    expect(zero.count).toBe(0);
    expect(await repo.getHabitLogsByDate('2026-05-01')).toHaveLength(0);
  });

  it('saves custom habits and archives existing ones', async () => {
    const repo = new InMemoryRepository();
    await repo.saveHabit({
      id: 'habit-gym',
      name: 'Gym Session',
      icon: '🏋️',
      targetCount: 1,
      unit: 'session',
      color: '#8B5CF6',
      sortOrder: 10,
      archived: false,
    });
    const habits = await repo.listHabits();
    expect(habits.map((h) => h.id)).toContain('habit-gym');

    const protein = habits.find((h) => h.id === 'habit-protein')!;
    await repo.saveHabit({ ...protein, archived: true });
    expect((await repo.listHabits()).find((h) => h.id === 'habit-protein')?.archived).toBe(true);
  });

  it('computes habit streaks based on hitting targetCount', async () => {
    const repo = new InMemoryRepository();
    // habit-meals target is 3/day
    await repo.toggleOrIncrementHabit('habit-meals', '2026-05-01', 3);
    await repo.toggleOrIncrementHabit('habit-meals', '2026-05-02', 2); // below target
    await repo.toggleOrIncrementHabit('habit-meals', '2026-05-03', 3);
    await repo.toggleOrIncrementHabit('habit-meals', '2026-05-04', 3);

    expect(await repo.getHabitStreak('habit-meals', '2026-05-04')).toBe(2);
    expect(await repo.getHabitStreak('habit-meals', '2026-05-05')).toBe(2);
    expect(await repo.getHabitStreak('habit-meals', '2026-05-06')).toBe(0);

    // Binary habit
    await repo.toggleOrIncrementHabit('habit-no-sugar', '2026-05-04', 1);
    expect(await repo.getHabitStreak('habit-no-sugar', '2026-05-04')).toBe(1);
    expect(await repo.getHabitStreak('unknown-habit', '2026-05-04')).toBe(0);
  });
});

describe('Export / wipe / import round-trip', () => {
  it('preserves all data through JSON export, wipe and import', async () => {
    const repo = new InMemoryRepository();
    const goals = {
      ...DEFAULT_GOALS,
      caloriesKcal: 2100,
      goalMode: 'bulk' as const,
    };
    await repo.saveGoals(goals);
    const meal = makeMeal({
      photoUri: 'file:///photo.jpg',
      notes: 'Extra chilli, no skin',
      items: [
        ...makeMeal().items,
        {
          ...makeMeal().items[0],
          id: 'item-2',
          name: 'Kopi-O Kosong',
          calories: 5,
          proteinG: 0,
          carbsG: 1,
          fatG: 0,
          fiberG: 0,
          sodiumMg: 2,
        },
      ],
    });
    await repo.saveMeal(meal);
    await repo.saveMeal(makeMeal({ id: 'meal-2', dateKey: '2026-05-02', loggedAt: '2026-05-02T00:30:00.000Z', mealType: 'breakfast' }));
    await repo.saveHabit({
      id: 'habit-gym',
      name: 'Gym Session',
      icon: '🏋️',
      targetCount: 1,
      unit: 'session',
      color: '#8B5CF6',
      sortOrder: 10,
      archived: false,
    });
    await repo.toggleOrIncrementHabit('habit-water', '2026-05-01', 5);
    await repo.toggleOrIncrementHabit('habit-meals', '2026-05-01', 3);

    const exported = await repo.exportAllData();
    expect(exported.schemaVersion).toBe('1.0.0');
    expect(exported.app).toBe('Otterly Fit');
    expect(exported.meals).toHaveLength(2);
    expect(exported.habits).toHaveLength(5);
    expect(exported.habitLogs).toHaveLength(2);
    expect(exported.workouts).toEqual([]);

    const json = exportBundleToJson(exported);
    const parsed = JSON.parse(json) as ExportBundle;
    expect(parsed).toEqual(exported);

    await repo.wipeAllLocalData();
    expect(await repo.getMealsByDate('2026-05-01')).toHaveLength(0);
    expect(await repo.getMealsRange('2026-01-01', '2026-12-31')).toHaveLength(0);
    expect(await repo.listHabits()).toHaveLength(0);
    expect(await repo.getHabitLogsByDate('2026-05-01')).toHaveLength(0);
    expect(await repo.getGoals()).toEqual(DEFAULT_GOALS);

    await repo.importBundle(parsed);

    const reExported = await repo.exportAllData();
    expect(reExported.goals).toEqual(exported.goals);
    expect(reExported.meals).toEqual(exported.meals);
    expect(reExported.habits).toEqual(exported.habits);
    expect(reExported.habitLogs).toEqual(exported.habitLogs);
    expect(reExported.workouts).toEqual(exported.workouts);
    expect(await repo.getDailySummary('2026-05-01')).toMatchObject({
      totalCalories: 620,
      totalProteinG: 32,
      mealCount: 1,
    });
    expect(await repo.getHabitStreak('habit-meals', '2026-05-01')).toBe(1);
  });

  it('rejects malformed bundles', async () => {
    const repo = new InMemoryRepository();
    await expect(repo.importBundle({} as ExportBundle)).rejects.toThrow(
      /Invalid export bundle/,
    );
  });
});

describe('CSV export', () => {
  it('escapes commas, quotes and newlines per RFC-4180', () => {
    expect(escapeCsvField('plain')).toBe('plain');
    expect(escapeCsvField('cai fan, extra rice')).toBe('"cai fan, extra rice"');
    expect(escapeCsvField('Say "shiok"')).toBe('"Say ""shiok"""');
    expect(escapeCsvField('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvField(undefined)).toBe('');
  });

  it('exports header and meal rows with escaped food names', () => {
    const meals: MealLog[] = [
      makeMeal({
        id: 'm1',
        title: 'Cai Fan, "Economy" Rice',
        items: [
          {
            ...makeMeal().items[0],
            id: 'i1',
            name: 'Sweet & Sour Pork, small',
          },
          {
            ...makeMeal().items[0],
            id: 'i2',
            name: 'Stir-fried "Kai Lan"',
          },
        ],
      }),
      makeMeal({
        id: 'm2',
        dateKey: '2026-05-02',
        mealType: 'breakfast',
        title: 'Kaya Toast Set',
        items: [{ ...makeMeal().items[0], id: 'i3', name: 'Kaya Toast' }],
        totalCalories: 380,
        totalProteinG: 10,
        totalCarbsG: 52,
        totalFatG: 14,
        uncertaintyPct: 5,
        aiProvider: 'local_heuristic',
      }),
    ];

    const csv = exportMealsToCsv(meals);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      'date,meal_type,title,items,calories,protein,carbs,fat,uncertainty_pct,source',
    );
    expect(lines[1]).toBe(
      '2026-05-01,lunch,"Cai Fan, ""Economy"" Rice","Sweet & Sour Pork, small; Stir-fried ""Kai Lan""",620,32,78,18,8,gemini_byok',
    );
    expect(lines[2]).toBe(
      '2026-05-02,breakfast,Kaya Toast Set,Kaya Toast,380,10,52,14,5,local_heuristic',
    );
  });

  it('handles empty meal list', () => {
    expect(exportMealsToCsv([])).toBe(
      'date,meal_type,title,items,calories,protein,carbs,fat,uncertainty_pct,source',
    );
  });
});

describe('Meal expense tracking (costSgd)', () => {
  it('round-trips costSgd through InMemoryRepository and JSON export/import', async () => {
    const repo = new InMemoryRepository();
    await repo.saveMeal(makeMeal({ id: 'cost-meal', costSgd: 5.5 }));

    const stored = await repo.getMealsByDate('2026-05-01');
    expect(stored[0].costSgd).toBe(5.5);

    const exported = await repo.exportAllData();
    expect(exported.meals[0].costSgd).toBe(5.5);
    const json = exportBundleToJson(exported);
    expect(json).toContain('"costSgd": 5.5');
    const parsed = JSON.parse(json) as ExportBundle;
    expect(parsed.meals[0].costSgd).toBe(5.5);

    await repo.wipeAllLocalData();
    expect(await repo.getMealsByDate('2026-05-01')).toHaveLength(0);
    await repo.importBundle(parsed);
    expect((await repo.getMealsByDate('2026-05-01'))[0].costSgd).toBe(5.5);

    const updated = (await repo.getMealsByDate('2026-05-01'))[0];
    await repo.updateMeal({ ...updated, costSgd: 7.2 });
    expect((await repo.getMealsByDate('2026-05-01'))[0].costSgd).toBe(7.2);
  });

  it('includes cost_sgd in CSV export when any meal has a cost, blank when undefined', () => {
    const meals: MealLog[] = [
      makeMeal({ id: 'm-cost', title: 'Chicken Rice', costSgd: 5.5 }),
      makeMeal({
        id: 'm-free',
        dateKey: '2026-05-02',
        loggedAt: '2026-05-02T04:30:00.000Z',
        title: 'Kaya Toast Set',
      }),
    ];
    const csv = exportMealsToCsv(meals);
    const lines = csv.split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      'date,meal_type,title,items,calories,protein,carbs,fat,uncertainty_pct,source,cost_sgd',
    );
    expect(lines[1].endsWith(',gemini_byok,5.5')).toBe(true);
    expect(lines[2].endsWith(',gemini_byok,')).toBe(true);

    // Backwards-compatible: no cost_sgd column when no meal tracks a cost.
    const noCostCsv = exportMealsToCsv([meals[1]]);
    expect(noCostCsv.split('\r\n')[0]).toBe(
      'date,meal_type,title,items,calories,protein,carbs,fat,uncertainty_pct,source',
    );
  });

  it('stores the optional expense tracking preference flag (default off)', async () => {
    expect(await getExpenseTrackingEnabled()).toBe(false);
    await setExpenseTrackingEnabled(true);
    expect(await getExpenseTrackingEnabled()).toBe(true);
    await setExpenseTrackingEnabled(false);
    expect(await getExpenseTrackingEnabled()).toBe(false);
  });
});

describe('Apple Health payload', () => {
  it('builds nutrition samples for energy, protein, carbs and fat', () => {
    const meal = makeMeal();
    const payload = buildAppleHealthPayload(meal);
    expect(payload.source).toBe('Otterly Fit');
    expect(payload.mealId).toBe(meal.id);
    expect(payload.samples.map((s) => s.type)).toEqual([
      'HKQuantityTypeIdentifierDietaryEnergyConsumed',
      'HKQuantityTypeIdentifierDietaryProtein',
      'HKQuantityTypeIdentifierDietaryCarbohydrates',
      'HKQuantityTypeIdentifierDietaryFatTotal',
    ]);
    expect(payload.samples.map((s) => s.value)).toEqual([620, 32, 78, 18]);
    expect(payload.samples.map((s) => s.unit)).toEqual(['kcal', 'g', 'g', 'g']);
    expect(payload.samples[0].metadata).toMatchObject({
      app: 'Otterly Fit',
      mealId: meal.id,
      mealType: 'lunch',
      title: 'Chicken Rice',
    });
    expect(payload.startDate).toBe(meal.loggedAt);
    expect(payload.endDate).toBe(meal.loggedAt);
  });
});

describe('Smart meal nudges (SGT)', () => {
  // 2026-05-01 is a Friday; UTC+8 means 04:15Z = 12:15 SGT
  const sgt = (hour: number, minute: number) =>
    new Date(Date.UTC(2026, 4, 1, hour - 8, minute, 0));

  it('shows breakfast nudge in the morning when breakfast is not logged', () => {
    const nudge = getCurrentMealNudge(sgt(8, 0), []);
    expect(nudge?.mealType).toBe('breakfast');
    expect(nudge?.message).toMatch(/breakfast|kaya|kopi/i);
    expect(nudge?.dateKey).toBe('2026-05-01');
  });

  it('shows lunch nudge between 12:00 and 14:30 SGT with Singapore flavour', () => {
    const nudge = getCurrentMealNudge(sgt(12, 15), []);
    expect(nudge?.mealType).toBe('lunch');
    expect(nudge?.message).toBe(
      'Lunchtime! Snap your cai fan or chicken rice in 5s 🍗',
    );
    expect(nudge?.window).toEqual({ start: '12:00', end: '14:30' });
    expect(getCurrentMealNudge(sgt(12, 0), [])?.mealType).toBe('lunch');
    expect(getCurrentMealNudge(sgt(14, 30), [])?.mealType).toBe('lunch');
    expect(getCurrentMealNudge(sgt(14, 31), [])).toBeNull();
  });

  it('shows dinner nudge in the evening', () => {
    const nudge = getCurrentMealNudge(sgt(19, 30), []);
    expect(nudge?.mealType).toBe('dinner');
    expect(nudge?.message).toMatch(/Dinner/i);
    expect(getCurrentMealNudge(sgt(18, 0), [])?.mealType).toBe('dinner');
    expect(getCurrentMealNudge(sgt(21, 0), [])?.mealType).toBe('dinner');
    expect(getCurrentMealNudge(sgt(21, 1), [])).toBeNull();
  });

  it('suppresses the nudge once that meal is logged today', () => {
    const breakfast = makeMeal({ id: 'b', mealType: 'breakfast', dateKey: '2026-05-01' });
    const lunch = makeMeal({ id: 'l', mealType: 'lunch', dateKey: '2026-05-01' });
    const dinner = makeMeal({ id: 'd', mealType: 'dinner', dateKey: '2026-05-01' });

    expect(getCurrentMealNudge(sgt(8, 0), [breakfast])).toBeNull();
    expect(getCurrentMealNudge(sgt(12, 15), [lunch])).toBeNull();
    expect(getCurrentMealNudge(sgt(19, 30), [dinner])).toBeNull();

    // A different meal logged today does not suppress the current nudge.
    expect(getCurrentMealNudge(sgt(12, 15), [breakfast])?.mealType).toBe('lunch');
  });

  it('ignores meals from other days and returns null outside meal windows', () => {
    const yesterdayLunch = makeMeal({
      id: 'old',
      mealType: 'lunch',
      dateKey: '2026-04-30',
    });
    expect(getCurrentMealNudge(sgt(12, 15), [yesterdayLunch])?.mealType).toBe('lunch');

    // 11:59 SGT is before the lunch window; 10:31-11:59 gap has no nudge.
    expect(getCurrentMealNudge(sgt(11, 59), [])).toBeNull();
    // 22:00 SGT after dinner window.
    expect(getCurrentMealNudge(sgt(22, 0), [])).toBeNull();
  });

  it('handles SGT day boundary correctly (UTC previous day)', () => {
    // 2026-04-30 16:30Z = 2026-05-01 00:30 SGT (outside windows, correct dateKey)
    const nudge = getCurrentMealNudge(new Date('2026-04-30T16:30:00.000Z'), []);
    expect(nudge).toBeNull();
    // 2026-04-30 00:00Z = 2026-04-30 08:00 SGT
    const morning = getCurrentMealNudge(new Date('2026-04-30T00:00:00.000Z'), []);
    expect(morning?.mealType).toBe('breakfast');
    expect(morning?.dateKey).toBe('2026-04-30');
  });
});
