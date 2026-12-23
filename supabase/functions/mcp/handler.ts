/**
 * Otterly Fit MCP server + REST API handler.
 *
 * This module is intentionally free of Deno / Supabase runtime imports so the
 * exact production protocol handler can be exercised in Jest (Node 20+) with
 * real Web `Request` / `Response` objects and an injected backend store.
 *
 * Routes:
 *   POST /mcp                 Streamable HTTP MCP (JSON-RPC 2.0)
 *   GET  /api/summary         Daily nutrition summary
 *   POST /api/meals           Log a meal
 *   GET  /api/foods?q=...     Search the Singapore food database
 *   POST /api/habits/log      Increment / adjust a habit log
 *   GET  /api/export          Export all user data (json | csv)
 *
 * The handler also tolerates the Supabase Edge Function prefix, e.g.
 * `/functions/v1/mcp`, `/functions/v1/mcp/api/summary`.
 */

export type Tier = 'byok_free' | 'paid_pro';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type FoodSource =
  | 'hpb_sg_foodid'
  | 'sg_chain'
  | 'open_food_facts'
  | 'ai_estimate'
  | 'user_custom';
export type AiProviderMode =
  | 'gemini_byok'
  | 'deepseek_byok'
  | 'openrouter_paid'
  | 'local_heuristic';

export interface MealReminderConfig {
  enabled: boolean;
  hour: number;
  minute: number;
}

export interface DailyGoals {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl: number;
  goalMode: 'cut' | 'maintain' | 'bulk';
  reminders: {
    breakfast: MealReminderConfig;
    lunch: MealReminderConfig;
    dinner: MealReminderConfig;
  };
}

export interface SgFoodRecord {
  id: string;
  name: string;
  aliases: string[];
  category: string;
  servingDesc: string;
  servingGrams: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG?: number;
  sodiumMg?: number;
  sugarG?: number;
  source: string;
  chainName?: string;
  sourceUrl?: string;
}

export interface MealItem {
  id: string;
  name: string;
  matchedFoodId?: string;
  portionLabel: string;
  portionMultiplier: number;
  grams: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG?: number;
  sodiumMg?: number;
  source: FoodSource;
  sourceLabel: string;
  confidence: number;
  uncertaintyPct: number;
}

export interface MealRecord {
  id: string;
  loggedAt: string;
  dateKey: string;
  mealType: MealType;
  title: string;
  photoUrl?: string;
  notes?: string;
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  uncertaintyPct: number;
  aiProvider: AiProviderMode;
  aiModel: string;
  items: MealItem[];
}

export interface HabitRecord {
  id: string;
  name: string;
  icon: string;
  targetCount: number;
  unit: string;
  color: string;
  sortOrder: number;
  archived: boolean;
}

export interface HabitLogRecord {
  id: string;
  habitId: string;
  dateKey: string;
  count: number;
  updatedAt: string;
}

export interface WorkoutRecord {
  id: string;
  loggedAt: string;
  dateKey: string;
  title: string;
  activityType: 'run' | 'gym' | 'walk' | 'cycle' | 'other';
  durationMin: number;
  caloriesBurned: number;
  photoUrl?: string;
  exercisesJson?: string;
}

export interface DailySummary {
  dateKey: string;
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  mealCount: number;
  goals: DailyGoals;
  streakDays: number;
  meals: MealRecord[];
}

export interface ExportBundle {
  schemaVersion: '1.0.0';
  app: 'Otterly Fit';
  exportedAt: string;
  goals: DailyGoals;
  meals: MealRecord[];
  habits: HabitRecord[];
  habitLogs: HabitLogRecord[];
  workouts: WorkoutRecord[];
}

export interface ApiTokenRecord {
  id: string;
  userId: string;
  label?: string;
  scopes?: string[];
  revokedAt?: string | null;
}

export interface AuthContext {
  userId: string;
  authType: 'api_token' | 'jwt';
  tokenId?: string;
  scopes?: string[];
}

export interface McpBackendStore {
  /** Hashed-token lookup against public.api_tokens.token_hash. */
  findApiTokenByHash(tokenHash: string): Promise<ApiTokenRecord | null>;
  /** Best-effort update of api_tokens.last_used_at. */
  touchApiToken?(tokenId: string): Promise<void>;
  /** Validates a Supabase Auth JWT (via auth.users / auth/v1/user). */
  verifySupabaseJwt(jwt: string): Promise<{ userId: string } | null>;

  searchSgFoods(input: {
    query: string;
    chain?: string;
    limit: number;
  }): Promise<SgFoodRecord[]>;

  insertMeal(meal: MealRecord & { userId: string }): Promise<void>;
  listMealsByDate(userId: string, dateKey: string): Promise<MealRecord[]>;
  listMealDateKeys(userId: string): Promise<string[]>;
  listAllMeals(userId: string): Promise<MealRecord[]>;

  getGoals(userId: string): Promise<Partial<DailyGoals> | null>;

  listHabits(userId: string): Promise<HabitRecord[]>;
  getHabitLog(
    userId: string,
    habitId: string,
    dateKey: string,
  ): Promise<HabitLogRecord | null>;
  upsertHabitLog(input: {
    id: string;
    userId: string;
    habitId: string;
    dateKey: string;
    count: number;
    updatedAt: string;
  }): Promise<HabitLogRecord>;
  listAllHabitLogs(userId: string): Promise<HabitLogRecord[]>;

  listWorkouts(userId: string): Promise<WorkoutRecord[]>;
}

export interface McpHandlerOptions {
  /** Injectable clock for deterministic tests. Defaults to () => new Date(). */
  now?: () => Date;
}

export interface ToolError {
  code: string;
  message: string;
  status: number;
  details?: Record<string, unknown>;
}

export type ToolExecutionResult =
  | { ok: true; payload: unknown; text: string }
  | { ok: false; error: ToolError };

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

/* ------------------------------ constants -------------------------------- */

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

export const MCP_SERVER_INFO = {
  name: 'caloriekaki',
  version: '1.0.0',
} as const;

export const SUPPORTED_MCP_PROTOCOL_VERSIONS = [
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
] as const;

export const DEFAULT_MCP_PROTOCOL_VERSION = '2025-03-26';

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

const VALID_MEAL_TYPES: readonly MealType[] = [
  'breakfast',
  'lunch',
  'dinner',
  'snack',
];

const VALID_FOOD_SOURCES: readonly FoodSource[] = [
  'hpb_sg_foodid',
  'sg_chain',
  'open_food_facts',
  'ai_estimate',
  'user_custom',
];

const VALID_AI_PROVIDERS: readonly AiProviderMode[] = [
  'gemini_byok',
  'deepseek_byok',
  'openrouter_paid',
  'local_heuristic',
];

export const TOOL_DEFINITIONS = [
  {
    name: 'search_sg_food',
    description:
      'Search the Singapore food database (HPB local favourites, hawker classics, and chain menu items) using fuzzy trigram matching on names and aliases. Returns per-serving calories and macros.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Food name, dish, or local alias, e.g. "chicken rice", "kopi o kosong", "economic bee hoon".',
        },
        chain: {
          type: 'string',
          description:
            'Optional chain name filter, e.g. "Koufu", "Subway", "Toast Box".',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          default: 10,
          description: 'Maximum number of matches to return (1-50).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'log_meal',
    description:
      'Log a meal (with one or more food items) for the authenticated user. Totals are computed from the items and saved under the Singapore date key.',
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Short meal title, e.g. "Chicken Rice Lunch".',
        },
        meal_type: {
          type: 'string',
          enum: ['breakfast', 'lunch', 'dinner', 'snack'],
          description: 'Meal slot.',
        },
        items: {
          type: 'array',
          minItems: 1,
          description: 'Food items in the meal.',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Food name.' },
              portion_label: {
                type: 'string',
                description: 'Human readable portion, e.g. "1 plate".',
              },
              portion_multiplier: { type: 'number', default: 1 },
              grams: { type: 'number' },
              calories: { type: 'number', description: 'Calories (kcal).' },
              protein_g: { type: 'number' },
              carbs_g: { type: 'number' },
              fat_g: { type: 'number' },
              fiber_g: { type: 'number' },
              sodium_mg: { type: 'number' },
              matched_food_id: { type: 'string' },
              source: {
                type: 'string',
                enum: [
                  'hpb_sg_foodid',
                  'sg_chain',
                  'open_food_facts',
                  'ai_estimate',
                  'user_custom',
                ],
              },
              source_label: { type: 'string' },
              confidence: { type: 'number', description: '0..1' },
              uncertainty_pct: { type: 'number', description: 'e.g. 5..10' },
            },
            required: ['name'],
          },
        },
        date_key: {
          type: 'string',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description: 'Singapore date key (YYYY-MM-DD). Defaults to today.',
        },
        notes: { type: 'string' },
        photo_url: { type: 'string' },
      },
      required: ['title', 'meal_type', 'items'],
    },
  },
  {
    name: 'get_daily_summary',
    description:
      'Get the nutrition summary for a Singapore date: total calories/macros, meal count, daily goals, streak, and logged meals.',
    inputSchema: {
      type: 'object',
      properties: {
        date_key: {
          type: 'string',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description: 'Singapore date key (YYYY-MM-DD). Defaults to today.',
        },
      },
    },
  },
  {
    name: 'log_habit',
    description:
      'Increment (or adjust) a daily habit count by id or habit name for the authenticated user.',
    inputSchema: {
      type: 'object',
      properties: {
        habit_name_or_id: {
          type: 'string',
          description:
            'Habit id (e.g. "habit-water") or habit name (e.g. "Drink 2.5L Water").',
        },
        delta: {
          type: 'integer',
          default: 1,
          description: 'Amount to add to the count (default 1, may be negative).',
        },
        date_key: {
          type: 'string',
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          description: 'Singapore date key (YYYY-MM-DD). Defaults to today.',
        },
      },
      required: ['habit_name_or_id'],
    },
  },
  {
    name: 'get_goals',
    description:
      'Get the authenticated user’s daily nutrition goals (calories, macros, water, goal mode, and meal reminders).',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'export_data',
    description:
      'Export all of the authenticated user’s Otterly Fit data (goals, meals, habits, habit logs, workouts) as a JSON bundle or as meals CSV.',
    inputSchema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['json', 'csv'],
          default: 'json',
          description: 'Export format.',
        },
      },
      required: ['format'],
    },
  },
] as const;

/* ------------------------------- helpers ---------------------------------- */

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function readNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function readTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function firstDefined(...values: unknown[]): unknown {
  for (const value of values) {
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

let fallbackIdCounter = 0;

function createId(prefix: string): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') {
    return `${prefix}-${c.randomUUID()}`;
  }
  fallbackIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackIdCounter}`;
}

/** SHA-256 hex digest of the full bearer token (e.g. `ck_live_...`). */
export async function hashApiToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Returns the Singapore-time (UTC+8) date key as YYYY-MM-DD. */
export function getSgtDateKey(date: Date = new Date()): string {
  return new Date(date.getTime() + SGT_OFFSET_MS).toISOString().slice(0, 10);
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utc = Date.UTC(year, month - 1, day) + deltaDays * 24 * 60 * 60 * 1000;
  return new Date(utc).toISOString().slice(0, 10);
}

function computeStreak(dateKeys: Iterable<string>, todayDateKey: string): number {
  const logged = new Set(dateKeys);
  // Keep the streak alive through today even if today has not been logged yet.
  let cursor = logged.has(todayDateKey)
    ? todayDateKey
    : addDaysToDateKey(todayDateKey, -1);
  let streak = 0;
  while (logged.has(cursor)) {
    streak += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }
  return streak;
}

function defaultGoals(): DailyGoals {
  return {
    caloriesKcal: 2000,
    proteinG: 140,
    carbsG: 220,
    fatG: 65,
    waterMl: 2500,
    goalMode: 'maintain',
    reminders: {
      breakfast: { enabled: true, hour: 8, minute: 30 },
      lunch: { enabled: true, hour: 12, minute: 30 },
      dinner: { enabled: true, hour: 19, minute: 0 },
    },
  };
}

/** Merges a possibly partial profiles.goals_json over Otterly Fit defaults. */
export function normalizeGoals(raw: unknown): DailyGoals {
  const goals = defaultGoals();
  if (!isObject(raw)) return goals;

  const numericKeys: Array<
    'caloriesKcal' | 'proteinG' | 'carbsG' | 'fatG' | 'waterMl'
  > = ['caloriesKcal', 'proteinG', 'carbsG', 'fatG', 'waterMl'];
  for (const key of numericKeys) {
    const value = readNumber(raw[key]);
    if (value !== undefined && value >= 0) goals[key] = value;
  }

  if (
    raw.goalMode === 'cut' ||
    raw.goalMode === 'maintain' ||
    raw.goalMode === 'bulk'
  ) {
    goals.goalMode = raw.goalMode;
  }

  if (isObject(raw.reminders)) {
    const reminders = raw.reminders;
    for (const key of ['breakfast', 'lunch', 'dinner'] as const) {
      const reminder = reminders[key];
      if (!isObject(reminder)) continue;
      const current = goals.reminders[key];
      if (typeof reminder.enabled === 'boolean') {
        current.enabled = reminder.enabled;
      }
      const hour = readNumber(reminder.hour);
      if (hour !== undefined) current.hour = clamp(Math.trunc(hour), 0, 23);
      const minute = readNumber(reminder.minute);
      if (minute !== undefined) current.minute = clamp(Math.trunc(minute), 0, 59);
    }
  }

  return goals;
}

function isValidMealType(value: unknown): value is MealType {
  return (
    typeof value === 'string' &&
    (VALID_MEAL_TYPES as readonly string[]).includes(value)
  );
}

function isValidFoodSource(value: unknown): value is FoodSource {
  return (
    typeof value === 'string' &&
    (VALID_FOOD_SOURCES as readonly string[]).includes(value)
  );
}

function isValidAiProvider(value: unknown): value is AiProviderMode {
  return (
    typeof value === 'string' &&
    (VALID_AI_PROVIDERS as readonly string[]).includes(value)
  );
}

function defaultSourceLabel(source: FoodSource): string {
  switch (source) {
    case 'hpb_sg_foodid':
      return 'HPB Singapore Food ID';
    case 'sg_chain':
      return 'Singapore chain menu';
    case 'open_food_facts':
      return 'Open Food Facts';
    case 'user_custom':
      return 'Custom food';
    case 'ai_estimate':
    default:
      return 'AI estimate';
  }
}

/** RFC-4180 CSV field escaping (matches src/services/exportData.ts). */
export function escapeCsvField(
  value: string | number | undefined | null,
): string {
  if (value === undefined || value === null) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Exports meals to RFC-4180 CSV using the Otterly Fit CSV columns. */
export function exportMealsToCsv(meals: MealRecord[]): string {
  const header = MEALS_CSV_HEADER.join(',');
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
    ]
      .map(escapeCsvField)
      .join(',');
  });
  return [header, ...rows].join('\r\n');
}

function resolveDateKey(
  value: unknown,
  now: Date,
): { dateKey: string } | { error: string } {
  if (value === undefined || value === null || value === '') {
    return { dateKey: getSgtDateKey(now) };
  }
  if (typeof value !== 'string' || !isValidDateKey(value.trim())) {
    return { error: 'date_key must be a valid YYYY-MM-DD date' };
  }
  return { dateKey: value.trim() };
}

function summarizeMeals(meals: MealRecord[]): {
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  mealCount: number;
} {
  let totalCalories = 0;
  let totalProteinG = 0;
  let totalCarbsG = 0;
  let totalFatG = 0;
  for (const meal of meals) {
    totalCalories += meal.totalCalories;
    totalProteinG += meal.totalProteinG;
    totalCarbsG += meal.totalCarbsG;
    totalFatG += meal.totalFatG;
  }
  return {
    totalCalories: round1(totalCalories),
    totalProteinG: round1(totalProteinG),
    totalCarbsG: round1(totalCarbsG),
    totalFatG: round1(totalFatG),
    mealCount: meals.length,
  };
}

function toolError(
  code: string,
  message: string,
  status = 400,
  details?: Record<string, unknown>,
): ToolExecutionResult {
  return {
    ok: false,
    error: { code, message, status, ...(details ? { details } : {}) },
  };
}

/* ---------------------------- tool execution ------------------------------ */

export async function executeTool(
  store: McpBackendStore,
  auth: AuthContext,
  toolName: string,
  rawArgs: unknown,
  now: Date,
): Promise<ToolExecutionResult> {
  const args = isObject(rawArgs) ? rawArgs : {};

  switch (toolName) {
    case 'search_sg_food': {
      const queryRaw = args.query ?? args.q;
      if (typeof queryRaw !== 'string' || queryRaw.trim().length === 0) {
        return toolError(
          'invalid_arguments',
          'query must be a non-empty string',
          400,
          { field: 'query' },
        );
      }
      const query = queryRaw.trim();

      let chain: string | undefined;
      const chainRaw = args.chain;
      if (chainRaw !== undefined && chainRaw !== null && chainRaw !== '') {
        if (typeof chainRaw !== 'string') {
          return toolError(
            'invalid_arguments',
            'chain must be a string',
            400,
            { field: 'chain' },
          );
        }
        const trimmed = chainRaw.trim();
        if (trimmed) chain = trimmed;
      }

      const limitRaw = readNumber(args.limit);
      const limit =
        limitRaw === undefined
          ? 10
          : clamp(Math.trunc(limitRaw), 1, 50);

      const results = await store.searchSgFoods({ query, chain, limit });
      const payload = {
        query,
        chain: chain ?? null,
        count: results.length,
        results,
      };
      return { ok: true, payload, text: JSON.stringify(payload, null, 2) };
    }

    case 'log_meal': {
      const titleRaw = args.title;
      if (typeof titleRaw !== 'string' || titleRaw.trim().length === 0) {
        return toolError(
          'invalid_arguments',
          'title must be a non-empty string',
          400,
          { field: 'title' },
        );
      }
      const title = titleRaw.trim();

      const mealTypeRaw = args.meal_type ?? args.mealType;
      const mealType =
        typeof mealTypeRaw === 'string'
          ? mealTypeRaw.trim().toLowerCase()
          : mealTypeRaw;
      if (!isValidMealType(mealType)) {
        return toolError(
          'invalid_arguments',
          'meal_type must be one of breakfast, lunch, dinner, snack',
          400,
          { field: 'meal_type' },
        );
      }

      const itemsRaw = args.items;
      if (!Array.isArray(itemsRaw) || itemsRaw.length === 0) {
        return toolError(
          'invalid_arguments',
          'items must be a non-empty array',
          400,
          { field: 'items' },
        );
      }

      const items: MealItem[] = [];
      for (let index = 0; index < itemsRaw.length; index += 1) {
        const rawItem = itemsRaw[index];
        if (!isObject(rawItem)) {
          return toolError(
            'invalid_arguments',
            `items[${index}] must be an object`,
            400,
            { field: `items[${index}]` },
          );
        }
        const nameRaw = rawItem.name;
        if (typeof nameRaw !== 'string' || nameRaw.trim().length === 0) {
          return toolError(
            'invalid_arguments',
            `items[${index}].name must be a non-empty string`,
            400,
            { field: `items[${index}].name` },
          );
        }

        const sourceRaw = rawItem.source;
        const source: FoodSource = isValidFoodSource(sourceRaw)
          ? sourceRaw
          : 'ai_estimate';
        const sourceLabel =
          readTrimmedString(
            firstDefined(rawItem.sourceLabel, rawItem.source_label),
          ) ?? defaultSourceLabel(source);

        const portionMultiplierRaw = readNumber(
          firstDefined(
            rawItem.portionMultiplier,
            rawItem.portion_multiplier,
          ),
        );
        const portionMultiplier =
          portionMultiplierRaw !== undefined && portionMultiplierRaw > 0
            ? portionMultiplierRaw
            : 1;

        const portionLabel =
          readTrimmedString(
            firstDefined(
              rawItem.portionLabel,
              rawItem.portion_label,
              rawItem.portion,
            ),
          ) ?? '1 serving';

        const gramsRaw = readNumber(rawItem.grams);
        const caloriesRaw = readNumber(
          firstDefined(rawItem.calories, rawItem.calories_kcal),
        );
        const proteinRaw = readNumber(
          firstDefined(rawItem.proteinG, rawItem.protein_g, rawItem.protein),
        );
        const carbsRaw = readNumber(
          firstDefined(rawItem.carbsG, rawItem.carbs_g, rawItem.carbs),
        );
        const fatRaw = readNumber(
          firstDefined(rawItem.fatG, rawItem.fat_g, rawItem.fat),
        );
        const fiberRaw = readNumber(
          firstDefined(rawItem.fiberG, rawItem.fiber_g, rawItem.fiber),
        );
        const sodiumRaw = readNumber(
          firstDefined(rawItem.sodiumMg, rawItem.sodium_mg, rawItem.sodium),
        );
        const confidenceRaw = readNumber(
          firstDefined(rawItem.confidence, 0.7),
        );
        const uncertaintyRaw = readNumber(
          firstDefined(
            rawItem.uncertaintyPct,
            rawItem.uncertainty_pct,
            10,
          ),
        );

        const matchedFoodId = readTrimmedString(
          firstDefined(rawItem.matchedFoodId, rawItem.matched_food_id),
        );

        const item: MealItem = {
          id: readTrimmedString(rawItem.id) ?? createId('item'),
          name: nameRaw.trim(),
          ...(matchedFoodId ? { matchedFoodId } : {}),
          portionLabel,
          portionMultiplier: round1(portionMultiplier),
          grams: round1(Math.max(0, gramsRaw ?? 0)),
          calories: round1(Math.max(0, caloriesRaw ?? 0)),
          proteinG: round1(Math.max(0, proteinRaw ?? 0)),
          carbsG: round1(Math.max(0, carbsRaw ?? 0)),
          fatG: round1(Math.max(0, fatRaw ?? 0)),
          ...(fiberRaw !== undefined
            ? { fiberG: round1(Math.max(0, fiberRaw)) }
            : {}),
          ...(sodiumRaw !== undefined
            ? { sodiumMg: round1(Math.max(0, sodiumRaw)) }
            : {}),
          source,
          sourceLabel,
          confidence: round1(clamp(confidenceRaw ?? 0.7, 0, 1) * 100) / 100,
          uncertaintyPct: round1(clamp(uncertaintyRaw ?? 10, 0, 100)),
        };
        items.push(item);
      }

      const dateResolution = resolveDateKey(
        firstDefined(args.date_key, args.dateKey),
        now,
      );
      if ('error' in dateResolution) {
        return toolError('invalid_arguments', dateResolution.error, 400, {
          field: 'date_key',
        });
      }
      const dateKey = dateResolution.dateKey;

      let loggedAt = now.toISOString();
      const loggedAtRaw = readTrimmedString(
        firstDefined(args.logged_at, args.loggedAt),
      );
      if (loggedAtRaw) {
        const parsed = new Date(loggedAtRaw);
        if (!Number.isNaN(parsed.getTime())) loggedAt = parsed.toISOString();
      }

      const totalCalories = round1(
        items.reduce((sum, item) => sum + item.calories, 0),
      );
      const totalProteinG = round1(
        items.reduce((sum, item) => sum + item.proteinG, 0),
      );
      const totalCarbsG = round1(
        items.reduce((sum, item) => sum + item.carbsG, 0),
      );
      const totalFatG = round1(
        items.reduce((sum, item) => sum + item.fatG, 0),
      );

      const uncertaintyOverride = readNumber(
        firstDefined(args.uncertainty_pct, args.uncertaintyPct),
      );
      const uncertaintyPct =
        uncertaintyOverride !== undefined
          ? round1(clamp(uncertaintyOverride, 0, 100))
          : round1(Math.max(...items.map((item) => item.uncertaintyPct)));

      const aiProviderRaw = firstDefined(
        args.ai_provider,
        args.aiProvider,
      );
      const aiProvider: AiProviderMode = isValidAiProvider(aiProviderRaw)
        ? aiProviderRaw
        : 'local_heuristic';
      const aiModel =
        readTrimmedString(firstDefined(args.ai_model, args.aiModel)) ??
        'mcp-server';

      const photoUrl = readTrimmedString(
        firstDefined(args.photo_url, args.photoUrl),
      );
      const notes = readTrimmedString(args.notes);

      const meal: MealRecord = {
        id: createId('meal'),
        loggedAt,
        dateKey,
        mealType,
        title,
        ...(photoUrl ? { photoUrl } : {}),
        ...(notes ? { notes } : {}),
        totalCalories,
        totalProteinG,
        totalCarbsG,
        totalFatG,
        uncertaintyPct,
        aiProvider,
        aiModel,
        items,
      };

      await store.insertMeal({ ...meal, userId: auth.userId });

      const dayMeals = await store.listMealsByDate(auth.userId, dateKey);
      const dayTotals = summarizeMeals(dayMeals);
      const payload = { meal, dateKey, dayTotals };
      return { ok: true, payload, text: JSON.stringify(payload, null, 2) };
    }

    case 'get_daily_summary': {
      const dateResolution = resolveDateKey(
        firstDefined(args.date_key, args.dateKey),
        now,
      );
      if ('error' in dateResolution) {
        return toolError('invalid_arguments', dateResolution.error, 400, {
          field: 'date_key',
        });
      }
      const dateKey = dateResolution.dateKey;

      const [meals, rawGoals, dateKeys] = await Promise.all([
        store.listMealsByDate(auth.userId, dateKey),
        store.getGoals(auth.userId),
        store.listMealDateKeys(auth.userId),
      ]);
      const goals = normalizeGoals(rawGoals);
      const streakDays = computeStreak(dateKeys, getSgtDateKey(now));
      const summary: DailySummary = {
        dateKey,
        ...summarizeMeals(meals),
        goals,
        streakDays,
        meals,
      };
      return { ok: true, payload: summary, text: JSON.stringify(summary, null, 2) };
    }

    case 'log_habit': {
      const refRaw = firstDefined(
        args.habit_name_or_id,
        args.habitNameOrId,
        args.habit_id,
        args.habitId,
        args.habit_name,
        args.habitName,
        args.name,
      );
      if (typeof refRaw !== 'string' || refRaw.trim().length === 0) {
        return toolError(
          'invalid_arguments',
          'habit_name_or_id must be a non-empty string',
          400,
          { field: 'habit_name_or_id' },
        );
      }
      const ref = refRaw.trim();

      const deltaRaw = readNumber(args.delta);
      if (args.delta !== undefined && deltaRaw === undefined) {
        return toolError(
          'invalid_arguments',
          'delta must be an integer',
          400,
          { field: 'delta' },
        );
      }
      const delta = deltaRaw === undefined ? 1 : Math.trunc(deltaRaw);

      const dateResolution = resolveDateKey(
        firstDefined(args.date_key, args.dateKey),
        now,
      );
      if ('error' in dateResolution) {
        return toolError('invalid_arguments', dateResolution.error, 400, {
          field: 'date_key',
        });
      }
      const dateKey = dateResolution.dateKey;

      const habits = await store.listHabits(auth.userId);
      const lowerRef = ref.toLowerCase();
      const habit =
        habits.find((candidate) => candidate.id === ref) ??
        habits.find(
          (candidate) =>
            candidate.id.toLowerCase() === lowerRef ||
            candidate.name.trim().toLowerCase() === lowerRef,
        );
      if (!habit) {
        return toolError(
          'habit_not_found',
          `Habit not found: ${ref}`,
          404,
          {
            availableHabits: habits
              .filter((candidate) => !candidate.archived)
              .map((candidate) => candidate.name),
          },
        );
      }

      const existing = await store.getHabitLog(
        auth.userId,
        habit.id,
        dateKey,
      );
      const previousCount = existing?.count ?? 0;
      const count = Math.max(0, previousCount + delta);
      const updatedAt = now.toISOString();
      const saved = await store.upsertHabitLog({
        id: existing?.id ?? `habitlog-${habit.id}-${dateKey}`,
        userId: auth.userId,
        habitId: habit.id,
        dateKey,
        count,
        updatedAt,
      });

      const payload = {
        habit,
        log: saved,
        dateKey,
        previousCount,
        delta,
      };
      return { ok: true, payload, text: JSON.stringify(payload, null, 2) };
    }

    case 'get_goals': {
      const rawGoals = await store.getGoals(auth.userId);
      const goals = normalizeGoals(rawGoals);
      const payload = { goals, isDefault: rawGoals == null };
      return { ok: true, payload, text: JSON.stringify(payload, null, 2) };
    }

    case 'export_data': {
      let format: 'json' | 'csv' = 'json';
      const formatRaw = args.format;
      if (
        formatRaw !== undefined &&
        formatRaw !== null &&
        formatRaw !== ''
      ) {
        if (typeof formatRaw !== 'string') {
          return toolError(
            'invalid_arguments',
            "format must be 'json' or 'csv'",
            400,
            { field: 'format' },
          );
        }
        const normalized = formatRaw.trim().toLowerCase();
        if (normalized !== 'json' && normalized !== 'csv') {
          return toolError(
            'invalid_arguments',
            "format must be 'json' or 'csv'",
            400,
            { field: 'format' },
          );
        }
        format = normalized;
      }

      const [rawGoals, meals, habits, habitLogs, workouts] = await Promise.all([
        store.getGoals(auth.userId),
        store.listAllMeals(auth.userId),
        store.listHabits(auth.userId),
        store.listAllHabitLogs(auth.userId),
        store.listWorkouts(auth.userId),
      ]);

      const bundle: ExportBundle = {
        schemaVersion: '1.0.0',
        app: 'Otterly Fit',
        exportedAt: now.toISOString(),
        goals: normalizeGoals(rawGoals),
        meals,
        habits,
        habitLogs,
        workouts,
      };

      if (format === 'csv') {
        const csv = exportMealsToCsv(meals);
        const payload = {
          format: 'csv',
          filename: 'otterly-fit-export.csv',
          rowCount: meals.length,
          csv,
        };
        return { ok: true, payload, text: csv };
      }

      return {
        ok: true,
        payload: bundle,
        text: JSON.stringify(bundle, null, 2),
      };
    }

    default:
      return toolError(
        'unknown_tool',
        `Unknown tool: ${toolName}`,
        404,
      );
  }
}

/* ------------------------------ HTTP helpers ------------------------------ */

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, Accept, Mcp-Session-Id, X-Requested-With',
    'Access-Control-Expose-Headers':
      'Mcp-Session-Id, X-CalorieKaki-Model, X-CalorieKaki-Fallback, Content-Disposition',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders(),
    ...extraHeaders,
  };
  return new Response(JSON.stringify(body), { status, headers });
}

function unauthorizedResponse(message: string): Response {
  return jsonResponse(
    { error: 'unauthorized', message },
    401,
    { 'WWW-Authenticate': 'Bearer realm="caloriekaki"' },
  );
}

function rpcErrorResponse(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  };
}

function rpcResultResponse(
  id: string | number | null,
  result: unknown,
): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

async function authenticate(
  req: Request,
  store: McpBackendStore,
): Promise<AuthContext | Response> {
  const header = req.headers.get('authorization');
  if (!header) {
    return unauthorizedResponse('Missing Authorization header');
  }
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match || !match[1]) {
    return unauthorizedResponse('Authorization header must be "Bearer <token>"');
  }
  const token = match[1].trim();
  if (!token) return unauthorizedResponse('Empty bearer token');

  if (token.startsWith('ck_live_')) {
    const tokenHash = await hashApiToken(token);
    const record = await store.findApiTokenByHash(tokenHash);
    if (!record || record.revokedAt) {
      return unauthorizedResponse('Invalid or revoked API token');
    }
    if (store.touchApiToken) {
      try {
        await store.touchApiToken(record.id);
      } catch {
        // Best effort only; never fail a request because last_used_at failed.
      }
    }
    return {
      userId: record.userId,
      authType: 'api_token',
      tokenId: record.id,
      scopes: record.scopes,
    };
  }

  let user: { userId: string } | null = null;
  try {
    user = await store.verifySupabaseJwt(token);
  } catch {
    user = null;
  }
  if (!user || !user.userId) {
    return unauthorizedResponse('Invalid Supabase JWT');
  }
  return { userId: user.userId, authType: 'jwt' };
}

/* -------------------------- MCP JSON-RPC handling ------------------------- */

async function processJsonRpcMessage(
  message: unknown,
  store: McpBackendStore,
  auth: AuthContext,
  now: Date,
): Promise<JsonRpcResponse | null> {
  if (!isObject(message)) {
    return rpcErrorResponse(null, -32600, 'Invalid Request');
  }
  const hasId = Object.prototype.hasOwnProperty.call(message, 'id');
  const rawId = message.id;
  const id: string | number | null =
    typeof rawId === 'string' ||
    typeof rawId === 'number' ||
    rawId === null
      ? rawId
      : null;

  if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return rpcErrorResponse(id, -32600, 'Invalid Request');
  }
  const method = message.method;
  const params = message.params;

  if (!hasId) {
    // JSON-RPC notification (e.g. notifications/initialized): no response body.
    return null;
  }

  try {
    switch (method) {
      case 'initialize': {
        const requested =
          isObject(params) && typeof params.protocolVersion === 'string'
            ? params.protocolVersion
            : undefined;
        const protocolVersion =
          requested &&
          (SUPPORTED_MCP_PROTOCOL_VERSIONS as readonly string[]).includes(
            requested,
          )
            ? requested
            : DEFAULT_MCP_PROTOCOL_VERSION;
        return rpcResultResponse(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: MCP_SERVER_INFO,
          instructions:
            'Otterly Fit nutrition tracker for Singapore. Use search_sg_food to look up local foods, log_meal to record meals, log_habit for daily habits, get_daily_summary and get_goals for progress, and export_data for backups.',
        });
      }

      case 'notifications/initialized':
      case 'ping':
        return rpcResultResponse(id, {});

      case 'tools/list': {
        return rpcResultResponse(id, {
          tools: TOOL_DEFINITIONS.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          })),
        });
      }

      case 'tools/call': {
        if (!isObject(params)) {
          return rpcErrorResponse(id, -32602, 'Invalid params: expected object');
        }
        const name = params.name;
        if (typeof name !== 'string' || name.trim().length === 0) {
          return rpcErrorResponse(
            id,
            -32602,
            'Invalid params: tool name is required',
          );
        }
        const argsRaw = params.arguments;
        if (argsRaw !== undefined && argsRaw !== null && !isObject(argsRaw)) {
          return rpcErrorResponse(
            id,
            -32602,
            'Invalid params: arguments must be an object',
          );
        }
        const knownTool = TOOL_DEFINITIONS.some((tool) => tool.name === name);
        if (!knownTool) {
          return rpcErrorResponse(id, -32602, `Unknown tool: ${name}`);
        }

        const execution = await executeTool(
          store,
          auth,
          name,
          (argsRaw ?? {}) as Record<string, unknown>,
          now,
        );

        if (!execution.ok) {
          const errorPayload = {
            error: execution.error.code,
            message: execution.error.message,
            ...(execution.error.details ?? {}),
          };
          return rpcResultResponse(id, {
            content: [
              {
                type: 'text',
                text: JSON.stringify(errorPayload, null, 2),
              },
            ],
            structuredContent: errorPayload,
            isError: true,
          });
        }

        return rpcResultResponse(id, {
          content: [{ type: 'text', text: execution.text }],
          structuredContent: execution.payload,
          isError: false,
        });
      }

      default:
        return rpcErrorResponse(id, -32601, `Method not found: ${method}`);
    }
  } catch (error) {
    return rpcErrorResponse(id, -32603, 'Internal error', {
      message: error instanceof Error ? error.message : 'Unexpected error',
    });
  }
}

async function handleMcpRequest(
  req: Request,
  store: McpBackendStore,
  auth: AuthContext,
  now: Date,
): Promise<Response> {
  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return jsonResponse(
      rpcErrorResponse(null, -32700, 'Parse error'),
      400,
    );
  }

  if (!rawBody.trim()) {
    return jsonResponse(
      rpcErrorResponse(null, -32600, 'Invalid Request: empty body'),
      400,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return jsonResponse(
      rpcErrorResponse(null, -32700, 'Parse error'),
      400,
    );
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      return jsonResponse(
        rpcErrorResponse(null, -32600, 'Invalid Request'),
        400,
      );
    }
    const responses: JsonRpcResponse[] = [];
    for (const item of parsed) {
      const response = await processJsonRpcMessage(item, store, auth, now);
      if (response) responses.push(response);
    }
    if (responses.length === 0) {
      return new Response(null, { status: 202, headers: corsHeaders() });
    }
    return jsonResponse(responses, 200);
  }

  const response = await processJsonRpcMessage(parsed, store, auth, now);
  if (!response) {
    return new Response(null, { status: 202, headers: corsHeaders() });
  }
  return jsonResponse(response, 200);
}

/* ------------------------------- REST API --------------------------------- */

async function readJsonObjectBody(
  req: Request,
): Promise<
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; response: Response }
> {
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'invalid_body', message: 'Could not read request body' },
        400,
      ),
    };
  }
  if (!raw.trim()) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'invalid_body', message: 'Request body must be a JSON object' },
        400,
      ),
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'invalid_json', message: 'Invalid JSON body' },
        400,
      ),
    };
  }
  if (!isObject(parsed)) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'invalid_body', message: 'Request body must be a JSON object' },
        400,
      ),
    };
  }
  return { ok: true, body: parsed };
}

const API_ROUTE_METHODS: Record<string, string[]> = {
  '/api/summary': ['GET'],
  '/api/meals': ['POST'],
  '/api/foods': ['GET'],
  '/api/habits/log': ['POST'],
  '/api/export': ['GET'],
};

function restToolResponse(
  result: ToolExecutionResult,
  successStatus = 200,
): Response {
  if (result.ok) {
    return jsonResponse(result.payload, successStatus);
  }
  const body: Record<string, unknown> = {
    error: result.error.code,
    message: result.error.message,
  };
  if (result.error.details) body.details = result.error.details;
  return jsonResponse(body, result.error.status);
}

function extractApiPath(pathname: string): string | null {
  const index = pathname.indexOf('/api/');
  if (index >= 0) return pathname.slice(index);
  if (pathname === '/api' || pathname.endsWith('/api')) return '/api';
  return null;
}

function isMcpPath(pathname: string): boolean {
  return (
    pathname === '/' ||
    pathname === '/mcp' ||
    pathname.endsWith('/mcp')
  );
}

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

async function handleRestRequest(
  req: Request,
  url: URL,
  apiPath: string,
  store: McpBackendStore,
  now: Date,
): Promise<Response> {
  const allowedMethods = API_ROUTE_METHODS[apiPath];
  if (!allowedMethods) {
    return jsonResponse(
      { error: 'not_found', message: `Unknown API route: ${apiPath}` },
      404,
    );
  }
  if (!allowedMethods.includes(req.method)) {
    return jsonResponse(
      {
        error: 'method_not_allowed',
        message: `Use ${allowedMethods.join(', ')} for ${apiPath}`,
      },
      405,
      { Allow: `${allowedMethods.join(', ')}, OPTIONS` },
    );
  }

  const auth = await authenticate(req, store);
  if (auth instanceof Response) return auth;

  switch (apiPath) {
    case '/api/summary': {
      const dateKey =
        url.searchParams.get('date_key') ??
        url.searchParams.get('date') ??
        undefined;
      const execution = await executeTool(
        store,
        auth,
        'get_daily_summary',
        dateKey !== undefined ? { date_key: dateKey } : {},
        now,
      );
      return restToolResponse(execution, 200);
    }

    case '/api/meals': {
      const parsed = await readJsonObjectBody(req);
      if (!parsed.ok) return parsed.response;
      const execution = await executeTool(
        store,
        auth,
        'log_meal',
        parsed.body,
        now,
      );
      return restToolResponse(execution, 201);
    }

    case '/api/foods': {
      const query =
        url.searchParams.get('q') ?? url.searchParams.get('query') ?? '';
      const args: Record<string, unknown> = { query };
      const chain = url.searchParams.get('chain');
      if (chain !== null) args.chain = chain;
      const limit = url.searchParams.get('limit');
      if (limit !== null) args.limit = limit;
      const execution = await executeTool(
        store,
        auth,
        'search_sg_food',
        args,
        now,
      );
      return restToolResponse(execution, 200);
    }

    case '/api/habits/log': {
      const parsed = await readJsonObjectBody(req);
      if (!parsed.ok) return parsed.response;
      const execution = await executeTool(
        store,
        auth,
        'log_habit',
        parsed.body,
        now,
      );
      return restToolResponse(execution, 200);
    }

    case '/api/export': {
      const format = (
        url.searchParams.get('format') ?? 'json'
      ).trim().toLowerCase();
      const execution = await executeTool(
        store,
        auth,
        'export_data',
        { format },
        now,
      );
      if (!execution.ok) return restToolResponse(execution, 200);
      if (format === 'csv') {
        return new Response(execution.text, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition':
              'attachment; filename="otterly-fit-export.csv"',
            ...corsHeaders(),
          },
        });
      }
      return jsonResponse(execution.payload, 200);
    }

    default:
      return jsonResponse(
        { error: 'not_found', message: `Unknown API route: ${apiPath}` },
        404,
      );
  }
}

/* -------------------------------- factory --------------------------------- */

/**
 * Creates the production request handler bound to a backend store.
 * Compatible with `Deno.serve(handler)` and with direct Jest invocation.
 */
export function createMcpHandler(
  store: McpBackendStore,
  options: McpHandlerOptions = {},
): (req: Request) => Promise<Response> {
  const nowFn = options.now ?? (() => new Date());

  return async function handleRequest(req: Request): Promise<Response> {
    try {
      if (req.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: corsHeaders() });
      }

      const url = new URL(req.url);
      const pathname = normalizePath(url.pathname);
      const now = nowFn();

      const apiPath = extractApiPath(pathname);
      if (apiPath !== null) {
        return await handleRestRequest(req, url, apiPath, store, now);
      }

      if (isMcpPath(pathname)) {
        if (req.method !== 'POST') {
          return jsonResponse(
            {
              error: 'method_not_allowed',
              message: 'Use POST /mcp with JSON-RPC 2.0',
            },
            405,
            { Allow: 'POST, OPTIONS' },
          );
        }
        const auth = await authenticate(req, store);
        if (auth instanceof Response) return auth;
        return await handleMcpRequest(req, store, auth, now);
      }

      return jsonResponse(
        { error: 'not_found', message: `Unknown route: ${pathname}` },
        404,
      );
    } catch (error) {
      return jsonResponse(
        {
          error: 'internal_error',
          message: error instanceof Error ? error.message : 'Unexpected error',
        },
        500,
      );
    }
  };
}
