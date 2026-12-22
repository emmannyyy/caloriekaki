/// <reference types="jest" />

/**
 * CalorieKaki v3.0 — Permanent 20-User-Story E2E Simulation Suite
 *
 * Every test tells the story of one realistic Singapore user and runs the real
 * app services together: biometrics, AI onboarding/analysis/coach loops (with
 * deterministic fake transports), SG food search, habits, workouts, IPPT,
 * physique vault privacy, adaptive TDEE, BYOK quotas and export round-trips.
 *
 * Run before every release:  npm test -- __tests__/userStoriesE2E.test.ts
 */

/* -------------------------------------------------------------------------- */
/* Native module mocks (in-memory Keychain, filesystem, Face ID, RN/SVG)      */
/* -------------------------------------------------------------------------- */

const mockKeychain = new Map<string, string>();
const mockFiles = new Set<string>();
const mockDirs = new Set<string>();
const mockAuthState = {
  hasHardware: true,
  enrolled: true,
  success: true,
  error: undefined as string | undefined,
};

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => mockKeychain.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    mockKeychain.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    mockKeychain.delete(key);
  },
}));

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///var/mobile/Containers/Data/Application/ABC/Documents/',
  getInfoAsync: async (uri: string) => ({
    exists: mockFiles.has(uri) || mockDirs.has(uri.replace(/\/+$/, '') + '/'),
  }),
  makeDirectoryAsync: async (uri: string) => {
    mockDirs.add(uri.replace(/\/+$/, '') + '/');
  },
  copyAsync: async ({ from, to }: { from: string; to: string }) => {
    if (!mockFiles.has(from)) throw new Error(`copy source missing: ${from}`);
    mockFiles.add(to);
  },
  deleteAsync: async (uri: string) => {
    mockFiles.delete(uri);
    if (uri.endsWith('/') || mockDirs.has(uri + '/')) {
      const dir = uri.replace(/\/+$/, '') + '/';
      mockDirs.delete(dir);
      for (const file of Array.from(mockFiles)) {
        if (file.startsWith(dir)) mockFiles.delete(file);
      }
    }
  },
}));

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => mockAuthState.hasHardware,
  isEnrolledAsync: async () => mockAuthState.enrolled,
  supportedAuthenticationTypesAsync: async () => [2],
  authenticateAsync: async () =>
    mockAuthState.success
      ? { success: true }
      : { success: false, error: mockAuthState.error ?? 'user_cancel' },
}));

jest.mock('react-native', () => {
  class AnimatedValue {
    private value: number;
    constructor(value: number) {
      this.value = value;
    }
    setValue(value: number): void {
      this.value = value;
    }
    interpolate(): AnimatedValue {
      return this;
    }
    addListener(): string {
      return 'listener';
    }
    removeListener(): void {}
  }
  const animation = (..._args: unknown[]) => ({
    start: () => undefined,
    stop: () => undefined,
  });
  return {
    Animated: {
      Value: AnimatedValue,
      timing: animation,
      sequence: animation,
      loop: animation,
      delay: animation,
    },
    Easing: {
      inOut: (fn: unknown) => fn,
      sin: 'sin',
      cubic: 'cubic',
      ease: 'ease',
    },
    Modal: 'Modal',
    Pressable: 'Pressable',
    ScrollView: 'ScrollView',
    Text: 'Text',
    View: 'View',
    StyleSheet: {
      create: <T>(styles: T): T => styles,
      absoluteFill: {},
      absoluteFillObject: {},
      hairlineWidth: 1,
      flatten: <T>(style: T): T => style,
    },
  };
});

jest.mock('react-native-svg', () => {
  const stub = (name: string) => {
    const Component = (_props: Record<string, unknown>) => null;
    Component.displayName = name;
    return Component;
  };
  return {
    __esModule: true,
    default: stub('Svg'),
    Circle: stub('Circle'),
    Ellipse: stub('Ellipse'),
    G: stub('G'),
    Line: stub('Line'),
    Path: stub('Path'),
    Rect: stub('Rect'),
    Polyline: stub('Polyline'),
  };
});

/* -------------------------------------------------------------------------- */
/* Imports                                                                     */
/* -------------------------------------------------------------------------- */

import {
  DEFAULT_GEMINI_LITE_MODEL,
  DEFAULT_GEMINI_MODEL,
  analyzeMealStream,
} from '../src/ai/analyzer';
import { LOCAL_HEURISTIC_MODEL } from '../src/ai/localHeuristic';
import {
  COACH_DEFAULT_OPENROUTER_MODEL,
  sendCoachMessage,
  type CoachLogMealInput,
} from '../src/ai/coachChat';
import type { ToolDependencies } from '../src/ai/tools';
import { formatSourceLabel } from '../src/ai/tools';
import {
  BFT_CLASSES,
  EXERCISES,
  HYROX_DIVISION_WEIGHTS,
  HYROX_STATIONS,
  REVEL_CLASSES,
  getExerciseById,
} from '../src/data/exercises';
import { InMemoryRepository, addDaysToDateKey } from '../src/db/repository';
import { DEFAULT_GOALS } from '../src/db/schema';
import { InMemoryWorkoutRepo } from '../src/db/workoutRepo';
import {
  AdaptiveTdeeEstimate,
  computeAdaptiveTdee,
  computeEmaTrend,
  deleteWeightLog,
  listWeightLogs,
  upsertWeightLog,
} from '../src/services/adaptiveTdee';
import {
  CALORIE_FLOOR_KCAL,
  calculateBiometricPlan,
  type BiometricPlanInput,
} from '../src/services/biometrics';
import {
  DEFAULT_CONVEX_SITE_URL,
  buildFallbackOnboardingPlan,
  generateAiOnboardingPlan,
  getCachedOnboardingPlan,
  type PersonalizedAiPlan,
} from '../src/services/cloudSession';
import {
  buildCoachMemoryPrompt,
  clearAllCoachMemory,
  loadCoachMemory,
  saveCoachFact,
} from '../src/services/coachMemory';
import {
  exportBundleToJson,
  exportMealsToCsv,
} from '../src/services/exportData';
import {
  getFrequentMeals,
  type FrequentMealSuggestion,
} from '../src/services/frequentMeals';
import {
  lookupChainMenu,
  searchSgFoodDb,
} from '../src/services/foodSearch';
import {
  calculateIpptScore,
  get2400mSplits,
} from '../src/services/ippt';
import {
  PHYSIQUE_VAULT_DIR_NAME,
  PHYSIQUE_VAULT_INDEX_KEY,
  PhysiqueLeakError,
  addPhysiqueEntry,
  assertNoPhysiqueLeak,
  deletePhysiqueEntry,
  getBeforeAfterPair,
  listPhysiqueEntries,
  listPhysiqueMonths,
  wipePhysiqueVault,
} from '../src/services/physiqueVault';
import {
  clearAllSecureKeys,
  getDeveloperModeEnabled,
  getOpenRouterApiKey,
  getOpenRouterByokAnalyzerFields,
  getOpenRouterMonthlyScanCap,
  getOpenRouterQuotaStatus,
  incrementOpenRouterByokScan,
  setCloudSessionToken,
  setDeveloperModeEnabled,
  setOpenRouterApiKey,
  setOpenRouterMonthlyScanCap,
} from '../src/services/secureKeys';
import {
  RACE_DISTANCES_KM,
  calculateEpley1RM,
  computeWorkoutVolumeKg,
  computeWorkoutXp,
  estimateWorkoutCalories,
  formatDuration,
  predictRaceTimeRiegel,
} from '../src/services/workoutEngine';
import {
  MASCOT_STAGES,
  getMascotEvolution,
} from '../src/components/KakiMascot';
import { getExerciseGuide } from '../src/components/ExerciseMotionGuide';
import type {
  ExportBundle,
  FoodSource,
  MealDraft,
  MealItem,
  MealLog,
  StreamEvent,
  UserBiometrics,
  WorkoutExerciseLog,
  WorkoutSession,
  WorkoutSet,
  WorkoutLogStub,
} from '../src/types';

/* -------------------------------------------------------------------------- */
/* Shared fixtures & helpers                                                   */
/* -------------------------------------------------------------------------- */

const SGT_NOW = '2026-12-21T12:30:00+08:00';
const SGT_NOW_DATE = new Date('2026-12-21T04:30:00.000Z');
const VAULT_DIR = 'file:///var/mobile/Containers/Data/Application/ABC/Documents/physique_vault/';

let tempPhotoCounter = 0;
function tempPhoto(ext: string = 'jpg'): string {
  tempPhotoCounter += 1;
  const uri = `file:///var/mobile/tmp/ImagePicker/photo-${tempPhotoCounter}.${ext}`;
  mockFiles.add(uri);
  return uri;
}

function jsonResponse(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function openAiCompletion(
  content: string | null,
  toolCalls?: Array<{ id?: string; name: string; arguments: Record<string, unknown> | string }>,
): Record<string, unknown> {
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion',
    created: 1766281800,
    model: 'deepseek-v4.1-flash',
    choices: [
      {
        index: 0,
        finish_reason: toolCalls && toolCalls.length > 0 ? 'tool_calls' : 'stop',
        message: {
          role: 'assistant',
          content,
          ...(toolCalls && toolCalls.length > 0
            ? {
                tool_calls: toolCalls.map((call, index) => ({
                  id: call.id ?? `call_${index}`,
                  type: 'function',
                  function: {
                    name: call.name,
                    arguments:
                      typeof call.arguments === 'string'
                        ? call.arguments
                        : JSON.stringify(call.arguments),
                  },
                })),
              }
            : {}),
        },
      },
    ],
  };
}

function geminiCompletion(options: {
  text?: string;
  functionCalls?: Array<{ name: string; args: Record<string, unknown> }>;
}): Record<string, unknown> {
  return {
    candidates: [
      {
        index: 0,
        finishReason: 'STOP',
        content: {
          role: 'model',
          parts: [
            ...(options.text ? [{ text: options.text }] : []),
            ...(options.functionCalls ?? []).map((call) => ({
              functionCall: { name: call.name, args: call.args },
            })),
          ],
        },
      },
    ],
  };
}

function sseData(payload: unknown): string {
  return `data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`;
}

function sseChunk(
  delta: Record<string, unknown>,
  finish: string | null = null,
): Record<string, unknown> {
  return {
    id: 'chatcmpl-sse',
    object: 'chat.completion.chunk',
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}

function textSse(text: string, size: number = 17): string {
  let out = sseData(sseChunk({ role: 'assistant', content: '' }));
  for (let i = 0; i < text.length; i += size) {
    out += sseData(sseChunk({ content: text.slice(i, i + size) }));
  }
  out += sseData(sseChunk({}, 'stop'));
  return out + sseData('[DONE]');
}

function streamResponse(body: string, pieces: number = 23): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < body.length; i += pieces) {
        controller.enqueue(encoder.encode(body.slice(i, i + pieces)));
      }
      controller.close();
    },
  });
  return new Response(stream as unknown as BodyInit, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

function draftToMealLog(
  draft: MealDraft,
  opts: { id: string; loggedAt: string; dateKey: string; photoUri?: string; notes?: string },
): MealLog {
  return {
    id: opts.id,
    loggedAt: opts.loggedAt,
    dateKey: opts.dateKey,
    mealType: draft.mealType,
    title: draft.title,
    ...(opts.photoUri ? { photoUri: opts.photoUri } : {}),
    ...(opts.notes ? { notes: opts.notes } : {}),
    totalCalories: draft.totalCalories,
    totalProteinG: draft.totalProteinG,
    totalCarbsG: draft.totalCarbsG,
    totalFatG: draft.totalFatG,
    uncertaintyPct: draft.uncertaintyPct,
    aiProvider: draft.aiProvider,
    aiModel: draft.aiModel,
    items: draft.items,
  };
}

function sgToolDeps(overrides: Partial<ToolDependencies> = {}): ToolDependencies {
  return {
    searchSgFoodDb: (query, limit) => searchSgFoodDb(query, limit ?? 5),
    lookupChainMenu: (chainName, itemQuery) => lookupChainMenu(chainName, itemQuery),
    ...overrides,
  };
}

function makeCoachLogMeal(repo: InMemoryRepository) {
  return async (input: CoachLogMealInput): Promise<MealLog> => {
    const dateKey = input.dateKey ?? '2026-12-21';
    const items: MealItem[] = input.items.map((raw, index) => {
      const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Food item';
      const num = (value: unknown): number => {
        if (typeof value === 'number' && Number.isFinite(value)) return value;
        if (typeof value === 'string' && value.trim()) {
          const parsed = Number(value);
          if (Number.isFinite(parsed)) return parsed;
        }
        return 0;
      };
      const sourceRaw = typeof raw.source === 'string' ? raw.source : '';
      const source: FoodSource =
        sourceRaw === 'hpb_sg_foodid' ||
        sourceRaw === 'sg_chain' ||
        sourceRaw === 'open_food_facts' ||
        sourceRaw === 'ai_estimate' ||
        sourceRaw === 'user_custom'
          ? sourceRaw
          : 'hpb_sg_foodid';
      const matchedFoodId =
        typeof raw.matchedFoodId === 'string' && raw.matchedFoodId.trim()
          ? raw.matchedFoodId.trim()
          : undefined;
      return {
        id: `coach_item_${index + 1}`,
        name,
        ...(matchedFoodId ? { matchedFoodId } : {}),
        portionLabel: typeof raw.portionLabel === 'string' ? raw.portionLabel : '1 serving',
        portionMultiplier: 1,
        grams: num(raw.grams),
        calories: Math.round(num(raw.calories)),
        proteinG: Math.round(num(raw.proteinG) * 10) / 10,
        carbsG: Math.round(num(raw.carbsG) * 10) / 10,
        fatG: Math.round(num(raw.fatG) * 10) / 10,
        source,
        sourceLabel: formatSourceLabel(source),
        confidence: 0.92,
        uncertaintyPct: 8,
      };
    });
    const totalCalories = Math.round(items.reduce((sum, item) => sum + item.calories, 0));
    const round1 = (n: number) => Math.round(n * 10) / 10;
    const meal: MealLog = {
      id: `meal_coach_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      loggedAt: `${dateKey}T04:30:00.000Z`,
      dateKey,
      mealType: input.mealType,
      title: input.title,
      ...(input.notes ? { notes: input.notes } : {}),
      totalCalories,
      totalProteinG: round1(items.reduce((sum, item) => sum + item.proteinG, 0)),
      totalCarbsG: round1(items.reduce((sum, item) => sum + item.carbsG, 0)),
      totalFatG: round1(items.reduce((sum, item) => sum + item.fatG, 0)),
      uncertaintyPct: 8,
      aiProvider: 'gemini_byok',
      aiModel: DEFAULT_GEMINI_MODEL,
      items,
    };
    await repo.saveMeal(meal);
    return meal;
  };
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(field);
      fieldsDone(rows, row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n') {
      row.push(field);
      fieldsDone(rows, row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function fieldsDone(rows: string[][], row: string[]): void {
  rows.push(row);
}

const FINAL_MEAL_JSON = JSON.stringify({
  title: 'Roasted Chicken Rice',
  mealType: 'lunch',
  items: [
    {
      name: 'Roasted chicken rice',
      matchedFoodId: 'hpb_F05100112',
      source: 'hpb_sg_foodid',
      portionLabel: '1 plate',
      portionMultiplier: 1,
      grams: 361,
      calories: 643,
      proteinG: 29.7,
      carbsG: 81.9,
      fatG: 18.9,
      uncertaintyPct: 6,
      confidence: 0.92,
      reasoning: 'HPB SG Food ID match.',
    },
  ],
  totalCalories: 643,
  totalProteinG: 29.7,
  totalCarbsG: 81.9,
  totalFatG: 18.9,
  uncertaintyPct: 6,
  reasoning: 'Grounded against HPB SG Food ID.',
});

beforeEach(async () => {
  mockKeychain.clear();
  mockFiles.clear();
  mockDirs.clear();
  mockAuthState.hasHardware = true;
  mockAuthState.enrolled = true;
  mockAuthState.success = true;
  mockAuthState.error = undefined;
  await clearAllSecureKeys();
  await clearAllCoachMemory();
});

/* -------------------------------------------------------------------------- */
/* US-01 — First-time SG office worker onboarding                             */
/* -------------------------------------------------------------------------- */

test('US-01: First-time SG office worker onboarding plans fat loss + SG swaps and saves goals', async () => {
  const input: BiometricPlanInput = {
    sex: 'male',
    age: 29,
    heightCm: 170,
    currentWeightKg: 68,
    targetWeightKg: 65,
    activityLevel: 'light',
    goalType: 'lose_fat',
    weeklyRateKg: -0.5,
    trainingStyles: ['gym', 'running', 'ippt'],
    sgPrefs: { hawkerRegular: true, highProtein: true, kosongDrinks: true },
    eatBackWorkouts: false,
  };

  const plan = calculateBiometricPlan(input, SGT_NOW_DATE);
  expect(plan.biometrics.bmrKcal).toBe(1603);
  expect(plan.biometrics.tdeeKcal).toBe(2203);
  expect(plan.goals).toMatchObject({
    caloriesKcal: 1653,
    proteinG: 150,
    fatG: 54,
    carbsG: 141,
    waterMl: 3130,
    goalMode: 'cut',
  });
  expect(plan.explanation.join(' ')).toMatch(/Mifflin-St Jeor BMR/i);
  expect(plan.explanation.join(' ')).toMatch(/TDEE/i);
  expect(plan.biometrics.projectedWeeks).toBe(6);
  expect(plan.biometrics.projectedDate).toBe('2027-02-01');

  const site = 'https://demo.convex.site';
  const trialExpiresAt = SGT_NOW_DATE.getTime() + 3 * 24 * 60 * 60 * 1000;
  const serverPlan: PersonalizedAiPlan = {
    headline: '1653 kcal + 150g protein to drop 3kg by Feb',
    summary: 'A hawker-friendly fat-loss plan built around gym, running and IPPT days.',
    whyThisTarget: 'Your TDEE is ~2203 kcal; a 550 kcal daily deficit targets 1653 kcal.',
    dailyStrategy: ['Hit 150g protein daily', 'Default to kopi o kosong', 'Keep IPPT running days fuelled'],
    sgMealSwaps: [
      { insteadOf: 'Kaya toast + kopi', tryThis: 'Kaya toast + kopi o kosong', savedKcal: 112 },
      { insteadOf: 'Chicken rice with sweet iced tea', tryThis: 'Chicken rice + teh o kosong', savedKcal: 190 },
      { insteadOf: 'McSpicy meal + regular Coke', tryThis: 'McSpicy + Coke Zero Sugar', savedKcal: 150 },
    ],
    weeklyMilestones: ['W1 log 5 days', 'W2 water goal', 'W3 repeat swaps', 'W4 review'],
    mascotGreeting: 'Eh Kaki here — 1653 kcal and 150g protein, one kopi o kosong at a time!',
    generatedBy: 'opencode_go:deepseek-v4.1-flash',
  };

  const fetchMock = jest.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    if (url === `${site}/auth/device-session`) {
      expect(init?.method).toBe('POST');
      const body = JSON.parse(String(init?.body)) as { deviceId: string };
      expect(body.deviceId).toMatch(/^ck_device_/);
      return jsonResponse({
        token: 'ck_live_us01',
        userKey: 'dev_us01',
        tier: 'byok_free',
        trialExpiresAt,
        spendCapUsd: 5,
        spendUsedUsd: 0,
      });
    }
    if (url === `${site}/ai/onboarding-plan`) {
      expect(init?.method).toBe('POST');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer ck_live_us01');
      const body = JSON.parse(String(init?.body)) as { biometrics: UserBiometrics };
      expect(body.biometrics).toEqual(plan.biometrics);
      return jsonResponse(serverPlan);
    }
    throw new Error(`Unexpected URL ${url}`);
  });

  const aiPlan = await generateAiOnboardingPlan(plan.biometrics, site, { fetchImpl: fetchMock });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(aiPlan).toEqual(serverPlan);
  expect(aiPlan.headline).toContain('1653 kcal');
  expect(aiPlan.sgMealSwaps.length).toBeGreaterThanOrEqual(3);
  expect(aiPlan.generatedBy).toContain('opencode_go');
  expect(await getCachedOnboardingPlan()).toEqual(serverPlan);

  const repo = new InMemoryRepository();
  await repo.saveGoals(plan.goals);
  expect(await repo.getGoals()).toEqual(plan.goals);
  expect(await repo.getGoals()).toMatchObject({ caloriesKcal: 1653, goalMode: 'cut', proteinG: 150 });
});

/* -------------------------------------------------------------------------- */
/* US-02 — Petite female lean recomp onboarding                               */
/* -------------------------------------------------------------------------- */

test('US-02: Petite female recomp respects the 1,200 kcal floor with safe protein and water', async () => {
  const input: BiometricPlanInput = {
    sex: 'female',
    age: 24,
    heightCm: 158,
    currentWeightKg: 52,
    targetWeightKg: 50,
    activityLevel: 'sedentary',
    goalType: 'recomp',
    weeklyRateKg: -0.5,
    trainingStyles: ['gym', 'bft'],
    sgPrefs: { hawkerRegular: true, highProtein: true, kosongDrinks: true },
    eatBackWorkouts: false,
  };

  const plan = calculateBiometricPlan(input, SGT_NOW_DATE);
  expect(CALORIE_FLOOR_KCAL.female).toBe(1200);
  expect(plan.goals.caloriesKcal).toBe(1200);
  expect(plan.goals.caloriesKcal).toBeGreaterThanOrEqual(1200);
  expect(plan.explanation.join(' ')).toMatch(/Safety floor applied/i);
  expect(plan.explanation.join(' ')).toMatch(/1200 kcal\/day/i);

  // Safe protein target: 2.2 g/kg for gym recomp, never below 1.6 g/kg.
  expect(plan.goals.proteinG).toBe(114);
  expect(plan.goals.proteinG / input.currentWeightKg).toBeGreaterThanOrEqual(1.6);
  expect(plan.goals.proteinG / input.currentWeightKg).toBeLessThanOrEqual(2.5);

  expect(plan.goals.waterMl).toBe(2320);
  expect(plan.goals.waterMl).toBeGreaterThanOrEqual(2000);
  expect(plan.goals.fatG).toBe(42);
  expect(plan.goals.carbsG).toBe(92);
  const macroKcal = plan.goals.proteinG * 4 + plan.goals.carbsG * 4 + plan.goals.fatG * 9;
  expect(Math.abs(macroKcal - plan.goals.caloriesKcal)).toBeLessThanOrEqual(6);

  const fallback = buildFallbackOnboardingPlan(plan.biometrics);
  expect(fallback.headline).toContain('1200 kcal');
  expect(fallback.sgMealSwaps.length).toBeGreaterThanOrEqual(3);
  expect(fallback.dailyStrategy.join(' ')).toContain('1200');
});

/* -------------------------------------------------------------------------- */
/* US-03 — Hawker lunch logging with Singlish + modifiers                     */
/* -------------------------------------------------------------------------- */

test('US-03: Hawker lunch with kopi o kosong logs with ±5-10% HPB grounding', async () => {
  const chickenHits = searchSgFoodDb('chicken rice', 5);
  expect(chickenHits.length).toBeGreaterThan(0);
  expect(chickenHits.some((item) => item.name.toLowerCase().includes('chicken rice'))).toBe(true);

  const kopiHits = searchSgFoodDb('kopi o kosong', 5);
  expect(kopiHits.length).toBeGreaterThan(0);
  expect(kopiHits[0]).toMatchObject({
    id: 'hpb_D09010040',
    name: 'Kopi O kosong',
    source: 'hpb_sg_foodid',
  });

  const events: StreamEvent[] = [];
  const draft = await analyzeMealStream(
    { text: 'roasted chicken rice + kopi o kosong', mealType: 'lunch', now: SGT_NOW },
    { mode: 'local_heuristic' },
    sgToolDeps(),
    (event) => events.push(event),
  );

  expect(draft.aiProvider).toBe('local_heuristic');
  expect(draft.aiModel).toBe(LOCAL_HEURISTIC_MODEL);
  expect(draft.mealType).toBe('lunch');
  expect(draft.items).toHaveLength(2);

  for (const item of draft.items) {
    expect(item.source).toBe('hpb_sg_foodid');
    expect(item.matchedFoodId).toMatch(/^hpb_/);
    expect(item.uncertaintyPct).toBeGreaterThanOrEqual(5);
    expect(item.uncertaintyPct).toBeLessThanOrEqual(10);
    expect(item.calories).toBeGreaterThan(0);
  }
  expect(draft.items[0].matchedFoodId).toBe('hpb_F05100112');
  expect(draft.items[0].name.toLowerCase()).toContain('roasted chicken rice');
  expect(draft.items[0].calories).toBe(643);
  expect(draft.items[1].name.toLowerCase()).toBe('kopi o kosong');
  expect(draft.uncertaintyPct).toBeGreaterThanOrEqual(5);
  expect(draft.uncertaintyPct).toBeLessThanOrEqual(10);
  expect(draft.totalCalories).toBe(
    draft.items.reduce((sum, item) => sum + item.calories, 0),
  );
  expect(draft.reasoning).toMatch(/Singapore food database/i);
  expect(events.filter((event) => event.type === 'tool_call').map((event) => event.name)).toEqual([
    'search_sg_food_db',
    'search_sg_food_db',
  ]);
  expect(events.filter((event) => event.type === 'final_meal')).toHaveLength(1);
  expect(events.some((event) => event.type === 'error')).toBe(false);

  const repo = new InMemoryRepository();
  const meal = draftToMealLog(draft, {
    id: 'meal-us03',
    loggedAt: '2026-12-21T04:30:00.000Z',
    dateKey: '2026-12-21',
  });
  await repo.saveMeal(meal);
  const summary = await repo.getDailySummary('2026-12-21');
  expect(summary.mealCount).toBe(1);
  expect(summary.totalCalories).toBe(draft.totalCalories);
  expect(summary.totalProteinG).toBeCloseTo(draft.totalProteinG, 5);
  expect(summary.meals[0].items).toHaveLength(2);
});

/* -------------------------------------------------------------------------- */
/* US-04 — Cai Fan multi-item plate breakdown                                 */
/* -------------------------------------------------------------------------- */

test('US-04: Cai fan plate splits into 4 components grounded to HPB SG FoodID', async () => {
  const draft = await analyzeMealStream(
    {
      text: 'cai fan rice, steamed egg, kai lan, sweet and sour pork',
      mealType: 'lunch',
      now: SGT_NOW,
    },
    { mode: 'local_heuristic' },
    sgToolDeps(),
    () => undefined,
  );

  expect(draft.items).toHaveLength(4);
  for (const item of draft.items) {
    expect(item.matchedFoodId).toMatch(/^hpb_F/);
    expect(item.source).toBe('hpb_sg_foodid');
    expect(item.uncertaintyPct).toBeGreaterThanOrEqual(5);
    expect(item.uncertaintyPct).toBeLessThanOrEqual(10);
  }
  const names = draft.items.map((item) => item.name.toLowerCase());
  expect(names.join(' | ')).toMatch(/economic rice/);
  expect(names[1]).toContain('steamed egg');
  expect(names[2]).toMatch(/kai lan|kailan/);
  expect(names[3]).toBe('sweet and sour pork');
  expect(draft.items[3].matchedFoodId).toBe('hpb_F06100049');
  expect(draft.items[1].matchedFoodId).toBe('hpb_F01050014');
  expect(draft.totalCalories).toBe(
    draft.items.reduce((sum, item) => sum + item.calories, 0),
  );
  expect(draft.totalCalories).toBeGreaterThan(400);
  expect(draft.uncertaintyPct).toBeLessThanOrEqual(10);
  expect(draft.reasoning).toMatch(/4\/4 component/);

  const repo = new InMemoryRepository();
  await repo.saveMeal(
    draftToMealLog(draft, {
      id: 'meal-us04',
      loggedAt: '2026-12-21T04:45:00.000Z',
      dateKey: '2026-12-21',
    }),
  );
  const summary = await repo.getDailySummary('2026-12-21');
  expect(summary.mealCount).toBe(1);
  expect(summary.meals[0].items).toHaveLength(4);
  expect(summary.totalCalories).toBe(draft.totalCalories);
});

/* -------------------------------------------------------------------------- */
/* US-05 — Fast-food chain lookup (McSpicy dinner)                            */
/* -------------------------------------------------------------------------- */

test("US-05: McDonald's SG McSpicy chain lookup logs dinner with official nutrition", async () => {
  const mcspicyMatches = lookupChainMenu("McDonald's", 'McSpicy');
  expect(mcspicyMatches.length).toBeGreaterThan(0);
  const mcspicy = mcspicyMatches[0];
  expect(mcspicy).toMatchObject({
    id: 'chain_mcd_mcspicy',
    name: 'McSpicy',
    calories: 541,
    proteinG: 23,
    carbsG: 50,
    fatG: 28,
    source: 'sg_chain',
    chainName: "McDonald's",
  });
  expect(lookupChainMenu('mcd', 'McSpicy')[0].id).toBe('chain_mcd_mcspicy');

  const draft = await analyzeMealStream(
    { text: 'McSpicy', mealType: 'dinner', now: SGT_NOW },
    { mode: 'local_heuristic' },
    sgToolDeps(),
    () => undefined,
  );
  expect(draft.mealType).toBe('dinner');
  expect(draft.items).toHaveLength(1);
  expect(draft.items[0]).toMatchObject({
    name: 'McSpicy',
    matchedFoodId: 'chain_mcd_mcspicy',
    source: 'sg_chain',
    calories: 541,
    proteinG: 23,
  });
  expect(draft.items[0].sourceLabel).toContain("McDonald's");
  expect(draft.totalCalories).toBe(541);

  const repo = new InMemoryRepository();
  await repo.saveMeal(
    draftToMealLog(draft, {
      id: 'meal-us05',
      loggedAt: '2026-12-21T11:30:00.000Z',
      dateKey: '2026-12-21',
    }),
  );
  const summary = await repo.getDailySummary('2026-12-21');
  expect(summary.mealCount).toBe(1);
  expect(summary.totalCalories).toBe(541);
  expect(summary.meals[0].mealType).toBe('dinner');
  expect(summary.meals[0].items[0].matchedFoodId).toBe('chain_mcd_mcspicy');
});

/* -------------------------------------------------------------------------- */
/* US-06 — Zero-friction Quick Re-Log                                         */
/* -------------------------------------------------------------------------- */

test('US-06: Repeated Ya Kun Kaya Toast breakfast tops frequent meals and 1-tap re-logs', async () => {
  const draft = await analyzeMealStream(
    { text: 'Ya Kun Kaya Butter Toast Set', mealType: 'breakfast', now: '2026-12-17T08:00:00+08:00' },
    { mode: 'local_heuristic' },
    sgToolDeps(),
    () => undefined,
  );
  expect(draft.items).toHaveLength(1);
  expect(draft.items[0]).toMatchObject({
    name: 'Ya Kun Kaya Butter Toast Set',
    matchedFoodId: 'chain_yakun_kaya_butter_toast_set',
    source: 'sg_chain',
    calories: 608,
  });
  expect(draft.totalCalories).toBe(608);

  const repo = new InMemoryRepository();
  const breakfastDates = ['2026-12-17', '2026-12-19', '2026-12-21'];
  for (let i = 0; i < breakfastDates.length; i += 1) {
    const dateKey = breakfastDates[i];
    await repo.saveMeal(
      draftToMealLog(draft, {
        id: `meal-yakun-${i + 1}`,
        loggedAt: `${dateKey}T00:00:00.000Z`,
        dateKey,
      }),
    );
  }
  // One competing one-off meal should not outrank three repeats.
  await repo.saveMeal({
    id: 'meal-laksa-1',
    loggedAt: '2026-12-20T04:00:00.000Z',
    dateKey: '2026-12-20',
    mealType: 'lunch',
    title: 'Laksa',
    totalCalories: 590,
    totalProteinG: 25,
    totalCarbsG: 62,
    totalFatG: 27,
    uncertaintyPct: 8,
    aiProvider: 'local_heuristic',
    aiModel: LOCAL_HEURISTIC_MODEL,
    items: [],
  });

  const meals = await repo.getMealsRange('2026-12-15', '2026-12-21');
  const now = new Date('2026-12-21T06:00:00.000Z');
  const suggestions = getFrequentMeals(meals, 6, now);
  expect(suggestions[0].title).toBe('Ya Kun Kaya Butter Toast Set');
  expect(suggestions[0].count).toBe(3);
  expect(suggestions[0].mealType).toBe('breakfast');
  expect(suggestions[0].items).toHaveLength(1);
  expect(suggestions[0].totalCalories).toBe(608);
  expect(suggestions[0].proteinG).toBeCloseTo(draft.totalProteinG, 5);
  expect(suggestions[0].key).toBe('ya kun kaya butter toast set');

  // 1-tap re-log copies the most recent template into today's diary.
  const top: FrequentMealSuggestion = suggestions[0];
  const relog: MealLog = {
    id: 'meal-yakun-relog',
    loggedAt: '2026-12-21T00:05:00.000Z',
    dateKey: '2026-12-21',
    mealType: top.mealType,
    title: top.title,
    totalCalories: top.totalCalories,
    totalProteinG: top.proteinG,
    totalCarbsG: top.carbsG,
    totalFatG: top.fatG,
    uncertaintyPct: 6,
    aiProvider: 'local_heuristic',
    aiModel: LOCAL_HEURISTIC_MODEL,
    items: top.items,
  };
  await repo.saveMeal(relog);
  const daySummary = await repo.getDailySummary('2026-12-21');
  expect(daySummary.mealCount).toBe(2);
  expect(daySummary.totalCalories).toBe(608 * 2);

  const refreshed = getFrequentMeals(
    await repo.getMealsRange('2026-12-15', '2026-12-21'),
    6,
    now,
  );
  expect(refreshed[0].title).toBe('Ya Kun Kaya Butter Toast Set');
  expect(refreshed[0].count).toBe(4);
});

/* -------------------------------------------------------------------------- */
/* US-07 — Intuitive Daily Habits                                             */
/* -------------------------------------------------------------------------- */

test('US-07: Water +/- and kosong habit toggles work without getting stuck', async () => {
  const repo = new InMemoryRepository();
  const dateKey = '2026-12-21';

  // Increment hydration 0 -> 8 cups.
  for (let cup = 1; cup <= 8; cup += 1) {
    const log = await repo.toggleOrIncrementHabit('habit-water', dateKey, 1);
    expect(log.count).toBe(cup);
  }

  // Over-tap correction: 8 -> 7 -> 8 without sticking or going negative.
  const decremented = await repo.toggleOrIncrementHabit('habit-water', dateKey, -1);
  expect(decremented.count).toBe(7);
  const restored = await repo.toggleOrIncrementHabit('habit-water', dateKey, 1);
  expect(restored.count).toBe(8);

  // Zero-sugar (Kosong) is a binary checkbox: on -> off -> on.
  const kosongOn = await repo.toggleOrIncrementHabit('habit-no-sugar', dateKey, 1);
  expect(kosongOn.count).toBe(1);
  const kosongOff = await repo.toggleOrIncrementHabit('habit-no-sugar', dateKey, -1);
  expect(kosongOff.count).toBe(0);
  expect(
    (await repo.getHabitLogsByDate(dateKey)).some((log) => log.habitId === 'habit-no-sugar'),
  ).toBe(false);
  const kosongAgain = await repo.toggleOrIncrementHabit('habit-no-sugar', dateKey, 1);
  expect(kosongAgain.count).toBe(1);

  // Over-tapping decrement at zero floors at 0 and removes the log.
  const floored = await repo.toggleOrIncrementHabit('habit-water', '2026-12-22', -1);
  expect(floored.count).toBe(0);
  expect(await repo.getHabitLogsByDate('2026-12-22')).toHaveLength(0);

  const logs = await repo.getHabitLogsByDate(dateKey);
  const logByHabit = new Map(logs.map((log) => [log.habitId, log]));
  expect(logByHabit.get('habit-water')?.count).toBe(8);
  expect(logByHabit.get('habit-no-sugar')?.count).toBe(1);

  const habits = await repo.listHabits();
  const completed = habits.filter((habit) => {
    const log = logByHabit.get(habit.id);
    return (log?.count ?? 0) >= habit.targetCount;
  });
  expect(habits).toHaveLength(4);
  expect(completed.map((habit) => habit.id).sort()).toEqual(['habit-no-sugar', 'habit-water']);
  expect(await repo.getHabitStreak('habit-water', dateKey)).toBe(1);
  expect(await repo.getHabitStreak('habit-no-sugar', dateKey)).toBe(1);
});

/* -------------------------------------------------------------------------- */
/* US-08 — Kaki Mascot Streak Evolutions                                      */
/* -------------------------------------------------------------------------- */

test('US-08: Kaki mascot evolves through all 5 stages with accurate daysToNext math', () => {
  expect(MASCOT_STAGES.map((stage) => stage.name)).toEqual([
    'Baby Kaki',
    'Kopitiam Kaki',
    'Hawker Hustler',
    'Hybrid Athlete',
    'Golden Legend',
  ]);

  const expected: Array<{
    days: number;
    stage: 1 | 2 | 3 | 4 | 5;
    name: string;
    daysToNext: number;
    nextName: string | null;
  }> = [
    { days: 0, stage: 1, name: 'Baby Kaki', daysToNext: 3, nextName: 'Kopitiam Kaki' },
    { days: 3, stage: 2, name: 'Kopitiam Kaki', daysToNext: 4, nextName: 'Hawker Hustler' },
    { days: 7, stage: 3, name: 'Hawker Hustler', daysToNext: 7, nextName: 'Hybrid Athlete' },
    { days: 14, stage: 4, name: 'Hybrid Athlete', daysToNext: 16, nextName: 'Golden Legend' },
    { days: 30, stage: 5, name: 'Golden Legend', daysToNext: 0, nextName: null },
  ];

  for (const row of expected) {
    const evolution = getMascotEvolution(row.days);
    expect(evolution.current.stage).toBe(row.stage);
    expect(evolution.current.name).toBe(row.name);
    expect(evolution.daysToNext).toBe(row.daysToNext);
    expect(evolution.next?.name ?? null).toBe(row.nextName);
    if (row.stage === 5) {
      expect(evolution.progressPct).toBe(100);
      expect(evolution.next).toBeNull();
    } else {
      expect(evolution.daysToNext).toBeGreaterThan(0);
    }
  }

  expect(getMascotEvolution(0).progressPct).toBe(0);
  expect(getMascotEvolution(2)).toMatchObject({ daysToNext: 1, progressPct: 67 });
  expect(getMascotEvolution(6)).toMatchObject({ daysToNext: 1, progressPct: 75 });
  expect(getMascotEvolution(10)).toMatchObject({ daysToNext: 4, progressPct: 43 });
  expect(getMascotEvolution(20)).toMatchObject({ daysToNext: 10, progressPct: 38 });
  expect(getMascotEvolution(45)).toMatchObject({ daysToNext: 0, progressPct: 100 });
  expect(getMascotEvolution(-5).current.name).toBe('Baby Kaki');
});

/* -------------------------------------------------------------------------- */
/* US-09 — Gym lifter: shoulder press + SVG form guide                        */
/* -------------------------------------------------------------------------- */

test('US-09: Shoulder Press guide shows 3 cues/breathing tip and logs PR volume/1RM', async () => {
  const shoulderPress = EXERCISES.find((exercise) => exercise.name === 'Seated Dumbbell Shoulder Press');
  expect(shoulderPress).toBeDefined();
  expect(shoulderPress).toMatchObject({
    id: 'gym-seated-dumbbell-press',
    category: 'gym',
    muscleGroup: 'Shoulders',
    equipment: 'dumbbell',
    trackingType: 'weight_reps',
    defaultTarget: '3 x 8-10',
  });

  const guide = getExerciseGuide(shoulderPress!.id, shoulderPress!.muscleGroup);
  expect(guide.title).toBe('Seated Dumbbell Shoulder Press');
  expect(guide.pattern).toBe('overhead_press');
  expect(guide.cues).toHaveLength(3);
  expect(guide.cues.every((cue) => cue.length > 10)).toBe(true);
  expect(guide.cues[0]).toBe('Press straight up, ribs down.');
  expect(guide.breathingTip).toMatch(/Breathe in before pressing, exhale smoothly/i);
  expect(guide.targetMuscles).toContain('Shoulders');
  expect(guide.commonMistake).toMatch(/arching your lower back/i);
  expect(getExerciseGuide('Shoulder Press').pattern).toBe('overhead_press');

  // 3 x 10 @ 22.5 kg, final set is a new personal record.
  const sets: WorkoutSet[] = [
    { setNumber: 1, reps: 10, weightKg: 22.5, completed: true },
    { setNumber: 2, reps: 10, weightKg: 22.5, completed: true },
    { setNumber: 3, reps: 10, weightKg: 22.5, completed: true, isPr: true },
  ];
  const exercises: WorkoutExerciseLog[] = [
    {
      exerciseId: shoulderPress!.id,
      name: shoulderPress!.name,
      equipment: 'dumbbell',
      sets,
    },
  ];
  const prSets = sets.filter((set) => set.completed && set.isPr);
  expect(prSets).toHaveLength(1);
  expect(prSets[0].setNumber).toBe(3);
  expect(computeWorkoutVolumeKg(exercises)).toBe(675);
  expect(calculateEpley1RM(22.5, 10)).toBe(30);
  const activeCalories = estimateWorkoutCalories('gym', 45, 68);
  expect(activeCalories).toBe(204);
  const xp = computeWorkoutXp({
    category: 'gym',
    durationMin: 45,
    exercises,
    totalVolumeKg: 675,
  });
  expect(xp).toBe(45 + 6 + 25);

  const session: WorkoutSession = {
    id: 'workout-us09',
    loggedAt: '2026-12-21T10:00:00.000Z',
    dateKey: '2026-12-21',
    category: 'gym',
    title: 'Shoulder Press Day',
    durationMin: 45,
    caloriesBurned: activeCalories,
    totalVolumeKg: 675,
    xpEarned: xp,
    exercises,
  };
  const workoutRepo = new InMemoryWorkoutRepo();
  await workoutRepo.saveWorkoutSession(session);
  const saved = await workoutRepo.listWorkoutsByDate('2026-12-21');
  expect(saved).toHaveLength(1);
  expect(saved[0]).toEqual(session);
  expect(saved[0].exercises[0].sets[2].isPr).toBe(true);
  expect(await workoutRepo.getTotalWorkoutXp()).toBe(xp);
});

/* -------------------------------------------------------------------------- */
/* US-10 — HYROX athlete full 8-station simulation                            */
/* -------------------------------------------------------------------------- */

test('US-10: HYROX athlete logs 8x1km runs + all 8 Men Open stations cleanly', async () => {
  expect(HYROX_STATIONS).toHaveLength(8);
  expect(HYROX_STATIONS.map((station) => station.name)).toEqual([
    'SkiErg',
    'Sled Push',
    'Sled Pull',
    'Burpee Broad Jumps',
    'Rowing',
    'Farmers Carry',
    'Sandbag Lunges',
    'Wall Balls',
  ]);
  expect(HYROX_DIVISION_WEIGHTS.men_open).toMatchObject({
    sledPushKg: 152,
    sledPullKg: 103,
    farmersCarryKgPerHand: 24,
    sandbagLungeKg: 20,
    wallBallKg: 6,
    wallBallReps: 100,
    wallBallTargetM: 3,
  });
  const sledPush = HYROX_STATIONS.find((station) => station.name === 'Sled Push');
  expect(sledPush?.standards.men_open).toBe('50 m sled push, 152 kg total');
  const wallBalls = HYROX_STATIONS.find((station) => station.name === 'Wall Balls');
  expect(wallBalls?.standards.men_open).toBe('100 reps, 6 kg ball to 3 m target');

  const runExerciseId = 'hyrox-run-1km';
  const runExercises: WorkoutExerciseLog[] = Array.from({ length: 8 }, (_, index) => ({
    exerciseId: runExerciseId,
    name: 'HYROX 1 km Run',
    equipment: 'cardio',
    sets: [
      {
        setNumber: 1,
        distanceM: 1000,
        durationSec: 260 + index * 3,
        completed: true,
      },
    ],
  }));

  const stationExercises: WorkoutExerciseLog[] = HYROX_STATIONS.map((station, index) => {
    const definition = getExerciseById(station.exerciseId);
    expect(definition).toBeDefined();
    expect(definition?.trackingType).toBe('hyrox_station');
    const set: WorkoutSet = {
      setNumber: 1,
      ...(station.distanceM ? { distanceM: station.distanceM } : {}),
      ...(station.name === 'Wall Balls' ? { reps: HYROX_DIVISION_WEIGHTS.men_open.wallBallReps } : {}),
      durationSec: 150 + index * 12,
      completed: true,
    };
    return {
      exerciseId: station.exerciseId,
      name: definition!.name,
      equipment: definition!.equipment,
      sets: [set],
    };
  });

  const hyroxSplits = HYROX_STATIONS.map((station, index) => ({
    station: station.name,
    target: station.standards.men_open,
    durationSec: 150 + index * 12,
    completed: true,
  }));
  const xp = computeWorkoutXp({
    category: 'hyrox',
    durationMin: 85,
    hyroxSplits,
  });
  expect(xp).toBe(85 + 8 * 15 + 50);

  const session: WorkoutSession = {
    id: 'workout-us10',
    loggedAt: '2026-12-21T01:00:00.000Z',
    dateKey: '2026-12-21',
    category: 'hyrox',
    title: 'HYROX Singapore Full Simulation',
    durationMin: 85,
    caloriesBurned: estimateWorkoutCalories('hyrox', 85, 72, 'high'),
    xpEarned: xp,
    exercises: [...runExercises, ...stationExercises],
    hyroxDivision: 'men_open',
    hyroxSplits,
    notes: '8 x 1km runs + 8 stations at Men Open loads',
  };
  expect(session.exercises).toHaveLength(16);
  expect(session.exercises.filter((exercise) => exercise.exerciseId === runExerciseId)).toHaveLength(8);
  expect(session.exercises.filter((exercise) => exercise.equipment === 'sled')).toHaveLength(2);

  const workoutRepo = new InMemoryWorkoutRepo();
  await workoutRepo.saveWorkoutSession(session);
  const saved = await workoutRepo.listWorkoutsByDate('2026-12-21');
  expect(saved).toEqual([session]);
  expect(saved[0].hyroxDivision).toBe('men_open');
  expect(saved[0].hyroxSplits).toHaveLength(8);
  expect(saved[0].hyroxSplits?.every((split) => split.completed)).toBe(true);
  expect(saved[0].hyroxSplits?.map((split) => split.station)).toEqual(
    HYROX_STATIONS.map((station) => station.name),
  );
  expect(saved[0].hyroxSplits?.[1].target).toContain('152 kg');
  expect(await workoutRepo.getTotalWorkoutXp()).toBe(xp);
});

/* -------------------------------------------------------------------------- */
/* US-11 — BFT & Revel boutique fitness user                                  */
/* -------------------------------------------------------------------------- */

test('US-11: BFT Strength (Gold) + Revel Rhythm Ride burn net calories and count weekly', async () => {
  expect(BFT_CLASSES).toHaveLength(9);
  expect(REVEL_CLASSES).toHaveLength(4);
  const bftStrength = BFT_CLASSES.find((entry) => entry.classType === 'Strength');
  const revelRhythm = REVEL_CLASSES.find((entry) => entry.classType === 'Rhythm Ride');
  expect(bftStrength).toMatchObject({ id: 'bft-strength', name: 'BFT Strength', metValue: 5.5 });
  expect(revelRhythm).toMatchObject({
    id: 'revel-rhythm-ride',
    name: 'Revel Rhythm Ride',
    metValue: 8.0,
  });

  // The workout engine uses the BFT category base MET (8.0) net of resting
  // metabolic rate, weighted by bodyweight and duration.
  const weightKg = 70;
  const bftCalories = estimateWorkoutCalories('bft', 50, weightKg);
  const revelCalories = estimateWorkoutCalories('revel', 45, weightKg);
  expect(bftCalories).toBe(408);
  expect(revelCalories).toBe(394);

  const bftXp = computeWorkoutXp({
    category: 'bft',
    durationMin: 50,
    bftMetrics: { classType: 'Strength', medal: 'Gold', avgHrPct: 82 },
  });
  expect(bftXp).toBe(50 + 30);
  const revelXp = computeWorkoutXp({
    category: 'revel',
    durationMin: 45,
    revelMetrics: { classType: 'Rhythm Ride', rounds: 6, avgOutputW: 180, avgCadenceRpm: 110 },
  });
  expect(revelXp).toBe(45 + 18);

  const bftSession: WorkoutSession = {
    id: 'workout-us11-bft',
    loggedAt: '2026-12-21T02:00:00.000Z',
    dateKey: '2026-12-21',
    category: 'bft',
    title: 'BFT Strength',
    durationMin: 50,
    caloriesBurned: bftCalories,
    xpEarned: bftXp,
    exercises: [],
    bftMetrics: { classType: 'Strength', medal: 'Gold', avgHrPct: 82 },
  };
  const revelSession: WorkoutSession = {
    id: 'workout-us11-revel',
    loggedAt: '2026-12-23T02:00:00.000Z',
    dateKey: '2026-12-23',
    category: 'revel',
    title: 'Revel Rhythm Ride',
    durationMin: 45,
    caloriesBurned: revelCalories,
    xpEarned: revelXp,
    exercises: [],
    revelMetrics: { classType: 'Rhythm Ride', rounds: 6, avgOutputW: 180, avgCadenceRpm: 110 },
  };

  const workoutRepo = new InMemoryWorkoutRepo();
  await workoutRepo.saveWorkoutSession(bftSession);
  await workoutRepo.saveWorkoutSession(revelSession);

  const weekly = (await workoutRepo.listRecentWorkouts(20)).filter(
    (session) => session.dateKey >= '2026-12-21' && session.dateKey <= '2026-12-27',
  );
  expect(weekly).toHaveLength(2);
  const netBurned = weekly.reduce((sum, session) => sum + session.caloriesBurned, 0);
  expect(netBurned).toBe(802);
  expect(netBurned).toBe(bftCalories + revelCalories);
  expect(await workoutRepo.getTotalWorkoutXp()).toBe(143);
  expect((await workoutRepo.listWorkoutsByDate('2026-12-21'))[0].bftMetrics?.medal).toBe('Gold');
  expect((await workoutRepo.listWorkoutsByDate('2026-12-23'))[0].revelMetrics?.rounds).toBe(6);
});

/* -------------------------------------------------------------------------- */
/* US-12 — Singapore NSman preparing for IPPT                                 */
/* -------------------------------------------------------------------------- */

test('US-12: NSman 27yo scores 83 Silver ($300), gets 6x400m splits and next-tier tip', () => {
  const runTimeSec = 10 * 60 + 15;
  const result = calculateIpptScore({
    age: 27,
    pushUps: 42,
    sitUps: 45,
    runTimeSec,
    vocation: 'standard',
  });

  expect(result.ageGroup).toBe(3);
  expect(result.ageBracketLabel).toBe('25-27');
  expect(result.pushUpPts).toBe(21);
  expect(result.sitUpPts).toBe(21);
  expect(result.runPts).toBe(41);
  expect(result.totalPts).toBe(83);
  expect(result.award).toBe('Silver');
  expect(result.cashAwardSgd).toBe(300);
  expect(result.nextTierTip).toMatch(/2 more pts to Gold \(85\)/);
  expect(result.nextTierTip).toMatch(/run 2\.4km in 10:00 \(15s faster\)/);

  // Following the tip's run target really earns Gold.
  const goldCheck = calculateIpptScore({
    age: 27,
    pushUps: 42,
    sitUps: 45,
    runTimeSec: 600,
  });
  expect(goldCheck.totalPts).toBe(85);
  expect(goldCheck.award).toBe('Gold');
  expect(goldCheck.cashAwardSgd).toBe(500);

  const splits = get2400mSplits(runTimeSec);
  expect(splits.targetLabel).toBe('10:15');
  expect(splits.laps).toHaveLength(6);
  expect(splits.laps.map((lap) => lap.distanceM)).toEqual([400, 800, 1200, 1600, 2000, 2400]);
  expect(splits.laps.every((lap) => lap.lapLabel === '1:43')).toBe(true);
  expect(splits.laps[1].cumulativeLabel).toBe('3:25');
  expect(splits.laps[2].cumulativeLabel).toBe('5:08');
  expect(splits.laps[5].cumulativeSec).toBe(615);
  expect(splits.laps[5].cumulativeLabel).toBe('10:15');
  expect(splits.paceLabel).toBe('4:16 /km');
});

/* -------------------------------------------------------------------------- */
/* US-13 — Half-marathon runner pacing & race prediction                      */
/* -------------------------------------------------------------------------- */

test('US-13: 10K in 48:00 predicts Half (1:45:54) and Full (3:40:49) marathon times', async () => {
  const tenKSec = 48 * 60;
  const halfSec = predictRaceTimeRiegel(10, tenKSec, RACE_DISTANCES_KM.half_marathon);
  const fullSec = predictRaceTimeRiegel(10, tenKSec, RACE_DISTANCES_KM.marathon);
  expect(halfSec).toBe(6354);
  expect(fullSec).toBe(13249);
  expect(formatDuration(halfSec)).toBe('1:45:54');
  expect(formatDuration(fullSec)).toBe('3:40:49');
  expect(fullSec).toBeGreaterThan(halfSec * 2); // Riegel fatigue factor
  expect(formatDuration(288)).toBe('4:48');
  expect(formatDuration(tenKSec)).toBe('48:00');

  const runSession: WorkoutSession = {
    id: 'workout-us13',
    loggedAt: '2026-12-21T00:30:00.000Z',
    dateKey: '2026-12-21',
    category: 'running',
    title: '10K Time Trial',
    durationMin: 48,
    caloriesBurned: estimateWorkoutCalories('running', 48, 70),
    xpEarned: computeWorkoutXp({
      category: 'running',
      durationMin: 48,
      runMetrics: {
        distanceKm: 10,
        durationSec: tenKSec,
        paceSecPerKm: tenKSec / 10,
        runType: '10k',
        avgHr: 172,
        route: 'Marina Bay',
      },
    }),
    exercises: [],
    runMetrics: {
      distanceKm: 10,
      durationSec: tenKSec,
      paceSecPerKm: 288,
      runType: '10k',
      avgHr: 172,
      route: 'Marina Bay',
    },
    notes: `Predicted half ${formatDuration(halfSec)}, full ${formatDuration(fullSec)}`,
  };
  expect(runSession.caloriesBurned).toBe(493);
  expect(runSession.xpEarned).toBe(48 + 100);

  const workoutRepo = new InMemoryWorkoutRepo();
  await workoutRepo.saveWorkoutSession(runSession);
  const saved = await workoutRepo.listRecentWorkouts(5);
  expect(saved).toHaveLength(1);
  expect(saved[0].runMetrics).toMatchObject({
    distanceKm: 10,
    durationSec: 2880,
    paceSecPerKm: 288,
    runType: '10k',
  });
  expect(formatDuration(saved[0].runMetrics!.paceSecPerKm)).toBe('4:48');
});

/* -------------------------------------------------------------------------- */
/* US-14 — Physique Progress Vault privacy + zero leakage                     */
/* -------------------------------------------------------------------------- */

test('US-14: Physique vault before/after deltas stay on-device, never leak and wipe clean', async () => {
  // Month A (October) — Front / Side / Back.
  const octFront = await addPhysiqueEntry({
    sourceUri: tempPhoto(),
    angle: 'front',
    weightKg: 82,
    waistCm: 90,
    note: 'October baseline',
    takenAt: '2026-10-03T01:00:00.000Z',
  });
  await addPhysiqueEntry({
    sourceUri: tempPhoto(),
    angle: 'side',
    weightKg: 82,
    waistCm: 90,
    takenAt: '2026-10-03T01:05:00.000Z',
  });
  await addPhysiqueEntry({
    sourceUri: tempPhoto(),
    angle: 'back',
    takenAt: '2026-10-03T01:10:00.000Z',
  });

  // Month B (November) — Front / Side / Back.
  const novFront = await addPhysiqueEntry({
    sourceUri: tempPhoto(),
    angle: 'front',
    weightKg: 79.5,
    waistCm: 85,
    note: 'November check-in',
    takenAt: '2026-11-20T01:00:00.000Z',
  });
  await addPhysiqueEntry({
    sourceUri: tempPhoto(),
    angle: 'side',
    weightKg: 79.5,
    waistCm: 85,
    takenAt: '2026-11-20T01:05:00.000Z',
  });
  await addPhysiqueEntry({
    sourceUri: tempPhoto(),
    angle: 'back',
    takenAt: '2026-11-20T01:10:00.000Z',
  });

  const months = await listPhysiqueMonths();
  expect(months).toEqual([
    { monthKey: '2026-11', count: 3, angles: ['front', 'side', 'back'] },
    { monthKey: '2026-10', count: 3, angles: ['front', 'side', 'back'] },
  ]);
  const allEntries = await listPhysiqueEntries();
  expect(allEntries).toHaveLength(6);

  const frontPair = await getBeforeAfterPair('front', '2026-10', '2026-11');
  expect(frontPair.before?.id).toBe(octFront.id);
  expect(frontPair.after?.id).toBe(novFront.id);
  expect(frontPair.weightDeltaKg).toBe(-2.5);
  expect(frontPair.waistDeltaCm).toBe(-5);
  const sidePair = await getBeforeAfterPair('side', '2026-10', '2026-11');
  expect(sidePair.weightDeltaKg).toBe(-2.5);
  expect(sidePair.waistDeltaCm).toBe(-5);
  const backPair = await getBeforeAfterPair('back', '2026-10', '2026-11');
  expect(backPair.weightDeltaKg).toBeUndefined();
  expect(backPair.waistDeltaCm).toBeUndefined();

  // Export app data and prove ZERO vault metadata/photo paths leak.
  const repo = new InMemoryRepository();
  await repo.saveMeal({
    id: 'meal-us14',
    loggedAt: '2026-11-20T04:00:00.000Z',
    dateKey: '2026-11-20',
    mealType: 'lunch',
    title: 'Chicken Rice',
    totalCalories: 607,
    totalProteinG: 32,
    totalCarbsG: 74,
    totalFatG: 18,
    uncertaintyPct: 8,
    aiProvider: 'local_heuristic',
    aiModel: LOCAL_HEURISTIC_MODEL,
    items: [],
  });
  const bundle = await repo.exportAllData();
  const json = exportBundleToJson(bundle);
  const csv = exportMealsToCsv(bundle.meals);

  await expect(assertNoPhysiqueLeak(bundle)).resolves.toBeUndefined();
  await expect(assertNoPhysiqueLeak(json)).resolves.toBeUndefined();
  await expect(assertNoPhysiqueLeak(csv)).resolves.toBeUndefined();
  for (const serialized of [json, csv]) {
    expect(serialized.toLowerCase()).not.toContain('physique');
    expect(serialized).not.toContain(PHYSIQUE_VAULT_DIR_NAME);
    expect(serialized).not.toContain(PHYSIQUE_VAULT_INDEX_KEY);
    expect(serialized).not.toContain('October baseline');
    expect(serialized).not.toContain('November check-in');
    for (const entry of allEntries) {
      expect(serialized).not.toContain(entry.id);
      expect(serialized).not.toContain(entry.localFilePath);
    }
  }
  // A manually poisoned bundle is caught.
  await expect(
    assertNoPhysiqueLeak({ ...bundle, extra: `${VAULT_DIR}leak.jpg` }),
  ).rejects.toBeInstanceOf(PhysiqueLeakError);

  // Delete one entry works, then wipe the whole vault permanently.
  const deletable = await addPhysiqueEntry({
    sourceUri: tempPhoto(),
    angle: 'front',
    takenAt: '2026-11-25T01:00:00.000Z',
  });
  expect(await deletePhysiqueEntry(deletable.id)).toBe(true);
  expect(await deletePhysiqueEntry(deletable.id)).toBe(false);

  await wipePhysiqueVault();
  expect(await listPhysiqueEntries()).toEqual([]);
  expect(await listPhysiqueMonths()).toEqual([]);
  expect(mockKeychain.has(PHYSIQUE_VAULT_INDEX_KEY)).toBe(false);
  expect(mockDirs.has(VAULT_DIR)).toBe(false);
  expect(Array.from(mockFiles).some((file) => file.startsWith(VAULT_DIR))).toBe(false);
});

/* -------------------------------------------------------------------------- */
/* US-15 — Weight Trend & Smart Daily Target / Adaptive TDEE                  */
/* -------------------------------------------------------------------------- */

test('US-15: 14-day steady cut smooths weight trend and adjusts adaptive daily target', async () => {
  const repo = new InMemoryRepository();
  const noise = [0.1, -0.15, 0.05, 0.12, -0.08, 0.06, -0.12, 0.09, -0.05, 0.11, -0.1, 0.04, -0.06, 0.08];
  const startDateKey = '2026-11-01';
  const dateKeys: string[] = [];
  const weights: number[] = [];

  for (let day = 0; day < 14; day += 1) {
    const dateKey = addDaysToDateKey(startDateKey, day);
    dateKeys.push(dateKey);
    const weightKg = Math.round((80 - 0.07 * day + noise[day]) * 10) / 10;
    weights.push(weightKg);
    await upsertWeightLog(weightKg, dateKey);

    // Three meals totalling 1800 kcal each day (450 + 650 + 700).
    const mealTemplates: Array<{
      mealType: MealLog['mealType'];
      title: string;
      totalCalories: number;
      totalProteinG: number;
      totalCarbsG: number;
      totalFatG: number;
    }> = [
      { mealType: 'breakfast', title: 'Kaya Toast Set', totalCalories: 450, totalProteinG: 16, totalCarbsG: 52, totalFatG: 20 },
      { mealType: 'lunch', title: 'Chicken Rice', totalCalories: 650, totalProteinG: 32, totalCarbsG: 80, totalFatG: 20 },
      { mealType: 'dinner', title: 'Cai Fan', totalCalories: 700, totalProteinG: 35, totalCarbsG: 85, totalFatG: 22 },
    ];
    for (const template of mealTemplates) {
      const meal: MealLog = {
        ...template,
        id: `us15-${day}-${template.mealType}`,
        loggedAt: `${dateKey}T${
          template.mealType === 'dinner' ? '11' : template.mealType === 'lunch' ? '04' : '00'
        }:00:00.000Z`,
        dateKey,
        uncertaintyPct: 8,
        aiProvider: 'local_heuristic',
        aiModel: LOCAL_HEURISTIC_MODEL,
        items: [],
      };
      await repo.saveMeal(meal);
    }
  }

  const persisted = (await listWeightLogs()).filter((entry) => entry.dateKey >= startDateKey);
  expect(persisted).toHaveLength(14);
  expect(persisted.map((entry) => entry.weightKg)).toEqual(weights);

  // EMA smooths water-weight spikes: trend change never exceeds raw change.
  const ema = computeEmaTrend(persisted);
  expect(ema).toHaveLength(14);
  expect(ema[0].trendKg).toBe(weights[0]);
  const rawDeltas = weights.slice(1).map((w, i) => Math.abs(w - weights[i]));
  const trendDeltas = ema.slice(1).map((point, i) => Math.abs(point.trendKg - ema[i].trendKg));
  expect(Math.max(...trendDeltas)).toBeLessThan(Math.max(...rawDeltas));
  expect(ema[ema.length - 1].trendKg).not.toBe(ema[ema.length - 1].rawKg);
  expect(ema.every((point, index) => index === 0 || point.trendKg <= ema[index - 1].trendKg)).toBe(true);

  const dailyIntakes: Array<{ dateKey: string; calories: number }> = [];
  for (const dateKey of dateKeys) {
    const summary = await repo.getDailySummary(dateKey);
    expect(summary.totalCalories).toBe(1800);
    dailyIntakes.push({ dateKey, calories: summary.totalCalories });
  }

  const estimate = computeAdaptiveTdee({
    weights: persisted,
    dailyIntakes,
    baselineTdeeKcal: 2400,
    targetWeeklyRateKg: -0.5,
  });
  expect(estimate.daysLogged).toBe(14);
  expect(estimate.confidence).toBe('confident');
  expect(estimate.latestWeightKg).toBe(weights[13]);
  expect(estimate.trendWeightKg).toBeCloseTo(79.32, 2);
  expect(estimate.weeklyWeightDeltaKg).toBe(-0.5);
  expect(estimate.avgDailyIntakeKcal).toBe(1800);
  expect(estimate.estimatedTdeeKcal).toBe(2325);
  expect(estimate.suggestedDailyKcal).toBe(1775);
  expect(estimate.suggestedDailyKcal).toBe(
    Math.max(1200, Math.round((estimate.estimatedTdeeKcal ?? 0) + (-0.5 * 7700) / 7)),
  );
  expect(estimate.summaryText).toMatch(/losing 0\.5 kg\/week/);
  expect(estimate.summaryText).toContain('Aim for 1775 kcal/day');

  // Apply the smart daily target to persisted goals.
  const goals = await repo.getGoals();
  await repo.saveGoals({ ...goals, caloriesKcal: estimate.suggestedDailyKcal ?? goals.caloriesKcal });
  expect((await repo.getGoals()).caloriesKcal).toBe(1775);

  // Calibrating state when too few logs exist.
  const calibrating: AdaptiveTdeeEstimate = computeAdaptiveTdee({
    weights: persisted.slice(0, 3),
    dailyIntakes: dailyIntakes.slice(0, 2),
    baselineTdeeKcal: 2400,
    targetWeeklyRateKg: -0.5,
  });
  expect(calibrating.confidence).toBe('calibrating');
  expect(calibrating.suggestedDailyKcal).toBeNull();
  expect(calibrating.summaryText).toMatch(/Calibrating/);

  for (const dateKey of dateKeys) {
    await deleteWeightLog(dateKey);
  }
  expect((await listWeightLogs()).filter((entry) => entry.dateKey >= startDateKey)).toEqual([]);
});

/* -------------------------------------------------------------------------- */
/* US-16 — Coach Chat persistent memory + compaction                          */
/* -------------------------------------------------------------------------- */

test('US-16: Coach remembers lactose intolerance/BFT Tuesdays and compacts 16 turns', async () => {
  const offlineFetch = jest.fn(async () => {
    throw new Error('local_fallback must not hit the network');
  });
  const logHabit = jest.fn(async (habit: string, delta: number = 1) => ({
    habitId: habit,
    count: delta,
    targetCount: 8,
  }));
  const getDailySummary = jest.fn(async (dateKey?: string) => ({
    dateKey: dateKey ?? '2026-12-21',
    totalCalories: 1450,
    totalProteinG: 98,
    totalCarbsG: 150,
    totalFatG: 50,
    remainingCalories: 550,
    mealCount: 3,
    goals: { caloriesKcal: 2000, proteinG: 140 },
  }));
  const updateGoals = jest.fn(async (updates: Record<string, unknown>) => updates);

  const remembered = await sendCoachMessage({
    mode: 'local_fallback',
    text: "Remember I'm lactose intolerant and train BFT on Tuesdays",
    now: SGT_NOW,
    fetchImpl: offlineFetch,
    toolDeps: { logHabit, getDailySummary, updateGoals },
  });
  expect(offlineFetch).not.toHaveBeenCalled();
  expect(remembered.providerUsed).toBe('local_fallback');
  expect(remembered.reply).toContain('Got it');
  expect(remembered.reply).toContain("I'm lactose intolerant and train BFT on Tuesdays");
  expect(remembered.toolActions).toEqual([
    expect.objectContaining({ tool: 'save_memory', ok: true }),
  ]);

  const afterFact = await loadCoachMemory();
  expect(afterFact.facts).toHaveLength(1);
  expect(afterFact.facts[0]).toMatchObject({
    category: 'allergy',
    content: "I'm lactose intolerant and train BFT on Tuesdays",
  });

  const prompts = [
    'hello',
    'how am I doing?',
    'what should I eat?',
    'drank 1 glass of water',
    'set my goal to 1800 calories',
    'what can you do?',
    'how am I doing?',
    'drank 2 glasses of water',
    'what should I eat?',
    'hello again',
    'drank 1 glass of water',
    'how am I doing?',
    'what should I eat?',
    'set my goal to 1900 calories',
    'hello',
    'drank 2 glasses of water',
  ];
  expect(prompts).toHaveLength(16);

  let lastReply = '';
  const messageCountsAfterTurns: number[] = [];
  for (const prompt of prompts) {
    const turn = await sendCoachMessage({
      mode: 'local_fallback',
      text: prompt,
      now: SGT_NOW,
      fetchImpl: offlineFetch,
      toolDeps: { logHabit, getDailySummary, updateGoals },
    });
    expect(turn.reply.length).toBeGreaterThan(0);
    // Automatic compaction triggers once history exceeds 14 messages.
    expect(turn.updatedMemory.messages.length).toBeLessThanOrEqual(14);
    messageCountsAfterTurns.push(turn.updatedMemory.messages.length);
    lastReply = turn.reply;
  }
  expect(lastReply).toContain('2/8');
  expect(offlineFetch).not.toHaveBeenCalled();
  // History crossed the 14-message threshold, compacted, grew again and compacted.
  expect(Math.max(...messageCountsAfterTurns)).toBeGreaterThan(10);
  expect(messageCountsAfterTurns.filter((count) => count === 10).length).toBeGreaterThanOrEqual(2);

  const memory = await loadCoachMemory();
  expect(memory.messages.length).toBeLessThanOrEqual(10);
  expect(memory.messages).toHaveLength(10);
  expect(memory.rollingSummary.length).toBeGreaterThan(0);
  expect(memory.rollingSummary.length).toBeLessThanOrEqual(800);
  expect(memory.facts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        category: 'allergy',
        content: "I'm lactose intolerant and train BFT on Tuesdays",
      }),
    ]),
  );

  const promptBlock = buildCoachMemoryPrompt(memory);
  expect(promptBlock).toContain("[allergy] I'm lactose intolerant and train BFT on Tuesdays");
  expect(promptBlock).toContain('Earlier conversation summary');
  expect(memory.messages.some((message) => message.role === 'user')).toBe(true);
  expect(memory.messages.some((message) => message.role === 'assistant')).toBe(true);

  // Dedupe saving the same fact twice instead of duplicating.
  const duplicate = await saveCoachFact('allergy', "I'm lactose intolerant and train BFT on Tuesdays");
  const afterDuplicate = await loadCoachMemory();
  expect(afterDuplicate.facts).toHaveLength(1);
  expect(afterDuplicate.facts[0].id).toBe(duplicate.id);
});

/* -------------------------------------------------------------------------- */
/* US-17 — Coach Chat tool calling via Gemini 3.5-flash-lite BYOK             */
/* -------------------------------------------------------------------------- */

test('US-17: Gemini 3.5-flash-lite BYOK falls back from 404, logs meal and checks day', async () => {
  expect(DEFAULT_GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
  expect(DEFAULT_GEMINI_LITE_MODEL).toBe('gemini-3.5-flash-lite');

  const repo = new InMemoryRepository();
  const logMeal = jest.fn(makeCoachLogMeal(repo));
  const getDailySummary = jest.fn(async (dateKey?: string) =>
    repo.getDailySummary(dateKey ?? '2026-12-21'),
  );

  const fetchMock = jest.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    const callNumber = fetchMock.mock.calls.length;
    if (callNumber === 1) {
      expect(url).toContain('/models/gemini-2.5-flash:generateContent');
      return jsonResponse(
        {
          error: {
            code: 404,
            message:
              'This model models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite',
          },
        },
        404,
      );
    }
    if (callNumber === 2) {
      expect(url).toContain('/models/gemini-3.5-flash-lite:generateContent');
      return jsonResponse(
        geminiCompletion({
          functionCalls: [
            {
              name: 'log_meal',
              args: {
                title: 'Roasted chicken rice',
                meal_type: 'lunch',
                date_key: '2026-12-21',
                items: [
                  {
                    name: 'Roasted chicken rice',
                    matchedFoodId: 'hpb_F05100112',
                    source: 'hpb_sg_foodid',
                    calories: 643,
                    proteinG: 29.7,
                    carbsG: 81.9,
                    fatG: 18.9,
                    grams: 361,
                  },
                ],
              },
            },
            { name: 'get_daily_summary', args: { date_key: '2026-12-21' } },
          ],
        }),
      );
    }
    expect(url).toContain('/models/gemini-3.5-flash-lite:generateContent');
    return jsonResponse(
      geminiCompletion({
        text: 'Logged your roasted chicken rice — 643 kcal and 29.7g protein. You have 643 kcal logged today.',
      }),
    );
  });

  const result = await sendCoachMessage({
    mode: 'gemini_byok',
    text: 'Log my roasted chicken rice for lunch',
    geminiApiKey: 'test-gemini-key',
    geminiModel: 'gemini-2.5-flash',
    now: SGT_NOW,
    fetchImpl: fetchMock,
    toolDeps: { logMeal, getDailySummary },
  });

  expect(fetchMock).toHaveBeenCalledTimes(3);
  const urls = fetchMock.mock.calls.map((call) => call[0]);
  expect(urls[0]).toContain('/models/gemini-2.5-flash:generateContent');
  expect(urls[1]).toContain('/models/gemini-3.5-flash-lite:generateContent');
  expect(urls[2]).toContain('/models/gemini-3.5-flash-lite:generateContent');

  for (const call of fetchMock.mock.calls) {
    const headers = call[1]?.headers as Record<string, string>;
    expect(headers['x-goog-api-key']).toBe('test-gemini-key');
    expect(headers['Content-Type']).toBe('application/json');
  }
  const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
    tools: Array<{ functionDeclarations: Array<{ name: string }> }>;
    systemInstruction: { parts: Array<{ text: string }> };
  };
  expect(firstBody.systemInstruction.parts[0].text).toContain('Kaki');
  expect(firstBody.tools[0].functionDeclarations.map((decl) => decl.name)).toEqual(
    expect.arrayContaining(['log_meal', 'get_daily_summary', 'save_memory']),
  );

  const thirdBody = JSON.parse(String(fetchMock.mock.calls[2][1]?.body)) as {
    contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
  };
  const functionResponses = thirdBody.contents
    .flatMap((content) => content.parts)
    .map((part) => (part.functionResponse as { name: string; response: Record<string, unknown> } | undefined))
    .filter((value): value is { name: string; response: Record<string, unknown> } => Boolean(value));
  expect(functionResponses.map((entry) => entry.name)).toEqual(['log_meal', 'get_daily_summary']);
  expect(functionResponses[0].response.ok).toBe(true);
  expect(String(functionResponses[0].response.summary)).toContain('Logged "Roasted chicken rice"');
  expect(String(functionResponses[0].response.summary)).toContain('643 kcal');
  expect(functionResponses[1].response.ok).toBe(true);
  expect(String(functionResponses[1].response.summary)).toContain('Daily summary for 2026-12-21');
  expect(String(functionResponses[1].response.summary)).toContain('643 kcal');

  expect(logMeal).toHaveBeenCalledTimes(1);
  expect(logMeal).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'Roasted chicken rice',
      mealType: 'lunch',
      dateKey: '2026-12-21',
    }),
  );
  expect(getDailySummary).toHaveBeenCalledWith('2026-12-21');

  const savedMeals = await repo.getMealsByDate('2026-12-21');
  expect(savedMeals).toHaveLength(1);
  expect(savedMeals[0]).toMatchObject({
    title: 'Roasted chicken rice',
    mealType: 'lunch',
    totalCalories: 643,
    totalProteinG: 29.7,
  });
  expect((await repo.getDailySummary('2026-12-21')).totalCalories).toBe(643);

  expect(result.providerUsed).toBe('gemini_byok');
  expect(result.reply).toContain('643 kcal');
  expect(result.reply).toContain('29.7g protein');
  expect(result.toolActions).toEqual([
    expect.objectContaining({ tool: 'log_meal', ok: true }),
    expect.objectContaining({ tool: 'get_daily_summary', ok: true }),
  ]);
  expect(result.toolActions[0].summary).toContain('Logged "Roasted chicken rice"');
  expect(result.toolActions[1].summary).toContain('Daily summary for 2026-12-21');
  expect(result.updatedMemory.messages).toHaveLength(2);
  expect(result.updatedMemory.messages[1].toolActions).toHaveLength(2);
});

/* -------------------------------------------------------------------------- */
/* US-18 — Coach Chat cloud trial proxy + spend cap enforcement               */
/* -------------------------------------------------------------------------- */

test('US-18: Cloud proxy uses Bearer session token, executes tools, and handles 429 gracefully', async () => {
  const repo = new InMemoryRepository();
  const logMeal = jest.fn(makeCoachLogMeal(repo));
  const rawOpenRouterKey = 'sk-or-v1-SUPERSECRET-openrouter';
  const rawOpenCodeKey = 'ocg-SUPERSECRET-opencode';

  await setCloudSessionToken('ck_live_cloud_proxy');

  const fetchMock = jest.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    if (fetchMock.mock.calls.length === 1) {
      return jsonResponse(
        openAiCompletion(null, [
          {
            id: 'call_cloud_log_meal',
            name: 'log_meal',
            arguments: {
              title: 'Chicken rice',
              meal_type: 'lunch',
              date_key: '2026-12-21',
              items: [
                {
                  name: 'Roasted chicken rice',
                  matchedFoodId: 'hpb_F05100112',
                  source: 'hpb_sg_foodid',
                  calories: 643,
                  proteinG: 29.7,
                  carbsG: 81.9,
                  fatG: 18.9,
                },
              ],
            },
          },
        ]),
      );
    }
    return jsonResponse(openAiCompletion('Logged your chicken rice — 643 kcal. Nice protein pick!'));
  });

  const result = await sendCoachMessage({
    mode: 'cloud_proxy',
    text: 'log chicken rice for lunch',
    now: SGT_NOW,
    fetchImpl: fetchMock,
    toolDeps: { logMeal },
  });

  expect(fetchMock).toHaveBeenCalledTimes(2);
  for (const call of fetchMock.mock.calls) {
    expect(call[0]).toBe(`${DEFAULT_CONVEX_SITE_URL}/ai/chat`);
    const headers = (call[1]?.headers ?? {}) as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer ck_live_cloud_proxy');
    expect(JSON.stringify(headers)).not.toContain(rawOpenRouterKey);
    expect(JSON.stringify(headers)).not.toContain(rawOpenCodeKey);
    expect(JSON.stringify(headers)).not.toContain('sk-or-v1-');
    expect(String(call[1]?.body ?? '')).not.toContain(rawOpenRouterKey);
    expect(String(call[1]?.body ?? '')).not.toContain(rawOpenCodeKey);
  }
  const firstBody = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)) as {
    stream: boolean;
    tools: unknown[];
    messages: Array<Record<string, unknown>>;
  };
  expect(firstBody.stream).toBe(false);
  expect(firstBody.tools.length).toBeGreaterThan(0);
  expect(firstBody.messages[0].role).toBe('system');
  expect(String(firstBody.messages[0].content)).toContain('Kaki');
  expect(firstBody.messages[firstBody.messages.length - 1]).toMatchObject({
    role: 'user',
    content: 'log chicken rice for lunch',
  });

  const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as {
    messages: Array<Record<string, unknown>>;
  };
  const toolMessage = secondBody.messages.find((message) => message.role === 'tool');
  expect(toolMessage).toMatchObject({
    role: 'tool',
    tool_call_id: 'call_cloud_log_meal',
    name: 'log_meal',
  });
  const toolPayload = JSON.parse(String(toolMessage?.content)) as {
    ok: boolean;
    summary: string;
  };
  expect(toolPayload.ok).toBe(true);
  expect(toolPayload.summary).toContain('Logged "Chicken rice"');

  expect(logMeal).toHaveBeenCalledTimes(1);
  expect((await repo.getDailySummary('2026-12-21')).totalCalories).toBe(643);
  expect(result.providerUsed).toBe('cloud_proxy');
  expect(result.reply).toContain('643 kcal');
  expect(result.toolActions).toEqual([
    expect.objectContaining({ tool: 'log_meal', ok: true }),
  ]);

  // 429 spend-cap reached -> friendly offline fallback, never crashes.
  await setCloudSessionToken('ck_live_cloud_proxy_capped');
  const capFetch = jest.fn(async (_url: string, _init?: RequestInit) =>
    jsonResponse({ error: 'AI chat quota exceeded', reason: 'spend_cap_reached', tier: 'byok_free' }, 429),
  );
  const capped = await sendCoachMessage({
    mode: 'cloud_proxy',
    text: 'hello',
    now: SGT_NOW,
    fetchImpl: capFetch,
    toolDeps: {},
  });
  expect(capFetch).toHaveBeenCalledTimes(1);
  const capHeaders = (capFetch.mock.calls[0][1]?.headers ?? {}) as Record<string, string>;
  expect(capHeaders.Authorization).toBe('Bearer ck_live_cloud_proxy_capped');
  expect(capped.providerUsed).toBe('local_fallback');
  expect(capped.spendWarning).toContain('spend cap');
  expect(capped.reply.length).toBeGreaterThan(0);
  expect(capped.reply.toLowerCase()).toContain('kaki');
  expect(capped.toolActions).toEqual([]);

  // 429 trial expired -> friendly trial message with local answer.
  await setCloudSessionToken('ck_live_cloud_proxy_trial_expired');
  const expiredFetch = jest.fn(async (_url: string, _init?: RequestInit) =>
    jsonResponse({ error: 'AI chat quota exceeded', reason: 'trial_expired', tier: 'byok_free' }, 429),
  );
  const getDailySummary = jest.fn(async (dateKey?: string) =>
    repo.getDailySummary(dateKey ?? '2026-12-21'),
  );
  const expired = await sendCoachMessage({
    mode: 'cloud_proxy',
    text: 'how am I doing?',
    now: SGT_NOW,
    fetchImpl: expiredFetch,
    toolDeps: { getDailySummary },
  });
  expect(expiredFetch).toHaveBeenCalledTimes(1);
  expect(expired.providerUsed).toBe('local_fallback');
  expect(expired.spendWarning).toContain('trial');
  expect(expired.spendWarning).toContain('3-day free trial');
  expect(expired.reply).toContain('643 kcal');
  expect(expired.toolActions).toEqual([
    expect.objectContaining({ tool: 'get_daily_summary', ok: true }),
  ]);
});

/* -------------------------------------------------------------------------- */
/* US-19 — OpenRouter BYOK monthly scan cap enforcement                       */
/* -------------------------------------------------------------------------- */

test('US-19: OpenRouter BYOK cap of 2 allows scans 1-2 via deepseek-v4.1-flash and blocks scan 3 locally', async () => {
  expect(COACH_DEFAULT_OPENROUTER_MODEL).toBe('deepseek/deepseek-v4.1-flash');

  await setDeveloperModeEnabled(true);
  expect(await getDeveloperModeEnabled()).toBe(true);
  await setOpenRouterApiKey('  sk-or-v1-user-byok  ');
  expect(await getOpenRouterApiKey()).toBe('sk-or-v1-user-byok');
  await setOpenRouterMonthlyScanCap(2);
  expect(await getOpenRouterMonthlyScanCap()).toBe(2);

  const decDate = new Date('2026-12-21T04:00:00.000Z');
  expect(await getOpenRouterQuotaStatus(decDate)).toMatchObject({
    cap: 2,
    used: 0,
    remaining: 2,
    exceeded: false,
  });

  const fetchMock = jest.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body)) as { model: string; stream: boolean };
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(body.model).toBe('deepseek/deepseek-v4.1-flash');
    expect(body.stream).toBe(true);
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-or-v1-user-byok');
    return streamResponse(textSse(FINAL_MEAL_JSON));
  });

  const input = { text: 'roasted chicken rice', mealType: 'lunch' as const, now: SGT_NOW };
  const noop = () => undefined;

  // Scan 1
  const fields1 = await getOpenRouterByokAnalyzerFields(decDate);
  expect(fields1).not.toBeNull();
  expect(fields1).toMatchObject({
    openRouterByokKey: 'sk-or-v1-user-byok',
    openRouterMonthlyCap: 2,
    openRouterScansUsed: 0,
  });
  const scan1 = await analyzeMealStream(
    input,
    { mode: 'openrouter_paid', ...fields1!, fetchImpl: fetchMock },
    {},
    noop,
  );
  expect(scan1.aiProvider).toBe('openrouter_paid');
  expect(scan1.aiModel).toBe('deepseek/deepseek-v4.1-flash');
  expect(scan1.totalCalories).toBe(643);
  expect((await getOpenRouterQuotaStatus(decDate)).used).toBe(1);

  // Scan 2 (last allowed)
  const fields2 = await getOpenRouterByokAnalyzerFields(decDate);
  expect(fields2?.openRouterScansUsed).toBe(1);
  const scan2 = await analyzeMealStream(
    input,
    { mode: 'openrouter_paid', ...fields2!, fetchImpl: fetchMock },
    {},
    noop,
  );
  expect(scan2.items[0].matchedFoodId).toBe('hpb_F05100112');
  expect(await getOpenRouterQuotaStatus(decDate)).toEqual({
    monthKey: '2026-12',
    cap: 2,
    used: 2,
    remaining: 0,
    exceeded: true,
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const scanHeaders = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
  expect(scanHeaders.apikey).toBeUndefined();
  expect(scanHeaders.Authorization).toBe('Bearer sk-or-v1-user-byok');

  // Scan 3 blocked locally before any network call.
  const fields3 = await getOpenRouterByokAnalyzerFields(decDate);
  expect(fields3?.openRouterScansUsed).toBe(2);
  const events: StreamEvent[] = [];
  await expect(
    analyzeMealStream(
      input,
      { mode: 'openrouter_paid', ...fields3!, fetchImpl: fetchMock },
      {},
      (event) => events.push(event),
    ),
  ).rejects.toMatchObject({
    code: 'byok_monthly_cap_reached',
    provider: 'openrouter_byok',
    quotaExceeded: true,
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(events[events.length - 1]).toMatchObject({ type: 'error' });
  expect(String(events[events.length - 1].type === 'error' ? (events[events.length - 1] as { message: string }).message : '')).toMatch(
    /all 2 OpenRouter scans for this month/i,
  );
  const attempts = await incrementOpenRouterByokScan(decDate);
  expect(attempts).toMatchObject({ used: 2, remaining: 0, exceeded: true });
});

/* -------------------------------------------------------------------------- */
/* US-20 — Full data export -> wipe -> import round-trip                      */
/* -------------------------------------------------------------------------- */

test('US-20: Full JSON/CSV export, wipe and re-import restores everything with zero vault leak', async () => {
  const repo = new InMemoryRepository();
  const goals = {
    ...DEFAULT_GOALS,
    caloriesKcal: 1850,
    proteinG: 150,
    carbsG: 190,
    fatG: 60,
    waterMl: 2800,
    goalMode: 'cut' as const,
  };
  await repo.saveGoals(goals);

  const itemA: MealItem = {
    id: 'item-a',
    name: 'Sweet & Sour Pork, small',
    matchedFoodId: 'hpb_F06100049',
    portionLabel: '1 scoop',
    portionMultiplier: 1,
    grams: 120,
    calories: 310,
    proteinG: 13,
    carbsG: 28,
    fatG: 16,
    source: 'hpb_sg_foodid',
    sourceLabel: 'HPB SG Food ID',
    confidence: 0.82,
    uncertaintyPct: 8,
  };
  const itemB: MealItem = {
    id: 'item-b',
    name: 'Kai Lan "Oyster" Sauce',
    matchedFoodId: 'hpb_F14010016',
    portionLabel: '1 cup',
    portionMultiplier: 1,
    grams: 100,
    calories: 13,
    proteinG: 1.5,
    carbsG: 2,
    fatG: 0.2,
    source: 'hpb_sg_foodid',
    sourceLabel: 'HPB SG Food ID',
    confidence: 0.82,
    uncertaintyPct: 8,
  };
  const mealA: MealLog = {
    id: 'meal-us20-a',
    loggedAt: '2026-12-20T04:00:00.000Z',
    dateKey: '2026-12-20',
    mealType: 'lunch',
    title: 'Cai Fan, "Shiok" Plate',
    notes: 'Extra chilli\nNo gravy',
    totalCalories: 323,
    totalProteinG: 14.5,
    totalCarbsG: 30,
    totalFatG: 16.2,
    uncertaintyPct: 8,
    aiProvider: 'local_heuristic',
    aiModel: LOCAL_HEURISTIC_MODEL,
    items: [itemA, itemB],
  };
  const mealB: MealLog = {
    id: 'meal-us20-b',
    loggedAt: '2026-12-21T00:15:00.000Z',
    dateKey: '2026-12-21',
    mealType: 'breakfast',
    title: 'Kaya Toast Set',
    totalCalories: 450,
    totalProteinG: 16,
    totalCarbsG: 52,
    totalFatG: 20,
    uncertaintyPct: 8,
    aiProvider: 'local_heuristic',
    aiModel: LOCAL_HEURISTIC_MODEL,
    items: [],
  };
  await repo.saveMeal(mealA);
  await repo.saveMeal(mealB);

  await repo.saveHabit({
    id: 'habit-gym',
    name: 'Gym Session',
    icon: '🏋️',
    targetCount: 1,
    unit: 'session',
    color: '#8B5CF6',
    sortOrder: 10,
    archived: false,
  });
  await repo.toggleOrIncrementHabit('habit-water', '2026-12-21', 8);
  await repo.toggleOrIncrementHabit('habit-no-sugar', '2026-12-21', 1);
  await repo.toggleOrIncrementHabit('habit-gym', '2026-12-21', 1);
  await repo.toggleOrIncrementHabit('habit-meals', '2026-12-21', 3);

  const workoutStub: WorkoutLogStub = {
    id: 'workout-us20',
    loggedAt: '2026-12-20T10:00:00.000Z',
    dateKey: '2026-12-20',
    title: 'HYROX Simulation',
    activityType: 'other',
    durationMin: 85,
    caloriesBurned: 720,
    exercisesJson: JSON.stringify({ stations: 8, notes: 'Men Open loads' }),
  };

  // InMemoryRepository only ingests workouts via importBundle, so seed the
  // workout row through a bundle round-trip before exporting everything.
  const seed: ExportBundle = await repo.exportAllData();
  seed.workouts = [workoutStub];
  await repo.importBundle(seed);

  // Private physique vault entry that MUST NOT appear in exports.
  const privateEntry = await addPhysiqueEntry({
    sourceUri: tempPhoto(),
    angle: 'front',
    weightKg: 79.5,
    waistCm: 85,
    note: 'Private vault note',
    takenAt: '2026-12-20T01:00:00.000Z',
  });

  const exported = await repo.exportAllData();
  expect(exported.schemaVersion).toBe('1.0.0');
  expect(exported.app).toBe('CalorieKaki');
  expect(exported.goals).toEqual(goals);
  expect(exported.meals).toHaveLength(2);
  expect(exported.habits).toHaveLength(5);
  expect(exported.habitLogs).toHaveLength(4);
  expect(exported.workouts).toEqual([workoutStub]);

  const json = exportBundleToJson(exported);
  expect(JSON.parse(json)).toEqual(exported);
  const csv = exportMealsToCsv(exported.meals);

  // RFC-4180 CSV: header, quoted commas/quotes and exact parsed fields.
  const rows = parseCsv(csv);
  expect(rows).toHaveLength(3);
  expect(rows[0]).toEqual([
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
  ]);
  for (const row of rows) {
    expect(row).toHaveLength(10);
  }
  expect(rows[1][2]).toBe('Cai Fan, "Shiok" Plate');
  expect(rows[1][3]).toBe('Sweet & Sour Pork, small; Kai Lan "Oyster" Sauce');
  expect(rows[1][4]).toBe('323');
  expect(rows[2][2]).toBe('Kaya Toast Set');
  expect(csv).toContain('"Cai Fan, ""Shiok"" Plate"');
  expect(csv).toContain('"Sweet & Sour Pork, small; Kai Lan ""Oyster"" Sauce"');
  expect(csv.split('\r\n')).toHaveLength(3);

  // Zero physique vault leakage in JSON and CSV.
  await expect(assertNoPhysiqueLeak(exported)).resolves.toBeUndefined();
  await expect(assertNoPhysiqueLeak(json)).resolves.toBeUndefined();
  await expect(assertNoPhysiqueLeak(csv)).resolves.toBeUndefined();
  for (const serialized of [json, csv]) {
    expect(serialized.toLowerCase()).not.toContain('physique');
    expect(serialized).not.toContain(privateEntry.id);
    expect(serialized).not.toContain(privateEntry.localFilePath);
    expect(serialized).not.toContain('Private vault note');
  }

  // Wipe the local repository completely.
  await repo.wipeAllLocalData();
  expect(await repo.getMealsByDate('2026-12-20')).toEqual([]);
  expect(await repo.getMealsRange('2026-01-01', '2026-12-31')).toEqual([]);
  expect(await repo.listHabits()).toEqual([]);
  expect(await repo.getHabitLogsByDate('2026-12-21')).toEqual([]);
  expect(await repo.getGoals()).toEqual(DEFAULT_GOALS);
  const wiped = await repo.exportAllData();
  expect(wiped.meals).toEqual([]);
  expect(wiped.habits).toEqual([]);
  expect(wiped.habitLogs).toEqual([]);
  expect(wiped.workouts).toEqual([]);
  // Wiping diary data does not touch the separate on-device vault.
  expect(await listPhysiqueEntries()).toHaveLength(1);

  // Re-import the JSON backup and verify 100% lossless restoration.
  const restoredBundle = JSON.parse(json) as ExportBundle;
  await repo.importBundle(restoredBundle);
  const after = await repo.exportAllData();
  expect(after.goals).toEqual(exported.goals);
  expect(after.meals).toEqual(exported.meals);
  expect(after.habits).toEqual(exported.habits);
  expect(after.habitLogs).toEqual(exported.habitLogs);
  expect(after.workouts).toEqual(exported.workouts);
  expect(after.meals[0].notes).toBe('Extra chilli\nNo gravy');
  expect(after.meals[0].items).toEqual([itemA, itemB]);
  expect(await repo.getDailySummary('2026-12-20')).toMatchObject({
    totalCalories: 323,
    totalProteinG: 14.5,
    mealCount: 1,
  });
  expect(await repo.getDailySummary('2026-12-21')).toMatchObject({
    totalCalories: 450,
    mealCount: 1,
  });
  expect(await repo.getHabitStreak('habit-water', '2026-12-21')).toBe(1);
  expect(await repo.getHabitStreak('habit-no-sugar', '2026-12-21')).toBe(1);
  expect(await repo.getHabitStreak('habit-gym', '2026-12-21')).toBe(1);
  await expect(assertNoPhysiqueLeak(after)).resolves.toBeUndefined();

  // Final vault cleanup leaves no on-device photo or index behind.
  await wipePhysiqueVault();
  expect(await listPhysiqueEntries()).toEqual([]);
  expect(mockKeychain.has(PHYSIQUE_VAULT_INDEX_KEY)).toBe(false);
});
