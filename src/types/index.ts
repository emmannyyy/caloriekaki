import type { JourneyState } from '../features/journey/state';

export type FoodSource =
  | 'hpb_sg_foodid'
  | 'sg_chain'
  | 'open_food_facts'
  | 'ai_estimate'
  | 'user_custom'
  /** Calculated from typical ingredient weights; no published figure exists. */
  | 'recipe_estimate';

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type AiProviderMode =
  | 'gemini_byok'
  | 'deepseek_byok'
  | 'openrouter_paid'
  /** The person's own Token Pass or OpenCode Go key. */
  | 'own_plan'
  | 'local_heuristic';

export interface SgFoodItem {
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
  source: FoodSource;
  chainName?: string;
  sourceUrl?: string;
}

/** A full dish before it was shared. */
export interface WholeDish {
  grams: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG?: number;
  sodiumMg?: number;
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
  confidence: number; // 0..1
  uncertaintyPct: number; // e.g., 5..10
  /** Other likely identities from a photo scan, offered as one-tap corrections. */
  alternatives?: string[];
  /** Set when the dish was shared: the full dish, and the fraction this person ate. */
  whole?: WholeDish;
  share?: number;
  /** `share` before leftovers were taken off, so doing it again starts from here. */
  shareBeforeLeftovers?: number;
  /** True when calories/macros were typed or corrected directly by hand. */
  manualOverride?: boolean;
}

export interface MealLog {
  id: string;
  loggedAt: string; // ISO 8601
  dateKey: string; // YYYY-MM-DD (SGT)
  mealType: MealType;
  title: string;
  /** Primary cover photo (kept for backwards compatibility). */
  photoUri?: string;
  /** All photos attached to this meal (up to 4), with photoUri as the cover. */
  photoUris?: string[];
  notes?: string;
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  uncertaintyPct: number;
  aiProvider: AiProviderMode;
  aiModel: string;
  items: MealItem[];
  /** Optional meal expense in SGD (used by optional expense tracking). */
  costSgd?: number;
  syncedAt?: string;
}

export interface MealReminderConfig {
  breakfast: { enabled: boolean; hour: number; minute: number };
  lunch: { enabled: boolean; hour: number; minute: number };
  dinner: { enabled: boolean; hour: number; minute: number };
}

export interface DailyGoals {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl: number;
  goalMode: 'cut' | 'maintain' | 'bulk';
  reminders: MealReminderConfig;
}

export interface Habit {
  id: string;
  name: string;
  icon: string;
  targetCount: number;
  unit: string;
  color: string;
  sortOrder: number;
  archived: boolean;
}

export interface HabitLog {
  id: string;
  habitId: string;
  dateKey: string; // YYYY-MM-DD
  count: number;
  updatedAt: string;
}

/** v1.1-ready schema stub for future gym/workout + equipment photo logging */
export interface WorkoutLogStub {
  id: string;
  loggedAt: string;
  dateKey: string;
  title: string;
  activityType: 'run' | 'gym' | 'walk' | 'cycle' | 'other';
  durationMin: number;
  caloriesBurned: number;
  photoUri?: string;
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
  meals: MealLog[];
}

export type StreamEvent =
  | {
      type: 'status';
      message: string;
      detectedItem?: string;
      progressPct?: number;
      imageUris?: string[];
    }
  | { type: 'token'; text: string }
  | { type: 'tool_call'; name: string; args: Record<string, unknown> }
  | { type: 'tool_result'; name: string; summary: string }
  | { type: 'partial_meal'; draft: Partial<MealDraft> }
  | { type: 'final_meal'; draft: MealDraft }
  | { type: 'error'; message: string };

export interface MealDraft {
  title: string;
  mealType: MealType;
  items: MealItem[];
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  uncertaintyPct: number;
  reasoning: string;
  aiProvider: AiProviderMode;
  aiModel: string;
}

export interface ClamLedgerEntry {
  id: string;
  kind: 'spend' | 'refund';
  itemId: string;
  amount: number;
  createdAt: string;
}

export interface ReferralRedeemedStatus {
  status: 'pending' | 'qualified';
  daysLogged: number;
  daysRequired: number;
  rewardClams: number;
}

/** Free months of Pro for bringing friends, all from the server. */
export interface FreeMonths {
  friendsPerMonth: number;
  monthDays: number;
  maxMonths: number;
  /** Friends who count towards a month. Can be fewer than `qualifiedCount`. */
  friendsCounted: number;
  monthsEarned: number;
  monthsUsed: number;
  monthsReady: number;
  /** When the free month running now ends, or the last one ended. Zero without one. */
  rewardEndsAt: number;
}

export interface ReferralCache {
  code: string;
  qualifiedCount: number;
  pendingCount: number;
  bonusClamsEarned: number;
  inviteOutfitUnlocked: boolean;
  redeemed: ReferralRedeemedStatus | null;
  pendingCode?: string;
  /** Missing when the server doesn't offer free months. */
  freeMonths?: FreeMonths;
  updatedAt: number;
}

export interface ExportBundle {
  schemaVersion: '1.0.0';
  app: 'Otterly Fit';
  exportedAt: string;
  goals: DailyGoals;
  meals: MealLog[];
  habits: Habit[];
  habitLogs: HabitLog[];
  workouts: WorkoutLogStub[];
  /** Kaki's outfit, reminder choice and what was already celebrated. */
  journey?: JourneyState;
  /** Clam shop spend/refund ledger (optional for backwards compatibility with older backups). */
  clamLedger?: ClamLedgerEntry[];
}

/* -------------------------------------------------------------------------- */
/*  v2.0 Biometric Profile, Training & Hybrid Athlete, IPPT, Physique Vault   */
/* -------------------------------------------------------------------------- */

export type BiologicalSex = 'male' | 'female' | 'unspecified';


export type ActivityLevel =
  | 'sedentary'
  | 'light'
  | 'moderate'
  | 'very_active'
  | 'athlete';

export type FitnessGoalType =
  | 'lose_fat'
  | 'recomp'
  | 'maintain'
  | 'lean_bulk'
  | 'race_performance';

export type TrainingStyle = 'gym' | 'running' | 'hyrox' | 'bft' | 'revel' | 'f45' | 'ippt' | 'other';

export interface UserBiometrics {
  sex: BiologicalSex;
  age: number;
  heightCm: number;
  currentWeightKg: number;
  targetWeightKg: number;
  activityLevel: ActivityLevel;
  goalType: FitnessGoalType;
  weeklyRateKg: number; // e.g. -0.5 for cut, 0 for maintain, +0.25 for lean bulk
  trainingStyles: TrainingStyle[];
  /** Sports by name, from `data/activities.ts`. Missing on plans made before they could be picked. */
  sports?: string[];
  sgPrefs: {
    hawkerRegular: boolean;
    highProtein: boolean;
    kosongDrinks: boolean;
  };
  eatBackWorkouts: boolean;
  bmrKcal: number;
  tdeeKcal: number;
  projectedWeeks?: number;
  projectedDate?: string;
}

export type EquipmentType =
  | 'barbell'
  | 'dumbbell'
  | 'cable'
  | 'machine'
  | 'kettlebell'
  | 'bodyweight'
  | 'erg'
  | 'sled'
  | 'sandbag'
  | 'cardio';

export type ExerciseTrackingType =
  | 'weight_reps'
  | 'bodyweight_reps'
  | 'distance_time'
  | 'time_only'
  | 'hyrox_station';

export interface ExerciseDefinition {
  id: string;
  name: string;
  category: TrainingStyle;
  muscleGroup: string;
  equipment: EquipmentType;
  trackingType: ExerciseTrackingType;
  metValue: number;
  defaultTarget?: string;
  cues?: string;
}

export interface WorkoutSet {
  setNumber: number;
  reps?: number;
  weightKg?: number;
  distanceM?: number;
  durationSec?: number;
  rpe?: number;
  completed: boolean;
  isPr?: boolean;
}

export interface WorkoutExerciseLog {
  exerciseId: string;
  name: string;
  equipment: EquipmentType;
  sets: WorkoutSet[];
}

export interface RunMetrics {
  distanceKm: number;
  durationSec: number;
  paceSecPerKm: number;
  runType: 'easy' | 'tempo' | 'intervals' | 'long' | '5k' | '10k' | 'half_marathon' | 'marathon';
  avgHr?: number;
  route?: string;
}

export interface HyroxSplit {
  station: string;
  target: string;
  durationSec: number;
  completed: boolean;
}

export interface BftSessionMetrics {
  classType:
    | 'Cardio U'
    | 'Cardio Summit'
    | 'Strength'
    | 'Pump'
    | 'Hyper'
    | 'Shred'
    | 'Power'
    | 'Balanced'
    | '8WL';
  avgHrPct?: number;
  medal?: 'Gold' | 'Silver' | 'Bronze';
}

export interface RevelSessionMetrics {
  classType: 'Spin' | 'HIIT' | 'Rhythm Ride' | 'Strength & Sweat';
  avgOutputW?: number;
  avgCadenceRpm?: number;
  rounds?: number;
}

export type F45ClassType = 'Cardio' | 'Strength' | 'Hybrid';

export interface F45SessionMetrics {
  classType: F45ClassType;
  className?: string;
  effort?: 'low' | 'moderate' | 'high';
}

export type IpptVocation = 'standard' | 'commando_diver_guards';
export type IpptAward = 'Gold' | 'Silver' | 'Pass (Incentive)' | 'Pass' | 'Fail';

export interface IpptResult {
  age: number;
  ageGroup: number; // 1..14
  ageBracketLabel: string;
  vocation: IpptVocation;
  pushUps: number;
  sitUps: number;
  runTimeSec: number;
  pushUpPts: number;
  sitUpPts: number;
  runPts: number;
  totalPts: number;
  award: IpptAward;
  cashAwardSgd: number;
  nextTierTip: string;
}

export interface WorkoutSession {
  id: string;
  loggedAt: string;
  dateKey: string;
  category: TrainingStyle;
  title: string;
  durationMin: number;
  caloriesBurned: number;
  totalVolumeKg?: number;
  xpEarned: number;
  notes?: string;
  exercises: WorkoutExerciseLog[];
  runMetrics?: RunMetrics;
  hyroxDivision?: 'men_open' | 'men_pro' | 'women_open' | 'women_pro';
  hyroxSplits?: HyroxSplit[];
  bftMetrics?: BftSessionMetrics;
  revelMetrics?: RevelSessionMetrics;
  f45Metrics?: F45SessionMetrics;
  ipptResult?: IpptResult;
  /** What was done when category is 'other', e.g. "Badminton". */
  activity?: string;
  /** Set when a watch or another app measured this session. */
  health?: WorkoutHealthLink;
  /** Our own copy in Apple Health, so it can be removed again. */
  healthSavedUuid?: string;
}

export interface WorkoutHealthLink {
  uuid: string;
  /** App or watch that recorded it, e.g. "Apple Watch" or "WHOOP". */
  source: string;
  /** True when the session exists only because it was imported. */
  imported: boolean;
}

export type PhysiqueAngle = 'front' | 'side' | 'back';

/** Strictly local-only encrypted-metadata vault record. NEVER uploaded or exported. */
export interface PhysiqueEntry {
  id: string;
  takenAt: string;
  dateKey: string;
  monthKey: string; // YYYY-MM
  angle: PhysiqueAngle;
  localFilePath: string;
  weightKg?: number;
  waistCm?: number;
  note?: string;
}

export interface StrictDaySummary {
  dateKey: string;
  mealsLogged: number;
  workoutDone: boolean;
  habitsRatio: number;
  isStrictComplete: boolean;
  strictStreakDays: number;
  xpTotal: number;
  rankTitle: string;
  rankProgress: number; // 0..1
}

