import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { getSgtDateKey } from '../db/repository';
import type { WorkoutRepo } from '../db/workoutRepo';
import { listWeightLogs } from '../services/adaptiveTdee';
import {
  isHealthAvailable,
  readHealth,
  removeFromHealth,
  requestHealthAccess,
  saveToHealth,
  type HealthDay,
} from '../services/health';
import { mergeHealthWorkouts } from '../services/healthMerge';
import { loadTrainStore, updateTrainStore } from '../services/trainStore';
import type { WorkoutSession } from '../types';

const DAY_MS = 86_400_000;

export interface HealthState {
  available: boolean;
  connected: boolean;
  syncing: boolean;
  lastSync: number | null;
  /** Today's numbers, or null before the first sync of the day. */
  day: HealthDay | null;
  /** False when Apple Health could not be opened. */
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
  logWeight: (kg: number, dateKey: string) => Promise<void>;
  onWorkoutsChanged: () => Promise<void>;
}): HealthState {
  const latest = useRef(deps);
  latest.current = deps;
  const [available, setAvailable] = useState(false);
  const [connected, setConnected] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [day, setDay] = useState<HealthDay | null>(null);
  const running = useRef<Promise<void> | null>(null);

  const syncOnce = useCallback(async () => {
    const { health } = await loadTrainStore();
    if (!health.connected) return;
    const { getRepo, weightKg, logWeight, onWorkoutsChanged } = latest.current;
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
      if (!logged.has(dateKey)) await logWeight(kg, dateKey).catch(() => undefined);
    }

    const stamp = Date.now();
    const store = await updateTrainStore((s) =>
      s.health.connected ? { health: { ...s.health, lastSync: stamp, day: snapshot.day } } : {},
    );
    if (!store.health.connected) return;
    setLastSync(stamp);
    setDay(snapshot.day);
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
  }, [syncOnce]);

  useEffect(() => {
    void (async () => {
      const ready = await isHealthAvailable();
      setAvailable(ready);
      const { health } = await loadTrainStore();
      if (!ready || !health.connected) return;
      setConnected(true);
      setLastSync(health.lastSync);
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
      if (!(await requestHealthAccess())) return false;
    } catch {
      return false;
    }
    await updateTrainStore((s) => ({ health: { ...s.health, connected: true } }));
    setConnected(true);
    await sync();
    return true;
  }, [sync]);

  const disconnect = useCallback(async () => {
    await updateTrainStore((s) => ({ health: { ...s.health, connected: false, lastSync: null, day: null } }));
    setConnected(false);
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
      // Only today's workouts have a time worth writing.
      if (!current || current.health || current.dateKey !== getSgtDateKey()) return;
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
    () => ({ available, connected, syncing, lastSync, day, connect, disconnect, sync, workoutSaved, workoutDeleted }),
    [available, connected, syncing, lastSync, day, connect, disconnect, sync, workoutSaved, workoutDeleted],
  );
}
