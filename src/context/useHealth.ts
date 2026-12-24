import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getSgtDateKey } from '../db/repository';
import type { WorkoutRepo } from '../db/workoutRepo';
import { body } from '../features/body/store';
import { listWeightLogs } from '../services/adaptiveTdee';
import {
  hasMoreToShare,
  isHealthAvailable,
  readHealth,
  removeFromHealth,
  requestFoodAccess,
  requestHealthAccess,
  saveToHealth,
  type HealthDay,
} from '../services/health';
import { mergeHealthWorkouts } from '../services/healthMerge';
import { hasRunTrack } from '../services/healthRun';
import { foodWriter } from '../services/healthWriter';
import { loadTrainStore, updateTrainStore } from '../services/trainStore';
import type { MealLog, WorkoutSession } from '../types';

const DAY_MS = 86_400_000;

export interface HealthState {
  available: boolean;
  connected: boolean;
  syncing: boolean;
  lastSync: number | null;
  /** Today's numbers, or null before the first sync of the day. */
  day: HealthDay | null;
  /** Apple Health has more we could show, and hasn't asked about it yet. */
  moreToShare: boolean;
  /** Meals and typed weights go to Apple Health. */
  foodOn: boolean;
  /** Asks first. False when Apple Health didn't allow any of it. */
  startFood: () => Promise<boolean>;
  /** Stops adding food. With `remove`, also takes back what was added; false when Health couldn't be reached. */
  stopFood: (remove: boolean) => Promise<boolean>;
  /** Call after a meal or weight is added, changed or deleted here. */
  foodChanged: (id: string, dateKey?: string) => Promise<void>;
  /** False when Apple Health could not be opened. Also asks about anything new since last time. */
  connect: () => Promise<boolean>;
  disconnect: () => Promise<void>;
  sync: () => Promise<void>;
  /** Call after a workout is logged here. */
  workoutSaved: (session: WorkoutSession) => Promise<void>;
  /** Call after a workout is deleted here. */
  workoutDeleted: (session: WorkoutSession) => Promise<void>;
}

export function useHealth(deps: {
  getRepo: () => WorkoutRepo;
  weightKg: number;
  /** Null while the real log can't be read, so an empty stand-in never looks like deleted meals. */
  getMeals: () => ((from: string, to: string) => Promise<MealLog[]>) | null;
  /** Keeps a weight that came from Health. */
  importWeight: (kg: number, dateKey: string) => Promise<void>;
  onWorkoutsChanged: () => Promise<void>;
}): HealthState {
  const latest = useRef(deps);
  latest.current = deps;
  const [available, setAvailable] = useState(false);
  const [connected, setConnected] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [day, setDay] = useState<HealthDay | null>(null);
  const [moreToShare, setMoreToShare] = useState(false);
  const [foodOn, setFoodOn] = useState(false);
  const running = useRef<Promise<void> | null>(null);

  const syncOnce = useCallback(async () => {
    const { health } = await loadTrainStore();
    if (!health.connected) return;
    const { getRepo, weightKg, importWeight, onWorkoutsChanged } = latest.current;
    const repo = getRepo();
    const now = new Date();
    const since = new Date(+now - (health.lastSync ? 14 : 90) * DAY_MS);
    const snapshot = await readHealth(since, now);

    const recent = await repo.listRecentWorkouts(1000);
    const merge = mergeHealthWorkouts({
      existing: recent.filter((session) => Date.parse(session.loggedAt) >= +since),
      workouts: snapshot.workouts,
      ignored: new Set((await loadTrainStore()).health.ignored),
      weightKg,
    });
    for (const session of merge.save) {
      // The watch's record replaces the copy we wrote.
      if (session.healthSavedUuid) await removeFromHealth(session.healthSavedUuid);
      const { healthSavedUuid: _ours, ...clean } = session;
      await repo.saveWorkoutSession(clean);
    }
    for (const id of merge.remove) await repo.deleteWorkoutSession(id);
    if (merge.save.length + merge.remove.length > 0) await onWorkoutsChanged();

    // A weight typed in by hand always wins over the scale.
    const logged = new Set((await listWeightLogs()).map((entry) => entry.dateKey));
    for (const { dateKey, kg } of snapshot.weights) {
      if (!logged.has(dateKey)) await importWeight(kg, dateKey).catch(() => undefined);
    }

    const stamp = Date.now();
    const store = await updateTrainStore((s) =>
      s.health.connected ? { health: { ...s.health, lastSync: stamp, day: snapshot.day } } : {},
    );
    if (!store.health.connected) return;
    setLastSync(stamp);
    setDay(snapshot.day);
  }, []);

  const syncFood = useCallback(async () => {
    const { connected: on, foodSince } = (await loadTrainStore()).health;
    const meals = latest.current.getMeals();
    if (!on || !foodSince || !meals) return;
    // Health is locked with the phone. What's left is written the next time the app opens.
    await foodWriter.sync({ since: foodSince, meals, weights: listWeightLogs }).catch(() => undefined);
  }, []);

  const sync = useCallback(async () => {
    running.current ??= (async () => {
      setSyncing(true);
      try {
        await syncOnce();
      } catch {
        // Health is locked or busy. The next time the app opens tries again.
      } finally {
        setSyncing(false);
        running.current = null;
      }
    })();
    await running.current;
    if (!(await loadTrainStore()).health.connected) return;
    void syncFood();
    void body.refresh();
  }, [syncFood, syncOnce]);

  useEffect(() => {
    void (async () => {
      const ready = await isHealthAvailable();
      setAvailable(ready);
      const { health } = await loadTrainStore();
      if (!ready || !health.connected) return;
      setConnected(true);
      setLastSync(health.lastSync);
      setFoodOn(health.foodSince !== null);
      void hasMoreToShare(health.foodSince !== null).then(setMoreToShare);
      if (health.day?.dateKey === getSgtDateKey()) setDay(health.day);
      await sync();
    })();
  }, [sync]);

  useEffect(() => {
    if (!connected) return;
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    return () => listener.remove();
  }, [connected, sync]);

  const connect = useCallback(async () => {
    try {
      if (!(await requestHealthAccess((await loadTrainStore()).health.foodSince !== null))) return false;
    } catch {
      return false;
    }
    await updateTrainStore((s) => ({ health: { ...s.health, connected: true } }));
    setConnected(true);
    setMoreToShare(await hasMoreToShare((await loadTrainStore()).health.foodSince !== null));
    await sync();
    return true;
  }, [sync]);

  const startFood = useCallback(async () => {
    try {
      if (!(await requestFoodAccess())) return false;
    } catch {
      return false;
    }
    const today = getSgtDateKey();
    const { health } = await updateTrainStore((s) => (s.health.connected ? { health: { ...s.health, foodSince: today } } : {}));
    if (!health.foodSince) return false;
    setFoodOn(true);
    void syncFood();
    return true;
  }, [syncFood]);

  const stopFood = useCallback(async (remove: boolean) => {
    // Off first, so nothing new is added while the old entries go.
    const since = (await loadTrainStore()).health.foodSince;
    await updateTrainStore((s) => ({ health: { ...s.health, foodSince: null } }));
    setFoodOn(false);
    if (!remove) {
      await foodWriter.forget();
      return true;
    }
    try {
      await foodWriter.removeAll();
      return true;
    } catch {
      // Still on, so it can be tried again.
      await updateTrainStore((s) => ({ health: { ...s.health, foodSince: s.health.connected ? since : null } }));
      setFoodOn(since !== null);
      return false;
    }
  }, []);

  const foodChanged = useCallback(
    async (id: string, dateKey?: string) => {
      if (!(await loadTrainStore()).health.foodSince) return;
      await foodWriter.markDirty({ id, ...(dateKey ? { dateKey } : {}) }).catch(() => undefined);
      await syncFood();
    },
    [syncFood],
  );

  const disconnect = useCallback(async () => {
    await updateTrainStore((s) => ({ health: { ...s.health, connected: false, lastSync: null, day: null, foodSince: null } }));
    await foodWriter.forget();
    body.clear();
    setConnected(false);
    setFoodOn(false);
    setMoreToShare(false);
    setLastSync(null);
    setDay(null);
  }, []);

  const workoutSaved = useCallback(
    async (session: WorkoutSession) => {
      if (!connected || session.health || session.healthSavedUuid) return;
      // The watch may have recorded it already, so look before writing.
      await running.current;
      await sync();
      const repo = latest.current.getRepo();
      const find = async () => (await repo.listWorkoutsByDate(session.dateKey)).find((s) => s.id === session.id);
      const current = await find();
      // Only today's workouts, and runs recorded here, have a time worth writing.
      if (!current || current.health || (current.dateKey !== getSgtDateKey() && !hasRunTrack(current.id))) return;
      const uuid = await saveToHealth(current).catch(() => null);
      if (!uuid) return;
      const still = await find();
      if (still) await repo.saveWorkoutSession({ ...still, healthSavedUuid: uuid });
      else await removeFromHealth(uuid);
    },
    [connected, sync],
  );

  const workoutDeleted = useCallback(async (session: WorkoutSession) => {
    const { health, healthSavedUuid } = session;
    if (health) {
      await updateTrainStore((s) => ({ health: { ...s.health, ignored: [...s.health.ignored, health.uuid].slice(-500) } }));
    }
    if (healthSavedUuid) await removeFromHealth(healthSavedUuid);
  }, []);

  return useMemo(
    () => ({ available, connected, syncing, lastSync, day, moreToShare, foodOn, connect, disconnect, sync, startFood, stopFood, foodChanged, workoutSaved, workoutDeleted }),
    [available, connected, syncing, lastSync, day, moreToShare, foodOn, connect, disconnect, sync, startFood, stopFood, foodChanged, workoutSaved, workoutDeleted],
  );
}
