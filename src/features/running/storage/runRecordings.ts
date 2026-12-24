import type { WorkoutSession } from '../../../types';
import { healthFolder, type HealthFileSystem } from '../../../services/healthFiles';
import type { RecordedRun } from '../types';
import { clearActiveRunDraft } from './activeRunStore';

const RECORDINGS_FILE = 'running-recordings.json';
/** What a watch measured during each run. Apple Health data, so it's kept out of backups, unlike the run itself. */
const HEALTH_FILE = 'running-health.json';
const MAX_RECORDINGS = 300;

export interface RunningFileSystem extends HealthFileSystem {
  documentDirectory: string | null;
  getInfoAsync: (uri: string) => Promise<{ exists: boolean }>;
  readAsStringAsync: (uri: string) => Promise<string>;
  writeAsStringAsync: (uri: string, contents: string) => Promise<void>;
  moveAsync: (opts: { from: string; to: string }) => Promise<void>;
  deleteAsync: (uri: string, opts?: { idempotent?: boolean }) => Promise<void>;
}

let fsOverride: RunningFileSystem | null = null;
let cache: RecordedRun[] | null = null;

/** The parts of a run that came from Apple Health. `climbM` replaces the phone's own while it's there. */
interface FromHealth {
  body?: RecordedRun['body'];
  climbM?: number;
}
type FromHealthById = Record<string, FromHealth>;
let measured: FromHealthById | null = null;
let writing: Promise<void> = Promise.resolve();

/** Test hook to verify missing vs corrupt vs move-aside file handling deterministically. */
export function setRecordingsFsForTests(mock: RunningFileSystem | null): void {
  fsOverride = mock;
  cache = null;
  measured = null;
  writing = Promise.resolve();
}

export function resetRecordingsCacheForTests(): void {
  cache = null;
  measured = null;
}

async function getFs(): Promise<RunningFileSystem> {
  if (fsOverride) return fsOverride;
  return import('expo-file-system/legacy') as Promise<RunningFileSystem>;
}

async function moveCorruptFileAside(fs: RunningFileSystem, uri: string): Promise<void> {
  const backupUri = `${uri}.corrupt-${Date.now()}.json`;
  await fs.moveAsync({ from: uri, to: backupUri });
}

async function loadMeasured(): Promise<FromHealthById> {
  if (measured) return measured;
  let found: FromHealthById = {};
  try {
    const fs = await getFs();
    const folder = await healthFolder(fs);
    if (folder && (await fs.getInfoAsync(folder + HEALTH_FILE)).exists) {
      found = JSON.parse(await fs.readAsStringAsync(folder + HEALTH_FILE)) as FromHealthById;
    }
  } catch {
    // Not kept, or not readable. Opening the run reads it from Health again.
  }
  measured ??= found;
  return measured;
}

async function saveMeasured(next: FromHealthById): Promise<void> {
  measured = next;
  try {
    const fs = await getFs();
    const folder = await healthFolder(fs);
    if (folder) await fs.writeAsStringAsync(folder + HEALTH_FILE, JSON.stringify(next));
  } catch {
    // Kept in memory; Health still has it.
  }
}

const withMeasured = (run: RecordedRun, extra: FromHealth | undefined): RecordedRun => ({
  ...run,
  ...(extra?.body ? { body: extra.body } : {}),
  ...(extra?.climbM !== undefined ? { elevationGainM: extra.climbM, climbBasis: 'watch' as const } : {}),
});

/** Splits a change to a run into what the phone recorded and what came from Health. */
function split(patch: Partial<RecordedRun>): { own: Partial<RecordedRun>; health: FromHealth } {
  const { body, ...own } = patch;
  if (own.climbBasis !== 'watch') return { own, health: body ? { body } : {} };
  const { elevationGainM, climbBasis: _watch, ...rest } = own;
  return { own: rest, health: { ...(body ? { body } : {}), ...(elevationGainM !== undefined ? { climbM: elevationGainM } : {}) } };
}

/** Saved runs with whatever a watch added to them. */
export async function listRunRecordings(): Promise<RecordedRun[]> {
  const [runs, extras] = [await loadRuns(), await loadMeasured()];
  return runs.map((run) => withMeasured(run, extras[run.sessionId]));
}

/** What the phone itself recorded. */
async function loadRuns(): Promise<RecordedRun[]> {
  if (cache) return cache;
  const fs = await getFs();
  if (!fs.documentDirectory) {
    cache = [];
    return cache;
  }
  const uri = `${fs.documentDirectory}${RECORDINGS_FILE}`;
  const info = await fs.getInfoAsync(uri);
  if (!info.exists) {
    cache = [];
    return cache;
  }

  try {
    const raw = await fs.readAsStringAsync(uri);
    const parsed = JSON.parse(raw) as RecordedRun[];
    if (Array.isArray(parsed)) {
      cache = parsed;
      return cache;
    }
  } catch {
    // Existing file is unreadable or corrupt; fall through to quarantine it.
  }

  // Only move aside AFTER confirming the file exists — never silently drop history.
  await moveCorruptFileAside(fs, uri);
  cache = [];
  return cache;
}

/** Changes the saved list one step at a time, so two writers never undo each other. */
async function change(edit: (items: RecordedRun[]) => RecordedRun[]): Promise<void> {
  // One failed write must not block every later one.
  writing = writing.catch(() => {}).then(async () => {
    const current = await loadRuns();
    const edited = edit(current);
    if (edited === current) return;
    const next = edited.slice(0, MAX_RECORDINGS);
    const fs = await getFs();
    if (!fs.documentDirectory) return;
    await fs.writeAsStringAsync(`${fs.documentDirectory}${RECORDINGS_FILE}`, JSON.stringify(next));
    cache = next;
  });
  await writing;
}

/** Changes what Health added, in the same queue as the runs. */
async function changeMeasured(edit: (all: FromHealthById) => FromHealthById): Promise<void> {
  writing = writing.catch(() => {}).then(async () => {
    const before = await loadMeasured();
    const after = edit(before);
    if (after !== before) await saveMeasured(after);
  });
  await writing;
}

/** Saves a finished run's on-device path and splits. Never uploaded anywhere. */
export async function saveRunRecording(recording: RecordedRun): Promise<void> {
  const { own, health } = split(recording);
  await change((items) =>
    // A finished run always has its own climb; `elevationGainM` is only missing when a watch's took its place.
    [{ elevationGainM: 0, ...own } as RecordedRun, ...items.filter((r) => r.sessionId !== recording.sessionId && r.id !== recording.id)].sort((a, b) =>
      b.endedAt.localeCompare(a.endedAt),
    ),
  );
  if (Object.keys(health).length > 0) await changeMeasured((all) => ({ ...all, [recording.sessionId]: health }));
}

/** Adds to a saved run. Does nothing if it was deleted meanwhile. */
export async function updateRunRecording(sessionId: string, patch: Partial<RecordedRun>): Promise<void> {
  const { own, health } = split(patch);
  let there = false;
  await change((items) => {
    there = items.some((r) => r.sessionId === sessionId);
    return there && Object.keys(own).length > 0 ? items.map((r) => (r.sessionId === sessionId ? { ...r, ...own } : r)) : items;
  });
  if (there && Object.keys(health).length > 0) {
    await changeMeasured((all) => ({ ...all, [sessionId]: { ...all[sessionId], ...health } }));
  }
}

export async function deleteRunRecording(sessionId: string): Promise<void> {
  await changeMeasured((all) => {
    if (!all[sessionId]) return all;
    const { [sessionId]: _gone, ...rest } = all;
    return rest;
  });
  await change((items) =>
    items.some((r) => r.sessionId === sessionId) ? items.filter((r) => r.sessionId !== sessionId) : items,
  );
}

export async function clearLocalRunningData(): Promise<void> {
  await clearActiveRunDraft();
  writing = writing.catch(() => {}).then(async () => {
    cache = [];
    measured = {};
    try {
      const fs = await getFs();
      const folder = await healthFolder(fs);
      if (folder) await fs.deleteAsync(folder + HEALTH_FILE, { idempotent: true });
      if (!fs.documentDirectory) return;
      await fs.deleteAsync(`${fs.documentDirectory}${RECORDINGS_FILE}`, { idempotent: true });
    } catch {
      // Ignore missing file.
    }
  });
  await writing;
}

export interface RouteEffort {
  id: string;
  dateKey: string;
  endedAt: string;
  distanceKm: number;
  movingSec: number;
  paceSecPerKm: number;
  hasPath: boolean;
  recording?: RecordedRun;
}

/**
 * Matches past runs on the same route using local recordings first, then falls back
 * to `WorkoutSession.runMetrics.route` for runs logged manually or imported from a watch.
 */
export function findEarlierRunsOnRoute(
  routeId: string | undefined,
  routeName: string | undefined,
  recentWorkouts: readonly WorkoutSession[],
  recordings: readonly RecordedRun[],
  excludeSessionId?: string,
): RouteEffort[] {
  if (!routeId && !routeName) return [];
  const normName = routeName?.trim().toLowerCase();
  const seenSessions = new Set<string>();
  const efforts: RouteEffort[] = [];

  for (const rec of recordings) {
    if (excludeSessionId && rec.sessionId === excludeSessionId) continue;
    const matchId = routeId && rec.routeId === routeId;
    const matchName = normName && rec.routeName?.trim().toLowerCase() === normName;
    if (!matchId && !matchName) continue;
    seenSessions.add(rec.sessionId);
    efforts.push({
      id: rec.sessionId,
      dateKey: rec.dateKey,
      endedAt: rec.endedAt,
      distanceKm: rec.distanceKm,
      movingSec: rec.movingSec,
      paceSecPerKm: rec.avgPaceSecPerKm,
      hasPath: rec.encodedPath.length > 0,
      recording: rec,
    });
  }

  for (const session of recentWorkouts) {
    if (excludeSessionId && session.id === excludeSessionId) continue;
    if (seenSessions.has(session.id) || !session.runMetrics) continue;
    const rmRoute = session.runMetrics.route?.trim().toLowerCase();
    if (!normName || rmRoute !== normName) continue;
    efforts.push({
      id: session.id,
      dateKey: session.dateKey,
      endedAt: session.loggedAt,
      distanceKm: session.runMetrics.distanceKm,
      movingSec: session.runMetrics.durationSec,
      paceSecPerKm: session.runMetrics.paceSecPerKm,
      hasPath: false,
    });
  }

  return efforts.sort((a, b) => b.endedAt.localeCompare(a.endedAt));
}
