import { describe, expect, it, jest } from '@jest/globals';
import { claimsUnmadeChange, isQuestionOnly, sendCoachMessage, type CoachToolDependencies } from '../src/ai/coachChat';
import { createEmptyCoachMemory } from '../src/services/coachMemory';
import { applyMealChanges } from '../src/services/mealEdits';
import type { MealLog } from '../src/types';

const meal: MealLog = {
  id: 'm1', loggedAt: '2026-12-22T03:00:00.000Z', dateKey: '2026-12-22', mealType: 'lunch', title: 'Cheese fries and waffle',
  items: [
    { id: 'a', name: 'Cheese fries', portionLabel: '1 serving', portionMultiplier: 1, grams: 200, calories: 600, proteinG: 10, carbsG: 60, fatG: 35, source: 'ai_estimate', sourceLabel: 'AI', confidence: 0.8, uncertaintyPct: 30 },
    { id: 'b', name: 'Waffle', portionLabel: '1 piece', portionMultiplier: 1, grams: 120, calories: 433, proteinG: 8, carbsG: 50, fatG: 22, source: 'ai_estimate', sourceLabel: 'AI', confidence: 0.8, uncertaintyPct: 30 },
  ],
  totalCalories: 1033, totalProteinG: 18, totalCarbsG: 110, totalFatG: 57, uncertaintyPct: 30, aiProvider: 'gemini_byok', aiModel: 'x',
};

type Turn = { say?: string; call?: [string, Record<string, unknown>] };
function chat(text: string, turns: Turn[], toolDeps: CoachToolDependencies) {
  const seen: string[] = [];
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    seen.push(String(init?.body));
    const turn = turns.shift() ?? { say: 'ok' };
    const message = turn.call
      ? { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: turn.call[0], arguments: JSON.stringify(turn.call[1]) } }] }
      : { role: 'assistant', content: turn.say };
    return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return sendCoachMessage({
    text, mode: 'openrouter_byok', openRouterByokKey: 'k', fetchImpl, toolDeps, memory: createEmptyCoachMemory(), now: '2026-12-22T11:20:00+08:00',
  }).then((result) => ({ ...result, seen }));
}

describe('Kaki only logs what was eaten', () => {
  it('tells questions apart from logs', () => {
    for (const q of ['how many calories in cheese fries?', 'is waffle ice cream unhealthy', 'What should I eat for dinner?']) expect(isQuestionOnly(q)).toBe(true);
    for (const l of ['I had cheese fries', 'log chicken rice', 'ate 2 prata, how many calories?', 'yes', '']) expect(isQuestionOnly(l)).toBe(false);
  });
  it('blocks the model from logging a question', async () => {
    const logMeal = jest.fn(async () => meal);
    await chat('how many calories in cheese fries?', [
      { call: ['log_meal', { title: 'Cheese fries', meal_type: 'lunch', items: [{ name: 'Cheese fries', calories: 600 }] }] },
      { say: 'About 600 kcal. Want me to log it?' },
    ], { logMeal });
    expect(logMeal).not.toHaveBeenCalled();
  });
});

describe('Kaki can fix its own logs', () => {
  it('deletes a meal and reports it', async () => {
    const deleteMeal = jest.fn(async (id: string) => (id === 'm1' ? meal : null));
    const result = await chat('remove that', [{ call: ['delete_meal', { meal_id: 'm1' }] }, { say: 'Removed it.' }], { deleteMeal });
    expect(deleteMeal).toHaveBeenCalledWith('m1');
    expect(result.toolActions).toEqual([{ tool: 'delete_meal', ok: true, summary: 'Removed "Cheese fries and waffle" · 1033 kcal' }]);
  });
  it('reports failure for an unknown id', async () => {
    const result = await chat('remove that', [{ call: ['delete_meal', { meal_id: 'nope' }] }, { say: 'Which one?' }], { deleteMeal: async () => null });
    expect(result.toolActions[0].ok).toBe(false);
  });
  it('sends ids but not photo paths with the daily summary', async () => {
    const result = await chat('what did I eat', [{ call: ['get_daily_summary', {}] }, { say: 'Fries.' }], {
      getDailySummary: async () => ({ dateKey: '2026-12-22', totalCalories: 1033, mealCount: 1, meals: [{ ...meal, photoUri: 'file:///secret.jpg' }] }),
    });
    expect(result.seen[1]).toContain('m1');
    expect(result.seen[1]).not.toContain('secret.jpg');
  });
  it('recomputes totals when an item is dropped', () => {
    const next = applyMealChanges(meal, { items: [{ name: 'Waffle', grams: 120, calories: 433, proteinG: 8, carbsG: 50, fatG: 22 }] });
    expect(next.totalCalories).toBe(433);
    expect(next.items[0].id).toBe('b');
    expect(meal.totalCalories).toBe(1033);
  });
});

describe('Kaki never claims a change it did not make', () => {
  const LIE = 'My bad! I have removed that from your diary, so your record is clean again.';
  it('spots the claim', () => {
    expect(claimsUnmadeChange(LIE, [])).toBe(true);
    expect(claimsUnmadeChange(LIE, [{ tool: 'delete_meal', ok: true, summary: '' }])).toBe(false);
    expect(claimsUnmadeChange('Want me to remove it?', [])).toBe(false);
  });
  it('makes the model really do it', async () => {
    const deleteMeal = jest.fn(async () => meal);
    const result = await chat('dont log it', [{ say: LIE }, { call: ['delete_meal', { meal_id: 'm1' }] }, { say: LIE }], { deleteMeal });
    expect(deleteMeal).toHaveBeenCalledTimes(1);
    expect(result.reply).toBe(LIE);
  });
  it('tells the truth if it still does nothing', async () => {
    const result = await chat('dont log it', [{ say: LIE }, { say: LIE }], { deleteMeal: async () => meal });
    expect(result.reply).toMatch(/haven’t changed anything/);
  });
});

describe('an offline guess waits for one tap', () => {
  const offline = (text: string, toolDeps: CoachToolDependencies) =>
    sendCoachMessage({
      text, mode: 'openrouter_byok', openRouterByokKey: 'k', toolDeps, memory: createEmptyCoachMemory(), now: '2026-12-22T11:20:00+08:00',
      fetchImpl: async () => { throw new Error('offline'); },
    });

  it('saves a meal only after the tap', async () => {
    const logMeal = jest.fn(async () => meal);
    const result = await offline('log chicken rice', { logMeal });
    expect(logMeal).not.toHaveBeenCalled();
    expect(result.toolActions).toEqual([]);
    expect(result.reply).toMatch(/rough guess: .*chicken rice.* kcal.*Nothing is saved yet/i);
    const saved = await result.pendingGuess!.log();
    expect(logMeal).toHaveBeenCalledTimes(1);
    expect(saved.action).toMatchObject({ tool: 'log_meal', ok: true });
    expect(saved.reply).toMatch(/^Saved/);
  });

  it.each([
    ['drank 2 glasses of water', /2 × water/],
    ['ran 5 km', /Run 5 km, 30 min/],
    ['set my goal to 1800 calories', /calories 1800/],
  ])('asks before: %s', async (text, guess) => {
    const change = jest.fn(async () => ({}));
    const result = await offline(text, { logHabit: change, logWorkout: change, updateGoals: change });
    expect(change).not.toHaveBeenCalled();
    expect(result.reply).toMatch(guess);
    await result.pendingGuess!.log();
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('just answers when there is nothing to save', async () => {
    const result = await offline('hello', {});
    expect(result.pendingGuess).toBeUndefined();
    expect(result.reply).not.toMatch(/guess/);
  });

  it('says so when the save fails', async () => {
    const result = await offline('log chicken rice', { logMeal: async () => { throw new Error('disk full'); } });
    expect(await result.pendingGuess!.log()).toMatchObject({ action: { ok: false }, reply: expect.stringMatching(/couldn’t save/) });
  });
});
