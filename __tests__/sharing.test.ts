import { describe, expect, it } from '@jest/globals';
import { applyMealChanges } from '../src/services/mealEdits';
import { getSgFoodStats, lookupChainMenu, searchSgFoodDb } from '../src/services/foodSearch';
import { commonShare, rescaleWhole, shareOf, withShare } from '../src/services/sharing';
import type { MealItem, MealLog } from '../src/types';

const fish: MealItem = {
  id: 'f', name: 'Steamed fish', portionLabel: '1 plate', portionMultiplier: 1, grams: 601, calories: 1001, proteinG: 90.5, carbsG: 7.3, fatG: 40.1,
  source: 'hpb_sg_foodid', sourceLabel: 'HPB', confidence: 0.9, uncertaintyPct: 26,
};

describe('splitting a meal', () => {
  it('counts only this person’s share', () => {
    const mine = withShare(fish, 0.25);
    expect(mine).toMatchObject({ grams: 150, calories: 250, share: 0.25 });
    expect(mine.whole?.calories).toBe(1001);
  });
  it('can be changed many times without drifting, and fully undone', () => {
    let item = fish;
    for (const share of [1 / 3, 0.05, 0, 0.7, 1 / 7]) item = withShare(item, share);
    expect(withShare(item, 1)).toEqual(fish);
  });
  it('treats 0% as not eaten but keeps the dish recoverable', () => {
    const none = withShare(fish, 0);
    expect(none.calories).toBe(0);
    expect(shareOf(none)).toBe(0);
    expect(withShare(none, 1).calories).toBe(1001);
  });
  it('knows when dishes were split differently', () => {
    expect(commonShare([withShare(fish, 0.25), withShare(fish, 0.25)])).toBe(0.25);
    expect(commonShare([withShare(fish, 0.25), fish])).toBeNull();
  });
  it('keeps the whole dish in step when a share is resized', () => {
    const mine = withShare(fish, 0.5);
    const resized = rescaleWhole({ ...mine, calories: mine.calories * 2 }, 2);
    expect(resized.whole?.calories).toBe(2002);
  });
  it('splits a tweak that takes calories away', () => {
    expect(withShare({ ...fish, calories: -120 }, 0.5).calories).toBe(-60);
  });
});

describe('regional dishes', () => {
  it('finds dishes by what people call them', () => {
    const top = (query: string) => searchSgFoodDb(query, 1)[0]?.name;
    expect(top('har cheong gai')).toBe('Prawn paste chicken');
    expect(top('orh luak')).toBe('Oyster omelette');
    expect(top('tau huay')).toBe('Tau huey');
    expect(top('khao soi')).toBe('Khao soi');
    expect(top('sinigang')).toBe('Pork sinigang');
    expect(top('bun bo hue')).toBe('Bun bo hue');
  });
  it('still prefers the published dish', () => {
    expect(searchSgFoodDb('laksa', 1)[0].source).toBe('hpb_sg_foodid');
    expect(searchSgFoodDb('mee goreng', 1)[0].source).toBe('hpb_sg_foodid');
    expect(lookupChainMenu('KFC', 'zinger').every((food) => food.source === 'sg_chain')).toBe(true);
  });
  it('marks every calculated dish as an estimate with consistent macros', () => {
    const stats = getSgFoodStats();
    expect(stats.regionalCount).toBeGreaterThan(120);
    for (const dish of searchSgFoodDb('noodles', 100).filter((food) => food.source === 'recipe_estimate')) {
      const fromMacros = dish.proteinG * 4 + dish.carbsG * 4 + dish.fatG * 9;
      expect(Math.abs(fromMacros - dish.calories) / dish.calories).toBeLessThan(0.15);
    }
  });
});

it('Coach edits to a shared item do not leave a stale split behind', () => {
  const meal = { id: 'm', title: 'Dinner', items: [withShare(fish, 0.25)] } as unknown as MealLog;
  const next = applyMealChanges(meal, { items: [{ name: 'Steamed fish', grams: 300, calories: 500 }] });
  expect(next.items[0].whole).toBeUndefined();
  expect(next.totalCalories).toBe(500);
});
