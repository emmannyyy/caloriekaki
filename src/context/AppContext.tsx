import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';
import type { AnalyzerConfig } from '../ai/analyzer';
import type { ToolDependencies } from '../ai/tools';
import { photoPicks, scanQueue } from '../services/scanQueueStore';
import { deleteAllMealPhotos, initMealPhotos, keepMealPhoto } from '../services/mealPhotos';
import { inferSgtMealType } from '../ai/prompts';
import { AI_PLAN_IDS, type AiPlanKey } from '../ai/aiPlans';
import {
  addDaysToDateKey,
  ExpoSqliteRepository,
  getSgtClock,
  getSgtDateKey,
  InMemoryRepository,
  type StorageAdapter,
} from '../db/repository';
import { DEFAULT_GOALS, DEFAULT_HABITS } from '../db/schema';
import {
  createDefaultWorkoutRepo,
  InMemoryWorkoutRepo,
  type WorkoutRepo,
} from '../db/workoutRepo';
import {
  computeAdaptiveTdee,
  clearWeightLogs,
  listWeightLogs,
  upsertWeightLog,
  type AdaptiveTdeeEstimate,
  type WeightLogEntry,
} from '../services/adaptiveTdee';
import { proveThisPhone } from '../services/appAttest';
import { lookupBarcode } from '../services/barcode';
import {
  DEFAULT_CONVEX_SITE_URL,
  ensureCloudSession,
  fetchCloudUsage,
  type CloudUsage,
  deleteCloudData,
} from '../services/cloudSession';
import {
  exportAndShareFile,
  exportBundleToJson,
  exportMealsToCsv,
} from '../services/exportData';
import { getSgFoodStats, lookupChainMenu, searchSgFoodDb } from '../services/foodSearch';
import {
  getFrequentMeals,
  type FrequentMealSuggestion,
} from '../services/frequentMeals';
import {
  clearMyFoodsData,
  deleteMyFood as removeMyFood,
  listLastAmounts,
  listMyFoods,
  recordLastAmount,
  saveMyFood as persistMyFood,
  updateMyFood as modifyMyFood,
  type LastAmountEntry,
  type MyFoodInput,
} from '../services/myFoods';
import type { PortionChoice } from '../services/portionMath';
import { getReminderPermission, scheduleMealReminders } from '../services/notifications';
import {
  clearAllSecureKeys,
  DEFAULT_OPENROUTER_MONTHLY_SCAN_CAP,
  getCloudSessionToken,
  getCloudUserKey,
  getDeepseekApiKey,
  getDeveloperModeEnabled,
  getExpenseTrackingEnabled,
  getTrackByHandEnabled,
  getGeminiApiKey,
  getAiPlanSettings,
  getMcpApiToken,
  getOpenRouterApiKey,
  getOpenRouterByokAnalyzerFields,
  getOpenRouterMonthlyScanCap,
  getOpenRouterQuotaStatus,
  clearPreferredProvider,
  getPreferredProvider,
  getSubscriptionPlan,
  getTrialScansUsed,
  getUserBiometrics,
  getUserTier,
  removeOpenRouterApiKey,
  setDeepseekApiKey,
  setDeveloperModeEnabled,
  setExpenseTrackingEnabled as persistExpenseTrackingEnabled,
  setTrackByHandEnabled as persistTrackByHandEnabled,
  setGeminiApiKey,
  saveAiPlanSettings,
  setMcpApiToken,
  removeMcpApiToken,
  tightenStoredKeys,
  type AiPlanSettings,
  setOpenRouterApiKey,
  setOpenRouterMonthlyScanCap,
  setPreferredProvider,
  setSubscriptionPlan,
  setTrialScansUsed,
  setUserBiometrics,
  setUserTier,
  type OpenRouterByokAnalyzerFields,
  type SubscriptionPlan,
  type UserTier,
} from '../services/secureKeys';
import { computeJourney, type Journey } from '../features/journey/engine';
import { protectPhysiqueVault, wipePhysiqueVault } from '../services/physiqueVault';
import {
  bindMealPuller,
  createConnectorToken,
  fetchMealChanges,
  goalsSync,
  loadMealPullState,
  MealPuller,
  mealSync,
  revokeConnectorTokens,
  saveMealPullState,
} from '../services/connector';
import { keepHealthLinks } from '../services/healthSync';
import { clearTrainStore } from '../services/trainStore';
import { clearAiTraces } from '../services/aiTrace';
import { clearAllCoachMemory } from '../services/coachMemory';
import { clearLocalRunningData, deleteRunRecording } from '../features/running/storage/runRecordings';
import { computeStrictDaySummary } from '../services/workoutEngine';
import { recordReferralCheckin } from '../services/referrals';
import { useHealth, type HealthState } from './useHealth';
import { usePro, type ProState } from './usePro';
import type {
  AiProviderMode,
  DailyGoals,
  DailySummary,
  Habit,
  HabitLog,
  MealItem,
  MealLog,
  MealType,
  SgFoodItem,
  StrictDaySummary,
  UserBiometrics,
  WorkoutSession,
} from '../types';

export interface ProviderSettingsState {
  preferredMode: AiProviderMode;
  geminiKey: string;
  deepseekKey: string;
  mcpToken: string;
  userTier: UserTier;
  trialScansUsed: number;
}

export interface DeveloperByokUpdates {
  developerModeEnabled?: boolean;
  geminiKey?: string;
  deepseekKey?: string;
  openRouterKey?: string;
  openRouterMonthlyCap?: number;
}

export interface AppContextValue {
  repo: StorageAdapter;
  isLoading: boolean;
  hasOnboarded: boolean;
  onboardingModalOpen: boolean;
  openOnboardingModal: () => void;
  closeOnboardingModal: () => void;
  todayDateKey: string;
  selectedDateKey: string;
  setSelectedDateKey: (dateKey: string) => void;
  shiftSelectedDate: (deltaDays: number) => void;
  todaySummary: DailySummary;
  goals: DailyGoals;
  habits: Habit[];
  allHabits: Habit[];
  habitLogs: HabitLog[];
  allHabitLogs: HabitLog[];
  allMeals: MealLog[];
  habitStreaks: Record<string, number>;
  streakDays: number;
  /** Null until the logs have been read. */
  journey: Journey | null;
  /** Every date with a meal or workout, future ones included. */
  activeDateKeys: readonly string[];
  /** Goes up when everything on the phone was replaced or deleted. */
  dataVersion: number;
  foodStats: { totalItems: number; hpbCount: number; chainCount: number };
  providerState: ProviderSettingsState;
  providerConfig: AnalyzerConfig;
  toolDeps: ToolDependencies;
  /* v2.0 Biometrics, Training, Strict Day & Subscription/BYOK */
  biometrics: UserBiometrics | null;
  saveBiometrics: (b: UserBiometrics) => Promise<void>;
  workoutsToday: WorkoutSession[];
  recentWorkouts: WorkoutSession[];
  totalWorkoutXp: number;
  todayCaloriesBurned: number;
  saveWorkout: (session: WorkoutSession) => Promise<void>;
  deleteWorkout: (id: string) => Promise<void>;
  health: HealthState;
  pro: ProState;
  strictDay: StrictDaySummary;
  subscriptionPlan: SubscriptionPlan;
  developerModeEnabled: boolean;
  openRouterKey: string;
  openRouterMonthlyCap: number;
  openRouterScansUsed: number;
  saveSubscriptionPlan: (plan: SubscriptionPlan) => Promise<void>;
  saveDeveloperByok: (updates: DeveloperByokUpdates) => Promise<void>;
  /* v3.0 Cloud session & allowance */
  cloudSessionToken: string;
  cloudUsage: CloudUsage | null;
  ensureAndSyncCloudSession: () => Promise<string | null>;
  refreshCloudUsage: () => Promise<CloudUsage | null>;
  /* v5.0 Optional meal expense tracking */
  expenseTrackingEnabled: boolean;
  setExpenseTrackingEnabled: (enabled: boolean) => Promise<void>;
  todaySpendSgd: number;
  monthSpendSgd: number;
  /* Track food by hand & My foods */
  trackByHandEnabled: boolean;
  setTrackByHandEnabled: (enabled: boolean) => Promise<void>;
  myFoods: SgFoodItem[];
  saveMyFood: (input: MyFoodInput) => Promise<SgFoodItem>;
  updateMyFood: (id: string, input: MyFoodInput) => Promise<SgFoodItem | null>;
  deleteMyFood: (id: string) => Promise<void>;
  lastAmounts: Record<string, LastAmountEntry>;
  recordFoodAmount: (foodId: string, choice: PortionChoice) => Promise<void>;
  /* Adaptive TDEE & Quick Re-Log */
  weightLogs: WeightLogEntry[];
  adaptiveTdee: AdaptiveTdeeEstimate;
  logWeight: (weightKg: number, dateKey?: string) => Promise<void>;
  applyAdaptiveTarget: () => Promise<void>;
  frequentMeals: FrequentMealSuggestion[];
  /** The person's own Token Pass / OpenCode Go keys. */
  aiPlans: AiPlanSettings;
  setAiPlans: (settings: AiPlanSettings) => Promise<void>;
  /** Copies a past meal into a day (the open day by default) and returns the copy. */
  quickRelogMeal: (mealOrSuggestion: FrequentMealSuggestion | MealLog, dateKey?: string) => Promise<MealLog>;
  /* Existing actions */
  refreshData: (dateKey?: string) => Promise<void>;
  /** Fetches meals added by the AI agent while the connector is on. */
  syncConnectorMeals: () => Promise<number>;
  saveMeal: (meal: MealLog) => Promise<void>;
  updateMeal: (meal: MealLog) => Promise<void>;
  deleteMeal: (id: string) => Promise<void>;
  loadSampleSgDay: (dateKey?: string) => Promise<void>;
  saveGoals: (goals: DailyGoals, options?: { syncReminders?: boolean }) => Promise<void>;
  toggleHabit: (habitId: string, delta?: number) => Promise<void>;
  addHabit: (input: { name: string; icon: string; targetCount: number; unit: string; color: string }) => Promise<void>;
  saveProviderSettings: (updates: {
    preferredMode?: AiProviderMode;
    geminiKey?: string;
    deepseekKey?: string;
    userTier?: UserTier;
  }) => Promise<void>;
  /** Turns the AI connector on, or replaces its token. Throws with what to tell the person. */
  generateMcpToken: () => Promise<string>;
  /** Cancels the token and stops copying meals. Nothing changes when it returns `failed`. */
  turnOffConnector: () => Promise<'revoked' | 'unsupported' | 'failed'>;
  recordProScanUsed: () => Promise<void>;
  completeOnboarding: (options?: { mode?: AiProviderMode; geminiKey?: string; goals?: DailyGoals }) => Promise<void>;
  exportDataJson: () => Promise<string>;
  exportDataCsv: () => Promise<string>;
  /** False when the server copy could not be reached; nothing is deleted then. */
  resetAllLocalData: () => Promise<boolean>;
  /** Goes up after each full delete, so screens drop what they still hold in memory. */
  resetCount: number;
}

const VALID_MODES: readonly AiProviderMode[] = [
  'gemini_byok',
  'deepseek_byok',
  'openrouter_paid',
  'local_heuristic',
];

/** The chosen plan first, then the other connected one as backup. */
export function orderedPlanKeys({ keys, active }: AiPlanSettings): AiPlanKey[] {
  return AI_PLAN_IDS.flatMap((id) => (keys[id] ? [{ id, key: keys[id] }] : [])).sort(
    (a, b) => Number(b.id === active) - Number(a.id === active),
  );
}

function isAiProviderMode(value: string | null | undefined): value is AiProviderMode {
  return typeof value === 'string' && (VALID_MODES as readonly string[]).includes(value);
}

function emptySummary(dateKey: string, goals: DailyGoals): DailySummary {
  return {
    dateKey,
    totalCalories: 0,
    totalProteinG: 0,
    totalCarbsG: 0,
    totalFatG: 0,
    mealCount: 0,
    goals,
    streakDays: 0,
    meals: [],
  };
}

export function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function sgFoodToMealItem(food: SgFoodItem, id: string, uncertaintyPct: number, sourceLabel: string): MealItem {
  return {
    id,
    name: food.name,
    matchedFoodId: food.id,
    portionLabel: food.servingDesc || '1 serving',
    portionMultiplier: 1,
    grams: Math.round(food.servingGrams || 0),
    calories: Math.round(food.calories || 0),
    proteinG: round1(food.proteinG || 0),
    carbsG: round1(food.carbsG || 0),
    fatG: round1(food.fatG || 0),
    fiberG: food.fiberG,
    sodiumMg: food.sodiumMg,
    source: food.source,
    sourceLabel,
    confidence: Math.max(0.5, Math.min(0.98, 1 - uncertaintyPct / 100)),
    uncertaintyPct,
  };
}

function makeSampleMeal(
  dateKey: string,
  sgtTimeHHMM: string,
  mealType: MealType,
  title: string,
  items: MealItem[],
  notes: string,
): MealLog {
  const totalCalories = Math.round(items.reduce((sum, i) => sum + i.calories, 0));
  const totalProteinG = round1(items.reduce((sum, i) => sum + i.proteinG, 0));
  const totalCarbsG = round1(items.reduce((sum, i) => sum + i.carbsG, 0));
  const totalFatG = round1(items.reduce((sum, i) => sum + i.fatG, 0));
  const weightSum = items.reduce((sum, i) => sum + Math.max(1, i.calories), 0);
  const uncertaintyPct =
    weightSum > 0
      ? Math.round(items.reduce((sum, i) => sum + i.uncertaintyPct * Math.max(1, i.calories), 0) / weightSum)
      : 6;
  return {
    id: `sample-${mealType}-${dateKey}`,
    loggedAt: `${dateKey}T${sgtTimeHHMM}:00+08:00`,
    dateKey,
    mealType,
    title,
    notes,
    totalCalories,
    totalProteinG,
    totalCarbsG,
    totalFatG,
    uncertaintyPct,
    aiProvider: 'local_heuristic',
    aiModel: 'sg-food-db-sample',
    items,
  };
}

function findBestFood(query: string, fallback: SgFoodItem, chain?: string): SgFoodItem {
  const matches = chain ? lookupChainMenu(chain, query) : searchSgFoodDb(query, 3);
  return matches[0] ?? fallback;
}

function buildSampleMealsForDate(dateKey: string): MealLog[] {
  const kayaToast = findBestFood(
    'kaya toast',
    {
      id: 'sg_chain_yakun_kaya_toast',
      name: 'Kaya Butter Toast Set (2 Soft Boiled Eggs)',
      aliases: ['ya kun kaya toast'],
      category: 'Breakfast',
      servingDesc: '1 set (4 slices + 2 eggs)',
      servingGrams: 220,
      calories: 448,
      proteinG: 18.2,
      carbsG: 54.0,
      fatG: 17.4,
      source: 'sg_chain',
      chainName: 'Ya Kun Kaya Toast',
    },
    'ya kun',
  );
  const kopiOKosong = findBestFood('kopi o kosong', {
    id: 'hpb_kopi_o_kosong',
    name: 'Kopi O Kosong',
    aliases: ['black coffee no sugar'],
    category: 'Beverage',
    servingDesc: '1 cup (240 ml)',
    servingGrams: 240,
    calories: 5,
    proteinG: 0.3,
    carbsG: 0.8,
    fatG: 0.1,
    source: 'hpb_sg_foodid',
  });
  const chickenRice = findBestFood('roasted chicken rice', {
    id: 'hpb_chicken_rice_roasted',
    name: 'Roasted Chicken Rice',
    aliases: ['chicken rice'],
    category: 'Hawker · Rice',
    servingDesc: '1 plate (420 g)',
    servingGrams: 420,
    calories: 607,
    proteinG: 32,
    carbsG: 74,
    fatG: 18,
    source: 'hpb_sg_foodid',
  });
  const mcSpicy = findBestFood(
    'mcspicy',
    {
      id: 'sg_chain_mcd_mcspicy',
      name: 'McSpicy Burger',
      aliases: ['mcspicy'],
      category: 'Fast Food',
      servingDesc: '1 burger (205 g)',
      servingGrams: 205,
      calories: 530,
      proteinG: 26,
      carbsG: 47,
      fatG: 27,
      source: 'sg_chain',
      chainName: "McDonald's",
    },
    'mcd',
  );
  const friesMed = findBestFood(
    'french fries medium',
    {
      id: 'sg_chain_mcd_fries_med',
      name: 'French Fries (Medium)',
      aliases: ['fries'],
      category: 'Fast Food',
      servingDesc: '1 medium (114 g)',
      servingGrams: 114,
      calories: 320,
      proteinG: 4,
      carbsG: 43,
      fatG: 15,
      source: 'sg_chain',
      chainName: "McDonald's",
    },
    'mcd',
  );
  const cokeZero = findBestFood(
    'coca cola zero',
    {
      id: 'sg_chain_mcd_coke_zero',
      name: 'Coca-Cola Zero Sugar (Medium)',
      aliases: ['coke zero'],
      category: 'Beverage',
      servingDesc: '1 cup (400 ml)',
      servingGrams: 400,
      calories: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
      source: 'sg_chain',
      chainName: "McDonald's",
    },
    'mcd',
  );

  const breakfastItems: MealItem[] = [
    sgFoodToMealItem(
      kayaToast,
      'sample-bf-1',
      5,
      kayaToast.chainName ? `${kayaToast.chainName}` : 'Ya Kun SG',
    ),
    sgFoodToMealItem(kopiOKosong, 'sample-bf-2', 6, 'HPB SG'),
  ];

  const lunchItems: MealItem[] = [
    sgFoodToMealItem(chickenRice, 'sample-lu-1', 6, 'HPB SG'),
    sgFoodToMealItem(kopiOKosong, 'sample-lu-2', 6, 'HPB SG'),
  ];

  const dinnerItems: MealItem[] = [
    sgFoodToMealItem(mcSpicy, 'sample-di-1', 5, "McDonald's SG"),
    sgFoodToMealItem(friesMed, 'sample-di-2', 5, "McDonald's SG"),
    sgFoodToMealItem(cokeZero, 'sample-di-3', 3, "McDonald's SG"),
  ];

  return [
    makeSampleMeal(
      dateKey,
      '08:25',
      'breakfast',
      'Ya Kun Kaya Toast Set + Kopi O Kosong',
      breakfastItems,
      'Classic Singapore morning kopitiam fuel.',
    ),
    makeSampleMeal(
      dateKey,
      '12:40',
      'lunch',
      'Roasted Chicken Rice + Kopi O Kosong',
      lunchItems,
      'Maxwell hawker centre style, standard plate.',
    ),
    makeSampleMeal(
      dateKey,
      '19:15',
      'dinner',
      'McSpicy Meal (Medium, Coke Zero)',
      dinnerItems,
      "Official McDonald's SG nutrition guide.",
    ),
  ];
}

const NO_DATES: readonly string[] = [];

/** How many workouts are read for history. Fewer than this and their XP is the whole total. */
const RECENT_WORKOUTS = 1000;

/** What the logs will hold after a habit is ticked, so it can be drawn before it's saved. */
export function bumpHabitLog(logs: HabitLog[], habitId: string, dateKey: string, delta: number): HabitLog[] {
  const at = logs.findIndex((log) => log.habitId === habitId && log.dateKey === dateKey);
  const count = Math.max(0, (at < 0 ? 0 : logs[at].count) + delta);
  if (count === 0) return at < 0 ? logs : logs.filter((_, index) => index !== at);
  const next = {
    id: at < 0 ? `habitlog-${habitId}-${dateKey}` : logs[at].id,
    habitId,
    dateKey,
    count,
    updatedAt: new Date().toISOString(),
  };
  return at < 0 ? [...logs, next] : logs.map((log, index) => (index === at ? next : log));
}

/** The pieces of the screen that different reads draw. */
type ScreenPart = 'summary' | 'habitLogs' | 'workoutsToday' | 'meals' | 'habits' | 'workouts' | 'activeDates' | 'weights';

/** The same object when nothing changed, so screens don't redraw or reset for nothing. */
function unlessSame<T>(before: T, next: T): T {
  return JSON.stringify(before) === JSON.stringify(next) ? before : next;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const workoutRepoRef = useRef<WorkoutRepo | null>(null);
  if (!workoutRepoRef.current) {
    workoutRepoRef.current =
      Platform.OS === 'web'
        ? new InMemoryWorkoutRepo()
        : createDefaultWorkoutRepo('caloriekaki.db');
  }

  const repoRef = useRef<StorageAdapter | null>(null);
  if (!repoRef.current) {
    repoRef.current =
      Platform.OS === 'web'
        ? new InMemoryRepository({ seedDefaults: true })
        : new ExpoSqliteRepository('caloriekaki.db', workoutRepoRef.current);
  }

  const [todayDateKey, setTodayDateKey] = useState(() => getSgtDateKey());
  const foodStats = useMemo(() => {
    try {
      return getSgFoodStats();
    } catch {
      return { totalItems: 2782, hpbCount: 2692, chainCount: 90 };
    }
  }, []);

  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayDateKey);
  // The app often stays open overnight, so "today" has to move on by itself.
  const todayRef = useRef(todayDateKey);
  useEffect(() => {
    const check = () => {
      const next = getSgtDateKey();
      const before = todayRef.current;
      if (next === before) return;
      todayRef.current = next;
      setTodayDateKey(next);
      setSelectedDateKey((selected) => (selected === before ? next : selected));
    };
    const timer = setInterval(check, 30_000);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && check());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [hasOnboarded, setHasOnboarded] = useState<boolean>(true);
  const [onboardingModalOpen, setOnboardingModalOpen] = useState<boolean>(false);
  const [goals, setGoals] = useState<DailyGoals>(DEFAULT_GOALS);
  const [todaySummary, setTodaySummary] = useState<DailySummary>(() =>
    emptySummary(todayDateKey, DEFAULT_GOALS),
  );
  const [habits, setHabits] = useState<Habit[]>(DEFAULT_HABITS);
  const [habitLogs, setHabitLogs] = useState<HabitLog[]>([]);
  const [habitStreaks, setHabitStreaks] = useState<Record<string, number>>({});
  const [activeDateKeys, setActiveDateKeys] = useState<readonly string[] | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const journey = useMemo(
    () => (activeDateKeys ? computeJourney(activeDateKeys, todayDateKey) : null),
    [activeDateKeys, todayDateKey],
  );
  const streakDays = journey?.streak ?? 0;
  const [providerState, setProviderState] = useState<ProviderSettingsState>({
    preferredMode: 'local_heuristic',
    geminiKey: '',
    deepseekKey: '',
    mcpToken: '',
    userTier: 'byok_free',
    trialScansUsed: 0,
  });

  // v2.0 State
  const [biometrics, setBiometrics] = useState<UserBiometrics | null>(null);
  const [workoutsToday, setWorkoutsToday] = useState<WorkoutSession[]>([]);
  const [recentWorkouts, setRecentWorkouts] = useState<WorkoutSession[]>([]);
  const [totalWorkoutXp, setTotalWorkoutXp] = useState<number>(0);
  const [subscriptionPlan, setSubscriptionPlanState] = useState<SubscriptionPlan>('none');
  const [developerModeEnabled, setDeveloperModeEnabledState] = useState<boolean>(false);
  const [openRouterKey, setOpenRouterKeyState] = useState<string>('');
  const [openRouterMonthlyCap, setOpenRouterMonthlyCapState] = useState<number>(
    DEFAULT_OPENROUTER_MONTHLY_SCAN_CAP,
  );
  const [openRouterScansUsed, setOpenRouterScansUsedState] = useState<number>(0);
  const [openRouterAnalyzerFields, setOpenRouterAnalyzerFields] =
    useState<OpenRouterByokAnalyzerFields | null>(null);
  const [weightLogs, setWeightLogs] = useState<WeightLogEntry[]>([]);
  const [recentMeals, setRecentMeals] = useState<MealLog[]>([]);
  const [allMeals, setAllMeals] = useState<MealLog[]>([]);
  const [allHabits, setAllHabits] = useState<Habit[]>([]);
  const [allHabitLogs, setAllHabitLogs] = useState<HabitLog[]>([]);
  // v3.0 Cloud session & allowance state
  const [aiPlans, setAiPlansState] = useState<AiPlanSettings>({ keys: {}, active: null });
  const [cloudSessionToken, setCloudSessionTokenState] = useState<string>('');
  const [cloudUsage, setCloudUsage] = useState<CloudUsage | null>(null);
  // v5.0 Optional meal expense tracking state
  const [expenseTrackingEnabled, setExpenseTrackingEnabledState] = useState<boolean>(false);
  const [trackByHandEnabled, setTrackByHandEnabledState] = useState<boolean>(false);
  const [myFoods, setMyFoods] = useState<SgFoodItem[]>([]);
  const [lastAmounts, setLastAmounts] = useState<Record<string, LastAmountEntry>>({});

  const activeDateRef = useRef(selectedDateKey);
  activeDateRef.current = selectedDateKey;
  const cloudSessionTokenRef = useRef(cloudSessionToken);
  cloudSessionTokenRef.current = cloudSessionToken;

  const refreshCloudUsage = useCallback(async (): Promise<CloudUsage | null> => {
    try {
      const usage = await fetchCloudUsage(DEFAULT_CONVEX_SITE_URL);
      if (usage) {
        setCloudUsage(usage);
        void proveThisPhone(usage);
      }
      return usage;
    } catch {
      return null;
    }
  }, []);

  const ensureAndSyncCloudSession = useCallback(async (): Promise<string | null> => {
    try {
      const session = await ensureCloudSession(DEFAULT_CONVEX_SITE_URL);
      const token = session?.token?.trim() || null;
      if (token) {
        cloudSessionTokenRef.current = token;
        setCloudSessionTokenState(token);
      }
      await refreshCloudUsage();
      return token;
    } catch {
      return null;
    }
  }, [refreshCloudUsage]);

  const ensureRepo = useCallback((): StorageAdapter => {
    return repoRef.current!;
  }, []);

  const ensureWorkoutRepo = useCallback((): WorkoutRepo => {
    return workoutRepoRef.current!;
  }, []);

  const syncOpenRouterAnalyzerFields = useCallback(async () => {
    try {
      const fields = await getOpenRouterByokAnalyzerFields();
      if (!fields) {
        setOpenRouterAnalyzerFields(null);
        return;
      }
      setOpenRouterAnalyzerFields({
        ...fields,
        onOpenRouterByokScan: async () => {
          await fields.onOpenRouterByokScan();
          const quota = await getOpenRouterQuotaStatus();
          setOpenRouterScansUsedState(quota.used);
          setOpenRouterMonthlyCapState(quota.cap);
          setOpenRouterAnalyzerFields((prev) =>
            prev
              ? {
                  ...prev,
                  openRouterScansUsed: quota.used,
                  openRouterMonthlyCap: quota.cap,
                }
              : prev,
          );
        },
      });
    } catch {
      setOpenRouterAnalyzerFields(null);
    }
  }, []);

  /** Habit ticks on their way to the database. Reads wait for them, so a tick is never drawn back. */
  const habitWrites = useRef({ made: 0, done: Promise.resolve() as Promise<unknown> });
  const workoutDaysRef = useRef<string[]>([]);
  /**
   * Reads are numbered as they start. Some are much shorter than others, so each part of the
   * screen remembers which read last drew it, and an older one finishing late leaves it alone.
   */
  const reads = useRef({ started: 0, drawn: {} as Partial<Record<ScreenPart, number>> });
  const startRead = useCallback(() => ++reads.current.started, []);
  /** True when nothing newer has drawn this part. Call right before drawing it. */
  const claim = useCallback((part: ScreenPart, ticket: number) => {
    if (ticket < (reads.current.drawn[part] ?? 0)) return false;
    reads.current.drawn[part] = ticket;
    return true;
  }, []);

  const readMeals = useCallback(
    async (repo: StorageAdapter, date: string) => {
      const [summary, goals, recent, all] = await Promise.all([
        repo.getDailySummary(date),
        repo.getGoals(),
        repo.getMealsRange(addDaysToDateKey(todayDateKey, -29), todayDateKey),
        repo.getAllMeals(),
      ]);
      return { summary, goals, recent, all };
    },
    [todayDateKey],
  );

  const showMeals = useCallback(
    (meals: Awaited<ReturnType<typeof readMeals>>, ticket: number) => {
      if (claim('summary', ticket)) setTodaySummary(meals.summary);
      if (!claim('meals', ticket)) return;
      setGoals((before) => unlessSame(before, meals.goals));
      setRecentMeals(meals.recent);
      setAllMeals(meals.all);
    },
    [claim],
  );

  /** Call last, and show the result straight away. */
  const readHabits = useCallback(
    async (repo: StorageAdapter, date: string) => {
      for (;;) {
        const made = habitWrites.current.made;
        await habitWrites.current.done;
        const [list, logs, allLogs] = await Promise.all([
          repo.listHabits(),
          repo.getHabitLogsByDate(date),
          repo.getAllHabitLogs(),
        ]);
        const streaks = await Promise.all(
          list.map(async (habit) => [habit.id, await repo.getHabitStreak(habit.id, todayDateKey)] as const),
        );
        if (made === habitWrites.current.made) return { list, logs, allLogs, streaks: Object.fromEntries(streaks) };
      }
    },
    [todayDateKey],
  );

  const showHabits = useCallback(
    (habits: Awaited<ReturnType<typeof readHabits>>, ticket: number) => {
      if (claim('habitLogs', ticket)) setHabitLogs(habits.logs);
      if (!claim('habits', ticket)) return;
      setAllHabits(habits.list);
      setHabits(habits.list.filter((h) => !h.archived));
      setAllHabitLogs(habits.allLogs);
      setHabitStreaks(habits.streaks);
    },
    [claim],
  );

  const readWorkouts = useCallback(
    async (date: string) => {
      const wRepo = ensureWorkoutRepo();
      try {
        const [today, recent] = await Promise.all([
          wRepo.listWorkoutsByDate(date),
          wRepo.listRecentWorkouts(RECENT_WORKOUTS),
        ]);
        const xp =
          recent.length < RECENT_WORKOUTS
            ? recent.reduce((sum, session) => sum + (session.xpEarned || 0), 0)
            : await wRepo.getTotalWorkoutXp();
        return { today, recent, xp };
      } catch {
        // Fallback seamlessly to in-memory workout repo if SQLite is unavailable
        if (wRepo instanceof InMemoryWorkoutRepo) return null;
        workoutRepoRef.current = new InMemoryWorkoutRepo();
        return { today: [], recent: [], xp: 0 };
      }
    },
    [ensureWorkoutRepo],
  );

  const showWorkouts = useCallback(
    (workouts: Awaited<ReturnType<typeof readWorkouts>>, ticket: number) => {
      if (!workouts) return;
      if (claim('workoutsToday', ticket)) setWorkoutsToday(workouts.today);
      if (!claim('workouts', ticket)) return;
      workoutDaysRef.current = workouts.recent.map((entry) => entry.dateKey);
      setRecentWorkouts(workouts.recent);
      setTotalWorkoutXp(workouts.xp);
    },
    [claim],
  );

  /** Every day with something logged, for the streak. Null keeps the last known one. */
  const readActiveDates = useCallback(
    async (workoutDays: string[]) => {
      try {
        return [...new Set([...(await ensureRepo().getActiveDateKeys()), ...workoutDays])].sort();
      } catch {
        return null;
      }
    },
    [ensureRepo],
  );

  const showActiveDates = useCallback(
    (keys: string[] | null, ticket: number) => {
      if (!keys || !claim('activeDates', ticket)) return;
      // Same dates, same object: nothing that depends on the streak runs again.
      setActiveDateKeys((before) => (before?.join() === keys.join() ? before : keys));
    },
    [claim],
  );

  const refreshWorkouts = useCallback(
    async (dateKeyOverride?: string) => {
      const ticket = startRead();
      const workouts = await readWorkouts(dateKeyOverride ?? activeDateRef.current);
      const dates = await readActiveDates(workouts?.recent.map((entry) => entry.dateKey) ?? []);
      showWorkouts(workouts, ticket);
      showActiveDates(dates, ticket);
    },
    [readActiveDates, readWorkouts, showActiveDates, showWorkouts, startRead],
  );

  const refreshData = useCallback(
    async (dateKeyOverride?: string) => {
      const targetDate = dateKeyOverride ?? activeDateRef.current;
      const ticket = startRead();
      const [workouts, weights] = await Promise.all([
        readWorkouts(targetDate),
        // Keep existing weight logs if SecureStore is temporarily unavailable
        listWeightLogs().catch(() => null),
      ]);
      const workoutDays = workouts?.recent.map((entry) => entry.dateKey) ?? [];

      const readLogs = async (repo: StorageAdapter) => ({
        meals: await readMeals(repo, targetDate),
        dates: await readActiveDates(workoutDays),
        habits: await readHabits(repo, targetDate),
      });
      let logs: Awaited<ReturnType<typeof readLogs>> | null = null;
      try {
        logs = await readLogs(ensureRepo());
      } catch {
        // Fallback seamlessly to in-memory store if native SQLite is unavailable
        if (!(ensureRepo() instanceof InMemoryRepository)) {
          repoRef.current = new InMemoryRepository({ seedDefaults: true });
          logs = await readLogs(repoRef.current);
        }
      }

      // All at once, so the screen changes one time and nothing shifts twice.
      if (logs) {
        showMeals(logs.meals, ticket);
        showHabits(logs.habits, ticket);
        showActiveDates(logs.dates, ticket);
      }
      if (weights && claim('weights', ticket)) setWeightLogs(weights);
      showWorkouts(workouts, ticket);
    },
    [claim, ensureRepo, readActiveDates, readHabits, readMeals, readWorkouts, showActiveDates, showHabits, showMeals, showWorkouts, startRead],
  );

  /** After a meal or a goal changes. Workouts, habits and weights are as they were. */
  const refreshMeals = useCallback(
    async (date: string) => {
      const ticket = startRead();
      try {
        const meals = await readMeals(ensureRepo(), date);
        const dates = await readActiveDates(workoutDaysRef.current);
        showMeals(meals, ticket);
        showActiveDates(dates, ticket);
      } catch {
        await refreshData(date);
      }
    },
    [ensureRepo, readActiveDates, readMeals, refreshData, showActiveDates, showMeals, startRead],
  );

  /** After moving to another day. The history is the same, only the day on screen differs. */
  const refreshDay = useCallback(
    async (date: string) => {
      const ticket = startRead();
      try {
        const repo = ensureRepo();
        const [summary, workouts] = await Promise.all([
          repo.getDailySummary(date),
          ensureWorkoutRepo().listWorkoutsByDate(date),
        ]);
        let logs: HabitLog[];
        let made: number;
        do {
          made = habitWrites.current.made;
          await habitWrites.current.done;
          logs = await repo.getHabitLogsByDate(date);
        } while (made !== habitWrites.current.made);
        // Someone tapping through days has moved on already.
        if (activeDateRef.current !== date) return;
        if (claim('summary', ticket)) setTodaySummary(summary);
        if (claim('workoutsToday', ticket)) setWorkoutsToday(workouts);
        if (claim('habitLogs', ticket)) setHabitLogs(logs);
      } catch {
        await refreshData(date);
      }
    },
    [claim, ensureRepo, ensureWorkoutRepo, refreshData, startRead],
  );

  const refreshDataRef = useRef(refreshData);
  refreshDataRef.current = refreshData;

  const mealPullerRef = useRef<MealPuller | null>(null);
  if (!mealPullerRef.current) {
    mealPullerRef.current = new MealPuller({
      fetchPage: (since) => fetchMealChanges(since),
      flushOutbox: () => mealSync.flush(),
      hasPending: (id) => mealSync.hasPending(id),
      getMeal: async (id) => {
        const repo = ensureRepo();
        return repo.getMealById ? await repo.getMealById(id) : null;
      },
      saveMeal: (meal) => ensureRepo().saveMeal(meal),
      deleteMeal: (id) => ensureRepo().deleteMeal(id),
      loadState: loadMealPullState,
      saveState: saveMealPullState,
      onApplied: () => refreshDataRef.current(activeDateRef.current),
    });
    bindMealPuller(mealPullerRef.current);
  }
  const mealPuller = mealPullerRef.current;

  const syncConnectorMeals = useCallback(async () => mealPuller.pull(), [mealPuller]);

  /** The day already read in, so it isn't read again the moment loading ends. */
  const shownDay = useRef<{ today: string; date: string } | null>(null);

  // Initial load: SQLite + Keychain secure settings + v2.0 biometric & BYOK state
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Before anything is read or saved, so it can't put an old value back.
        await tightenStoredKeys();
        void protectPhysiqueVault();
        // iOS keeps the keychain when an app is deleted. A reinstall has no logs or
        // goals left, so it gets the welcome screens again, filled in with what we kept.
        if (await ensureRepo().isNew?.().catch(() => false)) await clearPreferredProvider();
        const [
          storedPreferred,
          geminiKey,
          deepseekKey,
          savedMcpToken,
          userTier,
          trialScansUsed,
          storedBiometrics,
          storedPlan,
          storedDevMode,
          storedOpenRouterKey,
          storedOpenRouterCap,
          openRouterQuota,
          storedCloudSessionToken,
          storedExpenseTracking,
          storedTrackByHand,
          storedMyFoods,
          storedLastAmounts,
        ] = await Promise.all([
          getPreferredProvider(),
          getGeminiApiKey(),
          getDeepseekApiKey(),
          getMcpApiToken(),
          getUserTier(),
          getTrialScansUsed(),
          getUserBiometrics(),
          getSubscriptionPlan(),
          getDeveloperModeEnabled(),
          getOpenRouterApiKey(),
          getOpenRouterMonthlyScanCap(),
          getOpenRouterQuotaStatus(),
          getCloudSessionToken(),
          getExpenseTrackingEnabled(),
          getTrackByHandEnabled(),
          listMyFoods(),
          listLastAmounts(),
        ]);

        // Older versions could hand out the phone's own session token, or make one up when there was
        // no session. Neither is a real connector token.
        const fake = savedMcpToken === storedCloudSessionToken || !(await getCloudUserKey());
        const mcpToken = fake ? null : savedMcpToken;
        if (savedMcpToken && !mcpToken) await removeMcpApiToken();
        if (mcpToken) {
          void mealSync
            .start()
            .then(() => mealPuller.start())
            .then(() => mealPuller.pull());
          void goalsSync
            .start()
            .then(() => ensureRepo().getGoals())
            .then((currentGoals) => goalsSync.sync(currentGoals))
            .catch(() => undefined);
        }

        if (!cancelled) {
          const resolvedMode: AiProviderMode = isAiProviderMode(storedPreferred)
            ? storedPreferred
            : geminiKey
              ? 'gemini_byok'
              : deepseekKey
                ? 'deepseek_byok'
                : 'local_heuristic';

          setProviderState({
            preferredMode: resolvedMode,
            geminiKey: geminiKey ?? '',
            deepseekKey: deepseekKey ?? '',
            mcpToken: mcpToken ?? '',
            userTier,
            trialScansUsed,
          });
          setBiometrics(storedBiometrics);
          setSubscriptionPlanState(storedPlan);
          setDeveloperModeEnabledState(storedDevMode);
          setOpenRouterKeyState(storedOpenRouterKey ?? '');
          setOpenRouterMonthlyCapState(storedOpenRouterCap);
          setOpenRouterScansUsedState(openRouterQuota.used);
          setCloudSessionTokenState(storedCloudSessionToken ?? '');
          setExpenseTrackingEnabledState(storedExpenseTracking);
          setTrackByHandEnabledState(storedTrackByHand);
          setMyFoods(storedMyFoods);
          setLastAmounts(storedLastAmounts);
          setHasOnboarded(storedPreferred !== null);
        }

        // Refresh an existing session in the background. Creating one starts the
        // trial clock, so that waits until the person chooses to start it.
        const hasStartedTrial =
          Boolean(storedCloudSessionToken) || (storedPlan !== 'none' && storedPlan !== 'byok_dev');
        void (hasStartedTrial ? ensureCloudSession(DEFAULT_CONVEX_SITE_URL) : Promise.resolve(null))
          .then(async (session) => {
            if (cancelled || !session?.token) return;
            setCloudSessionTokenState(session.token);
            const usage = await fetchCloudUsage(DEFAULT_CONVEX_SITE_URL);
            if (!cancelled && usage) {
              setCloudUsage(usage);
              void proveThisPhone(usage);
            }
          })
          .catch(() => {
            // Offline-first: ignore background cloud session failures.
          });

        await initMealPhotos();
        const storedPlans = await getAiPlanSettings();
        if (!cancelled) setAiPlansState(storedPlans);
        await syncOpenRouterAnalyzerFields();
        const day = todayRef.current;
        await refreshDataRef.current(day);
        shownDay.current = { today: day, date: day };
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [ensureRepo, syncOpenRouterAnalyzerFields]);

  // Refresh when date changes (after initial load)
  useEffect(() => {
    if (isLoading) return;
    const last = shownDay.current;
    shownDay.current = { today: todayDateKey, date: selectedDateKey };
    // A new "today" moves ranges and streaks, so everything is read again.
    if (last?.today !== todayDateKey) void refreshData(selectedDateKey);
    else if (last.date !== selectedDateKey) void refreshDay(selectedDateKey);
  }, [selectedDateKey, todayDateKey, isLoading, refreshData, refreshDay]);

  const shiftSelectedDate = useCallback((deltaDays: number) => {
    setSelectedDateKey((prev) => addDaysToDateKey(prev, deltaDays));
  }, []);

  const openOnboardingModal = useCallback(() => {
    setOnboardingModalOpen(true);
  }, []);

  const closeOnboardingModal = useCallback(() => {
    setOnboardingModalOpen(false);
  }, []);

  const saveBiometrics = useCallback(async (nextBiometrics: UserBiometrics) => {
    await setUserBiometrics(nextBiometrics);
    setBiometrics(nextBiometrics);
  }, []);

  const setExpenseTrackingEnabled = useCallback(async (enabled: boolean) => {
    setExpenseTrackingEnabledState(enabled);
    try {
      await persistExpenseTrackingEnabled(enabled);
    } catch {
      // Keep local state even if secure storage is temporarily unavailable
    }
  }, []);

  const setTrackByHandEnabled = useCallback(async (enabled: boolean) => {
    setTrackByHandEnabledState(enabled);
    try {
      await persistTrackByHandEnabled(enabled);
    } catch {
      // Keep local state even if secure storage is temporarily unavailable
    }
    try {
      // Only rewords reminders already allowed. Changing this must not ask for notifications.
      if (!(await getReminderPermission()).granted) return;
      const currentGoals = await ensureRepo().getGoals();
      void scheduleMealReminders(currentGoals, { byHand: enabled });
    } catch {
      // Reminder copy refresh is best-effort.
    }
  }, [ensureRepo]);

  const saveMyFood = useCallback(async (input: MyFoodInput) => {
    const created = await persistMyFood(input);
    setMyFoods((prev) => [created, ...prev.filter((food) => food.id !== created.id)]);
    return created;
  }, []);

  const updateMyFood = useCallback(async (id: string, input: MyFoodInput) => {
    const updated = await modifyMyFood(id, input);
    if (updated) {
      setMyFoods((prev) => prev.map((food) => (food.id === id ? updated : food)));
    }
    return updated;
  }, []);

  const deleteMyFood = useCallback(async (id: string) => {
    const next = await removeMyFood(id);
    setMyFoods(next);
  }, []);

  const recordFoodAmount = useCallback(async (foodId: string, choice: PortionChoice) => {
    const next = await recordLastAmount(foodId, choice);
    setLastAmounts(next);
  }, []);

  const saveWorkoutLocally = useCallback(
    async (typed: WorkoutSession) => {
      let wRepo = ensureWorkoutRepo();
      // Finish can be tapped again after a failed save. The run may already be in Apple Health by then.
      const session = await keepHealthLinks(wRepo, typed).catch(() => typed);
      try {
        await wRepo.saveWorkoutSession(session);
      } catch {
        if (!(wRepo instanceof InMemoryWorkoutRepo)) {
          wRepo = new InMemoryWorkoutRepo();
          workoutRepoRef.current = wRepo;
          await wRepo.saveWorkoutSession(session);
        }
      }
      await refreshWorkouts(session.dateKey);
      if (session.dateKey !== activeDateRef.current) {
        setSelectedDateKey(session.dateKey);
      }
      // Fire-and-forget server-side check-in (only when user already has a cloud session).
      void recordReferralCheckin();
      return session;
    },
    [ensureWorkoutRepo, refreshWorkouts],
  );

  const saveSubscriptionPlan = useCallback(async (plan: SubscriptionPlan) => {
    await setSubscriptionPlan(plan);
    setSubscriptionPlanState(plan);
    const derivedTier: UserTier =
      plan === 'trial' || plan === 'pro_monthly' || plan === 'pro_annual'
        ? 'paid_pro'
        : 'byok_free';
    await setUserTier(derivedTier);
    setProviderState((prev) => ({ ...prev, userTier: derivedTier }));
  }, []);

  const saveDeveloperByok = useCallback(
    async (updates: DeveloperByokUpdates) => {
      const tasks: Promise<void>[] = [];
      if (updates.developerModeEnabled !== undefined) {
        tasks.push(setDeveloperModeEnabled(updates.developerModeEnabled));
      }
      if (updates.geminiKey !== undefined) {
        tasks.push(setGeminiApiKey(updates.geminiKey));
      }
      if (updates.deepseekKey !== undefined) {
        tasks.push(setDeepseekApiKey(updates.deepseekKey));
      }
      if (updates.openRouterKey !== undefined) {
        const trimmed = updates.openRouterKey.trim();
        tasks.push(trimmed ? setOpenRouterApiKey(trimmed) : removeOpenRouterApiKey());
      }
      if (updates.openRouterMonthlyCap !== undefined) {
        tasks.push(setOpenRouterMonthlyScanCap(updates.openRouterMonthlyCap));
      }
      await Promise.all(tasks);

      if (updates.developerModeEnabled !== undefined) {
        setDeveloperModeEnabledState(updates.developerModeEnabled);
      }
      if (updates.openRouterKey !== undefined) {
        setOpenRouterKeyState(updates.openRouterKey.trim());
      }
      if (updates.geminiKey !== undefined || updates.deepseekKey !== undefined) {
        setProviderState((prev) => ({
          ...prev,
          ...(updates.geminiKey !== undefined ? { geminiKey: updates.geminiKey.trim() } : {}),
          ...(updates.deepseekKey !== undefined ? { deepseekKey: updates.deepseekKey.trim() } : {}),
        }));
      }

      const quota = await getOpenRouterQuotaStatus();
      setOpenRouterMonthlyCapState(quota.cap);
      setOpenRouterScansUsedState(quota.used);
      await syncOpenRouterAnalyzerFields();
    },
    [syncOpenRouterAnalyzerFields],
  );

  /** Weights just written. A reload that started earlier must not draw over them. */
  const showSavedWeights = useCallback(
    (saved: WeightLogEntry[]) => {
      claim('weights', startRead());
      setWeightLogs(saved);
    },
    [claim, startRead],
  );
  const importWeight = useCallback(async (weightKg: number, dateKey: string) => {
    showSavedWeights(await upsertWeightLog(weightKg, dateKey, 'health'));
  }, [showSavedWeights]);
  // The in-memory stand-in is empty, which would look like every meal was deleted.
  const getMeals = useCallback(() => {
    const repo = ensureRepo();
    return repo instanceof InMemoryRepository ? null : (from: string, to: string) => repo.getMealsRange(from, to);
  }, [ensureRepo]);

  const health = useHealth({
    getRepo: ensureWorkoutRepo,
    weightKg: weightLogs[weightLogs.length - 1]?.weightKg ?? biometrics?.currentWeightKg ?? 70,
    getMeals,
    importWeight,
    onWorkoutsChanged: refreshWorkouts,
  });
  const { workoutSaved, workoutDeleted, foodChanged, disconnect: disconnectHealth } = health;

  const logWeight = useCallback(async (weightKg: number, dateKey?: string) => {
    const targetDate = dateKey ?? activeDateRef.current;
    showSavedWeights(await upsertWeightLog(weightKg, targetDate));
    void foodChanged(`weight:${targetDate}`, targetDate);
  }, [foodChanged, showSavedWeights]);

  const saveMeal = useCallback(
    async (meal: MealLog) => {
      const photoUri = await keepMealPhoto(meal.photoUri, meal.id);
      await ensureRepo().saveMeal(photoUri ? { ...meal, photoUri } : meal);
      await refreshMeals(meal.dateKey);
      if (meal.dateKey !== activeDateRef.current) {
        setSelectedDateKey(meal.dateKey);
      }
      // Meals leave the phone only while the AI agent connector is on.
      mealSync.push({ op: 'add', id: meal.id, meal });
      void foodChanged(`meal:${meal.id}`, meal.dateKey);
      // Fire-and-forget server-side check-in (never starts a trial).
      void recordReferralCheckin();
    },
    [ensureRepo, foodChanged, refreshMeals],
  );

  const updateMeal = useCallback(
    async (meal: MealLog) => {
      await ensureRepo().updateMeal(meal);
      mealPuller.recordEdit(meal.id);
      mealSync.push({ op: 'edit', id: meal.id, meal });
      void foodChanged(`meal:${meal.id}`, meal.dateKey);
      await refreshMeals(activeDateRef.current);
    },
    [ensureRepo, foodChanged, mealPuller, refreshMeals],
  );

  const deleteMeal = useCallback(
    async (id: string) => {
      await ensureRepo().deleteMeal(id);
      mealPuller.recordDelete(id);
      mealSync.push({ op: 'delete', id });
      void foodChanged(`meal:${id}`);
      await refreshMeals(activeDateRef.current);
    },
    [ensureRepo, foodChanged, mealPuller, refreshMeals],
  );

  const loadSampleSgDay = useCallback(
    async (dateKeyOverride?: string) => {
      const targetDate = dateKeyOverride ?? activeDateRef.current;
      const sampleMeals = buildSampleMealsForDate(targetDate);
      const repo = ensureRepo();
      for (const meal of sampleMeals) {
        await repo.saveMeal(meal);
      }
      // Also bump water habit slightly so Habits tab looks alive
      try {
        const existingLogs = await repo.getHabitLogsByDate(targetDate);
        const waterLogged = existingLogs.find((l) => l.habitId === 'habit-water');
        if (!waterLogged) {
          await repo.toggleOrIncrementHabit('habit-water', targetDate, 4);
        }
        const mealHabitLogged = existingLogs.find((l) => l.habitId === 'habit-meals');
        if (!mealHabitLogged) {
          await repo.toggleOrIncrementHabit('habit-meals', targetDate, 3);
        }
      } catch {
        // Ignore if user deleted starter habits
      }
      void foodChanged('sample', targetDate);
      await refreshData(targetDate);
    },
    [ensureRepo, foodChanged, refreshData],
  );

  const saveGoals = useCallback(
    async (nextGoals: DailyGoals, options?: { syncReminders?: boolean }) => {
      await ensureRepo().saveGoals(nextGoals);
      setGoals(nextGoals);
      // A reload that started before the save still holds the old goals.
      claim('meals', startRead());
      void goalsSync.push(nextGoals);
      if (options?.syncReminders) {
        void scheduleMealReminders(nextGoals, { byHand: trackByHandEnabled });
      }
      await refreshMeals(activeDateRef.current);
    },
    [claim, ensureRepo, refreshMeals, startRead, trackByHandEnabled],
  );

  const saveWorkout = useCallback(
    async (session: WorkoutSession) => {
      void workoutSaved(await saveWorkoutLocally(session));
    },
    [saveWorkoutLocally, workoutSaved],
  );

  const deleteWorkout = useCallback(
    async (id: string) => {
      const wRepo = ensureWorkoutRepo();
      try {
        const session = (await wRepo.listRecentWorkouts(1000)).find((entry) => entry.id === id);
        await wRepo.deleteWorkoutSession(id);
        if (session) void workoutDeleted(session);
        // Where they ran goes too, not just the line in the log.
        await deleteRunRecording(id);
      } catch {
        // Ignore deletion error if fallback repo is empty
      }
      await refreshWorkouts(activeDateRef.current);
    },
    [ensureWorkoutRepo, refreshWorkouts, workoutDeleted],
  );

  const quickRelogMeal = useCallback(
    async (mealOrSuggestion: FrequentMealSuggestion | MealLog, dateKey?: string) => {
      const targetDate = dateKey ?? activeDateRef.current;
      const now = new Date();
      const clock = getSgtClock(now);
      const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));
      const loggedAt =
        targetDate === todayDateKey
          ? now.toISOString()
          : `${targetDate}T${pad2(clock.hour)}:${pad2(clock.minute)}:00+08:00`;
      const mealId = `relog-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const isMealLog = 'totalProteinG' in mealOrSuggestion;

      const clonedItems: MealItem[] = (mealOrSuggestion.items ?? []).map((item, idx) => ({
        ...item,
        id: `${mealId}-item-${idx}`,
      }));

      const weightSum = clonedItems.reduce((sum, item) => sum + Math.max(1, item.calories), 0);
      const fallbackUncertainty = isMealLog ? mealOrSuggestion.uncertaintyPct : 6;
      const uncertaintyPct =
        weightSum > 0
          ? Math.round(
              clonedItems.reduce(
                (sum, item) => sum + item.uncertaintyPct * Math.max(1, item.calories),
                0,
              ) / weightSum,
            )
          : fallbackUncertainty;

      const copy: MealLog = {
        id: mealId,
        loggedAt,
        dateKey: targetDate,
        mealType: targetDate === todayDateKey ? inferSgtMealType(now) : mealOrSuggestion.mealType,
        title: mealOrSuggestion.title,
        photoUri: isMealLog ? mealOrSuggestion.photoUri : undefined,
        notes: isMealLog ? mealOrSuggestion.notes : undefined,
        totalCalories: Math.round(mealOrSuggestion.totalCalories),
        totalProteinG: round1(
          isMealLog ? mealOrSuggestion.totalProteinG : mealOrSuggestion.proteinG,
        ),
        totalCarbsG: round1(
          isMealLog ? mealOrSuggestion.totalCarbsG : mealOrSuggestion.carbsG,
        ),
        totalFatG: round1(
          isMealLog ? mealOrSuggestion.totalFatG : mealOrSuggestion.fatG,
        ),
        uncertaintyPct,
        aiProvider: isMealLog ? mealOrSuggestion.aiProvider : 'local_heuristic',
        aiModel: isMealLog ? mealOrSuggestion.aiModel : 'quick-relog',
        items: clonedItems,
      };

      await saveMeal(copy);
      return copy;
    },
    [saveMeal, todayDateKey],
  );

  const toggleHabit = useCallback(
    async (habitId: string, delta = 1) => {
      const dateKey = activeDateRef.current;
      const writes = habitWrites.current;
      writes.made += 1;
      // Ticked on screen now, saved just after.
      const bump = (logs: HabitLog[]) => bumpHabitLog(logs, habitId, dateKey, delta);
      setHabitLogs(bump);
      setAllHabitLogs(bump);
      // One at a time: each save adds to the count the last one left.
      const write = writes.done.then(() => ensureRepo().toggleOrIncrementHabit(habitId, dateKey, delta));
      writes.done = write.catch(() => undefined);
      try {
        await write;
      } catch (error) {
        // It didn't save, so go back to what the database holds.
        const ticket = startRead();
        const stored = await readHabits(ensureRepo(), activeDateRef.current).catch(() => null);
        if (stored) showHabits(stored, ticket);
        throw error;
      }
      const streak = await ensureRepo().getHabitStreak(habitId, todayDateKey).catch(() => null);
      if (streak === null) return;
      setHabitStreaks((before) => (before[habitId] === streak ? before : { ...before, [habitId]: streak }));
    },
    [ensureRepo, readHabits, showHabits, startRead, todayDateKey],
  );

  const addHabit = useCallback(
    async (input: {
      name: string;
      icon: string;
      targetCount: number;
      unit: string;
      color: string;
    }) => {
      const existing = await ensureRepo().listHabits();
      const newHabit: Habit = {
        id: `habit-${Date.now()}`,
        name: input.name.trim(),
        icon: input.icon,
        targetCount: Math.max(1, Math.round(input.targetCount)),
        unit: input.unit.trim() || 'times',
        color: input.color,
        sortOrder: existing.length,
        archived: false,
      };
      await ensureRepo().saveHabit(newHabit);
      await refreshData(activeDateRef.current);
    },
    [ensureRepo, refreshData],
  );

  const saveProviderSettings = useCallback(
    async (updates: {
      preferredMode?: AiProviderMode;
      geminiKey?: string;
      deepseekKey?: string;
      userTier?: UserTier;
    }) => {
      const tasks: Promise<void>[] = [];
      if (updates.preferredMode !== undefined) {
        tasks.push(setPreferredProvider(updates.preferredMode));
      }
      if (updates.geminiKey !== undefined) {
        tasks.push(setGeminiApiKey(updates.geminiKey));
      }
      if (updates.deepseekKey !== undefined) {
        tasks.push(setDeepseekApiKey(updates.deepseekKey));
      }
      if (updates.userTier !== undefined) {
        tasks.push(setUserTier(updates.userTier));
      }
      await Promise.all(tasks);
      setProviderState((prev) => ({
        ...prev,
        ...(updates.preferredMode !== undefined ? { preferredMode: updates.preferredMode } : {}),
        ...(updates.geminiKey !== undefined ? { geminiKey: updates.geminiKey.trim() } : {}),
        ...(updates.deepseekKey !== undefined ? { deepseekKey: updates.deepseekKey.trim() } : {}),
        ...(updates.userTier !== undefined ? { userTier: updates.userTier } : {}),
      }));
    },
    [],
  );

  // Send what was logged offline and pull meals added by the AI agent when the app comes back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void mealSync.flush();
        void mealPuller.pull();
        void ensureRepo()
          .getGoals()
          .then((currentGoals) => goalsSync.sync(currentGoals))
          .catch(() => undefined);
      }
    });
    return () => sub.remove();
  }, [ensureRepo, mealPuller]);

  const generateMcpToken = useCallback(async () => {
    const token = await createConnectorToken();
    await setMcpApiToken(token);
    setProviderState((prev) => ({ ...prev, mcpToken: token }));
    setCloudSessionTokenState((await getCloudSessionToken()) ?? '');
    void mealSync
      .start()
      .then(() => mealPuller.start())
      .then(() => mealPuller.pull());
    void goalsSync
      .start()
      .then(() => ensureRepo().getGoals())
      .then((currentGoals) => goalsSync.push(currentGoals, { force: true }))
      .catch(() => undefined);
    return token;
  }, [ensureRepo, mealPuller]);

  const turnOffConnector = useCallback(async () => {
    await Promise.all([mealSync.pause(), goalsSync.pause()]);
    const result = await revokeConnectorTokens();
    if (result === 'failed') {
      mealSync.resume();
      goalsSync.resume();
      return result;
    }
    await Promise.all([mealSync.stop(), mealPuller.stop(), goalsSync.stop()]);
    await removeMcpApiToken();
    setProviderState((prev) => ({ ...prev, mcpToken: '' }));
    return result;
  }, [mealPuller]);

  const recordProScanUsed = useCallback(async () => {
    const next = providerState.trialScansUsed + 1;
    await setTrialScansUsed(next);
    setProviderState((prev) => ({ ...prev, trialScansUsed: next }));
  }, [providerState.trialScansUsed]);

  const completeOnboarding = useCallback(
    async (options?: { mode?: AiProviderMode; geminiKey?: string; goals?: DailyGoals }) => {
      const nextMode: AiProviderMode =
        options?.mode ?? (options?.geminiKey?.trim() ? 'gemini_byok' : 'local_heuristic');
      if (options?.goals) {
        await saveGoals(options.goals, { syncReminders: false });
      }
      await saveProviderSettings({
        preferredMode: nextMode,
        ...(options?.geminiKey !== undefined ? { geminiKey: options.geminiKey } : {}),
      });
      setHasOnboarded(true);
      setOnboardingModalOpen(false);
    },
    [saveGoals, saveProviderSettings],
  );

  const exportDataJson = useCallback(async () => {
    const bundle = await ensureRepo().exportAllData();
    const json = exportBundleToJson(bundle);
    const filename = `otterly-fit-backup-${todayDateKey}.json`;
    return exportAndShareFile(json, filename, 'application/json');
  }, [ensureRepo, todayDateKey]);

  const exportDataCsv = useCallback(async () => {
    const bundle = await ensureRepo().exportAllData();
    const csv = exportMealsToCsv(bundle.meals);
    const filename = `otterly-fit-meals-${todayDateKey}.csv`;
    return exportAndShareFile(csv, filename, 'text/csv');
  }, [ensureRepo, todayDateKey]);

  const [resetCount, setResetCount] = useState(0);
  const resetAllLocalData = useCallback(async () => {
    await Promise.all([mealSync.pause(), goalsSync.pause()]);
    if (!(await deleteCloudData())) {
      mealSync.resume();
      goalsSync.resume();
      return false;
    }
    await Promise.all([mealSync.stop(), mealPuller.reset(), goalsSync.stop()]);
    // Before the meals go, or emptying the log would look like deleting each one from Apple Health.
    await disconnectHealth();
    let vaultProblem: unknown;
    try {
      await wipePhysiqueVault();
    } catch (error) {
      vaultProblem = error; // Still delete the rest.
    }
    const repo = ensureRepo();
    await repo.wipeAllLocalData();
    photoPicks.clear();
    scanQueue.clear();
    await deleteAllMealPhotos();
    await repo.saveGoals(DEFAULT_GOALS);
    for (const habit of DEFAULT_HABITS) {
      await repo.saveHabit(habit);
    }
    const wRepo = ensureWorkoutRepo();
    if (wRepo instanceof InMemoryWorkoutRepo) {
      workoutRepoRef.current = new InMemoryWorkoutRepo();
    } else {
      try {
        const recent = await wRepo.listRecentWorkouts(100000);
        await Promise.all(recent.map((w) => wRepo.deleteWorkoutSession(w.id)));
      } catch {
        // Ignore if workouts table isn't initialized yet
      }
    }
    await clearTrainStore();
    await clearLocalRunningData();
    await clearAllSecureKeys();
    await clearMyFoodsData();
    await clearAllCoachMemory();
    clearAiTraces();
    try {
      await clearWeightLogs();
    } catch {
      // Ignore weight log cleanup failures during reset
    }
    setWeightLogs([]);
    setRecentMeals([]);
    setProviderState({
      preferredMode: 'local_heuristic',
      geminiKey: '',
      deepseekKey: '',
      mcpToken: '',
      userTier: 'byok_free',
      trialScansUsed: 0,
    });
    setBiometrics(null);
    setAiPlansState({ keys: {}, active: null });
    setSubscriptionPlanState('none');
    setDeveloperModeEnabledState(false);
    setOpenRouterKeyState('');
    setOpenRouterMonthlyCapState(DEFAULT_OPENROUTER_MONTHLY_SCAN_CAP);
    setOpenRouterScansUsedState(0);
    setOpenRouterAnalyzerFields(null);
    setCloudSessionTokenState('');
    setCloudUsage(null);
    setExpenseTrackingEnabledState(false);
    setTrackByHandEnabledState(false);
    setMyFoods([]);
    setLastAmounts({});
    setWorkoutsToday([]);
    setRecentWorkouts([]);
    setTotalWorkoutXp(0);
    setSelectedDateKey(todayDateKey);
    await refreshData(todayDateKey);
    setResetCount((count) => count + 1);
    setDataVersion((version) => version + 1);
    if (vaultProblem) throw new Error('Some vault photos couldn’t be deleted. Open the Physique Vault and wipe it there.');
    return true;
  }, [disconnectHealth, ensureRepo, ensureWorkoutRepo, refreshData, todayDateKey]);

  const subscriptionPlanRef = useRef(subscriptionPlan);
  subscriptionPlanRef.current = subscriptionPlan;
  const getSessionToken = useCallback(async () => (await ensureAndSyncCloudSession()) ?? '', [ensureAndSyncCloudSession]);
  const handleProChecked = useCallback(
    async (active: boolean) => {
      const wasPro = subscriptionPlanRef.current.startsWith('pro_');
      // A lapsed plan goes back to where the free trial left off.
      if (active !== wasPro) await saveSubscriptionPlan(active ? 'pro_monthly' : 'trial');
      if (active) await refreshCloudUsage();
    },
    [refreshCloudUsage, saveSubscriptionPlan],
  );
  const pro = usePro({
    ready: !isLoading,
    getToken: getSessionToken,
    currentToken: cloudSessionToken,
    onPro: handleProChecked,
  });

  const setAiPlans = useCallback(async (settings: AiPlanSettings) => {
    await saveAiPlanSettings(settings);
    setAiPlansState(settings);
  }, []);

  const providerConfig = useMemo<AnalyzerConfig>(() => {
    if (aiPlans.active) return { mode: 'own_plan', aiPlans: orderedPlanKeys(aiPlans) };
    const mode = providerState.preferredMode;
    const hasOpenRouterByok = Boolean(openRouterAnalyzerFields?.openRouterByokKey);
    const hasGeminiByok = Boolean(providerState.geminiKey.trim());
    const hasDeepseekByok = Boolean(providerState.deepseekKey.trim());
    const isCloudPlan =
      subscriptionPlan === 'trial' ||
      subscriptionPlan === 'pro_monthly' ||
      subscriptionPlan === 'pro_annual';
    const hasExplicitDevByokOverride =
      hasOpenRouterByok ||
      (mode === 'gemini_byok' && hasGeminiByok) ||
      (mode === 'deepseek_byok' && hasDeepseekByok);
    const useConvexCloudProxy =
      Boolean(cloudSessionToken.trim()) &&
      !hasExplicitDevByokOverride &&
      (isCloudPlan || mode === 'openrouter_paid');

    if (useConvexCloudProxy) {
      return {
        mode: 'openrouter_paid',
        geminiApiKey: providerState.geminiKey.trim() || undefined,
        deepseekApiKey: providerState.deepseekKey.trim() || undefined,
        proxyUrl: `${DEFAULT_CONVEX_SITE_URL}/ai/analyze`,
        authToken: cloudSessionToken.trim(),
        fastVisionMode: true,
        ...(openRouterAnalyzerFields ?? {}),
      };
    }

    // Automatically fall back to local_heuristic when the selected BYOK key is missing
    const effectiveMode: AiProviderMode =
      mode === 'gemini_byok' && !hasGeminiByok
        ? 'local_heuristic'
        : mode === 'deepseek_byok' && !hasDeepseekByok
          ? 'local_heuristic'
          : mode === 'openrouter_paid' && !hasOpenRouterByok
            ? 'local_heuristic'
            : mode;

    return {
      mode: effectiveMode,
      geminiApiKey: providerState.geminiKey.trim() || undefined,
      deepseekApiKey: providerState.deepseekKey.trim() || undefined,
      fastVisionMode: true,
      ...(openRouterAnalyzerFields ?? {}),
    };
  }, [aiPlans, cloudSessionToken, openRouterAnalyzerFields, providerState, subscriptionPlan]);

  const todayCaloriesBurned = useMemo(
    () => Math.round(workoutsToday.reduce((sum, w) => sum + Math.max(0, w.caloriesBurned || 0), 0)),
    [workoutsToday],
  );

  const todaySpendSgd = useMemo(() => {
    const sum = todaySummary.meals.reduce((acc, m) => {
      const cost =
        typeof m.costSgd === 'number' && Number.isFinite(m.costSgd) && m.costSgd > 0
          ? m.costSgd
          : 0;
      return acc + cost;
    }, 0);
    return Math.round(sum * 100) / 100;
  }, [todaySummary.meals]);

  const monthSpendSgd = useMemo(() => {
    const monthPrefix = selectedDateKey.slice(0, 7);
    const sum = recentMeals.reduce((acc, m) => {
      if (!m.dateKey.startsWith(monthPrefix)) return acc;
      const cost =
        typeof m.costSgd === 'number' && Number.isFinite(m.costSgd) && m.costSgd > 0
          ? m.costSgd
          : 0;
      return acc + cost;
    }, 0);
    return Math.round(sum * 100) / 100;
  }, [recentMeals, selectedDateKey]);

  const habitsRatio = useMemo(() => {
    if (habits.length === 0) return 0;
    const completed = habits.filter((h) => {
      const log = habitLogs.find((l) => l.habitId === h.id);
      return (log?.count ?? 0) >= Math.max(1, h.targetCount);
    }).length;
    return completed / habits.length;
  }, [habits, habitLogs]);

  const strictDay = useMemo<StrictDaySummary>(
    () =>
      computeStrictDaySummary({
        dateKey: selectedDateKey,
        mealsLogged: todaySummary.mealCount,
        workouts: workoutsToday,
        habitsRatio,
        xpTotal: totalWorkoutXp,
      }),
    [selectedDateKey, todaySummary.mealCount, workoutsToday, habitsRatio, totalWorkoutXp],
  );

  const toolDeps = useMemo<ToolDependencies>(
    () => ({
      searchSgFoodDb: async (query: string, limit = 10) => searchSgFoodDb(query, limit),
      lookupChainMenu: async (chainName: string, itemQuery: string) =>
        lookupChainMenu(chainName, itemQuery),
      lookupBarcode: async (barcode: string) => {
        const found = await lookupBarcode(barcode);
        return found ? [found] : [];
      },
      getDailySummary: async (dateKey?: string) =>
        ensureRepo().getDailySummary(dateKey || activeDateRef.current),
    }),
    [ensureRepo],
  );

  const frequentMeals = useMemo<FrequentMealSuggestion[]>(() => {
    const cutoff = addDaysToDateKey(todayDateKey, -13);
    const last14Days = recentMeals.filter((m) => m.dateKey >= cutoff && m.dateKey <= todayDateKey);
    return getFrequentMeals(last14Days, 6);
  }, [recentMeals, todayDateKey]);

  const adaptiveTdee = useMemo<AdaptiveTdeeEstimate>(() => {
    const baselineTdeeKcal =
      biometrics?.tdeeKcal && biometrics.tdeeKcal > 0
        ? biometrics.tdeeKcal
        : goals.caloriesKcal +
          (goals.goalMode === 'cut' ? 400 : goals.goalMode === 'bulk' ? -300 : 0);
    const targetWeeklyRateKg = biometrics
      ? biometrics.weeklyRateKg
      : goals.goalMode === 'cut'
        ? -0.5
        : goals.goalMode === 'bulk'
          ? 0.25
          : 0;
    const dailyIntakes = recentMeals.map((m) => ({
      dateKey: m.dateKey,
      calories: m.totalCalories,
    }));
    return computeAdaptiveTdee({
      weights: weightLogs,
      dailyIntakes,
      baselineTdeeKcal,
      targetWeeklyRateKg,
    });
  }, [biometrics, goals.caloriesKcal, goals.goalMode, recentMeals, weightLogs]);

  const applyAdaptiveTarget = useCallback(async () => {
    const target = adaptiveTdee.suggestedDailyKcal;
    if (target === null || !Number.isFinite(target)) return;
    await saveGoals({ ...goals, caloriesKcal: Math.round(target) });
  }, [adaptiveTdee.suggestedDailyKcal, goals, saveGoals]);


  const value = useMemo<AppContextValue>(
    () => ({
      repo: ensureRepo(),
      isLoading,
      hasOnboarded,
      onboardingModalOpen,
      openOnboardingModal,
      closeOnboardingModal,
      todayDateKey,
      selectedDateKey,
      setSelectedDateKey,
      shiftSelectedDate,
      todaySummary,
      goals,
      habits,
      allHabits,
      habitLogs,
      allHabitLogs,
      allMeals,
      habitStreaks,
      streakDays,
      journey,
      activeDateKeys: activeDateKeys ?? NO_DATES,
      dataVersion,
      foodStats,
      providerState,
      providerConfig,
      toolDeps,
      biometrics,
      saveBiometrics,
      workoutsToday,
      recentWorkouts,
      totalWorkoutXp,
      todayCaloriesBurned,
      saveWorkout,
      deleteWorkout,
      health,
      pro,
      strictDay,
      subscriptionPlan,
      developerModeEnabled,
      openRouterKey,
      openRouterMonthlyCap,
      openRouterScansUsed,
      saveSubscriptionPlan,
      saveDeveloperByok,
      cloudSessionToken,
      cloudUsage,
      ensureAndSyncCloudSession,
      refreshCloudUsage,
      expenseTrackingEnabled,
      setExpenseTrackingEnabled,
      todaySpendSgd,
      monthSpendSgd,
      trackByHandEnabled,
      setTrackByHandEnabled,
      myFoods,
      saveMyFood,
      updateMyFood,
      deleteMyFood,
      lastAmounts,
      recordFoodAmount,
      weightLogs,
      adaptiveTdee,
      logWeight,
      applyAdaptiveTarget,
      frequentMeals,
      quickRelogMeal,
      aiPlans,
      setAiPlans,
      refreshData,
      syncConnectorMeals,
      saveMeal,
      updateMeal,
      deleteMeal,
      loadSampleSgDay,
      saveGoals,
      toggleHabit,
      addHabit,
      saveProviderSettings,
      generateMcpToken,
      turnOffConnector,
      recordProScanUsed,
      completeOnboarding,
      exportDataJson,
      exportDataCsv,
      resetAllLocalData,
      resetCount,
    }),
    [
      ensureRepo,
      isLoading,
      hasOnboarded,
      onboardingModalOpen,
      openOnboardingModal,
      closeOnboardingModal,
      todayDateKey,
      selectedDateKey,
      shiftSelectedDate,
      todaySummary,
      goals,
      habits,
      allHabits,
      habitLogs,
      allHabitLogs,
      allMeals,
      habitStreaks,
      streakDays,
      journey,
      activeDateKeys,
      dataVersion,
      foodStats,
      providerState,
      providerConfig,
      toolDeps,
      biometrics,
      saveBiometrics,
      workoutsToday,
      recentWorkouts,
      totalWorkoutXp,
      todayCaloriesBurned,
      saveWorkout,
      deleteWorkout,
      health,
      pro,
      strictDay,
      subscriptionPlan,
      developerModeEnabled,
      openRouterKey,
      openRouterMonthlyCap,
      openRouterScansUsed,
      saveSubscriptionPlan,
      saveDeveloperByok,
      cloudSessionToken,
      cloudUsage,
      ensureAndSyncCloudSession,
      refreshCloudUsage,
      expenseTrackingEnabled,
      setExpenseTrackingEnabled,
      todaySpendSgd,
      monthSpendSgd,
      trackByHandEnabled,
      setTrackByHandEnabled,
      myFoods,
      saveMyFood,
      updateMyFood,
      deleteMyFood,
      lastAmounts,
      recordFoodAmount,
      weightLogs,
      adaptiveTdee,
      logWeight,
      applyAdaptiveTarget,
      frequentMeals,
      quickRelogMeal,
      aiPlans,
      setAiPlans,
      refreshData,
      syncConnectorMeals,
      saveMeal,
      updateMeal,
      deleteMeal,
      loadSampleSgDay,
      saveGoals,
      toggleHabit,
      addHabit,
      saveProviderSettings,
      generateMcpToken,
      turnOffConnector,
      recordProScanUsed,
      completeOnboarding,
      exportDataJson,
      exportDataCsv,
      resetAllLocalData,
      resetCount,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside <AppProvider>');
  }
  return ctx;
}
