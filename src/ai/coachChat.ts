/**
 * Otterly Fit v3.0 conversational Coach engine.
 *
 * Supports four execution modes:
 *  - cloud_proxy      Convex `/ai/chat` (OpenCode Go / OpenRouter server-side)
 *  - gemini_byok      Google AI Studio key with automatic 404 model fallback
 *  - openrouter_byok  Developer OpenRouter key with monthly cap check
 *  - local_fallback   Instant offline Singapore assistant (zero network)
 *
 * Every mode runs the same tool-calling loop and persists smart memory.
 */

import { COACH_TOOL_DEFINITIONS, type CoachJsonSchema } from './coachTools';
import { screenMessage } from './guard';
import { AiPlanError, requestOnPlan, type AiPlanKey } from './aiPlans';
import { NATIVE_BLOCKS } from './anthropicAdapter';
import type { DailyGoals, MealType, SgFoodItem } from '../types';
import {
  buildCoachSystemPrompt,
  formatSgtClock,
  inferSgtMealType,
} from './prompts';
import { normalizeMealType, VALID_MEAL_TYPES } from './tools';
import { splitSingaporeMealText } from './localHeuristic';
import {
  lookupChainMenu as bundledLookupChainMenu,
  searchSgFoodDb as bundledSearchSgFoodDb,
} from '../services/foodSearch';
import {
  buildCoachMemoryPrompt,
  compactConversationIfNeeded,
  loadCoachMemory,
  normalizeCoachMemoryCategory,
  normalizeCoachMemoryState,
  saveCoachMemoryState,
  type CoachMemoryFact,
  type CoachMemoryState,
  type CoachMessage,
  type CoachToolAction,
} from '../services/coachMemory';
import {
  DEFAULT_CONVEX_SITE_URL,
  ensureCloudSession,
} from '../services/cloudSession';
import {
  getCloudSessionToken,
  getGeminiApiKey,
  getOpenRouterApiKey,
  getOpenRouterQuotaStatus,
  incrementOpenRouterByokScan,
} from '../services/secureKeys';
import { recordAiTrace } from '../services/aiTrace';

/* -------------------------------------------------------------------------- */
/* Public types + constants                                                   */
/* -------------------------------------------------------------------------- */

export type CoachMode =
  | 'cloud_proxy'
  | 'gemini_byok'
  | 'openrouter_byok'
  | 'own_plan'
  | 'local_fallback';

export type CoachFetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const COACH_GEMINI_FALLBACK_MODELS: readonly string[] = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
];
export const COACH_DEFAULT_OPENROUTER_MODEL = 'deepseek/deepseek-v4.1-flash';
export const COACH_VISION_FALLBACK_MODELS: readonly string[] = [
  'google/gemini-3.5-flash-lite',
  'openai/gpt-4o-mini',
  'deepseek/deepseek-v4.1-flash',
];
export const COACH_DEFAULT_PHOTO_PROMPT =
  'Please identify the food in this photo, ground the calories using the SG food database, and log this meal for me.';
export const COACH_DEFAULT_MAX_TOOL_ROUNDS = 4;
export const COACH_DEFAULT_TEMPERATURE = 0.4;

export interface CoachImageInput {
  /** Raw base64 without the data URL prefix. */
  data: string;
  mimeType: string;
  dataUrl: string;
}

export interface CoachLogMealInput {
  title: string;
  mealType: MealType;
  items: Array<Record<string, unknown>>;
  notes?: string;
  dateKey?: string;
  /** Optional meal cost in SGD (expense tracking). */
  costSgd?: number;
}

export interface CoachLogWorkoutInput {
  title: string;
  activityType: string;
  durationMin: number;
  caloriesBurned?: number;
  dateKey?: string;
  notes?: string;
  category?: string;
}

type MaybePromise<T> = T | Promise<T>;

export interface CoachMealChanges {
  title?: string;
  mealType?: MealType;
  dateKey?: string;
  /** Replaces the whole item list. */
  items?: Array<Record<string, unknown>>;
}

export interface CoachToolDependencies {
  searchSgFoodDb?: (query: string, limit?: number) => MaybePromise<SgFoodItem[]>;
  lookupChainMenu?: (chainName: string, itemQuery: string) => MaybePromise<SgFoodItem[]>;
  logMeal?: (input: CoachLogMealInput) => MaybePromise<unknown>;
  getDailySummary?: (dateKey?: string) => MaybePromise<unknown>;
  logHabit?: (habit: string, delta?: number, dateKey?: string) => MaybePromise<unknown>;
  logWorkout?: (input: CoachLogWorkoutInput) => MaybePromise<unknown>;
  updateGoals?: (updates: Record<string, unknown>) => MaybePromise<unknown>;
  /** Resolve to null when no meal or workout has that id. */
  updateMeal?: (mealId: string, changes: CoachMealChanges) => MaybePromise<unknown>;
  deleteMeal?: (mealId: string) => MaybePromise<unknown>;
  deleteWorkout?: (workoutId: string) => MaybePromise<unknown>;
  saveMemory?: (category: string, content: string) => MaybePromise<unknown>;
  forgetMemory?: (id: string) => MaybePromise<unknown>;
}

export interface SendCoachMessageParams {
  text?: string;
  message?: string;
  userMessage?: string;
  userText?: string;
  prompt?: string;
  input?: string;
  /** Base64 or data URL of a recorded voice note (Gemini native audio). */
  audioBase64?: string;
  audioMimeType?: string;
  isVoice?: boolean;
  /** One or more meal photos (raw base64 or data URL) sent directly to Coach. */
  imagesBase64?: Array<{ base64: string; mimeType?: string }>;
  mode?: CoachMode | 'auto';
  /** Optional status callback for non-technical progress/failover messages. */
  onStatus?: (message: string) => void;

  // Cloud proxy
  siteUrl?: string;
  cloudToken?: string;
  cloudSessionToken?: string;
  cloudUserKey?: string;
  autoCreateSession?: boolean;

  // Gemini BYOK
  geminiApiKey?: string;
  geminiKey?: string;
  geminiModel?: string;
  geminiBaseUrl?: string;

  // OpenRouter BYOK
  openRouterByokKey?: string;
  openRouterApiKey?: string;
  openrouterApiKey?: string;
  openRouterModel?: string;
  openrouterModel?: string;
  openRouterMonthlyCap?: number;
  openRouterScansUsed?: number;
  onOpenRouterByokScan?: () => MaybePromise<void>;

  /** The person's own AI plans, in order of preference (own_plan). */
  aiPlans?: AiPlanKey[];

  // Network / model options
  fetchImpl?: CoachFetchLike;
  timeoutMs?: number;
  now?: Date | string;
  maxToolRounds?: number;
  temperature?: number;
  maxOutputTokens?: number;
  systemPromptExtra?: string;

  // Memory + tools
  memory?: CoachMemoryState;
  toolDeps?: CoachToolDependencies;
  deps?: CoachToolDependencies;
  tools?: CoachToolDependencies;
  searchSgFoodDb?: CoachToolDependencies['searchSgFoodDb'];
  lookupChainMenu?: CoachToolDependencies['lookupChainMenu'];
  logMeal?: CoachToolDependencies['logMeal'];
  getDailySummary?: CoachToolDependencies['getDailySummary'];
  logHabit?: CoachToolDependencies['logHabit'];
  logWorkout?: CoachToolDependencies['logWorkout'];
  updateGoals?: CoachToolDependencies['updateGoals'];
  saveMemory?: CoachToolDependencies['saveMemory'];
  forgetMemory?: CoachToolDependencies['forgetMemory'];
  onSearchFood?: CoachToolDependencies['searchSgFoodDb'];
  onLogMeal?: CoachToolDependencies['logMeal'];
  onGetDailySummary?: CoachToolDependencies['getDailySummary'];
  onLogHabit?: CoachToolDependencies['logHabit'];
  onLogWorkout?: CoachToolDependencies['logWorkout'];
  onUpdateGoals?: CoachToolDependencies['updateGoals'];
  onSaveMemory?: CoachToolDependencies['saveMemory'];
  onForgetMemory?: CoachToolDependencies['forgetMemory'];

  /** Optional best-effort sync of tool actions to the shared Convex MCP. */
  syncToMcp?: boolean;
  syncToCloud?: boolean;
}

export interface SendCoachMessageResult {
  reply: string;
  toolActions: CoachToolAction[];
  updatedMemory: CoachMemoryState;
  providerUsed: string;
  spendWarning?: string;
  /** The AI didn't answer, so this offline guess waits for the person's OK. Nothing is saved until `log` runs. */
  pendingGuess?: { log: () => Promise<{ reply: string; action: CoachToolAction }> };
}

/* -------------------------------------------------------------------------- */
/* Tool schemas (OpenAI-compatible + Gemini declarations)                     */
/* -------------------------------------------------------------------------- */

export { COACH_TOOL_DEFINITIONS };

interface GeminiSchema {
  type: 'OBJECT' | 'ARRAY' | 'STRING' | 'NUMBER' | 'INTEGER' | 'BOOLEAN';
  description?: string;
  properties?: Record<string, GeminiSchema>;
  required?: string[];
  items?: GeminiSchema;
  enum?: string[];
  minimum?: number;
  maximum?: number;
}

function toGeminiSchema(schema: CoachJsonSchema): GeminiSchema {
  const out: GeminiSchema = {
    type: schema.type.toUpperCase() as GeminiSchema['type'],
  };
  if (schema.description) out.description = schema.description;
  if (schema.enum) out.enum = [...schema.enum];
  if (schema.properties) {
    out.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [key, toGeminiSchema(value)]),
    );
  }
  if (schema.required && schema.required.length > 0) out.required = [...schema.required];
  if (schema.items) out.items = toGeminiSchema(schema.items);
  if (typeof schema.minimum === 'number') out.minimum = schema.minimum;
  if (typeof schema.maximum === 'number') out.maximum = schema.maximum;
  return out;
}

export function getCoachGeminiTools(): Array<{
  functionDeclarations: Array<{ name: string; description: string; parameters: GeminiSchema }>;
}> {
  return [
    {
      functionDeclarations: COACH_TOOL_DEFINITIONS.map((tool) => ({
        name: tool.function.name,
        description: tool.function.description,
        parameters: toGeminiSchema(tool.function.parameters),
      })),
    },
  ];
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(args: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return undefined;
}

function readNumber(args: Record<string, unknown>, keys: string[]): number | undefined {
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

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function parseArgsInput(raw: unknown): Record<string, unknown> {
  if (isRecord(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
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

function parseNow(value?: Date | string): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function resolveSiteUrl(siteUrl?: string): string {
  const trimmed = siteUrl?.trim();
  return (trimmed || DEFAULT_CONVEX_SITE_URL).replace(/\/+$/, '');
}

function resolveFetch(fetchImpl?: CoachFetchLike): CoachFetchLike | null {
  if (fetchImpl) return fetchImpl;
  const globalFetch = (globalThis as { fetch?: typeof fetch }).fetch;
  return typeof globalFetch === 'function' ? globalFetch.bind(globalThis) : null;
}

async function fetchWithTimeout(
  fetchFn: CoachFetchLike,
  url: string,
  init: RequestInit,
  timeoutMs = 15000,
): Promise<Response> {
  if (timeoutMs <= 0 || typeof AbortController === 'undefined') {
    return fetchFn(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function capitalize(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function stripTrailingPunct(text: string): string {
  return text.trim().replace(/[.!?。！？]+$/g, '').trim();
}

function todayDateKey(now: Date): string {
  return formatSgtClock(now).dateKey;
}

function parseSpokenNumber(token: string | undefined): number | undefined {
  if (!token) return undefined;
  const lowered = token.trim().toLowerCase();
  if (/^\d+(?:\.\d+)?$/.test(lowered)) {
    const parsed = Number(lowered);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  const words: Record<string, number> = {
    a: 1,
    an: 1,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    half: 0.5,
  };
  return words[lowered];
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(round1(value));
}

function formatMacros(calories: number, proteinG: number, carbsG: number, fatG: number): string {
  return `${Math.round(calories)} kcal (${round1(proteinG)}g P / ${round1(carbsG)}g C / ${round1(fatG)}g F)`;
}

function compactCoachData(data: unknown): unknown {
  if (Array.isArray(data)) {
    return data.slice(0, 8).map((entry) => {
      if (isRecord(entry) && typeof entry.name === 'string') {
        const keys = [
          'id',
          'name',
          'matchedFoodId',
          'servingDesc',
          'servingGrams',
          'portionLabel',
          'grams',
          'calories',
          'proteinG',
          'carbsG',
          'fatG',
          'source',
          'chainName',
          'uncertaintyPct',
        ];
        const out: Record<string, unknown> = {};
        for (const key of keys) {
          if (entry[key] !== undefined && entry[key] !== null) out[key] = entry[key];
        }
        return out;
      }
      return entry;
    });
  }
  return data;
}

/* -------------------------------------------------------------------------- */
/* Tool execution                                                             */
/* -------------------------------------------------------------------------- */

interface CoachToolExecutionResult {
  name: string;
  ok: boolean;
  summary: string;
  data?: unknown;
  error?: string;
}

interface CoachCloudSyncConfig {
  siteUrl: string;
  token: string;
  fetchImpl?: CoachFetchLike;
  timeoutMs?: number;
}

interface CoachToolContext {
  memory: CoachMemoryState;
  deps: CoachToolDependencies;
  now: Date;
  cloudSync?: CoachCloudSyncConfig | null;
  /** The user only asked something, so nothing may be changed in the diary or memory. */
  questionOnly?: boolean;
  /** The user's own latest typed message (never photo/food/tool/memory text). */
  userText?: string;
  /** Coach's immediately preceding assistant reply, if any. */
  previousCoachMessage?: string;
  /** True when the user sent a raw voice audio clip on this turn. */
  hasVoiceAudio?: boolean;
  /** True when the user attached one or more images on this turn. */
  hasImages?: boolean;
  /** When set, anything that would change the diary is kept here instead of being done. */
  held?: Array<{ name: string; args: Record<string, unknown> }>;
}

/** Offline guesses at these are never saved without asking. */
const DIARY_TOOLS = new Set(['log_meal', 'log_workout', 'log_habit', 'update_goals']);

function describeGuess(name: string, args: Record<string, unknown>): string {
  if (name === 'log_meal') {
    const items = Array.isArray(args.items) ? args.items.filter(isRecord) : [];
    const sum = (key: string) => items.reduce((total, item) => total + (Number(item[key]) || 0), 0);
    return `${items.map((item) => String(item.name)).join(' + ')} for ${String(args.meal_type)}, about ${formatMacros(
      sum('calories'),
      sum('proteinG'),
      sum('carbsG'),
      sum('fatG'),
    )}`;
  }
  if (name === 'log_workout') return `${String(args.title)}, ${String(args.duration_min)} min`;
  if (name === 'log_habit') return `${formatNumber(Number(args.delta))} × ${String(args.habit)}`;
  return `new daily goals (${Object.entries(args)
    .map(([key, value]) => `${key.replace(/_(kcal|g|ml)$/, '').replace(/_/g, ' ')} ${String(value)}`)
    .join(', ')})`;
}

function toolFailure(name: string, error: string): CoachToolExecutionResult {
  return { name, ok: false, summary: error, error, data: null };
}

const memoryIdCounter = { value: 0 };
function nextLocalId(prefix: string): string {
  memoryIdCounter.value += 1;
  return `${prefix}_${Date.now().toString(36)}_${memoryIdCounter.value.toString(36)}`;
}

async function callMcpTool(
  cloudSync: CoachCloudSyncConfig | undefined | null,
  name: string,
  args: Record<string, unknown>,
): Promise<void> {
  if (!cloudSync?.token) return;
  const fetchFn = resolveFetch(cloudSync.fetchImpl);
  if (!fetchFn) return;
  try {
    await fetchWithTimeout(
      fetchFn,
      `${cloudSync.siteUrl}/mcp`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${cloudSync.token}`,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: `coach_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          method: 'tools/call',
          params: { name, arguments: args },
        }),
      },
      cloudSync.timeoutMs ?? 4000,
    );
  } catch {
    // Optional sync must never fail a coach reply.
  }
}

function formatToolResultForCoach(result: CoachToolExecutionResult): string {
  const payload: Record<string, unknown> = {
    name: result.name,
    ok: result.ok,
    summary: result.summary,
  };
  if (result.error) payload.error = result.error;
  if (result.data !== undefined && result.data !== null) {
    payload.data = compactCoachData(result.data);
  }
  return JSON.stringify(payload);
}

function normalizeMealItems(raw: unknown): Array<Record<string, unknown>> | null {
  let source = raw;
  if (typeof source === 'string') {
    try {
      source = JSON.parse(source);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(source) || source.length === 0) return null;
  const items: Array<Record<string, unknown>> = [];
  for (const entry of source) {
    if (!isRecord(entry)) continue;
    const name = readString(entry, ['name', 'food', 'item', 'title']);
    if (!name) continue;
    const calories = Math.max(0, Math.round(readNumber(entry, ['calories', 'kcal', 'energyKcal']) ?? 0));
    const item: Record<string, unknown> = {
      ...entry,
      name,
      calories,
      proteinG: Math.max(0, readNumber(entry, ['proteinG', 'protein_g', 'protein']) ?? 0),
      carbsG: Math.max(0, readNumber(entry, ['carbsG', 'carbs_g', 'carbs']) ?? 0),
      fatG: Math.max(0, readNumber(entry, ['fatG', 'fat_g', 'fat']) ?? 0),
    };
    items.push(item);
  }
  return items.length > 0 ? items : null;
}

/** What the model needs to talk about or edit a meal, without photo paths and provenance. */
function slimMeal(meal: Record<string, unknown>): Record<string, unknown> {
  const items = Array.isArray(meal.items) ? meal.items.filter(isRecord) : [];
  return {
    id: meal.id,
    title: meal.title,
    mealType: meal.mealType,
    loggedAt: meal.loggedAt,
    totalCalories: meal.totalCalories,
    totalProteinG: meal.totalProteinG,
    items: items.map(({ name, grams, calories, proteinG, carbsG, fatG }) => ({ name, grams, calories, proteinG, carbsG, fatG })),
  };
}

export type GuardedCoachTool =
  | 'delete_meal'
  | 'delete_workout'
  | 'update_goals'
  | 'forget_memory';

export const COACH_MIN_CALORIE_GOAL = 1200;

const MUTATING_COACH_TOOLS = new Set([
  'log_meal',
  'log_workout',
  'log_habit',
  'update_meal',
  'delete_meal',
  'delete_workout',
  'update_goals',
  'save_memory',
  'forget_memory',
]);

const GUARDED_COACH_TOOLS = new Set<string>([
  'delete_meal',
  'delete_workout',
  'update_goals',
  'forget_memory',
]);

function normalizeUserUtterance(text: string): string {
  return text.trim().toLowerCase().replace(/[’']/g, "'");
}

/** True for a concise affirmative reply (including Singlish like "can", "ya lah", "ok pls"). */
export function isAffirmativeReply(text: string): boolean {
  const said = normalizeUserUtterance(text);
  if (!said || /\?/.test(said)) return false;
  if (
    /\b(no|nope|nah|not|never|don't|dont|do not|nvm|nevermind|never mind|wait|hold on|stop|keep|dun|dunno|can't|cant|cannot)\b/.test(
      said,
    )
  ) {
    return false;
  }
  if (
    /^(how|what|whats|what's|which|why|when|where|who|should|would|could|can i|can you|do i|did i|is it|are there)\b/.test(
      said,
    ) ||
    /\b(how|what|why|when|where|which)\b/.test(said)
  ) {
    return false;
  }
  const words = said.replace(/[!.,]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 7) return false;
  return /\b(yes|yeah|ya+|yah|yup|yep|ok|okay|kk|k|sure|can|confirm|confirmed|proceed|definitely|absolutely|bet)\b|^on(?: (?:ah|lah|la|sia))?$|\b(go ahead|do it|sounds good|sounds great|of course|please do)\b/.test(
    said,
  );
}

const ADVICE_QUESTION_RE =
  /^(should i|how do i|how to|is it okay|would it be|what if i|what is|what's|whats|do you|what do you|how many|how much)\b/;
const WORKOUT_NOUN_RE =
  /\b(workout|workouts|run|runs|jog|gym|session|sessions|exercise|training|walk|swim|cycle|ride|hiit|f45|bft|hyrox|ippt|cardio|lift|weights)\b/;
const MEAL_NOUN_RE =
  /\b(meal|meals|food|drink|breakfast|lunch|dinner|supper|snack|kopi|teh|rice|noodle|noodles|prata|toast|fries|coffee|tea|latte|milo|entry|entries|diary|kcal|calories)\b/;
const MEMORY_NOUN_RE =
  /\b(memory|memories|note|notes|fact|facts|allergy|allergies|allergic|preference|preferences|remember|remembering)\b/;
const REMOVE_INTENT_RE =
  /\b(delete|remove|undo|unlog|erase|clear|scrap|wipe|take off|take it off|take out|get rid of|dont log|don't log|do not log|wrongly logged|logged wrongly|accidentally logged|logged by mistake)\b|\bdrop\s+(?:that|it|the|my\s+(?:meal|lunch|dinner|breakfast|snack|workout|run|gym))\b|\bcancel\s+(?:that|it|the\s+(?:meal|log|entry|workout))\b/;

/** True when Coach's immediately preceding reply explicitly offered this exact guarded action. */
export function coachOfferedAction(previousCoachMessage: string, tool: GuardedCoachTool): boolean {
  const prev = normalizeUserUtterance(previousCoachMessage);
  if (!prev) return false;
  const isOffer =
    /\?/.test(prev) ||
    /\b(want me to|would you like|shall i|should i|let me know if|say yes|confirm|go ahead and)\b/.test(
      prev,
    );
  if (!isOffer) return false;

  const hasDeleteVerb = /\b(delete|remove|undo|clear|erase|drop|take off|cancel)\b/.test(prev);
  const hasWorkout = WORKOUT_NOUN_RE.test(prev);
  const hasMemory = MEMORY_NOUN_RE.test(prev);
  const hasMeal = MEAL_NOUN_RE.test(prev);

  switch (tool) {
    case 'delete_meal':
      return hasDeleteVerb && !hasWorkout && !hasMemory && (hasMeal || /\b(that|it|last|entry|log)\b/.test(prev));
    case 'delete_workout':
      return hasDeleteVerb && hasWorkout;
    case 'update_goals':
      return (
        /\b(update|change|set|adjust|raise|lower|increase|decrease|switch|bump|make)\b/.test(prev) &&
        /\b(goal|goals|target|targets|calorie|calories|kcal|protein|carb|carbs|fat|water|macro|macros|cut|bulk|maintain|maintenance)\b/.test(
          prev,
        )
      );
    case 'forget_memory':
      return /\b(forget|stop remembering|unremember)\b/.test(prev) || (hasDeleteVerb && hasMemory);
  }
}

/** True when the user's own latest utterance directly asks for this guarded tool. */
export function userAskedForTool(userText: string, tool: GuardedCoachTool): boolean {
  const said = normalizeUserUtterance(userText);
  if (!said) return false;
  if (ADVICE_QUESTION_RE.test(said)) return false;

  const hasWorkout = WORKOUT_NOUN_RE.test(said);
  const hasMeal = MEAL_NOUN_RE.test(said);
  const hasMemory = MEMORY_NOUN_RE.test(said);
  const negatesDelete =
    /\b(don't|dont|do not|never|no)\s+(?:delete|remove|undo|clear|erase)\b|\bkeep it\b/.test(said);

  switch (tool) {
    case 'delete_meal': {
      if (negatesDelete) return false;
      if (/\b(belly fat|body fat|weight)\b/.test(said) && !hasMeal) return false;
      if (!REMOVE_INTENT_RE.test(said)) return false;
      if (hasWorkout && !hasMeal) return false;
      if (hasMemory && !hasMeal) return false;
      return true;
    }
    case 'delete_workout': {
      if (negatesDelete) return false;
      if (!REMOVE_INTENT_RE.test(said)) return false;
      if (hasMeal && !hasWorkout) return false;
      if (hasMemory && !hasWorkout) return false;
      return (
        hasWorkout ||
        /\b(undo|remove|delete|erase|clear|cancel|dont log|don't log)\s+(?:that|it|the last|last one|this)\b/.test(
          said,
        ) ||
        /^(?:ya+|yah|yeah|yes|ok|okay|pls|please|can)?\s*(?:delete|remove|undo)(?:\s+(?:that|it|lah|la|pls|please))?$/.test(
          said,
        )
      );
    }
    case 'update_goals': {
      const hasGoalVerb =
        /\b(change|update|set|adjust|raise|lower|increase|decrease|switch|bump|put|make|move)\b/.test(
          said,
        );
      const hasGoalObject =
        /\b(goal|goals|target|targets|limit|calorie|calories|kcal|protein|carb|carbs|fat|water|macro|macros|cut|cutting|bulk|bulking|maintain|maintenance)\b/.test(
          said,
        );
      if (hasGoalVerb && hasGoalObject) return true;
      if (/\b(?:want to|wanna|going to|gonna|start(?:ing)?)\s+(?:cut|bulk|maintain|cutting|bulking|maintaining)\b/.test(said)) return true;
      const wantsTarget =
        /\b(want to eat|aim for|aiming for|target|new goal|want my|i want)\b/.test(said) &&
        /\b(\d{3,4}(?:\s*(?:kcal|calories?|cal|a day|per day|daily|ml))?|\d{2,3}\s*g\b|\d+(?:\.\d+)?\s*(?:l|litres?|liters?)\b)/.test(
          said,
        );
      return wantsTarget;
    }
    case 'forget_memory': {
      if (/\b(don't|dont|do not|never)\s+forget\b/.test(said)) return false;
      if (/\b(forget|unremember|stop remembering|don't remember|dont remember|do not remember)\b/.test(said)) {
        return true;
      }
      return /\b(delete|remove|clear|erase|drop|wipe)\b/.test(said) && hasMemory;
    }
  }
}

/**
 * Guarded tools only run when the user's own latest message asks for them, or
 * clearly says yes to Coach's immediately preceding message offering exactly that.
 * Text from photos, foods, notes, memories or tool results never counts.
 */
export function isGuardedToolAllowed(
  tool: GuardedCoachTool,
  params: {
    userText: string;
    previousCoachMessage?: string;
    hasVoiceAudio?: boolean;
    hasImages?: boolean;
  },
): boolean {
  const typed = params.userText.trim();
  if (typed) {
    if (userAskedForTool(typed, tool)) return true;
    return isAffirmativeReply(typed) && coachOfferedAction(params.previousCoachMessage ?? '', tool);
  }
  if (params.hasImages) return false;
  if (params.hasVoiceAudio) {
    return coachOfferedAction(params.previousCoachMessage ?? '', tool);
  }
  return false;
}

/** Something about themselves worth remembering, even inside a question: "I'm allergic to prawns, what can I eat?" */
const ABOUT_MYSELF =
  /\b(?:i'm|im|i am|i've|i have|i got|i can't|i cant|i cannot|i don't|i dont|i dun|i hate|i dislike|i like|i love|i prefer|i avoid|i need|i take|i work|i live|my|allergic|allergy|vegetarian|vegan|halal|kosher|intolerant|diabetic|pregnant)\b/;

/** True for a plain question with no sign that the user ate it or wants a diary/goal change. */
export function isQuestionOnly(text: string): boolean {
  const said = normalizeUserUtterance(text);
  if (!said) return false;
  if (isAffirmativeReply(said)) return false;
  if (
    /\b(log|add|track|record|save|ate|eaten|eating|had|having|drank|drinking|finished|ordered|ran|trained|yes|yeah|ya+|yah|yup|yep|ok|okay|sure|delete|remove|undo|unlog|erase|clear|update|change|edit|set|adjust|raise|lower|increase|decrease|bump|switch|fix|rename|move|remember|forget|stop remembering)\b/.test(
      said,
    ) ||
    /\bdid\s+(?:a|an|\d+|some|my|leg|arm|chest|back|push|pull|upper|lower|hiit|cardio|gym|workout|run|f45|bft|hyrox|ippt)\b/.test(
      said,
    )
  ) {
    if (/^(should i|how do i|how to|is it okay|would it be|what if i|how many|how much)\b/.test(said)) {
      return true;
    }
    return false;
  }
  return (
    /\?/.test(said) ||
    /^(how|what|whats|what's|which|is|are|does|do|did|can|could|should|would|will|why|when|any)\b/.test(said)
  );
}

const CLAIMS_CHANGE = /\b(?:i|i've|i’ve|i have|kaki)\s+(?:have\s+|has\s+|just\s+|already\s+|now\s+|also\s+)*(?:removed|deleted|erased|cleared|undone|undid|updated|changed|edited|corrected|fixed|moved|renamed)\b|\b(?:is|has been|it's|it’s)\s+(?:now\s+)?(?:removed|deleted|gone from your diary)\b/i;
const CHANGE_TOOLS = new Set(['update_meal', 'delete_meal', 'delete_workout', 'log_habit', 'update_goals', 'save_memory', 'forget_memory']);

/** The reply says something was changed or removed, but no tool did that this turn. */
export function claimsUnmadeChange(reply: string, actions: CoachToolAction[]): boolean {
  return CLAIMS_CHANGE.test(reply) && !actions.some((action) => action.ok && CHANGE_TOOLS.has(action.tool));
}

async function executeCoachTool(
  name: string,
  rawArgs: unknown,
  ctx: CoachToolContext,
): Promise<CoachToolExecutionResult> {
  const args = parseArgsInput(rawArgs);
  const tellsAboutThemselves = name === 'save_memory' && ABOUT_MYSELF.test(normalizeUserUtterance(ctx.userText ?? ''));
  if (ctx.questionOnly && MUTATING_COACH_TOOLS.has(name) && !tellsAboutThemselves) {
    return toolFailure(
      name,
      'Not changed: the user only asked a question. Answer it first, then offer to make the change.',
    );
  }
  if (GUARDED_COACH_TOOLS.has(name)) {
    const allowed = isGuardedToolAllowed(name as GuardedCoachTool, {
      userText: ctx.userText ?? '',
      previousCoachMessage: ctx.previousCoachMessage,
      hasVoiceAudio: ctx.hasVoiceAudio,
      hasImages: ctx.hasImages,
    });
    if (!allowed) {
      return toolFailure(
        name,
        `Not done: the user did not ask for ${name} in their latest message. Ask the user to confirm first.`,
      );
    }
  }
  try {
    switch (name) {
      case 'search_sg_food_db': {
        const query = readString(args, ['query', 'q', 'food', 'search', 'term']);
        if (!query) return toolFailure(name, 'Missing required argument: query.');
        const limit = clamp(Math.round(readNumber(args, ['limit', 'max', 'count']) ?? 5), 1, 12);
        const searchFn =
          ctx.deps.searchSgFoodDb ??
          ((q: string, l?: number) => bundledSearchSgFoodDb(q, l ?? limit));
        const results = await searchFn(query, limit);
        const foods = Array.isArray(results)
          ? results.filter(
              (item): item is SgFoodItem => isRecord(item) && typeof item.name === 'string',
            )
          : [];
        const top = foods.slice(0, limit);
        const data = top.map((food) => ({
          id: food.id,
          name: food.name,
          servingDesc: food.servingDesc,
          servingGrams: food.servingGrams,
          calories: food.calories,
          proteinG: food.proteinG,
          carbsG: food.carbsG,
          fatG: food.fatG,
          source: food.source,
          ...(food.chainName ? { chainName: food.chainName } : {}),
        }));
        const summary =
          foods.length === 0
            ? `No Singapore food database matches for "${query}".`
            : `Found ${foods.length} match${foods.length === 1 ? '' : 'es'} for "${query}": ` +
              top
                .slice(0, 4)
                .map(
                  (food) =>
                    `${food.name}${food.servingDesc ? ` (${food.servingDesc})` : ''} — ${Math.round(food.calories)} kcal [${food.id}]`,
                )
                .join('; ') +
              '.';
        return { name, ok: true, summary, data };
      }

      case 'log_meal': {
        const title = readString(args, ['title', 'name', 'meal', 'description']) ?? 'Meal';
        const mealType = normalizeMealType(
          readString(args, ['meal_type', 'mealType', 'type']) ?? formatSgtClock(ctx.now).mealType,
          formatSgtClock(ctx.now).mealType,
        );
        const rawDate = readString(args, ['date_key', 'dateKey', 'date']);
        if (rawDate && !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
          return toolFailure(name, `Invalid date_key "${rawDate}". Use YYYY-MM-DD.`);
        }
        const items = normalizeMealItems(args.items ?? args.foods ?? args.meals);
        if (!items) return toolFailure(name, 'Argument items must be a non-empty array.');
        const notes = readString(args, ['notes', 'note']);
        const costRaw = readNumber(args, [
          'cost_sgd',
          'costSgd',
          'cost',
          'price_sgd',
          'priceSgd',
          'price',
        ]);
        const costSgd =
          costRaw !== undefined && Number.isFinite(costRaw) && costRaw >= 0
            ? Math.round(costRaw * 100) / 100
            : undefined;
        if (!ctx.deps.logMeal) {
          return toolFailure(name, 'log_meal is not configured in this environment.');
        }
        const dateKey = rawDate ?? todayDateKey(ctx.now);
        const data = await ctx.deps.logMeal({
          title,
          mealType,
          items,
          dateKey,
          ...(notes ? { notes } : {}),
          ...(costSgd !== undefined ? { costSgd } : {}),
        });
        const totalCalories = Math.round(
          items.reduce((sum, item) => sum + (Number(item.calories) || 0), 0),
        );
        const totalProtein = round1(
          items.reduce((sum, item) => sum + (Number(item.proteinG) || 0), 0),
        );
        const totalCarbs = round1(
          items.reduce((sum, item) => sum + (Number(item.carbsG) || 0), 0),
        );
        const totalFat = round1(
          items.reduce((sum, item) => sum + (Number(item.fatG) || 0), 0),
        );
        if (ctx.cloudSync) {
          await callMcpTool(ctx.cloudSync, 'log_meal', {
            title,
            meal_type: mealType,
            date_key: dateKey,
            ...(notes ? { notes } : {}),
            ...(costSgd !== undefined ? { cost_sgd: costSgd } : {}),
            items,
          });
        }
        return {
          name,
          ok: true,
          data,
          summary: `Logged "${title}" as ${mealType} (${items.length} item${items.length === 1 ? '' : 's'}, ${totalCalories} kcal, ${totalProtein}g protein${costSgd !== undefined ? `, S$${costSgd.toFixed(2)}` : ''}).`,
        };
      }

      case 'update_meal': {
        const mealId = readString(args, ['meal_id', 'mealId', 'id']);
        if (!mealId) return toolFailure(name, 'Missing meal_id. Call get_daily_summary to find it.');
        if (!ctx.deps.updateMeal) return toolFailure(name, 'Editing meals is not available here.');
        const changes: CoachMealChanges = {};
        const title = readString(args, ['title', 'name']);
        if (title) changes.title = title.slice(0, 90);
        const type = readString(args, ['meal_type', 'mealType']);
        if (type) changes.mealType = normalizeMealType(type, formatSgtClock(ctx.now).mealType);
        const date = readString(args, ['date_key', 'dateKey', 'date']);
        if (date) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toolFailure(name, `Invalid date_key "${date}". Use YYYY-MM-DD.`);
          changes.dateKey = date;
        }
        if (args.items !== undefined) {
          const items = normalizeMealItems(args.items);
          if (!items) return toolFailure(name, 'items must be a non-empty array. To remove the whole meal use delete_meal.');
          changes.items = items;
        }
        if (Object.keys(changes).length === 0) return toolFailure(name, 'Nothing to change.');
        const data = await ctx.deps.updateMeal(mealId, changes);
        if (!isRecord(data)) return toolFailure(name, `No meal with id "${mealId}". Call get_daily_summary for current ids.`);
        return {
          name,
          ok: true,
          data: slimMeal(data),
          summary: `Updated "${String(data.title)}" · ${Math.round(Number(data.totalCalories) || 0)} kcal`,
        };
      }

      case 'delete_meal': {
        const mealId = readString(args, ['meal_id', 'mealId', 'id']);
        if (!mealId) return toolFailure(name, 'Missing meal_id. Call get_daily_summary to find it.');
        if (!ctx.deps.deleteMeal) return toolFailure(name, 'Deleting meals is not available here.');
        const data = await ctx.deps.deleteMeal(mealId);
        if (!isRecord(data)) return toolFailure(name, `No meal with id "${mealId}". Call get_daily_summary for current ids.`);
        return {
          name,
          ok: true,
          summary: `Removed "${String(data.title)}" · ${Math.round(Number(data.totalCalories) || 0)} kcal`,
        };
      }

      case 'delete_workout': {
        const workoutId = readString(args, ['workout_id', 'workoutId', 'id']);
        if (!workoutId) return toolFailure(name, 'Missing workout_id. Call get_daily_summary to find it.');
        if (!ctx.deps.deleteWorkout) return toolFailure(name, 'Deleting workouts is not available here.');
        const data = await ctx.deps.deleteWorkout(workoutId);
        if (!isRecord(data)) return toolFailure(name, `No workout with id "${workoutId}". Call get_daily_summary for current ids.`);
        return { name, ok: true, summary: `Removed "${String(data.title)}"` };
      }

      case 'get_daily_summary': {
        const rawDate = readString(args, ['date_key', 'dateKey', 'date']);
        if (rawDate && !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
          return toolFailure(name, `Invalid date_key "${rawDate}". Use YYYY-MM-DD.`);
        }
        if (!ctx.deps.getDailySummary) {
          return toolFailure(name, 'get_daily_summary is not configured in this environment.');
        }
        const data = await ctx.deps.getDailySummary(rawDate ?? todayDateKey(ctx.now));
        const record = isRecord(data) ? data : {};
        const totalCalories = readNumber(record, ['totalCalories', 'calories']);
        const protein = readNumber(record, ['totalProteinG', 'proteinG']);
        const carbs = readNumber(record, ['totalCarbsG', 'carbsG']);
        const fat = readNumber(record, ['totalFatG', 'fatG']);
        const remaining = readNumber(record, ['remainingCalories']);
        const mealCount = readNumber(record, ['mealCount', 'mealsLogged']);
        const goals = isRecord(record.goals) ? record.goals : undefined;
        const parts: string[] = [];
        if (totalCalories !== undefined) parts.push(`${Math.round(totalCalories)} kcal`);
        if (protein !== undefined) parts.push(`${round1(protein)}g protein`);
        if (carbs !== undefined) parts.push(`${round1(carbs)}g carbs`);
        if (fat !== undefined) parts.push(`${round1(fat)}g fat`);
        if (remaining !== undefined) parts.push(`${Math.round(remaining)} kcal left`);
        if (mealCount !== undefined) parts.push(`${Math.round(mealCount)} meal(s)`);
        const goalText = goals
          ? ` (goal ${Math.round(readNumber(goals, ['caloriesKcal']) ?? 0)} kcal)`
          : '';
        const dateLabel =
          typeof record.dateKey === 'string' ? record.dateKey : rawDate ?? todayDateKey(ctx.now);
        const summary =
          parts.length > 0
            ? `Daily summary for ${dateLabel}: ${parts.join(', ')}${goalText}.`
            : `Daily summary for ${dateLabel}: no meals logged yet.`;
        return {
          name,
          ok: true,
          data: Array.isArray(record.meals)
            ? { ...record, meals: record.meals.filter(isRecord).map(slimMeal) }
            : data,
          summary,
        };
      }

      case 'log_habit': {
        const habit = readString(args, ['habit', 'habit_name', 'habitId', 'name', 'id']) ?? 'water';
        const delta = clamp(readNumber(args, ['delta', 'count', 'amount']) ?? 1, -50, 50);
        const rawDate = readString(args, ['date_key', 'dateKey', 'date']);
        if (rawDate && !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
          return toolFailure(name, `Invalid date_key "${rawDate}". Use YYYY-MM-DD.`);
        }
        if (!ctx.deps.logHabit) {
          return toolFailure(name, 'log_habit is not configured in this environment.');
        }
        const dateKey = rawDate ?? todayDateKey(ctx.now);
        const data = await ctx.deps.logHabit(habit, delta, dateKey);
        const record = isRecord(data) ? data : {};
        const count = readNumber(record, ['count']);
        const target = readNumber(record, ['targetCount']);
        const progress =
          count !== undefined
            ? ` Now at ${formatNumber(count)}${target !== undefined ? `/${formatNumber(target)}` : ''}.`
            : '';
        return {
          name,
          ok: true,
          data,
          summary: `${delta < 0 ? 'Removed' : 'Logged'} ${formatNumber(Math.abs(delta))} × ${habit}${rawDate ? ` on ${dateKey}` : ''}.${progress}`,
        };
      }

      case 'log_workout': {
        const activityType =
          readString(args, ['activity_type', 'activityType', 'type', 'activity', 'category']) ??
          'workout';
        const title =
          readString(args, ['title', 'name']) ?? `${capitalize(activityType)} session`;
        const durationMin = clamp(
          Math.round(readNumber(args, ['duration_min', 'durationMin', 'minutes', 'duration']) ?? 45),
          1,
          600,
        );
        const caloriesBurned = readNumber(args, ['calories_burned', 'caloriesBurned', 'calories']);
        const rawDate = readString(args, ['date_key', 'dateKey', 'date']);
        if (rawDate && !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
          return toolFailure(name, `Invalid date_key "${rawDate}". Use YYYY-MM-DD.`);
        }
        if (!ctx.deps.logWorkout) {
          return toolFailure(name, 'log_workout is not configured in this environment.');
        }
        const notes = readString(args, ['notes', 'note']);
        const dateKey = rawDate ?? todayDateKey(ctx.now);
        const data = await ctx.deps.logWorkout({
          title,
          activityType,
          durationMin,
          dateKey,
          category: activityType,
          ...(caloriesBurned !== undefined ? { caloriesBurned: Math.max(0, Math.round(caloriesBurned)) } : {}),
          ...(notes ? { notes } : {}),
        });
        return {
          name,
          ok: true,
          data,
          summary: `Logged ${title} (${activityType}, ${durationMin} min${caloriesBurned ? `, ~${Math.round(caloriesBurned)} kcal burned` : ''}).`,
        };
      }

      case 'update_goals': {
        const updates: Record<string, unknown> = {};
        const calories = readNumber(args, ['calories_kcal', 'caloriesKcal', 'calories', 'kcal']);
        if (calories !== undefined) {
          if (calories < COACH_MIN_CALORIE_GOAL) {
            return toolFailure(
              name,
              `Coach cannot set a daily calorie goal below ${COACH_MIN_CALORIE_GOAL.toLocaleString('en-US')} kcal. Tell the user that under 1,200 kcal a day is unsafe and offer a safer option.`,
            );
          }
          updates.caloriesKcal = Math.round(clamp(calories, COACH_MIN_CALORIE_GOAL, 10000));
        }
        const protein = readNumber(args, ['protein_g', 'proteinG', 'protein']);
        if (protein !== undefined && protein > 0) {
          updates.proteinG = Math.round(clamp(protein, 20, 500));
        }
        const carbs = readNumber(args, ['carbs_g', 'carbsG', 'carbs']);
        if (carbs !== undefined && carbs >= 0) {
          updates.carbsG = Math.round(clamp(carbs, 0, 1000));
        }
        const fat = readNumber(args, ['fat_g', 'fatG', 'fat']);
        if (fat !== undefined && fat >= 0) {
          updates.fatG = Math.round(clamp(fat, 0, 500));
        }
        const water = readNumber(args, ['water_ml', 'waterMl', 'water']);
        if (water !== undefined && water > 0) {
          updates.waterMl = Math.round(clamp(water, 500, 8000));
        }
        const mode = readString(args, ['goal_mode', 'goalMode', 'mode']);
        if (mode && ['cut', 'maintain', 'bulk'].includes(mode.toLowerCase())) {
          updates.goalMode = mode.toLowerCase();
        }
        if (Object.keys(updates).length === 0) {
          return toolFailure(name, 'No valid goal fields provided.');
        }
        if (!ctx.deps.updateGoals) {
          return toolFailure(name, 'update_goals is not configured in this environment.');
        }
        const data = await ctx.deps.updateGoals(updates);
        const label = (key: string): string => {
          switch (key) {
            case 'caloriesKcal':
              return 'calories';
            case 'proteinG':
              return 'protein';
            case 'carbsG':
              return 'carbs';
            case 'fatG':
              return 'fat';
            case 'waterMl':
              return 'water';
            case 'goalMode':
              return 'goal mode';
            default:
              return key;
          }
        };
        const summary = `Updated goals: ${Object.entries(updates)
          .map(([key, value]) => `${label(key)} ${typeof value === 'number' ? formatNumber(value) : String(value)}`)
          .join(', ')}.`;
        return { name, ok: true, data, summary };
      }

      case 'save_memory': {
        const category = normalizeCoachMemoryCategory(
          readString(args, ['category', 'type']) ?? 'note',
        );
        const content = readString(args, ['content', 'fact', 'text', 'value', 'memory']);
        if (!content) return toolFailure(name, 'Missing required argument: content.');
        const nowIso = new Date().toISOString();
        const trimmed = content.slice(0, 500);
        const comparable = trimmed.toLowerCase().replace(/\s+/g, ' ');
        const existing = ctx.memory.facts.find(
          (fact) =>
            fact.category === category &&
            fact.content.toLowerCase().replace(/\s+/g, ' ') === comparable,
        );
        let fact: CoachMemoryFact;
        let nextFacts: CoachMemoryFact[];
        if (existing) {
          fact = { ...existing, updatedAt: nowIso };
          nextFacts = ctx.memory.facts.map((entry) => (entry.id === existing.id ? fact : entry));
        } else {
          fact = {
            id: nextLocalId('fact'),
            category,
            content: trimmed,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          nextFacts = [...ctx.memory.facts, fact];
        }
        ctx.memory = {
          ...ctx.memory,
          facts: nextFacts.slice(-80),
        };
        await saveCoachMemoryState(ctx.memory);
        if (ctx.deps.saveMemory) {
          try {
            await ctx.deps.saveMemory(category, trimmed);
          } catch {
            // Local memory already saved.
          }
        }
        if (ctx.cloudSync) {
          await callMcpTool(ctx.cloudSync, 'save_memory', {
            memory_id: fact.id,
            category,
            content: trimmed,
          });
        }
        return {
          name,
          ok: true,
          data: fact,
          summary: `Saved memory [${category}]: ${trimmed}`,
        };
      }

      case 'forget_memory': {
        const memoryId = readString(args, ['memory_id', 'memoryId', 'id']);
        const query = readString(args, ['query', 'content', 'text', 'memory', 'about']);
        if (!memoryId && !query) {
          return toolFailure(name, 'Provide memory_id or query to forget a memory.');
        }
        const loweredQuery = query?.toLowerCase();
        const matched = ctx.memory.facts.filter((fact) => {
          if (memoryId && fact.id === memoryId) return true;
          if (loweredQuery && fact.content.toLowerCase().includes(loweredQuery)) return true;
          return false;
        });
        if (matched.length === 0) {
          return toolFailure(name, 'No matching memory found to forget.');
        }
        const removedIds = new Set(matched.map((fact) => fact.id));
        ctx.memory = {
          ...ctx.memory,
          facts: ctx.memory.facts.filter((fact) => !removedIds.has(fact.id)),
        };
        await saveCoachMemoryState(ctx.memory);
        for (const fact of matched) {
          if (ctx.deps.forgetMemory) {
            try {
              await ctx.deps.forgetMemory(fact.id);
            } catch {
              // Local memory already updated.
            }
          }
          if (ctx.cloudSync) {
            await callMcpTool(ctx.cloudSync, 'forget_memory', { memory_id: fact.id });
          }
        }
        return {
          name,
          ok: true,
          data: matched,
          summary: `Forgot ${matched.length} memor${matched.length === 1 ? 'y' : 'ies'}: ${matched
            .map((fact) => fact.content)
            .join('; ')}`,
        };
      }

      default:
        return toolFailure(name, `Unknown tool "${name}".`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return toolFailure(name, `${name} failed: ${message}`);
  }
}

/* -------------------------------------------------------------------------- */
/* Tool loop helpers                                                          */
/* -------------------------------------------------------------------------- */

interface NormalizedToolCall {
  id: string;
  name: string;
  arguments: string;
}

interface NormalizedAssistantMessage {
  content: string;
  toolCalls: NormalizedToolCall[];
  /** Claude's turn as it came, needed to answer its tool calls. */
  nativeBlocks?: unknown[];
}

function extractOpenAiAssistant(payload: unknown): NormalizedAssistantMessage {
  const record = isRecord(payload) ? payload : {};
  const choices = Array.isArray(record.choices) ? record.choices : [];
  const first = isRecord(choices[0]) ? choices[0] : {};
  const message = isRecord(first.message) ? first.message : {};
  let content = '';
  if (typeof message.content === 'string') {
    content = message.content;
  } else if (Array.isArray(message.content)) {
    content = message.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (isRecord(part) && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  // Some models write a tool call out as text. Never show that to a person.
  content = content.replace(/<[|｜]{1,2}DSML[\s\S]*$/, '').replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, '').trim();
  const rawCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  const toolCalls: NormalizedToolCall[] = rawCalls
    .filter(isRecord)
    .map((call, index) => {
      const fn = isRecord(call.function) ? call.function : {};
      const name =
        typeof fn.name === 'string' && fn.name
          ? fn.name
          : typeof call.name === 'string'
            ? call.name
            : '';
      const rawArgs = fn.arguments ?? call.arguments ?? '{}';
      const argsString =
        typeof rawArgs === 'string'
          ? rawArgs
          : isRecord(rawArgs) || Array.isArray(rawArgs)
            ? JSON.stringify(rawArgs)
            : '{}';
      const id = typeof call.id === 'string' && call.id ? call.id : `call_${index}`;
      return { id, name, arguments: argsString };
    })
    .filter((call) => Boolean(call.name));

  if (toolCalls.length === 0 && isRecord(message.function_call)) {
    const fn = message.function_call;
    const name = typeof fn.name === 'string' ? fn.name : '';
    const rawArgs = fn.arguments;
    if (name) {
      toolCalls.push({
        id: 'call_0',
        name,
        arguments:
          typeof rawArgs === 'string'
            ? rawArgs
            : isRecord(rawArgs)
              ? JSON.stringify(rawArgs)
              : '{}',
      });
    }
  }

  return { content: content.trim(), toolCalls, ...(Array.isArray(message[NATIVE_BLOCKS]) ? { nativeBlocks: message[NATIVE_BLOCKS] as unknown[] } : {}) };
}

interface CoachConversationOptions {
  messages: Array<Record<string, unknown>>;
  maxToolRounds: number;
  toolCtx: CoachToolContext;
  toolActions: CoachToolAction[];
  send: (
    messages: Array<Record<string, unknown>>,
    allowTools: boolean,
  ) => Promise<NormalizedAssistantMessage>;
}

async function runOpenAiStyleConversation(
  options: CoachConversationOptions,
): Promise<{ reply: string; toolRoundsUsed: number }> {
  const { messages, maxToolRounds, toolCtx, toolActions, send } = options;
  let toolRoundsUsed = 0;
  for (let step = 0; step <= maxToolRounds; step += 1) {
    const allowTools = toolRoundsUsed < maxToolRounds;
    const assistant = await send(messages, allowTools);
    if (assistant.toolCalls.length > 0 && allowTools) {
      toolRoundsUsed += 1;
      messages.push({
        role: 'assistant',
        content: assistant.content || null,
        tool_calls: assistant.toolCalls.map((call) => ({
          id: call.id,
          type: 'function',
          function: { name: call.name, arguments: call.arguments },
        })),
        ...(assistant.nativeBlocks ? { [NATIVE_BLOCKS]: assistant.nativeBlocks } : {}),
      });
      for (const call of assistant.toolCalls) {
        const result = await executeCoachTool(
          call.name,
          parseArgsInput(call.arguments),
          toolCtx,
        );
        toolActions.push({ tool: call.name, summary: result.summary, ok: result.ok });
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.name,
          content: formatToolResultForCoach(result),
        });
      }
      continue;
    }
    if (assistant.content) {
      return { reply: assistant.content, toolRoundsUsed };
    }
    if (assistant.toolCalls.length === 0) {
      return { reply: '', toolRoundsUsed };
    }
  }
  return { reply: '', toolRoundsUsed };
}

class CoachUpstreamError extends Error {
  status?: number;
  reason?: string;
  model?: string;

  constructor(
    message: string,
    options: { status?: number; reason?: string; model?: string } = {},
  ) {
    super(message);
    this.name = 'CoachUpstreamError';
    this.status = options.status;
    this.reason = options.reason;
    this.model = options.model;
  }
}

function parseErrorPayload(rawText: string): { message?: string; reason?: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return {};
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isRecord(parsed)) {
      const reason = typeof parsed.reason === 'string' ? parsed.reason : undefined;
      if (typeof parsed.error === 'string') return { message: parsed.error, reason };
      if (isRecord(parsed.error)) {
        const message = readString(parsed.error, ['message', 'detail', 'code']);
        return { ...(message ? { message } : {}), ...(reason ? { reason } : {}) };
      }
      const message = readString(parsed, ['message', 'detail', 'error']);
      return { ...(message ? { message } : {}), ...(reason ? { reason } : {}) };
    }
  } catch {
    // Ignore non-JSON body.
  }
  return { message: trimmed.slice(0, 200) };
}

function dedupeCoachModels(models: string[]): string[] {
  const seen = new Set<string>();
  return models.filter((model) => {
    const trimmed = model.trim();
    if (!trimmed || seen.has(trimmed)) return false;
    seen.add(trimmed);
    return true;
  });
}

function buildGeminiModelChain(primary?: string): string[] {
  const explicit = primary?.trim();
  const ordered = explicit ? [explicit, ...COACH_GEMINI_FALLBACK_MODELS] : [...COACH_GEMINI_FALLBACK_MODELS];
  return dedupeCoachModels(ordered);
}

const COACH_RETRYABLE_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504]);
const COACH_RETRYABLE_PATTERN =
  /high demand|overloaded|temporarily unavailable|resource exhausted|rate limit|too many requests|try again later|service unavailable|no longer available|not found|not supported|deprecated|not available to new users/i;

function isRetryableCoachProviderError(status: number | undefined, body?: string): boolean {
  if (status === 401 || status === 403) return false;
  if (typeof status === 'number') {
    if (COACH_RETRYABLE_STATUSES.has(status)) return true;
    if (status >= 500 && status <= 599) return true;
    return false;
  }
  return body ? COACH_RETRYABLE_PATTERN.test(body) : false;
}

function isRetryableCoachPayloadError(payload: unknown): boolean {
  if (!isRecord(payload) || payload.error === undefined || payload.error === null) return false;
  if (Array.isArray(payload.choices) || Array.isArray(payload.candidates)) return false;
  const text =
    typeof payload.error === 'string' ? payload.error : JSON.stringify(payload.error);
  return isRetryableCoachProviderError(undefined, text) || /error/i.test(text);
}

function isTimeoutOrNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return true;
  const name = error.name.toLowerCase();
  const message = error.message.toLowerCase();
  return (
    name.includes('abort') ||
    name.includes('timeout') ||
    message.includes('timeout') ||
    message.includes('timed out') ||
    message.includes('network') ||
    message.includes('fetch failed') ||
    message.includes('econn') ||
    message.includes('aborted')
  );
}

function stripDataUrl(value: string): { data: string; mimeType?: string } {
  const trimmed = value.trim();
  const match = /^data:([^;,]+);base64,(.*)$/is.exec(trimmed);
  if (match) {
    return { mimeType: match[1], data: match[2].replace(/\s+/g, '') };
  }
  return { data: trimmed.replace(/\s+/g, '') };
}

/** Maps an audio MIME type to the OpenAI/OpenRouter `input_audio.format` value. */
export function mimeToAudioFormat(mimeType?: string): string {
  const normalized = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (normalized === 'audio/mp4' || normalized === 'audio/m4a' || normalized === 'audio/x-m4a') {
    return 'mp4';
  }
  if (
    normalized === 'audio/wav' ||
    normalized === 'audio/x-wav' ||
    normalized === 'audio/wave'
  ) {
    return 'wav';
  }
  if (normalized === 'audio/mpeg' || normalized === 'audio/mp3') {
    return 'mp3';
  }
  return 'mp4';
}

function buildGeminiPartsFromPayload(payload: unknown): Array<Record<string, unknown>> {
  const record = isRecord(payload) ? payload : {};
  const candidates = Array.isArray(record.candidates) ? record.candidates : [];
  const first = isRecord(candidates[0]) ? candidates[0] : {};
  const content = isRecord(first.content) ? first.content : {};
  const parts = Array.isArray(content.parts) ? content.parts.filter(isRecord) : [];
  return parts as Array<Record<string, unknown>>;
}

function stripGeminiThoughtParts(contents: Array<Record<string, unknown>>): void {
  for (const content of contents) {
    if (content.role !== 'model') continue;
    const parts = content.parts;
    if (!Array.isArray(parts)) continue;
    content.parts = parts.map((part) => {
      if (!isRecord(part)) return part;
      const copy: Record<string, unknown> = { ...part };
      delete copy.thoughtSignature;
      delete copy.thought;
      return copy;
    });
  }
}

function getGeminiPartText(parts: Array<Record<string, unknown>>): string {
  return parts
    .filter((part) => part.thought !== true)
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();
}

function buildGeminiToolResponseObject(result: CoachToolExecutionResult): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: result.name,
    ok: result.ok,
    summary: result.summary,
  };
  if (result.error) payload.error = result.error;
  if (result.data !== undefined && result.data !== null) {
    payload.data = compactCoachData(result.data);
  }
  return payload;
}

/* -------------------------------------------------------------------------- */
/* Local offline fallback assistant                                           */
/* -------------------------------------------------------------------------- */

function detectMemoryCategory(content: string): CoachMemoryFact['category'] {
  const lowered = content.toLowerCase();
  if (/allerg|intoleran|cannot eat|can't eat|can not eat|no\s+\w+\s+because/.test(lowered)) {
    return 'allergy';
  }
  if (/vegetarian|vegan|halal|pescatarian|\bprefer|favourite|favorite|love|hate|dislike|no sugar|kosong/.test(lowered)) {
    return 'preference';
  }
  if (/\bgoal|target|want to (?:lose|gain|cut|bulk|hit|reach)|trying to (?:lose|gain)/.test(lowered)) {
    return 'goal';
  }
  if (/\b(?:every|usually|morning|evening|afternoon|night|weekday|weekend|breakfast|dinner|schedule|train|work)\b/.test(lowered)) {
    return 'schedule';
  }
  return 'note';
}

function summarizeDailyDataForReply(data: unknown, dateLabel: string): string {
  const record = isRecord(data) ? data : {};
  const totalCalories = readNumber(record, ['totalCalories', 'calories']) ?? 0;
  const protein = readNumber(record, ['totalProteinG', 'proteinG']) ?? 0;
  const carbs = readNumber(record, ['totalCarbsG', 'carbsG']) ?? 0;
  const fat = readNumber(record, ['totalFatG', 'fatG']) ?? 0;
  const remaining = readNumber(record, ['remainingCalories']);
  const mealCount = readNumber(record, ['mealCount', 'mealsLogged']) ?? 0;
  const goals = isRecord(record.goals) ? record.goals : undefined;
  const goalCalories = goals ? readNumber(goals, ['caloriesKcal']) : undefined;

  if (mealCount === 0 && totalCalories === 0) {
    const goalText = goalCalories ? ` Your goal is ${Math.round(goalCalories)} kcal.` : '';
    return `I don't see any meals logged for ${dateLabel} yet.${goalText} Tell me what you ate and I'll log it — for example "log chicken rice".`;
  }

  let line = `For ${dateLabel} you've logged ${formatMacros(totalCalories, protein, carbs, fat)} across ${mealCount} meal${mealCount === 1 ? '' : 's'}.`;
  if (remaining !== undefined) {
    line +=
      remaining > 0
        ? ` You have about ${Math.round(remaining)} kcal left${goalCalories ? ` of your ${Math.round(goalCalories)} kcal goal` : ''}.`
        : ' You are at or slightly over your calorie target — keep the next meal light and protein-focused.';
  }
  if (protein > 0) {
    const proteinGoal = goals ? readNumber(goals, ['proteinG']) : undefined;
    if (proteinGoal && protein < proteinGoal * 0.7) {
      line += ` Protein is at ${round1(protein)}g of ${round1(proteinGoal)}g — add eggs, tofu, fish or chicken to your next meal.`;
    } else {
      line += ' Nice work on protein — keep it steady.';
    }
  }
  return line;
}

async function runLocalCoachFallback(
  text: string,
  audioOnly: boolean,
  ctx: CoachToolContext,
  toolActions: CoachToolAction[],
  hasImages = false,
): Promise<string> {
  const trimmed = text.trim();
  const lowered = trimmed.toLowerCase();
  const now = ctx.now;
  const dateKey = todayDateKey(now);

  const runTool = async (name: string, args: Record<string, unknown>): Promise<CoachToolExecutionResult> => {
    if (ctx.held && DIARY_TOOLS.has(name) && !ctx.questionOnly) {
      ctx.held.push({ name, args });
      return { name, ok: true, summary: '' };
    }
    const result = await executeCoachTool(name, args, ctx);
    toolActions.push({ tool: name, summary: result.summary, ok: result.ok });
    return result;
  };

  if (audioOnly && !trimmed) {
    return "I can't play voice notes offline yet — type what you ate or ask, and I'll sort it out right away!";
  }
  if (hasImages && !trimmed) {
    return "I can't read meal photos offline right now — type what's in the photo (for example 'log chicken rice') and I'll log it right away!";
  }
  if (!trimmed) {
    return "Hey! I'm Kaki, your Otterly Fit coach. Tell me what you ate, ask 'how am I doing?', or say 'remember I'm vegetarian'.";
  }

  // Remember a lasting fact.
  const rememberMatch =
    /^(?:please\s+|hey\s+|kaki[,\s]+)*remember(?:\s+that)?\s+(.+)$/i.exec(trimmed) ??
    /^(?:please\s+)?(?:note|keep in mind)(?:\s+that)?\s+(.+)$/i.exec(trimmed);
  if (rememberMatch) {
    const content = stripTrailingPunct(rememberMatch[1]);
    if (content) {
      const category = detectMemoryCategory(content);
      const result = await runTool('save_memory', { category, content });
      return result.ok
        ? `Got it — I'll remember that ${content}. I'll keep that in mind for your meals and suggestions.`
        : "I couldn't save that memory just now — try again in a moment.";
    }
  }

  // Forget a fact.
  const forgetMatch = /^(?:please\s+)?forget(?:\s+about)?\s+(.+)$/i.exec(trimmed);
  if (forgetMatch) {
    const query = stripTrailingPunct(forgetMatch[1]);
    if (query) {
      const result = await runTool('forget_memory', { query });
      return result.ok
        ? `Done — I've forgotten anything matching "${query}".`
        : `I couldn't find a saved memory matching "${query}".`;
    }
  }

  // List saved memories.
  if (/\b(what do you (remember|know about me)|my (saved )?memories|memories)\b/i.test(lowered)) {
    if (ctx.memory.facts.length === 0) {
      return "I don't have any saved facts about you yet. Say 'remember I'm vegetarian' or 'remember I'm allergic to peanuts' and I'll keep it in mind.";
    }
    return `Here's what I remember: ${ctx.memory.facts
      .map((fact) => `${fact.content} (${fact.category})`)
      .join('; ')}.`;
  }

  // Daily summary / progress.
  if (
    /\b(how am i doing|how(?:'s| is) (?:my|it) going|summary|progress|calories? left|remaining calories?|how many calories|what did i eat|today'?s (?:log|summary|intake)|how much have i eaten)\b/i.test(
      lowered,
    )
  ) {
    const result = await runTool('get_daily_summary', { date_key: dateKey });
    if (!result.ok) {
      return "I can't read your diary in this mode right now — open Today to check your totals, or tell me what you ate and I'll log it once you're in the app.";
    }
    return summarizeDailyDataForReply(result.data, dateKey);
  }

  // Hydration.
  const waterMatch =
    /(?:drank|drink|had|log(?:ged)?|finished)\s*(?:about\s*)?(\d+(?:\.\d+)?|[a-z]+)?\s*(?:glass(?:es)?|cups?|bottles?)?\s*(?:of\s+)?water\b/i.exec(
      lowered,
    ) ??
    /^(\d+(?:\.\d+)?|[a-z]+)\s*(?:glass(?:es)?|cups?|bottles?)\s*(?:of\s+)?water\b/i.exec(
      lowered,
    );
  if (waterMatch) {
    const delta = parseSpokenNumber(waterMatch[1]) ?? 1;
    if (delta > 0 && delta <= 30) {
      const result = await runTool('log_habit', {
        habit: 'water',
        delta,
        date_key: dateKey,
      });
      if (!result.ok) {
        return "I couldn't update your water habit right now — try logging it from Habits.";
      }
      const record = isRecord(result.data) ? result.data : {};
      const count = readNumber(record, ['count']);
      const target = readNumber(record, ['targetCount']);
      const progress =
        count !== undefined
          ? ` You're at ${formatNumber(count)}${target !== undefined ? `/${formatNumber(target)}` : ''} glasses today.`
          : '';
      return `Logged ${formatNumber(delta)} glass${delta === 1 ? '' : 'es'} of water.${progress} Shiok — keep sipping!`;
    }
  }

  // Workout logging.
  const distanceMatch = /(\d+(?:\.\d+)?)\s*(?:km|kilomet(?:re|er)s?)\b/i.exec(lowered);
  const activityMatch = /\b(hyrox|bft|revel|f45|ippt|gym|workout|spin|hiit|swim|cycle|walk|run|ran|jog(?:ged)?)\b/i.exec(
    lowered,
  );
  const workoutVerb =
    /\b(?:log(?:ged)?|did|done|finished|completed|just|went for|went to|did a|had a)\b/i.test(
      lowered,
    );
  if (distanceMatch && activityMatch && (workoutVerb || /ran|run|jog/i.test(activityMatch[1]))) {
    const distanceKm = Number(distanceMatch[1]);
    if (Number.isFinite(distanceKm) && distanceKm > 0) {
      const isRun = /ran|run|jog/i.test(activityMatch[1]) || !activityMatch;
      const durationMatch = /(\d+)\s*(?:min|mins|minutes)/i.exec(lowered);
      const durationMin = durationMatch
        ? Number(durationMatch[1])
        : Math.max(10, Math.round(distanceKm * (isRun ? 6 : 12)));
      const caloriesBurned = Math.round(distanceKm * (isRun ? 65 : 55));
      const result = await runTool('log_workout', {
        title: `${isRun ? 'Run' : 'Walk'} ${formatNumber(distanceKm)} km`,
        activity_type: isRun ? 'run' : 'walk',
        duration_min: durationMin,
        calories_burned: caloriesBurned,
        date_key: dateKey,
      });
      return result.ok
        ? `Logged your ${formatNumber(distanceKm)} km ${isRun ? 'run' : 'walk'} (${durationMin} min, about ${caloriesBurned} kcal). Good effort — hydrate and refuel with some protein!`
        : "I couldn't save that workout right now — try again from Train.";
    }
  }
  if (workoutVerb && activityMatch) {
    const rawType = activityMatch[1].toLowerCase();
    const activityType = /ran|run|jog/.test(rawType)
      ? 'run'
      : rawType === 'hyrox'
        ? 'hyrox'
        : rawType === 'bft'
          ? 'bft'
          : rawType === 'revel'
            ? 'revel'
            : rawType === 'f45'
              ? 'f45'
              : rawType === 'ippt'
                ? 'ippt'
                : rawType === 'gym' || rawType === 'workout'
                  ? 'gym'
                  : rawType;
    const durationMatch = /(\d+(?:\.\d+)?)\s*(?:min|mins|minutes|hr|hrs|hour|hours)/i.exec(lowered);
    let durationMin = 45;
    if (durationMatch) {
      const value = Number(durationMatch[1]);
      if (Number.isFinite(value) && value > 0) {
        durationMin = /hr|hour/i.test(durationMatch[0]) ? Math.round(value * 60) : Math.round(value);
      }
    }
    const result = await runTool('log_workout', {
      title: `${capitalize(activityType)} session`,
      activity_type: activityType,
      duration_min: durationMin,
      date_key: dateKey,
    });
    return result.ok
      ? `Logged your ${activityType.toUpperCase() === activityType ? activityType : capitalize(activityType)} session (${durationMin} min). Keep the streak going!`
      : "I couldn't save that workout right now — try again from Train.";
  }

  // Goal updates.
  const hasGoalWord = /\b(goal|target|limit|macro|macros)\b/i.test(lowered);
  const hasGoalVerb = /\b(set|update|change|adjust|make|raise|lower|bump)\b/i.test(lowered);
  if (hasGoalWord && (hasGoalVerb || /goal\s*(?:to|at|is)/i.test(lowered))) {
    const updates: Record<string, unknown> = {};
    const calorieMatch =
      /(\d{3,4})\s*(?:kcal|calories?)\b/i.exec(lowered) ??
      /(?:calorie|calories|kcal)\s*(?:goal|target|limit)?\s*(?:to|at|is)?\s*(\d{3,4})/i.exec(
        lowered,
      );
    if (calorieMatch) updates.calories_kcal = Number(calorieMatch[1]);
    const proteinMatch =
      /(\d{2,3})\s*g(?:rams?)?\s*(?:of\s*)?protein\b/i.exec(lowered) ??
      /protein\s*(?:goal|target|limit)?\s*(?:to|at|is)?\s*(\d{2,3})/i.exec(lowered);
    if (proteinMatch) updates.protein_g = Number(proteinMatch[1]);
    const waterLitreMatch = /(\d+(?:\.\d+)?)\s*(?:l|litres?|liters?)\b/i.exec(lowered);
    const waterMlMatch = /(\d{3,4})\s*ml\b/i.exec(lowered);
    if (waterLitreMatch) updates.water_ml = Math.round(Number(waterLitreMatch[1]) * 1000);
    else if (waterMlMatch) updates.water_ml = Number(waterMlMatch[1]);
    const goalModeMatch = /\b(cut|cutting|maintain|maintenance|bulk|bulking|gain)\b/i.exec(
      lowered,
    );
    if (goalModeMatch) {
      updates.goal_mode = /cut/i.test(goalModeMatch[1])
        ? 'cut'
        : /bulk|gain/i.test(goalModeMatch[1])
          ? 'bulk'
          : 'maintain';
    }
    if (Object.keys(updates).length > 0) {
      if (typeof updates.calories_kcal === 'number' && updates.calories_kcal < COACH_MIN_CALORIE_GOAL) {
        return "I can't set a daily calorie goal below 1,200 kcal — that's too low to be safe. Try a target of at least 1,200 kcal.";
      }
      const result = await runTool('update_goals', updates);
      if (!result.ok) {
        return "I couldn't update your goals right now — try again from Settings or Today.";
      }
      const parts: string[] = [];
      if (updates.calories_kcal) parts.push(`${updates.calories_kcal} kcal`);
      if (updates.protein_g) parts.push(`${updates.protein_g}g protein`);
      if (updates.water_ml) parts.push(`${updates.water_ml} ml water`);
      if (updates.goal_mode) parts.push(`${updates.goal_mode} mode`);
      return `Updated your daily goal to ${parts.join(', ')}. I'll coach you toward that.`;
    }
    return 'Tell me the number you want, for example "set my goal to 1800 calories and 140g protein".';
  }

  // Log a meal / drink.
  const logMealMatch =
    /^(?:please\s+|hey\s+|kaki[,\s]+)*(?:log|logged|record|track|add)\s+(.+)$/i.exec(trimmed) ??
    /^(?:i\s+|just\s+)?(?:ate|had|drank|finished)\s+(.+)$/i.exec(trimmed);
  if (logMealMatch) {
    let description = stripTrailingPunct(logMealMatch[1])
      .replace(/^(?:a|an|some|my)\s+/i, '')
      .trim();
    if (!description) {
      return "What did you eat? Tell me e.g. 'log roasted chicken rice and kopi o kosong'.";
    }

    // Strip leading meal-slot words from the description and use them as slot.
    let explicitMealType: MealType | undefined;
    for (const slot of VALID_MEAL_TYPES) {
      const slotPattern = new RegExp(`\\b(for\\s+)?${slot}\\b`, 'i');
      if (slotPattern.test(description)) {
        explicitMealType = slot;
        description = description.replace(slotPattern, ' ').replace(/\s+/g, ' ').trim();
        break;
      }
    }
    if (!description) {
      return "Tell me what you ate — for example 'log chicken rice for lunch'.";
    }

    // Optional expense: pull "$5.50", "S$5.50", "SGD 6" or "5 dollars" out
    // of the description so it doesn't pollute the food search query.
    let costSgd: number | undefined;
    const priceMatch =
      /(?:\bsgd\s*|\bs\$|\$)\s*(\d+(?:\.\d{1,2})?)\b|\b(\d+(?:\.\d{1,2})?)\s*(?:dollars?|bucks?|sgd)\b/i.exec(
        description,
      );
    if (priceMatch) {
      const parsedCost = Number(priceMatch[1] ?? priceMatch[2]);
      if (Number.isFinite(parsedCost) && parsedCost >= 0 && parsedCost < 10000) {
        costSgd = Math.round(parsedCost * 100) / 100;
      }
      description = description
        .replace(priceMatch[0], ' ')
        .replace(/(?:^|\s)(?:for|at|costs?|costed|is)\s*$/i, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }
    if (!description) {
      return "Tell me what you ate — for example 'log chicken rice for $5.50'.";
    }

    const components = splitSingaporeMealText(description);
    const searchFn =
      ctx.deps.searchSgFoodDb ?? ((query: string, limit?: number) => bundledSearchSgFoodDb(query, limit ?? 5));
    const foods: Array<Record<string, unknown>> = [];
    for (let i = 0; i < components.length; i += 1) {
      const component = components[i];
      let matches: SgFoodItem[] = [];
      try {
        const rawMatches = await searchFn(component.query, 5);
        if (Array.isArray(rawMatches)) {
          matches = rawMatches.filter(
            (item): item is SgFoodItem => isRecord(item) && typeof item.name === 'string',
          );
        }
      } catch {
        matches = [];
      }
      const food = matches[0];
      if (!food && ctx.deps.lookupChainMenu) {
        try {
          const chainMatches = await ctx.deps.lookupChainMenu('', component.query);
          if (Array.isArray(chainMatches) && isRecord(chainMatches[0]) && typeof chainMatches[0].name === 'string') {
            matches = chainMatches.filter(
              (item): item is SgFoodItem => isRecord(item) && typeof item.name === 'string',
            );
          }
        } catch {
          // Ignore optional chain lookup failure.
        }
      }
      const best = food ?? matches[0];
      const quantity = Math.max(0.25, component.quantity || 1);
      const sizeMultiplier = component.sizeWord === 'large' ? 1.3 : component.sizeWord === 'small' ? 0.75 : 1;
      const multiplier = quantity * sizeMultiplier;
      const servingGrams = best?.servingGrams && best.servingGrams > 0 ? best.servingGrams : 300;
      const baseCalories = best && best.calories >= 0 ? best.calories : 250;
      const baseProtein = best?.proteinG ?? 10;
      const baseCarbs = best?.carbsG ?? 30;
      const baseFat = best?.fatG ?? 10;
      foods.push({
        id: `coach_item_${i + 1}_${best?.id ?? 'estimate'}`,
        name: best?.name ?? capitalize(component.raw || component.query),
        ...(best?.id ? { matchedFoodId: best.id } : {}),
        portionLabel: best
          ? `${formatNumber(multiplier)} × ${best.servingDesc || '1 serving'}`
          : `${formatNumber(multiplier)} × estimated serving`,
        portionMultiplier: Math.round(multiplier * 100) / 100,
        grams: Math.round(servingGrams * multiplier),
        calories: Math.round(baseCalories * multiplier),
        proteinG: round1(baseProtein * multiplier),
        carbsG: round1(baseCarbs * multiplier),
        fatG: round1(baseFat * multiplier),
        source: best?.source ?? 'ai_estimate',
        uncertaintyPct: best ? 8 : 25,
      });
    }

    if (foods.length === 0) {
      return "I couldn't parse that meal — try something like 'log roasted chicken rice' or 'log 2 kopi o kosong'.";
    }
    const totalCalories = Math.round(
      foods.reduce((sum, item) => sum + (Number(item.calories) || 0), 0),
    );
    const totalProtein = round1(
      foods.reduce((sum, item) => sum + (Number(item.proteinG) || 0), 0),
    );
    const totalCarbs = round1(
      foods.reduce((sum, item) => sum + (Number(item.carbsG) || 0), 0),
    );
    const totalFat = round1(foods.reduce((sum, item) => sum + (Number(item.fatG) || 0), 0));
    const mealType: MealType =
      explicitMealType ?? inferSgtMealType(now) ?? formatSgtClock(now).mealType;
    const title = capitalize(description).slice(0, 80);
    const result = await runTool('log_meal', {
      title,
      meal_type: mealType,
      date_key: dateKey,
      ...(costSgd !== undefined ? { cost_sgd: costSgd } : {}),
      items: foods,
    });
    if (!result.ok) {
      const message =
        result.error && /not configured/i.test(result.error)
          ? 'Logging into your diary is not connected yet in this mode — open the app to save it.'
          : "I couldn't save that meal right now — try again in a moment.";
      return message;
    }
    const names = foods.map((item) => String(item.name)).join(' + ');
    const costNote = costSgd !== undefined ? ` · S$${costSgd.toFixed(2)}` : '';
    return `Logged ${names} (${mealType}) — ${formatMacros(
      totalCalories,
      totalProtein,
      totalCarbs,
      totalFat,
    )}${costNote}. Tap Today to see your updated remaining budget — or ask "how am I doing?" for a check-in.`;
  }

  // Food suggestions / generic coaching.
  if (/\b(what should i eat|what to eat|meal idea|suggest|snack idea|healthy option)\b/i.test(lowered)) {
    const allergies = ctx.memory.facts.filter((fact) => fact.category === 'allergy');
    const allergyNote =
      allergies.length > 0
        ? ` I'll keep your allergies in mind (${allergies.map((fact) => fact.content).join('; ')}).`
        : '';
    return `Try cai fan with 1 carb + 2 veg + steamed egg, tofu or fish, or sliced fish soup without fried toppings (~450-550 kcal, solid protein).${allergyNote} Tell me "log ..." once you've eaten and I'll track it.`;
  }

  if (/^(hi|hello|hey|yo|good (morning|afternoon|evening)|help|what can you do)\b/i.test(lowered)) {
    return "Hey! I'm Kaki, your Otterly Fit coach. Try 'log chicken rice', 'how am I doing?', 'drank 2 glasses of water', 'set my goal to 1800 calories', or 'remember I'm vegetarian'.";
  }

  // Light fallback so every message gets a helpful answer even offline.
  const savedFacts = ctx.memory.facts.slice(-3).map((fact) => fact.content);
  const memoryHint =
    savedFacts.length > 0 ? ` I still remember: ${savedFacts.join('; ')}.` : '';
  return `I can help you log meals, check today's calories, track water and workouts, update goals, and remember preferences — even offline. Try "log roasted chicken rice" or "how am I doing?".${memoryHint}`;
}

/* -------------------------------------------------------------------------- */
/* Provider mode runners                                                      */
/* -------------------------------------------------------------------------- */

interface CoachTraceStats {
  roundTrips: number;
  httpStatus?: number;
  model: string;
}

interface ModeRunContext {
  params: SendCoachMessageParams;
  text: string;
  audioBase64?: string;
  audioMimeType?: string;
  images: CoachImageInput[];
  isVoice: boolean;
  now: Date;
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userContent: unknown;
  toolCtx: CoachToolContext;
  toolActions: CoachToolAction[];
  maxToolRounds: number;
  temperature: number;
  maxOutputTokens?: number;
  deps: CoachToolDependencies;
  resolveFetch: () => CoachFetchLike;
  trace: CoachTraceStats;
}

async function runCloudProxyMode(ctx: ModeRunContext): Promise<{ reply: string; providerUsed: string }> {
  const { params } = ctx;
  const fetchFn = ctx.resolveFetch();
  let token = params.cloudToken?.trim() || params.cloudSessionToken?.trim() || '';
  if (!token) token = (await getCloudSessionToken()) ?? '';
  if (!token) {
    // Auto-create only when the caller supplied an injectable fetch or
    // explicitly opted in — avoids surprise network calls during offline use.
    const canAutoCreate =
      params.autoCreateSession === true ||
      (params.autoCreateSession !== false && Boolean(params.fetchImpl));
    if (!canAutoCreate) {
      throw new CoachUpstreamError('Cloud session unavailable.', { reason: 'no_session' });
    }
    const session = await ensureCloudSession(params.siteUrl, {
      fetchImpl: fetchFn,
      timeoutMs: params.timeoutMs,
    });
    token = session?.token ?? '';
    if (token && (params.syncToMcp || params.syncToCloud) && !ctx.toolCtx.cloudSync) {
      ctx.toolCtx.cloudSync = {
        siteUrl: resolveSiteUrl(params.siteUrl),
        token,
        fetchImpl: params.fetchImpl,
        timeoutMs: params.timeoutMs,
      };
    }
  }
  if (!token) {
    throw new CoachUpstreamError('Cloud session unavailable.', { reason: 'no_session' });
  }

  const base = resolveSiteUrl(params.siteUrl);
  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: ctx.systemPrompt },
    ...ctx.history.map((message) => ({ role: message.role, content: message.content })),
    { role: 'user', content: ctx.userContent },
  ];

  const result = await runOpenAiStyleConversation({
    messages,
    maxToolRounds: ctx.maxToolRounds,
    toolCtx: ctx.toolCtx,
    toolActions: ctx.toolActions,
    send: async (outgoingMessages, allowTools) => {
      const body: Record<string, unknown> = {
        messages: outgoingMessages,
        stream: false,
        temperature: ctx.temperature,
        max_tokens: ctx.maxOutputTokens ?? 1024,
        ...(allowTools
          ? { tools: COACH_TOOL_DEFINITIONS, tool_choice: 'auto' }
          : {}),
      };
      ctx.trace.roundTrips += 1;
      ctx.trace.model = 'cloud-proxy';
      const response = await fetchWithTimeout(
        fetchFn,
        `${base}/ai/chat`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        },
        params.timeoutMs ?? 25000,
      );
      ctx.trace.httpStatus = response.status;
      if (!response.ok) {
        let rawText = '';
        try {
          rawText = await response.text();
        } catch {
          rawText = '';
        }
        const parsed = parseErrorPayload(rawText);
        throw new CoachUpstreamError(parsed.message ?? `Cloud coach error ${response.status}`, {
          status: response.status,
          reason: parsed.reason,
        });
      }
      const payload: unknown = await response.json();
      return extractOpenAiAssistant(payload);
    },
  });
  if (!result.reply) {
    throw new CoachUpstreamError('Cloud coach returned an empty reply.', { reason: 'empty_reply' });
  }
  return { reply: result.reply, providerUsed: 'cloud_proxy' };
}

async function runGeminiByokMode(ctx: ModeRunContext): Promise<{ reply: string; providerUsed: string }> {
  const { params } = ctx;
  const fetchFn = ctx.resolveFetch();
  const apiKey =
    params.geminiApiKey?.trim() ||
    params.geminiKey?.trim() ||
    (await getGeminiApiKey()) ||
    '';
  if (!apiKey) {
    throw new CoachUpstreamError('Gemini API key is missing.', { reason: 'missing_api_key' });
  }
  const models = buildGeminiModelChain(params.geminiModel);
  const baseUrl = (params.geminiBaseUrl?.trim() || 'https://generativelanguage.googleapis.com/v1beta').replace(
    /\/+$/,
    '',
  );

  const contents: Array<Record<string, unknown>> = ctx.history.map((message) => ({
    role: message.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: message.content }],
  }));
  const userParts: Array<Record<string, unknown>> = [];
  if (ctx.text) {
    userParts.push({ text: ctx.text });
  } else if (ctx.images.length > 0) {
    userParts.push({ text: COACH_DEFAULT_PHOTO_PROMPT });
  }
  if (ctx.audioBase64) {
    userParts.push({
      inlineData: {
        mimeType: ctx.audioMimeType || 'audio/mp4',
        data: ctx.audioBase64,
      },
    });
  }
  for (const image of ctx.images) {
    userParts.push({
      inlineData: {
        mimeType: image.mimeType,
        data: image.data,
      },
    });
  }
  if (userParts.length === 0) userParts.push({ text: 'Hello' });
  contents.push({ role: 'user', parts: userParts });

  let modelIndex = 0;
  let currentModel = models[0];
  let toolRoundsUsed = 0;

  for (let step = 0; step <= ctx.maxToolRounds; step += 1) {
    const allowTools = toolRoundsUsed < ctx.maxToolRounds;
    const requestBody: Record<string, unknown> = {
      systemInstruction: {
        role: 'system',
        parts: [{ text: ctx.systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: ctx.temperature,
        maxOutputTokens: ctx.maxOutputTokens ?? 1024,
      },
      ...(allowTools
        ? {
            tools: getCoachGeminiTools(),
            toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
          }
        : {}),
    };

    let payload: unknown;
    while (true) {
      const url = `${baseUrl}/models/${encodeURIComponent(currentModel)}:generateContent`;
      let response: Response;
      ctx.trace.roundTrips += 1;
      ctx.trace.model = currentModel;
      try {
        response = await fetchWithTimeout(
          fetchFn,
          url,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify(requestBody),
          },
          params.timeoutMs ?? 20000,
        );
      } catch (error) {
        if (modelIndex + 1 < models.length) {
          modelIndex += 1;
          currentModel = models[modelIndex];
          ctx.trace.model = currentModel;
          stripGeminiThoughtParts(contents);
          params.onStatus?.('Switching to backup AI model...');
          continue;
        }
        throw new CoachUpstreamError(
          isTimeoutOrNetworkError(error)
            ? 'Gemini request timed out or could not connect.'
            : 'Gemini request failed.',
          { reason: 'network_error', model: currentModel },
        );
      }
      ctx.trace.httpStatus = response.status;
      if (!response.ok) {
        let rawText = '';
        try {
          rawText = await response.text();
        } catch {
          rawText = '';
        }
        const retryable = isRetryableCoachProviderError(response.status, rawText);
        if (retryable && modelIndex + 1 < models.length) {
          modelIndex += 1;
          currentModel = models[modelIndex];
          ctx.trace.model = currentModel;
          stripGeminiThoughtParts(contents);
          params.onStatus?.('Switching to backup AI model...');
          continue;
        }
        const parsed = parseErrorPayload(rawText);
        throw new CoachUpstreamError(parsed.message ?? `Gemini error ${response.status}`, {
          status: response.status,
          reason: parsed.reason ?? 'gemini_error',
          model: currentModel,
        });
      }
      payload = await response.json();
      if (isRetryableCoachPayloadError(payload) && modelIndex + 1 < models.length) {
        modelIndex += 1;
        currentModel = models[modelIndex];
        ctx.trace.model = currentModel;
        stripGeminiThoughtParts(contents);
        params.onStatus?.('Switching to backup AI model...');
        continue;
      }
      break;
    }

    const parts = buildGeminiPartsFromPayload(payload);
    if (parts.length === 0) {
      throw new CoachUpstreamError('Gemini returned no candidates.', {
        reason: 'empty_reply',
        model: currentModel,
      });
    }
    const text = getGeminiPartText(parts);
    const functionCalls = parts
      .map((part) => part.functionCall)
      .filter(isRecord)
      .map((call) => ({
        name: typeof call.name === 'string' ? call.name : '',
        args: isRecord(call.args) ? call.args : parseArgsInput(call.args),
      }))
      .filter((call) => Boolean(call.name));

    if (functionCalls.length > 0 && allowTools) {
      toolRoundsUsed += 1;
      contents.push({ role: 'model', parts });
      const responseParts: Array<Record<string, unknown>> = [];
      for (const call of functionCalls) {
        const result = await executeCoachTool(call.name, call.args, ctx.toolCtx);
        ctx.toolActions.push({ tool: call.name, summary: result.summary, ok: result.ok });
        responseParts.push({
          functionResponse: {
            name: call.name,
            response: buildGeminiToolResponseObject(result),
          },
        });
      }
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    if (text) {
      return { reply: text, providerUsed: 'gemini_byok' };
    }
    throw new CoachUpstreamError('Gemini returned an empty reply.', {
      reason: 'empty_reply',
      model: currentModel,
    });
  }

  throw new CoachUpstreamError('Gemini did not finish the reply.', { reason: 'empty_reply' });
}

/** Same words as the server uses for its own AI. */
const WORDS_ONLY = 'No tools can run on this turn. Reply to the person in plain words now, using what you already have.';

async function runOwnPlanMode(ctx: ModeRunContext): Promise<{ reply: string; providerUsed: string }> {
  const fetchFn = ctx.resolveFetch();
  const hasPhotos = ctx.images.length > 0;
  let plans = ctx.params.aiPlans ?? [];
  const result = await runOpenAiStyleConversation({
    messages: [
      { role: 'system', content: ctx.systemPrompt },
      ...ctx.history.map((message) => ({ role: message.role, content: message.content })),
      { role: 'user', content: ctx.userContent },
    ],
    maxToolRounds: ctx.maxToolRounds,
    toolCtx: ctx.toolCtx,
    toolActions: ctx.toolActions,
    send: async (messages, allowTools) => {
      try {
        const response = await requestOnPlan({
          plans,
          hasPhotos,
          body: {
            messages: allowTools ? messages : [{ role: 'system', content: `${ctx.systemPrompt}\n\n${WORDS_ONLY}` }, ...messages.slice(1)],
            stream: false,
            temperature: ctx.temperature,
            max_tokens: ctx.maxOutputTokens ?? 1024,
            // Always listed: without them, a model that has just used tools writes another call as text, which is then hidden.
            tools: COACH_TOOL_DEFINITIONS,
            tool_choice: allowTools ? 'auto' : 'none',
          },
          fetchFn,
          timeoutMs: ctx.params.timeoutMs ?? 30_000,
          onSwitch: ctx.params.onStatus,
        });
        ctx.trace.roundTrips += response.attempts;
        ctx.trace.model = `${response.plan}:${response.model}`;
        ctx.trace.httpStatus = 200;
        // Stay on the plan that answered for the rest of this conversation turn.
        plans = [...plans].sort((a, b) => Number(b.id === response.plan) - Number(a.id === response.plan));
        return extractOpenAiAssistant(response.payload);
      } catch (error) {
        if (!(error instanceof AiPlanError)) throw error;
        ctx.trace.httpStatus = error.status;
        throw new CoachUpstreamError(error.message, { status: error.status, reason: `plan_${error.problem}` });
      }
    },
  });
  if (!result.reply) throw new CoachUpstreamError('Your AI plan returned an empty reply.', { reason: 'plan_busy' });
  return { reply: result.reply, providerUsed: 'own_plan' };
}

async function runOpenRouterByokMode(ctx: ModeRunContext): Promise<{ reply: string; providerUsed: string }> {
  const { params } = ctx;
  const fetchFn = ctx.resolveFetch();
  const apiKey =
    params.openRouterByokKey?.trim() ||
    params.openRouterApiKey?.trim() ||
    params.openrouterApiKey?.trim() ||
    (await getOpenRouterApiKey()) ||
    '';
  if (!apiKey) {
    throw new CoachUpstreamError('OpenRouter API key is missing.', { reason: 'missing_api_key' });
  }

  let cap: number | undefined;
  let used = 0;
  let usedStoredQuota = false;
  if (
    typeof params.openRouterMonthlyCap === 'number' ||
    typeof params.openRouterScansUsed === 'number'
  ) {
    cap = params.openRouterMonthlyCap;
    used = Math.max(0, params.openRouterScansUsed ?? 0);
  } else {
    const quota = await getOpenRouterQuotaStatus();
    cap = quota.cap;
    used = quota.used;
    usedStoredQuota = true;
  }
  if (typeof cap === 'number' && Number.isFinite(cap) && used >= cap) {
    throw new CoachUpstreamError('OpenRouter monthly BYOK scan cap reached.', {
      reason: 'byok_monthly_cap_reached',
      status: 429,
    });
  }

  const explicitModel =
    params.openRouterModel?.trim() || params.openrouterModel?.trim() || '';
  const hasImages = ctx.images.length > 0;
  const model = explicitModel || COACH_DEFAULT_OPENROUTER_MODEL;
  const modelChain = hasImages
    ? dedupeCoachModels(
        explicitModel
          ? [explicitModel, ...COACH_VISION_FALLBACK_MODELS]
          : [...COACH_VISION_FALLBACK_MODELS],
      )
    : [model];
  let openRouterModelIndex = 0;
  let activeOpenRouterModel = modelChain[0] ?? model;
  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: ctx.systemPrompt },
    ...ctx.history.map((message) => ({ role: message.role, content: message.content })),
    { role: 'user', content: ctx.userContent },
  ];

  const result = await runOpenAiStyleConversation({
    messages,
    maxToolRounds: ctx.maxToolRounds,
    toolCtx: ctx.toolCtx,
    toolActions: ctx.toolActions,
    send: async (outgoingMessages, allowTools) => {
      while (true) {
        let response: Response;
        ctx.trace.roundTrips += 1;
        ctx.trace.model = activeOpenRouterModel;
        try {
          response = await fetchWithTimeout(
            fetchFn,
            'https://openrouter.ai/api/v1/chat/completions',
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                Authorization: `Bearer ${apiKey}`,
                'HTTP-Referer': 'https://otterlyfit.emmanbuilds.com',
                'X-Title': 'Otterly Fit Coach',
              },
              body: JSON.stringify({
                model: activeOpenRouterModel,
                messages: outgoingMessages,
                stream: false,
                temperature: ctx.temperature,
                max_tokens: ctx.maxOutputTokens ?? 1024,
                ...(allowTools
                  ? { tools: COACH_TOOL_DEFINITIONS, tool_choice: 'auto' }
                  : {}),
              }),
            },
            params.timeoutMs ?? 25000,
          );
        } catch (error) {
          if (openRouterModelIndex + 1 < modelChain.length) {
            openRouterModelIndex += 1;
            activeOpenRouterModel = modelChain[openRouterModelIndex];
            ctx.trace.model = activeOpenRouterModel;
            params.onStatus?.('Switching to backup AI model...');
            continue;
          }
          throw new CoachUpstreamError(
            isTimeoutOrNetworkError(error)
              ? 'OpenRouter request timed out or could not connect.'
              : 'OpenRouter request failed.',
            { reason: 'network_error' },
          );
        }
        ctx.trace.httpStatus = response.status;
        if (!response.ok) {
          let rawText = '';
          try {
            rawText = await response.text();
          } catch {
            rawText = '';
          }
          const parsed = parseErrorPayload(rawText);
          const retryable =
            isRetryableCoachProviderError(response.status, rawText) ||
            isRetryableCoachProviderError(undefined, rawText);
          if (retryable && openRouterModelIndex + 1 < modelChain.length) {
            openRouterModelIndex += 1;
            activeOpenRouterModel = modelChain[openRouterModelIndex];
            params.onStatus?.('Switching to backup AI model...');
            continue;
          }
          throw new CoachUpstreamError(parsed.message ?? `OpenRouter error ${response.status}`, {
            status: response.status,
            reason: parsed.reason ?? 'openrouter_error',
          });
        }
        const payload: unknown = await response.json();
        if (isRetryableCoachPayloadError(payload) && openRouterModelIndex + 1 < modelChain.length) {
          openRouterModelIndex += 1;
          activeOpenRouterModel = modelChain[openRouterModelIndex];
          params.onStatus?.('Switching to backup AI model...');
          continue;
        }
        return extractOpenAiAssistant(payload);
      }
    },
  });
  if (!result.reply) {
    throw new CoachUpstreamError('OpenRouter returned an empty reply.', {
      reason: 'empty_reply',
    });
  }

  try {
    if (params.onOpenRouterByokScan) {
      await params.onOpenRouterByokScan();
    } else if (usedStoredQuota) {
      await incrementOpenRouterByokScan();
    }
  } catch {
    // Quota counter persistence must never fail a reply.
  }
  return { reply: result.reply, providerUsed: 'openrouter_byok' };
}

/* -------------------------------------------------------------------------- */
/* Error -> spend warning mapping                                             */
/* -------------------------------------------------------------------------- */

function summarizeExecutedMutations(actions: CoachToolAction[]): string {
  const completed = actions.filter(
    (action) => action.ok && MUTATING_COACH_TOOLS.has(action.tool),
  );
  if (completed.length === 0) return '';
  const lines = completed
    .map((action) => action.summary.replace(/[.\s]+$/, ''))
    .filter(Boolean);
  if (lines.length === 0) return '';
  return `Done — ${lines.join('. ')}. I saved those changes for you; the connection hiccuped before I could write a longer reply, but nothing was lost.`;
}

function spendWarningForError(error: unknown): string | undefined {
  if (!(error instanceof CoachUpstreamError)) return undefined;
  if (error.reason?.startsWith('plan_')) return `${error.message} I answered offline for now.`;
  switch (error.reason) {
    case 'trial_expired':
      return 'Your free trial has ended, so I answered offline.';
    case 'spend_cap_reached':
      return "You've reached the AI spend cap — I answered offline instead.";
    case 'daily_photo_limit':
      return 'That’s all your photo scans for today. More tomorrow. You can still tell me what you ate and I’ll log it.';
    case 'daily_limit':
      return 'You’ve hit today’s limit for Kaki’s AI. It resets within a day. I can still log food and answer simple questions.';
    case 'busy_today':
      return 'Kaki’s AI has hit today’s limit for everyone. It resets within a day. I can still log food and answer simple questions.';
    case 'rate_limited':
      return "You're sending messages a bit fast — I answered offline while the AI cools down.";
    case 'onboarding_limit_reached':
      return 'Onboarding plan limit reached — using offline help.';
    case 'byok_monthly_cap_reached':
      return 'OpenRouter monthly BYOK scan cap reached — I answered offline instead.';
    case 'no_session':
      return 'Cloud session is unavailable right now — I answered offline.';
    default:
      if (error.status === 429) return 'AI quota or rate limit hit — I answered offline instead.';
      return undefined;
  }
}

/* -------------------------------------------------------------------------- */
/* Main entry point                                                           */
/* -------------------------------------------------------------------------- */

function resolveDeps(params: SendCoachMessageParams): CoachToolDependencies {
  const provided = params.toolDeps ?? params.deps ?? params.tools ?? {};
  return {
    searchSgFoodDb: provided.searchSgFoodDb ?? params.searchSgFoodDb ?? params.onSearchFood,
    lookupChainMenu:
      provided.lookupChainMenu ?? params.lookupChainMenu,
    logMeal: provided.logMeal ?? params.logMeal ?? params.onLogMeal,
    getDailySummary:
      provided.getDailySummary ?? params.getDailySummary ?? params.onGetDailySummary,
    logHabit: provided.logHabit ?? params.logHabit ?? params.onLogHabit,
    logWorkout: provided.logWorkout ?? params.logWorkout ?? params.onLogWorkout,
    updateMeal: provided.updateMeal,
    deleteMeal: provided.deleteMeal,
    deleteWorkout: provided.deleteWorkout,
    updateGoals: provided.updateGoals ?? params.updateGoals ?? params.onUpdateGoals,
    saveMemory: provided.saveMemory ?? params.saveMemory ?? params.onSaveMemory,
    forgetMemory: provided.forgetMemory ?? params.forgetMemory ?? params.onForgetMemory,
  };
}

function cloneMemory(state: CoachMemoryState): CoachMemoryState {
  return normalizeCoachMemoryState({
    facts: state.facts,
    rollingSummary: state.rollingSummary,
    messages: state.messages,
    previous: state.previous,
    turns: state.turns,
  });
}

export async function sendCoachMessage(
  params: SendCoachMessageParams,
): Promise<SendCoachMessageResult> {
  const traceStartedAt = Date.now();
  const now = parseNow(params.now);
  const text = (
    params.text ??
    params.message ??
    params.userMessage ??
    params.userText ??
    params.prompt ??
    params.input ??
    ''
  ).trim();
  const audioRaw = params.audioBase64?.trim() ?? '';
  const strippedAudio = audioRaw ? stripDataUrl(audioRaw) : null;
  const audioBase64 = strippedAudio?.data || undefined;
  const audioMimeType = params.audioMimeType?.trim() || strippedAudio?.mimeType;
  const isVoice = Boolean(params.isVoice || audioBase64);
  const images: CoachImageInput[] = [];
  if (Array.isArray(params.imagesBase64)) {
    for (const entry of params.imagesBase64.slice(0, 4)) {
      if (!entry || typeof entry.base64 !== 'string' || !entry.base64.trim()) continue;
      const stripped = stripDataUrl(entry.base64);
      if (!stripped.data) continue;
      const mimeType = entry.mimeType?.trim() || stripped.mimeType || 'image/jpeg';
      images.push({
        data: stripped.data,
        mimeType,
        dataUrl: `data:${mimeType};base64,${stripped.data}`,
      });
    }
  }
  const hasImages = images.length > 0;
  const deps = resolveDeps(params);
  const maxToolRounds = clamp(
    Math.floor(params.maxToolRounds ?? COACH_DEFAULT_MAX_TOOL_ROUNDS),
    0,
    COACH_DEFAULT_MAX_TOOL_ROUNDS,
  );
  const temperature = clamp(
    typeof params.temperature === 'number' && Number.isFinite(params.temperature)
      ? params.temperature
      : COACH_DEFAULT_TEMPERATURE,
    0,
    2,
  );
  const maxOutputTokens =
    typeof params.maxOutputTokens === 'number' &&
    Number.isFinite(params.maxOutputTokens) &&
    params.maxOutputTokens > 0
      ? Math.floor(params.maxOutputTokens)
      : undefined;

  const memoryState = params.memory
    ? cloneMemory(params.memory)
    : await loadCoachMemory();
  // Vercel bars health information and saved notes can hold allergies or conditions.
  // Keep saved notes on the phone for Token Pass, Claude, OpenAI and any future plan.
  const keepNotesPrivate =
    params.mode === 'own_plan' && Boolean(params.aiPlans?.some((plan) => plan.id !== 'opencode_go'));
  const memoryPrompt = keepNotesPrivate
    ? 'Saved notes about this user are not available here. Before suggesting specific food, ask once about allergies or foods they avoid, unless they already said.'
    : buildCoachMemoryPrompt(memoryState);
  const systemPrompt = buildCoachSystemPrompt(
    [memoryPrompt, params.systemPromptExtra?.trim()].filter(Boolean).join('\n\n'),
    now,
  );

  const userDisplayText = text || (isVoice ? '[Voice note]' : hasImages ? '[Meal photo]' : '');
  let history = memoryState.messages.slice(-10).map((message) => ({
    role: message.role,
    content: message.content,
  }));
  let existingUserMessage = false;
  if (
    userDisplayText &&
    history.length > 0 &&
    history[history.length - 1].role === 'user' &&
    history[history.length - 1].content.trim() === userDisplayText
  ) {
    history = history.slice(0, -1);
    existingUserMessage = true;
  }

  const toolActions: CoachToolAction[] = [];
  const syncRequested = params.syncToMcp === true || params.syncToCloud === true;
  const storedCloudToken =
    params.cloudToken?.trim() ||
    params.cloudSessionToken?.trim() ||
    (syncRequested ? await getCloudSessionToken() : null) ||
    '';
  const cloudSync: CoachCloudSyncConfig | null = syncRequested
    ? storedCloudToken
      ? {
          siteUrl: resolveSiteUrl(params.siteUrl),
          token: storedCloudToken,
          fetchImpl: params.fetchImpl,
          timeoutMs: params.timeoutMs,
        }
      : null
    : null;

  const lastHistory = history[history.length - 1];
  const previousCoachMessage =
    lastHistory?.role === 'assistant' ? lastHistory.content : undefined;

  const toolCtx: CoachToolContext = {
    memory: memoryState,
    deps,
    now,
    cloudSync,
    questionOnly: !audioBase64 && isQuestionOnly(text),
    userText: text,
    previousCoachMessage,
    hasVoiceAudio: Boolean(audioBase64),
    hasImages,
  };

  const mode: CoachMode =
    params.mode && params.mode !== 'auto' ? params.mode : 'cloud_proxy';

  const traceStats: CoachTraceStats = {
    roundTrips: 0,
    model:
      mode === 'gemini_byok'
        ? params.geminiModel?.trim() || COACH_GEMINI_FALLBACK_MODELS[0]
        : mode === 'openrouter_byok'
          ? params.openRouterModel?.trim() ||
            params.openrouterModel?.trim() ||
            COACH_DEFAULT_OPENROUTER_MODEL
          : mode === 'cloud_proxy'
            ? 'cloud-proxy'
            : 'local-fallback',
  };
  let traceStatus: 'ok' | 'fallback' | 'error' = 'ok';
  let traceErrorCode: string | undefined;
  let traceErrorMessage: string | undefined;
  let traceHttpStatus: number | undefined;
  let traceNote: string | undefined;

  const photoPromptText = text || COACH_DEFAULT_PHOTO_PROMPT;
  let userContent: unknown;
  if (audioBase64 || hasImages) {
    const parts: Array<Record<string, unknown>> = [
      {
        type: 'text',
        text: audioBase64
          ? text ||
            (hasImages
              ? COACH_DEFAULT_PHOTO_PROMPT
              : 'Listen to this voice note from the user and respond helpfully using tools if they mentioned eating, drinking, training, or something to remember.')
          : photoPromptText,
      },
    ];
    if (audioBase64) {
      parts.push({
        type: 'input_audio',
        input_audio: {
          data: audioBase64,
          format: mimeToAudioFormat(audioMimeType),
        },
      });
    }
    for (const image of images) {
      parts.push({
        type: 'image_url',
        image_url: { url: image.dataUrl },
      });
    }
    userContent = parts;
  } else {
    userContent = text || 'Hello';
  }

  const buildModeContext = (): ModeRunContext => ({
    params,
    text,
    audioBase64,
    audioMimeType,
    images,
    isVoice,
    now,
    systemPrompt,
    history,
    userContent,
    toolCtx,
    toolActions,
    maxToolRounds,
    temperature,
    maxOutputTokens,
    deps,
    trace: traceStats,
    resolveFetch: () => {
      const fetchFn = resolveFetch(params.fetchImpl);
      if (!fetchFn) {
        throw new CoachUpstreamError('No fetch implementation available.', {
          reason: 'no_fetch',
        });
      }
      return fetchFn;
    },
  });

  let reply = '';
  let providerUsed: string = mode;
  let spendWarning: string | undefined;
  let pendingGuess: SendCoachMessageResult['pendingGuess'];

  const runLocal = async (): Promise<void> => {
    reply = await runLocalCoachFallback(
      text,
      Boolean(audioBase64 && !text),
      toolCtx,
      toolActions,
      hasImages,
    );
    providerUsed = 'local_fallback';
  };

  const guarded = screenMessage(text);
  if (guarded) {
    reply = guarded.reply;
    providerUsed = 'guard';
    traceNote = `guard_${guarded.kind}`;
  } else if (mode === 'local_fallback') {
    await runLocal();
  } else {
    const runMode = async (context: ModeRunContext): Promise<{ reply: string; providerUsed: string }> => {
      if (mode === 'cloud_proxy') return runCloudProxyMode(context);
      if (mode === 'gemini_byok') return runGeminiByokMode(context);
      if (mode === 'own_plan') return runOwnPlanMode(context);
      return runOpenRouterByokMode(context);
    };
    try {
      const result = await runMode(buildModeContext());
      reply = result.reply;
      providerUsed = result.providerUsed;
      if (claimsUnmadeChange(reply, toolActions)) {
        // Never let Kaki say something was changed when it wasn't: ask it to really do it, once.
        traceNote = 'claimed_change_without_tool';
        const check =
          `${text}\n\n[App check: nothing in the diary has changed yet. If the user wants something changed or removed, ` +
          'call get_daily_summary for the id, then the right tool. If you cannot tell which entry they mean, ask. Never say it is done unless a tool succeeded.]';
        try {
          const retry = await runMode({ ...buildModeContext(), text: check, userContent: check });
          reply = retry.reply;
        } catch {
          reply = '';
        }
        if (!reply.trim() || claimsUnmadeChange(reply, toolActions)) {
          reply =
            'I haven’t changed anything yet. Tell me which entry you mean, or tap the meal on Today to edit or delete it.';
        }
      }
    } catch (error) {
      traceStatus = 'fallback';
      if (error instanceof CoachUpstreamError) {
        traceHttpStatus = error.status;
        traceErrorCode = error.reason;
        traceErrorMessage = error.message;
        if (error.model) traceStats.model = error.model;
      } else {
        traceErrorMessage = error instanceof Error ? error.message : String(error);
      }
      spendWarning = spendWarningForError(error);
      // If a mutating tool already succeeded mid-turn, never replay the turn
      // through local fallback (that would double-log meals/workouts/habits and
      // wipe the recorded actions). Summarize what was already saved instead.
      const alreadySavedSummary = summarizeExecutedMutations(toolActions);
      if (alreadySavedSummary) {
        reply = alreadySavedSummary;
        providerUsed = mode;
        traceNote = 'answered_with_saved_actions';
      } else {
        const localActions: CoachToolAction[] = [];
        const heldCtx: CoachToolContext = { ...toolCtx, held: [] };
        const localReply = await runLocalCoachFallback(
          text,
          Boolean(audioBase64 && !text),
          heldCtx,
          localActions,
          hasImages,
        );
        toolCtx.memory = heldCtx.memory;
        const guess = heldCtx.held?.[0];
        // A failed upstream attempt should not leave half-executed remote tool calls.
        toolActions.length = 0;
        toolActions.push(...localActions);
        reply = guess
          ? `The AI didn’t answer, so this is only my rough guess: ${describeGuess(guess.name, guess.args)}. Nothing is saved yet. Tap “Save this guess” if it looks right, or try again later.`
          : localReply;
        if (guess) {
          pendingGuess = {
            log: async () => {
              const result = await executeCoachTool(guess.name, guess.args, toolCtx);
              return {
                reply: result.ok ? `Saved my rough guess: ${describeGuess(guess.name, guess.args)}.` : 'I couldn’t save that. Please try again.',
                action: { tool: guess.name, summary: result.summary, ok: result.ok },
              };
            },
          };
        }
        providerUsed = 'local_fallback';
        // Offline guesses are rougher, so never pass one off as the AI's answer.
        spendWarning ??= 'The AI didn’t answer, so I answered offline.';
        traceNote = 'answered_offline_with_warning';
      }
    }
  }

  if (!reply.trim()) {
    reply = "I'm here — tell me what you ate or ask 'how am I doing?' and I'll help.";
  }

  // Build and persist the updated smart memory (compacted + limited).
  const createdAt = new Date().toISOString();
  const newMessages: CoachMessage[] = [];
  if (!existingUserMessage && userDisplayText) {
    newMessages.push({
      id: `msg_${Date.now().toString(36)}_u${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      content: userDisplayText,
      createdAt,
      ...(isVoice ? { isVoice: true } : {}),
    });
  }
  newMessages.push({
    id: `msg_${Date.now().toString(36)}_a${Math.random().toString(36).slice(2, 6)}`,
    role: 'assistant',
    content: reply,
    createdAt,
    ...(toolActions.length > 0 ? { toolActions } : {}),
  });

  let updatedMemory: CoachMemoryState = {
    ...toolCtx.memory,
    messages: [...toolCtx.memory.messages, ...newMessages],
    turns: (toolCtx.memory.turns ?? 0) + 1,
  };
  updatedMemory = compactConversationIfNeeded(updatedMemory);
  try {
    updatedMemory = await saveCoachMemoryState(updatedMemory);
  } catch {
    // In-memory state is still returned even if storage write fails.
  }

  const resolvedHttpStatus = traceHttpStatus ?? traceStats.httpStatus;
  recordAiTrace({
    operation: 'coach_chat',
    provider: providerUsed,
    model: traceStats.model || providerUsed,
    status: traceStatus,
    ...(resolvedHttpStatus !== undefined ? { httpStatus: resolvedHttpStatus } : {}),
    durationMs: Math.max(0, Date.now() - traceStartedAt),
    roundTrips: traceStats.roundTrips,
    imageCount: images.length,
    ...(traceErrorCode ? { errorCode: traceErrorCode } : {}),
    ...(traceErrorMessage ? { errorMessage: traceErrorMessage } : {}),
    ...(traceNote ? { note: traceNote } : {}),
  });

  return {
    reply,
    toolActions,
    updatedMemory,
    providerUsed,
    ...(spendWarning ? { spendWarning } : {}),
    ...(pendingGuess ? { pendingGuess } : {}),
  };
}
