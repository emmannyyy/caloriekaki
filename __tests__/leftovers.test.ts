/// <reference types="jest" />
import { analyzeLeftovers } from '../src/ai/analyzer';
import { applyLeftovers, canHaveLeftovers, leftoversEffect, readLeftovers, withLeftovers } from '../src/ai/leftovers';
import { shareOf, withShare } from '../src/services/sharing';
import type { MealItem } from '../src/types';

const item = (id: string, grams: number, calories: number, extra: Partial<MealItem> = {}): MealItem =>
  ({ id, name: id, grams, calories, proteinG: 10, carbsG: 20, fatG: 5, portionLabel: '1 plate', portionMultiplier: 1, source: 'ai_estimate', sourceLabel: 'AI', confidence: 0.9, uncertaintyPct: 20, ...extra }) as MealItem;
const meal = [item('rice', 250, 380), item('chicken', 200, 550)];
const total = (items: MealItem[]) => items.reduce((sum, one) => sum + one.calories, 0);

describe('taking leftovers off a meal', () => {
  it('takes off what was left, dish by dish', () => {
    const after = applyLeftovers(meal, { rice: 0.25, chicken: 0 });
    expect(after.map((one) => one.calories)).toEqual([285, 550]);
    expect(after[0].grams).toBe(188);
    expect(leftoversEffect(meal, { rice: 0.25, chicken: 0 })).toEqual({ before: 930, after: 835 });
  });

  it('never goes above what was logged or below nothing, whatever the number', () => {
    for (const left of [-5, -0.1, 0, 0.3, 1, 1.4, 250, NaN, Infinity]) {
      for (const one of meal) {
        const { calories, grams, proteinG } = withLeftovers(one, left);
        expect(calories).toBeGreaterThanOrEqual(0);
        expect(calories).toBeLessThanOrEqual(one.calories);
        expect(grams).toBeGreaterThanOrEqual(0);
        expect(grams).toBeLessThanOrEqual(one.grams);
        expect(proteinG).toBeLessThanOrEqual(one.proteinG);
      }
    }
  });

  it('does not take the same leftovers off twice', () => {
    const once = applyLeftovers(meal, { rice: 0.5, chicken: 0.5 });
    expect(applyLeftovers(once, { rice: 0.5, chicken: 0.5 })).toEqual(once);
    // They finished it later.
    expect(total(applyLeftovers(once, { rice: 0, chicken: 0 }))).toBe(930);
  });

  it('comes off their part of a shared meal', () => {
    const shared = meal.map((one) => withShare(one, 0.5));
    const after = applyLeftovers(shared, { rice: 0.5, chicken: 0 });
    expect(after.map(shareOf)).toEqual([0.25, 0.5]);
    expect(leftoversEffect(after, { rice: 0.5, chicken: 0 }).before).toBe(465);
  });

  it('shrinks "less rice" with the meal, so the total stays between nothing and what was logged', () => {
    const tweaked = [...meal, item('mod', 0, -100, { matchedFoodId: 'sg-mod-less-rice' })];
    expect(canHaveLeftovers(tweaked[2])).toBe(false);
    expect(total(applyLeftovers(tweaked, { rice: 0.5, chicken: 0.5 }))).toBe(415);
    expect(total(applyLeftovers(tweaked, { rice: 1, chicken: 1 }))).toBeCloseTo(0);
  });

  it('leaves out dishes they had none of', () => {
    expect(canHaveLeftovers(withShare(meal[0], 0))).toBe(false);
    expect(canHaveLeftovers(withLeftovers(meal[0], 1))).toBe(true);
  });
});

describe('reading the answer', () => {
  it('keeps percentages between 0 and 100, and counts a skipped dish as eaten', () => {
    expect(readLeftovers({ sameMeal: true, items: [{ n: 1, leftPercent: 180 }] }, meal)).toEqual({ rice: 1, chicken: 0 });
    expect(readLeftovers({ sameMeal: true, items: [{ n: 2, leftPercent: -20 }, { n: 9, leftPercent: 50 }] }, meal)).toEqual({ rice: 0, chicken: 0 });
  });

  it('says when the photo is of something else', () => {
    expect(readLeftovers({ sameMeal: false, items: [] }, meal)).toBeNull();
  });

  it('does not guess from an answer it can’t read', () => {
    for (const bad of [null, {}, 'no', { sameMeal: true }, { sameMeal: true, items: [] }, { sameMeal: true, items: [null, { n: 1, leftPercent: 'lots' }] }]) {
      expect(() => readLeftovers(bad, meal)).toThrow();
    }
  });
});

describe('asking', () => {
  const uri = 'data:image/jpeg;base64,AAAA';
  const ask = (...replies: string[]) => {
    const sent: any[] = [];
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: replies.shift() } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const answer = analyzeLeftovers({ items: meal, mealPhotoUris: [uri], leftoversUri: 'data:image/jpeg;base64,BBBB' }, { mode: 'openrouter_paid', proxyUrl: 'https://x.test/ai/analyze', authToken: 't', fastVisionMode: true, fetchImpl } as any);
    return { answer, sent };
  };

  it('sends the meal first and the leftovers last', async () => {
    const { answer, sent } = ask('{"sameMeal":true,"items":[{"n":1,"leftPercent":20},{"n":2,"leftPercent":0}]}');
    expect(await answer).toEqual({ rice: 0.2, chicken: 0 });
    const body = JSON.stringify(sent[0]);
    expect(body.indexOf('AAAA')).toBeLessThan(body.indexOf('BBBB'));
    expect(body).toContain('leftPercent');
  });

  it('asks once more when the answer is garbled, then gives up', async () => {
    const good = ask('nope', '{"sameMeal":false,"items":[]}');
    expect(await good.answer).toBeNull();
    const bad = ask('nope', 'nope');
    await expect(bad.answer).rejects.toThrow(/garbled/);
    expect(bad.sent).toHaveLength(2);
  });
});
