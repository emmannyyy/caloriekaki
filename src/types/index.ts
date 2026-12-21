export type FoodSource =
  | 'hpb_sg_foodid'
  | 'sg_chain'
  | 'open_food_facts'
  | 'ai_estimate'
  | 'user_custom';

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type AiProviderMode =
  | 'gemini_byok'
  | 'deepseek_byok'
  | 'openrouter_paid'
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
}

export interface MealLog {
  id: string;
  loggedAt: string; // ISO 8601
  dateKey: string; // YYYY-MM-DD (SGT)
  mealType: MealType;
  title: string;
  photoUri?: string;
  notes?: string;
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  uncertaintyPct: number;
  aiProvider: AiProviderMode;
  aiModel: string;
  items: MealItem[];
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
  | { type: 'status'; message: string }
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

export interface ExportBundle {
  schemaVersion: '1.0.0';
  app: 'CalorieKaki';
  exportedAt: string;
  goals: DailyGoals;
  meals: MealLog[];
  habits: Habit[];
  habitLogs: HabitLog[];
  workouts: WorkoutLogStub[];
}
