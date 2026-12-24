import type { RunTrackerState } from '../engine/runTracker';
import type { RawGpsPoint } from '../types';
import type { RunningFileSystem } from './runRecordings';

/** Unfinished live run draft kept strictly on the phone for crash/kill recovery. */
export interface ActiveRunDraft {
  state: RunTrackerState;
  pendingSamples: RawGpsPoint[];
  savedAtMs: number;
}

const DRAFT_FILE = 'running-active-draft.json';
const BG_FOREGROUND_THROTTLE_MS = 5_000;
let fsOverride: RunningFileSystem | null = null;
let appStateOverride: (() => string) | null = null;
let nowOverride: (() => number) | null = null;
let memoryDraft: ActiveRunDraft | null | undefined;
let writing: Promise<void> = Promise.resolve();
let bufferedBgSamples: RawGpsPoint[] = [];
let lastBgWriteMs = 0;
let bgThrottleTimer: ReturnType<typeof setTimeout> | null = null;

function clearBgThrottle(): void {
  if (bgThrottleTimer !== null) {
    clearTimeout(bgThrottleTimer);
    bgThrottleTimer = null;
  }
  bufferedBgSamples = [];
}

function getNowMs(): number {
  return nowOverride ? nowOverride() : Date.now();
}

function getCurrentAppState(): string {
  if (appStateOverride) return appStateOverride();
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const RN = require('react-native') as { AppState?: { currentState?: string } };
    return RN.AppState?.currentState ?? 'background';
  } catch {
    return 'background';
  }
}

/** Test hook to verify missing vs corrupt vs move-aside file handling deterministically. */
export function setDraftFsForTests(mock: RunningFileSystem | null): void {
  fsOverride = mock;
  memoryDraft = undefined;
  writing = Promise.resolve();
  clearBgThrottle();
  lastBgWriteMs = 0;
}

/** Test hook to verify foreground throttling vs immediate background writes deterministically. */
export function setBackgroundThrottleHooksForTests(
  hooks: { getAppState?: (() => string) | null; nowFn?: (() => number) | null } | null,
): void {
  appStateOverride = hooks?.getAppState ?? null;
  nowOverride = hooks?.nowFn ?? null;
  clearBgThrottle();
  lastBgWriteMs = 0;
}

export function resetDraftCacheForTests(): void {
  memoryDraft = undefined;
}

async function getFs(): Promise<RunningFileSystem> {
  if (fsOverride) return fsOverride;
  return import('expo-file-system/legacy') as Promise<RunningFileSystem>;
}

async function moveCorruptDraftAside(fs: RunningFileSystem, uri: string): Promise<void> {
  const backupUri = `${uri}.corrupt-${Date.now()}.json`;
  await fs.moveAsync({ from: uri, to: backupUri });
}

export async function loadActiveRunDraft(): Promise<ActiveRunDraft | null> {
  if (memoryDraft !== undefined) return memoryDraft;
  const fs = await getFs();
  if (!fs.documentDirectory) {
    memoryDraft = null;
    return null;
  }
  const uri = `${fs.documentDirectory}${DRAFT_FILE}`;
  const info = await fs.getInfoAsync(uri);
  if (!info.exists) {
    memoryDraft = null;
    return null;
  }

  try {
    const raw = await fs.readAsStringAsync(uri);
    const parsed = JSON.parse(raw) as ActiveRunDraft;
    if (parsed && parsed.state && typeof parsed.state.id === 'string') {
      memoryDraft = {
        state: parsed.state,
        pendingSamples: Array.isArray(parsed.pendingSamples) ? parsed.pendingSamples : [],
        savedAtMs: parsed.savedAtMs || Date.now(),
      };
      return memoryDraft;
    }
  } catch {
    // Existing draft file is unreadable or corrupt; fall through to quarantine it.
  }

  // Quarantine the corrupt draft before any subsequent write replaces the path.
  await moveCorruptDraftAside(fs, uri);
  memoryDraft = null;
  return null;
}

export async function saveActiveRunDraft(draft: ActiveRunDraft): Promise<void> {
  if (draft.pendingSamples.length === 0) {
    // Live state flush supersedes any buffered foreground background-task samples.
    clearBgThrottle();
  }
  const nextDraft = draft;
  // One failed write must not block every later one.
  writing = writing.catch(() => {}).then(async () => {
    const fs = await getFs();
    if (!fs.documentDirectory) {
      memoryDraft = nextDraft;
      return;
    }
    const uri = `${fs.documentDirectory}${DRAFT_FILE}`;
    // If cache wasn't hydrated yet and a corrupt draft sits on disk, quarantine it first.
    if (memoryDraft === undefined) {
      const info = await fs.getInfoAsync(uri);
      if (info.exists) {
        try {
          const raw = await fs.readAsStringAsync(uri);
          const parsed = JSON.parse(raw) as ActiveRunDraft;
          if (!parsed?.state || typeof parsed.state.id !== 'string') {
            await moveCorruptDraftAside(fs, uri);
          }
        } catch {
          await moveCorruptDraftAside(fs, uri);
        }
      }
    }
    memoryDraft = nextDraft;
    await fs.writeAsStringAsync(uri, JSON.stringify(memoryDraft));
  });
  await writing;
}

async function flushBufferedBgSamplesNow(): Promise<void> {
  if (bgThrottleTimer !== null) {
    clearTimeout(bgThrottleTimer);
    bgThrottleTimer = null;
  }
  if (bufferedBgSamples.length === 0) return;
  const batch = bufferedBgSamples;
  bufferedBgSamples = [];
  lastBgWriteMs = getNowMs();
  const current = await loadActiveRunDraft();
  if (!current) return;
  const next: ActiveRunDraft = {
    ...current,
    pendingSamples: [...current.pendingSamples, ...batch].slice(-2000),
    savedAtMs: lastBgWriteMs,
  };
  await saveActiveRunDraft(next);
}

/**
 * Called from the background location task. Writes immediately on every callback
 * while backgrounded/locked, and throttles to ~5 s while the app is foregrounded
 * so live runs do not rewrite the full draft JSON twice per fix.
 */
export async function appendBackgroundSamples(samples: readonly RawGpsPoint[]): Promise<void> {
  if (samples.length === 0) return;
  bufferedBgSamples.push(...samples);

  if (getCurrentAppState() !== 'active') {
    await flushBufferedBgSamplesNow();
    return;
  }

  const now = getNowMs();
  if (lastBgWriteMs === 0 || now - lastBgWriteMs >= BG_FOREGROUND_THROTTLE_MS) {
    await flushBufferedBgSamplesNow();
    return;
  }

  if (bgThrottleTimer === null) {
    const delay = Math.max(0, BG_FOREGROUND_THROTTLE_MS - (now - lastBgWriteMs));
    bgThrottleTimer = setTimeout(() => {
      bgThrottleTimer = null;
      void flushBufferedBgSamplesNow();
    }, delay);
  }
}

export async function clearActiveRunDraft(): Promise<void> {
  clearBgThrottle();
  lastBgWriteMs = 0;
  memoryDraft = null;
  writing = writing.catch(() => {}).then(async () => {
    try {
      const fs = await getFs();
      if (!fs.documentDirectory) return;
      await fs.deleteAsync(`${fs.documentDirectory}${DRAFT_FILE}`, { idempotent: true });
    } catch {
      // Already gone.
    }
  });
  await writing;
}

export interface DraftWriteScheduler {
  schedule: (draft: ActiveRunDraft) => void;
  flush: (draft?: ActiveRunDraft) => Promise<void>;
  cancel: () => void;
}

/**
 * Throttles frequent GPS draft writes (default every 5 s) so a 2-hour run does
 * not rewrite the entire JSON file on every single sample. Call `flush()` on
 * pause, backgrounding and finish.
 */
export function createDraftWriteScheduler(options?: {
  intervalMs?: number;
  saveFn?: (draft: ActiveRunDraft) => Promise<void>;
  nowFn?: () => number;
}): DraftWriteScheduler {
  const intervalMs = options?.intervalMs ?? 5_000;
  const saveFn = options?.saveFn ?? saveActiveRunDraft;
  const nowFn = options?.nowFn ?? Date.now;

  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastWriteMs = 0;
  let pending: ActiveRunDraft | null = null;
  let inflight: Promise<void> = Promise.resolve();

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const writeNow = (draft: ActiveRunDraft): Promise<void> => {
    lastWriteMs = nowFn();
    pending = null;
    inflight = inflight
      .then(() => saveFn(draft))
      .catch(() => {
        // Callers needing durability await flush(); background throttle keeps latest in memory.
      });
    return inflight;
  };

  return {
    schedule(draft: ActiveRunDraft) {
      const now = nowFn();
      const elapsed = now - lastWriteMs;
      if (lastWriteMs === 0 || elapsed >= intervalMs) {
        clearTimer();
        void writeNow(draft);
        return;
      }
      pending = draft;
      if (timer === null) {
        const delay = Math.max(0, intervalMs - elapsed);
        timer = setTimeout(() => {
          timer = null;
          if (pending) {
            void writeNow(pending);
          }
        }, delay);
      }
    },

    async flush(draft?: ActiveRunDraft) {
      clearTimer();
      const target = draft ?? pending;
      if (!target) {
        await inflight;
        return;
      }
      lastWriteMs = nowFn();
      pending = null;
      const op = inflight.then(() => saveFn(target));
      inflight = op.catch(() => {});
      await op;
    },

    cancel() {
      clearTimer();
      pending = null;
    },
  };
}
