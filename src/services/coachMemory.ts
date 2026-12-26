/**
 * Smart persistent Coach memory for Otterly Fit v3.0.
 *
 * Persists long-term facts + recent conversation history in `expo-secure-store`,
 * sharded into safely-small (<1.8KB) chunks so iOS Keychain limits are never
 * hit. Falls back to localStorage (web) or an in-memory map (Node/Jest) so the
 * module never crashes outside a native runtime.
 */

import { Platform } from 'react-native';

export type CoachMemoryCategory =
  | 'preference'
  | 'allergy'
  | 'schedule'
  | 'goal'
  | 'note';

export interface CoachMemoryFact {
  id: string;
  category: CoachMemoryCategory;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface CoachToolAction {
  tool: string;
  summary: string;
  ok: boolean;
}

export interface CoachMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  toolActions?: CoachToolAction[];
  isVoice?: boolean;
}

export interface CoachMemoryState {
  facts: CoachMemoryFact[];
  rollingSummary: string;
  messages: CoachMessage[];
  /** The chat before this one, so it can still be read. */
  previous?: CoachMessage[];
  /** Messages the person has sent in this chat. */
  turns?: number;
}

export type NewCoachMessage = Partial<CoachMessage> & {
  role: 'user' | 'assistant';
  content: string;
};

export const COACH_MEMORY_KEEP_RECENT_MESSAGES = 10;
export const COACH_MEMORY_COMPACT_THRESHOLD = 14;
export const COACH_MEMORY_MAX_SUMMARY_CHARS = 800;
export const COACH_MEMORY_SHARD_SIZE = 1800;

const MANIFEST_KEY = 'caloriekaki.coach.memory.v1.manifest';
const CHUNK_PREFIX = 'caloriekaki.coach.memory.v1.chunk.';
const WEB_PREFIX = 'caloriekaki.secure.';

const VALID_CATEGORIES: readonly CoachMemoryCategory[] = [
  'preference',
  'allergy',
  'schedule',
  'goal',
  'note',
];

/* -------------------------------------------------------------------------- */
/* Storage adapter (expo-secure-store -> localStorage -> in-memory)           */
/* -------------------------------------------------------------------------- */

interface SecureStoreModule {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
}

let cachedSecureStore: SecureStoreModule | null | undefined;
const memoryFallback = new Map<string, string>();
let idCounter = 0;

async function loadSecureStore(): Promise<SecureStoreModule | null> {
  if (cachedSecureStore !== undefined) return cachedSecureStore;
  try {
    const mod = (await import('expo-secure-store')) as Partial<SecureStoreModule>;
    if (
      typeof mod.getItemAsync === 'function' &&
      typeof mod.setItemAsync === 'function' &&
      typeof mod.deleteItemAsync === 'function'
    ) {
      cachedSecureStore = mod as SecureStoreModule;
      return cachedSecureStore;
    }
  } catch {
    // Node/Jest or web without native SecureStore.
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
    // Ignore restricted localStorage access.
  }
  return null;
}

function isNativeMobile(): boolean {
  const os = (Platform as { OS?: string } | undefined)?.OS;
  return os === 'ios' || os === 'android';
}

async function readRaw(key: string): Promise<string | null> {
  const secureStore = await loadSecureStore();
  if (secureStore && isNativeMobile()) {
    // On iOS/Android, never fall back to plaintext localStorage; a locked keychain means "try later".
    return await secureStore.getItemAsync(key);
  }
  if (secureStore) {
    try {
      const value = await secureStore.getItemAsync(key);
      if (value !== null && value !== undefined) return value;
    } catch {
      // Fall through to web/memory on web and tests.
    }
  }
  const webStorage = getWebStorage();
  if (webStorage) {
    try {
      const value = webStorage.getItem(WEB_PREFIX + key);
      if (value !== null) return value;
    } catch {
      // Fall through.
    }
  }
  return memoryFallback.get(key) ?? null;
}

async function writeRaw(key: string, value: string): Promise<void> {
  const secureStore = await loadSecureStore();
  if (secureStore && isNativeMobile()) {
    await secureStore.setItemAsync(key, value);
    return;
  }
  if (secureStore) {
    try {
      await secureStore.setItemAsync(key, value);
      return;
    } catch {
      // Fall through on web and tests.
    }
  }
  const webStorage = getWebStorage();
  if (webStorage) {
    try {
      webStorage.setItem(WEB_PREFIX + key, value);
      return;
    } catch {
      // Fall through.
    }
  }
  memoryFallback.set(key, value);
}

async function deleteRaw(key: string): Promise<void> {
  const secureStore = await loadSecureStore();
  if (secureStore && isNativeMobile()) {
    await secureStore.deleteItemAsync(key);
    return;
  }
  if (secureStore) {
    try {
      await secureStore.deleteItemAsync(key);
    } catch {
      // Ignore and still clear fallbacks on web and tests.
    }
  }
  const webStorage = getWebStorage();
  if (webStorage) {
    try {
      webStorage.removeItem(WEB_PREFIX + key);
    } catch {
      // Ignore.
    }
  }
  memoryFallback.delete(key);
}

/* -------------------------------------------------------------------------- */
/* Normalisation + persistence                                                */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeCoachMemoryCategory(value: unknown): CoachMemoryCategory {
  const lowered = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (VALID_CATEGORIES as readonly string[]).includes(lowered)
    ? (lowered as CoachMemoryCategory)
    : 'note';
}

function createId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function createEmptyCoachMemory(): CoachMemoryState {
  return { facts: [], rollingSummary: '', messages: [] };
}

function normalizeFact(raw: unknown): CoachMemoryFact | null {
  if (!isRecord(raw)) return null;
  const content = typeof raw.content === 'string' ? raw.content.trim() : '';
  if (!content) return null;
  const now = new Date().toISOString();
  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now;
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createId('fact'),
    category: normalizeCoachMemoryCategory(raw.category),
    content,
    createdAt,
    updatedAt,
  };
}

function normalizeMessage(raw: unknown): CoachMessage | null {
  if (!isRecord(raw)) return null;
  const role = raw.role === 'assistant' ? 'assistant' : raw.role === 'user' ? 'user' : null;
  if (!role) return null;
  const content = typeof raw.content === 'string' ? raw.content : '';
  if (!content.trim()) return null;
  const now = new Date().toISOString();
  const toolActions = Array.isArray(raw.toolActions)
    ? raw.toolActions
        .filter(isRecord)
        .map((action) => ({
          tool: typeof action.tool === 'string' ? action.tool : 'tool',
          summary: typeof action.summary === 'string' ? action.summary : '',
          ok: action.ok === true,
        }))
    : undefined;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createId('msg'),
    role,
    content,
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : now,
    ...(toolActions && toolActions.length > 0 ? { toolActions } : {}),
    ...(raw.isVoice === true ? { isVoice: true } : {}),
  };
}

export function normalizeCoachMemoryState(raw: unknown): CoachMemoryState {
  if (!isRecord(raw)) return createEmptyCoachMemory();
  const facts = Array.isArray(raw.facts)
    ? raw.facts.map(normalizeFact).filter((fact): fact is CoachMemoryFact => Boolean(fact))
    : [];
  const readMessages = (value: unknown): CoachMessage[] =>
    Array.isArray(value)
      ? value.map(normalizeMessage).filter((message): message is CoachMessage => Boolean(message))
      : [];
  const messages = readMessages(raw.messages);
  const previous = readMessages(raw.previous).slice(-COACH_MEMORY_COMPACT_THRESHOLD);
  const rollingSummary =
    typeof raw.rollingSummary === 'string'
      ? raw.rollingSummary.slice(-COACH_MEMORY_MAX_SUMMARY_CHARS)
      : '';
  return {
    facts: facts.slice(-80),
    rollingSummary,
    messages: messages.slice(-40),
    ...(previous.length > 0 ? { previous } : {}),
    ...(typeof raw.turns === 'number' && raw.turns > 0 ? { turns: Math.floor(raw.turns) } : {}),
  };
}

function utf8ByteLength(text: string): number {
  try {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  } catch {
    // Fall through to manual estimate.
  }
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return bytes;
}

function splitIntoUtf8Shards(text: string, maxBytes: number): string[] {
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const char of text) {
    const charBytes = utf8ByteLength(char);
    if (current && currentBytes + charBytes > maxBytes) {
      chunks.push(current);
      current = '';
      currentBytes = 0;
    }
    current += char;
    currentBytes += charBytes;
  }
  if (current || chunks.length === 0) chunks.push(current);
  return chunks;
}

/**
 * Serializes all read-modify-write storage mutations through a module-level
 * promise queue so concurrent writes can never interleave shard chunks.
 */
let memoryLock: Promise<void> = Promise.resolve();

async function withMemoryLock<T>(task: () => Promise<T>): Promise<T> {
  const previous = memoryLock;
  let release!: () => void;
  memoryLock = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
  }
}

async function persistState(state: CoachMemoryState): Promise<void> {
  const serialized = JSON.stringify(state);
  const chunks = splitIntoUtf8Shards(serialized, COACH_MEMORY_SHARD_SIZE);

  let previousChunks = 0;
  const manifestRaw = await readRaw(MANIFEST_KEY);
  if (manifestRaw) {
    try {
      const manifest = JSON.parse(manifestRaw) as { chunks?: unknown };
      if (typeof manifest.chunks === 'number' && manifest.chunks > 0) {
        previousChunks = Math.floor(manifest.chunks);
      }
    } catch {
      previousChunks = 0;
    }
  }

  for (let i = 0; i < chunks.length; i += 1) {
    await writeRaw(`${CHUNK_PREFIX}${i}`, chunks[i]);
  }
  await writeRaw(
    MANIFEST_KEY,
    JSON.stringify({ v: 1, chunks: chunks.length, updatedAt: Date.now() }),
  );
  for (let i = chunks.length; i < previousChunks; i += 1) {
    await deleteRaw(`${CHUNK_PREFIX}${i}`);
  }
}

export async function loadCoachMemory(): Promise<CoachMemoryState> {
  const manifestRaw = await readRaw(MANIFEST_KEY);
  if (!manifestRaw) return createEmptyCoachMemory();
  let chunkCount = 0;
  try {
    const manifest = JSON.parse(manifestRaw) as { chunks?: unknown };
    chunkCount =
      typeof manifest.chunks === 'number' && manifest.chunks > 0
        ? Math.floor(manifest.chunks)
        : 0;
  } catch {
    return createEmptyCoachMemory();
  }
  if (chunkCount === 0) return createEmptyCoachMemory();
  const chunks: string[] = [];
  for (let i = 0; i < chunkCount; i += 1) {
    const chunk = await readRaw(`${CHUNK_PREFIX}${i}`);
    if (chunk === null) return createEmptyCoachMemory();
    chunks.push(chunk);
  }
  try {
    const parsed: unknown = JSON.parse(chunks.join(''));
    return normalizeCoachMemoryState(parsed);
  } catch {
    return createEmptyCoachMemory();
  }
}

export async function saveCoachMemoryState(state: CoachMemoryState): Promise<CoachMemoryState> {
  return withMemoryLock(async () => {
    const normalized = normalizeCoachMemoryState(state);
    await persistState(normalized);
    return normalized;
  });
}

/* -------------------------------------------------------------------------- */
/* Smart memory management                                                    */
/* -------------------------------------------------------------------------- */

export async function saveCoachFact(
  category: string,
  content: string,
): Promise<CoachMemoryFact> {
  return withMemoryLock(async () => {
    const state = await loadCoachMemory();
    const normalizedCategory = normalizeCoachMemoryCategory(category);
    const trimmed = (content ?? '').trim().slice(0, 500);
    const now = new Date().toISOString();
    const comparable = trimmed.toLowerCase().replace(/\s+/g, ' ');

    const existing = trimmed
      ? state.facts.find(
          (fact) =>
            fact.category === normalizedCategory &&
            fact.content.toLowerCase().replace(/\s+/g, ' ') === comparable,
        )
      : undefined;

    let fact: CoachMemoryFact;
    if (existing) {
      fact = { ...existing, updatedAt: now };
      state.facts = state.facts.map((entry) => (entry.id === existing.id ? fact : entry));
    } else {
      fact = {
        id: createId('fact'),
        category: normalizedCategory,
        content: trimmed,
        createdAt: now,
        updatedAt: now,
      };
      state.facts = [...state.facts, fact];
    }
    state.facts = state.facts.slice(-80);
    await persistState(state);
    return fact;
  });
}

export async function deleteCoachFact(id: string): Promise<boolean> {
  return withMemoryLock(async () => {
    const needle = (id ?? '').trim();
    if (!needle) return false;
    const state = await loadCoachMemory();
    const nextFacts = state.facts.filter((fact) => fact.id !== needle);
    if (nextFacts.length === state.facts.length) return false;
    await persistState({ ...state, facts: nextFacts });
    return true;
  });
}

export async function appendCoachMessages(
  messages: NewCoachMessage[],
): Promise<CoachMemoryState> {
  return withMemoryLock(async () => {
    const state = await loadCoachMemory();
    const now = new Date().toISOString();
    const incoming = (Array.isArray(messages) ? messages : [])
      .map((message) =>
        normalizeMessage({
          ...message,
          createdAt: message.createdAt ?? now,
        }),
      )
      .filter((message): message is CoachMessage => Boolean(message));
    if (incoming.length === 0) return state;
    const next = compactConversationIfNeeded({
      ...state,
      messages: [...state.messages, ...incoming],
    });
    await persistState(next);
    return next;
  });
}

export const COACH_CHAT_IDLE_MS = 6 * 60 * 60 * 1000;
export const COACH_CHAT_MAX_TURNS = 20;

/** Why the next message should start a new chat, or null to carry on. */
export function newChatReason(state: CoachMemoryState, now = Date.now()): 'idle' | 'long' | null {
  const last = state.messages[state.messages.length - 1];
  if (!last) return null;
  if (now - Date.parse(last.createdAt) >= COACH_CHAT_IDLE_MS) return 'idle';
  return (state.turns ?? 0) >= COACH_CHAT_MAX_TURNS ? 'long' : null;
}

/** Starts a new chat. Saved facts stay, and the old chat can still be read. */
export async function startNewChat(options: { keepContext?: boolean } = {}): Promise<CoachMemoryState> {
  return withMemoryLock(async () => {
    const state = await loadCoachMemory();
    if (state.messages.length === 0) return state;
    // A chat cut off for length may still be mid-topic, so its gist carries over.
    const recent = state.messages.slice(-4).map((m) => `${m.role === 'user' ? 'User' : 'Coach'}: ${m.content.replace(/\s+/g, ' ').slice(0, 180)}`);
    const next: CoachMemoryState = {
      facts: state.facts,
      rollingSummary: options.keepContext ? recent.join('\n').slice(-COACH_MEMORY_MAX_SUMMARY_CHARS) : '',
      messages: [],
      previous: state.messages,
    };
    await persistState(normalizeCoachMemoryState(next));
    return normalizeCoachMemoryState(next);
  });
}

/** Clears conversation history/summary while preserving long-term facts. */
export async function clearCoachHistory(): Promise<CoachMemoryState> {
  return withMemoryLock(async () => {
    const state = await loadCoachMemory();
    const next: CoachMemoryState = {
      facts: state.facts,
      rollingSummary: '',
      messages: [],
    };
    await persistState(next);
    return next;
  });
}

/** Clears facts, summary and history (used by Settings reset / tests). */
export async function clearAllCoachMemory(): Promise<CoachMemoryState> {
  return withMemoryLock(async () => {
    const empty = createEmptyCoachMemory();
    await deleteRaw(MANIFEST_KEY);
    for (let i = 0; i < 64; i += 1) {
      await deleteRaw(`${CHUNK_PREFIX}${i}`);
    }
    memoryFallback.clear();
    await persistState(empty);
    return empty;
  });
}

/**
 * Keeps the most recent 10 messages verbatim. Once history exceeds 14
 * messages, older turns are folded into `rollingSummary` (capped at 800
 * chars) so prompts stay token-efficient.
 */
export function compactConversationIfNeeded(
  state: CoachMemoryState,
): CoachMemoryState {
  const messages = Array.isArray(state.messages) ? state.messages : [];
  if (messages.length <= COACH_MEMORY_COMPACT_THRESHOLD) {
    return state;
  }
  const recent = messages.slice(-COACH_MEMORY_KEEP_RECENT_MESSAGES);
  const older = messages.slice(0, messages.length - COACH_MEMORY_KEEP_RECENT_MESSAGES);
  const lines: string[] = [];
  const existingSummary = (state.rollingSummary ?? '').trim();
  if (existingSummary) lines.push(existingSummary);

  for (const message of older) {
    const snippet = (message.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 180);
    if (!snippet) continue;
    lines.push(`${message.role === 'user' ? 'User' : 'Coach'}: ${snippet}`);
  }

  let rollingSummary = lines.join('\n').trim();
  if (rollingSummary.length > COACH_MEMORY_MAX_SUMMARY_CHARS) {
    rollingSummary =
      '…' +
      rollingSummary.slice(
        rollingSummary.length - (COACH_MEMORY_MAX_SUMMARY_CHARS - 1),
      );
  }

  return {
    ...state,
    rollingSummary,
    messages: recent,
  };
}

/**
 * Formats saved facts + rolling summary into a compact system-context block
 * that can be appended to the Coach prompt.
 */
export function buildCoachMemoryPrompt(state: CoachMemoryState): string {
  const lines: string[] = [];
  const facts = Array.isArray(state.facts) ? state.facts : [];
  if (facts.length > 0) {
    lines.push(
      '## User memory — Remembered user facts (honour allergies strictly; personalise to preferences, goals and schedule)',
    );
    for (const fact of facts.slice(-40)) {
      lines.push(`- [${fact.category}] ${fact.content}`);
    }
  }
  const summary = (state.rollingSummary ?? '').trim();
  if (summary) {
    lines.push('', '## Earlier conversation summary');
    lines.push(summary);
  }
  return lines.join('\n').trim();
}
