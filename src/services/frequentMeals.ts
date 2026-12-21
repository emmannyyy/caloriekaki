/**
 * Frequent meals ("log again") + user-created reusable foods.
 * Custom foods persist via expo-secure-store with an in-memory fallback
 * for Node / Jest.
 */
import type { MealItem, MealLog, MealType, SgFoodItem } from '../types';

export interface FrequentMealSuggestion {
  key: string; // normalized title
  title: string;
  mealType: MealType;
  items: MealItem[]; // template from the most recent log
  totalCalories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  count: number;
  lastLoggedAt: string;
  score: number;
}

function normalizeTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const RECENCY_WINDOW_DAYS = 30;

/**
 * Dedupe by normalized title, score `frequency * 2 + recencyBoost`
 * (recencyBoost 0..3, linearly decaying over 30 days from the latest log),
 * return the top `limit`. The template (items, macros, mealType) comes from
 * the most recent log of that meal.
 */
export function getFrequentMeals(meals: MealLog[], limit = 6, now: Date = new Date()): FrequentMealSuggestion[] {
  const groups = new Map<string, { latest: MealLog; count: number }>();
  for (const meal of meals) {
    if (!meal || typeof meal.title !== 'string') continue;
    const key = normalizeTitle(meal.title);
    if (!key) continue;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { latest: meal, count: 1 });
    } else {
      group.count++;
      if (meal.loggedAt > group.latest.loggedAt) group.latest = meal;
    }
  }

  const nowMs = now.getTime();
  const out: FrequentMealSuggestion[] = [];
  for (const [key, { latest, count }] of groups) {
    const ageDays = Math.max(0, (nowMs - new Date(latest.loggedAt).getTime()) / 86_400_000);
    const recencyBoost = Number.isFinite(ageDays) ? Math.max(0, 3 * (1 - ageDays / RECENCY_WINDOW_DAYS)) : 0;
    out.push({
      key,
      title: latest.title,
      mealType: latest.mealType,
      items: latest.items,
      totalCalories: latest.totalCalories,
      proteinG: latest.totalProteinG,
      carbsG: latest.totalCarbsG,
      fatG: latest.totalFatG,
      count,
      lastLoggedAt: latest.loggedAt,
      score: count * 2 + recencyBoost,
    });
  }

  out.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.lastLoggedAt < b.lastLoggedAt ? 1 : a.lastLoggedAt > b.lastLoggedAt ? -1 : 0));
  const safe = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 6;
  return out.slice(0, safe);
}

/* --------------------------- custom foods store -------------------------- */

const STORE_KEY = 'caloriekaki.custom_foods';
const CHUNK = 1800;
const memory = new Map<string, string>();

type SecureStoreModule = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

async function loadSecureStore(): Promise<SecureStoreModule | null> {
  try {
    const mod = (await import('expo-secure-store')) as Partial<SecureStoreModule>;
    if (typeof mod.getItemAsync === 'function' && typeof mod.setItemAsync === 'function' && typeof mod.deleteItemAsync === 'function') {
      return mod as SecureStoreModule;
    }
  } catch {
    // Node / Jest: no native module.
  }
  return null;
}

async function readChunked(key: string): Promise<string | null> {
  const store = await loadSecureStore();
  if (store) {
    try {
      const count = parseInt((await store.getItemAsync(`${key}.n`)) ?? '0', 10) || 0;
      if (count > 0) {
        let out = '';
        for (let i = 0; i < count; i++) out += (await store.getItemAsync(`${key}.${i}`)) ?? '';
        return out;
      }
    } catch {
      // fall through
    }
  }
  return memory.get(key) ?? null;
}

async function writeChunked(key: string, value: string): Promise<void> {
  const store = await loadSecureStore();
  if (store) {
    try {
      const oldCount = parseInt((await store.getItemAsync(`${key}.n`)) ?? '0', 10) || 0;
      const chunks: string[] = [];
      for (let i = 0; i < value.length; i += CHUNK) chunks.push(value.slice(i, i + CHUNK));
      for (let i = 0; i < chunks.length; i++) await store.setItemAsync(`${key}.${i}`, chunks[i]);
      for (let i = chunks.length; i < oldCount; i++) await store.deleteItemAsync(`${key}.${i}`);
      await store.setItemAsync(`${key}.n`, String(chunks.length));
      memory.delete(key);
      return;
    } catch {
      // fall through
    }
  }
  memory.set(key, value);
}

function isCustomFood(value: unknown): value is SgFoodItem {
  const v = value as SgFoodItem;
  return !!v && typeof v.id === 'string' && typeof v.name === 'string' && typeof v.calories === 'number' && v.source === 'user_custom';
}

export async function listCustomFoods(): Promise<SgFoodItem[]> {
  const raw = await readChunked(STORE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isCustomFood) : [];
  } catch {
    return [];
  }
}

export interface CustomFoodInput {
  name: string;
  calories: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  servingDesc?: string;
  servingGrams?: number;
  aliases?: string[];
  category?: string;
}

const nonNeg = (n: number | undefined): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : 0);

export async function addCustomFood(input: CustomFoodInput): Promise<SgFoodItem> {
  const name = (input.name ?? '').trim();
  if (!name) throw new Error('Custom food needs a name.');
  if (!Number.isFinite(input.calories) || input.calories < 0) throw new Error('Custom food needs valid calories.');
  const food: SgFoodItem = {
    id: `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    aliases: (input.aliases ?? []).map((a) => a.trim()).filter(Boolean),
    category: input.category?.trim() || 'My foods',
    servingDesc: input.servingDesc?.trim() || '1 serving',
    servingGrams: nonNeg(input.servingGrams),
    calories: Math.round(input.calories),
    proteinG: nonNeg(input.proteinG),
    carbsG: nonNeg(input.carbsG),
    fatG: nonNeg(input.fatG),
    source: 'user_custom',
  };
  const foods = await listCustomFoods();
  foods.unshift(food);
  await writeChunked(STORE_KEY, JSON.stringify(foods));
  return food;
}

export async function deleteCustomFood(id: string): Promise<SgFoodItem[]> {
  const next = (await listCustomFoods()).filter((food) => food.id !== id);
  await writeChunked(STORE_KEY, JSON.stringify(next));
  return next;
}
