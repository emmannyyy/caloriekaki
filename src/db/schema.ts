import type { DailyGoals, Habit } from '../types';

/**
 * Otterly Fit local-first SQLite schema (v1).
 *
 * The app is offline-first: every write lands in SQLite immediately and
 * `sync_queue` is reserved for optional future cloud sync / conflict replay.
 */
export const SCHEMA_VERSION = 1;

export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meals (
  id TEXT PRIMARY KEY NOT NULL,
  logged_at TEXT NOT NULL,
  date_key TEXT NOT NULL,
  meal_type TEXT NOT NULL CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
  title TEXT NOT NULL,
  photo_uri TEXT,
  notes TEXT,
  total_calories REAL NOT NULL DEFAULT 0,
  total_protein_g REAL NOT NULL DEFAULT 0,
  total_carbs_g REAL NOT NULL DEFAULT 0,
  total_fat_g REAL NOT NULL DEFAULT 0,
  uncertainty_pct REAL NOT NULL DEFAULT 0,
  ai_provider TEXT NOT NULL,
  ai_model TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL DEFAULT '[]',
  cost_sgd REAL,
  synced_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_meals_date_key ON meals (date_key);
CREATE INDEX IF NOT EXISTS idx_meals_logged_at ON meals (logged_at);

CREATE TABLE IF NOT EXISTS meal_items (
  id TEXT PRIMARY KEY NOT NULL,
  meal_id TEXT NOT NULL REFERENCES meals (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  matched_food_id TEXT,
  portion_label TEXT NOT NULL DEFAULT '',
  portion_multiplier REAL NOT NULL DEFAULT 1,
  grams REAL NOT NULL DEFAULT 0,
  calories REAL NOT NULL DEFAULT 0,
  protein_g REAL NOT NULL DEFAULT 0,
  carbs_g REAL NOT NULL DEFAULT 0,
  fat_g REAL NOT NULL DEFAULT 0,
  fiber_g REAL,
  sodium_mg REAL,
  source TEXT NOT NULL,
  source_label TEXT NOT NULL DEFAULT '',
  confidence REAL NOT NULL DEFAULT 0,
  uncertainty_pct REAL NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_meal_items_meal_id ON meal_items (meal_id);

CREATE TABLE IF NOT EXISTS daily_goals (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  calories_kcal REAL NOT NULL,
  protein_g REAL NOT NULL,
  carbs_g REAL NOT NULL,
  fat_g REAL NOT NULL,
  water_ml REAL NOT NULL,
  goal_mode TEXT NOT NULL CHECK (goal_mode IN ('cut', 'maintain', 'bulk')),
  reminders_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS habits (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  target_count INTEGER NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#E85D2A',
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS habit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  habit_id TEXT NOT NULL REFERENCES habits (id) ON DELETE CASCADE,
  date_key TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  UNIQUE (habit_id, date_key)
);

CREATE INDEX IF NOT EXISTS idx_habit_logs_date_key ON habit_logs (date_key);
CREATE INDEX IF NOT EXISTS idx_habit_logs_habit_id ON habit_logs (habit_id);

CREATE TABLE IF NOT EXISTS sync_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  payload_json TEXT,
  created_at TEXT NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_sync_queue_created_at ON sync_queue (created_at);

-- v1.1-ready stub: gym/workout + equipment photo logging
CREATE TABLE IF NOT EXISTS workouts (
  id TEXT PRIMARY KEY NOT NULL,
  logged_at TEXT NOT NULL,
  date_key TEXT NOT NULL,
  title TEXT NOT NULL,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('run', 'gym', 'walk', 'cycle', 'other')),
  duration_min REAL NOT NULL DEFAULT 0,
  calories_burned REAL NOT NULL DEFAULT 0,
  photo_uri TEXT,
  exercises_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_workouts_date_key ON workouts (date_key);

-- Minimal spend ledger for Kaki's clam shop. Everything earned is computed from history.
CREATE TABLE IF NOT EXISTS clam_ledger (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('spend', 'refund')),
  item_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_clam_ledger_item ON clam_ledger (item_id);
`;

/** Individual DDL statements, handy for migrations and tests. */
export const SCHEMA_STATEMENTS: string[] = SCHEMA_SQL.split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n')
  .split(';')
  .map((statement) => statement.trim())
  .filter((statement) => statement.length > 0);

/**
 * Default daily goals tuned for an average Singapore adult.
 * Meal reminders default to 08:30 / 12:30 / 19:00 Singapore time.
 */
export const DEFAULT_GOALS: DailyGoals = {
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

/** Singapore-friendly starter habits seeded on first launch. */
export const DEFAULT_HABITS: Habit[] = [
  {
    id: 'habit-water',
    name: 'Drink 2.5L Water',
    icon: '💧',
    targetCount: 8,
    unit: 'cups',
    color: '#3B82F6',
    sortOrder: 0,
    archived: false,
  },
  {
    id: 'habit-protein',
    name: 'Hit Protein Target',
    icon: '🥩',
    targetCount: 1,
    unit: 'day',
    color: '#E85D2A',
    sortOrder: 1,
    archived: false,
  },
  {
    id: 'habit-no-sugar',
    name: 'No Sugary Drinks (Kosong)',
    icon: '🫖',
    targetCount: 1,
    unit: 'day',
    color: '#10B981',
    sortOrder: 2,
    archived: false,
  },
  {
    id: 'habit-meals',
    name: 'Log All 3 Meals',
    icon: '🍽️',
    targetCount: 3,
    unit: 'meals',
    color: '#F59E0B',
    sortOrder: 3,
    archived: false,
  },
];
