/**
 * Privacy-safe AI diagnostic trace for Otterly Fit.
 *
 * Keeps the last 25 in-memory trace entries and best-effort persists the last
 * 12 entries (capped under 1.8KB) to `expo-secure-store` under
 * `ck_ai_trace_v1`. Falls back to localStorage (web) or an in-memory map
 * (Node/Jest) so it never crashes outside a native runtime.
 *
 * NEVER records API keys, base64 images or user PII: token-like strings are
 * redacted defensively before anything is stored or returned.
 */

export type AiTraceOperation = 'meal_scan' | 'coach_chat' | 'onboarding_plan';
export type AiTraceStatus = 'ok' | 'fallback' | 'error';

export interface AiTraceEntry {
  id: string;
  timestampIso: string;
  operation: AiTraceOperation;
  provider: string;
  model: string;
  status: AiTraceStatus;
  httpStatus?: number;
  durationMs: number;
  roundTrips: number;
  imageCount: number;
  errorCode?: string;
  errorMessage?: string;
  note?: string;
}

export interface AiTraceEntryInput extends Omit<AiTraceEntry, 'id' | 'timestampIso'> {
  id?: string;
  timestampIso?: string;
}

const TRACE_STORAGE_KEY = 'ck_ai_trace_v1';
const MAX_MEMORY_ENTRIES = 25;
const MAX_PERSISTED_ENTRIES = 12;
const MAX_PERSISTED_CHARS = 1800;
const MAX_MESSAGE_CHARS = 240;
const MAX_NOTE_CHARS = 120;

interface TraceSecureStoreModule {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
}

let cachedSecureStore: TraceSecureStoreModule | null | undefined;
const memoryStore = new Map<string, string>();

async function loadSecureStore(): Promise<TraceSecureStoreModule | null> {
  if (cachedSecureStore !== undefined) return cachedSecureStore;
  try {
    const mod = (await import('expo-secure-store')) as Partial<TraceSecureStoreModule>;
    if (
      typeof mod.getItemAsync === 'function' &&
      typeof mod.setItemAsync === 'function' &&
      typeof mod.deleteItemAsync === 'function'
    ) {
      cachedSecureStore = mod as TraceSecureStoreModule;
      return cachedSecureStore;
    }
  } catch {
    // Not running in an Expo native runtime (e.g. Jest Node environment).
  }
  cachedSecureStore = null;
  return null;
}

function getWebStorage(): Storage | null {
  try {
    const candidate = (globalThis as { localStorage?: Storage }).localStorage;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      return candidate;
    }
  } catch {
    // Access can throw in restricted webviews.
  }
  return null;
}

async function readStoredTraces(): Promise<string | null> {
  const secureStore = await loadSecureStore();
  if (secureStore) {
    try {
      return await secureStore.getItemAsync(TRACE_STORAGE_KEY);
    } catch {
      // Fall through to web / memory fallback.
    }
  }
  const webStorage = getWebStorage();
  if (webStorage) {
    try {
      return webStorage.getItem(TRACE_STORAGE_KEY);
    } catch {
      // Fall through to memory.
    }
  }
  return memoryStore.get(TRACE_STORAGE_KEY) ?? null;
}

async function writeStoredTraces(value: string): Promise<void> {
  const secureStore = await loadSecureStore();
  if (secureStore) {
    try {
      await secureStore.setItemAsync(TRACE_STORAGE_KEY, value);
      return;
    } catch {
      // Fall through to web / memory fallback.
    }
  }
  const webStorage = getWebStorage();
  if (webStorage) {
    try {
      webStorage.setItem(TRACE_STORAGE_KEY, value);
      return;
    } catch {
      // Fall through to memory.
    }
  }
  memoryStore.set(TRACE_STORAGE_KEY, value);
}

async function deleteStoredTraces(): Promise<void> {
  const secureStore = await loadSecureStore();
  if (secureStore) {
    try {
      await secureStore.deleteItemAsync(TRACE_STORAGE_KEY);
    } catch {
      // Still clear fallbacks.
    }
  }
  const webStorage = getWebStorage();
  if (webStorage) {
    try {
      webStorage.removeItem(TRACE_STORAGE_KEY);
    } catch {
      // Ignore.
    }
  }
  memoryStore.delete(TRACE_STORAGE_KEY);
}

/* -------------------------------------------------------------------------- */
/* Redaction + sanitisation                                                   */
/* -------------------------------------------------------------------------- */

/** Redacts API-key-like tokens, base64 image blobs and email addresses. */
export function redactSensitiveText(input: string): string {
  return input
    .replace(/\bAIza[0-9A-Za-z_-]{8,}\b/g, '[redacted-key]')
    .replace(/\bsk-[A-Za-z0-9_-]{4,}\b/g, '[redacted-key]')
    .replace(/\bck_live_[A-Za-z0-9_-]+\b/g, '[redacted-key]')
    .replace(/[A-Za-z0-9+/]{120,}={0,2}/g, '[redacted-image]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]');
}

function sanitizeText(value: unknown, maxChars: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return redactSensitiveText(trimmed).slice(0, maxChars);
}

function sanitizeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function sanitizeOptionalStatus(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.round(value);
}

function normalizeStoredEntry(raw: unknown): AiTraceEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const operation = record.operation;
  const status = record.status;
  if (
    operation !== 'meal_scan' &&
    operation !== 'coach_chat' &&
    operation !== 'onboarding_plan'
  ) {
    return null;
  }
  if (status !== 'ok' && status !== 'fallback' && status !== 'error') return null;
  if (typeof record.id !== 'string' || typeof record.timestampIso !== 'string') return null;
  const entry: AiTraceEntry = {
    id: redactSensitiveText(record.id).slice(0, 80),
    timestampIso: record.timestampIso,
    operation,
    provider: sanitizeText(record.provider, 60) ?? 'unknown',
    model: sanitizeText(record.model, 80) ?? 'unknown',
    status,
    ...(sanitizeOptionalStatus(record.httpStatus) !== undefined
      ? { httpStatus: sanitizeOptionalStatus(record.httpStatus) }
      : {}),
    durationMs: sanitizeCount(record.durationMs),
    roundTrips: sanitizeCount(record.roundTrips),
    imageCount: sanitizeCount(record.imageCount),
  };
  const errorCode = sanitizeText(record.errorCode, 80);
  const errorMessage = sanitizeText(record.errorMessage, MAX_MESSAGE_CHARS);
  const note = sanitizeText(record.note, MAX_NOTE_CHARS);
  if (errorCode) entry.errorCode = errorCode;
  if (errorMessage) entry.errorMessage = errorMessage;
  if (note) entry.note = note;
  return entry;
}

/* -------------------------------------------------------------------------- */
/* In-memory ring buffer + best-effort persistence                            */
/* -------------------------------------------------------------------------- */

const entries: AiTraceEntry[] = [];
let idCounter = 0;
let hydrated = false;
let hydrationGeneration = 0;
let persistQueue: Promise<void> = Promise.resolve();
let hydrationPromise: Promise<void> = Promise.resolve();

async function hydrateFromStorage(): Promise<void> {
  const generation = hydrationGeneration;
  try {
    const raw = await readStoredTraces();
    if (!raw || generation !== hydrationGeneration) return;
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [];
    const stored = list
      .map(normalizeStoredEntry)
      .filter((entry): entry is AiTraceEntry => entry !== null);
    if (generation !== hydrationGeneration) return;
    if (stored.length > 0) {
      const byId = new Map<string, AiTraceEntry>();
      for (const entry of stored) byId.set(entry.id, entry);
      for (const entry of entries) byId.set(entry.id, entry);
      const merged = Array.from(byId.values())
        .sort((a, b) => a.timestampIso.localeCompare(b.timestampIso))
        .slice(-MAX_MEMORY_ENTRIES);
      entries.length = 0;
      entries.push(...merged);
    }
  } catch {
    // Corrupt payload: ignore and start fresh.
  } finally {
    if (generation === hydrationGeneration) hydrated = true;
  }
}

hydrationPromise = hydrateFromStorage();

function serializableEntries(): string {
  const list = entries.slice(-MAX_PERSISTED_ENTRIES).map((entry) => ({ ...entry }));
  let json = JSON.stringify(list);
  while (list.length > 1 && json.length > MAX_PERSISTED_CHARS) {
    list.shift();
    json = JSON.stringify(list);
  }
  return json;
}

function schedulePersist(): void {
  persistQueue = persistQueue
    .then(async () => {
      if (!hydrated) {
        try {
          await hydrationPromise;
        } catch {
          // Ignore hydration failures.
        }
      }
      await writeStoredTraces(serializableEntries());
    })
    .catch(() => {
      // Persistence is strictly best-effort.
    });
}

/** Records one diagnostic trace entry and returns the sanitised copy. */
export function recordAiTrace(input: AiTraceEntryInput): AiTraceEntry {
  idCounter += 1;
  const entry: AiTraceEntry = {
    id:
      typeof input.id === 'string' && input.id.trim()
        ? redactSensitiveText(input.id.trim()).slice(0, 80)
        : `trace_${Date.now().toString(36)}_${idCounter.toString(36)}`,
    timestampIso:
      typeof input.timestampIso === 'string' && input.timestampIso.trim()
        ? input.timestampIso.trim()
        : new Date().toISOString(),
    operation: input.operation,
    provider: sanitizeText(input.provider, 60) ?? 'unknown',
    model: sanitizeText(input.model, 80) ?? 'unknown',
    status: input.status,
    ...(sanitizeOptionalStatus(input.httpStatus) !== undefined
      ? { httpStatus: sanitizeOptionalStatus(input.httpStatus) }
      : {}),
    durationMs: sanitizeCount(input.durationMs),
    roundTrips: sanitizeCount(input.roundTrips),
    imageCount: sanitizeCount(input.imageCount),
  };

  const errorCode = sanitizeText(input.errorCode, 80);
  const errorMessage = sanitizeText(input.errorMessage, MAX_MESSAGE_CHARS);
  const note = sanitizeText(input.note, MAX_NOTE_CHARS);
  if (errorCode) entry.errorCode = errorCode;
  if (errorMessage) entry.errorMessage = errorMessage;
  if (note) entry.note = note;

  entries.push(entry);
  if (entries.length > MAX_MEMORY_ENTRIES) {
    entries.splice(0, entries.length - MAX_MEMORY_ENTRIES);
  }
  schedulePersist();
  return { ...entry };
}

/** Returns the recorded traces, most recent first. */
export function getAiTraces(): AiTraceEntry[] {
  return entries
    .slice()
    .reverse()
    .map((entry) => ({ ...entry }));
}

/** Clears in-memory traces and best-effort removes the persisted copy. */
export function clearAiTraces(): void {
  entries.length = 0;
  hydrationGeneration += 1;
  hydrated = true;
  persistQueue = persistQueue
    .then(() => deleteStoredTraces())
    .catch(() => {
      // Persistence is strictly best-effort.
    });
}

/** Formats recent traces into a copy-ready plain-text diagnostic report. */
export function formatAiTracesForCopy(): string {
  const list = getAiTraces();
  if (list.length === 0) return 'No AI diagnostic traces recorded.';
  return list
    .map((entry) => {
      const parts: string[] = [
        entry.timestampIso,
        entry.operation,
        `${entry.provider}/${entry.model}`,
        entry.status,
        `${entry.durationMs}ms`,
        `${entry.roundTrips} rt`,
        `${entry.imageCount} img`,
      ];
      if (entry.httpStatus !== undefined) parts.push(`HTTP ${entry.httpStatus}`);
      if (entry.errorCode) parts.push(`code=${entry.errorCode}`);
      if (entry.errorMessage) parts.push(`error=${entry.errorMessage}`);
      if (entry.note) parts.push(`note=${entry.note}`);
      return parts.join(' | ');
    })
    .join('\n');
}
