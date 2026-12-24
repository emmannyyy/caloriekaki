/**
 * Meals and typed weights on their way to Apple Health. Pure: it works out what
 * Health should hold and compares that with what we last wrote, so edits, moves
 * between days, deletes and retries all come down to the same comparison.
 */
import { getSgtDateKey } from '../db/repository';
import type { MealItem, MealLog } from '../types';
import type { WeightLogEntry } from './adaptiveTdee';
import { getFoodById } from './foodSearch';

export const FOOD_TYPES = {
  kcal: { type: 'HKQuantityTypeIdentifierDietaryEnergyConsumed', unit: 'kcal' },
  protein: { type: 'HKQuantityTypeIdentifierDietaryProtein', unit: 'g' },
  carbs: { type: 'HKQuantityTypeIdentifierDietaryCarbohydrates', unit: 'g' },
  fat: { type: 'HKQuantityTypeIdentifierDietaryFatTotal', unit: 'g' },
  fibre: { type: 'HKQuantityTypeIdentifierDietaryFiber', unit: 'g' },
  sugar: { type: 'HKQuantityTypeIdentifierDietarySugar', unit: 'g' },
  sodium: { type: 'HKQuantityTypeIdentifierDietarySodium', unit: 'mg' },
  weight: { type: 'HKQuantityTypeIdentifierBodyMass', unit: 'kg' },
} as const;
export type FoodKey = keyof typeof FOOD_TYPES;
export const FOOD_KEYS = Object.keys(FOOD_TYPES) as FoodKey[];

export interface HealthEntry {
  id: string;
  dateKey: string;
  /** ISO time shown in Health. */
  at: string;
  name?: string;
  values: Partial<Record<FoodKey, number>>;
}

/** What we last wrote, kept on the phone. Holds nothing read from Health. */
export interface WrittenEntry {
  dateKey: string;
  /** Changes whenever the entry does. */
  print: string;
  version: number;
}

const tidy = (value: number) => Math.round(value * 10) / 10;

/** The logged time, or midday when the meal was logged for another day. */
function timeOn(dateKey: string, loggedAt: string): string {
  const at = new Date(loggedAt);
  return !Number.isNaN(+at) && getSgtDateKey(at) === dateKey ? at.toISOString() : new Date(`${dateKey}T12:00:00+08:00`).toISOString();
}

/** Sugar isn't kept on a logged item, so it comes from the food it was matched to, scaled to what was eaten. */
function sugarOf(item: MealItem): number | undefined {
  const food = item.matchedFoodId ? getFoodById(item.matchedFoodId) : undefined;
  if (food?.sugarG === undefined) return undefined;
  if (food.calories <= 0) return item.calories <= 0 ? 0 : undefined;
  return Math.min(item.carbsG, (food.sugarG * item.calories) / food.calories);
}

/** A total only when nearly all of the meal is known. A part-total would look like a low number. */
function known(items: readonly MealItem[], read: (item: MealItem) => number | undefined): number | undefined {
  const weight = (item: MealItem) => Math.max(1, item.calories);
  const all = items.reduce((sum, item) => sum + weight(item), 0);
  const have = items.filter((item) => read(item) !== undefined);
  if (have.length === 0 || have.reduce((sum, item) => sum + weight(item), 0) < all * 0.9) return undefined;
  return have.reduce((sum, item) => sum + read(item)!, 0);
}

export function mealEntry(meal: MealLog): HealthEntry {
  const amounts: Partial<Record<FoodKey, number | undefined>> = {
    kcal: meal.totalCalories,
    protein: meal.totalProteinG,
    carbs: meal.totalCarbsG,
    fat: meal.totalFatG,
    fibre: known(meal.items, (item) => item.fiberG),
    sugar: known(meal.items, sugarOf),
    sodium: known(meal.items, (item) => item.sodiumMg),
  };
  const values: HealthEntry['values'] = {};
  for (const key of FOOD_KEYS) {
    const amount = amounts[key];
    if (amount !== undefined && Number.isFinite(amount) && tidy(amount) > 0) values[key] = tidy(amount);
  }
  return { id: `meal:${meal.id}`, dateKey: meal.dateKey, at: timeOn(meal.dateKey, meal.loggedAt), name: meal.title, values };
}

/** Null for a weight that came from Health in the first place. */
export function weightEntry(log: WeightLogEntry): HealthEntry | null {
  if (log.source === 'health') return null;
  return { id: `weight:${log.dateKey}`, dateKey: log.dateKey, at: timeOn(log.dateKey, log.loggedAt), values: { weight: log.weightKg } };
}

/** `allowed` is part of it, so switching a type on later in the Health app sends it. */
export const printOf = (entry: HealthEntry, allowed: ReadonlySet<FoodKey>): string =>
  JSON.stringify([entry.at, entry.name ?? '', ...FOOD_KEYS.map((key) => (allowed.has(key) ? entry.values[key] ?? 0 : null))]);

export interface FoodPlan {
  write: HealthEntry[];
  remove: string[];
}

export function planFood(input: {
  /** Everything in the app from `from` until now. */
  entries: readonly HealthEntry[];
  written: Readonly<Record<string, WrittenEntry>>;
  allowed: ReadonlySet<FoodKey>;
  /** First day looked at. Older written entries are left alone. */
  from: string;
  /** The day the switch was turned on. Nothing before it is written. */
  since: string;
  now: Date;
}): FoodPlan {
  const { written, allowed, from, since, now } = input;
  // A meal planned for later hasn't been eaten, so it waits for its time.
  const wanted = input.entries.filter((entry) => entry.dateKey >= since && Date.parse(entry.at) <= +now);
  const ids = new Set(wanted.map((entry) => entry.id));
  return {
    write: wanted.filter((entry) => written[entry.id]?.print !== printOf(entry, allowed)),
    remove: Object.keys(written).filter((id) => written[id].dateKey >= from && !ids.has(id)),
  };
}
