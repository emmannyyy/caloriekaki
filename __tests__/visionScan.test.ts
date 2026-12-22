import { describe, expect, it } from '@jest/globals';
import { fuseVisionItems, readVisionItems, swapIdentity, type VisionItem } from '../src/ai/visionScan';
import { describeDay, suggestWhatFits, type DayState } from '../src/services/dayCoach';
import { searchSgFoodDb } from '../src/services/foodSearch';
import { resolveMealPhoto } from '../src/services/mealPhotos';
import { analyzeMealStream } from '../src/ai/analyzer';

const tools = { searchSgFoodDb: async (query: string, limit?: number) => searchSgFoodDb(query, limit) };
const item = (over: Partial<VisionItem>): VisionItem => ({
  name: 'Caesar salad', search: [], kind: 'component', grams: 120, portion: 1, kcal100: 150,
  protein100: 7, carbs100: 6, fat100: 11, confidence: 0.9, maybe: [], ...over,
});

describe('photo fusion', () => {
  it('scales a component by its grams, not by a database serving', async () => {
    const [small] = await fuseVisionItems([item({ grams: 100 })], tools);
    const [large] = await fuseVisionItems([item({ grams: 200 })], tools);
    expect(small.matchedFoodId).toBeDefined();
    expect(large.calories / small.calories).toBeCloseTo(2, 1);
  });

  it('keeps a normal hawker plate close to the HPB plate', async () => {
    const [meal] = await fuseVisionItems(
      [item({ name: 'Hainanese chicken rice', search: ['Steamed chicken rice'], kind: 'dish', grams: 400, kcal100: 155 })],
      tools,
    );
    expect(meal.source).toBe('hpb_sg_foodid');
    expect(meal.calories).toBeGreaterThan(450);
    expect(meal.calories).toBeLessThan(570);
  });

  it('never gives a typed side dish the weight of a whole plate', async () => {
    const plate = { id: 'p', name: 'Cai fan meat dish', aliases: [], category: 'rice', servingDesc: '1 plate', servingGrams: 716, calories: 931, proteinG: 59, carbsG: 100, fatG: 30, source: 'hpb_sg_foodid' as const };
    const search = { searchSgFoodDb: async () => [plate] };
    const typed = (over: Partial<VisionItem>) => fuseVisionItems([item({ name: 'Cai fan meat dish', kcal100: 200, ...over })], search, undefined, true);
    expect((await typed({ kind: 'component', grams: 90 }))[0].grams).toBe(90);
    expect((await typed({ kind: 'component', grams: 90 }))[0].calories).toBeLessThan(200);
    // A whole plate that really is a plate still uses the measured serving.
    expect((await typed({ kind: 'dish', grams: 600 }))[0].calories).toBe(931);
    // When the two disagree a lot, it lands in between.
    const [between] = await typed({ kind: 'dish', grams: 380 });
    expect(between.grams).toBeGreaterThan(450);
    expect(between.grams).toBeLessThan(600);
  });

  it('trusts an exact dish name over a high energy guess', async () => {
    const [popiah] = await fuseVisionItems([item({ name: 'Popiah', search: ['Fresh spring roll'], kind: 'dish', grams: 200, kcal100: 200 })], tools);
    expect(popiah.matchedFoodId).toBe(searchSgFoodDb('Popiah', 1)[0].id);
    expect(popiah.calories).toBeLessThan(300);
  });

  it('never matches cooked food to a raw or uncooked entry', async () => {
    const [rice] = await fuseVisionItems([item({ name: 'Brown rice', kcal100: 120, grams: 150 })], tools);
    expect(rice.calories).toBeLessThan(260);
  });

  it('labels an unmatched food as an estimate with a wider range', async () => {
    const [unknown] = await fuseVisionItems([item({ name: 'Zorblax fritter', kcal100: 250 })], tools);
    expect(unknown.source).toBe('ai_estimate');
    expect(unknown.matchedFoodId).toBeUndefined();
    expect(unknown.uncertaintyPct).toBeGreaterThanOrEqual(35);
  });

  it('offers only alternatives that change the calories, and swapping is reversible', async () => {
    const [kopi] = await fuseVisionItems(
      [item({ name: 'Kopi', kind: 'drink', grams: 250, kcal100: 75, maybe: ['Kopi O kosong', 'Zorblax'] })],
      tools,
    );
    expect(kopi.alternatives).toEqual(['Kopi O kosong']);
    const kosong = await swapIdentity(kopi, 'Kopi O kosong', tools);
    expect(kosong!.calories).toBeLessThan(kopi.calories / 2);
    expect(kosong!.alternatives).toContain('Kopi');
  });

  it('drops malformed items and rejects a different JSON shape', () => {
    expect(readVisionItems({ items: [{ name: 'Egg', grams: 'about 50', kcal100: 140 }, { name: 'Rice', grams: 100, kcal100: '130 kcal' }] })).toHaveLength(1);
    expect(readVisionItems({ items: [{ name: 'Egg', calories: 70 }] })).toBeNull();
    expect(readVisionItems({ items: [] })).toEqual([]);
  });
});

describe('photo scan errors', () => {
  const scan = (content: string) =>
    analyzeMealStream(
      { imagesBase64: [{ base64: 'QUJD', mimeType: 'image/jpeg' }] },
      {
        mode: 'openrouter_paid', proxyUrl: 'https://example.test/ai/analyze', authToken: 't', fastVisionMode: true,
        fetchImpl: async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { 'content-type': 'application/json' } }),
      },
      tools,
      () => undefined,
    );

  it('says so when there is no food in the photo', async () => {
    await expect(scan('{"title":"","scale":"","items":[]}')).rejects.toThrow(/couldn't find any food/i);
  });
  const prata = (tail: string) =>
    `{"title":"Prata","scale":"plate","items":[{"name":"Plain prata","grams":80,"kcal100":310,"confidence":0.9,"maybe":[]},{"name":"Chicken curry","grams":250,"kcal100":140,"confidence":0.9,${tail}}]}`;
  it('repairs a dropped key instead of losing the item', async () => {
    const draft = await scan(prata('["mutton curry"]'));
    expect(draft.items.map((entry) => entry.name)).toEqual(['Plain prata', 'Chicken curry']);
  });
  it('fails loudly rather than under-counting when an item cannot be read', async () => {
    await expect(scan(prata('oops'))).rejects.toThrow(/try again/i);
  });
  it('asks for a retry when the reply is garbled', async () => {
    await expect(scan('sorry')).rejects.toThrow();
  });
});

describe('what Kaki says', () => {
  const day = (over: Partial<DayState>): DayState => ({
    mealsCount: 2, caloriesEaten: 1000, caloriesGoal: 2000, proteinG: 60, proteinGoalG: 120, fatG: 30, fatGoalG: 65,
    hasWorkout: false, hour: 14, ...over,
  });

  it('does not claim protein is on track when it is not', () => {
    const { line } = describeDay(day({ caloriesEaten: 1952, proteinG: 64, proteinGoalG: 140, fatG: 86 }));
    expect(line).not.toMatch(/on track|pacing well/i);
    expect(line).toContain('76g');
  });
  it('is kind about going over, even after a workout', () => {
    expect(describeDay(day({ caloriesEaten: 2500, hasWorkout: true })).line).toMatch(/500 kcal over/);
  });
  it('does not nudge about meals on past days', () => {
    expect(describeDay(day({ mealsCount: 0, caloriesEaten: 0, hour: undefined })).line).toBe('Nothing logged on this day.');
  });
  it('suggests only foods that fit, and nothing when the day is full', () => {
    const ideas = suggestWhatFits(day({ caloriesEaten: 1500, hour: 19 }), '2026-12-22');
    expect(ideas).toHaveLength(3);
    for (const idea of ideas) expect(idea.leftAfter).toBeGreaterThanOrEqual(0);
    expect(suggestWhatFits(day({ caloriesEaten: 1980 }), '2026-12-22')).toEqual([]);
  });
});

describe('meal photo paths', () => {
  it('follows the app folder after an update', () => {
    expect(resolveMealPhoto('file:///old/Documents/meal_photos/m1.jpg', 'file:///new/Documents/')).toBe('file:///new/Documents/meal_photos/m1.jpg');
    expect(resolveMealPhoto('file:///cache/x.jpg', 'file:///new/Documents/')).toBe('file:///cache/x.jpg');
  });
});
