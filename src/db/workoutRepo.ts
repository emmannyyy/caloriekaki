import type { SQLiteDatabase } from 'expo-sqlite';
import type { TrainingStyle, WorkoutSession } from '../types';
import { SCHEMA_SQL } from './schema';

/* -------------------------------------------------------------------------- */
/*  v2.0 workout persistence on the existing `workouts` table (caloriekaki.db) */
/*                                                                            */
/*  The v1 table has no columns for rich sessions, so the full WorkoutSession */
/*  is stored as a JSON envelope in `exercises_json` ({ v: 2, session }) and   */
/*  the legacy columns are filled in so v1 export/import keeps working.        */
/*  `activity_type` has a CHECK constraint, so hyrox/bft/revel/ippt map to     */
/*  'other'; the real category lives inside the envelope.                      */
/* -------------------------------------------------------------------------- */

const ENVELOPE_VERSION = 2;

interface WorkoutRow {
  id: string;
  logged_at: string;
  date_key: string;
  title: string;
  activity_type: 'run' | 'gym' | 'walk' | 'cycle' | 'other';
  duration_min: number;
  calories_burned: number;
  photo_uri: string | null;
  exercises_json: string | null;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function activityTypeFor(category: TrainingStyle): WorkoutRow['activity_type'] {
  if (category === 'gym') return 'gym';
  if (category === 'running') return 'run';
  return 'other';
}

function categoryFromActivity(type: WorkoutRow['activity_type']): TrainingStyle {
  if (type === 'gym') return 'gym';
  if (type === 'run') return 'running';
  return 'other';
}

export function serializeWorkoutSession(session: WorkoutSession): string {
  return JSON.stringify({ v: ENVELOPE_VERSION, session });
}

/** Parses a stored row back into a session; legacy v1 stub rows become minimal sessions. */
export function rowToWorkoutSession(row: WorkoutRow): WorkoutSession {
  if (row.exercises_json) {
    try {
      const parsed = JSON.parse(row.exercises_json) as { v?: number; session?: WorkoutSession };
      if (parsed && parsed.v === ENVELOPE_VERSION && parsed.session) return parsed.session;
    } catch {
      // fall through to the legacy shape
    }
  }
  return {
    id: row.id,
    loggedAt: row.logged_at,
    dateKey: row.date_key,
    category: categoryFromActivity(row.activity_type),
    title: row.title,
    durationMin: row.duration_min,
    caloriesBurned: row.calories_burned,
    xpEarned: 0,
    exercises: [],
  };
}

export interface WorkoutRepo {
  saveWorkoutSession(session: WorkoutSession): Promise<void>;
  listWorkoutsByDate(dateKey: string): Promise<WorkoutSession[]>;
  listRecentWorkouts(limit?: number): Promise<WorkoutSession[]>;
  deleteWorkoutSession(id: string): Promise<void>;
  getTotalWorkoutXp(): Promise<number>;
}

/* ------------------------------ expo-sqlite ------------------------------- */

export async function saveWorkoutSession(db: SQLiteDatabase, session: WorkoutSession): Promise<void> {
  await db.runAsync(
    `INSERT OR REPLACE INTO workouts
       (id, logged_at, date_key, title, activity_type, duration_min, calories_burned, photo_uri, exercises_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      session.id,
      session.loggedAt,
      session.dateKey,
      session.title,
      activityTypeFor(session.category),
      session.durationMin,
      session.caloriesBurned,
      null,
      serializeWorkoutSession(session),
    ],
  );
}

export async function listWorkoutsByDate(db: SQLiteDatabase, dateKey: string): Promise<WorkoutSession[]> {
  const rows = await db.getAllAsync<WorkoutRow>(
    'SELECT * FROM workouts WHERE date_key = ? ORDER BY logged_at ASC',
    [dateKey],
  );
  return rows.map(rowToWorkoutSession);
}

export async function listRecentWorkouts(db: SQLiteDatabase, limit = 20): Promise<WorkoutSession[]> {
  const rows = await db.getAllAsync<WorkoutRow>(
    'SELECT * FROM workouts ORDER BY logged_at DESC LIMIT ?',
    [Math.max(0, Math.floor(limit))],
  );
  return rows.map(rowToWorkoutSession);
}

export async function deleteWorkoutSession(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM workouts WHERE id = ?', [id]);
}

export async function getTotalWorkoutXp(db: SQLiteDatabase): Promise<number> {
  const rows = await db.getAllAsync<WorkoutRow>('SELECT * FROM workouts');
  return rows.reduce((sum, row) => sum + (rowToWorkoutSession(row).xpEarned || 0), 0);
}

/** WorkoutRepo backed by `caloriekaki.db`; pass an open database or let it open one lazily. */
export class ExpoSqliteWorkoutRepo implements WorkoutRepo {
  private dbPromise: Promise<SQLiteDatabase> | null = null;

  constructor(
    private readonly database?: SQLiteDatabase,
    private readonly databaseName: string = 'caloriekaki.db',
  ) {}

  private getDb(): Promise<SQLiteDatabase> {
    if (this.database) return Promise.resolve(this.database);
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const SQLite = await import('expo-sqlite');
        const db = await SQLite.openDatabaseAsync(this.databaseName);
        await db.execAsync(SCHEMA_SQL);
        return db;
      })().catch((error) => {
        this.dbPromise = null;
        throw error;
      });
    }
    return this.dbPromise;
  }

  async saveWorkoutSession(session: WorkoutSession): Promise<void> {
    return saveWorkoutSession(await this.getDb(), session);
  }
  async listWorkoutsByDate(dateKey: string): Promise<WorkoutSession[]> {
    return listWorkoutsByDate(await this.getDb(), dateKey);
  }
  async listRecentWorkouts(limit?: number): Promise<WorkoutSession[]> {
    return listRecentWorkouts(await this.getDb(), limit);
  }
  async deleteWorkoutSession(id: string): Promise<void> {
    return deleteWorkoutSession(await this.getDb(), id);
  }
  async getTotalWorkoutXp(): Promise<number> {
    return getTotalWorkoutXp(await this.getDb());
  }
}

/* ------------------------------- in-memory -------------------------------- */

/** Pure in-memory implementation for Jest tests and previews. */
export class InMemoryWorkoutRepo implements WorkoutRepo {
  private sessions = new Map<string, WorkoutSession>();

  async saveWorkoutSession(session: WorkoutSession): Promise<void> {
    this.sessions.set(session.id, clone(session));
  }

  async listWorkoutsByDate(dateKey: string): Promise<WorkoutSession[]> {
    return Array.from(this.sessions.values())
      .filter((s) => s.dateKey === dateKey)
      .sort((a, b) => a.loggedAt.localeCompare(b.loggedAt))
      .map(clone);
  }

  async listRecentWorkouts(limit = 20): Promise<WorkoutSession[]> {
    return Array.from(this.sessions.values())
      .sort((a, b) => b.loggedAt.localeCompare(a.loggedAt))
      .slice(0, Math.max(0, Math.floor(limit)))
      .map(clone);
  }

  async deleteWorkoutSession(id: string): Promise<void> {
    this.sessions.delete(id);
  }

  async getTotalWorkoutXp(): Promise<number> {
    let total = 0;
    for (const s of this.sessions.values()) total += s.xpEarned || 0;
    return total;
  }
}
