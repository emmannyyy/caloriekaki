import { lookupBarcode } from '../src/services/barcode';
import { applyMealChanges } from '../src/services/mealEdits';
import { amountUnit, buildPortionMealItem, defaultPortionChoice, itemUnit, rescaleMealItem } from '../src/services/portionMath';
import { withShare } from '../src/services/sharing';
import type { MealLog, SgFoodItem } from '../src/types';

const oat: SgFoodItem = {
  id: 'off_1', name: 'Oat milk', aliases: [], category: 'Drinks', servingDesc: '200 ml', servingGrams: 200,
  calories: 130, proteinG: 1, carbsG: 8, fatG: 9, source: 'open_food_facts',
};
const glass = () => buildPortionMealItem(oat, { mode: 'servings', amount: 1 }, { exact: true });

const product = (fields: object) => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ status: 1, product: { product_name: 'X', nutriments: { 'energy-kcal_100g': 65 }, ...fields } }),
  })) as unknown as typeof fetch;
  return lookupBarcode('8997240600393');
};

describe('drinks in ml', () => {
  it.each([
    ['200 ml', 200, 'ml'],
    ['1 portion (200 ml)', 200, 'ml'],
    ['1 can (355 mL)', 355, 'ml'],
    ['2 × 200 ml', 400, 'ml'],
    ['30 g', 30, 'g'],
    ['1 plate (420 g)', 420, 'g'],
    ['30 g with 200 ml milk', 230, 'g'],
    ['Adjusted portion', 200, 'g'],
    ['', 0, 'g'],
  ])('%s at %d is %s', (label, amount, unit) => expect(amountUnit(label, amount)).toBe(unit));

  it('stays in ml, with the right calories, after typing an exact amount', () => {
    const typed = rescaleMealItem(glass(), 234 / 200, 234);
    expect(typed).toMatchObject({ grams: 234, calories: 152, portionLabel: '234 ml' });
    expect(itemUnit(typed)).toBe('ml');
    expect(itemUnit(rescaleMealItem(typed, 1, 202))).toBe('ml');
    expect(rescaleMealItem(glass(), 1.01, 202).portionLabel).toBe('202 ml');
  });

  it('stays in ml when shared, then resized', () => {
    const half = withShare(glass(), 0.5);
    expect(itemUnit(half)).toBe('ml');
    const more = rescaleMealItem(half, 1.5, 150);
    expect(more.whole?.grams).toBe(300);
    expect(itemUnit(more)).toBe('ml');
  });

  it('keeps ml when Coach changes the amount', () => {
    const meal = { id: 'm', title: 'Oat', items: [glass()] } as unknown as MealLog;
    const next = applyMealChanges(meal, { items: [{ name: 'Oat milk', grams: 100, calories: 65 }] } as never);
    expect(next.items[0].portionLabel).toBe('100 ml');
  });

  it('labels a typed ml portion and leaves food in grams', () => {
    expect(buildPortionMealItem(oat, { mode: 'grams', amount: 150 }).portionLabel).toBe('150 ml');
    expect(buildPortionMealItem({ ...oat, servingDesc: '200 g' }, { mode: 'grams', amount: 150 }).portionLabel).toBe('150 g');
    expect(rescaleMealItem({ ...glass(), portionLabel: '200 g' }, 1.5, 300).portionLabel).toBe('Adjusted portion');
  });

  it('uses ml for a pack sold by volume with no serving size', async () => {
    const drink = await product({ quantity: '1 L' });
    expect(drink?.servingDesc).toBe('100 ml');
    expect(defaultPortionChoice(drink!)).toEqual({ mode: 'grams', amount: 100 });
    expect((await product({ quantity: '6 x 250ml' }))?.servingDesc).toBe('100 ml');
    expect((await product({ quantity: '500 g' }))?.servingDesc).toBe('100 g');
    expect((await product({}))?.servingDesc).toBe('100 g');
  });
});

it('scaling from the amount before typing leaves no rounding from half-typed numbers', () => {
  const start = glass();
  // What saving each keystroke would give if every step built on the last one.
  const chained = [2, 23, 234].reduce((item, g) => rescaleMealItem(item, g / item.grams, g), start);
  expect(chained.calories).not.toBe(152);
  expect([2, 23, 234].map((g) => rescaleMealItem(start, g / 200, g)).at(-1)?.calories).toBe(152);
  expect(rescaleMealItem(start, 1, 200)).toEqual(start);
});
