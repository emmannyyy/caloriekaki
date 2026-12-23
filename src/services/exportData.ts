import type { ExportBundle, MealLog, MealType } from '../types';

/** Pretty-printed JSON export bundle for backup / re-import. */
export function exportBundleToJson(bundle: ExportBundle): string {
  return JSON.stringify(bundle, null, 2);
}

/**
 * RFC-4180 CSV field escaping: wrap in double quotes when the value contains
 * a comma, double quote, CR or LF, and double any embedded quotes.
 */
export function escapeCsvField(value: string | number | undefined | null): string {
  if (value === undefined || value === null) {
    return '';
  }
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export const MEALS_CSV_HEADER = [
  'date',
  'meal_type',
  'title',
  'items',
  'calories',
  'protein',
  'carbs',
  'fat',
  'uncertainty_pct',
  'source',
] as const;

/**
 * Exports meals to RFC-4180 CSV with columns:
 * date, meal_type, title, items, calories, protein, carbs, fat, uncertainty_pct, source
 */
export function exportMealsToCsv(meals: MealLog[]): string {
  const hasCostColumn = meals.some(
    (meal) => typeof meal.costSgd === 'number' && Number.isFinite(meal.costSgd),
  );
  const header = [
    ...MEALS_CSV_HEADER,
    ...(hasCostColumn ? ['cost_sgd'] : []),
  ].join(',');
  const rows = meals.map((meal) => {
    const items = (meal.items ?? []).map((item) => item.name).join('; ');
    return [
      meal.dateKey,
      meal.mealType,
      meal.title,
      items,
      meal.totalCalories,
      meal.totalProteinG,
      meal.totalCarbsG,
      meal.totalFatG,
      meal.uncertaintyPct,
      meal.aiProvider,
      ...(hasCostColumn ? [meal.costSgd] : []),
    ]
      .map(escapeCsvField)
      .join(',');
  });
  return [header, ...rows].join('\r\n');
}

/**
 * Writes `content` to the app cache directory and opens the native share sheet.
 * Returns the local file URI (also useful for debugging / web fallbacks).
 */
export async function exportAndShareFile(
  content: string,
  filename: string,
  mimeType: string,
): Promise<string> {
  const { File, Paths } = await import('expo-file-system');
  const Sharing = await import('expo-sharing');

  const file = new File(Paths.cache, filename);
  file.create({ overwrite: true, intermediates: true });
  await file.write(content);

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType,
      dialogTitle: `Share ${filename}`,
    });
  }
  return file.uri;
}

/* --------------------------- Apple Health payload -------------------------- */

export type AppleHealthQuantityTypeIdentifier =
  | 'HKQuantityTypeIdentifierDietaryEnergyConsumed'
  | 'HKQuantityTypeIdentifierDietaryProtein'
  | 'HKQuantityTypeIdentifierDietaryCarbohydrates'
  | 'HKQuantityTypeIdentifierDietaryFatTotal';

export interface AppleHealthSample {
  type: AppleHealthQuantityTypeIdentifier;
  quantityTypeIdentifier: AppleHealthQuantityTypeIdentifier;
  value: number;
  unit: 'kcal' | 'g';
  startDate: string;
  endDate: string;
  metadata: {
    app: 'Otterly Fit';
    mealId: string;
    mealType: MealType;
    title: string;
    aiProvider: string;
    uncertaintyPct: number;
  };
}

export interface AppleHealthPayload {
  source: 'Otterly Fit';
  mealId: string;
  mealType: MealType;
  title: string;
  startDate: string;
  endDate: string;
  samples: AppleHealthSample[];
}

/**
 * Builds a clean HealthKit nutrition sample payload for a meal, ready for the
 * native HealthKit bridge to write via `HKHealthStore.save(_:)`.
 */
export function buildAppleHealthPayload(meal: MealLog): AppleHealthPayload {
  const startDate = meal.loggedAt;
  const endDate = meal.loggedAt;
  const metadata = {
    app: 'Otterly Fit' as const,
    mealId: meal.id,
    mealType: meal.mealType,
    title: meal.title,
    aiProvider: meal.aiProvider,
    uncertaintyPct: meal.uncertaintyPct,
  };

  const sample = (
    type: AppleHealthQuantityTypeIdentifier,
    value: number,
    unit: 'kcal' | 'g',
  ): AppleHealthSample => ({
    type,
    quantityTypeIdentifier: type,
    value,
    unit,
    startDate,
    endDate,
    metadata: { ...metadata },
  });

  return {
    source: 'Otterly Fit',
    mealId: meal.id,
    mealType: meal.mealType,
    title: meal.title,
    startDate,
    endDate,
    samples: [
      sample('HKQuantityTypeIdentifierDietaryEnergyConsumed', meal.totalCalories, 'kcal'),
      sample('HKQuantityTypeIdentifierDietaryProtein', meal.totalProteinG, 'g'),
      sample('HKQuantityTypeIdentifierDietaryCarbohydrates', meal.totalCarbsG, 'g'),
      sample('HKQuantityTypeIdentifierDietaryFatTotal', meal.totalFatG, 'g'),
    ],
  };
}
