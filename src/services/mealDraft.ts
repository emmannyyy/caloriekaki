import { getSgtClock } from '../db/repository';
import type { MealDraft, MealItem, MealLog, MealType } from '../types';
import { shareOf } from './sharing';

const round1 = (value: number) => Math.round(value * 10) / 10;

export function parsePositiveCost(raw: string): number | undefined {
  const cleaned = raw.trim().replace(/[^\d.,]/g, '').replace(',', '.');
  if (!cleaned) return undefined;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.round(parsed * 100) / 100;
}

export interface HawkerModifier {
  id: string;
  chipLabel: string;
  itemName: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export const SG_HAWKER_MODIFIERS: readonly HawkerModifier[] = [
  {
    id: 'sg-mod-less-rice',
    chipLabel: 'Less rice',
    itemName: 'Less rice',
    calories: -120,
    proteinG: -2,
    carbsG: -28,
    fatG: 0,
  },
  {
    id: 'sg-mod-no-skin',
    chipLabel: 'No skin',
    itemName: 'No skin',
    calories: -90,
    proteinG: -4,
    carbsG: 0,
    fatG: -8,
  },
  {
    id: 'sg-mod-extra-gravy',
    chipLabel: 'Extra gravy',
    itemName: 'Extra gravy / oil',
    calories: 110,
    proteinG: 0,
    carbsG: 5,
    fatG: 10,
  },
  {
    id: 'sg-mod-less-oil',
    chipLabel: 'Less oil',
    itemName: 'Less oil',
    calories: -70,
    proteinG: 0,
    carbsG: 0,
    fatG: -8,
  },
  {
    id: 'sg-mod-siu-dai',
    chipLabel: 'Siu dai',
    itemName: 'Siu dai',
    calories: -35,
    proteinG: 0,
    carbsG: -9,
    fatG: 0,
  },
];

export function isHawkerModifierItem(item: MealItem): boolean {
  return Boolean(item.matchedFoodId && item.matchedFoodId.startsWith('sg-mod-'));
}

export function inferDefaultMealType(): MealType {
  const { hour } = getSgtClock();
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 15) return 'lunch';
  if (hour >= 17 && hour < 22) return 'dinner';
  return 'snack';
}

export function recalcDraft(draft: MealDraft): MealDraft {
  const totalCalories = Math.max(0, Math.round(draft.items.reduce((s, i) => s + i.calories, 0)));
  const totalProteinG = Math.max(0, round1(draft.items.reduce((s, i) => s + i.proteinG, 0)));
  const totalCarbsG = Math.max(0, round1(draft.items.reduce((s, i) => s + i.carbsG, 0)));
  const totalFatG = Math.max(0, round1(draft.items.reduce((s, i) => s + i.fatG, 0)));
  const nonModItems = draft.items.filter((i) => !isHawkerModifierItem(i));
  const weightItems = nonModItems.length > 0 ? nonModItems : draft.items;
  const weightSum = weightItems.reduce((s, i) => s + Math.max(1, i.calories), 0);
  const uncertaintyPct =
    weightSum > 0
      ? Math.round(
          weightItems.reduce((s, i) => s + i.uncertaintyPct * Math.max(1, i.calories), 0) /
            weightSum,
        )
      : draft.uncertaintyPct;
  return {
    ...draft,
    totalCalories,
    totalProteinG,
    totalCarbsG,
    totalFatG,
    uncertaintyPct,
  };
}

/** Builds the log entry for a checked meal. */
export function draftToMeal(
  draft: MealDraft,
  { photoUris, dateKey, loggedAt, costSgd }: { photoUris: string[]; dateKey: string; loggedAt?: string; costSgd?: number },
): MealLog {
  const meal: MealLog & { photoUris?: string[] } = {
    id: `meal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    loggedAt: loggedAt ?? new Date().toISOString(),
    dateKey,
    mealType: draft.mealType,
    title: draft.title.trim() || draft.items[0].name,
    photoUri: photoUris[0] ?? undefined,
    ...(photoUris.length > 1 ? { photoUris } : {}),
    notes: draft.reasoning || undefined,
    totalCalories: draft.totalCalories,
    totalProteinG: draft.totalProteinG,
    totalCarbsG: draft.totalCarbsG,
    totalFatG: draft.totalFatG,
    uncertaintyPct: draft.uncertaintyPct,
    aiProvider: draft.aiProvider,
    aiModel: draft.aiModel,
    items: draft.items.filter((item) => shareOf(item) > 0),
    ...(costSgd !== undefined ? { costSgd } : {}),
  };
  return meal;
}
