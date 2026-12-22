import type {
  DailySummary,
  FoodSource,
  MealLog,
  MealType,
  SgFoodItem,
} from '../types';

/* -------------------------------------------------------------------------- */
/* Neutral tool contract                                                      */
/* -------------------------------------------------------------------------- */

export type ToolName =
  | 'search_sg_food_db'
  | 'lookup_chain_menu'
  | 'lookup_barcode'
  | 'log_meal'
  | 'get_daily_summary';

export interface JsonSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  additionalProperties?: boolean;
}

export interface ToolDefinition {
  name: ToolName;
  description: string;
  parameters: JsonSchema;
}

export const FOOD_SOURCE_LABELS: Record<FoodSource, string> = {
  hpb_sg_foodid: 'HPB SG Food ID',
  sg_chain: 'SG Chain Menu',
  open_food_facts: 'Open Food Facts',
  ai_estimate: 'AI Estimate',
  user_custom: 'User Custom',
  recipe_estimate: 'Recipe estimate',
};

export function formatSourceLabel(source: FoodSource, chainName?: string): string {
  const base = FOOD_SOURCE_LABELS[source] ?? 'AI Estimate';
  return chainName ? `${base} · ${chainName}` : base;
}

export const VALID_MEAL_TYPES: readonly MealType[] = [
  'breakfast',
  'lunch',
  'dinner',
  'snack',
];

export const VALID_FOOD_SOURCES: readonly FoodSource[] = [
  'hpb_sg_foodid',
  'sg_chain',
  'open_food_facts',
  'ai_estimate',
  'user_custom',
  'recipe_estimate',
];

export function normalizeMealType(value: unknown, fallback: MealType = 'snack'): MealType {
  if (typeof value === 'string') {
    const lowered = value.trim().toLowerCase();
    if ((VALID_MEAL_TYPES as readonly string[]).includes(lowered)) {
      return lowered as MealType;
    }
  }
  return fallback;
}

const LOGGED_ITEM_SCHEMA: JsonSchema = {
  type: 'object',
  description: 'One grounded meal item from the final calorie breakdown.',
  properties: {
    name: { type: 'string', description: 'Food or drink name.' },
    matchedFoodId: {
      type: 'string',
      description: 'id returned by search_sg_food_db, lookup_chain_menu or lookup_barcode.',
    },
    source: {
      type: 'string',
      enum: [...VALID_FOOD_SOURCES],
      description: 'Where the nutrition values came from.',
    },
    portionLabel: { type: 'string', description: 'Human portion label.' },
    portionMultiplier: { type: 'number', description: 'Number of servings.' },
    grams: { type: 'number', description: 'Total edible weight in grams.' },
    calories: { type: 'number', description: 'Calories in kcal.' },
    proteinG: { type: 'number' },
    carbsG: { type: 'number' },
    fatG: { type: 'number' },
    fiberG: { type: 'number' },
    sodiumMg: { type: 'number' },
    uncertaintyPct: { type: 'number' },
    confidence: { type: 'number' },
    reasoning: { type: 'string' },
  },
  required: ['name', 'calories'],
};

/**
 * Single source of truth for tool definitions. OpenAI/DeepSeek/OpenRouter
 * schemas and Gemini function declarations are both derived from this list so
 * they can never drift apart.
 */
export const TOOL_DEFINITIONS: readonly ToolDefinition[] = [
  {
    name: 'search_sg_food_db',
    description:
      'Search the local Singapore food database containing HPB Food ID items, local hawker staples, kopi/teh drinks, cai fan components and chain menu items. MUST be called for every detected meal component before estimating calories or macros. Returns matching foods with per-serving calories, protein, carbs, fat, serving grams, source and id.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Food or drink search query, e.g. "roasted chicken rice", "kopi o kosong", "cai fan sweet and sour pork".',
        },
        limit: {
          type: 'integer',
          description: 'Maximum number of matches to return (1-20, default 5).',
          minimum: 1,
          maximum: 20,
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'lookup_chain_menu',
    description:
      'Look up an exact branded menu item and its official nutrition for a Singapore restaurant chain. MUST be used for chain/brand meals (McDonald\'s, KFC, Burger King, Subway, Ya Kun, Toast Box, Killiney, Kopitiam, Food Republic, Stuff\'d, SaladStop, Boost, etc.). Break set meals into their individual items and look up each one.',
    parameters: {
      type: 'object',
      properties: {
        chain_name: {
          type: 'string',
          description: 'Restaurant chain or brand name, e.g. "McDonald\'s", "KFC", "Ya Kun".',
        },
        item_query: {
          type: 'string',
          description: 'Specific menu item and size, e.g. "McSpicy", "medium fries", "kopi c kosong".',
        },
      },
      required: ['chain_name', 'item_query'],
      additionalProperties: false,
    },
  },
  {
    name: 'lookup_barcode',
    description:
      'Look up a packaged food or drink product by its barcode (EAN/UPC). Use when the user supplies a barcode or the photo shows one. Returns per-serving or per-100g nutrition from the local database / Open Food Facts.',
    parameters: {
      type: 'object',
      properties: {
        barcode: {
          type: 'string',
          description: 'Digits printed under the barcode (EAN-8/EAN-13/UPC).',
        },
      },
      required: ['barcode'],
      additionalProperties: false,
    },
  },
  {
    name: 'log_meal',
    description:
      'Save a finalized, grounded meal to the user\'s daily food diary. Only call this after the meal analysis is complete and the user has asked to log/save it; do not use it during estimation.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short meal title.' },
        meal_type: {
          type: 'string',
          enum: [...VALID_MEAL_TYPES],
          description: 'Meal slot: breakfast, lunch, dinner or snack.',
        },
        items: {
          type: 'array',
          description: 'Grounded meal items to save.',
          items: LOGGED_ITEM_SCHEMA,
        },
        notes: { type: 'string', description: 'Optional meal notes.' },
      },
      required: ['title', 'meal_type', 'items'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_daily_summary',
    description:
      'Get the user\'s logged calories, macros and meals for a Singapore date (YYYY-MM-DD). Defaults to today\'s date in SGT when date_key is omitted.',
    parameters: {
      type: 'object',
      properties: {
        date_key: {
          type: 'string',
          description: 'Singapore date key in YYYY-MM-DD format. Omit for today.',
        },
      },
      additionalProperties: false,
    },
  },
];

/* -------------------------------------------------------------------------- */
/* OpenAI-compatible tool schemas (DeepSeek, OpenRouter, local OpenAI format)  */
/* -------------------------------------------------------------------------- */

export interface OpenAiToolDefinition {
  type: 'function';
  function: {
    name: ToolName;
    description: string;
    parameters: JsonSchema;
  };
}

export const OPENAI_TOOL_DEFINITIONS: OpenAiToolDefinition[] = TOOL_DEFINITIONS.map(
  (tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: {
        ...tool.parameters,
        properties: tool.parameters.properties ? { ...tool.parameters.properties } : undefined,
        required: tool.parameters.required ? [...tool.parameters.required] : undefined,
      } as JsonSchema,
    },
  }),
);

export function getOpenAiTools(): OpenAiToolDefinition[] {
  return OPENAI_TOOL_DEFINITIONS;
}

/* -------------------------------------------------------------------------- */
/* Gemini-compatible function declarations                                     */
/* -------------------------------------------------------------------------- */

export type GeminiSchemaType =
  | 'OBJECT'
  | 'ARRAY'
  | 'STRING'
  | 'NUMBER'
  | 'INTEGER'
  | 'BOOLEAN';

export interface GeminiSchema {
  type: GeminiSchemaType;
  description?: string;
  properties?: Record<string, GeminiSchema>;
  required?: string[];
  items?: GeminiSchema;
  enum?: string[];
  minimum?: number;
  maximum?: number;
}

export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters: GeminiSchema;
}

export interface GeminiTool {
  functionDeclarations: GeminiFunctionDeclaration[];
}

function toGeminiSchema(schema: JsonSchema): GeminiSchema {
  const out: GeminiSchema = {
    type: schema.type.toUpperCase() as GeminiSchemaType,
  };
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = [...schema.enum];
  if (schema.properties) {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [key, toGeminiSchema(value)]),
    );
  }
  if (schema.required && schema.required.length > 0) {
    out.required = [...schema.required];
  }
  if (schema.items) {
    out.items = toGeminiSchema(schema.items);
  }
  if (typeof schema.minimum === 'number') out.minimum = schema.minimum;
  if (typeof schema.maximum === 'number') out.maximum = schema.maximum;
  return out;
}

export const GEMINI_FUNCTION_DECLARATIONS: GeminiFunctionDeclaration[] =
  TOOL_DEFINITIONS.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: toGeminiSchema(tool.parameters),
  }));

/** Returns the `tools` array payload expected by Gemini generateContent. */
export function getGeminiTools(): GeminiTool[] {
  return [{ functionDeclarations: GEMINI_FUNCTION_DECLARATIONS }];
}

/* -------------------------------------------------------------------------- */
/* Dependency injection + dispatcher                                          */
/* -------------------------------------------------------------------------- */

export interface LogMealToolInput {
  title: string;
  mealType: MealType;
  items: Array<Record<string, unknown>>;
  notes?: string;
}

export type MaybePromise<T> = T | Promise<T>;

export interface ToolDependencies {
  searchSgFoodDb?(query: string, limit?: number): MaybePromise<SgFoodItem[]>;
  lookupChainMenu?(chainName: string, itemQuery: string): MaybePromise<SgFoodItem[]>;
  /** String lookup may return a single item, an array, or null (not found). */
  lookupBarcode?(
    barcode: string,
  ): MaybePromise<SgFoodItem | SgFoodItem[] | null | undefined>;
  logMeal?(
    input: LogMealToolInput | MealLog,
  ): MaybePromise<MealLog | Record<string, unknown> | void | unknown>;
  getDailySummary?(
    dateKey?: string,
  ): MaybePromise<DailySummary | Record<string, unknown> | unknown>;
}

export interface ToolExecutionResult {
  name: string;
  ok: boolean;
  data: unknown;
  summary: string;
  error?: string;
}

export interface ToolExecutor {
  execute(
    name: string,
    args: Record<string, unknown> | string | undefined,
  ): Promise<ToolExecutionResult>;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseArgsInput(
  args: Record<string, unknown> | string | undefined,
): Record<string, unknown> {
  if (isRecord(args)) return args;
  if (typeof args === 'string') {
    const trimmed = args.trim();
    if (!trimmed) return {};
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return isRecord(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function readString(args: UnknownRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function readNumber(args: UnknownRecord, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asFoodArray(data: unknown): SgFoodItem[] {
  if (Array.isArray(data)) {
    return data.filter(
      (item): item is SgFoodItem => isRecord(item) && typeof item.name === 'string',
    );
  }
  if (isRecord(data) && typeof data.name === 'string') {
    return [data as unknown as SgFoodItem];
  }
  return [];
}

function formatKcal(value: unknown): string {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? `${Math.round(n)} kcal` : 'kcal n/a';
}

function summarizeFoodMatches(label: string, items: SgFoodItem[]): string {
  if (items.length === 0) {
    return `No matches found for "${label}".`;
  }
  const top = items.slice(0, 4);
  const parts = top.map((item) => {
    const serving = item.servingDesc ? `, ${item.servingDesc}` : '';
    const macros = [
      typeof item.proteinG === 'number' ? `P ${item.proteinG}g` : null,
      typeof item.carbsG === 'number' ? `C ${item.carbsG}g` : null,
      typeof item.fatG === 'number' ? `F ${item.fatG}g` : null,
    ]
      .filter(Boolean)
      .join(' ');
    return `${item.name}${serving} — ${formatKcal(item.calories)}${macros ? ` (${macros})` : ''} [${item.id}]`;
  });
  const more = items.length > top.length ? ` +${items.length - top.length} more` : '';
  return `Found ${items.length} match${items.length === 1 ? '' : 'es'} for "${label}": ${parts.join('; ')}${more}.`;
}

function failure(name: string, error: string): ToolExecutionResult {
  return { name, ok: false, data: null, summary: error, error };
}

/**
 * Executes one tool call against injected dependencies. Never throws: model
 * errors, missing dependencies and bad arguments come back as `ok: false` so
 * the tool-calling loop can feed the error back to the model and continue.
 */
export async function executeToolCall(
  name: string,
  args: Record<string, unknown> | string | undefined,
  deps: ToolDependencies,
): Promise<ToolExecutionResult> {
  const parsed = parseArgsInput(args);

  try {
    switch (name) {
      case 'search_sg_food_db': {
        const query = readString(parsed, ['query', 'q', 'search', 'term', 'food']);
        if (!query) return failure(name, 'Missing required argument: query.');
        const limit = clamp(
          Math.round(readNumber(parsed, ['limit', 'max', 'count']) ?? 5),
          1,
          20,
        );
        if (!deps.searchSgFoodDb) {
          return failure(name, 'search_sg_food_db is not configured in this environment.');
        }
        const data = asFoodArray(await deps.searchSgFoodDb(query, limit));
        return {
          name,
          ok: true,
          data,
          summary: summarizeFoodMatches(query, data),
        };
      }

      case 'lookup_chain_menu': {
        const chainName = readString(parsed, [
          'chain_name',
          'chainName',
          'chain',
          'brand',
        ]);
        const itemQuery = readString(parsed, [
          'item_query',
          'itemQuery',
          'item',
          'query',
        ]);
        if (!chainName) return failure(name, 'Missing required argument: chain_name.');
        if (!itemQuery) return failure(name, 'Missing required argument: item_query.');
        if (!deps.lookupChainMenu) {
          return failure(name, 'lookup_chain_menu is not configured in this environment.');
        }
        const data = asFoodArray(await deps.lookupChainMenu(chainName, itemQuery));
        return {
          name,
          ok: true,
          data,
          summary: summarizeFoodMatches(`${chainName} — ${itemQuery}`, data),
        };
      }

      case 'lookup_barcode': {
        const barcode = readString(parsed, ['barcode', 'code', 'ean', 'upc']);
        if (!barcode) return failure(name, 'Missing required argument: barcode.');
        if (!deps.lookupBarcode) {
          return failure(name, 'lookup_barcode is not configured in this environment.');
        }
        const data = asFoodArray(await deps.lookupBarcode(barcode));
        return {
          name,
          ok: true,
          data,
          summary: summarizeFoodMatches(`barcode ${barcode}`, data),
        };
      }

      case 'log_meal': {
        const title = readString(parsed, ['title', 'name']);
        if (!title) return failure(name, 'Missing required argument: title.');
        const rawMealType = readString(parsed, ['meal_type', 'mealType', 'type']);
        if (!rawMealType) return failure(name, 'Missing required argument: meal_type.');
        const mealType = normalizeMealType(rawMealType, 'snack');

        let rawItems: unknown = parsed.items ?? parsed.meals;
        if (typeof rawItems === 'string') {
          try {
            rawItems = JSON.parse(rawItems);
          } catch {
            return failure(name, 'Argument items must be a JSON array.');
          }
        }
        if (!Array.isArray(rawItems) || rawItems.length === 0) {
          return failure(name, 'Argument items must be a non-empty array.');
        }
        const items = rawItems.filter(isRecord);
        if (items.length === 0) {
          return failure(name, 'Argument items must contain at least one meal item object.');
        }
        const notes = readString(parsed, ['notes', 'note', 'description']);
        if (!deps.logMeal) {
          return failure(name, 'log_meal is not configured in this environment.');
        }
        const data = await deps.logMeal({
          title,
          mealType,
          items,
          ...(notes ? { notes } : {}),
        });
        const dataRecord = isRecord(data) ? data : {};
        const savedId =
          typeof dataRecord.id === 'string' && dataRecord.id
            ? ` (id ${dataRecord.id})`
            : '';
        const calories =
          typeof dataRecord.totalCalories === 'number'
            ? `, ${formatKcal(dataRecord.totalCalories)}`
            : '';
        return {
          name,
          ok: true,
          data,
          summary: `Logged "${title}" as ${mealType} with ${items.length} item${items.length === 1 ? '' : 's'}${calories}${savedId}.`,
        };
      }

      case 'get_daily_summary': {
        const dateKey = readString(parsed, ['date_key', 'dateKey', 'date']);
        if (dateKey && !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
          return failure(name, `Invalid date_key "${dateKey}". Use YYYY-MM-DD.`);
        }
        if (!deps.getDailySummary) {
          return failure(name, 'get_daily_summary is not configured in this environment.');
        }
        const data = await deps.getDailySummary(dateKey);
        const record = isRecord(data) ? data : {};
        const resolvedDate =
          typeof record.dateKey === 'string' ? record.dateKey : dateKey ?? 'today';
        const calories =
          typeof record.totalCalories === 'number'
            ? `${Math.round(record.totalCalories)} kcal`
            : 'calories n/a';
        const protein =
          typeof record.totalProteinG === 'number'
            ? `${Math.round(record.totalProteinG)}g protein`
            : null;
        const mealCount =
          typeof record.mealCount === 'number' ? `${record.mealCount} meal(s)` : null;
        const detail = [calories, protein, mealCount].filter(Boolean).join(', ');
        return {
          name,
          ok: true,
          data,
          summary: `Daily summary for ${resolvedDate}: ${detail}.`,
        };
      }

      default:
        return failure(name, `Unknown tool "${name}".`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return failure(name, `${name} failed: ${message}`);
  }
}

/** Convenience wrapper so callers can pass a ToolExecutor around. */
export function createToolExecutor(deps: ToolDependencies): ToolExecutor {
  return {
    execute: (name, args) => executeToolCall(name, args, deps),
  };
}

const MODEL_FOOD_FIELDS: Array<keyof SgFoodItem> = [
  'id',
  'name',
  'aliases',
  'category',
  'servingDesc',
  'servingGrams',
  'calories',
  'proteinG',
  'carbsG',
  'fatG',
  'fiberG',
  'sodiumMg',
  'sugarG',
  'source',
  'chainName',
];

function compactFoodItemForModel(item: SgFoodItem): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of MODEL_FOOD_FIELDS) {
    const value = item[field];
    if (value !== undefined && value !== null && value !== '') {
      out[field] = value;
    }
  }
  return out;
}

function compactDataForModel(data: unknown): unknown {
  if (Array.isArray(data)) {
    return data.slice(0, 8).map((entry) => {
      if (isRecord(entry) && typeof (entry as Partial<SgFoodItem>).name === 'string') {
        return compactFoodItemForModel(entry as unknown as SgFoodItem);
      }
      return entry;
    });
  }
  return data;
}

/**
 * Serialises a tool execution result into the compact JSON string placed in
 * the `tool` / `functionResponse` message consumed by the model.
 */
export function formatToolResultForModel(result: ToolExecutionResult): string {
  const payload: Record<string, unknown> = {
    name: result.name,
    ok: result.ok,
    summary: result.summary,
  };
  if (result.error) payload.error = result.error;
  if (result.data !== null && result.data !== undefined) {
    payload.data = compactDataForModel(result.data);
  }
  return JSON.stringify(payload);
}
