import { resolveMealPhoto } from '../services/mealPhotos';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { WorkoutRepo } from './workoutRepo';
import type {
  AiProviderMode,
  ClamLedgerEntry,
  DailyGoals,
  DailySummary,
  ExportBundle,
  Habit,
  HabitLog,
  MealItem,
  MealLog,
  MealType,
  ReferralCache,
  WorkoutLogStub,
  WorkoutSession,
} from '../types';
import { computeJourney } from '../features/journey/engine';
import { parseJourneyState, type JourneyState } from '../features/journey/state';
import { workoutForExport } from './exportWorkouts';
import {
  DEFAULT_GOALS,
  DEFAULT_HABITS,
  SCHEMA_SQL,
} from './schema';

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Returns the Singapore-time (UTC+8) date key as YYYY-MM-DD. */
export function getSgtDateKey(date: Date = new Date()): string {
  return new Date(date.getTime() + SGT_OFFSET_MS).toISOString().slice(0, 10);
}

/** Adds (or subtracts) whole calendar days to a YYYY-MM-DD date key. */
export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utc = Date.UTC(year, month - 1, day) + deltaDays * DAY_MS;
  return new Date(utc).toISOString().slice(0, 10);
}

/** SGT date key + local clock time parts for a given instant. */
export function getSgtClock(date: Date = new Date()): {
  dateKey: string;
  hour: number;
  minute: number;
  minutesOfDay: number;
} {
  const shifted = new Date(date.getTime() + SGT_OFFSET_MS);
  return {
    dateKey: shifted.toISOString().slice(0, 10),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    minutesOfDay: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Plain days in a row, for single habits. The app's streak is `computeJourney`. */
function computeStreak(dateKeys: Iterable<string>, todayDateKey: string): number {
  const logged = new Set(dateKeys);
  // A streak stays alive until the end of today even if today isn't logged yet.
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

function habitLogId(habitId: string, dateKey: string): string {
  return `habitlog-${habitId}-${dateKey}`;
}

export interface StorageAdapter {
  /** True when this launch made the database, so nothing was logged here before. */
  isNew?(): Promise<boolean>;
  saveMeal(meal: MealLog): Promise<void>;
  updateMeal(meal: MealLog): Promise<void>;
  deleteMeal(id: string): Promise<void>;
  getMealById?(id: string): Promise<MealLog | null>;
  getMealsByDate(dateKey: string): Promise<MealLog[]>;
  getMealsRange(start: string, end: string): Promise<MealLog[]>;
  getAllMeals(): Promise<MealLog[]>;
  getAllHabitLogs(): Promise<HabitLog[]>;
  getDailySummary(dateKey: string): Promise<DailySummary>;
  /** Every date with a meal or a workout, in no particular order. */
  getActiveDateKeys(): Promise<string[]>;
  /** The app's one streak, rest day passes included. */
  getStreakDays(todayDateKey: string): Promise<number>;
  getJourneyState(): Promise<JourneyState | null>;
  saveJourneyState(state: JourneyState): Promise<void>;
  listClamLedger(): Promise<ClamLedgerEntry[]>;
  recordClamSpend(entry: ClamLedgerEntry): Promise<void>;
  getReferralCache(): Promise<ReferralCache | null>;
  saveReferralCache(cache: ReferralCache | null): Promise<void>;
  getGoals(): Promise<DailyGoals>;
  saveGoals(goals: DailyGoals): Promise<void>;
  listHabits(): Promise<Habit[]>;
  saveHabit(habit: Habit): Promise<void>;
  toggleOrIncrementHabit(habitId: string, dateKey: string, delta?: number): Promise<HabitLog>;
  getHabitLogsByDate(dateKey: string): Promise<HabitLog[]>;
  getHabitStreak(habitId: string, todayDateKey: string): Promise<number>;
  exportAllData(): Promise<ExportBundle>;
  importBundle(bundle: ExportBundle): Promise<void>;
  wipeAllLocalData(): Promise<void>;
}

function validateBundle(bundle: ExportBundle): void {
  if (!bundle || typeof bundle !== 'object') {
    throw new Error('Invalid export bundle: expected an object');
  }
  if (
    !Array.isArray(bundle.meals) ||
    !Array.isArray(bundle.habits) ||
    !Array.isArray(bundle.habitLogs)
  ) {
    throw new Error('Invalid export bundle: meals, habits and habitLogs must be arrays');
  }
  if (!bundle.goals || typeof bundle.goals !== 'object') {
    throw new Error('Invalid export bundle: missing goals');
  }
}

/* -------------------------------------------------------------------------- */
/* Pure TypeScript implementation (Jest, headless evals, previews)            */
/* -------------------------------------------------------------------------- */

export class InMemoryRepository implements StorageAdapter {
  private meals = new Map<string, MealLog>();
  private goals: DailyGoals | null = clone(DEFAULT_GOALS);
  private habits = new Map<string, Habit>();
  private habitLogs = new Map<string, HabitLog>();
  private workouts = new Map<string, WorkoutLogStub>();
  private journey: JourneyState | null = null;
  private clamLedger: ClamLedgerEntry[] = [];
  private referralCache: ReferralCache | null = null;

  constructor(options: { seedDefaults?: boolean } = {}) {
    if (options.seedDefaults !== false) {
      this.seedDefaults();
    }
  }

  private seedDefaults(): void {
    if (!this.goals) {
      this.goals = clone(DEFAULT_GOALS);
    }
    for (const habit of DEFAULT_HABITS) {
      if (!this.habits.has(habit.id)) {
        this.habits.set(habit.id, clone(habit));
      }
    }
  }

  async saveMeal(meal: MealLog): Promise<void> {
    this.meals.set(meal.id, clone(meal));
  }

  async updateMeal(meal: MealLog): Promise<void> {
    this.meals.set(meal.id, clone(meal));
  }

  async deleteMeal(id: string): Promise<void> {
    this.meals.delete(id);
  }

  async getMealById(id: string): Promise<MealLog | null> {
    const meal = this.meals.get(id);
    return meal ? clone(meal) : null;
  }

  async getMealsByDate(dateKey: string): Promise<MealLog[]> {
    return Array.from(this.meals.values())
      .filter((meal) => meal.dateKey === dateKey)
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map(clone);
  }

  async getMealsRange(start: string, end: string): Promise<MealLog[]> {
    return Array.from(this.meals.values())
      .filter((meal) => meal.dateKey >= start && meal.dateKey <= end)
      .sort(
        (a, b) =>
          a.dateKey.localeCompare(b.dateKey) || a.loggedAt.localeCompare(b.loggedAt),
      )
      .map(clone);
  }

  async getAllMeals(): Promise<MealLog[]> {
    return Array.from(this.meals.values())
      .sort(
        (a, b) =>
          a.dateKey.localeCompare(b.dateKey) || a.loggedAt.localeCompare(b.loggedAt),
      )
      .map(clone);
  }

  async getAllHabitLogs(): Promise<HabitLog[]> {
    return Array.from(this.habitLogs.values())
      .sort(
        (a, b) =>
          a.dateKey.localeCompare(b.dateKey) || a.habitId.localeCompare(b.habitId),
      )
      .map(clone);
  }

  async getDailySummary(dateKey: string): Promise<DailySummary> {
    const meals = await this.getMealsByDate(dateKey);
    const goals = await this.getGoals();
    const streakDays = await this.getStreakDays(dateKey);
    return {
      dateKey,
      totalCalories: meals.reduce((sum, meal) => sum + meal.totalCalories, 0),
      totalProteinG: meals.reduce((sum, meal) => sum + meal.totalProteinG, 0),
      totalCarbsG: meals.reduce((sum, meal) => sum + meal.totalCarbsG, 0),
      totalFatG: meals.reduce((sum, meal) => sum + meal.totalFatG, 0),
      mealCount: meals.length,
      goals,
      streakDays,
      meals,
    };
  }

  async getActiveDateKeys(): Promise<string[]> {
    return [...new Set([...this.meals.values(), ...this.workouts.values()].map((log) => log.dateKey))];
  }

  async getStreakDays(todayDateKey: string): Promise<number> {
    return computeJourney(await this.getActiveDateKeys(), todayDateKey).streak;
  }

  async getJourneyState(): Promise<JourneyState | null> {
    return this.journey ? clone(this.journey) : null;
  }

  async saveJourneyState(state: JourneyState): Promise<void> {
    this.journey = clone(state);
  }

  async listClamLedger(): Promise<ClamLedgerEntry[]> {
    return clone(this.clamLedger);
  }

  async recordClamSpend(entry: ClamLedgerEntry): Promise<void> {
    if (this.clamLedger.some((row) => row.id === entry.id)) return;
    this.clamLedger.push(clone(entry));
  }

  async getReferralCache(): Promise<ReferralCache | null> {
    return this.referralCache ? clone(this.referralCache) : null;
  }

  async saveReferralCache(cache: ReferralCache | null): Promise<void> {
    this.referralCache = cache ? clone(cache) : null;
  }

  async getGoals(): Promise<DailyGoals> {
    return clone(this.goals ?? DEFAULT_GOALS);
  }

  async saveGoals(goals: DailyGoals): Promise<void> {
    this.goals = clone(goals);
  }

  async listHabits(): Promise<Habit[]> {
    return Array.from(this.habits.values())
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map(clone);
  }

  async saveHabit(habit: Habit): Promise<void> {
    this.habits.set(habit.id, clone(habit));
  }

  async toggleOrIncrementHabit(
    habitId: string,
    dateKey: string,
    delta: number = 1,
  ): Promise<HabitLog> {
    if (!this.habits.has(habitId)) {
      throw new Error(`Habit not found: ${habitId}`);
    }
    const key = `${habitId}|${dateKey}`;
    const existing = this.habitLogs.get(key);
    const nextCount = Math.max(0, (existing?.count ?? 0) + delta);
    const updatedAt = new Date().toISOString();
    const log: HabitLog = {
      id: existing?.id ?? habitLogId(habitId, dateKey),
      habitId,
      dateKey,
      count: nextCount,
      updatedAt,
    };
    if (nextCount <= 0) {
      this.habitLogs.delete(key);
    } else {
      this.habitLogs.set(key, clone(log));
    }
    return log;
  }

  async getHabitLogsByDate(dateKey: string): Promise<HabitLog[]> {
    return Array.from(this.habitLogs.values())
      .filter((log) => log.dateKey === dateKey)
      .sort((a, b) => a.habitId.localeCompare(b.habitId))
      .map(clone);
  }

  async getHabitStreak(habitId: string, todayDateKey: string): Promise<number> {
    const habit = this.habits.get(habitId);
    if (!habit) {
      return 0;
    }
    const completedDates = new Set<string>();
    for (const log of this.habitLogs.values()) {
      if (log.habitId === habitId && log.count >= habit.targetCount) {
        completedDates.add(log.dateKey);
      }
    }
    return computeStreak(completedDates, todayDateKey);
  }

  async exportAllData(): Promise<ExportBundle> {
    return {
      schemaVersion: '1.0.0',
      app: 'Otterly Fit',
      exportedAt: new Date().toISOString(),
      goals: await this.getGoals(),
      meals: Array.from(this.meals.values())
        .sort(
          (a, b) =>
            a.dateKey.localeCompare(b.dateKey) || a.loggedAt.localeCompare(b.loggedAt),
        )
        .map(clone),
      habits: await this.listHabits(),
      habitLogs: Array.from(this.habitLogs.values())
        .sort(
          (a, b) =>
            a.dateKey.localeCompare(b.dateKey) || a.habitId.localeCompare(b.habitId),
        )
        .map(clone),
      workouts: Array.from(this.workouts.values())
        .sort(
          (a, b) =>
            a.dateKey.localeCompare(b.dateKey) || a.loggedAt.localeCompare(b.loggedAt),
        )
        .map(clone),
      ...(this.journey ? { journey: clone(this.journey) } : {}),
      ...(this.clamLedger.length > 0 ? { clamLedger: clone(this.clamLedger) } : {}),
    };
  }

  async importBundle(bundle: ExportBundle): Promise<void> {
    validateBundle(bundle);
    this.meals = new Map();
    this.habits = new Map();
    this.habitLogs = new Map();
    this.workouts = new Map();
    this.journey = parseJourneyState(bundle.journey);
    this.clamLedger = Array.isArray(bundle.clamLedger)
      ? bundle.clamLedger
          .filter(
            (entry): entry is ClamLedgerEntry =>
              Boolean(entry) &&
              typeof entry.id === 'string' &&
              (entry.kind === 'spend' || entry.kind === 'refund') &&
              typeof entry.itemId === 'string' &&
              typeof entry.amount === 'number' &&
              Number.isFinite(entry.amount) &&
              entry.amount > 0 &&
              typeof entry.createdAt === 'string',
          )
          .map((entry) => ({ ...clone(entry), amount: Math.round(entry.amount) }))
      : [];
    this.referralCache = null;
    this.goals = clone(bundle.goals);
    for (const meal of bundle.meals) {
      this.meals.set(meal.id, clone(meal));
    }
    for (const habit of bundle.habits) {
      this.habits.set(habit.id, clone(habit));
    }
    for (const log of bundle.habitLogs) {
      this.habitLogs.set(`${log.habitId}|${log.dateKey}`, clone(log));
    }
    for (const workout of bundle.workouts ?? []) {
      this.workouts.set(workout.id, clone(workout));
    }
  }

  async wipeAllLocalData(): Promise<void> {
    this.meals.clear();
    this.goals = null;
    this.habits.clear();
    this.habitLogs.clear();
    this.workouts.clear();
    this.journey = null;
    this.clamLedger = [];
    this.referralCache = null;
  }
}

/* -------------------------------------------------------------------------- */
/* Expo SQLite implementation (iOS / Android runtime)                         */
/* -------------------------------------------------------------------------- */

interface MealRow {
  id: string;
  logged_at: string;
  date_key: string;
  meal_type: MealType;
  title: string;
  photo_uri: string | null;
  notes: string | null;
  total_calories: number;
  total_protein_g: number;
  total_carbs_g: number;
  total_fat_g: number;
  uncertainty_pct: number;
  ai_provider: AiProviderMode;
  ai_model: string;
  items_json: string;
  cost_sgd: number | null;
  synced_at: string | null;
}

interface HabitRow {
  id: string;
  name: string;
  icon: string;
  target_count: number;
  unit: string;
  color: string;
  sort_order: number;
  archived: number;
}

interface HabitLogRow {
  id: string;
  habit_id: string;
  date_key: string;
  count: number;
  updated_at: string;
}

interface GoalRow {
  calories_kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  water_ml: number;
  goal_mode: DailyGoals['goalMode'];
  reminders_json: string;
}

interface WorkoutRow {
  id: string;
  logged_at: string;
  date_key: string;
  title: string;
  activity_type: WorkoutLogStub['activityType'];
  duration_min: number;
  calories_burned: number;
  photo_uri: string | null;
  exercises_json: string | null;
}

interface ClamLedgerRow {
  id: string;
  kind: 'spend' | 'refund';
  item_id: string;
  amount: number;
  created_at: string;
}

function rowToClamLedger(row: ClamLedgerRow): ClamLedgerEntry {
  return {
    id: row.id,
    kind: row.kind,
    itemId: row.item_id,
    amount: Math.round(row.amount),
    createdAt: row.created_at,
  };
}

function rowToMeal(row: MealRow): MealLog {
  let items: MealItem[] = [];
  try {
    items = JSON.parse(row.items_json) as MealItem[];
  } catch {
    items = [];
  }
  return {
    id: row.id,
    loggedAt: row.logged_at,
    dateKey: row.date_key,
    mealType: row.meal_type,
    title: row.title,
    photoUri: resolveMealPhoto(row.photo_uri ?? undefined),
    notes: row.notes ?? undefined,
    totalCalories: row.total_calories,
    totalProteinG: row.total_protein_g,
    totalCarbsG: row.total_carbs_g,
    totalFatG: row.total_fat_g,
    uncertaintyPct: row.uncertainty_pct,
    aiProvider: row.ai_provider,
    aiModel: row.ai_model,
    items,
    ...(typeof row.cost_sgd === 'number' && Number.isFinite(row.cost_sgd)
      ? { costSgd: row.cost_sgd }
      : {}),
    syncedAt: row.synced_at ?? undefined,
  };
}

function rowToHabit(row: HabitRow): Habit {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    targetCount: row.target_count,
    unit: row.unit,
    color: row.color,
    sortOrder: row.sort_order,
    archived: row.archived === 1,
  };
}

function rowToHabitLog(row: HabitLogRow): HabitLog {
  return {
    id: row.id,
    habitId: row.habit_id,
    dateKey: row.date_key,
    count: row.count,
    updatedAt: row.updated_at,
  };
}

function rowToWorkout(row: WorkoutRow): WorkoutLogStub {
  return {
    id: row.id,
    loggedAt: row.logged_at,
    dateKey: row.date_key,
    title: row.title,
    activityType: row.activity_type,
    durationMin: row.duration_min,
    caloriesBurned: row.calories_burned,
    photoUri: row.photo_uri ?? undefined,
    exercisesJson: row.exercises_json ?? undefined,
  };
}

function sessionToWorkoutStub(session: WorkoutSession): WorkoutLogStub {
  const activityType: WorkoutLogStub['activityType'] =
    session.category === 'gym' ? 'gym' : session.category === 'running' ? 'run' : 'other';
  return {
    id: session.id,
    loggedAt: session.loggedAt,
    dateKey: session.dateKey,
    title: session.title,
    activityType,
    durationMin: session.durationMin,
    caloriesBurned: session.caloriesBurned,
    exercisesJson: JSON.stringify({ v: 2, session }),
  };
}

export class ExpoSqliteRepository implements StorageAdapter {
  private dbPromise: Promise<SQLiteDatabase> | null = null;
  private created = false;

  constructor(
    private readonly databaseName: string = 'caloriekaki.db',
    private readonly extraWorkoutRepo?: WorkoutRepo,
  ) {}

  private async openAndInit(): Promise<SQLiteDatabase> {
    const SQLite = await import('expo-sqlite');
    const db = await SQLite.openDatabaseAsync(this.databaseName);
    await db.execAsync(SCHEMA_SQL);
    // Migration for pre-existing installs that created `meals` before the
    // optional expense-tracking `cost_sgd` column existed.
    try {
      await db.execAsync('ALTER TABLE meals ADD COLUMN cost_sgd REAL');
    } catch {
      // Column already exists (new install) or migration is a no-op.
    }
    const seeded = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = 'seeded'",
    );
    if (!seeded) {
      await db.withTransactionAsync(async () => {
        await this.insertGoals(db, DEFAULT_GOALS);
        for (const habit of DEFAULT_HABITS) {
          await this.upsertHabit(db, habit);
        }
        await db.runAsync(
          "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('seeded', '1')",
        );
      });
      this.created = true;
    }
    return db;
  }

  /** True when this launch made the database, so nothing was logged here before. */
  async isNew(): Promise<boolean> {
    await this.getDb();
    return this.created;
  }

  private getDb(): Promise<SQLiteDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = this.openAndInit().catch((error) => {
        this.dbPromise = null;
        throw error;
      });
    }
    return this.dbPromise;
  }

  private async insertGoals(db: SQLiteDatabase, goals: DailyGoals): Promise<void> {
    await db.runAsync(
      `INSERT INTO daily_goals
        (id, calories_kcal, protein_g, carbs_g, fat_g, water_ml, goal_mode, reminders_json, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         calories_kcal = excluded.calories_kcal,
         protein_g = excluded.protein_g,
         carbs_g = excluded.carbs_g,
         fat_g = excluded.fat_g,
         water_ml = excluded.water_ml,
         goal_mode = excluded.goal_mode,
         reminders_json = excluded.reminders_json,
         updated_at = excluded.updated_at`,
      [
        goals.caloriesKcal,
        goals.proteinG,
        goals.carbsG,
        goals.fatG,
        goals.waterMl,
        goals.goalMode,
        JSON.stringify(goals.reminders),
        new Date().toISOString(),
      ],
    );
  }

  private async upsertHabit(db: SQLiteDatabase, habit: Habit): Promise<void> {
    await db.runAsync(
      `INSERT INTO habits
        (id, name, icon, target_count, unit, color, sort_order, archived)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         icon = excluded.icon,
         target_count = excluded.target_count,
         unit = excluded.unit,
         color = excluded.color,
         sort_order = excluded.sort_order,
         archived = excluded.archived`,
      [
        habit.id,
        habit.name,
        habit.icon,
        habit.targetCount,
        habit.unit,
        habit.color,
        habit.sortOrder,
        habit.archived ? 1 : 0,
      ],
    );
  }

  private async upsertMeal(db: SQLiteDatabase, meal: MealLog): Promise<void> {
    await db.runAsync(
      `INSERT INTO meals
        (id, logged_at, date_key, meal_type, title, photo_uri, notes,
         total_calories, total_protein_g, total_carbs_g, total_fat_g,
         uncertainty_pct, ai_provider, ai_model, items_json, cost_sgd, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         logged_at = excluded.logged_at,
         date_key = excluded.date_key,
         meal_type = excluded.meal_type,
         title = excluded.title,
         photo_uri = excluded.photo_uri,
         notes = excluded.notes,
         total_calories = excluded.total_calories,
         total_protein_g = excluded.total_protein_g,
         total_carbs_g = excluded.total_carbs_g,
         total_fat_g = excluded.total_fat_g,
         uncertainty_pct = excluded.uncertainty_pct,
         ai_provider = excluded.ai_provider,
         ai_model = excluded.ai_model,
         items_json = excluded.items_json,
         cost_sgd = excluded.cost_sgd,
         synced_at = excluded.synced_at`,
      [
        meal.id,
        meal.loggedAt,
        meal.dateKey,
        meal.mealType,
        meal.title,
        meal.photoUri ?? null,
        meal.notes ?? null,
        meal.totalCalories,
        meal.totalProteinG,
        meal.totalCarbsG,
        meal.totalFatG,
        meal.uncertaintyPct,
        meal.aiProvider,
        meal.aiModel,
        JSON.stringify(meal.items ?? []),
        meal.costSgd ?? null,
        meal.syncedAt ?? null,
      ],
    );
    await db.runAsync('DELETE FROM meal_items WHERE meal_id = ?', [meal.id]);
    for (let index = 0; index < (meal.items ?? []).length; index += 1) {
      const item = meal.items[index];
      await db.runAsync(
        `INSERT INTO meal_items
          (id, meal_id, name, matched_food_id, portion_label, portion_multiplier,
           grams, calories, protein_g, carbs_g, fat_g, fiber_g, sodium_mg,
           source, source_label, confidence, uncertainty_pct, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `${meal.id}:${item.id}:${index}`,
          meal.id,
          item.name,
          item.matchedFoodId ?? null,
          item.portionLabel,
          item.portionMultiplier,
          item.grams,
          item.calories,
          item.proteinG,
          item.carbsG,
          item.fatG,
          item.fiberG ?? null,
          item.sodiumMg ?? null,
          item.source,
          item.sourceLabel,
          item.confidence,
          item.uncertaintyPct,
          index,
        ],
      );
    }
  }

  async saveMeal(meal: MealLog): Promise<void> {
    const db = await this.getDb();
    await db.withTransactionAsync(async () => {
      await this.upsertMeal(db, meal);
    });
  }

  async updateMeal(meal: MealLog): Promise<void> {
    const db = await this.getDb();
    await db.withTransactionAsync(async () => {
      await this.upsertMeal(db, meal);
    });
  }

  async deleteMeal(id: string): Promise<void> {
    const db = await this.getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM meal_items WHERE meal_id = ?', [id]);
      await db.runAsync('DELETE FROM meals WHERE id = ?', [id]);
    });
  }

  async getMealById(id: string): Promise<MealLog | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<MealRow>('SELECT * FROM meals WHERE id = ?', [id]);
    return row ? rowToMeal(row) : null;
  }

  async getMealsByDate(dateKey: string): Promise<MealLog[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<MealRow>(
      'SELECT * FROM meals WHERE date_key = ? ORDER BY logged_at ASC',
      [dateKey],
    );
    return rows.map(rowToMeal);
  }

  async getMealsRange(start: string, end: string): Promise<MealLog[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<MealRow>(
      'SELECT * FROM meals WHERE date_key >= ? AND date_key <= ? ORDER BY date_key ASC, logged_at ASC',
      [start, end],
    );
    return rows.map(rowToMeal);
  }

  async getAllMeals(): Promise<MealLog[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<MealRow>(
      'SELECT * FROM meals ORDER BY date_key ASC, logged_at ASC',
    );
    return rows.map(rowToMeal);
  }

  async getAllHabitLogs(): Promise<HabitLog[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<HabitLogRow>(
      'SELECT * FROM habit_logs ORDER BY date_key ASC, habit_id ASC',
    );
    return rows.map(rowToHabitLog);
  }

  async getDailySummary(dateKey: string): Promise<DailySummary> {
    const meals = await this.getMealsByDate(dateKey);
    const goals = await this.getGoals();
    const streakDays = await this.getStreakDays(dateKey);
    return {
      dateKey,
      totalCalories: meals.reduce((sum, meal) => sum + meal.totalCalories, 0),
      totalProteinG: meals.reduce((sum, meal) => sum + meal.totalProteinG, 0),
      totalCarbsG: meals.reduce((sum, meal) => sum + meal.totalCarbsG, 0),
      totalFatG: meals.reduce((sum, meal) => sum + meal.totalFatG, 0),
      mealCount: meals.length,
      goals,
      streakDays,
      meals,
    };
  }

  async getActiveDateKeys(): Promise<string[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<{ date_key: string }>(
      'SELECT date_key FROM meals UNION SELECT date_key FROM workouts',
    );
    const keys = new Set(rows.map((row) => row.date_key));
    const extra = this.extraWorkoutRepo;
    if (extra?.listWorkoutDateKeys) {
      for (const day of await extra.listWorkoutDateKeys()) keys.add(day);
    } else if (extra) {
      const sessions = extra.listAllWorkouts ? await extra.listAllWorkouts() : await extra.listRecentWorkouts(100_000);
      for (const session of sessions) keys.add(session.dateKey);
    }
    return Array.from(keys);
  }

  async getStreakDays(todayDateKey: string): Promise<number> {
    return computeJourney(await this.getActiveDateKeys(), todayDateKey).streak;
  }

  async getJourneyState(): Promise<JourneyState | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = 'journey'",
    );
    if (!row) return null;
    try {
      return parseJourneyState(JSON.parse(row.value));
    } catch {
      return null;
    }
  }

  async saveJourneyState(state: JourneyState): Promise<void> {
    const db = await this.getDb();
    await db.runAsync("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('journey', ?)", [
      JSON.stringify(state),
    ]);
  }

  async listClamLedger(): Promise<ClamLedgerEntry[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<ClamLedgerRow>(
      'SELECT * FROM clam_ledger ORDER BY created_at ASC, id ASC',
    );
    return rows.map(rowToClamLedger);
  }

  async recordClamSpend(entry: ClamLedgerEntry): Promise<void> {
    const db = await this.getDb();
    await db.runAsync(
      `INSERT OR IGNORE INTO clam_ledger (id, kind, item_id, amount, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [entry.id, entry.kind, entry.itemId, Math.round(entry.amount), entry.createdAt],
    );
  }

  async getReferralCache(): Promise<ReferralCache | null> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM app_meta WHERE key = 'referral_status'",
    );
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.value) as ReferralCache;
      if (!parsed || typeof parsed !== 'object') return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async saveReferralCache(cache: ReferralCache | null): Promise<void> {
    const db = await this.getDb();
    if (!cache) {
      await db.runAsync("DELETE FROM app_meta WHERE key = 'referral_status'");
      return;
    }
    await db.runAsync("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('referral_status', ?)", [
      JSON.stringify(cache),
    ]);
  }

  async getGoals(): Promise<DailyGoals> {
    const db = await this.getDb();
    const row = await db.getFirstAsync<GoalRow>(
      'SELECT * FROM daily_goals WHERE id = 1',
    );
    if (!row) {
      return clone(DEFAULT_GOALS);
    }
    let reminders = DEFAULT_GOALS.reminders;
    try {
      reminders = JSON.parse(row.reminders_json);
    } catch {
      reminders = DEFAULT_GOALS.reminders;
    }
    return {
      caloriesKcal: row.calories_kcal,
      proteinG: row.protein_g,
      carbsG: row.carbs_g,
      fatG: row.fat_g,
      waterMl: row.water_ml,
      goalMode: row.goal_mode,
      reminders,
    };
  }

  async saveGoals(goals: DailyGoals): Promise<void> {
    const db = await this.getDb();
    await this.insertGoals(db, goals);
  }

  async listHabits(): Promise<Habit[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<HabitRow>(
      'SELECT * FROM habits ORDER BY sort_order ASC, name ASC',
    );
    return rows.map(rowToHabit);
  }

  async saveHabit(habit: Habit): Promise<void> {
    const db = await this.getDb();
    await this.upsertHabit(db, habit);
  }

  async toggleOrIncrementHabit(
    habitId: string,
    dateKey: string,
    delta: number = 1,
  ): Promise<HabitLog> {
    const db = await this.getDb();
    const habit = await db.getFirstAsync<HabitRow>(
      'SELECT * FROM habits WHERE id = ?',
      [habitId],
    );
    if (!habit) {
      throw new Error(`Habit not found: ${habitId}`);
    }
    const existing = await db.getFirstAsync<HabitLogRow>(
      'SELECT * FROM habit_logs WHERE habit_id = ? AND date_key = ?',
      [habitId, dateKey],
    );
    const nextCount = Math.max(0, (existing?.count ?? 0) + delta);
    const updatedAt = new Date().toISOString();
    const id = existing?.id ?? habitLogId(habitId, dateKey);
    if (nextCount <= 0) {
      await db.runAsync(
        'DELETE FROM habit_logs WHERE habit_id = ? AND date_key = ?',
        [habitId, dateKey],
      );
    } else {
      await db.runAsync(
        `INSERT INTO habit_logs (id, habit_id, date_key, count, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(habit_id, date_key) DO UPDATE SET
           count = excluded.count,
           updated_at = excluded.updated_at`,
        [id, habitId, dateKey, nextCount, updatedAt],
      );
    }
    return {
      id,
      habitId,
      dateKey,
      count: nextCount,
      updatedAt,
    };
  }

  async getHabitLogsByDate(dateKey: string): Promise<HabitLog[]> {
    const db = await this.getDb();
    const rows = await db.getAllAsync<HabitLogRow>(
      'SELECT * FROM habit_logs WHERE date_key = ? ORDER BY habit_id ASC',
      [dateKey],
    );
    return rows.map(rowToHabitLog);
  }

  async getHabitStreak(habitId: string, todayDateKey: string): Promise<number> {
    const db = await this.getDb();
    const habit = await db.getFirstAsync<HabitRow>(
      'SELECT * FROM habits WHERE id = ?',
      [habitId],
    );
    if (!habit) {
      return 0;
    }
    const rows = await db.getAllAsync<{ date_key: string }>(
      'SELECT date_key FROM habit_logs WHERE habit_id = ? AND count >= ?',
      [habitId, habit.target_count],
    );
    return computeStreak(
      rows.map((row) => row.date_key),
      todayDateKey,
    );
  }

  async exportAllData(): Promise<ExportBundle> {
    const db = await this.getDb();
    const mealRows = await db.getAllAsync<MealRow>(
      'SELECT * FROM meals ORDER BY date_key ASC, logged_at ASC',
    );
    const habitRows = await db.getAllAsync<HabitRow>(
      'SELECT * FROM habits ORDER BY sort_order ASC, name ASC',
    );
    const habitLogRows = await db.getAllAsync<HabitLogRow>(
      'SELECT * FROM habit_logs ORDER BY date_key ASC, habit_id ASC',
    );
    const workoutRows = await db.getAllAsync<WorkoutRow>(
      'SELECT * FROM workouts ORDER BY date_key ASC, logged_at ASC',
    );
    const workoutsById = new Map<string, WorkoutLogStub>();
    for (const row of workoutRows) {
      const stub = rowToWorkout(row);
      workoutsById.set(stub.id, stub);
    }
    if (this.extraWorkoutRepo) {
      const extra = this.extraWorkoutRepo.listAllWorkouts
        ? await this.extraWorkoutRepo.listAllWorkouts()
        : await this.extraWorkoutRepo.listRecentWorkouts(100_000);
      for (const session of extra) {
        if (!workoutsById.has(session.id)) {
          workoutsById.set(session.id, sessionToWorkoutStub(session));
        }
      }
    }
    const allWorkouts = Array.from(workoutsById.values()).sort(
      (a, b) => a.dateKey.localeCompare(b.dateKey) || a.loggedAt.localeCompare(b.loggedAt),
    );
    const journey = await this.getJourneyState();
    const clamLedger = await this.listClamLedger();
    return {
      schemaVersion: '1.0.0',
      app: 'Otterly Fit',
      exportedAt: new Date().toISOString(),
      goals: await this.getGoals(),
      meals: mealRows.map(rowToMeal),
      habits: habitRows.map(rowToHabit),
      habitLogs: habitLogRows.map(rowToHabitLog),
      workouts: allWorkouts.flatMap(workoutForExport),
      ...(journey ? { journey } : {}),
      ...(clamLedger.length > 0 ? { clamLedger } : {}),
    };
  }

  async importBundle(bundle: ExportBundle): Promise<void> {
    validateBundle(bundle);
    const journey = parseJourneyState(bundle.journey);
    const clamLedger = Array.isArray(bundle.clamLedger)
      ? bundle.clamLedger.filter(
          (entry): entry is ClamLedgerEntry =>
            Boolean(entry) &&
            typeof entry.id === 'string' &&
            (entry.kind === 'spend' || entry.kind === 'refund') &&
            typeof entry.itemId === 'string' &&
            typeof entry.amount === 'number' &&
            Number.isFinite(entry.amount) &&
            entry.amount > 0 &&
            typeof entry.createdAt === 'string',
        )
      : [];
    const db = await this.getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM meal_items');
      await db.runAsync('DELETE FROM meals');
      await db.runAsync('DELETE FROM habit_logs');
      await db.runAsync('DELETE FROM habits');
      await db.runAsync('DELETE FROM workouts');
      await db.runAsync('DELETE FROM daily_goals');
      await db.runAsync('DELETE FROM clam_ledger');
      await db.runAsync("DELETE FROM app_meta WHERE key = 'journey'");
      await db.runAsync("DELETE FROM app_meta WHERE key = 'referral_status'");
      if (journey) {
        await db.runAsync("INSERT INTO app_meta (key, value) VALUES ('journey', ?)", [JSON.stringify(journey)]);
      }
      for (const entry of clamLedger) {
        await db.runAsync(
          `INSERT OR IGNORE INTO clam_ledger (id, kind, item_id, amount, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          [entry.id, entry.kind, entry.itemId, Math.round(entry.amount), entry.createdAt],
        );
      }

      await this.insertGoals(db, bundle.goals);
      for (const meal of bundle.meals) {
        await this.upsertMeal(db, meal);
      }
      for (const habit of bundle.habits) {
        await this.upsertHabit(db, habit);
      }
      for (const log of bundle.habitLogs) {
        await db.runAsync(
          `INSERT INTO habit_logs (id, habit_id, date_key, count, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(habit_id, date_key) DO UPDATE SET
             count = excluded.count,
             updated_at = excluded.updated_at`,
          [log.id, log.habitId, log.dateKey, log.count, log.updatedAt],
        );
      }
      for (const workout of bundle.workouts ?? []) {
        await db.runAsync(
          `INSERT INTO workouts
            (id, logged_at, date_key, title, activity_type, duration_min,
             calories_burned, photo_uri, exercises_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            workout.id,
            workout.loggedAt,
            workout.dateKey,
            workout.title,
            workout.activityType,
            workout.durationMin,
            workout.caloriesBurned,
            workout.photoUri ?? null,
            workout.exercisesJson ?? null,
          ],
        );
      }
    });
  }

  async wipeAllLocalData(): Promise<void> {
    const db = await this.getDb();
    await db.withTransactionAsync(async () => {
      await db.runAsync('DELETE FROM meal_items');
      await db.runAsync('DELETE FROM meals');
      await db.runAsync('DELETE FROM habit_logs');
      await db.runAsync('DELETE FROM habits');
      await db.runAsync('DELETE FROM workouts');
      await db.runAsync('DELETE FROM daily_goals');
      await db.runAsync('DELETE FROM clam_ledger');
      await db.runAsync("DELETE FROM app_meta WHERE key = 'journey'");
      await db.runAsync("DELETE FROM app_meta WHERE key = 'referral_status'");
      await db.runAsync('DELETE FROM sync_queue');
    });
    if (this.extraWorkoutRepo) {
      // Better to say it failed than to leave some behind quietly.
      await this.extraWorkoutRepo.checkReadable?.();
      const extra = this.extraWorkoutRepo.listAllWorkouts
        ? await this.extraWorkoutRepo.listAllWorkouts()
        : await this.extraWorkoutRepo.listRecentWorkouts(100_000);
      await Promise.all(extra.map((session) => this.extraWorkoutRepo!.deleteWorkoutSession(session.id)));
    }
  }
}
