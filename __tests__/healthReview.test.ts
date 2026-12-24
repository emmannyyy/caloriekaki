import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

/* Things that could lose or double someone's data. */

const mockKeychain = new Map<string, string>();
const mockLocked = { on: false };
const mockTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => {
    await mockTurn();
    if (mockLocked.on) throw new Error('locked');
    return mockKeychain.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string) => {
    await mockTurn();
    if (mockLocked.on) throw new Error('locked');
    mockKeychain.set(key, value);
  },
  deleteItemAsync: async (key: string) => void mockKeychain.delete(key),
}));

import { addDaysToDateKey, getSgtDateKey } from '../src/db/repository';
import { InMemoryWorkoutRepo } from '../src/db/workoutRepo';
import { setBodyReader, type BodyReader } from '../src/features/body/reader';
import { sampleReader } from '../src/features/body/dev/samples';
import { body } from '../src/features/body/store';
import * as weights from '../src/services/adaptiveTdee';
import { mergeHealthWorkouts, type HealthWorkout } from '../src/services/healthMerge';
import { keepHealthLinks, syncHealth } from '../src/services/healthSync';
import { loadTrainStore, updateTrainStore } from '../src/services/trainStore';
import type { WorkoutSession } from '../src/types';

const { listWeightLogs, upsertWeightLog } = weights;
const day = (n: number) => addDaysToDateKey('2026-12-24', -n);

describe('weight history', () => {
  beforeEach(() => {
    mockKeychain.clear();
    mockLocked.on = false;
  });

  it('keeps every weigh-in when one is typed during an import', async () => {
    await Promise.all([...Array.from({ length: 40 }, (_, i) => upsertWeightLog(70 + i / 10, day(i + 1), 'health')), upsertWeightLog(69, day(0))]);
    const logs = await listWeightLogs();
    expect(logs).toHaveLength(41);
    expect(logs[40]).toMatchObject({ dateKey: day(0), weightKg: 69 });
  });
  it('a typed weight stays when the scale’s arrives after it', async () => {
    await Promise.all([upsertWeightLog(69, day(0)), upsertWeightLog(72, day(0), 'health')]);
    expect((await listWeightLogs())[0]).toMatchObject({ weightKg: 69 });
  });
  it('says it could not read, never that there is nothing', async () => {
    await upsertWeightLog(70, day(0));
    mockLocked.on = true;
    await expect(listWeightLogs()).rejects.toThrow('locked');
    await expect(upsertWeightLog(71, day(1))).rejects.toThrow('locked');
    mockLocked.on = false;
    expect(await listWeightLogs()).toHaveLength(1);
  });
  it('reads what older versions saved, and rescues whole entries from a mixed-up save', async () => {
    const entry = (n: number) => JSON.stringify({ dateKey: day(n), weightKg: 70 + n, loggedAt: '2026-12-01T00:00:00.000Z' });
    mockKeychain.set('caloriekaki.weight_logs.n', '1').set('caloriekaki.weight_logs.0', `[${entry(2)},${entry(1)}]`);
    expect(await listWeightLogs()).toHaveLength(2);
    mockKeychain.set('caloriekaki.weight_logs.n', '2').set('caloriekaki.weight_logs.0', `[${entry(2)},${entry(1)},{"dateKe`).set('caloriekaki.weight_logs.1', `te":"2026-1`);
    await expect(listWeightLogs()).rejects.toThrow('could not be read');
    await upsertWeightLog(69, day(0));
    expect((await listWeightLogs()).map((log) => log.dateKey)).toEqual([day(2), day(1), day(0)]);
  });
  it('a save cut off halfway leaves the old history whole', async () => {
    for (let i = 0; i < 40; i += 1) await upsertWeightLog(70, day(i));
    const before = new Map(mockKeychain);
    await upsertWeightLog(71, day(41));
    // Everything the save wrote except its last step.
    const halfway = new Map([...before, ...[...mockKeychain].filter(([key]) => !key.endsWith('.n'))]);
    mockKeychain.clear();
    halfway.forEach((value, key) => mockKeychain.set(key, value));
    expect(await listWeightLogs()).toHaveLength(40);
  });
});

const workout = (uuid: string, date: string, over: Partial<HealthWorkout> = {}): HealthWorkout => ({
  uuid, activity: 'traditionalStrengthTraining', start: new Date(`${date}T08:00:00+08:00`), end: new Date(`${date}T09:00:00+08:00`), minutes: 60, kcal: 400, source: 'Apple Watch', ...over,
});
const imported = (from: HealthWorkout) => mergeHealthWorkouts({ existing: [], workouts: [from], ignored: new Set(), weightKg: 70 }).save[0];

describe('limited history on iOS 27', () => {
  const [old, middle, recent] = [workout('a', '2026-12-12'), workout('b', '2026-12-18'), workout('c', '2026-12-22')];
  const removed = (workouts: HealthWorkout[], readableFrom?: Date) =>
    mergeHealthWorkouts({ existing: [old, middle, recent].map(imported), workouts, ignored: new Set(), weightKg: 70, ...(readableFrom ? { readableFrom } : {}) }).remove;

  it('keeps sessions from before what Health still shows', () => {
    expect(removed([recent])).toEqual([]);
  });
  it('still removes one deleted inside that stretch', () => {
    expect(removed([middle])).toEqual(['health_c']);
    expect(removed([old, recent])).toEqual(['health_b']);
  });
  it('believes Apple when it says how far back it goes', () => {
    expect(removed([old, recent], new Date('2026-12-20T00:00:00+08:00'))).toEqual([]);
  });
});

describe('a sync', () => {
  const snapshot = {
    workouts: [workout('w', '2026-12-22')], readableFrom: null, weights: [],
    day: { dateKey: '2026-12-24', steps: 1, activeKcal: null, asleepMin: null, restingHr: null },
  };
  const deps = (repo: InMemoryWorkoutRepo, read: () => Promise<typeof snapshot>) => ({
    read, repo, weightKg: 70, importWeight: async () => undefined, removeOurs: async () => undefined, onWorkoutsChanged: async () => undefined,
  });
  const connect = (connected: boolean) => updateTrainStore((s) => ({ health: { ...s.health, connected, lastSync: null, day: null } }));

  it('brings workouts in while connected', async () => {
    await connect(true);
    const repo = new InMemoryWorkoutRepo();
    expect(await syncHealth(deps(repo, async () => snapshot))).toMatchObject({ day: { steps: 1 } });
    expect(await repo.listRecentWorkouts()).toHaveLength(1);
  });
  it('leaves nothing behind when it was disconnected while Health answered', async () => {
    await connect(true);
    const repo = new InMemoryWorkoutRepo();
    const result = await syncHealth(deps(repo, async () => {
      await connect(false);
      return snapshot;
    }));
    expect(result).toBeNull();
    expect(await repo.listRecentWorkouts()).toEqual([]);
    expect((await loadTrainStore()).health).toMatchObject({ connected: false, lastSync: null, day: null });
  });
});

it('saving a run again keeps its link to Apple Health', async () => {
  const repo = new InMemoryWorkoutRepo();
  const run = { id: 'wo_run_gps_1', dateKey: '2026-12-24', loggedAt: '2026-12-24T00:00:00.000Z', title: 'Run', caloriesBurned: 200, exercises: [] } as unknown as WorkoutSession;
  await repo.saveWorkoutSession({ ...run, healthSavedUuid: 'ours' });
  expect(await keepHealthLinks(repo, { ...run, caloriesBurned: 210 })).toEqual({ ...run, caloriesBurned: 210, healthSavedUuid: 'ours' });
  await repo.saveWorkoutSession({ ...run, health: { uuid: 'w', source: 'Garmin', imported: false } });
  expect((await keepHealthLinks(repo, run)).health?.uuid).toBe('w');
  expect(await keepHealthLinks(repo, { ...run, id: 'new' })).toEqual({ ...run, id: 'new' });
});

describe('reading a year of body data', () => {
  let reads = 0;
  let clock = Date.parse('2026-12-24T09:00:00+08:00');
  const use = (profile: 'watch' | 'late') => {
    const sample = sampleReader(profile);
    const counting: BodyReader = { ...sample, sleep: async (from, to) => { reads += 1; return sample.sleep(from, to); } };
    setBodyReader(counting);
  };
  beforeEach(() => {
    clock = Date.parse('2026-12-24T09:00:00+08:00');
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'nextTick', 'queueMicrotask', 'setImmediate'], now: clock });
    body.clear();
    reads = 0;
  });
  afterEach(() => {
    jest.useRealTimers();
    setBodyReader(null);
  });
  const later = (minutes: number) => jest.setSystemTime((clock += minutes * 60_000));

  it('happens once, however often the app comes back', async () => {
    use('watch');
    await body.openFull();
    expect(reads).toBe(1);
    later(5);
    await body.refresh();
    await body.refresh();
    expect(reads).toBe(1);
    expect(body.peek().history).toMatchObject({ full: true });
    expect(Object.keys(body.peek().history!.series).length).toBeGreaterThan(10);
    later(11);
    await body.refresh();
    expect(reads).toBe(2);
  });
  it('happens again when asked, and on a new day', async () => {
    use('watch');
    await body.openFull();
    await body.refresh({ force: true });
    expect(reads).toBe(2);
    clock = Date.parse('2026-12-24T23:55:00+08:00');
    later(0);
    await body.refresh();
    later(10);
    expect(getSgtDateKey()).toBe('2026-12-25');
    await body.refresh();
    expect(reads).toBe(4);
  });
  it('happens in full the first time Body opens, even just after the short read for Today', async () => {
    use('watch');
    await body.refresh();
    expect(body.peek().history?.full).toBe(false);
    await body.openFull();
    expect(body.peek().history?.full).toBe(true);
  });
  it('looks again sooner while last night is missing', async () => {
    use('late');
    await body.openFull();
    later(1);
    await body.refresh();
    expect(reads).toBe(1);
    later(2);
    await body.refresh();
    expect(reads).toBe(2);
  });
});
