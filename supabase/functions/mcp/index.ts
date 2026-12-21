// @ts-nocheck
/**
 * CalorieKaki MCP server + REST API — Supabase Edge Function (Deno) entrypoint.
 *
 * All protocol logic lives in the pure, Jest-tested `./handler.ts`.
 * This file only supplies the Supabase-backed `McpBackendStore` and starts
 * `Deno.serve`.
 *
 * Required env (automatically provided by Supabase Edge Functions):
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY)
 *   SUPABASE_ANON_KEY (or SUPABASE_PUBLISHABLE_KEY)
 */

import {
  createMcpHandler,
  type ApiTokenRecord,
  type HabitLogRecord,
  type HabitRecord,
  type McpBackendStore,
  type MealItem,
  type MealRecord,
  type SgFoodRecord,
  type WorkoutRecord,
} from './handler.ts';

const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/+$/, '');
const SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
  Deno.env.get('SUPABASE_SECRET_KEY') ??
  '';
const ANON_KEY =
  Deno.env.get('SUPABASE_ANON_KEY') ??
  Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ??
  SERVICE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  throw new Error(
    'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable',
  );
}

function serviceHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function rest(path: string, init: RequestInit = {}): Promise<any> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: serviceHeaders(init.headers as Record<string, string> | undefined),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `Supabase REST ${init.method ?? 'GET'} ${path.split('?')[0]} failed (${response.status}): ${text.slice(0, 300)}`,
    );
  }
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

function optionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/* ------------------------------ row mappers ------------------------------- */

function mapFood(row: any): SgFoodRecord {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    aliases: Array.isArray(row.aliases) ? row.aliases : [],
    category: String(row.category ?? ''),
    servingDesc: String(row.serving_desc ?? ''),
    servingGrams: Number(row.serving_grams ?? 0),
    calories: Number(row.calories ?? 0),
    proteinG: Number(row.protein_g ?? 0),
    carbsG: Number(row.carbs_g ?? 0),
    fatG: Number(row.fat_g ?? 0),
    ...(optionalNumber(row.fiber_g) !== undefined
      ? { fiberG: optionalNumber(row.fiber_g) }
      : {}),
    ...(optionalNumber(row.sodium_mg) !== undefined
      ? { sodiumMg: optionalNumber(row.sodium_mg) }
      : {}),
    ...(optionalNumber(row.sugar_g) !== undefined
      ? { sugarG: optionalNumber(row.sugar_g) }
      : {}),
    source: String(row.source ?? 'hpb_sg_foodid'),
    ...(row.chain_name ? { chainName: String(row.chain_name) } : {}),
    ...(row.source_url ? { sourceUrl: String(row.source_url) } : {}),
  };
}

function mapToken(row: any): ApiTokenRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    ...(row.label ? { label: String(row.label) } : {}),
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
    revokedAt: row.revoked_at ?? null,
  };
}

function mapMeal(row: any): MealRecord {
  let items: MealItem[] = [];
  const rawItems = row.items_json;
  if (Array.isArray(rawItems)) {
    items = rawItems as MealItem[];
  } else if (typeof rawItems === 'string') {
    try {
      const parsed = JSON.parse(rawItems);
      if (Array.isArray(parsed)) items = parsed as MealItem[];
    } catch {
      items = [];
    }
  }
  return {
    id: String(row.id),
    loggedAt: String(row.logged_at),
    dateKey: String(row.date_key),
    mealType: row.meal_type,
    title: String(row.title ?? ''),
    ...(row.photo_url ? { photoUrl: String(row.photo_url) } : {}),
    ...(row.notes ? { notes: String(row.notes) } : {}),
    totalCalories: Number(row.total_calories ?? 0),
    totalProteinG: Number(row.total_protein_g ?? 0),
    totalCarbsG: Number(row.total_carbs_g ?? 0),
    totalFatG: Number(row.total_fat_g ?? 0),
    uncertaintyPct: Number(row.uncertainty_pct ?? 0),
    aiProvider: row.ai_provider,
    aiModel: String(row.ai_model ?? ''),
    items,
  };
}

function mapHabit(row: any): HabitRecord {
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    icon: String(row.icon ?? ''),
    targetCount: Number(row.target_count ?? 1),
    unit: String(row.unit ?? ''),
    color: String(row.color ?? ''),
    sortOrder: Number(row.sort_order ?? 0),
    archived: Boolean(row.archived),
  };
}

function mapHabitLog(row: any): HabitLogRecord {
  return {
    id: String(row.id),
    habitId: String(row.habit_id),
    dateKey: String(row.date_key),
    count: Number(row.count ?? 0),
    updatedAt: String(row.updated_at),
  };
}

function mapWorkout(row: any): WorkoutRecord {
  let exercisesJson: string | undefined;
  if (row.exercises_json !== null && row.exercises_json !== undefined) {
    exercisesJson =
      typeof row.exercises_json === 'string'
        ? row.exercises_json
        : JSON.stringify(row.exercises_json);
  }
  return {
    id: String(row.id),
    loggedAt: String(row.logged_at),
    dateKey: String(row.date_key),
    title: String(row.title ?? ''),
    activityType: row.activity_type ?? 'other',
    durationMin: Number(row.duration_min ?? 0),
    caloriesBurned: Number(row.calories_burned ?? 0),
    ...(row.photo_url ? { photoUrl: String(row.photo_url) } : {}),
    ...(exercisesJson ? { exercisesJson } : {}),
  };
}

/* ----------------------------- backend store ------------------------------ */

const store: McpBackendStore = {
  async findApiTokenByHash(tokenHash: string) {
    const rows = await rest(
      `api_tokens?token_hash=eq.${enc(tokenHash)}&select=id,user_id,label,scopes,revoked_at&limit=1`,
    );
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return mapToken(rows[0]);
  },

  async touchApiToken(tokenId: string) {
    await rest(`api_tokens?id=eq.${enc(tokenId)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ last_used_at: new Date().toISOString() }),
    });
  },

  async verifySupabaseJwt(jwt: string) {
    try {
      const response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: ANON_KEY,
          Authorization: `Bearer ${jwt}`,
        },
      });
      if (!response.ok) return null;
      const user = await response.json();
      if (!user || typeof user.id !== 'string') return null;
      return { userId: user.id };
    } catch {
      return null;
    }
  },

  async searchSgFoods(input) {
    const rows = await rest('rpc/search_sg_foods', {
      method: 'POST',
      body: JSON.stringify({
        p_query: input.query,
        p_chain: input.chain ?? null,
        p_limit: input.limit,
      }),
    });
    return Array.isArray(rows) ? rows.map(mapFood) : [];
  },

  async insertMeal(meal) {
    await rest('meals', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        id: meal.id,
        user_id: meal.userId,
        logged_at: meal.loggedAt,
        date_key: meal.dateKey,
        meal_type: meal.mealType,
        title: meal.title,
        photo_url: meal.photoUrl ?? null,
        notes: meal.notes ?? null,
        total_calories: meal.totalCalories,
        total_protein_g: meal.totalProteinG,
        total_carbs_g: meal.totalCarbsG,
        total_fat_g: meal.totalFatG,
        uncertainty_pct: meal.uncertaintyPct,
        ai_provider: meal.aiProvider,
        ai_model: meal.aiModel,
        items_json: meal.items,
      }),
    });
  },

  async listMealsByDate(userId, dateKey) {
    const rows = await rest(
      `meals?user_id=eq.${enc(userId)}&date_key=eq.${enc(dateKey)}&select=*&order=logged_at.asc`,
    );
    return Array.isArray(rows) ? rows.map(mapMeal) : [];
  },

  async listMealDateKeys(userId) {
    const rows = await rest(
      `meals?user_id=eq.${enc(userId)}&select=date_key&order=date_key.desc`,
    );
    if (!Array.isArray(rows)) return [];
    const unique = new Set<string>();
    for (const row of rows) {
      if (row && typeof row.date_key === 'string') unique.add(row.date_key);
    }
    return Array.from(unique);
  },

  async listAllMeals(userId) {
    const rows = await rest(
      `meals?user_id=eq.${enc(userId)}&select=*&order=logged_at.asc`,
    );
    return Array.isArray(rows) ? rows.map(mapMeal) : [];
  },

  async getGoals(userId) {
    const rows = await rest(
      `profiles?id=eq.${enc(userId)}&select=goals_json&limit=1`,
    );
    if (!Array.isArray(rows) || rows.length === 0) return null;
    let goals = rows[0].goals_json;
    if (typeof goals === 'string') {
      try {
        goals = JSON.parse(goals);
      } catch {
        goals = null;
      }
    }
    return goals && typeof goals === 'object' && !Array.isArray(goals)
      ? goals
      : null;
  },

  async listHabits(userId) {
    const rows = await rest(
      `habits?user_id=eq.${enc(userId)}&select=*&order=sort_order.asc,name.asc`,
    );
    return Array.isArray(rows) ? rows.map(mapHabit) : [];
  },

  async getHabitLog(userId, habitId, dateKey) {
    const rows = await rest(
      `habit_logs?user_id=eq.${enc(userId)}&habit_id=eq.${enc(habitId)}&date_key=eq.${enc(dateKey)}&select=*&limit=1`,
    );
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return mapHabitLog(rows[0]);
  },

  async upsertHabitLog(input) {
    const patched = await rest(
      `habit_logs?user_id=eq.${enc(input.userId)}&habit_id=eq.${enc(input.habitId)}&date_key=eq.${enc(input.dateKey)}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          count: input.count,
          updated_at: input.updatedAt,
        }),
      },
    );
    if (Array.isArray(patched) && patched.length > 0) {
      return mapHabitLog(patched[0]);
    }

    const inserted = await rest('habit_logs', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        id: input.id,
        user_id: input.userId,
        habit_id: input.habitId,
        date_key: input.dateKey,
        count: input.count,
        updated_at: input.updatedAt,
      }),
    });
    const row = Array.isArray(inserted) ? inserted[0] : inserted;
    return mapHabitLog(row);
  },

  async listAllHabitLogs(userId) {
    const rows = await rest(
      `habit_logs?user_id=eq.${enc(userId)}&select=*&order=updated_at.asc`,
    );
    return Array.isArray(rows) ? rows.map(mapHabitLog) : [];
  },

  async listWorkouts(userId) {
    const rows = await rest(
      `workouts?user_id=eq.${enc(userId)}&select=*&order=logged_at.asc`,
    );
    return Array.isArray(rows) ? rows.map(mapWorkout) : [];
  },
};

Deno.serve(createMcpHandler(store));
