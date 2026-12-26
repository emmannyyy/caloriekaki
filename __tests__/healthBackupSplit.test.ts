import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { WorkoutSession } from '../src/types';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as {
  DatabaseSync: new (path: string) => {
    exec: (sql: string) => void;
    prepare: (sql: string) => {
      run: (...args: unknown[]) => unknown;
      all: (...args: unknown[]) => unknown[];
      get: (...args: unknown[]) => unknown;
    };
    close: () => void;
  };
};

// Track opened databases by (databaseName, directory)
const openedDbs: Array<{ name: string; directory?: string; raw: InstanceType<typeof DatabaseSync> }> = [];
const dbMap = new Map<string, InstanceType<typeof DatabaseSync>>();

function wrapSqlite(raw: InstanceType<typeof DatabaseSync>): SQLiteDatabase {
  return {
    execAsync: async (sql: string) => raw.exec(sql),
    runAsync: async (sql: string, args: unknown[] = []) => raw.prepare(sql).run(...args),
    getAllAsync: async (sql: string, args: unknown[] = []) => raw.prepare(sql).all(...args),
    getFirstAsync: async (sql: string, args: unknown[] = []) => raw.prepare(sql).get(...args) ?? null,
    withTransactionAsync: async (work: () => Promise<void>) => work(),
  } as unknown as SQLiteDatabase;
}

function dbKey(name: string, directory?: string): string {
  return `${directory ?? 'DEFAULT'}::${name}`;
}

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: async (name: string, _opts?: unknown, directory?: string) => {
    const key = dbKey(name, directory);
    let raw = dbMap.get(key);
    if (!raw) {
      raw = new DatabaseSync(':memory:');
      dbMap.set(key, raw);
      openedDbs.push({ name, directory, raw });
    }
    return wrapSqlite(raw);
  },
}), { virtual: true });

const excludedPaths: string[] = [];
const mockDirs = new Set<string>();
const mockVaultAvailable = { on: true };

jest.mock('expo', () => ({
  requireOptionalNativeModule: (name: string) => {
    if (name !== 'VaultGuard' || !mockVaultAvailable.on) return null;
    return {
      excludeFromBackup: async (path: string) => {
        excludedPaths.push(path);
        return true;
      },
      setCompleteProtection: async () => true,
      setPrivacyCover: async () => undefined,
    };
  },
}), { virtual: true });

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/Documents/',
  cacheDirectory: 'file:///app/Caches/',
  getInfoAsync: async (uri: string) => ({ exists: mockDirs.has(uri) }),
  makeDirectoryAsync: async (uri: string) => {
    mockDirs.add(uri);
  },
}), { virtual: true });

const mockKeychain = new Map<string, { value: string; access?: number }>();
const mockKeychainFail = { onKeyPrefix: '' };

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 0,
  WHEN_UNLOCKED: 5,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => mockKeychain.get(key)?.value ?? null,
  setItemAsync: async (key: string, value: string, options?: { keychainAccessible?: number }) => {
    if (mockKeychainFail.onKeyPrefix && key.startsWith(mockKeychainFail.onKeyPrefix)) {
      throw new Error('simulated write failure');
    }
    mockKeychain.set(key, { value, access: options?.keychainAccessible });
  },
  deleteItemAsync: async (key: string) => {
    mockKeychain.delete(key);
  },
}));

import { ExpoSqliteRepository } from '../src/db/repository';
import {
  createDefaultWorkoutRepo,
  ExpoSqliteWorkoutRepo,
  HEALTH_WORKOUTS_DB_NAME,
  InMemoryWorkoutRepo,
  SplitWorkoutRepo,
  type WorkoutRepo,
} from '../src/db/workoutRepo';
import {
  clearWeightLogs,
  deleteWeightLog,
  listWeightLogs,
  upsertWeightLog,
} from '../src/services/adaptiveTdee';
import { keepHealthLinks } from '../src/services/healthSync';

function makeWorkout(overrides: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id: 'w_manual_1',
    loggedAt: '2026-12-25T08:00:00.000Z',
    dateKey: '2026-12-25',
    category: 'gym',
    title: 'Push Day',
    durationMin: 45,
    caloriesBurned: 320,
    xpEarned: 60,
    exercises: [],
    ...overrides,
  };
}

function makeImportedWorkout(overrides: Partial<WorkoutSession> = {}): WorkoutSession {
  return {
    id: 'health_uuid_1',
    loggedAt: '2026-12-26T01:00:00.000Z',
    dateKey: '2026-12-26',
    category: 'running',
    title: 'Run',
    durationMin: 30,
    caloriesBurned: 340,
    xpEarned: 45,
    exercises: [],
    runMetrics: {
      distanceKm: 5,
      durationSec: 1800,
      paceSecPerKm: 360,
      runType: 'easy',
      avgHr: 154,
    },
    health: { uuid: 'uuid_1', source: 'Apple Watch', imported: true },
    ...overrides,
  };
}

beforeEach(() => {
  for (const entry of openedDbs) {
    try {
      entry.raw.close();
    } catch {
      // ignore
    }
  }
  openedDbs.length = 0;
  dbMap.clear();
  excludedPaths.length = 0;
  mockDirs.clear();
  mockVaultAvailable.on = true;
  mockKeychain.clear();
  mockKeychainFail.onKeyPrefix = '';
});

afterEach(() => {
  for (const entry of openedDbs) {
    try {
      entry.raw.close();
    } catch {
      // ignore
    }
  }
  openedDbs.length = 0;
  dbMap.clear();
});

describe('Item 4: Apple Health workouts in backup-excluded second database', () => {
  it('fresh install keeps hand-logged workouts in main db and imported workouts in excluded health db', async () => {
    const repo = createDefaultWorkoutRepo('caloriekaki.db');
    const manual = makeWorkout();
    const imported = makeImportedWorkout();

    await repo.saveWorkoutSession(manual);
    await repo.saveWorkoutSession(imported);

    // Health database opened in health-private/workouts/ and excluded from backup
    const healthOpened = openedDbs.find((d) => d.name === HEALTH_WORKOUTS_DB_NAME);
    expect(healthOpened).toBeDefined();
    expect(healthOpened!.directory).toContain('health-private/workouts');
    expect(excludedPaths.some((p) => p.includes('health-private/workouts'))).toBe(true);

    // Verify isolation at the raw SQLite level
    const mainRaw = dbMap.get(dbKey('caloriekaki.db'))!;
    const healthRaw = healthOpened!.raw;
    const mainIds = (mainRaw.prepare('SELECT id FROM workouts').all() as Array<{ id: string }>).map((r) => r.id);
    const healthIds = (healthRaw.prepare('SELECT id FROM workouts').all() as Array<{ id: string }>).map((r) => r.id);
    expect(mainIds).toEqual(['w_manual_1']);
    expect(healthIds).toEqual(['health_uuid_1']);

    // Unified reads see both
    expect((await repo.listWorkoutsByDate('2026-12-25')).map((w) => w.id)).toEqual(['w_manual_1']);
    expect((await repo.listWorkoutsByDate('2026-12-26')).map((w) => w.id)).toEqual(['health_uuid_1']);
    expect((await repo.listRecentWorkouts(20)).map((w) => w.id)).toEqual(['health_uuid_1', 'w_manual_1']);
    expect(await repo.getTotalWorkoutXp()).toBe(105);
  });

  it('upgrade with existing rows safely copies, verifies, and deletes imported rows from main db (idempotent)', async () => {
    // Simulate pre-upgrade app where both manual and imported rows lived in caloriekaki.db
    const legacyMain = new ExpoSqliteWorkoutRepo(undefined, 'caloriekaki.db');
    const manual = makeWorkout({ id: 'w_keep', xpEarned: 50 });
    const imp1 = makeImportedWorkout({ id: 'health_old_1', xpEarned: 40, health: { uuid: 'old_1', source: 'Apple Watch', imported: true } });
    const imp2 = makeImportedWorkout({ id: 'health_old_2', dateKey: '2026-12-24', loggedAt: '2026-12-24T01:00:00.000Z', xpEarned: 35, health: { uuid: 'old_2', source: 'Garmin', imported: true } });
    await legacyMain.saveWorkoutSession(manual);
    await legacyMain.saveWorkoutSession(imp1);
    await legacyMain.saveWorkoutSession(imp2);

    // First launch after upgrade
    const upgraded = createDefaultWorkoutRepo('caloriekaki.db');
    const all = await upgraded.listRecentWorkouts(50);
    expect(all.map((w) => w.id).sort()).toEqual(['health_old_1', 'health_old_2', 'w_keep']);
    expect(await upgraded.getTotalWorkoutXp()).toBe(125);

    const mainRaw = dbMap.get(dbKey('caloriekaki.db'))!;
    const healthOpened = openedDbs.find((d) => d.name === HEALTH_WORKOUTS_DB_NAME)!;
    const mainIds = (mainRaw.prepare('SELECT id FROM workouts').all() as Array<{ id: string }>).map((r) => r.id);
    const healthIds = (healthOpened.raw.prepare('SELECT id FROM workouts').all() as Array<{ id: string }>).map((r) => r.id);
    expect(mainIds).toEqual(['w_keep']);
    expect(healthIds.sort()).toEqual(['health_old_1', 'health_old_2']);

    // Second launch (running migration twice) is a safe no-op
    const secondLaunch = createDefaultWorkoutRepo('caloriekaki.db');
    expect((await secondLaunch.listRecentWorkouts(50)).map((w) => w.id).sort()).toEqual([
      'health_old_1',
      'health_old_2',
      'w_keep',
    ]);
    expect(await secondLaunch.getTotalWorkoutXp()).toBe(125);
  });

  it('interrupted move leaves main rows intact on copy failure and deduplicates on delete interruption', async () => {
    const main = new InMemoryWorkoutRepo();
    const imp1 = makeImportedWorkout({ id: 'health_a', xpEarned: 40 });
    const imp2 = makeImportedWorkout({ id: 'health_b', xpEarned: 50, loggedAt: '2026-12-26T02:00:00.000Z', health: { uuid: 'uuid_2', source: 'WHOOP', imported: true } });
    const manual = makeWorkout({ id: 'manual_a', xpEarned: 60 });
    await main.saveWorkoutSession(manual);
    await main.saveWorkoutSession(imp1);
    await main.saveWorkoutSession(imp2);

    // 1. Copy fails on 2nd row -> NOTHING deleted from main
    const backingHealth = new InMemoryWorkoutRepo();
    let saveCalls = 0;
    const flakyCopyHealth: WorkoutRepo = {
      saveWorkoutSession: async (s) => {
        saveCalls += 1;
        if (saveCalls === 2) throw new Error('disk busy');
        return backingHealth.saveWorkoutSession(s);
      },
      listWorkoutsByDate: (d) => backingHealth.listWorkoutsByDate(d),
      listRecentWorkouts: (l) => backingHealth.listRecentWorkouts(l),
      deleteWorkoutSession: (id) => backingHealth.deleteWorkoutSession(id),
      getTotalWorkoutXp: () => backingHealth.getTotalWorkoutXp(),
    };
    const split1 = new SplitWorkoutRepo(main, flakyCopyHealth);
    // Everything still shows, once each.
    expect((await split1.listRecentWorkouts(20)).map((w) => w.id).sort()).toEqual(['health_a', 'health_b', 'manual_a']);
    // Both imported rows are STILL in main (nothing lost!)
    expect((await main.listRecentWorkouts(20)).map((w) => w.id).sort()).toEqual([
      'health_a',
      'health_b',
      'manual_a',
    ]);

    // 2. Delete from main fails on 2nd row after copy+verify succeeded
    let deleteCalls = 0;
    const flakyDeleteMain: WorkoutRepo = {
      saveWorkoutSession: (s) => main.saveWorkoutSession(s),
      listWorkoutsByDate: (d) => main.listWorkoutsByDate(d),
      listRecentWorkouts: (l) => main.listRecentWorkouts(l),
      deleteWorkoutSession: async (id) => {
        deleteCalls += 1;
        if (deleteCalls === 2) throw new Error('interrupted during delete');
        return main.deleteWorkoutSession(id);
      },
      getTotalWorkoutXp: () => main.getTotalWorkoutXp(),
    };
    const split2 = new SplitWorkoutRepo(flakyDeleteMain, backingHealth);
    expect((await split2.listRecentWorkouts(20)).map((w) => w.id).sort()).toEqual(['health_a', 'health_b', 'manual_a']);
    // Both rows are in backingHealth, and one is still in main
    expect((await backingHealth.listRecentWorkouts(20)).map((w) => w.id).sort()).toEqual(['health_a', 'health_b']);
    expect((await main.listRecentWorkouts(20)).length).toBe(2);

    // 3. Recovery launch completes the move cleanly with zero duplicates
    const split3 = new SplitWorkoutRepo(main, backingHealth);
    const recovered = await split3.listRecentWorkouts(20);
    expect(recovered.map((w) => w.id).sort()).toEqual(['health_a', 'health_b', 'manual_a']);
    expect(await split3.getTotalWorkoutXp()).toBe(150);
    expect((await main.listRecentWorkouts(20)).map((w) => w.id)).toEqual(['manual_a']);
    expect((await backingHealth.listRecentWorkouts(20)).map((w) => w.id).sort()).toEqual(['health_a', 'health_b']);

    // 4. Verification mismatch prevents deleting from main
    const mainVerify = new InMemoryWorkoutRepo();
    await mainVerify.saveWorkoutSession(makeImportedWorkout({ id: 'health_verify_1', caloriesBurned: 340 }));
    const corruptHealth: WorkoutRepo = {
      saveWorkoutSession: async () => undefined,
      listWorkoutsByDate: async () => [],
      listRecentWorkouts: async () => [makeImportedWorkout({ id: 'health_verify_1', caloriesBurned: 999 })],
      deleteWorkoutSession: async () => undefined,
      getTotalWorkoutXp: async () => 0,
    };
    const splitVerify = new SplitWorkoutRepo(mainVerify, corruptHealth);
    expect(await splitVerify.listRecentWorkouts(20)).toHaveLength(1);
    expect((await mainVerify.listRecentWorkouts(20)).map((w) => w.id)).toEqual(['health_verify_1']);
  });

  it('a health database that will not open never hides or blocks hand-logged workouts', async () => {
    const main = new InMemoryWorkoutRepo();
    await main.saveWorkoutSession(makeWorkout({ id: 'manual_a', xpEarned: 60 }));
    await main.saveWorkoutSession(makeImportedWorkout({ id: 'health_a', xpEarned: 40 }));
    const broken = async (): Promise<never> => {
      throw new Error('cannot open');
    };
    const split = new SplitWorkoutRepo(main, {
      saveWorkoutSession: broken,
      listWorkoutsByDate: broken,
      listRecentWorkouts: broken,
      deleteWorkoutSession: broken,
      getTotalWorkoutXp: broken,
    });
    expect((await split.listRecentWorkouts()).map((w) => w.id).sort()).toEqual(['health_a', 'manual_a']);
    expect(await split.getTotalWorkoutXp()).toBe(100);
    await split.saveWorkoutSession(makeWorkout({ id: 'manual_b' }));
    expect(await split.listAllWorkouts()).toHaveLength(3);
    // A health sync or a wipe is told, instead of acting on half a list.
    await expect(split.checkReadable()).rejects.toThrow('cannot open');
  });

  it('falls back to cacheDirectory (never backed up) when VaultGuard is unavailable', async () => {
    mockVaultAvailable.on = false;
    const repo = createDefaultWorkoutRepo('caloriekaki.db');
    await repo.saveWorkoutSession(makeImportedWorkout({ id: 'health_cache_1' }));
    const healthOpened = openedDbs.find((d) => d.name === HEALTH_WORKOUTS_DB_NAME);
    expect(healthOpened?.directory).toContain('Caches/workouts');
  });

  it('editing and deleting an imported session stays in health db and removes cleanly', async () => {
    const repo = createDefaultWorkoutRepo('caloriekaki.db');
    const imported = makeImportedWorkout({ id: 'health_edit_1', title: 'Run', notes: '' });
    await repo.saveWorkoutSession(imported);

    // Edit via keepHealthLinks + saveWorkoutSession (same path as AppContext.saveWorkoutLocally)
    const editedInput: WorkoutSession = { ...imported, title: 'Morning East Coast Run', notes: 'Easy pace' };
    const withLinks = await keepHealthLinks(repo, editedInput);
    await repo.saveWorkoutSession(withLinks);

    const found = (await repo.listWorkoutsByDate('2026-12-26')).find((w) => w.id === 'health_edit_1');
    expect(found).toMatchObject({
      title: 'Morning East Coast Run',
      notes: 'Easy pace',
      health: { uuid: 'uuid_1', source: 'Apple Watch', imported: true },
    });

    // Must still live ONLY in health db, never in main caloriekaki.db
    const mainRaw = dbMap.get(dbKey('caloriekaki.db'))!;
    expect(mainRaw.prepare('SELECT id FROM workouts').all()).toEqual([]);

    // Delete removes it from both views and XP
    await repo.deleteWorkoutSession('health_edit_1');
    expect(await repo.listWorkoutsByDate('2026-12-26')).toEqual([]);
    expect(await repo.listRecentWorkouts(20)).toEqual([]);
    expect(await repo.getTotalWorkoutXp()).toBe(0);
  });

  it('repository streaks and export see both databases while leaving Apple Health imports out of export bundle', async () => {
    const workoutRepo = createDefaultWorkoutRepo('caloriekaki.db');
    const appRepo = new ExpoSqliteRepository('caloriekaki.db', workoutRepo);

    const manual = makeWorkout({ id: 'w_manual', dateKey: '2026-12-24', loggedAt: '2026-12-24T08:00:00.000Z' });
    const linked = makeWorkout({
      id: 'w_linked',
      dateKey: '2026-12-25',
      loggedAt: '2026-12-25T08:00:00.000Z',
      caloriesBurned: 412,
      health: { uuid: 'u_linked', source: 'Apple Watch', imported: false },
    });
    const imported = makeImportedWorkout({ id: 'health_only', dateKey: '2026-12-26', loggedAt: '2026-12-26T08:00:00.000Z' });

    await workoutRepo.saveWorkoutSession(manual);
    await workoutRepo.saveWorkoutSession(linked);
    await workoutRepo.saveWorkoutSession(imported);

    // Active dates & streaks see BOTH main and health DBs
    expect((await appRepo.getActiveDateKeys()).sort()).toEqual(['2026-12-24', '2026-12-25', '2026-12-26']);
    expect(await appRepo.getStreakDays('2026-12-26')).toBe(3);

    // Export reads both DBs and passes through workoutForExport (manual + stripped linked kept, purely imported left out)
    const bundle = await appRepo.exportAllData();
    expect(bundle.workouts?.map((w) => w.id)).toEqual(['w_manual', 'w_linked']);
    expect(JSON.stringify(bundle.workouts)).not.toContain('Apple Watch');
    expect(JSON.stringify(bundle.workouts)).not.toContain('health_only');

    // Also prove export reads non-imported rows stored in extraWorkoutRepo (e.g. second repo passed directly)
    const extraOnly = new InMemoryWorkoutRepo();
    await extraOnly.saveWorkoutSession(makeWorkout({ id: 'w_extra_non_health', dateKey: '2026-12-23', loggedAt: '2026-12-23T08:00:00.000Z' }));
    const appRepoWithExtra = new ExpoSqliteRepository('caloriekaki.db', extraOnly);
    const bundleBoth = await appRepoWithExtra.exportAllData();
    expect(bundleBoth.workouts?.map((w) => w.id)).toEqual(['w_extra_non_health', 'w_manual', 'w_linked']);
  });

  it('Android backup and data extraction XML exclude health workouts db, -wal and -shm', () => {
    const pluginSrc = readFileSync(resolve(__dirname, '../plugins/withOtterlyAndroid.js'), 'utf8');
    for (const entry of [
      'health-private/workouts',
      'health-private/workouts/health-workouts.db',
      'health-private/workouts/health-workouts.db-wal',
      'health-private/workouts/health-workouts.db-shm',
    ]) {
      expect(pluginSrc).toContain(entry);
    }
  });
});

describe('Item 4: Health-imported weights stay on this phone only, hand-typed stay backed up', () => {
  it('stores health weights with THIS_DEVICE_ONLY and hand-typed weights with default backup accessibility', async () => {
    await upsertWeightLog(70.5, '2026-12-24');
    await upsertWeightLog(71.2, '2026-12-25', 'health');

    const logs = await listWeightLogs();
    expect(logs.map((w) => ({ dateKey: w.dateKey, weightKg: w.weightKg, source: w.source }))).toEqual([
      { dateKey: '2026-12-24', weightKg: 70.5, source: undefined },
      { dateKey: '2026-12-25', weightKg: 71.2, source: 'health' },
    ]);

    // Check Keychain accessibility flags directly
    const mainEntries = [...mockKeychain.entries()].filter(([k]) => k.startsWith('caloriekaki.weight_logs.') && !k.startsWith('caloriekaki.weight_logs.health.'));
    const healthEntries = [...mockKeychain.entries()].filter(([k]) => k.startsWith('caloriekaki.weight_logs.health.'));
    expect(mainEntries.length).toBeGreaterThan(0);
    expect(healthEntries.length).toBeGreaterThan(0);
    // Main (hand-typed) stays backed up (no THIS_DEVICE_ONLY = 6)
    for (const [, v] of mainEntries) {
      expect(v.access).toBeUndefined();
      expect(v.value).not.toContain('2026-12-25');
    }
    // Health-imported stays on this phone only (WHEN_UNLOCKED_THIS_DEVICE_ONLY = 6)
    for (const [, v] of healthEntries) {
      expect(v.access).toBe(6);
    }
  });

  it('migrates legacy health weights out of backed-up store safely and handles delete/clear across both', async () => {
    // Seed legacy mixed store (before split)
    const legacy = [
      { dateKey: '2026-12-20', weightKg: 70.0, loggedAt: '2026-12-20T01:00:00.000Z' },
      { dateKey: '2026-12-21', weightKg: 70.4, loggedAt: '2026-12-21T01:00:00.000Z', source: 'health' },
    ];
    mockKeychain.set('caloriekaki.weight_logs.n', { value: '1:a' });
    mockKeychain.set('caloriekaki.weight_logs.a.0', { value: JSON.stringify(legacy) });

    // Interrupted migration: main rewrite fails -> health copy succeeded, nothing lost
    mockKeychainFail.onKeyPrefix = 'caloriekaki.weight_logs.b';
    await expect(listWeightLogs()).rejects.toThrow('simulated write failure');
    mockKeychainFail.onKeyPrefix = '';

    // Next read finishes migration cleanly
    const migrated = await listWeightLogs();
    expect(migrated.map((w) => w.dateKey)).toEqual(['2026-12-20', '2026-12-21']);

    // Main store no longer contains the health weight
    const mainPointer = mockKeychain.get('caloriekaki.weight_logs.n')!.value;
    const [, mainSet] = mainPointer.split(':');
    expect(mockKeychain.get(`caloriekaki.weight_logs.${mainSet}.0`)?.value).not.toContain('2026-12-21');
    expect(mockKeychain.get('caloriekaki.weight_logs.health.n')?.access).toBe(6);

    // Delete works on health weight, clear wipes both
    await deleteWeightLog('2026-12-21');
    expect((await listWeightLogs()).map((w) => w.dateKey)).toEqual(['2026-12-20']);
    await clearWeightLogs();
    expect(await listWeightLogs()).toEqual([]);
  });
});
