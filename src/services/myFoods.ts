/**
 * Saved own foods ("My foods") and last-used portion amounts.
 * Shares the `caloriekaki.custom_foods` key with frequentMeals.ts so
 * previously saved custom foods carry over seamlessly.
 */
import type { SgFoodItem } from '../types';
import { cleanDecimal, formatNumber, type PortionChoice, type ServingMode } from './portionMath';

export const MY_FOODS_STORE_KEY = 'caloriekaki.custom_foods';
export const LAST_AMOUNTS_STORE_KEY = 'caloriekaki.last_amounts';
const CHUNK = 1800;
const MAX_LAST_AMOUNTS = 200;

export interface LastAmountEntry extends PortionChoice {
  updatedAt: number;
}

export interface MyFoodsStoreAdapter {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  deleteItem: (key: string) => Promise<void>;
}

const memory = new Map<string, string>();

const memoryAdapter: MyFoodsStoreAdapter = {
  getItem: async (key) => memory.get(key) ?? null,
  setItem: async (key, value) => {
    memory.set(key, value);
  },
  deleteItem: async (key) => {
    memory.delete(key);
  },
};

async function loadSecureStoreAdapter(): Promise<MyFoodsStoreAdapter | null> {
  try {
    const mod = (await import('expo-secure-store')) as {
      getItemAsync?: (key: string) => Promise<string | null>;
      setItemAsync?: (key: string, value: string) => Promise<void>;
      deleteItemAsync?: (key: string) => Promise<void>;
    };
    if (
      typeof mod.getItemAsync === 'function' &&
      typeof mod.setItemAsync === 'function' &&
      typeof mod.deleteItemAsync === 'function'
    ) {
      return {
        getItem: mod.getItemAsync,
        setItem: mod.setItemAsync,
        deleteItem: mod.deleteItemAsync,
      };
    }
  } catch {
    // Node / Jest: no native module.
  }
  return null;
}

async function resolveAdapter(custom?: MyFoodsStoreAdapter): Promise<MyFoodsStoreAdapter> {
  if (custom) return custom;
  return (await loadSecureStoreAdapter()) ?? memoryAdapter;
}

async function readChunked(key: string, custom?: MyFoodsStoreAdapter): Promise<string | null> {
  const adapter = await resolveAdapter(custom);
  try {
    const count = parseInt((await adapter.getItem(`${key}.n`)) ?? '0', 10) || 0;
    if (count > 0) {
      let out = '';
      for (let i = 0; i < count; i += 1) out += (await adapter.getItem(`${key}.${i}`)) ?? '';
      return out;
    }
    if (custom) return await adapter.getItem(key);
  } catch {
    // Fall through to memory fallback.
  }
  return custom ? null : memory.get(key) ?? null;
}

async function writeChunked(key: string, value: string, custom?: MyFoodsStoreAdapter): Promise<void> {
  const adapter = await resolveAdapter(custom);
  try {
    const oldCount = parseInt((await adapter.getItem(`${key}.n`)) ?? '0', 10) || 0;
    const chunks: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK) chunks.push(value.slice(i, i + CHUNK));
    for (let i = 0; i < chunks.length; i += 1) await adapter.setItem(`${key}.${i}`, chunks[i]);
    for (let i = chunks.length; i < oldCount; i += 1) await adapter.deleteItem(`${key}.${i}`);
    await adapter.setItem(`${key}.n`, String(chunks.length));
    if (!custom) memory.delete(key);
    return;
  } catch {
    if (custom) return;
  }
  memory.set(key, value);
}

async function deleteChunked(key: string, custom?: MyFoodsStoreAdapter): Promise<void> {
  const adapter = await resolveAdapter(custom);
  try {
    const oldCount = parseInt((await adapter.getItem(`${key}.n`)) ?? '0', 10) || 0;
    for (let i = 0; i < oldCount; i += 1) {
      await adapter.deleteItem(`${key}.${i}`).catch(() => {});
    }
    await adapter.deleteItem(`${key}.n`).catch(() => {});
    await adapter.deleteItem(key).catch(() => {});
  } catch {
    // Still clear memory fallback.
  }
  if (!custom) {
    memory.delete(key);
    memory.delete(`${key}.n`);
  }
}

export interface MyFoodInput {
  name: string;
  calories: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  servingMode?: ServingMode;
  servingDesc?: string;
  servingGrams?: number;
  aliases?: string[];
  category?: string;
}

function isValidMyFood(value: unknown): value is SgFoodItem {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<SgFoodItem>;
  return (
    typeof v.id === 'string' &&
    v.id.length > 0 &&
    typeof v.name === 'string' &&
    v.name.trim().length > 0 &&
    typeof v.calories === 'number' &&
    Number.isFinite(v.calories) &&
    v.calories >= 0 &&
    v.source === 'user_custom'
  );
}

function nonNegDecimal(n: number | undefined): number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? cleanDecimal(n) : 0;
}

function buildFoodRecord(id: string, input: MyFoodInput): SgFoodItem {
  const name = (input.name ?? '').trim();
  if (!name) throw new Error('Enter a food name.');
  if (typeof input.calories !== 'number' || !Number.isFinite(input.calories) || input.calories < 0) {
    throw new Error('Calories must be 0 or more.');
  }
  const servingMode: ServingMode = input.servingMode === 'per_100g' ? 'per_100g' : 'serving';
  const servingGrams = servingMode === 'per_100g' ? 100 : nonNegDecimal(input.servingGrams);
  const servingDesc =
    input.servingDesc?.trim() ||
    (servingMode === 'per_100g'
      ? '100 g'
      : servingGrams > 0
        ? `${formatNumber(servingGrams)} g`
        : '1 serving');

  return {
    id,
    name,
    aliases: (input.aliases ?? []).map((a) => a.trim()).filter(Boolean),
    category: input.category?.trim() || 'My foods',
    servingDesc,
    servingGrams,
    calories: cleanDecimal(input.calories),
    proteinG: nonNegDecimal(input.proteinG),
    carbsG: nonNegDecimal(input.carbsG),
    fatG: nonNegDecimal(input.fatG),
    source: 'user_custom',
  };
}

export async function listMyFoods(adapter?: MyFoodsStoreAdapter): Promise<SgFoodItem[]> {
  const raw = await readChunked(MY_FOODS_STORE_KEY, adapter);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidMyFood).map((food) => ({
      ...food,
      aliases: Array.isArray(food.aliases) ? food.aliases.filter((a) => typeof a === 'string') : [],
      category: typeof food.category === 'string' && food.category.trim() ? food.category : 'My foods',
      servingDesc: typeof food.servingDesc === 'string' && food.servingDesc.trim() ? food.servingDesc : '1 serving',
      servingGrams: typeof food.servingGrams === 'number' && Number.isFinite(food.servingGrams) && food.servingGrams >= 0 ? cleanDecimal(food.servingGrams) : 0,
      calories: cleanDecimal(food.calories),
      proteinG: nonNegDecimal(food.proteinG),
      carbsG: nonNegDecimal(food.carbsG),
      fatG: nonNegDecimal(food.fatG),
    }));
  } catch {
    return [];
  }
}

export async function saveMyFood(
  input: MyFoodInput,
  adapter?: MyFoodsStoreAdapter,
): Promise<SgFoodItem> {
  const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const food = buildFoodRecord(id, input);
  const foods = await listMyFoods(adapter);
  foods.unshift(food);
  await writeChunked(MY_FOODS_STORE_KEY, JSON.stringify(foods), adapter);
  return food;
}

export async function updateMyFood(
  id: string,
  input: MyFoodInput,
  adapter?: MyFoodsStoreAdapter,
): Promise<SgFoodItem | null> {
  const foods = await listMyFoods(adapter);
  const index = foods.findIndex((food) => food.id === id);
  if (index === -1) return null;
  const updated = buildFoodRecord(id, input);
  foods[index] = updated;
  await writeChunked(MY_FOODS_STORE_KEY, JSON.stringify(foods), adapter);
  return updated;
}

export async function deleteMyFood(
  id: string,
  adapter?: MyFoodsStoreAdapter,
): Promise<SgFoodItem[]> {
  const next = (await listMyFoods(adapter)).filter((food) => food.id !== id);
  await writeChunked(MY_FOODS_STORE_KEY, JSON.stringify(next), adapter);
  return next;
}

export function searchMyFoods(foods: readonly SgFoodItem[], query: string): SgFoodItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...foods];
  const tokens = needle.split(/\s+/).filter(Boolean);
  return foods.filter((food) => {
    const haystack = [food.name, food.category, ...(food.aliases ?? [])].join(' ').toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}

/* -------------------------- Last-used portion amounts ---------------------- */

function isValidLastAmount(value: unknown): value is LastAmountEntry {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<LastAmountEntry>;
  return (
    (v.mode === 'grams' || v.mode === 'servings') &&
    typeof v.amount === 'number' &&
    Number.isFinite(v.amount) &&
    v.amount > 0
  );
}

export async function listLastAmounts(
  adapter?: MyFoodsStoreAdapter,
): Promise<Record<string, LastAmountEntry>> {
  const raw = await readChunked(LAST_AMOUNTS_STORE_KEY, adapter);
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, LastAmountEntry> = {};
    for (const [id, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (isValidLastAmount(entry)) {
        clean[id] = {
          mode: entry.mode,
          amount: cleanDecimal(entry.amount),
          updatedAt: typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt) ? entry.updatedAt : 0,
        };
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export async function getLastAmount(
  foodId: string,
  adapter?: MyFoodsStoreAdapter,
): Promise<PortionChoice | null> {
  const all = await listLastAmounts(adapter);
  const hit = all[foodId];
  return hit ? { mode: hit.mode, amount: hit.amount } : null;
}

export async function recordLastAmount(
  foodId: string,
  choice: PortionChoice,
  adapter?: MyFoodsStoreAdapter,
  now = Date.now(),
): Promise<Record<string, LastAmountEntry>> {
  if (!foodId || !Number.isFinite(choice.amount) || choice.amount <= 0) {
    return listLastAmounts(adapter);
  }
  const all = await listLastAmounts(adapter);
  all[foodId] = {
    mode: choice.mode,
    amount: cleanDecimal(choice.amount),
    updatedAt: now,
  };
  const entries = Object.entries(all).sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  const trimmed = Object.fromEntries(entries.slice(0, MAX_LAST_AMOUNTS));
  await writeChunked(LAST_AMOUNTS_STORE_KEY, JSON.stringify(trimmed), adapter);
  return trimmed;
}

export async function clearMyFoodsData(adapter?: MyFoodsStoreAdapter): Promise<void> {
  await Promise.all([
    deleteChunked(MY_FOODS_STORE_KEY, adapter),
    deleteChunked(LAST_AMOUNTS_STORE_KEY, adapter),
  ]);
}
