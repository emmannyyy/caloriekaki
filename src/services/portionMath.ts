/**
 * Pure portion maths, decimal parsing and exact nutrition helpers.
 * No React Native imports so Jest and services can share this directly.
 */
import type { MealItem, SgFoodItem, WholeDish } from '../types';

export interface NutritionValues {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export type ServingMode = 'serving' | 'per_100g';
export type PortionMode = 'grams' | 'servings';

export interface PortionChoice {
  mode: PortionMode;
  amount: number;
}

export interface OwnFoodFormValues {
  name: string;
  calories: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  servingMode: ServingMode;
  /** Used when servingMode === 'per_100g' and adding to a meal. */
  gramsEaten: string;
  /** Optional weight of one serving when servingMode === 'serving'. */
  servingGrams: string;
}

export interface ValidatedOwnFood {
  name: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  servingMode: ServingMode;
  servingDesc: string;
  servingGrams: number;
  /** Grams eaten right now when adding a per-100g food to a meal. */
  gramsEaten?: number;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

const MAX_CALORIES = 50_000;
const MAX_MACRO_G = 5_000;
const MAX_GRAMS = 5_000;
const MAX_PER_100G_MACRO_SUM = 105; // Allows slight label rounding above 100 g.

const EXACT_SOURCES = new Set<MealItem['source']>([
  'user_custom',
  'open_food_facts',
  'sg_chain',
  'hpb_sg_foodid',
]);

/** Rounds to avoid floating-point noise while keeping user decimals. */
export function cleanDecimal(value: number, places = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** places;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Integer rounding for display only. Never use for stored totals or bases. */
export function roundDisplay(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

/** Formats a decimal cleanly without trailing zeroes (e.g. 137.5 -> "137.5", 100 -> "100"). */
export function formatNumber(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  const cleaned = cleanDecimal(value, maxDecimals);
  if (Number.isInteger(cleaned)) return String(cleaned);
  return cleaned.toFixed(maxDecimals).replace(/\.?0+$/, '');
}

/**
 * Parses a non-negative decimal entered by hand, accepting comma decimals
 * (e.g. "137,5" -> 137.5) and mixed thousands separators ("1,234.5" / "1.234,5").
 * Returns null for empty, negative, or non-numeric strings.
 */
export function parseLocaleNumber(raw: string): number | null {
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (!trimmed) return null;

  const hasComma = trimmed.includes(',');
  const hasDot = trimmed.includes('.');
  let normalized = trimmed;

  if (hasComma && hasDot) {
    const lastComma = trimmed.lastIndexOf(',');
    const lastDot = trimmed.lastIndexOf('.');
    if (lastComma > lastDot) {
      normalized = trimmed.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = trimmed.replace(/,/g, '');
    }
  } else if (hasComma) {
    // "1,200" is twelve hundred here in Singapore; "137,5" and "0,250" are decimals.
    if (/^[1-9]\d{0,2}(,\d{3})+$/.test(trimmed)) {
      normalized = trimmed.replace(/,/g, '');
    } else {
      const parts = trimmed.split(',');
      if (parts.length !== 2) return null;
      normalized = `${parts[0]}.${parts[1]}`;
    }
  }

  if (!/^\d*(?:\.\d+)?$/.test(normalized) || normalized === '.') return null;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

/**
 * Drinks are stored in the same amount field as food, with 1 ml counted as 1 g.
 * Shows ml only when the label's own ml figure is the stored amount, so a label
 * that merely mentions ml never relabels a weight.
 */
export function amountUnit(label: string | undefined, amount: number): 'g' | 'ml' {
  const text = label ?? '';
  const ml = text.match(/(\d+(?:[.,]\d+)?)\s*(?:ml|millilit(?:re|er)s?)\b/i);
  if (!ml || !(amount > 0)) return 'g';
  const times = text.match(/^\s*(\d+(?:\.\d+)?)\s*×/);
  const labelled = (parseLocaleNumber(ml[1]) ?? 0) * (times ? Number(times[1]) : 1);
  return Math.abs(labelled - amount) <= Math.max(1, amount * 0.03) ? 'ml' : 'g';
}

/** The unit for a logged dish. A shared dish is labelled with its full size. */
export const itemUnit = (item: Pick<MealItem, 'portionLabel' | 'grams' | 'whole'>): 'g' | 'ml' =>
  amountUnit(item.portionLabel, item.whole?.grams ?? item.grams);

export const foodUnit = (food: Pick<SgFoodItem, 'servingDesc' | 'servingGrams'>): 'g' | 'ml' =>
  amountUnit(food.servingDesc, food.servingGrams);

export function foodHasKnownWeight(food: Pick<SgFoodItem, 'servingGrams'>): boolean {
  return Number.isFinite(food.servingGrams) && food.servingGrams > 0;
}

export function defaultPortionChoice(
  food: Pick<SgFoodItem, 'servingGrams' | 'servingDesc'>,
  lastAmount?: PortionChoice | null,
): PortionChoice {
  const hasWeight = foodHasKnownWeight(food);
  if (lastAmount && Number.isFinite(lastAmount.amount) && lastAmount.amount > 0) {
    if (lastAmount.mode === 'grams' && hasWeight) {
      return { mode: 'grams', amount: cleanDecimal(lastAmount.amount) };
    }
    if (lastAmount.mode === 'servings') {
      return { mode: 'servings', amount: cleanDecimal(lastAmount.amount) };
    }
  }
  if (hasWeight && /^100\s*(?:g|ml)$/i.test((food.servingDesc ?? '').trim())) {
    return { mode: 'grams', amount: cleanDecimal(food.servingGrams) };
  }
  return { mode: 'servings', amount: 1 };
}

export function per100gToServing(per100: NutritionValues, gramsEaten: number): NutritionValues {
  const factor = Math.max(0, gramsEaten) / 100;
  return {
    calories: cleanDecimal(per100.calories * factor),
    proteinG: cleanDecimal(per100.proteinG * factor),
    carbsG: cleanDecimal(per100.carbsG * factor),
    fatG: cleanDecimal(per100.fatG * factor),
  };
}

export interface ComputedPortion extends NutritionValues {
  grams: number;
  portionMultiplier: number;
  portionLabel: string;
  fiberG?: number;
  sodiumMg?: number;
}

export function computePortionNutrition(
  food: Pick<SgFoodItem, 'servingDesc' | 'servingGrams' | 'calories' | 'proteinG' | 'carbsG' | 'fatG' | 'fiberG' | 'sodiumMg'>,
  choice: PortionChoice,
): ComputedPortion {
  const hasWeight = foodHasKnownWeight(food);
  const safeAmount = Number.isFinite(choice.amount) && choice.amount > 0 ? choice.amount : 0;
  const useGrams = choice.mode === 'grams' && hasWeight;
  const factor = useGrams ? safeAmount / food.servingGrams : safeAmount;
  const grams = useGrams ? cleanDecimal(safeAmount) : hasWeight ? cleanDecimal(food.servingGrams * factor) : 0;
  const desc = (food.servingDesc || '').trim() || '1 serving';
  const portionLabel = useGrams
    ? `${formatNumber(safeAmount)} ${foodUnit(food)}`
    : safeAmount === 1
      ? desc
      : `${formatNumber(safeAmount)} × ${desc.replace(/^1\s+/, '')}`;

  return {
    grams,
    portionMultiplier: cleanDecimal(factor, 4),
    portionLabel,
    calories: cleanDecimal((food.calories || 0) * factor),
    proteinG: cleanDecimal((food.proteinG || 0) * factor),
    carbsG: cleanDecimal((food.carbsG || 0) * factor),
    fatG: cleanDecimal((food.fatG || 0) * factor),
    ...(food.fiberG !== undefined ? { fiberG: cleanDecimal(food.fiberG * factor) } : {}),
    ...(food.sodiumMg !== undefined ? { sodiumMg: cleanDecimal(food.sodiumMg * factor) } : {}),
  };
}

export function buildPortionMealItem(
  food: SgFoodItem,
  choice: PortionChoice,
  options: { id?: string; exact?: boolean; sourceLabel?: string } = {},
): MealItem {
  const computed = computePortionNutrition(food, choice);
  const isRecipeEstimate = food.source === 'recipe_estimate';
  const uncertaintyPct = isRecipeEstimate
    ? 30
    : options.exact || EXACT_SOURCES.has(food.source)
      ? 0
      : 10;
  const sourceLabel =
    options.sourceLabel ??
    (food.chainName
      ? `${food.chainName} SG`
      : food.source === 'user_custom'
        ? 'My foods'
        : food.source === 'open_food_facts'
          ? 'Label'
          : food.source === 'hpb_sg_foodid'
            ? 'HPB SG'
            : food.source === 'sg_chain'
              ? 'Chain menu'
              : 'Estimate');

  return {
    id: options.id ?? `${food.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: food.name,
    matchedFoodId: food.id,
    portionLabel: computed.portionLabel,
    portionMultiplier: computed.portionMultiplier,
    grams: computed.grams,
    calories: computed.calories,
    proteinG: computed.proteinG,
    carbsG: computed.carbsG,
    fatG: computed.fatG,
    ...(computed.fiberG !== undefined ? { fiberG: computed.fiberG } : {}),
    ...(computed.sodiumMg !== undefined ? { sodiumMg: computed.sodiumMg } : {}),
    source: food.source,
    sourceLabel,
    confidence: isRecipeEstimate ? 0.7 : 1,
    uncertaintyPct,
  };
}

export function validateOwnFoodInput(
  form: OwnFoodFormValues,
  options: { requireGramsEaten?: boolean } = {},
): ValidationResult<ValidatedOwnFood> {
  const name = form.name.trim();
  if (!name) return { ok: false, error: 'Enter a food name.' };

  if (!form.calories.trim()) {
    return { ok: false, error: 'Enter calories (0 is allowed).' };
  }
  const calories = parseLocaleNumber(form.calories);
  if (calories === null) {
    return { ok: false, error: 'Calories must be 0 or more.' };
  }
  if (calories > MAX_CALORIES) {
    return { ok: false, error: 'Calories look too high. Check the number.' };
  }

  const parseOptionalMacro = (raw: string, label: string): ValidationResult<number> => {
    if (!raw.trim()) return { ok: true, value: 0 };
    const parsed = parseLocaleNumber(raw);
    if (parsed === null) return { ok: false, error: `${label} must be 0 or more.` };
    if (parsed > MAX_MACRO_G) return { ok: false, error: `${label} looks too high. Check the number.` };
    return { ok: true, value: cleanDecimal(parsed) };
  };

  const protein = parseOptionalMacro(form.proteinG, 'Protein');
  if (!protein.ok) return protein;
  const carbs = parseOptionalMacro(form.carbsG, 'Carbs');
  if (!carbs.ok) return carbs;
  const fat = parseOptionalMacro(form.fatG, 'Fat');
  if (!fat.ok) return fat;

  if (form.servingMode === 'per_100g') {
    if (protein.value + carbs.value + fat.value > MAX_PER_100G_MACRO_SUM) {
      return { ok: false, error: 'Per 100 g, protein, carbs and fat cannot add up to more than 100 g.' };
    }
    let gramsEaten: number | undefined;
    if (form.gramsEaten.trim()) {
      const parsed = parseLocaleNumber(form.gramsEaten);
      if (parsed === null || parsed <= 0) {
        return { ok: false, error: 'Enter a valid amount eaten in grams (more than 0).' };
      }
      if (parsed > MAX_GRAMS) {
        return { ok: false, error: 'Grams eaten look too high. Check the number.' };
      }
      gramsEaten = cleanDecimal(parsed);
    } else if (options.requireGramsEaten) {
      return { ok: false, error: 'Enter how many grams you ate.' };
    }

    return {
      ok: true,
      value: {
        name,
        calories: cleanDecimal(calories),
        proteinG: protein.value,
        carbsG: carbs.value,
        fatG: fat.value,
        servingMode: 'per_100g',
        servingDesc: '100 g',
        servingGrams: 100,
        ...(gramsEaten !== undefined ? { gramsEaten } : {}),
      },
    };
  }

  let servingGrams = 0;
  if (form.servingGrams.trim()) {
    const parsed = parseLocaleNumber(form.servingGrams);
    if (parsed === null || parsed <= 0) {
      return { ok: false, error: 'Serving weight must be more than 0 g, or leave it blank.' };
    }
    if (parsed > MAX_GRAMS) {
      return { ok: false, error: 'Serving weight looks too high. Check the number.' };
    }
    servingGrams = cleanDecimal(parsed);
  }

  return {
    ok: true,
    value: {
      name,
      calories: cleanDecimal(calories),
      proteinG: protein.value,
      carbsG: carbs.value,
      fatG: fat.value,
      servingMode: 'serving',
      servingDesc: servingGrams > 0 ? `${formatNumber(servingGrams)} g` : '1 serving',
      servingGrams,
    },
  };
}

export function parseExactNutritionInput(input: {
  calories: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
}): ValidationResult<NutritionValues> {
  if (!input.calories.trim()) {
    return { ok: false, error: 'Enter calories (0 is allowed).' };
  }
  const calories = parseLocaleNumber(input.calories);
  if (calories === null) {
    return { ok: false, error: 'Calories must be 0 or more.' };
  }
  if (calories > MAX_CALORIES) {
    return { ok: false, error: 'Calories look too high. Check the number.' };
  }

  const parseMacro = (raw: string, label: string): ValidationResult<number> => {
    if (!raw.trim()) return { ok: true, value: 0 };
    const parsed = parseLocaleNumber(raw);
    if (parsed === null) return { ok: false, error: `${label} must be 0 or more.` };
    if (parsed > MAX_MACRO_G) return { ok: false, error: `${label} looks too high. Check the number.` };
    return { ok: true, value: cleanDecimal(parsed) };
  };

  const protein = parseMacro(input.proteinG, 'Protein');
  if (!protein.ok) return protein;
  const carbs = parseMacro(input.carbsG, 'Carbs');
  if (!carbs.ok) return carbs;
  const fat = parseMacro(input.fatG, 'Fat');
  if (!fat.ok) return fat;

  return {
    ok: true,
    value: {
      calories: cleanDecimal(calories),
      proteinG: protein.value,
      carbsG: carbs.value,
      fatG: fat.value,
    },
  };
}

/** Applies exact user-entered nutrition to an item and marks it as entered by hand. */
export function applyExactNutrition(item: MealItem, next: NutritionValues): MealItem {
  const calories = cleanDecimal(Math.max(0, next.calories));
  const proteinG = cleanDecimal(Math.max(0, next.proteinG));
  const carbsG = cleanDecimal(Math.max(0, next.carbsG));
  const fatG = cleanDecimal(Math.max(0, next.fatG));
  const share = item.whole ? (item.share ?? 1) : 1;

  let nextWhole: WholeDish | undefined;
  if (item.whole && share > 0 && share < 0.999) {
    nextWhole = {
      ...item.whole,
      calories: cleanDecimal(calories / share),
      proteinG: cleanDecimal(proteinG / share),
      carbsG: cleanDecimal(carbsG / share),
      fatG: cleanDecimal(fatG / share),
    };
  }

  const { whole: _oldWhole, share: _oldShare, ...rest } = item;
  return {
    ...rest,
    calories,
    proteinG,
    carbsG,
    fatG,
    source: 'user_custom',
    sourceLabel: 'By hand',
    confidence: 1,
    uncertaintyPct: 0,
    manualOverride: true,
    ...(nextWhole ? { whole: nextWhole, share } : {}),
  };
}

/** Scales an item from its base values, preserving decimals when entered by hand. */
export function rescaleMealItem(
  base: MealItem,
  nextMult: number,
  nextGrams?: number,
): MealItem {
  const baseMult = base.portionMultiplier > 0 ? base.portionMultiplier : 1;
  const factor =
    nextGrams !== undefined && base.grams > 0 ? nextGrams / base.grams : nextMult / baseMult;
  const keepDecimals = Boolean(base.manualOverride);
  const clampedMult = cleanDecimal(Math.max(0.05, baseMult * factor), 4);
  const grams =
    nextGrams !== undefined
      ? keepDecimals
        ? cleanDecimal(nextGrams)
        : Math.round(nextGrams)
      : keepDecimals
        ? cleanDecimal(base.grams * factor)
        : Math.round(base.grams * factor);

  const scaleCal = (v: number) =>
    keepDecimals ? cleanDecimal(Math.max(0, v * factor)) : Math.max(0, Math.round(v * factor));
  const scaleMacro = (v: number) =>
    keepDecimals ? cleanDecimal(Math.max(0, v * factor)) : Math.max(0, Math.round(v * factor * 10) / 10);

  let nextWhole: WholeDish | undefined;
  if (base.whole) {
    nextWhole = {
      grams: keepDecimals ? cleanDecimal(base.whole.grams * factor) : Math.round(base.whole.grams * factor),
      calories: scaleCal(base.whole.calories),
      proteinG: scaleMacro(base.whole.proteinG),
      carbsG: scaleMacro(base.whole.carbsG),
      fatG: scaleMacro(base.whole.fatG),
      ...(base.whole.fiberG !== undefined ? { fiberG: scaleMacro(base.whole.fiberG) } : {}),
      ...(base.whole.sodiumMg !== undefined ? { sodiumMg: scaleCal(base.whole.sodiumMg) } : {}),
    };
  }

  return {
    ...base,
    portionMultiplier: clampedMult,
    portionLabel:
      Math.abs(factor - 1) < 0.0001 || (Math.abs(factor - 1) < 0.02 && itemUnit(base) === 'g')
        ? base.portionLabel
        : itemUnit(base) === 'ml'
          ? `${formatNumber(nextWhole?.grams ?? grams)} ml`
          : 'Adjusted portion',
    grams,
    calories: scaleCal(base.calories),
    proteinG: scaleMacro(base.proteinG),
    carbsG: scaleMacro(base.carbsG),
    fatG: scaleMacro(base.fatG),
    ...(base.fiberG !== undefined ? { fiberG: scaleMacro(base.fiberG) } : {}),
    ...(base.sodiumMg !== undefined ? { sodiumMg: scaleCal(base.sodiumMg) } : {}),
    ...(nextWhole ? { whole: nextWhole } : {}),
  };
}

/** Keeps items entered/corrected by hand intact after an AI correction pass. */
export function preserveManualItems(
  previousItems: readonly MealItem[],
  nextItems: readonly MealItem[],
): MealItem[] {
  const locked = previousItems.filter((item) => item.manualOverride);
  if (locked.length === 0) return [...nextItems];

  const usedIds = new Set<string>();
  const norm = (name: string) => name.trim().toLowerCase();

  const merged = nextItems.map((candidate) => {
    const match = locked.find(
      (item) => !usedIds.has(item.id) && norm(item.name) === norm(candidate.name),
    );
    if (!match) return candidate;
    usedIds.add(match.id);
    return match;
  });

  for (const item of locked) {
    if (!usedIds.has(item.id)) merged.push(item);
  }
  return merged;
}

/** True when every non-tweak item is from label, own food, database, or entered by hand. */
export function isExactMeal(items: readonly MealItem[]): boolean {
  const foods = items.filter((item) => !item.matchedFoodId?.startsWith('sg-mod-'));
  if (foods.length === 0) return false;
  return foods.every(
    (item) =>
      Boolean(item.manualOverride) ||
      item.uncertaintyPct === 0 ||
      (EXACT_SOURCES.has(item.source) && item.uncertaintyPct < 10),
  );
}

/** Exact decimal sum across items, avoiding floating-point drift. */
export function sumItemField(
  items: readonly MealItem[],
  field: 'calories' | 'proteinG' | 'carbsG' | 'fatG',
): number {
  return cleanDecimal(items.reduce((sum, item) => sum + (Number.isFinite(item[field]) ? item[field] : 0), 0));
}

/** Names a meal built food by food: "Kaya toast", "Kaya toast and kopi", "Kaya toast + 2 more". */
export function mealTitleFor(items: readonly Pick<MealItem, 'name'>[]): string {
  const [first, second] = items;
  if (!first) return '';
  if (items.length === 1) return first.name;
  if (items.length === 2) return `${first.name} and ${second.name.charAt(0).toLowerCase()}${second.name.slice(1)}`;
  return `${first.name} + ${items.length - 1} more`;
}
