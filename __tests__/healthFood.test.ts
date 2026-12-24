import { describe, expect, it } from '@jest/globals';
import { getFoodById } from '../src/services/foodSearch';
import { FOOD_KEYS, mealEntry, weightEntry, type FoodKey } from '../src/services/healthFood';
import { FoodWriter, type FoodStore, type Ledger } from '../src/services/healthWriter';
import type { WeightLogEntry } from '../src/services/adaptiveTdee';
import type { MealItem, MealLog } from '../src/types';

const NOW = new Date('2026-12-24T21:00:00+08:00');

const item = (part: Partial<MealItem> = {}) => ({ id: 'i', name: 'Rice', calories: 500, proteinG: 30, carbsG: 60, fatG: 15, fiberG: 2, sodiumMg: 900, ...part }) as MealItem;
const meal = (part: Partial<MealLog> = {}) =>
  ({ id: 'm1', title: 'Chicken rice', dateKey: '2026-12-24', loggedAt: '2026-12-24T12:30:00+08:00', totalCalories: 500, totalProteinG: 30, totalCarbsG: 60, totalFatG: 15, items: [item()], ...part }) as MealLog;

/** Behaves like Apple Health: a higher version replaces, a lower or equal one is ignored. */
class FakeHealth implements FoodStore {
  records = new Map<string, { key: FoodKey; value: number; at: string; version: number; name?: unknown }>();
  denied = new Set<FoodKey>();
  locked = false;
  scale: number[] = [];
  writes = 0;
  failAfter = Infinity;
  allowed(key: FoodKey) { return !this.denied.has(key); }
  async save(key: FoodKey, value: number, at: Date, meta: Record<string, string | number | boolean>) {
    if (this.locked || this.writes >= this.failAfter) throw new Error('locked');
    this.writes += 1;
    const id = String(meta.HKMetadataKeySyncIdentifier);
    const version = Number(meta.HKMetadataKeySyncVersion);
    const before = this.records.get(id);
    if (!before || version > before.version) this.records.set(id, { key, value, at: at.toISOString(), version, name: meta.HKFoodType });
  }
  async remove(key: FoodKey, syncId?: string) {
    if (this.locked) throw new Error('locked');
    if (this.denied.has(key)) throw new Error('denied');
    for (const [id, record] of this.records) if (record.key === key && (!syncId || id === syncId)) this.records.delete(id);
  }
  async otherWeights() { return this.scale; }
  total(key: FoodKey) { return [...this.records.values()].filter((record) => record.key === key).reduce((sum, record) => sum + record.value, 0); }
}

function phone(health = new FakeHealth(), disk: { ledger: Ledger } = { ledger: { written: {}, dirtyFrom: null } }) {
  const meals: MealLog[] = [];
  const weights: WeightLogEntry[] = [];
  const file = { load: async () => JSON.parse(JSON.stringify(disk.ledger)) as Ledger, save: async (ledger: Ledger) => { disk.ledger = JSON.parse(JSON.stringify(ledger)) as Ledger; } };
  const writer = new FoodWriter(async () => health, file);
  let now = NOW;
  const sync = (since = '2026-12-20') => writer.sync({
    since, now, weights: async () => weights,
    meals: async (from, to) => meals.filter((m) => m.dateKey >= from && m.dateKey <= to),
  });
  return { health, disk, meals, weights, writer, sync, at: (time: Date) => { now = time; } };
}

describe('a meal in Apple Health', () => {
  it('has the numbers people log, at the time they ate', () => {
    expect(mealEntry(meal())).toEqual({
      id: 'meal:m1', dateKey: '2026-12-24', at: '2026-12-24T04:30:00.000Z', name: 'Chicken rice',
      values: { kcal: 500, protein: 30, carbs: 60, fat: 15, fibre: 2, sodium: 900 },
    });
  });
  it('leaves out fibre and sodium it only half knows', () => {
    const half = meal({ items: [item(), item({ fiberG: undefined, sodiumMg: undefined })] });
    expect(mealEntry(half).values).toEqual({ kcal: 500, protein: 30, carbs: 60, fat: 15 });
    // Kopi without a sodium figure doesn't hide the plate of rice.
    expect(mealEntry(meal({ items: [item(), item({ calories: 5, sodiumMg: undefined })] })).values.sodium).toBe(900);
  });
  it('takes sugar from the matched food, for the amount eaten', () => {
    const food = getFoodById('hpb_D01010001')!;
    const half = item({ matchedFoodId: food.id, calories: food.calories / 2, carbsG: food.carbsG / 2 });
    expect(mealEntry(meal({ items: [half] })).values.sugar).toBeCloseTo(food.sugarG! / 2, 0);
  });
  it('uses midday when a meal was logged onto another day', () => {
    expect(mealEntry(meal({ dateKey: '2026-12-22' })).at).toBe('2026-12-22T04:00:00.000Z');
  });
  it('never sends back a weight that came from Health', () => {
    expect(weightEntry({ dateKey: '2026-12-24', weightKg: 70, loggedAt: NOW.toISOString(), source: 'health' })).toBeNull();
  });
});

describe('keeping Apple Health in step', () => {
  it('writes once, however often it runs', async () => {
    const p = phone();
    p.meals.push(meal());
    await Promise.all([p.sync(), p.sync(), p.sync()]);
    expect(p.health.writes).toBe(6);
    expect(p.health.total('kcal')).toBe(500);
  });
  it('replaces on edit, and drops a number that is no longer known', async () => {
    const p = phone();
    p.meals.push(meal());
    await p.sync();
    p.meals[0] = meal({ totalCalories: 650, items: [item({ calories: 650, fiberG: undefined })] });
    await p.sync();
    expect(p.health.total('kcal')).toBe(650);
    expect(p.health.total('fibre')).toBe(0);
  });
  it('moves a meal to another day instead of copying it', async () => {
    const p = phone();
    p.meals.push(meal());
    await p.sync();
    p.meals[0] = meal({ dateKey: '2026-12-21' });
    await p.sync();
    const kcal = [...p.health.records.values()].filter((record) => record.key === 'kcal');
    expect(kcal).toMatchObject([{ value: 500, at: '2026-12-21T04:00:00.000Z' }]);
  });
  it('takes a meal out when it is deleted, or moved to before the switch was turned on', async () => {
    const p = phone();
    p.meals.push(meal(), meal({ id: 'm2' }));
    await p.sync();
    p.meals.pop();
    await p.sync();
    expect(p.health.total('kcal')).toBe(500);
    p.meals[0] = meal({ dateKey: '2026-12-10' });
    await p.sync();
    expect(p.health.records.size).toBe(0);
  });
  it('leaves meals from before the switch alone, and waits for planned ones', async () => {
    const p = phone();
    p.meals.push(meal({ id: 'old', dateKey: '2026-12-19' }), meal({ id: 'supper', loggedAt: '2026-12-24T22:30:00+08:00' }));
    await p.sync();
    expect(p.health.records.size).toBe(0);
    p.at(new Date('2026-12-24T23:00:00+08:00'));
    await p.sync();
    expect(p.health.total('kcal')).toBe(500);
  });
  it('carries on after a locked phone, without doubles', async () => {
    const p = phone();
    p.meals.push(meal(), meal({ id: 'm2' }));
    p.health.failAfter = 8;
    await expect(p.sync()).rejects.toThrow('locked');
    p.health.failAfter = Infinity;
    // The app was closed in between: a new writer reads what was saved.
    const next = phone(p.health, p.disk);
    next.meals.push(...p.meals);
    await next.sync();
    expect(p.health.total('kcal')).toBe(1000);
  });
  it('removes a meal that was only half written when it was deleted', async () => {
    const p = phone();
    p.meals.push(meal());
    p.health.failAfter = 3;
    await expect(p.sync()).rejects.toThrow('locked');
    expect(p.health.records.size).toBe(3);
    p.meals.pop();
    p.health.failAfter = Infinity;
    const next = phone(p.health, p.disk);
    await next.sync();
    expect(p.health.records.size).toBe(0);
  });
  it('writes an edit in full after it was cut off, even if it was undone', async () => {
    const p = phone();
    p.meals.push(meal());
    await p.sync();
    p.meals[0] = meal({ totalCalories: 650, totalProteinG: 50 });
    p.health.failAfter = p.health.writes + 1;
    await expect(p.sync()).rejects.toThrow('locked');
    p.health.failAfter = Infinity;
    p.meals[0] = meal();
    p.at(new Date(+NOW + 1000));
    await p.sync();
    expect(p.health.total('kcal')).toBe(500);
    expect(p.health.total('protein')).toBe(30);
  });
  it('a weight log that can’t be read removes no weights, and meals still go', async () => {
    const p = phone();
    p.weights.push({ dateKey: '2026-12-24', weightKg: 70.2, loggedAt: NOW.toISOString() });
    await p.sync();
    await p.writer.sync({ since: '2026-12-20', now: NOW, meals: async () => [meal()], weights: async () => { throw new Error('locked'); } });
    expect(p.health.total('weight')).toBe(70.2);
    expect(p.health.total('kcal')).toBe(500);
  });
  it('makes no doubles when the record of what was written is lost', async () => {
    const p = phone();
    p.meals.push(meal());
    await p.sync();
    const again = phone(p.health);
    again.meals.push(meal());
    again.at(new Date(+NOW + 1000));
    await again.sync();
    expect(p.health.total('kcal')).toBe(500);
  });
  it('remembers a change to an old meal until it is written', async () => {
    const p = phone();
    const old = meal({ dateKey: '2026-09-01' });
    p.meals.push(old);
    await p.writer.markDirty({ id: 'meal:m1', dateKey: old.dateKey });
    await p.sync('2026-08-01');
    expect(p.health.total('kcal')).toBe(500);
    p.meals.pop();
    await p.sync('2026-08-01');
    // A routine check doesn't look back that far...
    expect(p.health.total('kcal')).toBe(500);
    // ...but a delete says which meal it was.
    await p.writer.markDirty({ id: 'meal:m1' });
    await p.sync('2026-08-01');
    expect(p.health.records.size).toBe(0);
  });
  it('writes only what was allowed, and the rest when that changes', async () => {
    const p = phone();
    p.health.denied = new Set<FoodKey>(['sodium', 'weight']);
    p.meals.push(meal());
    await p.sync();
    expect(p.health.total('sodium')).toBe(0);
    p.health.denied.clear();
    await p.sync();
    expect(p.health.total('sodium')).toBe(900);
    expect(p.health.total('kcal')).toBe(500);
  });
  it('writes a typed weight, unless the scale already did', async () => {
    const p = phone();
    p.weights.push({ dateKey: '2026-12-24', weightKg: 70.2, loggedAt: NOW.toISOString() });
    await p.sync();
    expect(p.health.total('weight')).toBe(70.2);
    const q = phone();
    q.health.scale = [70.23];
    q.weights.push({ dateKey: '2026-12-24', weightKg: 70.2, loggedAt: NOW.toISOString() });
    await q.sync();
    expect(q.health.total('weight')).toBe(0);
  });
  it('can take everything back, or forget and leave it', async () => {
    const p = phone();
    p.meals.push(meal());
    await p.sync();
    await p.writer.forget();
    expect(p.health.records.size).toBe(6);
    await p.writer.removeAll();
    expect(p.health.records.size).toBe(0);
    expect(FOOD_KEYS).toHaveLength(8);
  });
});
