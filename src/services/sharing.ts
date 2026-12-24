/**
 * Shared meals. An item's numbers are always what this person ate; `whole`
 * remembers the full dish so the split can be changed at any time, even later.
 */
import type { MealItem, WholeDish } from '../types';

const round1 = (value: number) => Math.round(value * 10) / 10;

function scale(whole: WholeDish, factor: number): WholeDish {
  return {
    grams: Math.round(whole.grams * factor),
    calories: Math.round(whole.calories * factor),
    proteinG: round1(whole.proteinG * factor),
    carbsG: round1(whole.carbsG * factor),
    fatG: round1(whole.fatG * factor),
    ...(whole.fiberG !== undefined ? { fiberG: round1(whole.fiberG * factor) } : {}),
    ...(whole.sodiumMg !== undefined ? { sodiumMg: Math.round(whole.sodiumMg * factor) } : {}),
  };
}

export function wholeOf(item: MealItem): WholeDish {
  if (item.whole) return item.whole;
  const { grams, calories, proteinG, carbsG, fatG, fiberG, sodiumMg } = item;
  return {
    grams, calories, proteinG, carbsG, fatG,
    ...(fiberG !== undefined ? { fiberG } : {}),
    ...(sodiumMg !== undefined ? { sodiumMg } : {}),
  };
}

export const shareOf = (item: MealItem): number => (item.whole ? item.share ?? 1 : 1);

/** Sets how much of the dish this person ate, from 0 to 1. */
export function withShare(item: MealItem, share: number): MealItem {
  const whole = wholeOf(item);
  const next = Math.min(1, Math.max(0, share));
  const { whole: _whole, share: _share, ...rest } = item;
  if (next > 0.999) return { ...rest, ...whole };
  return { ...rest, ...scale(whole, next), whole, share: next };
}

/** Keeps the whole dish, fibre and sodium in step after this person's own portion was resized. */
export function rescaleWhole(item: MealItem, factor: number): MealItem {
  return {
    ...item,
    ...(item.fiberG !== undefined ? { fiberG: round1(item.fiberG * factor) } : {}),
    ...(item.sodiumMg !== undefined ? { sodiumMg: Math.round(item.sodiumMg * factor) } : {}),
    ...(item.whole ? { whole: scale(item.whole, factor) } : {}),
  };
}

/** The one share used for every item, or null when dishes were split differently. */
export function commonShare(items: MealItem[]): number | null {
  if (items.length === 0) return 1;
  const first = shareOf(items[0]);
  return items.every((item) => Math.abs(shareOf(item) - first) < 0.005) ? first : null;
}

export const formatShare = (share: number): string => `${Math.round(share * 100)}%`;
