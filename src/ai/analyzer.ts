import type {
  AiProviderMode,
  FoodSource,
  MealDraft,
  MealItem,
  MealType,
  StreamEvent,
} from '../types';
import { AI_PLANS, AiPlanError, requestOnPlan, type AiPlanKey } from './aiPlans';
import { recordAiTrace } from '../services/aiTrace';
import { prepareMealImage, type PreparedImage } from './imagePrep';
import { runLocalHeuristic, LOCAL_HEURISTIC_MODEL, type HeuristicMealInput } from './localHeuristic';
import {
  buildMealUserPrompt,
  FOOD_ESTIMATION_SYSTEM_PROMPT,
  formatSgtClock,
  inferSgtMealType,
} from './prompts';
import { buildLeftoversPrompt, LEFTOVERS_REPLY_SCHEMA, LEFTOVERS_SYSTEM_PROMPT, readLeftovers, type LeftoverItem, type Leftovers } from './leftovers';
import {
  buildVisionScanPrompt,
  countWrittenItems,
  fuseVisionItems,
  matchTypedMeal,
  readVisionItems,
  repairVisionReply,
  VISION_REPLY_SCHEMA,
  VISION_SCAN_SYSTEM_PROMPT,
} from './visionScan';
import {
  parseSseStream,
  parseSseText,
  type ParsedStreamEvent,
  type SseStreamSource,
  type StreamAccumulator,
} from './sseParser';
import {
  executeToolCall,
  formatSourceLabel,
  formatToolResultForModel,
  getGeminiTools,
  normalizeMealType,
  OPENAI_TOOL_DEFINITIONS,
  VALID_FOOD_SOURCES,
  VALID_MEAL_TYPES,
  type ToolDependencies,
} from './tools';

/* -------------------------------------------------------------------------- */
/* Public configuration types                                                 */
/* -------------------------------------------------------------------------- */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_LITE_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';
export const DEFAULT_DEEPSEEK_V4_MODEL = 'deepseek-v4.1-flash';
export const DEFAULT_OPENROUTER_MODEL = 'deepseek/deepseek-v4.1-flash';
export const DEFAULT_OPENROUTER_FALLBACK_MODEL = 'google/gemini-3.5-flash-lite';
/** Rock-solid vision fallback chain used on OpenRouter for meal photos. */
export const OPENROUTER_VISION_FALLBACK_MODELS: readonly string[] = [
  'google/gemini-3.5-flash-lite',
  'openai/gpt-4o-mini',
  'deepseek/deepseek-v4.1-flash',
];
export const OPENROUTER_CHAT_COMPLETIONS_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
export const DEFAULT_MAX_TOOL_ROUNDS = 4;
export const MAX_MEAL_PHOTOS = 4;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AnalyzeMealInput {
  /** Free-text meal description in English, Singlish or Mandarin. */
  text?: string;
  /** Local camera/library URI that expo-image-manipulator can read. */
  imageUri?: string;
  /** Multiple local URIs for one meal (main, sides, drink — up to 4 photos). */
  imageUris?: string[];
  /** Raw base64 or a `data:image/...;base64,...` URL. */
  imageBase64?: string;
  /** Multiple base64/data-URL photos for one meal (up to 4 photos). */
  imagesBase64?: Array<{ base64: string; mimeType?: string }>;
  imageMimeType?: string;
  /** Data URL alternative to imageBase64. */
  imageDataUrl?: string;
  barcode?: string;
  mealType?: MealType;
  title?: string;
  notes?: string;
  /** Overrides the current clock for prompt context and meal-type inference. */
  now?: Date | string;
  /** Optional already-prepared image (skips recompression). */
  preparedImage?: PreparedImage;
  /** Same id for retries and corrections of one photo, so it counts as one scan. */
  scanId?: string;
}

export interface AnalyzerConfig {
  mode: AiProviderMode;
  /** Connected AI plans in order of preference (own_plan). */
  aiPlans?: AiPlanKey[];

  /** Google AI Studio BYOK settings (gemini_byok). */
  geminiApiKey?: string;
  /** Alias for geminiApiKey accepted from some callers/settings screens. */
  geminiKey?: string;
  geminiModel?: string;
  geminiBaseUrl?: string;

  /** DeepSeek BYOK settings (deepseek_byok). */
  deepseekApiKey?: string;
  deepseekKey?: string;
  deepseekModel?: string;
  deepseekBaseUrl?: string;

  /** OpenRouter model id (proxy default or BYOK; defaults to DeepSeek V4.1 Flash). */
  openRouterModel?: string;
  /**
   * Tucked-away developer BYOK. When `mode === 'openrouter_paid'` and this key
   * is set, the app calls OpenRouter directly with the user's own key instead
   * of the cloud proxy.
   */
  openRouterByokKey?: string;
  /** Monthly BYOK scan cap (checked before any request is made). */
  openRouterMonthlyCap?: number;
  /** BYOK scans already used this month. */
  openRouterScansUsed?: number;
  /** Called once after each successful OpenRouter BYOK scan (bump the counter). */
  onOpenRouterByokScan?: () => void | Promise<void>;
  /** Bearer auth token for the Otterly Fit cloud proxy. */
  authToken?: string;
  accessToken?: string;
  /** Direct URL for the Otterly Fit AI proxy endpoint (e.g. Convex `/ai/analyze`). */
  proxyUrl?: string;

  /** Injectable fetch for tests/evals; defaults to global fetch. */
  fetchImpl?: FetchLike;
  maxToolRounds?: number;
  /**
   * Enables the fast single-shot vision path for photo scans: one
   * non-streaming JSON request (no tools) followed by instant on-device SG
   * Food DB grounding. Defaults on in the app runtime and off under Jest so
   * multi-turn tool-loop tests keep exercising the full loop.
   */
  fastVisionMode?: boolean;
  /** Alias for `fastVisionMode`. */
  fastSingleShot?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  requestTimeoutMs?: number;
  /** Default clock override when AnalyzeMealInput.now is absent. */
  now?: Date | string;
}

export interface AiEngineErrorOptions {
  status?: number;
  code?: string;
  provider?: string;
  quotaExceeded?: boolean;
  retryAfterSeconds?: number;
  cause?: unknown;
}

export class AiEngineError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly provider?: string;
  readonly quotaExceeded: boolean;
  readonly retryAfterSeconds?: number;
  readonly cause?: unknown;

  constructor(message: string, options: AiEngineErrorOptions = {}) {
    super(message);
    this.name = 'AiEngineError';
    this.status = options.status;
    this.code = options.code;
    this.provider = options.provider;
    this.quotaExceeded = options.quotaExceeded === true;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.cause = options.cause;
    // Keep instanceof working when compiled down to ES5-ish runtimes.
    Object.setPrototypeOf(this, AiEngineError.prototype);
  }
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const match = /-?\d+(?:\.\d+)?/.exec(value.replace(/,/g, ''));
    if (match) {
      const parsed = Number(match[0]);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function readStringField(record: UnknownRecord, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function getHeader(response: Response, name: string): string {
  try {
    if (response.headers && typeof response.headers.get === 'function') {
      return response.headers.get(name) ?? '';
    }
  } catch {
    // Ignore unusual mock responses.
  }
  return '';
}

function parseNow(value: Date | string | undefined): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

export function resolveModelForMode(config: AnalyzerConfig): string {
  switch (config.mode) {
    case 'gemini_byok':
      return config.geminiModel?.trim() || DEFAULT_GEMINI_MODEL;
    case 'deepseek_byok':
      return config.deepseekModel?.trim() || DEFAULT_DEEPSEEK_MODEL;
    case 'openrouter_paid':
      return config.openRouterModel?.trim() || DEFAULT_OPENROUTER_MODEL;
    case 'own_plan':
      return config.aiPlans?.[0] ? AI_PLANS[config.aiPlans[0].id].photoModels[0] : '';
    case 'local_heuristic':
      return LOCAL_HEURISTIC_MODEL;
    default:
      return '';
  }
}

/* -------------------------------------------------------------------------- */
/* Draft parsing / normalisation                                              */
/* -------------------------------------------------------------------------- */

export interface DraftContext {
  input: AnalyzeMealInput;
  mealType: MealType;
  explicitMealType?: MealType;
  aiProvider: AiProviderMode;
  aiModel: string;
  now: Date;
}

type MealItemWithReasoning = MealItem & { reasoning?: string };

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  return slug || 'food';
}

function normalizeRawItem(
  raw: UnknownRecord,
  index: number,
  _ctx: DraftContext,
): MealItemWithReasoning {
  const rawSource = readStringField(raw, ['source'])?.toLowerCase();
  const source: FoodSource =
    rawSource && (VALID_FOOD_SOURCES as readonly string[]).includes(rawSource)
      ? (rawSource as FoodSource)
      : 'ai_estimate';

  const rawMatchedId = raw.matchedFoodId ?? raw.matched_food_id ?? raw.foodId ?? raw.food_id;
  let matchedFoodId: string | undefined;
  if (typeof rawMatchedId === 'string') {
    const trimmed = rawMatchedId.trim();
    if (trimmed && !/^(null|undefined|none|n\/a)$/i.test(trimmed)) matchedFoodId = trimmed;
  } else if (typeof rawMatchedId === 'number' && Number.isFinite(rawMatchedId)) {
    matchedFoodId = String(rawMatchedId);
  }

  const name = readStringField(raw, ['name', 'food', 'item', 'title']) ?? 'Food item';

  const portionMultiplierRaw = toFiniteNumber(
    raw.portionMultiplier ?? raw.portion_multiplier ?? raw.multiplier,
    1,
  );
  const portionMultiplier = portionMultiplierRaw > 0 ? Math.round(portionMultiplierRaw * 100) / 100 : 1;

  const portionLabel =
    readStringField(raw, [
      'portionLabel',
      'portion_label',
      'portion',
      'servingDesc',
      'serving_desc',
      'serving',
    ]) ??
    (portionMultiplier === 1 ? '1 serving' : `${portionMultiplier} servings`);

  const grams = Math.max(
    0,
    Math.round(toFiniteNumber(raw.grams ?? raw.weightG ?? raw.weight_g ?? raw.servingGrams, 0)),
  );
  const calories = Math.max(0, Math.round(toFiniteNumber(raw.calories ?? raw.kcal ?? raw.energyKcal, 0)));
  const proteinG = Math.max(0, round1(toFiniteNumber(raw.proteinG ?? raw.protein_g ?? raw.protein, 0)));
  const carbsG = Math.max(0, round1(toFiniteNumber(raw.carbsG ?? raw.carbs_g ?? raw.carbs ?? raw.carbG, 0)));
  const fatG = Math.max(0, round1(toFiniteNumber(raw.fatG ?? raw.fat_g ?? raw.fat, 0)));

  const uncertaintyRaw = toFiniteNumber(
    raw.uncertaintyPct ?? raw.uncertainty_pct ?? raw.uncertainty,
    NaN,
  );
  const uncertaintyPct = Number.isFinite(uncertaintyRaw)
    ? round1(clamp(uncertaintyRaw, 1, 60))
    : 10;

  const confidenceRaw = toFiniteNumber(raw.confidence, NaN);
  const confidence = Number.isFinite(confidenceRaw)
    ? round2(clamp(confidenceRaw, 0, 1))
    : round2(clamp(1 - uncertaintyPct / 100, 0.2, 0.95));

  const providedId = readStringField(raw, ['id']);
  const id = providedId ?? `item_${index + 1}_${slugify(name)}`;

  const fiberRaw = raw.fiberG ?? raw.fiber_g ?? raw.fiber;
  const sodiumRaw = raw.sodiumMg ?? raw.sodium_mg ?? raw.sodium;

  const item: MealItemWithReasoning = {
    id,
    name,
    ...(matchedFoodId ? { matchedFoodId } : {}),
    portionLabel,
    portionMultiplier,
    grams,
    calories,
    proteinG,
    carbsG,
    fatG,
    ...(fiberRaw !== undefined && Number.isFinite(toFiniteNumber(fiberRaw, NaN))
      ? { fiberG: Math.max(0, round1(toFiniteNumber(fiberRaw, 0))) }
      : {}),
    ...(sodiumRaw !== undefined && Number.isFinite(toFiniteNumber(sodiumRaw, NaN))
      ? { sodiumMg: Math.max(0, Math.round(toFiniteNumber(sodiumRaw, 0))) }
      : {}),
    source,
    sourceLabel: formatSourceLabel(source),
    confidence,
    uncertaintyPct,
  };

  const reasoning = readStringField(raw, ['reasoning', 'why', 'explanation', 'note']);
  if (reasoning) item.reasoning = reasoning;
  return item;
}

function normalizeRawItems(rawItems: unknown[], ctx: DraftContext): MealItemWithReasoning[] {
  const items = rawItems
    .filter(isRecord)
    .map((raw, index) => normalizeRawItem(raw, index, ctx));
  const seen = new Map<string, number>();
  return items.map((item) => {
    const count = seen.get(item.id) ?? 0;
    seen.set(item.id, count + 1);
    if (count === 0) return item;
    return { ...item, id: `${item.id}_${count + 1}` };
  });
}

function computeItemTotals(items: MealItem[]): {
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  uncertaintyPct: number;
} {
  const totalCalories = Math.round(items.reduce((sum, item) => sum + (item.calories || 0), 0));
  const totalProteinG = round1(items.reduce((sum, item) => sum + (item.proteinG || 0), 0));
  const totalCarbsG = round1(items.reduce((sum, item) => sum + (item.carbsG || 0), 0));
  const totalFatG = round1(items.reduce((sum, item) => sum + (item.fatG || 0), 0));
  const weights = items.map((item) => Math.max(1, item.calories || 0));
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const weightedUncertainty =
    weightSum > 0
      ? items.reduce(
          (sum, item, index) => sum + (item.uncertaintyPct || 10) * weights[index],
          0,
        ) / weightSum
      : 10;
  return {
    totalCalories,
    totalProteinG,
    totalCarbsG,
    totalFatG,
    uncertaintyPct: round1(clamp(weightedUncertainty, 1, 60)),
  };
}

function fallbackTitleFor(input: AnalyzeMealInput, items: MealItem[]): string {
  if (input.title?.trim()) return input.title.trim().slice(0, 90);
  if (input.text?.trim()) {
    const text = input.text.trim().replace(/\s+/g, ' ');
    return (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, 90);
  }
  if (items.length > 0) {
    return items
      .slice(0, 3)
      .map((item) => item.name)
      .join(' + ')
      .slice(0, 90);
  }
  return 'Meal';
}

function normalizeMealDraft(raw: UnknownRecord, ctx: DraftContext): MealDraft {
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  if (rawItems.length === 0) {
    throw new AiEngineError('The AI response did not include any meal items.', {
      code: 'invalid_model_output',
      provider: ctx.aiProvider,
    });
  }
  const items = normalizeRawItems(rawItems, ctx);
  const totals = computeItemTotals(items);
  const rawUncertainty = toFiniteNumber(
    raw.uncertaintyPct ?? raw.uncertainty_pct ?? raw.uncertainty,
    NaN,
  );
  const uncertaintyPct = Number.isFinite(rawUncertainty)
    ? round1(clamp(rawUncertainty, 1, 60))
    : totals.uncertaintyPct;
  const title = readStringField(raw, ['title', 'name']) ?? fallbackTitleFor(ctx.input, items);
  const mealType =
    ctx.explicitMealType ?? normalizeMealType(raw.mealType ?? raw.meal_type, ctx.mealType);
  const itemReasoning = items
    .map((item) => item.reasoning)
    .filter((value): value is string => Boolean(value && value.trim()))
    .join(' ');
  const reasoning =
    readStringField(raw, ['reasoning', 'explanation', 'summary']) ?? itemReasoning;

  return {
    title,
    mealType,
    items,
    totalCalories: totals.totalCalories,
    totalProteinG: totals.totalProteinG,
    totalCarbsG: totals.totalCarbsG,
    totalFatG: totals.totalFatG,
    uncertaintyPct,
    reasoning:
      reasoning && reasoning.trim()
        ? reasoning
        : `Estimated from ${items.length} grounded item(s).`,
    aiProvider: ctx.aiProvider,
    aiModel: ctx.aiModel,
  };
}

/* -------------------------------------------------------------------------- */
/* Robust JSON extraction (model output, code fences, partial streams)        */
/* -------------------------------------------------------------------------- */

function stripCodeFences(text: string): string {
  return text.replace(/```(?:json|JSON)?\s*/g, '').replace(/```/g, '');
}

function extractBalancedJsonObject(text: string): string | null {
  const cleaned = stripCodeFences(text);
  const start = cleaned.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return cleaned.slice(start, i + 1);
    }
  }
  return null;
}

function repairJsonLike(input: string): string {
  const text = input.trim();
  let out = '';
  const stack: string[] = [];
  let inString = false;
  let escape = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '{') {
      stack.push('}');
      out += ch;
      continue;
    }
    if (ch === '[') {
      stack.push(']');
      out += ch;
      continue;
    }
    if (ch === '}' || ch === ']') {
      out = out.replace(/,\s*$/, '');
      const expected = stack[stack.length - 1];
      if (expected === ch) stack.pop();
      out += ch;
      continue;
    }
    out += ch;
  }

  if (inString) out += '"';

  const stripDangling = (value: string): string =>
    value
      .replace(/,\s*$/, '')
      .replace(/,\s*"(?:\\.|[^"\\])*"\s*:\s*$/, '')
      .replace(/,\s*"(?:\\.|[^"\\])*"\s*$/, '')
      .replace(/,\s*$/, '');

  out = stripDangling(out);
  while (stack.length > 0) {
    out = stripDangling(out);
    out += stack.pop();
  }
  return out;
}

function parseJsonRecord(candidate: string): UnknownRecord | null {
  const tryParse = (value: string): UnknownRecord | null => {
    try {
      const parsed: unknown = JSON.parse(value);
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  const trimmed = candidate.trim();
  if (!trimmed) return null;

  const direct = tryParse(trimmed);
  if (direct) return direct;

  const balanced = extractBalancedJsonObject(trimmed);
  if (balanced) {
    const parsed = tryParse(balanced);
    if (parsed) return parsed;
    const repaired = tryParse(repairJsonLike(balanced));
    if (repaired) return repaired;
  }

  if (trimmed.startsWith('{')) {
    const repaired = tryParse(repairJsonLike(stripCodeFences(trimmed)));
    if (repaired) return repaired;
  }
  return null;
}

function extractPartialItems(text: string): UnknownRecord[] {
  const cleaned = stripCodeFences(text);
  const itemsMatch = /"items"\s*:\s*\[/.exec(cleaned);
  if (!itemsMatch) return [];
  const startIndex = (itemsMatch.index ?? 0) + itemsMatch[0].length;

  const items: UnknownRecord[] = [];
  let objectStart = -1;
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = startIndex; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (objectStart === -1) {
        objectStart = i;
        depth = 0;
      }
      depth += 1;
      continue;
    }
    if (ch === '}') {
      if (objectStart !== -1) {
        depth -= 1;
        if (depth === 0) {
          const candidate = cleaned.slice(objectStart, i + 1);
          const parsed = parseJsonRecord(candidate);
          if (parsed) items.push(parsed);
          objectStart = -1;
        }
      }
      continue;
    }
    if (ch === ']' && objectStart === -1) break;
  }
  return items;
}

function extractPartialStringField(text: string, key: string): string | undefined {
  const pattern = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`);
  const match = pattern.exec(text);
  if (!match) return undefined;
  try {
    const parsed: unknown = JSON.parse(`"${match[1]}"`);
    return typeof parsed === 'string' && parsed.trim() ? parsed.trim() : undefined;
  } catch {
    return match[1].trim() || undefined;
  }
}

/**
 * Parses a partial JSON stream and returns a draft snapshot as soon as each
 * item object is complete. Returns null until at least one full item exists.
 */
export function parsePartialMealDraftFromText(
  text: string,
  ctx: DraftContext,
): Partial<MealDraft> | null {
  const rawItems = extractPartialItems(text);
  if (rawItems.length === 0) return null;
  const items = normalizeRawItems(rawItems, ctx);
  if (items.length === 0) return null;
  const totals = computeItemTotals(items);
  const title = extractPartialStringField(text, 'title') ?? fallbackTitleFor(ctx.input, items);
  const mealType =
    ctx.explicitMealType ??
    normalizeMealType(extractPartialStringField(text, 'mealType'), ctx.mealType);

  return {
    title,
    mealType,
    items,
    totalCalories: totals.totalCalories,
    totalProteinG: totals.totalProteinG,
    totalCarbsG: totals.totalCarbsG,
    totalFatG: totals.totalFatG,
    uncertaintyPct: totals.uncertaintyPct,
    reasoning: 'Estimating meal breakdown from grounded components…',
    aiProvider: ctx.aiProvider,
    aiModel: ctx.aiModel,
  };
}

/** Parses the model's final response (raw JSON, fenced JSON, or truncated JSON). */
export function parseMealDraftFromModelText(
  text: string,
  ctx: DraftContext,
): MealDraft {
  const parsed = parseJsonRecord(text);
  if (parsed && Array.isArray(parsed.items) && parsed.items.length > 0) {
    return normalizeMealDraft(parsed, ctx);
  }

  // Salvage a truncated stream if complete item objects were already emitted.
  const rawItems = extractPartialItems(text);
  if (rawItems.length > 0) {
    return normalizeMealDraft(
      {
        title: extractPartialStringField(text, 'title'),
        mealType: extractPartialStringField(text, 'mealType'),
        items: rawItems,
      },
      ctx,
    );
  }

  throw new AiEngineError(
    'Otterly Fit AI returned an invalid meal breakdown. Please try again.',
    { code: 'invalid_model_output', provider: ctx.aiProvider },
  );
}

/* -------------------------------------------------------------------------- */
/* Streaming partial-draft tracker                                            */
/* -------------------------------------------------------------------------- */

class StreamingDraftTracker {
  private text = '';
  private lastAttemptLength = 0;
  private lastItemCount = 0;
  private readonly ctx: DraftContext;
  private readonly onEvent: (event: StreamEvent) => void;

  constructor(ctx: DraftContext, onEvent: (event: StreamEvent) => void) {
    this.ctx = ctx;
    this.onEvent = onEvent;
  }

  push(delta: string): void {
    this.text += delta;
    if (this.text.length < 24) return;
    const shouldAttempt =
      this.text.length - this.lastAttemptLength >= 48 ||
      delta.includes('}') ||
      delta.includes(']');
    if (!shouldAttempt) return;
    this.tryEmit();
  }

  finish(): void {
    this.tryEmit();
  }

  private tryEmit(): void {
    this.lastAttemptLength = this.text.length;
    if (!this.text.includes('"items"')) return;
    const draft = parsePartialMealDraftFromText(this.text, this.ctx);
    if (!draft || !draft.items) return;
    if (draft.items.length <= this.lastItemCount) return;
    this.lastItemCount = draft.items.length;
    this.onEvent({ type: 'partial_meal', draft });
  }
}

/* -------------------------------------------------------------------------- */
/* HTTP + SSE transport helpers                                               */
/* -------------------------------------------------------------------------- */

export interface HttpErrorInfo {
  message: string;
  code?: string;
  quotaExceeded?: boolean;
  retryAfterSeconds?: number;
}

async function readHttpErrorInfo(response: Response): Promise<HttpErrorInfo> {
  let raw = '';
  try {
    raw = await response.text();
  } catch {
    raw = '';
  }

  let payload: unknown;
  try {
    payload = raw ? JSON.parse(raw) : undefined;
  } catch {
    payload = undefined;
  }

  const record = isRecord(payload) ? payload : {};
  const errorRecord = isRecord(record.error) ? record.error : undefined;

  let message =
    (errorRecord && readStringField(errorRecord, ['message', 'detail', 'status', 'type'])) ||
    readStringField(record, ['message', 'detail', 'error', 'msg']) ||
    '';
  if (!message) message = raw.trim().slice(0, 300);
  if (!message) message = response.statusText || `HTTP ${response.status}`;

  const codeValue =
    readStringField(record, ['code', 'error_code', 'errorCode']) ??
    (errorRecord ? readStringField(errorRecord, ['code', 'type', 'status']) : undefined) ??
    (typeof record.error === 'string' && record.error.trim() ? record.error.trim() : undefined);
  const code = typeof codeValue === 'string' ? codeValue : undefined;

  const quotaExceeded =
    response.status === 429 ||
    (code ? /quota|rate.?limit|daily/i.test(code) : false) ||
    /daily limit|quota|rate.?limit|too many requests|credits/i.test(message);

  let retryAfterSeconds: number | undefined;
  const retryAfterHeader = getHeader(response, 'retry-after');
  if (retryAfterHeader) {
    const parsed = Number(retryAfterHeader);
    if (Number.isFinite(parsed) && parsed >= 0) retryAfterSeconds = parsed;
  }

  return {
    message,
    ...(code ? { code } : {}),
    ...(quotaExceeded ? { quotaExceeded: true } : {}),
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };
}

async function buildHttpError(
  response: Response,
  providerLabel: string,
  providerTag: string,
): Promise<AiEngineError> {
  const info = await readHttpErrorInfo(response);
  const quota = info.quotaExceeded === true || response.status === 429;
  let message: string;
  if (providerTag === 'openrouter_proxy' && quota) {
    message = `${providerLabel} daily quota/rate limit reached: ${info.message}. Try your own Gemini or DeepSeek key, or try again later.`;
  } else if (response.status === 401 || response.status === 403) {
    message = `${providerLabel} rejected the API credentials (${response.status}): ${info.message}`;
  } else {
    message = `${providerLabel} error ${response.status}: ${info.message}`;
  }
  return new AiEngineError(message, {
    status: response.status,
    code: info.code ?? (quota ? 'rate_limited' : `http_${response.status}`),
    provider: providerTag,
    ...(quota ? { quotaExceeded: true } : {}),
    ...(info.retryAfterSeconds !== undefined
      ? { retryAfterSeconds: info.retryAfterSeconds }
      : {}),
  });
}

function accumulatorFromRawText(
  rawText: string,
  onParsedEvent: (event: ParsedStreamEvent) => void,
): StreamAccumulator {
  const trimmed = rawText.trim();
  if (!trimmed) return parseSseText('', onParsedEvent, { provider: 'auto' });
  const looksLikeSse = /^(?:data:|event:|:)/m.test(trimmed);
  const sseText = looksLikeSse
    ? trimmed
    : `data: ${trimmed.replace(/\r?\n/g, ' ')}\n\n`;
  return parseSseText(sseText, onParsedEvent, { provider: 'auto' });
}

interface StreamingRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  fetchFn: FetchLike;
  providerLabel: string;
  providerTag: string;
  timeoutMs?: number;
  onParsedEvent: (event: ParsedStreamEvent) => void;
}

async function postStreamingJson(request: StreamingRequest): Promise<StreamAccumulator> {
  const controller =
    request.timeoutMs && request.timeoutMs > 0 && typeof AbortController !== 'undefined'
      ? new AbortController()
      : null;
  const timer =
    controller && request.timeoutMs
      ? setTimeout(() => controller.abort(), request.timeoutMs)
      : null;

  try {
    let response: Response;
    try {
      response = await request.fetchFn(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(request.body),
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (error) {
      if (controller?.signal.aborted) {
        throw new AiEngineError(
          `${request.providerLabel} request timed out after ${request.timeoutMs} ms.`,
          {
            code: 'timeout',
            provider: request.providerTag,
            cause: error,
          },
        );
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new AiEngineError(`${request.providerLabel} request failed: ${message}`, {
        code: 'network_error',
        provider: request.providerTag,
        cause: error,
      });
    }

    if (!response || typeof response !== 'object') {
      throw new AiEngineError(`${request.providerLabel} returned an empty response.`, {
        code: 'empty_response',
        provider: request.providerTag,
      });
    }

    if (!response.ok) {
      throw await buildHttpError(response, request.providerLabel, request.providerTag);
    }

    const contentType = getHeader(response, 'content-type').toLowerCase();
    let accumulator: StreamAccumulator;
    const responseBody = response.body as unknown;
    const hasReadableBody =
      Boolean(responseBody) &&
      typeof (responseBody as { getReader?: unknown }).getReader === 'function';

    if (contentType.includes('application/json') || !hasReadableBody) {
      // React Native Hermes can expose a non-streaming `response.body` without
      // `getReader`; reading the full body as text is always reliable there.
      const rawText = await response.text();
      accumulator = accumulatorFromRawText(rawText, request.onParsedEvent);
    } else {
      accumulator = await parseSseStream(
        responseBody as unknown as SseStreamSource,
        request.onParsedEvent,
        { provider: 'auto' },
      );
    }

    if (accumulator.errors.length > 0) {
      throw new AiEngineError(
        `${request.providerLabel} stream error: ${accumulator.errors.join('; ')}`,
        { code: 'stream_error', provider: request.providerTag },
      );
    }
    return accumulator;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface JsonRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  fetchFn: FetchLike;
  providerLabel: string;
  providerTag: string;
  timeoutMs?: number;
}

/** Single non-streaming JSON POST with the same timeout/error mapping. */
async function postJsonRequest(request: JsonRequest): Promise<{
  payload: unknown;
  status: number;
}> {
  const controller =
    request.timeoutMs && request.timeoutMs > 0 && typeof AbortController !== 'undefined'
      ? new AbortController()
      : null;
  const timer =
    controller && request.timeoutMs
      ? setTimeout(() => controller.abort(), request.timeoutMs)
      : null;

  try {
    let response: Response;
    try {
      response = await request.fetchFn(request.url, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(request.body),
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (error) {
      if (controller?.signal.aborted) {
        throw new AiEngineError(
          `${request.providerLabel} request timed out after ${request.timeoutMs} ms.`,
          {
            code: 'timeout',
            provider: request.providerTag,
            cause: error,
          },
        );
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new AiEngineError(`${request.providerLabel} request failed: ${message}`, {
        code: 'network_error',
        provider: request.providerTag,
        cause: error,
      });
    }

    if (!response || typeof response !== 'object') {
      throw new AiEngineError(`${request.providerLabel} returned an empty response.`, {
        code: 'empty_response',
        provider: request.providerTag,
      });
    }

    if (!response.ok) {
      throw await buildHttpError(response, request.providerLabel, request.providerTag);
    }

    const status = typeof response.status === 'number' ? response.status : 200;
    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      throw new AiEngineError(`${request.providerLabel} returned an invalid JSON response.`, {
        code: 'invalid_model_output',
        status,
        provider: request.providerTag,
        cause: error,
      });
    }
    return { payload, status };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* -------------------------------------------------------------------------- */
/* Tool-calling loops                                                         */
/* -------------------------------------------------------------------------- */

interface MealScanTraceState {
  provider: string;
  model: string;
  imageCount: number;
  roundTrips: number;
  httpStatus?: number;
  fallbackUsed: boolean;
  note?: string;
}

interface LoopBase {
  input: AnalyzeMealInput;
  config: AnalyzerConfig;
  toolDeps: ToolDependencies;
  onEvent: (event: StreamEvent) => void;
  ctx: DraftContext;
  fetchFn: FetchLike;
  systemPrompt: string;
  userPrompt: string;
  images: PreparedImage[];
  model: string;
  maxToolRounds: number;
  temperature: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  trace?: MealScanTraceState;
  /** Another strict reply shape than a meal's. */
  replySchema?: Record<string, unknown>;
}

interface LoopResult {
  text: string;
  toolRoundsUsed: number;
  /** Model that actually produced the answer (differs after fallback). */
  modelUsed?: string;
  roundTrips: number;
  httpStatus?: number;
  fallbackUsed: boolean;
}

function parseToolArguments(raw: string): Record<string, unknown> {
  const trimmed = raw?.trim();
  if (!trimmed) return {};
  const parsed = parseJsonRecord(trimmed);
  return parsed ?? {};
}

function friendlyToolName(name: string): string {
  switch (name) {
    case 'search_sg_food_db':
      return 'Singapore food database';
    case 'lookup_chain_menu':
      return 'chain menu database';
    case 'lookup_barcode':
      return 'barcode lookup';
    case 'log_meal':
      return 'food diary';
    case 'get_daily_summary':
      return 'daily summary';
    default:
      return name;
  }
}

function statusForToolCalls(calls: Array<{ name: string }>): string {
  if (calls.length === 1) {
    return `Grounding your meal with the ${friendlyToolName(calls[0].name)}…`;
  }
  const uniqueNames = Array.from(new Set(calls.map((call) => friendlyToolName(call.name))));
  if (uniqueNames.length === 1) {
    return `Grounding ${calls.length} components with the ${uniqueNames[0]}…`;
  }
  return `Grounding ${calls.length} components against Singapore food databases…`;
}

async function runOpenAiCompatibleLoop(
  base: LoopBase,
  provider: 'deepseek' | 'openrouter_proxy' | 'openrouter_byok',
): Promise<LoopResult> {
  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: base.systemPrompt },
    {
      role: 'user',
      content: buildOpenAiUserContent(base.userPrompt, base.images),
    },
  ];

  let toolRoundsUsed = 0;
  const maxToolRounds = base.maxToolRounds;
  const hasImages = base.images.length > 0;
  const modelChain =
    provider === 'openrouter_byok'
      ? buildOpenRouterByokModelChain(base.model, hasImages, Boolean(base.config.openRouterModel?.trim()))
      : [base.model];
  let modelIndex = 0;
  let activeModel = modelChain[0] ?? base.model;
  let roundTrips = 0;
  let httpStatus: number | undefined;
  let fallbackUsed = false;

  for (let step = 0; step <= maxToolRounds; step += 1) {
    const allowTools = toolRoundsUsed < maxToolRounds;
    let url: string;
    let headers: Record<string, string>;
    let providerLabel: string;

    if (provider === 'deepseek') {
      const apiKey = base.config.deepseekApiKey?.trim() || base.config.deepseekKey?.trim() || '';
      if (!apiKey) {
        throw new AiEngineError(
          'DeepSeek API key is missing. Add your DeepSeek key in Settings or choose another provider.',
          { code: 'missing_api_key', provider: 'deepseek' },
        );
      }
      url = resolveChatCompletionsUrl(base.config.deepseekBaseUrl ?? DEFAULT_DEEPSEEK_BASE_URL);
      headers = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${apiKey}`,
      };
      providerLabel = 'DeepSeek';
    } else if (provider === 'openrouter_byok') {
      const apiKey = base.config.openRouterByokKey?.trim() ?? '';
      if (!apiKey) {
        throw new AiEngineError(
          'OpenRouter API key is missing. Add your OpenRouter key in Developer settings.',
          { code: 'missing_api_key', provider: 'openrouter_byok' },
        );
      }
      url = OPENROUTER_CHAT_COMPLETIONS_URL;
      headers = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://otterlyfit.emmanbuilds.com',
        'X-Title': 'Otterly Fit',
      };
      providerLabel = 'OpenRouter';
    } else {
      url = resolveProxyUrl(base.config);
      headers = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      };
      const bearer = base.config.authToken ?? base.config.accessToken;
      if (bearer) headers.Authorization = `Bearer ${bearer}`;
      providerLabel = 'Otterly Fit AI proxy';
    }

    const requestBody: Record<string, unknown> = {
      model: activeModel,
      messages,
      stream: true,
      temperature: base.temperature,
      max_tokens: base.maxOutputTokens ?? 2048,
      ...(allowTools
        ? { tools: OPENAI_TOOL_DEFINITIONS, tool_choice: 'auto' }
        : {}),
    };

    if (provider === 'openrouter_proxy') {
      requestBody.mode = 'openrouter_paid';
      requestBody.fallbackModel = hasImages
        ? OPENROUTER_VISION_FALLBACK_MODELS[0]
        : DEFAULT_OPENROUTER_FALLBACK_MODEL;
      requestBody.mealType = base.ctx.mealType;
      requestBody.dateKey = formatSgtClock(base.ctx.now).dateKey;
      if (base.ctx.input.scanId) requestBody.scan_id = base.ctx.input.scanId;
    }

    let tracker = new StreamingDraftTracker(base.ctx, base.onEvent);
    const sendRequest = (): Promise<StreamAccumulator> =>
      postStreamingJson({
        url,
        headers,
        body: requestBody,
        fetchFn: base.fetchFn,
        providerLabel,
        providerTag:
          provider === 'deepseek'
            ? 'deepseek'
            : provider === 'openrouter_byok'
              ? 'openrouter_byok'
              : 'openrouter_proxy',
        timeoutMs: base.timeoutMs,
        onParsedEvent: (event) => {
          if (event.type === 'text_delta') {
            base.onEvent({ type: 'token', text: event.text });
            tracker.push(event.text);
          }
        },
      });

    let accumulator: StreamAccumulator | null = null;
    while (accumulator === null) {
      roundTrips += 1;
      if (base.trace) {
        base.trace.roundTrips = roundTrips;
        base.trace.model = activeModel;
      }
      try {
        accumulator = await sendRequest();
        httpStatus = 200;
        if (base.trace) base.trace.httpStatus = httpStatus;
      } catch (error) {
        if (base.trace && error instanceof AiEngineError && error.status !== undefined) {
          base.trace.httpStatus = error.status;
        }
        if (
          (provider === 'openrouter_byok' || provider === 'openrouter_proxy') &&
          modelIndex + 1 < modelChain.length &&
          shouldFallbackModel(error)
        ) {
          modelIndex += 1;
          activeModel = modelChain[modelIndex];
          fallbackUsed = true;
          requestBody.model = activeModel;
          if (base.trace) {
            base.trace.fallbackUsed = true;
            base.trace.model = activeModel;
          }
          base.onEvent({
            type: 'status',
            message: 'Switching to backup AI model...',
          });
          tracker = new StreamingDraftTracker(base.ctx, base.onEvent);
          continue;
        }
        throw error;
      }
    }
    tracker.finish();

    if (accumulator.toolCalls.length > 0 && allowTools) {
      toolRoundsUsed += 1;
      const assistantToolCalls = accumulator.toolCalls.map((call) => ({
        id: call.id || `call_${call.index}`,
        type: 'function',
        function: {
          name: call.name,
          arguments: call.arguments || '{}',
        },
      }));
      messages.push({
        role: 'assistant',
        content: accumulator.text || null,
        tool_calls: assistantToolCalls,
      });

      base.onEvent({ type: 'status', message: statusForToolCalls(accumulator.toolCalls) });

      for (let i = 0; i < accumulator.toolCalls.length; i += 1) {
        const call = accumulator.toolCalls[i];
        const callId = assistantToolCalls[i].id;
        const args = parseToolArguments(call.arguments);
        base.onEvent({ type: 'tool_call', name: call.name, args });
        const result = await executeToolCall(call.name, args, base.toolDeps);
        base.onEvent({ type: 'tool_result', name: call.name, summary: result.summary });
        messages.push({
          role: 'tool',
          tool_call_id: callId,
          name: call.name,
          content: formatToolResultForModel(result),
        });
      }

      if (toolRoundsUsed >= maxToolRounds) {
        base.onEvent({
          type: 'status',
          message: 'Composing your final grounded breakdown…',
        });
      } else {
        base.onEvent({
          type: 'status',
          message: 'Reviewing the food database matches and drafting your breakdown…',
        });
      }
      continue;
    }

    return {
      text: accumulator.text,
      toolRoundsUsed,
      modelUsed: activeModel,
      roundTrips,
      httpStatus,
      fallbackUsed,
    };
  }

  return {
    text: '',
    toolRoundsUsed,
    modelUsed: activeModel,
    roundTrips,
    httpStatus,
    fallbackUsed,
  };
}

function buildOpenRouterByokModelChain(
  primary: string,
  hasVision: boolean,
  explicitPrimary: boolean,
): string[] {
  if (hasVision) {
    // When no explicit model was chosen the default DeepSeek text model cannot
    // see images, so go straight to the rock-solid vision chain.
    const ordered = explicitPrimary
      ? [primary, ...OPENROUTER_VISION_FALLBACK_MODELS]
      : [...OPENROUTER_VISION_FALLBACK_MODELS];
    return dedupeModelChain(ordered);
  }
  return dedupeModelChain([primary, DEFAULT_OPENROUTER_FALLBACK_MODEL]);
}

function dedupeModelChain(models: string[]): string[] {
  const seen = new Set<string>();
  return models.filter((model) => {
    const trimmed = model.trim();
    if (!trimmed || seen.has(trimmed)) return false;
    seen.add(trimmed);
    return true;
  });
}

const RETRYABLE_PROVIDER_MESSAGE_PATTERN =
  /high demand|overloaded|temporarily unavailable|resource exhausted|rate limit|too many requests|try again later|service unavailable|timed? ?out|network/i;

/** Errors worth retrying on the fallback model (model down / overloaded / unknown). */
function shouldFallbackModel(error: unknown): boolean {
  if (!(error instanceof AiEngineError)) return false;
  if (error.status === 401 || error.status === 403) return false;
  if (error.code === 'timeout' || error.code === 'network_error') return true;
  const status = error.status;
  if (status !== undefined) {
    if (status === 404 || status === 408 || status === 429) return true;
    if (status >= 500 && status <= 599) return true;
    return false;
  }
  if (error.code === 'stream_error' || error.code === 'model_not_found') {
    return RETRYABLE_PROVIDER_MESSAGE_PATTERN.test(error.message);
  }
  return false;
}

/** Backup Gemini models, tried in order. Google closed the 2.5 models to new keys, so they only add dead ends. */
export const GEMINI_FALLBACK_MODEL_CHAIN: readonly string[] = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
];

export function buildGeminiModelChain(primary?: string): string[] {
  const explicit = primary?.trim();
  const ordered = explicit ? [explicit, ...GEMINI_FALLBACK_MODEL_CHAIN] : [...GEMINI_FALLBACK_MODEL_CHAIN];
  const seen = new Set<string>();
  return ordered.filter((model) => {
    const trimmed = model.trim();
    if (!trimmed || seen.has(trimmed)) return false;
    seen.add(trimmed);
    return true;
  });
}

const GEMINI_RETRYABLE_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504]);

/** True when a Gemini call failed because the model is missing/overloaded/rate-limited. */
export function shouldFallbackGeminiModel(error: unknown): boolean {
  if (!(error instanceof AiEngineError)) return false;
  if (error.status === 401 || error.status === 403) return false;
  if (error.status !== undefined && GEMINI_RETRYABLE_STATUSES.has(error.status)) return true;
  if (error.status !== undefined && error.status >= 500 && error.status <= 599) return true;
  if (error.code === 'model_not_found' || error.code === 'http_404') return true;
  if (error.code === 'timeout' || error.code === 'network_error') return true;
  if (error.code === 'stream_error') {
    if (RETRYABLE_PROVIDER_MESSAGE_PATTERN.test(error.message)) return true;
  }
  return /models?\/[^\s]*(?:not found|no longer available|not supported|deprecated)|is no longer available|model.*(?:not found|unavailable|not available|not exist)|high demand|overloaded|temporarily unavailable|resource exhausted|rate limit|too many requests|try again later/i.test(
    error.message,
  );
}

function buildOpenAiUserContent(
  userPrompt: string,
  images: PreparedImage[],
): string | Array<Record<string, unknown>> {
  const usable = images.filter((image) => Boolean(image.base64 || image.dataUrl));
  if (usable.length === 0) return userPrompt;
  const parts: Array<Record<string, unknown>> = [{ type: 'text', text: userPrompt }];
  for (const image of usable) {
    const dataUrl =
      image.dataUrl ||
      `data:${image.mimeType || 'image/jpeg'};base64,${image.base64}`;
    parts.push({ type: 'image_url', image_url: { url: dataUrl } });
  }
  return parts;
}

function buildFallbackGeminiModelParts(
  accumulator: StreamAccumulator,
): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [];
  if (accumulator.text) parts.push({ text: accumulator.text });
  for (const call of accumulator.toolCalls) {
    parts.push({
      functionCall: {
        name: call.name,
        args: parseToolArguments(call.arguments),
      },
    });
  }
  return parts;
}

function stripGeminiThoughtMetadata(contents: Array<Record<string, unknown>>): void {
  for (const content of contents) {
    if (content.role !== 'model') continue;
    const parts = content.parts;
    if (!Array.isArray(parts)) continue;
    content.parts = parts.map((part) => {
      if (!isRecord(part)) return part;
      const clone: Record<string, unknown> = { ...part };
      delete clone.thoughtSignature;
      delete clone.thought;
      return clone;
    });
  }
}

async function runGeminiLoop(base: LoopBase): Promise<LoopResult> {
  const apiKey = base.config.geminiApiKey?.trim() || base.config.geminiKey?.trim() || '';
  if (!apiKey) {
    throw new AiEngineError(
      'Gemini API key is missing. Add your Google AI Studio key in Settings or choose another provider.',
      { code: 'missing_api_key', provider: 'gemini' },
    );
  }

  const initialParts: Array<Record<string, unknown>> = [{ text: base.userPrompt }];
  for (const image of base.images) {
    if (!image.base64) continue;
    initialParts.push({
      inlineData: {
        mimeType: image.mimeType || 'image/jpeg',
        data: image.base64,
      },
    });
  }
  const contents: Array<Record<string, unknown>> = [{ role: 'user', parts: initialParts }];

  const modelChain = buildGeminiModelChain(base.model);
  let modelIndex = 0;
  let currentModel = modelChain[0] ?? base.model;
  let toolRoundsUsed = 0;
  let roundTrips = 0;
  let httpStatus: number | undefined;
  let fallbackUsed = false;
  const maxToolRounds = base.maxToolRounds;

  for (let step = 0; step <= maxToolRounds; step += 1) {
    const allowTools = toolRoundsUsed < maxToolRounds;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'x-goog-api-key': apiKey,
    };
    const requestBody: Record<string, unknown> = {
      systemInstruction: {
        role: 'system',
        parts: [{ text: base.systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: base.temperature,
        maxOutputTokens: base.maxOutputTokens ?? 4096,
      },
      ...(allowTools
        ? {
            tools: getGeminiTools(),
            toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
          }
        : {}),
    };

    let accumulator: StreamAccumulator | null = null;
    while (accumulator === null) {
      const url = resolveGeminiStreamUrl(
        base.config.geminiBaseUrl ?? DEFAULT_GEMINI_BASE_URL,
        currentModel,
      );
      const tracker = new StreamingDraftTracker(base.ctx, base.onEvent);
      roundTrips += 1;
      if (base.trace) {
        base.trace.roundTrips = roundTrips;
        base.trace.model = currentModel;
      }
      try {
        accumulator = await postStreamingJson({
          url,
          headers,
          body: requestBody,
          fetchFn: base.fetchFn,
          providerLabel: 'Gemini',
          providerTag: 'gemini',
          timeoutMs: base.timeoutMs,
          onParsedEvent: (event) => {
            if (event.type === 'text_delta') {
              base.onEvent({ type: 'token', text: event.text });
              tracker.push(event.text);
            }
          },
        });
        httpStatus = 200;
        if (base.trace) base.trace.httpStatus = httpStatus;
        tracker.finish();
      } catch (error) {
        if (base.trace && error instanceof AiEngineError && error.status !== undefined) {
          base.trace.httpStatus = error.status;
        }
        if (shouldFallbackGeminiModel(error) && modelIndex + 1 < modelChain.length) {
          modelIndex += 1;
          const nextModel = modelChain[modelIndex];
          currentModel = nextModel;
          fallbackUsed = true;
          if (base.trace) {
            base.trace.fallbackUsed = true;
            base.trace.model = currentModel;
          }
          // Signatures/thoughts from the previous model can trigger HTTP 400
          // when replayed onto the fallback model.
          stripGeminiThoughtMetadata(contents);
          base.onEvent({
            type: 'status',
            message: 'Switching to backup AI model...',
          });
          continue;
        }
        throw error;
      }
    }

    if (accumulator.toolCalls.length > 0 && allowTools) {
      toolRoundsUsed += 1;
      const modelParts =
        accumulator.geminiParts.length > 0
          ? accumulator.geminiParts
          : buildFallbackGeminiModelParts(accumulator);
      contents.push({ role: 'model', parts: modelParts });

      base.onEvent({ type: 'status', message: statusForToolCalls(accumulator.toolCalls) });

      const responseParts: Array<Record<string, unknown>> = [];
      for (const call of accumulator.toolCalls) {
        const args = parseToolArguments(call.arguments);
        base.onEvent({ type: 'tool_call', name: call.name, args });
        const result = await executeToolCall(call.name, args, base.toolDeps);
        base.onEvent({ type: 'tool_result', name: call.name, summary: result.summary });

        const parsedContent = parseJsonRecord(formatToolResultForModel(result));
        responseParts.push({
          functionResponse: {
            name: call.name,
            response: parsedContent ?? { ok: result.ok, summary: result.summary },
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });

      if (toolRoundsUsed >= maxToolRounds) {
        base.onEvent({
          type: 'status',
          message: 'Composing your final grounded breakdown…',
        });
      } else {
        base.onEvent({
          type: 'status',
          message: 'Reviewing the food database matches and drafting your breakdown…',
        });
      }
      continue;
    }

    return {
      text: accumulator.text,
      toolRoundsUsed,
      modelUsed: currentModel,
      roundTrips,
      httpStatus,
      fallbackUsed,
    };
  }

  return {
    text: '',
    toolRoundsUsed,
    modelUsed: currentModel,
    roundTrips,
    httpStatus,
    fallbackUsed,
  };
}

/* -------------------------------------------------------------------------- */
/* Single-shot vision (contract and fusion live in visionScan.ts)             */
/* -------------------------------------------------------------------------- */

function isFastVisionEnabled(config: AnalyzerConfig): boolean {
  if (typeof config.fastVisionMode === 'boolean') return config.fastVisionMode;
  if (typeof config.fastSingleShot === 'boolean') return config.fastSingleShot;
  // Default on for the app runtime; off under Jest so the existing multi-turn
  // tool-loop tests keep exercising the streamed tool path.
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process;
  const isTestEnv = Boolean(
    proc?.env && (proc.env.NODE_ENV === 'test' || proc.env.JEST_WORKER_ID !== undefined),
  );
  return !isTestEnv;
}

function extractGeminiResponseText(payload: unknown): string {
  if (!isRecord(payload)) return '';
  const candidates = Array.isArray(payload.candidates) ? payload.candidates : [];
  const first = isRecord(candidates[0]) ? candidates[0] : {};
  const content = isRecord(first.content) ? first.content : {};
  const parts = Array.isArray(content.parts) ? content.parts.filter(isRecord) : [];
  return parts
    .filter((part) => part.thought !== true)
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('');
}

function extractOpenAiCompletionText(payload: unknown): string {
  if (!isRecord(payload)) return '';
  const choices = Array.isArray(payload.choices) ? payload.choices : [];
  const first = isRecord(choices[0]) ? choices[0] : {};
  const message = isRecord(first.message) ? first.message : {};
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (isRecord(part) && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  return '';
}

async function runGeminiFastVision(base: LoopBase): Promise<LoopResult> {
  const apiKey = base.config.geminiApiKey?.trim() || base.config.geminiKey?.trim() || '';
  if (!apiKey) {
    throw new AiEngineError(
      'Gemini API key is missing. Add your Google AI Studio key in Settings or choose another provider.',
      { code: 'missing_api_key', provider: 'gemini' },
    );
  }

  const userParts: Array<Record<string, unknown>> = [{ text: base.userPrompt }];
  for (const image of base.images) {
    if (!image.base64) continue;
    userParts.push({
      inlineData: {
        mimeType: image.mimeType || 'image/jpeg',
        data: image.base64,
      },
    });
  }

  const modelChain = buildGeminiModelChain(base.model);
  let modelIndex = 0;
  let currentModel = modelChain[0] ?? base.model;
  // Only Gemini 2.5 supports thinkingBudget: 0; Gemini 3.x rejects it with generic HTTP 400.
  const allowsThinkingBudgetZero = (m: string) =>
    /^gemini-2\.5-/i.test(m.trim().replace(/^models\//i, ''));
  let includeThinkingConfig = allowsThinkingBudgetZero(currentModel);
  let includeResponseMimeType = true;
  let roundTrips = 0;
  let httpStatus: number | undefined;
  let fallbackUsed = false;

  while (true) {
    const generationConfig: Record<string, unknown> = {
      temperature: base.temperature,
      maxOutputTokens: base.maxOutputTokens ?? 2048,
      ...(includeResponseMimeType ? { responseMimeType: 'application/json' } : {}),
      ...(includeThinkingConfig ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    };
    const requestBody: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: base.systemPrompt }],
      },
      contents: [{ role: 'user', parts: userParts }],
      generationConfig,
    };
    const url = resolveGeminiGenerateUrl(
      base.config.geminiBaseUrl ?? DEFAULT_GEMINI_BASE_URL,
      currentModel,
    );

    roundTrips += 1;
    if (base.trace) {
      base.trace.roundTrips = roundTrips;
      base.trace.model = currentModel;
    }

    try {
      const { payload, status } = await postJsonRequest({
        url,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: requestBody,
        fetchFn: base.fetchFn,
        providerLabel: 'Gemini',
        providerTag: 'gemini',
        timeoutMs: base.timeoutMs,
      });
      httpStatus = status;
      if (base.trace) base.trace.httpStatus = status;
      const text = extractGeminiResponseText(payload);
      if (!text.trim()) {
        throw new AiEngineError('Gemini returned an empty meal breakdown.', {
          code: 'empty_model_output',
          status,
          provider: 'gemini',
        });
      }
      return {
        text,
        toolRoundsUsed: 0,
        modelUsed: currentModel,
        roundTrips,
        httpStatus,
        fallbackUsed,
      };
    } catch (error) {
      if (base.trace && error instanceof AiEngineError && error.status !== undefined) {
        base.trace.httpStatus = error.status;
      }
      // Gemini models that reject thinkingConfig or responseMimeType often return a generic
      // HTTP 400 ("Request contains an invalid argument.") without naming the field.
      // Progressively strip optional generationConfig flags before falling back.
      if (
        includeThinkingConfig &&
        error instanceof AiEngineError &&
        error.status === 400
      ) {
        includeThinkingConfig = false;
        if (base.trace) base.trace.note = 'fast_single_shot;thinkingConfig omitted';
        continue;
      }
      if (
        includeResponseMimeType &&
        error instanceof AiEngineError &&
        error.status === 400
      ) {
        includeResponseMimeType = false;
        if (base.trace) base.trace.note = 'fast_single_shot;responseMimeType omitted';
        continue;
      }
      if (
        (shouldFallbackGeminiModel(error) ||
          (error instanceof AiEngineError && error.status === 400)) &&
        modelIndex + 1 < modelChain.length
      ) {
        modelIndex += 1;
        currentModel = modelChain[modelIndex];
        fallbackUsed = true;
        includeThinkingConfig = allowsThinkingBudgetZero(currentModel);
        includeResponseMimeType = true;
        if (base.trace) {
          base.trace.fallbackUsed = true;
          base.trace.model = currentModel;
        }
        base.onEvent({
          type: 'status',
          message: 'Switching to backup AI model...',
        });
        continue;
      }
      throw error;
    }
  }
}

async function runOpenAiFastVision(
  base: LoopBase,
  provider: 'openrouter_proxy' | 'openrouter_byok',
): Promise<LoopResult> {
  const hasImages = base.images.length > 0;
  let url: string;
  let headers: Record<string, string>;
  let providerLabel: string;
  let providerTag: 'openrouter_proxy' | 'openrouter_byok';

  if (provider === 'openrouter_byok') {
    const apiKey = base.config.openRouterByokKey?.trim() ?? '';
    if (!apiKey) {
      throw new AiEngineError(
        'OpenRouter API key is missing. Add your OpenRouter key in Developer settings.',
        { code: 'missing_api_key', provider: 'openrouter_byok' },
      );
    }
    url = OPENROUTER_CHAT_COMPLETIONS_URL;
    headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://otterlyfit.emmanbuilds.com',
      'X-Title': 'Otterly Fit',
    };
    providerLabel = 'OpenRouter';
    providerTag = 'openrouter_byok';
  } else {
    url = resolveProxyUrl(base.config);
    headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    const bearer = base.config.authToken ?? base.config.accessToken;
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    providerLabel = 'Otterly Fit AI proxy';
    providerTag = 'openrouter_proxy';
  }

  const modelChain =
    provider === 'openrouter_byok'
      ? buildOpenRouterByokModelChain(
          base.model,
          hasImages,
          Boolean(base.config.openRouterModel?.trim()),
        )
      : [base.model];
  let modelIndex = 0;
  let activeModel = modelChain[0] ?? base.model;
  let roundTrips = 0;
  let httpStatus: number | undefined;
  let fallbackUsed = false;

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: base.systemPrompt },
    { role: 'user', content: buildOpenAiUserContent(base.userPrompt, base.images) },
  ];

  while (true) {
    const requestBody: Record<string, unknown> = {
      model: activeModel,
      messages,
      stream: false,
      temperature: base.temperature,
      max_tokens: base.maxOutputTokens ?? 2048,
      response_format: hasImages
        ? { type: 'json_schema', json_schema: base.replySchema ?? VISION_REPLY_SCHEMA }
        : { type: 'json_object' },
    };
    if (provider === 'openrouter_proxy') {
      requestBody.mode = 'openrouter_paid';
      requestBody.fallbackModel = hasImages
        ? OPENROUTER_VISION_FALLBACK_MODELS[0]
        : DEFAULT_OPENROUTER_FALLBACK_MODEL;
      requestBody.mealType = base.ctx.mealType;
      requestBody.dateKey = formatSgtClock(base.ctx.now).dateKey;
      if (base.ctx.input.scanId) requestBody.scan_id = base.ctx.input.scanId;
    }

    roundTrips += 1;
    if (base.trace) {
      base.trace.roundTrips = roundTrips;
      base.trace.model = activeModel;
    }

    try {
      const { payload, status } = await postJsonRequest({
        url,
        headers,
        body: requestBody,
        fetchFn: base.fetchFn,
        providerLabel,
        providerTag,
        timeoutMs: base.timeoutMs,
      });
      httpStatus = status;
      if (base.trace) base.trace.httpStatus = status;
      const text = extractOpenAiCompletionText(payload);
      if (!text.trim()) {
        throw new AiEngineError(`${providerLabel} returned an empty meal breakdown.`, {
          code: 'empty_model_output',
          status,
          provider: providerTag,
        });
      }
      return {
        text,
        toolRoundsUsed: 0,
        modelUsed: activeModel,
        roundTrips,
        httpStatus,
        fallbackUsed,
      };
    } catch (error) {
      if (base.trace && error instanceof AiEngineError && error.status !== undefined) {
        base.trace.httpStatus = error.status;
      }
      if (
        provider === 'openrouter_byok' &&
        modelIndex + 1 < modelChain.length &&
        shouldFallbackModel(error)
      ) {
        modelIndex += 1;
        activeModel = modelChain[modelIndex];
        fallbackUsed = true;
        if (base.trace) {
          base.trace.fallbackUsed = true;
          base.trace.model = activeModel;
        }
        base.onEvent({
          type: 'status',
          message: 'Switching to backup AI model...',
        });
        continue;
      }
      throw error;
    }
  }
}

/** One request on the person's own Token Pass or OpenCode Go plan. */
async function runOwnPlan(base: LoopBase): Promise<LoopResult> {
  const hasPhotos = base.images.length > 0;
  try {
    const result = await requestOnPlan({
      plans: base.config.aiPlans ?? [],
      hasPhotos,
      body: {
        messages: [
          { role: 'system', content: base.systemPrompt },
          { role: 'user', content: buildOpenAiUserContent(base.userPrompt, base.images) },
        ],
        stream: false,
        temperature: base.temperature,
        max_tokens: base.maxOutputTokens ?? 2048,
        response_format: hasPhotos
          ? { type: 'json_schema', json_schema: base.replySchema ?? VISION_REPLY_SCHEMA }
          : { type: 'json_object' },
      },
      fetchFn: base.fetchFn,
      ...(base.timeoutMs ? { timeoutMs: base.timeoutMs } : {}),
      onSwitch: (message) => base.onEvent({ type: 'status', message }),
    });
    if (base.trace) {
      base.trace.model = `${result.plan}:${result.model}`;
      base.trace.roundTrips += result.attempts;
      base.trace.fallbackUsed = result.attempts > 1;
      base.trace.httpStatus = 200;
    }
    return {
      text: extractOpenAiCompletionText(result.payload),
      toolRoundsUsed: 0,
      modelUsed: result.model,
      roundTrips: result.attempts,
      httpStatus: 200,
      fallbackUsed: result.attempts > 1,
    };
  } catch (error) {
    if (!(error instanceof AiPlanError)) throw error;
    throw new AiEngineError(error.message, {
      code: `plan_${error.problem}`,
      provider: error.plan,
      ...(error.status !== undefined ? { status: error.status } : {}),
    });
  }
}

/** Turns the vision model's measurements into a grounded draft. */
async function buildVisionDraft(
  text: string,
  ctx: DraftContext,
  toolDeps: ToolDependencies,
  onEvent: (event: StreamEvent) => void,
  described: boolean,
): Promise<MealDraft> {
  const reply = repairVisionReply(text);
  const parsed = parseJsonRecord(reply) ?? { items: extractPartialItems(reply) };
  const visionItems = readVisionItems(parsed);
  // Losing an item would quietly under-count the meal, so treat it as a failed read.
  const lostItems = Array.isArray(parsed.items) && parsed.items.length < countWrittenItems(reply);
  if (!visionItems || lostItems) {
    throw new AiEngineError('That scan came back garbled. Please try again.', {
      code: 'invalid_model_output',
      provider: ctx.aiProvider,
    });
  }
  if (visionItems.length === 0) {
    throw new AiEngineError(
      described
        ? "I didn't catch any food in that. Try naming the dish, like “fishball noodles, dry”."
        : "I can't see any food or drink in this photo, so nothing was logged. Try a closer, brighter shot, or type what you ate.",
      { code: 'no_food_found', provider: ctx.aiProvider },
    );
  }
  const items = await fuseVisionItems(
    visionItems,
    toolDeps,
    (name) => onEvent({ type: 'status', message: `Measuring ${name}…`, detectedItem: name }),
    described,
  );
  const title = readStringField(parsed, ['title']) ?? fallbackTitleFor(ctx.input, items);
  const scale = readStringField(parsed, ['scale']);
  return {
    title,
    mealType: ctx.mealType,
    items,
    ...computeItemTotals(items),
    reasoning: described
      ? 'Based on normal Singapore servings.'
      : scale
        ? `Sized against: ${scale}.`
        : 'Portions estimated from the photo.',
    aiProvider: ctx.aiProvider,
    aiModel: ctx.aiModel,
  };
}

/* -------------------------------------------------------------------------- */
/* Endpoint resolution                                                        */
/* -------------------------------------------------------------------------- */

function resolveChatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

function resolveGeminiStreamUrl(baseUrl: string, model: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.includes(':streamGenerateContent')) return trimmed;
  return `${trimmed}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
}

function resolveGeminiGenerateUrl(baseUrl: string, model: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.includes(':generateContent')) return trimmed;
  return `${trimmed}/models/${encodeURIComponent(model)}:generateContent`;
}

export function resolveProxyUrl(config: AnalyzerConfig): string {
  if (config.proxyUrl && config.proxyUrl.trim()) return config.proxyUrl.trim();
  throw new AiEngineError(
    'Proxy URL is required for the Otterly Fit AI proxy.',
    { code: 'missing_proxy_config', provider: 'openrouter_proxy' },
  );
}

type ImageSourceInput = string | { uri?: string; base64?: string; mimeType?: string };

function collectImageSources(input: AnalyzeMealInput): ImageSourceInput[] {
  const hasMultiUri = Array.isArray(input.imageUris) && input.imageUris.length > 0;
  const hasMultiBase64 = Array.isArray(input.imagesBase64) && input.imagesBase64.length > 0;
  if (!hasMultiUri && !hasMultiBase64) {
    // Preserve legacy single-photo behaviour where uri + base64 describe the same image.
    if (input.imageDataUrl && input.imageDataUrl.trim()) {
      return [input.imageDataUrl.trim()];
    }
    if (input.imageUri?.trim() || input.imageBase64?.trim()) {
      return [
        {
          ...(input.imageUri?.trim() ? { uri: input.imageUri.trim() } : {}),
          ...(input.imageBase64?.trim() ? { base64: input.imageBase64.trim() } : {}),
          ...(input.imageMimeType ? { mimeType: input.imageMimeType } : {}),
        },
      ];
    }
    return [];
  }

  const sources: ImageSourceInput[] = [];
  const seen = new Set<string>();

  const pushUnique = (source: ImageSourceInput, key: string) => {
    const trimmed = key.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    sources.push(source);
  };

  if (hasMultiUri) {
    for (const uri of input.imageUris ?? []) {
      if (typeof uri === 'string' && uri.trim()) pushUnique(uri.trim(), `uri:${uri.trim()}`);
    }
  } else if (input.imageUri && input.imageUri.trim()) {
    pushUnique(input.imageUri.trim(), `uri:${input.imageUri.trim()}`);
  }

  if (hasMultiBase64) {
    for (const entry of input.imagesBase64 ?? []) {
      if (!entry || typeof entry.base64 !== 'string' || !entry.base64.trim()) continue;
      const base64 = entry.base64.trim();
      pushUnique(
        {
          base64,
          ...(entry.mimeType ? { mimeType: entry.mimeType } : {}),
        },
        `b64:${base64.slice(0, 64)}:${base64.length}`,
      );
    }
  } else if (input.imageDataUrl && input.imageDataUrl.trim()) {
    const dataUrl = input.imageDataUrl.trim();
    pushUnique(dataUrl, `b64:${dataUrl.slice(0, 64)}:${dataUrl.length}`);
  } else if (input.imageBase64 && input.imageBase64.trim()) {
    const base64 = input.imageBase64.trim();
    pushUnique(
      {
        base64,
        ...(input.imageMimeType ? { mimeType: input.imageMimeType } : {}),
      },
      `b64:${base64.slice(0, 64)}:${base64.length}`,
    );
  }

  return sources.slice(0, MAX_MEAL_PHOTOS);
}

async function resolvePreparedImages(
  input: AnalyzeMealInput,
  onEvent: (event: StreamEvent) => void,
): Promise<PreparedImage[]> {
  if (input.preparedImage) {
    return input.preparedImage.base64 || input.preparedImage.dataUrl
      ? [input.preparedImage]
      : [];
  }
  const sources = collectImageSources(input);
  if (sources.length === 0) return [];

  onEvent({
    type: 'status',
    message:
      sources.length > 1
        ? `Optimising your ${sources.length} meal photos for analysis…`
        : 'Optimising your meal photo for analysis…',
  });

  const prepared: PreparedImage[] = [];
  let failedCount = 0;
  for (const source of sources) {
    try {
      const result = await prepareMealImage(source);
      if (result.base64 || result.dataUrl) {
        prepared.push(result);
      } else {
        failedCount += 1;
      }
    } catch {
      failedCount += 1;
    }
  }

  if (prepared.length === 0) {
    onEvent({
      type: 'status',
      message:
        sources.length > 1
          ? 'Photos could not be prepared on this device; continuing with text details only.'
          : 'Could not prepare the meal photo; continuing with text details only.',
    });
  } else if (failedCount > 0) {
    onEvent({
      type: 'status',
      message: `Using ${prepared.length} of ${sources.length} meal photos for analysis…`,
    });
  }
  return prepared;
}

/* -------------------------------------------------------------------------- */
/* Main entry point                                                           */
/* -------------------------------------------------------------------------- */

function countInputImages(input: AnalyzeMealInput): number {
  if (input.preparedImage && (input.preparedImage.base64 || input.preparedImage.dataUrl)) {
    return 1;
  }
  if (Array.isArray(input.imageUris) && input.imageUris.length > 0) {
    return Math.min(
      MAX_MEAL_PHOTOS,
      input.imageUris.filter((uri) => typeof uri === 'string' && uri.trim()).length,
    );
  }
  if (Array.isArray(input.imagesBase64) && input.imagesBase64.length > 0) {
    return Math.min(
      MAX_MEAL_PHOTOS,
      input.imagesBase64.filter(
        (entry) => entry && typeof entry.base64 === 'string' && entry.base64.trim(),
      ).length,
    );
  }
  if (input.imageDataUrl?.trim() || input.imageBase64?.trim() || input.imageUri?.trim()) {
    return 1;
  }
  return 0;
}

async function analyzeMealStreamInternal(
  input: AnalyzeMealInput,
  config: AnalyzerConfig,
  toolDeps: ToolDependencies,
  onEvent: (event: StreamEvent) => void,
  trace: MealScanTraceState,
): Promise<MealDraft> {
  const now = parseNow(config.now ?? input.now);
  const explicitMealType: MealType | undefined =
    input.mealType && (VALID_MEAL_TYPES as readonly string[]).includes(input.mealType)
      ? normalizeMealType(input.mealType)
      : undefined;
  const mealType = explicitMealType ?? inferSgtMealType(now);

  const mode = config.mode;

  if (mode === 'local_heuristic') {
    trace.model = LOCAL_HEURISTIC_MODEL;
    trace.imageCount = countInputImages(input);
    const firstImageUri = input.imageUri ?? input.imageUris?.[0];
    const firstImageBase64 = input.imageBase64 ?? input.imagesBase64?.[0]?.base64;
    const firstImageMimeType =
      input.imageMimeType ?? input.imagesBase64?.[0]?.mimeType;
    const heuristicInput: HeuristicMealInput = {
      text: input.text,
      imageUri: firstImageUri,
      imageBase64: firstImageBase64,
      imageMimeType: firstImageMimeType,
      imageDataUrl: input.imageDataUrl,
      barcode: input.barcode,
      mealType,
      title: input.title,
      notes: input.notes,
      now,
    };
    return runLocalHeuristic(heuristicInput, toolDeps, onEvent);
  }

  if (mode !== 'gemini_byok' && mode !== 'deepseek_byok' && mode !== 'openrouter_paid' && mode !== 'own_plan') {
    throw new AiEngineError(`Unsupported AI provider mode: ${String(mode)}`, {
      code: 'unsupported_mode',
      provider: mode,
    });
  }

  const useOpenRouterByok =
    mode === 'openrouter_paid' && Boolean(config.openRouterByokKey?.trim());

  if (useOpenRouterByok) {
    const cap = config.openRouterMonthlyCap;
    const used = Math.max(0, config.openRouterScansUsed ?? 0);
    if (typeof cap === 'number' && Number.isFinite(cap) && used >= cap) {
      throw new AiEngineError(
        `You've used all ${Math.floor(cap)} OpenRouter scans for this month. Raise the cap in Developer settings or wait until next month.`,
        {
          code: 'byok_monthly_cap_reached',
          provider: 'openrouter_byok',
          quotaExceeded: true,
        },
      );
    }
  }

  const model = resolveModelForMode(config);
  const configuredFetch = config.fetchImpl;
  const globalFetch =
    typeof fetch === 'function' ? (fetch.bind(globalThis) as FetchLike) : undefined;
  const fetchFn = configuredFetch ?? globalFetch;
  if (!fetchFn) {
    throw new AiEngineError('No fetch implementation is available in this environment.', {
      code: 'missing_fetch',
      provider: mode,
    });
  }

  const maxToolRounds = clamp(
    Math.floor(config.maxToolRounds ?? DEFAULT_MAX_TOOL_ROUNDS),
    0,
    DEFAULT_MAX_TOOL_ROUNDS,
  );
  const maxOutputTokens =
    typeof config.maxOutputTokens === 'number' &&
    Number.isFinite(config.maxOutputTokens) &&
    config.maxOutputTokens > 0
      ? Math.floor(config.maxOutputTokens)
      : undefined;

  const images = await resolvePreparedImages(input, onEvent);
  trace.imageCount = images.length;
  const hasText = Boolean(input.text && input.text.trim());
  const hasBarcode = Boolean(input.barcode && input.barcode.trim());
  if (!hasText && !hasBarcode && images.length === 0) {
    throw new AiEngineError(
      'Add a meal description, a photo, or a barcode before analysing.',
      { code: 'empty_input', provider: mode },
    );
  }

  const fastVisionActive =
    mode === 'own_plan' ||
    (!hasBarcode &&
      (mode === 'gemini_byok' || mode === 'openrouter_paid') &&
      isFastVisionEnabled(config));
  const temperature = clamp(
    Number.isFinite(config.temperature)
      ? (config.temperature as number)
      : fastVisionActive
        ? 0
        : 0.2,
    0,
    2,
  );
  const mealPromptInput = {
    text: input.text,
    mealType,
    now,
    hasImage: images.length > 0,
    imageCount: images.length,
    barcode: input.barcode,
    notes: input.notes,
  };
  const userPrompt = fastVisionActive
    ? buildVisionScanPrompt(mealPromptInput)
    : buildMealUserPrompt(mealPromptInput);

  const ctx: DraftContext = {
    input,
    mealType,
    ...(explicitMealType ? { explicitMealType } : {}),
    aiProvider: mode,
    aiModel: model,
    now,
  };

  const hasImages = images.length > 0;
  if (fastVisionActive) {
    trace.note = 'fast_single_shot';
  }

  if (fastVisionActive && !hasImages && !input.notes?.trim() && input.text) {
    const items = await matchTypedMeal(input.text, toolDeps);
    if (items) {
      trace.model = 'sg-food-db';
      trace.note = 'typed_exact_match';
      const draft: MealDraft = {
        title: fallbackTitleFor({ ...input, text: undefined }, items),
        mealType,
        items,
        ...computeItemTotals(items),
        reasoning: 'Based on normal Singapore servings.',
        aiProvider: mode,
        aiModel: 'sg-food-db',
      };
      onEvent({ type: 'final_meal', draft });
      return draft;
    }
  }

  const base: LoopBase = {
    input,
    config,
    toolDeps,
    onEvent,
    ctx,
    fetchFn,
    systemPrompt: fastVisionActive ? VISION_SCAN_SYSTEM_PROMPT : FOOD_ESTIMATION_SYSTEM_PROMPT,
    userPrompt,
    images,
    model,
    maxToolRounds,
    temperature,
    ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
    ...(typeof config.requestTimeoutMs === 'number'
      ? { timeoutMs: config.requestTimeoutMs }
      : {}),
    trace,
  };

  const photoNoun = images.length > 1 ? `${images.length} meal photos` : 'your meal photo';
  if (mode === 'gemini_byok') {
    onEvent({
      type: 'status',
      message: hasImages
        ? `Inspecting ${photoNoun} with Gemini…`
        : 'Asking Gemini to analyse your meal…',
    });
  } else if (mode === 'deepseek_byok') {
    onEvent({
      type: 'status',
      message: hasImages
        ? `Inspecting ${photoNoun} with DeepSeek…`
        : 'Asking DeepSeek to analyse your meal…',
    });
  } else if (useOpenRouterByok) {
    onEvent({
      type: 'status',
      message: hasImages
        ? `Inspecting ${photoNoun} with OpenRouter…`
        : 'Asking OpenRouter to analyse your meal…',
    });
  } else {
    onEvent({
      type: 'status',
      message: hasImages
        ? `Inspecting ${photoNoun} with Otterly Fit AI…`
        : 'Asking Otterly Fit AI to analyse your meal…',
    });
  }

  const requestReply = async (): Promise<LoopResult> => {
    if (mode === 'own_plan') return runOwnPlan(base);
    if (fastVisionActive && mode === 'gemini_byok') return runGeminiFastVision(base);
    if (fastVisionActive && mode === 'openrouter_paid') {
      return runOpenAiFastVision(base, useOpenRouterByok ? 'openrouter_byok' : 'openrouter_proxy');
    }
    if (mode === 'gemini_byok') return runGeminiLoop(base);
    if (mode === 'deepseek_byok') return runOpenAiCompatibleLoop(base, 'deepseek');
    return runOpenAiCompatibleLoop(base, useOpenRouterByok ? 'openrouter_byok' : 'openrouter_proxy');
  };
  let result = await requestReply();

  if (!result.text || !result.text.trim()) {
    throw new AiEngineError(
      'Otterly Fit AI did not return a meal breakdown. Please try again.',
      { code: 'empty_model_output', provider: mode },
    );
  }

  let draft: MealDraft;
  if (fastVisionActive) {
    try {
      draft = await buildVisionDraft(result.text, ctx, toolDeps, onEvent, !hasImages);
    } catch (error) {
      if (!(error instanceof AiEngineError) || error.code !== 'invalid_model_output') throw error;
      trace.note = 'fast_single_shot;unreadable_reply_retried';
      result = await requestReply();
      draft = await buildVisionDraft(result.text, ctx, toolDeps, onEvent, !hasImages);
    }
  } else {
    draft = parseMealDraftFromModelText(result.text, ctx);
  }
  // Ensure provider/model metadata always reflects the actual engine used.
  draft.aiProvider = mode;
  draft.aiModel = result.modelUsed ?? model;

  if (useOpenRouterByok && config.onOpenRouterByokScan) {
    try {
      await config.onOpenRouterByokScan();
    } catch {
      // Counter persistence must never fail an otherwise successful scan.
    }
  }

  onEvent({ type: 'final_meal', draft });
  return draft;
}

/**
 * Streaming multimodal meal analyser. Supports Gemini BYOK, DeepSeek BYOK,
 * the Supabase OpenRouter proxy, and a zero-key offline heuristic.
 *
 * Events are emitted progressively (`status`, `token`, `tool_call`,
 * `tool_result`, `partial_meal`, `final_meal`, and `error` on failure) and the
 * parsed MealDraft resolves at the end.
 */
export async function analyzeMealStream(
  input: AnalyzeMealInput,
  config: AnalyzerConfig,
  toolDeps: ToolDependencies,
  onEvent: (event: StreamEvent) => void,
): Promise<MealDraft> {
  const startedAt = Date.now();
  const trace: MealScanTraceState = {
    provider: config.mode,
    model: resolveModelForMode(config),
    imageCount: countInputImages(input),
    roundTrips: 0,
    fallbackUsed: false,
  };
  try {
    const draft = await analyzeMealStreamInternal(input, config, toolDeps, onEvent, trace);
    recordAiTrace({
      operation: 'meal_scan',
      provider: trace.provider,
      model: draft.aiModel || trace.model,
      status: trace.fallbackUsed ? 'fallback' : 'ok',
      ...(trace.httpStatus !== undefined ? { httpStatus: trace.httpStatus } : {}),
      durationMs: Math.max(0, Date.now() - startedAt),
      roundTrips: trace.roundTrips,
      imageCount: trace.imageCount,
      ...(trace.note ? { note: trace.note } : {}),
    });
    return draft;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    const engineError = error instanceof AiEngineError ? error : undefined;
    const httpStatus = engineError?.status ?? trace.httpStatus;
    recordAiTrace({
      operation: 'meal_scan',
      provider: trace.provider,
      model: trace.model,
      status: 'error',
      ...(httpStatus !== undefined ? { httpStatus } : {}),
      durationMs: Math.max(0, Date.now() - startedAt),
      roundTrips: trace.roundTrips,
      imageCount: trace.imageCount,
      ...(engineError?.code ? { errorCode: engineError.code } : {}),
      errorMessage: err.message,
      ...(trace.note ? { note: trace.note } : {}),
    });
    try {
      onEvent({ type: 'error', message: err.message });
    } catch {
      // Ignore listener failures while reporting the original error.
    }
    throw err;
  }
}

/**
 * Asks how much of a logged meal is left, from a photo of the leftovers and the
 * meal's own photos. Null when the photo isn't what is left of this meal.
 */
export async function analyzeLeftovers(
  { items, mealPhotoUris, leftoversUri }: { items: LeftoverItem[]; mealPhotoUris: string[]; leftoversUri: string },
  config: AnalyzerConfig,
): Promise<Leftovers | null> {
  const mode = config.mode;
  const byok = mode === 'openrouter_paid' && Boolean(config.openRouterByokKey?.trim());
  if (mode !== 'own_plan' && mode !== 'gemini_byok' && mode !== 'openrouter_paid') {
    throw new AiEngineError('This needs photo scanning.', { code: 'unsupported_mode', provider: mode });
  }
  const fetchFn = config.fetchImpl ?? (typeof fetch === 'function' ? (fetch.bind(globalThis) as FetchLike) : undefined);
  if (!fetchFn) throw new AiEngineError('No connection.', { code: 'missing_fetch', provider: mode });

  // One at a time, so a meal photo that has gone doesn't take the leftovers with it.
  const quiet = () => {};
  const before: PreparedImage[] = [];
  for (const uri of mealPhotoUris.slice(0, MAX_MEAL_PHOTOS - 1)) {
    before.push(...(await resolvePreparedImages({ imageUri: uri }, quiet).catch(() => [])));
  }
  const last = await resolvePreparedImages({ imageUri: leftoversUri }, quiet);
  if (last.length === 0) throw new AiEngineError('Couldn’t open that photo.', { code: 'empty_input', provider: mode });

  const now = parseNow(config.now);
  const model = resolveModelForMode(config);
  const base: LoopBase = {
    input: {},
    config,
    toolDeps: {},
    onEvent: quiet,
    ctx: { input: {}, mealType: inferSgtMealType(now), aiProvider: mode, aiModel: model, now },
    fetchFn,
    systemPrompt: LEFTOVERS_SYSTEM_PROMPT,
    userPrompt: buildLeftoversPrompt(items, before.length),
    images: [...before, ...last],
    model,
    maxToolRounds: 0,
    temperature: 0,
    maxOutputTokens: 1200,
    timeoutMs: config.requestTimeoutMs ?? 30_000,
    replySchema: LEFTOVERS_REPLY_SCHEMA,
  };
  const ask = async (): Promise<Leftovers | null> => {
    const reply =
      mode === 'own_plan' ? await runOwnPlan(base)
      : mode === 'gemini_byok' ? await runGeminiFastVision(base)
      : await runOpenAiFastVision(base, byok ? 'openrouter_byok' : 'openrouter_proxy');
    return readLeftovers(parseJsonRecord(reply.text), items);
  };
  let answer: Leftovers | null;
  try {
    answer = await ask();
  } catch (error) {
    if (error instanceof AiEngineError) throw error;
    // The reply couldn't be read. Once more, then give up.
    answer = await ask().catch((again) => {
      if (again instanceof AiEngineError) throw again;
      throw new AiEngineError('That came back garbled. Please try again.', { code: 'invalid_model_output', provider: mode });
    });
  }
  if (byok) await Promise.resolve(config.onOpenRouterByokScan?.()).catch(() => undefined);
  return answer;
}
