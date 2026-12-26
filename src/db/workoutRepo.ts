import type { SQLiteDatabase } from 'expo-sqlite';
import { healthFolder, type HealthFileSystem } from '../services/healthFiles';
import { excludeFromBackup } from '../services/vaultProtection';
import type { TrainingStyle, WorkoutSession } from '../types';
import { SCHEMA_SQL } from './schema';

/* -------------------------------------------------------------------------- */
/*  v2.0 workout persistence on the `workouts` table                          */
/*                                                                            */
/*  Hand-logged workouts live in `caloriekaki.db` (which stays in phone       */
/*  backups with the rest of the diary). Workouts imported from Apple Health  */
/*  or Health Connect live in a second database inside `health-private/`      */
/*  which is excluded from iCloud/Android backups (App Store rule 5.1.3).     */
/*                                                                            */
/*  The v1 table has no columns for rich sessions, so the full WorkoutSession */
/*  is stored as a JSON envelope in `exercises_json` ({ v: 2, session }) and  */
/*  the legacy columns are filled in so v1 export/import keeps working.       */
/*  `activity_type` has a CHECK constraint, so hyrox/bft/revel/f45/ippt map   */
/*  to 'other'; the real category lives inside the envelope.                  */
/* -------------------------------------------------------------------------- */

const ENVELOPE_VERSION = 2;
export const HEALTH_WORKOUTS_DB_NAME = 'health-workouts.db';
export const HEALTH_WORKOUTS_SUBDIR = 'workouts/';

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

export function activityTypeFor(category: TrainingStyle): WorkoutRow['activity_type'] {
  if (category === 'gym') return 'gym';
  if (category === 'running') return 'run';
  return 'other';
}

function categoryFromActivity(type: WorkoutRow['activity_type']): TrainingStyle {
  if (type === 'gym') return 'gym';
  if (type === 'run') return 'running';
  return 'other';
}

export function isHealthImportedWorkout(session: WorkoutSession): boolean {
  return Boolean(session.health?.imported);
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
  listAllWorkouts?(): Promise<WorkoutSession[]>;
  /** Just the days with a workout, without reading every session. */
  listWorkoutDateKeys?(): Promise<string[]>;
  deleteWorkoutSession(id: string): Promise<void>;
  getTotalWorkoutXp(): Promise<number>;
  /** False only when a backup-excluded database fell back to volatile memory. */
  isPersistent?(): Promise<boolean>;
  /** Throws when part of the workouts can't be read right now, so nobody acts on an incomplete list. */
  checkReadable?(): Promise<void>;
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

export async function listAllWorkouts(db: SQLiteDatabase): Promise<WorkoutSession[]> {
  const rows = await db.getAllAsync<WorkoutRow>(
    'SELECT * FROM workouts ORDER BY date_key ASC, logged_at ASC',
  );
  return rows.map(rowToWorkoutSession);
}

export async function listWorkoutDateKeys(db: SQLiteDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ date_key: string }>('SELECT DISTINCT date_key FROM workouts');
  return rows.map((row) => row.date_key);
}

export async function deleteWorkoutSession(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync('DELETE FROM workouts WHERE id = ?', [id]);
}

export async function getTotalWorkoutXp(db: SQLiteDatabase): Promise<number> {
  const rows = await db.getAllAsync<WorkoutRow>('SELECT * FROM workouts');
  return rows.reduce((sum, row) => sum + (rowToWorkoutSession(row).xpEarned || 0), 0);
}

/**
 * Resolves a dedicated folder inside `health-private/` that is excluded from
 * iCloud and Android backups (including SQLite `-wal` and `-shm` sidecar files).
 * Falls back to cacheDirectory when backup exclusion cannot be confirmed, or
 * null when no filesystem is available.
 */
export async function resolveHealthWorkoutsDirectory(
  fsOverride?: HealthFileSystem,
): Promise<string | null> {
  let fs: HealthFileSystem | null = fsOverride ?? null;
  if (!fs) {
    try {
      fs = (await import('expo-file-system/legacy')) as unknown as HealthFileSystem;
    } catch {
      return null;
    }
  }
  const base = await healthFolder(fs);
  if (!base) return null;
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const dir = `${normalizedBase}${HEALTH_WORKOUTS_SUBDIR}`;
  try {
    if (fs.makeDirectoryAsync && !(await fs.getInfoAsync(dir)).exists) {
      await fs.makeDirectoryAsync(dir, { intermediates: true });
    }
    if (fs.documentDirectory && dir.startsWith(fs.documentDirectory)) {
      const ok = await excludeFromBackup(dir);
      if (ok) return dir;
      // Fall back to cacheDirectory if VaultGuard couldn't confirm exclusion on the subfolder.
      const cache = fs.cacheDirectory ?? null;
      if (!cache) return null;
      const cacheDir = `${cache.endsWith('/') ? cache : `${cache}/`}${HEALTH_WORKOUTS_SUBDIR}`;
      if (fs.makeDirectoryAsync && !(await fs.getInfoAsync(cacheDir)).exists) {
        await fs.makeDirectoryAsync(cacheDir, { intermediates: true });
      }
      return cacheDir;
    }
    return dir;
  } catch {
    return null;
  }
}

/**
 * WorkoutRepo backed by SQLite; pass an open database or let it open one lazily.
 * When `directory` is provided, opens the database inside that directory and
 * marks the folder (and its `-wal`/`-shm` sidecars) excluded from backups.
 */
export class ExpoSqliteWorkoutRepo implements WorkoutRepo {
  private dbPromise: Promise<SQLiteDatabase | null> | null = null;
  private memoryFallback: InMemoryWorkoutRepo | null = null;

  constructor(
    private readonly database?: SQLiteDatabase,
    private readonly databaseName: string = 'caloriekaki.db',
    private readonly directory?: string | (() => Promise<string | null>),
  ) {}

  private getDb(): Promise<SQLiteDatabase | null> {
    if (this.database) return Promise.resolve(this.database);
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        let dir: string | undefined;
        if (typeof this.directory === 'function') {
          const resolved = await this.directory();
          if (!resolved) {
            // No backup-excluded directory available; keep in memory instead of writing to backed-up storage.
            this.memoryFallback ??= new InMemoryWorkoutRepo();
            return null;
          }
          dir = resolved;
        } else if (typeof this.directory === 'string') {
          dir = this.directory;
        }
        const SQLite = await import('expo-sqlite');
        const db = dir
          ? await SQLite.openDatabaseAsync(this.databaseName, undefined, dir)
          : await SQLite.openDatabaseAsync(this.databaseName);
        await db.execAsync(SCHEMA_SQL);
        if (dir) {
          // Re-apply backup exclusion after SQLite creates the db / -wal / -shm files.
          await excludeFromBackup(dir).catch(() => false);
        }
        return db;
      })().catch((error) => {
        this.dbPromise = null;
        throw error;
      });
    }
    return this.dbPromise;
  }

  async isPersistent(): Promise<boolean> {
    return (await this.getDb()) !== null;
  }

  async saveWorkoutSession(session: WorkoutSession): Promise<void> {
    const db = await this.getDb();
    if (!db) return this.memoryFallback!.saveWorkoutSession(session);
    return saveWorkoutSession(db, session);
  }
  async listWorkoutsByDate(dateKey: string): Promise<WorkoutSession[]> {
    const db = await this.getDb();
    if (!db) return this.memoryFallback!.listWorkoutsByDate(dateKey);
    return listWorkoutsByDate(db, dateKey);
  }
  async listRecentWorkouts(limit?: number): Promise<WorkoutSession[]> {
    const db = await this.getDb();
    if (!db) return this.memoryFallback!.listRecentWorkouts(limit);
    return listRecentWorkouts(db, limit);
  }
  async listAllWorkouts(): Promise<WorkoutSession[]> {
    const db = await this.getDb();
    if (!db) return this.memoryFallback!.listAllWorkouts();
    return listAllWorkouts(db);
  }
  async listWorkoutDateKeys(): Promise<string[]> {
    const db = await this.getDb();
    if (!db) return this.memoryFallback!.listWorkoutDateKeys();
    return listWorkoutDateKeys(db);
  }
  async deleteWorkoutSession(id: string): Promise<void> {
    const db = await this.getDb();
    if (!db) return this.memoryFallback!.deleteWorkoutSession(id);
    return deleteWorkoutSession(db, id);
  }
  async getTotalWorkoutXp(): Promise<number> {
    const db = await this.getDb();
    if (!db) return this.memoryFallback!.getTotalWorkoutXp();
    return getTotalWorkoutXp(db);
  }
}

/* ------------------------------- split repo ------------------------------- */

async function readAllFrom(repo: WorkoutRepo): Promise<WorkoutSession[]> {
  if (repo.listAllWorkouts) return repo.listAllWorkouts();
  return repo.listRecentWorkouts(100_000);
}

/**
 * Routes hand-logged workouts to `main` (backed up) and Apple Health / Health
 * Connect imported workouts to `health` (excluded from backups), while presenting
 * one unified view for listing, editing, deleting, XP totals, and exports.
 *
 * On first access, safely moves any legacy imported rows from `main` to `health`:
 * copy all -> verify exact match in `health` -> delete from `main`.
 * Safe to interrupt at any step and idempotent to run more than once.
 *
 * Trouble with the health database never hides hand-logged workouts: a move that
 * fails leaves its rows where they were, still shown, and is tried again on the
 * next launch.
 */
export class SplitWorkoutRepo implements WorkoutRepo {
  private migrationPromise: Promise<void> | null = null;

  constructor(
    private readonly main: WorkoutRepo,
    private readonly health: WorkoutRepo,
  ) {}

  private ensureMigrated(): Promise<void> {
    if (!this.migrationPromise) {
      this.migrationPromise = this.migrateImportedRows().catch((error) => {
        console.warn('Imported workouts stay where they are for now', error instanceof Error ? error.message : error);
      });
    }
    return this.migrationPromise;
  }

  private fromHealth(read: Promise<WorkoutSession[]>): Promise<WorkoutSession[]> {
    return read.catch(() => []);
  }

  async checkReadable(): Promise<void> {
    await this.ensureMigrated();
    await this.health.listRecentWorkouts(1);
  }

  private async migrateImportedRows(): Promise<void> {
    const mainRows = await readAllFrom(this.main);
    const imported = mainRows.filter(isHealthImportedWorkout);
    if (imported.length === 0) return;

    // Never delete from main if the health store is only in volatile memory.
    if (this.health.isPersistent && !(await this.health.isPersistent())) {
      for (const session of imported) {
        await this.health.saveWorkoutSession(session);
      }
      return;
    }

    // 1. Copy every imported row into the backup-excluded health database.
    for (const session of imported) {
      await this.health.saveWorkoutSession(session);
    }

    // 2. Verify every copied row exists in health with identical serialized payload.
    const copied = await readAllFrom(this.health);
    const copiedById = new Map(copied.map((session) => [session.id, session]));
    for (const session of imported) {
      const found = copiedById.get(session.id);
      if (!found || serializeWorkoutSession(found) !== serializeWorkoutSession(session)) {
        throw new Error(`Health workout migration verification failed for ${session.id}`);
      }
    }

    // 3. Only after every row is verified in health, remove them from main.
    for (const session of imported) {
      await this.main.deleteWorkoutSession(session.id);
    }
  }

  async saveWorkoutSession(session: WorkoutSession): Promise<void> {
    await this.ensureMigrated();
    if (isHealthImportedWorkout(session)) {
      await this.health.saveWorkoutSession(session);
      await this.main.deleteWorkoutSession(session.id);
    } else {
      await this.main.saveWorkoutSession(session);
      await this.health.deleteWorkoutSession(session.id).catch(() => undefined);
    }
  }

  async listWorkoutsByDate(dateKey: string): Promise<WorkoutSession[]> {
    await this.ensureMigrated();
    const [mainRows, healthRows] = await Promise.all([
      this.main.listWorkoutsByDate(dateKey),
      this.fromHealth(this.health.listWorkoutsByDate(dateKey)),
    ]);
    const byId = new Map<string, WorkoutSession>();
    for (const row of mainRows) byId.set(row.id, row);
    for (const row of healthRows) byId.set(row.id, row);
    return Array.from(byId.values()).sort((a, b) => a.loggedAt.localeCompare(b.loggedAt));
  }

  async listRecentWorkouts(limit = 20): Promise<WorkoutSession[]> {
    await this.ensureMigrated();
    const safeLimit = Math.max(0, Math.floor(limit));
    const [mainRows, healthRows] = await Promise.all([
      this.main.listRecentWorkouts(safeLimit),
      this.fromHealth(this.health.listRecentWorkouts(safeLimit)),
    ]);
    const byId = new Map<string, WorkoutSession>();
    for (const row of mainRows) byId.set(row.id, row);
    for (const row of healthRows) byId.set(row.id, row);
    return Array.from(byId.values())
      .sort((a, b) => b.loggedAt.localeCompare(a.loggedAt))
      .slice(0, safeLimit);
  }

  async listAllWorkouts(): Promise<WorkoutSession[]> {
    await this.ensureMigrated();
    const [mainRows, healthRows] = await Promise.all([
      readAllFrom(this.main),
      this.fromHealth(readAllFrom(this.health)),
    ]);
    const byId = new Map<string, WorkoutSession>();
    for (const row of mainRows) byId.set(row.id, row);
    for (const row of healthRows) byId.set(row.id, row);
    return Array.from(byId.values()).sort(
      (a, b) => a.dateKey.localeCompare(b.dateKey) || a.loggedAt.localeCompare(b.loggedAt),
    );
  }

  async listWorkoutDateKeys(): Promise<string[]> {
    await this.ensureMigrated();
    const read = async (repo: WorkoutRepo) =>
      repo.listWorkoutDateKeys ? repo.listWorkoutDateKeys() : (await readAllFrom(repo)).map((session) => session.dateKey);
    const [mainDays, healthDays] = await Promise.all([read(this.main), read(this.health).catch(() => [])]);
    return [...new Set([...mainDays, ...healthDays])];
  }

  async deleteWorkoutSession(id: string): Promise<void> {
    await this.ensureMigrated();
    await Promise.all([
      this.main.deleteWorkoutSession(id),
      this.health.deleteWorkoutSession(id),
    ]);
  }

  async getTotalWorkoutXp(): Promise<number> {
    const all = await this.listAllWorkouts();
    return all.reduce((sum, session) => sum + (session.xpEarned || 0), 0);
  }
}

/** Default production WorkoutRepo: main backed-up DB + backup-excluded health DB. */
export function createDefaultWorkoutRepo(
  databaseName: string = 'caloriekaki.db',
  fsOverride?: HealthFileSystem,
): SplitWorkoutRepo {
  const main = new ExpoSqliteWorkoutRepo(undefined, databaseName);
  const health = new ExpoSqliteWorkoutRepo(undefined, HEALTH_WORKOUTS_DB_NAME, () =>
    resolveHealthWorkoutsDirectory(fsOverride),
  );
  return new SplitWorkoutRepo(main, health);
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

  async listAllWorkouts(): Promise<WorkoutSession[]> {
    return Array.from(this.sessions.values())
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.loggedAt.localeCompare(b.loggedAt))
      .map(clone);
  }

  async listWorkoutDateKeys(): Promise<string[]> {
    return [...new Set(Array.from(this.sessions.values(), (s) => s.dateKey))];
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
