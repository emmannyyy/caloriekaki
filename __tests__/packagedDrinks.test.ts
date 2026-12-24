import { describe, expect, it, jest } from '@jest/globals';
import { analyzeMealStream } from '../src/ai/analyzer';
import { sendCoachMessage } from '../src/ai/coachChat';
import { fuseVisionItems, matchTypedMeal, swapIdentity, type VisionItem } from '../src/ai/visionScan';
import { PACKAGED_DRINKS, SG_DRINK_ITEMS } from '../src/data/sgDrinks';
import { lookupChainMenu, searchSgFoodDb, searchSgFoodDbExhaustive } from '../src/services/foodSearch';
import { findPackagedDrink } from '../src/services/packagedDrinks';

const tools = {
  searchSgFoodDb: async (query: string, limit?: number) => searchSgFoodDb(query, limit),
  lookupChainMenu: async (chain: string, query: string) => lookupChainMenu(chain, query),
};
const LESS_SUGAR = 'Coca-Cola Original Taste Less Sugar';

/** What the model sent back for the tester's bottle, including its generic search wording. */
const scanned = (over: Partial<VisionItem> = {}): VisionItem => ({
  name: LESS_SUGAR, search: ['Cola drink (less sugar)', 'Cola drink'], kind: 'drink', grams: 500, portion: 1.5625,
  kcal100: 31, protein100: 0, carbs100: 7.7, fat100: 0, confidence: 0.95, maybe: [], ...over,
});
const scan = (input: Parameters<typeof analyzeMealStream>[0], item: VisionItem) =>
  analyzeMealStream(
    input,
    {
      mode: 'openrouter_paid', proxyUrl: 'https://example.test/ai/analyze', authToken: 't', fastVisionMode: true,
      fetchImpl: async () => new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify({ title: 'Coke', scale: 'hand', items: [item] }) } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    },
    tools,
    () => undefined,
  );

describe('a 500 ml Coke Less Sugar is 95 kcal however it is logged', () => {
  const expectLabel = (item: { calories: number; carbsG: number; grams: number }) => {
    expect(item.calories).toBeGreaterThanOrEqual(94);
    expect(item.calories).toBeLessThanOrEqual(96);
    expect(item.carbsG).toBeCloseTo(23, 0);
    expect(item.grams).toBe(500);
  };

  it('from a photo', async () => {
    const draft = await scan({ imagesBase64: [{ base64: 'QUJD', mimeType: 'image/jpeg' }] }, scanned());
    expectLabel(draft.items[0]);
    expect(draft.items[0].portionLabel).toBe('1 bottle (500 ml)');
  });
  it('from a description the model reads', async () => {
    const draft = await scan({ text: 'the coke bottle from lunch', notes: 'less sugar one, 500ml' }, scanned());
    expect(draft.reasoning).toBe('Based on normal Singapore servings.');
    expectLabel(draft.items[0]);
  });
  it('typed, without asking the model', async () => {
    const items = await matchTypedMeal(`${LESS_SUGAR} 500ml`, tools);
    expectLabel(items![0]);
  });
  it('typed offline', async () => {
    const draft = await analyzeMealStream({ text: 'coke less sugar 500ml' }, { mode: 'local_heuristic' }, tools, () => undefined);
    expectLabel(draft.items[0]);
  });
  it('through Coach, offline and by its food lookup', async () => {
    const logMeal = jest.fn(async (meal: unknown) => meal);
    await sendCoachMessage({ mode: 'local_fallback', text: 'log 500ml bottle of coke less sugar', toolDeps: { ...tools, logMeal } as never });
    expectLabel((logMeal.mock.calls[0][0] as { items: Array<{ calories: number; carbsG: number; grams: number }> }).items[0]);
  });
  it('from food search', () => {
    for (const query of [`${LESS_SUGAR} 500ml`, 'coke less sugar 500 ml', '500ml bottle of Coca Cola (less sugar)']) {
      const [top] = searchSgFoodDb(query, 5);
      expect([top.name, top.servingGrams, top.calories]).toEqual([LESS_SUGAR, 500, 95]);
      expect(searchSgFoodDbExhaustive(query, 5)).toEqual(searchSgFoodDb(query, 5));
    }
  });
});

describe('pack sizes', () => {
  it.each([
    ['coke less sugar', 320, 60.8],
    ['can of coke less sugar', 320, 60.8],
    ['bottle of coke less sugar', 500, 95],
    ['330ml coke less sugar', 330, 62.7],
    ['1.5L coke less sugar', 1500, 285],
    ['half a 500ml bottle of coke less sugar', 250, 47.5],
    ['half a can of coke less sugar', 160, 30.4],
    ['2 cans of coke less sugar', 640, 121.6],
    ['coke less sugar 2 x 320ml', 640, 121.6],
    ['2 x 1.5L coke less sugar', 3000, 570],
    ['3 100plus', 975, 195],
  ])('%s', (text, ml, kcal) => {
    const match = findPackagedDrink(text)!;
    expect(match.ml).toBe(ml);
    expect(match.item.calories).toBeCloseTo(kcal, 1);
  });

  it('follows the weight the model measured', async () => {
    const [half] = await fuseVisionItems([scanned({ grams: 250, portion: 0.5 })], tools);
    expect(half.calories).toBe(48);
  });
});

describe('brand against generic', () => {
  it.each(['cola drink', 'cola', 'cola drink less sugar', 'root beer', 'iced lemon tea', 'jasmine green tea', 'milk tea', 'iced milo', 'yakult green tea', 'isotonic drink', 'chocolate milk', 'root beer float'])(
    '"%s" is not turned into a brand', async (query) => {
      expect(findPackagedDrink(query)).toBeNull();
      expect(searchSgFoodDb(query, 1)[0].id).not.toMatch(/^drink_/);
      const draft = await analyzeMealStream({ text: query }, { mode: 'local_heuristic' }, tools, () => undefined);
      expect(draft.items[0].matchedFoodId).not.toMatch(/^drink_/);
    },
  );
  it('keeps an unbranded cola on the HPB row', async () => {
    const [cola] = await fuseVisionItems([scanned({ name: 'Cola drink (less sugar)', grams: 320, portion: 1 })], tools);
    expect(cola.matchedFoodId).toBe('hpb_D06020008');
    expect(cola.calories).toBe(99);
  });
  it('never swaps sugar levels or guesses a flavour', () => {
    expect(findPackagedDrink('coke zero')!.item.calories).toBe(0);
    expect(findPackagedDrink('diet coke')!.item.name).toBe('Coca-Cola Light');
    expect(findPackagedDrink('coke')!.item.name).toBe('Coca-Cola Classic');
    expect(findPackagedDrink('sprite less sugar')!.item.name).toBe('Sprite');
    for (const text of ['pokka jasmine green tea', 'pokka ice lemon tea less sugar', 'coca cola cherry', 'coke float', 'large coke', 'coke and coke zero']) {
      expect(findPackagedDrink(text)).toBeNull();
    }
    expect(searchSgFoodDb('pokka jasmine green tea', 1)[0].calories).toBeGreaterThan(0);
    expect(searchSgFoodDb('pepsi', 1)[0].calories).toBeGreaterThan(0);
  });
  it('keeps a label the model read over a different generic row', async () => {
    const pepsi = scanned({ name: 'Pepsi', kcal100: 20, carbs100: 4.9, grams: 320, portion: 1 });
    expect((await fuseVisionItems([pepsi], tools))[0]).toMatchObject({ source: 'ai_estimate', calories: 64 });
    const zero = scanned({ name: 'Mirinda Zero Sugar', search: ['Flavoured soda (any flavour)'], kcal100: 0, carbs100: 0, grams: 320, portion: 1 });
    expect((await fuseVisionItems([zero], tools))[0].calories).toBe(0);
    // A generic row that says nearly the same is still welcome.
    const close = scanned({ name: 'Pepsi', kcal100: 40, grams: 320, portion: 1 });
    expect((await fuseVisionItems([close], tools))[0].matchedFoodId).toBe('hpb_D06020007');
  });
  it('re-prices a corrected drink at the same size', async () => {
    const [classic] = await fuseVisionItems([scanned({ name: 'Coca-Cola Classic' })], tools);
    expect(classic.calories).toBe(210);
    expect((await swapIdentity(classic, LESS_SUGAR, tools))!.calories).toBe(95);
  });
  it('leaves restaurant cups alone', async () => {
    expect(lookupChainMenu("McDonald's", 'coke zero')[0].id).toBe('chain_mcd_coke_zero_m');
    expect(searchSgFoodDb('mcdonalds coke zero', 1)[0].id).toBe('chain_mcd_coke_zero_m');
    expect(lookupChainMenu('A&W', 'root beer float')).toEqual([]);
    const draft = await analyzeMealStream({ text: 'McSpicy meal with coke zero' }, { mode: 'local_heuristic' }, tools, () => undefined);
    expect(draft.items.map((item) => item.matchedFoodId)).toContain('chain_mcd_coke_zero_m');
  });
  it('reads names that contain numbers or "&" whole', async () => {
    for (const [text, id] of [['A&W root beer', 'drink_aw_root_beer'], ['F&N orange', 'drink_fn_orange'], ['100plus', 'drink_100plus'], ['7up', 'hpb_D06020001']]) {
      const draft = await analyzeMealStream({ text }, { mode: 'local_heuristic' }, tools, () => undefined);
      expect(draft.items.map((item) => [item.matchedFoodId, item.portionMultiplier])).toEqual([[id, 1]]);
    }
  });
});

describe('the drink labels', () => {
  it.each(SG_DRINK_ITEMS.map((item) => [item.name, item] as const))('%s', (name, item) => {
    expect(item.sourceUrl).toMatch(/^https:\/\/(www\.fairprice\.com\.sg\/product\/|www\.coca-cola\.com\/sg\/|100plus\.com\.sg\/|www\.redbull\.com\/sg-en\/)\S+$/);
    // Pu Erh's energy is almost all added fibre, 6.9 g per 300 ml.
    const fibreKcal = item.id === 'drink_ath_pu_erh' ? 23 : 0;
    const macros = item.proteinG * 4 + item.carbsG * 4 + item.fatG * 9 + fibreKcal;
    // Rounding and the sweeteners' own few calories account for the slack.
    expect(Math.abs(macros - item.calories)).toBeLessThanOrEqual(Math.max(12, item.calories * 0.1));
    expect(item.sugarG ?? 0).toBeLessThanOrEqual(item.carbsG);
    if (/zero|no sugar|no calorie|sugarfree|light/i.test(name) && !/milk/i.test(name)) expect(item.calories / item.servingGrams).toBeLessThan(0.05);
    // The bundled index is generated; a mismatch means the build script needs a run.
    expect(searchSgFoodDb(name, 1)[0]).toEqual(item);
  });
  it('gives every name and alias to exactly one drink', () => {
    expect(new Set(SG_DRINK_ITEMS.map((item) => item.id)).size).toBe(PACKAGED_DRINKS.length);
    for (const item of SG_DRINK_ITEMS) {
      for (const label of [item.name, ...item.aliases]) expect([label, findPackagedDrink(label)?.item.id]).toEqual([label, item.id]);
    }
  });
});
