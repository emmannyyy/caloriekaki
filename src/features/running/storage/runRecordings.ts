import type { WorkoutSession } from '../../../types';
import type { RecordedRun } from '../types';
import { clearActiveRunDraft } from './activeRunStore';

const RECORDINGS_FILE = 'running-recordings.json';
const MAX_RECORDINGS = 300;

export interface RunningFileSystem {
  documentDirectory: string | null;
  getInfoAsync: (uri: string) => Promise<{ exists: boolean }>;
  readAsStringAsync: (uri: string) => Promise<string>;
  writeAsStringAsync: (uri: string, contents: string) => Promise<void>;
  moveAsync: (opts: { from: string; to: string }) => Promise<void>;
  deleteAsync: (uri: string, opts?: { idempotent?: boolean }) => Promise<void>;
}

let fsOverride: RunningFileSystem | null = null;
let cache: RecordedRun[] | null = null;
let writing: Promise<void> = Promise.resolve();

/** Test hook to verify missing vs corrupt vs move-aside file handling deterministically. */
export function setRecordingsFsForTests(mock: RunningFileSystem | null): void {
  fsOverride = mock;
  cache = null;
  writing = Promise.resolve();
}

export function resetRecordingsCacheForTests(): void {
  cache = null;
}

async function getFs(): Promise<RunningFileSystem> {
  if (fsOverride) return fsOverride;
  return import('expo-file-system/legacy') as Promise<RunningFileSystem>;
}

async function moveCorruptFileAside(fs: RunningFileSystem, uri: string): Promise<void> {
  const backupUri = `${uri}.corrupt-${Date.now()}.json`;
  await fs.moveAsync({ from: uri, to: backupUri });
}

export async function listRunRecordings(): Promise<RecordedRun[]> {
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
    const current = await listRunRecordings();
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

/** Saves a finished run's on-device path and splits. Never uploaded anywhere. */
export async function saveRunRecording(recording: RecordedRun): Promise<void> {
  await change((items) =>
    [recording, ...items.filter((r) => r.sessionId !== recording.sessionId && r.id !== recording.id)].sort((a, b) =>
      b.endedAt.localeCompare(a.endedAt),
    ),
  );
}

/** Adds to a saved run. Does nothing if it was deleted meanwhile. */
export async function updateRunRecording(sessionId: string, patch: Partial<RecordedRun>): Promise<void> {
  await change((items) =>
    items.some((r) => r.sessionId === sessionId)
      ? items.map((r) => (r.sessionId === sessionId ? { ...r, ...patch } : r))
      : items,
  );
}

export async function deleteRunRecording(sessionId: string): Promise<void> {
  await change((items) =>
    items.some((r) => r.sessionId === sessionId) ? items.filter((r) => r.sessionId !== sessionId) : items,
  );
}

export async function clearLocalRunningData(): Promise<void> {
  await clearActiveRunDraft();
  writing = writing.catch(() => {}).then(async () => {
    cache = [];
    try {
      const fs = await getFs();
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
