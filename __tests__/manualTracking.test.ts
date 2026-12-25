import { describe, expect, it } from '@jest/globals';
import {
  applyExactNutrition,
  buildPortionMealItem,
  computePortionNutrition,
  defaultPortionChoice,
  foodHasKnownWeight,
  formatNumber,
  isExactMeal,
  parseExactNutritionInput,
  mealTitleFor,
  parseLocaleNumber,
  per100gToServing,
  preserveManualItems,
  rescaleMealItem,
  sumItemField,
  validateOwnFoodInput,
} from '../src/services/portionMath';
import {
  clearMyFoodsData,
  deleteMyFood,
  getLastAmount,
  LAST_AMOUNTS_STORE_KEY,
  listLastAmounts,
  listMyFoods,
  MY_FOODS_STORE_KEY,
  recordLastAmount,
  saveMyFood,
  searchMyFoods,
  updateMyFood,
  type MyFoodsStoreAdapter,
} from '../src/services/myFoods';
import {
  defaultFoodEntryMode,
  resolveFoodEntryMode,
  scanModeTabs,
} from '../src/services/manualMode';
import {
  clearAllSecureKeys,
  getTrackByHandEnabled,
  setTrackByHandEnabled,
} from '../src/services/secureKeys';
import { recalcDraft, draftToMeal } from '../src/services/mealDraft';
import { rescaleWhole, withShare } from '../src/services/sharing';
import { describeDay } from '../src/services/dayCoach';
import { kakiNow } from '../src/features/journey/today';
import { getMealNudgeMessage } from '../src/services/notifications';
import type { MealDraft, MealItem, SgFoodItem } from '../src/types';

function makeMemoryAdapter(): { adapter: MyFoodsStoreAdapter; raw: Map<string, string> } {
  const raw = new Map<string, string>();
  return {
    raw,
    adapter: {
      getItem: async (key) => raw.get(key) ?? null,
      setItem: async (key, value) => {
        raw.set(key, value);
      },
      deleteItem: async (key) => {
        raw.delete(key);
      },
    },
  };
}

const samplePer100Food: SgFoodItem = {
  id: 'food-oats',
  name: 'Rolled Oats',
  aliases: ['oatmeal'],
  category: 'My foods',
  servingDesc: '100 g',
  servingGrams: 100,
  calories: 379,
  proteinG: 13.2,
  carbsG: 67.7,
  fatG: 6.5,
  source: 'user_custom',
};

const noWeightFood: SgFoodItem = {
  id: 'food-soup',
  name: 'Mystery Broth',
  aliases: [],
  category: 'My foods',
  servingDesc: '1 bowl',
  servingGrams: 0,
  calories: 120,
  proteinG: 8,
  carbsG: 10,
  fatG: 4.5,
  source: 'user_custom',
};

describe('portion maths', () => {
  it('parses decimals, comma decimals and rejects invalid values', () => {
    expect(parseLocaleNumber('1,200')).toBe(1200);
    expect(parseLocaleNumber('0,250')).toBe(0.25);
    expect(parseLocaleNumber('0')).toBe(0);
    expect(parseLocaleNumber('137.5')).toBe(137.5);
    expect(parseLocaleNumber('137,5')).toBe(137.5);
    expect(parseLocaleNumber(' 0,25 ')).toBe(0.25);
    expect(parseLocaleNumber('1,234.5')).toBe(1234.5);
    expect(parseLocaleNumber('1.234,5')).toBe(1234.5);
    expect(parseLocaleNumber('')).toBeNull();
    expect(parseLocaleNumber('-10')).toBeNull();
    expect(parseLocaleNumber('12abc')).toBeNull();
    expect(parseLocaleNumber('1,2,3')).toBeNull();
    expect(parseLocaleNumber('.')).toBeNull();
  });

  it('formats numbers cleanly without trailing zeroes', () => {
    expect(formatNumber(100)).toBe('100');
    expect(formatNumber(137.5)).toBe('137.5');
    expect(formatNumber(12.345, 2)).toBe('12.35');
    expect(formatNumber(12.0, 2)).toBe('12');
  });

  it('computes per 100 g and decimal gram portions accurately', () => {
    const scaled = per100gToServing(
      { calories: 379, proteinG: 13.2, carbsG: 67.7, fatG: 6.5 },
      137.5,
    );
    expect(scaled.calories).toBe(521.13);
    expect(scaled.proteinG).toBe(18.15);
    expect(scaled.carbsG).toBe(93.09);
    expect(scaled.fatG).toBe(8.94);

    const portion = computePortionNutrition(samplePer100Food, { mode: 'grams', amount: 137.5 });
    expect(portion.grams).toBe(137.5);
    expect(portion.calories).toBe(521.13);
    expect(portion.portionLabel).toBe('137.5 g');
  });

  it('computes serving portions and handles foods with no known weight', () => {
    expect(foodHasKnownWeight(samplePer100Food)).toBe(true);
    expect(foodHasKnownWeight(noWeightFood)).toBe(false);

    // Asking for grams when no weight exists falls back to servings cleanly.
    const computed = computePortionNutrition(noWeightFood, { mode: 'grams', amount: 2.5 });
    expect(computed.grams).toBe(0);
    expect(computed.calories).toBe(300);
    expect(computed.fatG).toBe(11.25);
    expect(computed.portionLabel).toBe('2.5 × bowl');

    expect(defaultPortionChoice(noWeightFood, { mode: 'grams', amount: 200 })).toEqual({
      mode: 'servings',
      amount: 1,
    });
  });

  it('validates own-food input with 0 calories, comma decimals and plain errors', () => {
    const zeroCal = validateOwnFoodInput({
      name: 'Coke Zero',
      calories: '0',
      proteinG: '',
      carbsG: '',
      fatG: '',
      servingMode: 'serving',
      gramsEaten: '',
      servingGrams: '330',
    });
    expect(zeroCal.ok).toBe(true);
    if (zeroCal.ok) {
      expect(zeroCal.value.calories).toBe(0);
      expect(zeroCal.value.proteinG).toBe(0);
      expect(zeroCal.value.servingGrams).toBe(330);
    }

    const per100 = validateOwnFoodInput(
      {
        name: 'Greek yogurt',
        calories: '97,5',
        proteinG: '9,2',
        carbsG: '3,6',
        fatG: '5',
        servingMode: 'per_100g',
        gramsEaten: '137,5',
        servingGrams: '',
      },
      { requireGramsEaten: true },
    );
    expect(per100.ok).toBe(true);
    if (per100.ok) {
      expect(per100.value.calories).toBe(97.5);
      expect(per100.value.proteinG).toBe(9.2);
      expect(per100.value.gramsEaten).toBe(137.5);
    }

    expect(
      validateOwnFoodInput({
        name: ' ',
        calories: '100',
        proteinG: '',
        carbsG: '',
        fatG: '',
        servingMode: 'serving',
        gramsEaten: '',
        servingGrams: '',
      }).ok,
    ).toBe(false);

    expect(
      validateOwnFoodInput(
        {
          name: 'Oats',
          calories: '380',
          proteinG: '60',
          carbsG: '60',
          fatG: '10',
          servingMode: 'per_100g',
          gramsEaten: '50',
          servingGrams: '',
        },
        { requireGramsEaten: true },
      ),
    ).toEqual({
      ok: false,
      error: 'Per 100 g, protein, carbs and fat cannot add up to more than 100 g.',
    });

    expect(
      validateOwnFoodInput(
        {
          name: 'Oats',
          calories: '380',
          proteinG: '',
          carbsG: '',
          fatG: '',
          servingMode: 'per_100g',
          gramsEaten: '',
          servingGrams: '',
        },
        { requireGramsEaten: true },
      ),
    ).toEqual({ ok: false, error: 'Enter how many grams you ate.' });
  });

  it('builds exact meal items and sums decimals accurately', () => {
    const a = buildPortionMealItem(samplePer100Food, { mode: 'grams', amount: 50.5 });
    const b = buildPortionMealItem(noWeightFood, { mode: 'servings', amount: 1.5 });
    expect(a.uncertaintyPct).toBe(0);
    expect(b.uncertaintyPct).toBe(0);
    expect(isExactMeal([a, b])).toBe(true);

    const draft: MealDraft = recalcDraft({
      title: 'Breakfast',
      mealType: 'breakfast',
      items: [a, b],
      totalCalories: 0,
      totalProteinG: 0,
      totalCarbsG: 0,
      totalFatG: 0,
      uncertaintyPct: 25,
      reasoning: 'Entered by you.',
      aiProvider: 'local_heuristic',
      aiModel: 'user-custom',
    });

    expect(draft.totalCalories).toBe(sumItemField([a, b], 'calories'));
    expect(draft.totalProteinG).toBe(sumItemField([a, b], 'proteinG'));
    expect(draft.uncertaintyPct).toBe(0);

    const logged = draftToMeal(draft, { photoUris: [], dateKey: '2026-12-25' });
    expect(logged.totalCalories).toBe(draft.totalCalories);
    expect(logged.uncertaintyPct).toBe(0);
  });
});

describe('saved own foods and last amounts', () => {
  it('supports CRUD with decimals and 0 calories without mutating past meals', async () => {
    const { adapter } = makeMemoryAdapter();
    const created = await saveMyFood(
      {
        name: 'Whey Isolate',
        calories: 112.5,
        proteinG: 25.4,
        carbsG: 1.2,
        fatG: 0.5,
        servingMode: 'serving',
        servingGrams: 30,
      },
      adapter,
    );
    expect(created.calories).toBe(112.5);
    expect(created.proteinG).toBe(25.4);
    expect(created.source).toBe('user_custom');

    const pastMealItem = buildPortionMealItem(created, { mode: 'servings', amount: 1 });
    const zeroFood = await saveMyFood({ name: 'Black Coffee', calories: 0 }, adapter);
    expect(zeroFood.calories).toBe(0);

    const updated = await updateMyFood(
      created.id,
      { name: 'Whey Gold', calories: 120.5, proteinG: 24, carbsG: 3, fatG: 1, servingMode: 'per_100g' },
      adapter,
    );
    expect(updated?.name).toBe('Whey Gold');
    expect(updated?.servingGrams).toBe(100);
    expect(updated?.servingDesc).toBe('100 g');

    const found = searchMyFoods(await listMyFoods(adapter), 'gold');
    expect(found.map((f) => f.id)).toEqual([created.id]);

    const afterDelete = await deleteMyFood(created.id, adapter);
    expect(afterDelete.find((f) => f.id === created.id)).toBeUndefined();
    // Past meal snapshot stays untouched.
    expect(pastMealItem.name).toBe('Whey Isolate');
    expect(pastMealItem.calories).toBe(112.5);
  });

  it('recovers gracefully from corrupt storage', async () => {
    const { adapter, raw } = makeMemoryAdapter();
    raw.set(MY_FOODS_STORE_KEY, '{not-valid-json');
    expect(await listMyFoods(adapter)).toEqual([]);

    raw.set(
      MY_FOODS_STORE_KEY,
      JSON.stringify([
        { id: 'bad1', name: 'Wrong source', calories: 100, source: 'ai_estimate' },
        { id: 'bad2', name: 'Negative', calories: -5, source: 'user_custom' },
        { id: 'good1', name: 'Tofu', calories: 76.5, proteinG: 8, carbsG: 1.9, fatG: 4.8, servingGrams: 100, servingDesc: '100 g', source: 'user_custom' },
      ]),
    );
    const cleaned = await listMyFoods(adapter);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0].id).toBe('good1');

    raw.set(LAST_AMOUNTS_STORE_KEY, 'broken-json');
    expect(await listLastAmounts(adapter)).toEqual({});
  });

  it('remembers last used amount per food and clears everything', async () => {
    const { adapter } = makeMemoryAdapter();
    await recordLastAmount('food-a', { mode: 'grams', amount: 137.5 }, adapter, 10);
    await recordLastAmount('food-b', { mode: 'servings', amount: 1.5 }, adapter, 20);
    expect(await getLastAmount('food-a', adapter)).toEqual({ mode: 'grams', amount: 137.5 });
    expect(defaultPortionChoice(samplePer100Food, await getLastAmount('food-a', adapter))).toEqual({
      mode: 'grams',
      amount: 137.5,
    });

    await clearMyFoodsData(adapter);
    expect(await listMyFoods(adapter)).toEqual([]);
    expect(await listLastAmounts(adapter)).toEqual({});
  });
});

describe('exact override, rescale, share and AI correction protection', () => {
  const aiItem: MealItem = {
    id: 'dish-1',
    name: 'Chicken Rice',
    portionLabel: '1 plate',
    portionMultiplier: 1,
    grams: 300,
    calories: 600,
    proteinG: 28,
    carbsG: 70,
    fatG: 22,
    source: 'ai_estimate',
    sourceLabel: 'AI Estimate',
    confidence: 0.7,
    uncertaintyPct: 25,
  };

  it('overrides exact values with comma decimals and rescales from the new base', () => {
    const parsed = parseExactNutritionInput({
      calories: '450,5',
      proteinG: '35,2',
      carbsG: '40',
      fatG: '16,5',
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const overridden = applyExactNutrition(aiItem, parsed.value);
    expect(overridden.manualOverride).toBe(true);
    expect(overridden.source).toBe('user_custom');
    expect(overridden.uncertaintyPct).toBe(0);
    expect(overridden.calories).toBe(450.5);
    expect(overridden.proteinG).toBe(35.2);

    const doubled = rescaleMealItem(overridden, 2);
    expect(doubled.calories).toBe(901);
    expect(doubled.proteinG).toBe(70.4);
    expect(doubled.grams).toBe(600);

    const halfGrams = rescaleMealItem(overridden, 0.5, 150);
    expect(halfGrams.calories).toBe(225.25);
    expect(halfGrams.grams).toBe(150);
  });

  it('shares and unshares overridden items consistently with decimals', () => {
    const overridden = applyExactNutrition(aiItem, {
      calories: 501,
      proteinG: 30,
      carbsG: 50,
      fatG: 15,
    });
    const half = withShare(overridden, 0.5);
    expect(half.calories).toBe(250.5);
    expect(half.manualOverride).toBe(true);
    expect(half.whole?.calories).toBe(501);

    const third = withShare(half, 1 / 3);
    expect(third.calories).toBe(167);

    // Editing exact numbers while eating half keeps the whole dish consistent.
    const editedHalf = applyExactNutrition(half, {
      calories: 200.5,
      proteinG: 20,
      carbsG: 25,
      fatG: 5,
    });
    expect(editedHalf.whole?.calories).toBe(401);
    expect(withShare(editedHalf, 1).calories).toBe(401);

    const resized = rescaleWhole({ ...half, calories: 501 }, 2);
    expect(resized.whole?.calories).toBe(1002);
  });

  it('does not let AI correction silently overwrite or drop manually overridden dishes', () => {
    const locked = applyExactNutrition(aiItem, {
      calories: 480.5,
      proteinG: 40,
      carbsG: 45,
      fatG: 15,
    });
    const nextFromAi: MealItem[] = [
      { ...aiItem, id: 'ai-new-1', calories: 700, proteinG: 20, source: 'ai_estimate', uncertaintyPct: 25 },
      { ...aiItem, id: 'ai-new-2', name: 'Kopi O Kosong', calories: 10, proteinG: 0, carbsG: 2, fatG: 0 },
    ];
    const merged = preserveManualItems([locked], nextFromAi);
    const chicken = merged.find((i) => i.name === 'Chicken Rice');
    expect(chicken?.calories).toBe(480.5);
    expect(chicken?.proteinG).toBe(40);
    expect(chicken?.manualOverride).toBe(true);
    expect(merged.some((i) => i.name === 'Kopi O Kosong')).toBe(true);

    // Even if AI drops the manual item entirely, it stays.
    const keptWhenDropped = preserveManualItems([locked], [nextFromAi[1]]);
    expect(keptWhenDropped.some((i) => i.name === 'Chicken Rice' && i.calories === 480.5)).toBe(true);
  });
});

describe('track by hand setting and entry points', () => {
  it('defaults off, persists, and is wiped by clearAllSecureKeys', async () => {
    await clearAllSecureKeys();
    expect(await getTrackByHandEnabled()).toBe(false);

    await setTrackByHandEnabled(true);
    expect(await getTrackByHandEnabled()).toBe(true);

    await clearAllSecureKeys();
    expect(await getTrackByHandEnabled()).toBe(false);
  });

  it('chooses the right entry mode and tab ordering', () => {
    expect(defaultFoodEntryMode(false)).toBe('snap');
    expect(defaultFoodEntryMode(true)).toBe('search');
    expect(resolveFoodEntryMode(undefined, true)).toBe('search');
    expect(resolveFoodEntryMode('snap', true)).toBe('snap');

    expect(scanModeTabs(false).map((t) => t.label)).toEqual(['Photo', 'Type', 'By hand']);
    expect(scanModeTabs(true).map((t) => t.label)).toEqual(['By hand', 'Photo', 'Type']);
    expect(scanModeTabs(true)[0].id).toBe('search');
  });

  it('drops "snap" wording from Kaki and reminders when tracking by hand', () => {
    const emptyDay = {
      mealsCount: 0,
      caloriesEaten: 0,
      caloriesGoal: 2000,
      proteinG: 0,
      proteinGoalG: 120,
      fatG: 0,
      fatGoalG: 60,
      hasWorkout: false,
      hour: 8,
    };
    expect(describeDay(emptyDay, { byHand: true }).line.toLowerCase()).not.toContain('snap');
    expect(describeDay({ ...emptyDay, hasWorkout: true }, { byHand: true }).line.toLowerCase()).not.toContain('snap');
    expect(
      kakiNow({ journey: null, day: { ...emptyDay, hour: 23 }, just: null, byHand: true }).line.toLowerCase(),
    ).not.toContain('snap');
    expect(getMealNudgeMessage('breakfast', { byHand: true }).toLowerCase()).not.toContain('snap');
    expect(getMealNudgeMessage('lunch', { byHand: true }).toLowerCase()).not.toContain('snap');
    expect(getMealNudgeMessage('dinner', { byHand: true }).toLowerCase()).not.toContain('snap');
  });
});

it('names a meal from its foods', () => {
  const foods = ['Kaya toast', 'Kopi', 'Eggs'].map((name) => ({ name }));
  expect(mealTitleFor(foods.slice(0, 1))).toBe('Kaya toast');
  expect(mealTitleFor(foods.slice(0, 2))).toBe('Kaya toast and kopi');
  expect(mealTitleFor(foods)).toBe('Kaya toast + 2 more');
});
