import type { CoachMealChanges } from '../ai/coachChat';
import type { MealItem, MealLog } from '../types';
import { itemUnit } from './portionMath';

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Applies Coach's edit and recomputes the totals from the items. */
export function applyMealChanges(meal: MealLog, changes: CoachMealChanges): MealLog {
  const number = (value: unknown) => Math.max(0, Number(value) || 0);
  const items: MealItem[] = changes.items
    ? changes.items.map((raw, index) => {
        const name = String(raw.name);
        const before = meal.items.find((item) => item.name.toLowerCase() === name.toLowerCase());
        return {
          id: before?.id ?? `${meal.id}-edit-${index}`,
          name,
          portionLabel: before && before.grams === number(raw.grams)
            ? before.portionLabel
            : before && itemUnit(before) === 'ml' && number(raw.grams) > 0
              ? `${Math.round(number(raw.grams))} ml`
              : 'Adjusted portion',
          portionMultiplier: 1,
          grams: Math.round(number(raw.grams ?? before?.grams)),
          calories: Math.round(number(raw.calories)),
          proteinG: round1(number(raw.proteinG)),
          carbsG: round1(number(raw.carbsG)),
          fatG: round1(number(raw.fatG)),
          source: before?.source ?? 'ai_estimate',
          sourceLabel: before?.sourceLabel ?? 'Kaki Coach',
          confidence: before?.confidence ?? 0.8,
          uncertaintyPct: before?.uncertaintyPct ?? 25,
        };
      })
    : meal.items;
  const sum = (key: 'calories' | 'proteinG' | 'carbsG' | 'fatG') => items.reduce((total, item) => total + item[key], 0);
  return {
    ...meal,
    ...(changes.title ? { title: changes.title } : {}),
    ...(changes.mealType ? { mealType: changes.mealType } : {}),
    ...(changes.dateKey ? { dateKey: changes.dateKey } : {}),
    items,
    totalCalories: Math.round(sum('calories')),
    totalProteinG: round1(sum('proteinG')),
    totalCarbsG: round1(sum('carbsG')),
    totalFatG: round1(sum('fatG')),
  };
}
