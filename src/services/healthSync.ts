/**
 * One look at Apple Health: brings in workouts and weigh-ins. Kept apart from
 * React so the order of things can be tested.
 */
import type { WorkoutRepo } from '../db/workoutRepo';
import type { WorkoutSession } from '../types';
import { listWeightLogs } from './adaptiveTdee';
import type { HealthDay, HealthSnapshot } from './health';
import { mergeHealthWorkouts } from './healthMerge';
import { loadTrainStore, updateTrainStore } from './trainStore';

const DAY_MS = 86_400_000;

export interface HealthSyncDeps {
  read: (since: Date, now: Date) => Promise<HealthSnapshot>;
  repo: WorkoutRepo;
  weightKg: number;
  /** Keeps a weight that came from Health. */
  importWeight: (kg: number, dateKey: string) => Promise<void>;
  /** Takes our own copy of a workout out of Health. */
  removeOurs: (uuid: string) => Promise<void>;
  onWorkoutsChanged: () => Promise<void>;
}

/** Null when it isn't connected, or stopped being while Health was answering. */
export async function syncHealth(deps: HealthSyncDeps): Promise<{ lastSync: number; day: HealthDay } | null> {
  const { health } = await loadTrainStore();
  if (!health.connected) return null;
  const { repo } = deps;
  const now = new Date();
  const since = new Date(+now - (health.lastSync ? 14 : 90) * DAY_MS);
  const snapshot = await deps.read(since, now);
  // Reading can take a while. Someone may have disconnected, or deleted everything, in the meantime.
  if (!(await loadTrainStore()).health.connected) return null;

  // An incomplete list would look like workouts to bring in again.
  await repo.checkReadable?.();
  const recent = await repo.listRecentWorkouts(1000);
  const merge = mergeHealthWorkouts({
    existing: recent.filter((session) => Date.parse(session.loggedAt) >= +since),
    workouts: snapshot.workouts,
    readableFrom: snapshot.readableFrom,
    ignored: new Set((await loadTrainStore()).health.ignored),
    weightKg: deps.weightKg,
  });
  for (const session of merge.save) {
    // The watch's record replaces the copy we wrote.
    if (session.healthSavedUuid) await deps.removeOurs(session.healthSavedUuid);
    const { healthSavedUuid: _ours, ...clean } = session;
    await repo.saveWorkoutSession(clean);
  }
  for (const id of merge.remove) await repo.deleteWorkoutSession(id);
  if (merge.save.length + merge.remove.length > 0) await deps.onWorkoutsChanged();

  // A weight typed in by hand always wins over the scale. If the log can't be read, weights wait for next time.
  const logged = await listWeightLogs().then((logs) => new Set(logs.map((entry) => entry.dateKey)), () => null);
  if (logged) {
    for (const { dateKey, kg } of snapshot.weights) {
      if (!logged.has(dateKey)) await deps.importWeight(kg, dateKey).catch(() => undefined);
    }
  }

  const lastSync = Date.now();
  const store = await updateTrainStore((s) => (s.health.connected ? { health: { ...s.health, lastSync, day: snapshot.day } } : {}));
  return store.health.connected ? { lastSync, day: snapshot.day } : null;
}

/** Saving a workout again, such as a second tap on Finish, keeps what links it to Apple Health. */
export async function keepHealthLinks(repo: WorkoutRepo, session: WorkoutSession): Promise<WorkoutSession> {
  if (session.health && session.healthSavedUuid) return session;
  const before = (await repo.listWorkoutsByDate(session.dateKey)).find((entry) => entry.id === session.id);
  return {
    ...session,
    ...(before?.health && !session.health ? { health: before.health } : {}),
    ...(before?.healthSavedUuid && !session.healthSavedUuid ? { healthSavedUuid: before.healthSavedUuid } : {}),
  };
}
