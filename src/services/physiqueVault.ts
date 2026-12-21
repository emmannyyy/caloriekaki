/**
 * Physique Progress Vault — strictly on-device.
 *
 * Security contract:
 *  - Photos and check-in metadata NEVER leave the device. Nothing here talks to
 *    Convex, Supabase, or any AI provider, and nothing here is part of
 *    `exportAllData()` / `ExportBundle`.
 *  - Access is gated by `authenticateVault()` (Face ID / Touch ID / passcode).
 *  - Photos live in the app-private `${documentDirectory}physique_vault/` folder
 *    under random UUID filenames (no dates or angles leak through file names).
 *  - The entry index lives in `expo-secure-store` (Keychain) with
 *    `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, so it is not synced or restored onto
 *    another device.
 *
 * In Node/Jest (no native modules) every dependency degrades to an in-memory
 * fallback so the module never crashes on import.
 */

import type { PhysiqueAngle, PhysiqueEntry } from '../types';

/* -------------------------------------------------------------------------- */
/* Constants + public types                                                   */
/* -------------------------------------------------------------------------- */

export const PHYSIQUE_VAULT_DIR_NAME = 'physique_vault';
export const PHYSIQUE_VAULT_INDEX_KEY = 'ck_physique_vault_entries_v1';
export const PHYSIQUE_ANGLES: readonly PhysiqueAngle[] = ['front', 'side', 'back'] as const;

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;
/** iOS Keychain values above ~2 KB are flagged by expo-secure-store, so shard. */
const MAX_CHUNK_CHARS = 1500;

export interface VaultAuthResult {
  authenticated: boolean;
  method: 'biometric' | 'passcode' | 'unavailable';
  error?: string;
}

export interface AddPhysiqueEntryInput {
  /** Camera / picker URI. It is copied into the vault, then deleted. */
  sourceUri: string;
  angle: PhysiqueAngle;
  weightKg?: number;
  waistCm?: number;
  note?: string;
  /** Defaults to now. */
  takenAt?: Date | string;
}

export interface PhysiqueMonthSummary {
  monthKey: string; // YYYY-MM
  count: number;
  angles: PhysiqueAngle[];
}

export interface BeforeAfterPair {
  angle: PhysiqueAngle;
  monthA: string;
  monthB: string;
  /** Latest entry for `angle` in `monthA` (null when none). */
  before: PhysiqueEntry | null;
  /** Latest entry for `angle` in `monthB` (null when none). */
  after: PhysiqueEntry | null;
  /** after − before, only when both entries recorded the value. */
  weightDeltaKg?: number;
  waistDeltaCm?: number;
}

export class PhysiqueLeakError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PhysiqueLeakError';
    Object.setPrototypeOf(this, PhysiqueLeakError.prototype);
  }
}

/* -------------------------------------------------------------------------- */
/* Lazy native module access (with Node/Jest fallbacks)                       */
/* -------------------------------------------------------------------------- */

type SecureStoreLike = {
  getItemAsync: (key: string, options?: Record<string, unknown>) => Promise<string | null>;
  setItemAsync: (key: string, value: string, options?: Record<string, unknown>) => Promise<void>;
  deleteItemAsync: (key: string, options?: Record<string, unknown>) => Promise<void>;
  WHEN_UNLOCKED_THIS_DEVICE_ONLY?: unknown;
};

type FileSystemLike = {
  documentDirectory: string | null;
  getInfoAsync: (uri: string) => Promise<{ exists: boolean }>;
  makeDirectoryAsync: (uri: string, options?: { intermediates?: boolean }) => Promise<void>;
  copyAsync: (options: { from: string; to: string }) => Promise<void>;
  deleteAsync: (uri: string, options?: { idempotent?: boolean }) => Promise<void>;
};

type LocalAuthLike = {
  hasHardwareAsync: () => Promise<boolean>;
  isEnrolledAsync: () => Promise<boolean>;
  authenticateAsync: (options?: Record<string, unknown>) => Promise<{
    success: boolean;
    error?: string;
    warning?: string;
  }>;
  supportedAuthenticationTypesAsync?: () => Promise<number[]>;
};

/** Pass a module through only if it exposes every listed function. */
function hasFunctions<T>(mod: unknown, names: string[]): mod is T {
  if (!mod || (typeof mod !== 'object' && typeof mod !== 'function')) return false;
  return names.every((n) => typeof (mod as Record<string, unknown>)[n] === 'function');
}

async function loadSecureStore(): Promise<SecureStoreLike | null> {
  try {
    const mod: unknown = await import('expo-secure-store');
    if (hasFunctions<SecureStoreLike>(mod, ['getItemAsync', 'setItemAsync', 'deleteItemAsync'])) {
      return mod;
    }
  } catch {
    // Not in an Expo native runtime.
  }
  return null;
}

async function loadFileSystem(): Promise<FileSystemLike | null> {
  try {
    const mod: unknown = await import('expo-file-system/legacy');
    if (
      hasFunctions<FileSystemLike>(mod, [
        'getInfoAsync',
        'makeDirectoryAsync',
        'copyAsync',
        'deleteAsync',
      ]) &&
      typeof (mod as FileSystemLike).documentDirectory === 'string'
    ) {
      return mod;
    }
  } catch {
    // Not in an Expo native runtime.
  }
  return null;
}

async function loadLocalAuth(): Promise<LocalAuthLike | null> {
  try {
    const mod: unknown = await import('expo-local-authentication');
    if (
      hasFunctions<LocalAuthLike>(mod, ['hasHardwareAsync', 'isEnrolledAsync', 'authenticateAsync'])
    ) {
      return mod;
    }
  } catch {
    // Not in an Expo native runtime.
  }
  return null;
}

/* ----------------------------- Node fallbacks ------------------------------ */

const memorySecure = new Map<string, string>();
/** Fake vault "disk" used only when expo-file-system is unavailable. */
const memoryFiles = new Set<string>();
const MEMORY_DOC_DIR = 'memory://documents/';

async function secureGet(key: string): Promise<string | null> {
  const store = await loadSecureStore();
  if (store) {
    try {
      return await store.getItemAsync(key, secureOptions(store));
    } catch {
      // Fall through to memory.
    }
  }
  return memorySecure.get(key) ?? null;
}

async function secureSet(key: string, value: string): Promise<void> {
  const store = await loadSecureStore();
  if (store) {
    try {
      await store.setItemAsync(key, value, secureOptions(store));
      return;
    } catch {
      // Fall through to memory.
    }
  }
  memorySecure.set(key, value);
}

async function secureDelete(key: string): Promise<void> {
  const store = await loadSecureStore();
  if (store) {
    try {
      await store.deleteItemAsync(key, secureOptions(store));
    } catch {
      // Ignore; still clear the fallback below.
    }
  }
  memorySecure.delete(key);
}

function secureOptions(store: SecureStoreLike): Record<string, unknown> {
  return store.WHEN_UNLOCKED_THIS_DEVICE_ONLY !== undefined
    ? { keychainAccessible: store.WHEN_UNLOCKED_THIS_DEVICE_ONLY }
    : {};
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function randomUuid(): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoObj?.randomUUID) return cryptoObj.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function toDate(value: Date | string | undefined): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function sgtDateKey(date: Date): string {
  return new Date(date.getTime() + SGT_OFFSET_MS).toISOString().slice(0, 10);
}

function fileExtension(uri: string): string {
  const clean = uri.split('?')[0].split('#')[0];
  const match = /\.([A-Za-z0-9]{2,5})$/.exec(clean);
  const ext = match ? match[1].toLowerCase() : 'jpg';
  return ext === 'jpeg' ? 'jpg' : ext;
}

function isAngle(value: unknown): value is PhysiqueAngle {
  return value === 'front' || value === 'side' || value === 'back';
}

function sanitizeNumber(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value * 10) / 10
    : undefined;
}

async function getVaultDirUri(): Promise<string> {
  const fs = await loadFileSystem();
  const base = fs?.documentDirectory ?? MEMORY_DOC_DIR;
  return `${base.replace(/\/+$/, '')}/${PHYSIQUE_VAULT_DIR_NAME}/`;
}

async function ensureVaultDir(): Promise<string> {
  const dir = await getVaultDirUri();
  const fs = await loadFileSystem();
  if (fs) {
    const info = await fs.getInfoAsync(dir);
    if (!info.exists) {
      await fs.makeDirectoryAsync(dir, { intermediates: true });
    }
  }
  return dir;
}

async function deleteFile(uri: string): Promise<void> {
  const fs = await loadFileSystem();
  if (fs) {
    try {
      await fs.deleteAsync(uri, { idempotent: true });
    } catch {
      // Best effort; the file may already be gone.
    }
  }
  memoryFiles.delete(uri);
}

/* -------------------------------------------------------------------------- */
/* Entry index persistence (sharded across Keychain items if it gets large)   */
/* -------------------------------------------------------------------------- */

function chunkKey(i: number): string {
  return `${PHYSIQUE_VAULT_INDEX_KEY}.part${i}`;
}

async function readIndex(): Promise<PhysiqueEntry[]> {
  const head = await secureGet(PHYSIQUE_VAULT_INDEX_KEY);
  if (!head) return [];
  let json = head;
  const shard = /^#chunks:(\d+)$/.exec(head);
  if (shard) {
    const parts = await Promise.all(
      Array.from({ length: Number(shard[1]) }, (_, i) => secureGet(chunkKey(i))),
    );
    if (parts.some((p) => p === null)) return [];
    json = parts.join('');
  }
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is PhysiqueEntry =>
        !!e &&
        typeof e === 'object' &&
        typeof (e as PhysiqueEntry).id === 'string' &&
        typeof (e as PhysiqueEntry).localFilePath === 'string' &&
        typeof (e as PhysiqueEntry).monthKey === 'string' &&
        isAngle((e as PhysiqueEntry).angle),
    );
  } catch {
    return [];
  }
}

async function clearIndexChunks(): Promise<void> {
  const head = await secureGet(PHYSIQUE_VAULT_INDEX_KEY);
  const shard = head ? /^#chunks:(\d+)$/.exec(head) : null;
  if (shard) {
    await Promise.all(
      Array.from({ length: Number(shard[1]) }, (_, i) => secureDelete(chunkKey(i))),
    );
  }
}

async function writeIndex(entries: PhysiqueEntry[]): Promise<void> {
  await clearIndexChunks();
  if (entries.length === 0) {
    await secureDelete(PHYSIQUE_VAULT_INDEX_KEY);
    return;
  }
  const json = JSON.stringify(entries);
  if (json.length <= MAX_CHUNK_CHARS) {
    await secureSet(PHYSIQUE_VAULT_INDEX_KEY, json);
    return;
  }
  const parts: string[] = [];
  for (let i = 0; i < json.length; i += MAX_CHUNK_CHARS) {
    parts.push(json.slice(i, i + MAX_CHUNK_CHARS));
  }
  await Promise.all(parts.map((part, i) => secureSet(chunkKey(i), part)));
  await secureSet(PHYSIQUE_VAULT_INDEX_KEY, `#chunks:${parts.length}`);
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Gates vault access behind Face ID / Touch ID, falling back to the device
 * passcode. Never throws.
 */
export async function authenticateVault(): Promise<VaultAuthResult> {
  const auth = await loadLocalAuth();
  if (!auth) {
    return {
      authenticated: false,
      method: 'unavailable',
      error: 'Device authentication is not available in this environment.',
    };
  }
  try {
    const [hasHardware, enrolled] = await Promise.all([
      auth.hasHardwareAsync(),
      auth.isEnrolledAsync(),
    ]);
    if (!hasHardware || !enrolled) {
      return {
        authenticated: false,
        method: 'unavailable',
        error: !hasHardware
          ? 'This device has no biometric hardware or passcode support.'
          : 'No Face ID, Touch ID or passcode is set up on this device.',
      };
    }
    const result = await auth.authenticateAsync({
      promptMessage: 'Unlock your private Physique Vault',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });
    if (!result.success) {
      return {
        authenticated: false,
        method: 'biometric',
        error: result.error ?? 'Authentication failed.',
      };
    }
    // The OS does not say whether biometrics or the passcode succeeded; infer
    // from what is enrolled (SecurityLevel/AuthenticationType are best-effort).
    let method: 'biometric' | 'passcode' = 'biometric';
    try {
      const types = (await auth.supportedAuthenticationTypesAsync?.()) ?? [];
      if (types.length === 0) method = 'passcode';
    } catch {
      // Keep the default.
    }
    return { authenticated: true, method };
  } catch (error) {
    return {
      authenticated: false,
      method: 'unavailable',
      error: error instanceof Error ? error.message : 'Authentication failed.',
    };
  }
}

/** All entries, newest first. */
export async function listPhysiqueEntries(filter?: {
  monthKey?: string;
  angle?: PhysiqueAngle;
}): Promise<PhysiqueEntry[]> {
  const entries = await readIndex();
  return entries
    .filter((e) => (filter?.monthKey ? e.monthKey === filter.monthKey : true))
    .filter((e) => (filter?.angle ? e.angle === filter.angle : true))
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt));
}

/** Months that have at least one check-in, newest first. */
export async function listPhysiqueMonths(): Promise<PhysiqueMonthSummary[]> {
  const entries = await readIndex();
  const byMonth = new Map<string, PhysiqueEntry[]>();
  for (const entry of entries) {
    const bucket = byMonth.get(entry.monthKey) ?? [];
    bucket.push(entry);
    byMonth.set(entry.monthKey, bucket);
  }
  return Array.from(byMonth.entries())
    .map(([monthKey, list]) => ({
      monthKey,
      count: list.length,
      angles: PHYSIQUE_ANGLES.filter((angle) => list.some((e) => e.angle === angle)),
    }))
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}

/**
 * Copies a picked/captured photo into the private vault under a random UUID
 * filename, deletes the temp source, and records the entry.
 */
export async function addPhysiqueEntry(input: AddPhysiqueEntryInput): Promise<PhysiqueEntry> {
  if (!isAngle(input.angle)) {
    throw new Error(`Invalid physique angle: ${String(input.angle)}`);
  }
  if (!input.sourceUri || !input.sourceUri.trim()) {
    throw new Error('A photo is required to add a physique entry.');
  }

  const takenAtDate = toDate(input.takenAt);
  const dateKey = sgtDateKey(takenAtDate);
  const id = randomUuid();
  const dir = await ensureVaultDir();
  const destination = `${dir}${randomUuid()}.${fileExtension(input.sourceUri)}`;

  const fs = await loadFileSystem();
  if (fs) {
    await fs.copyAsync({ from: input.sourceUri, to: destination });
  } else {
    memoryFiles.add(destination);
  }
  // Remove the temp copy (camera/picker cache) so only the vault holds the photo.
  if (input.sourceUri !== destination && !input.sourceUri.startsWith(dir)) {
    await deleteFile(input.sourceUri);
  }

  const weightKg = sanitizeNumber(input.weightKg);
  const waistCm = sanitizeNumber(input.waistCm);
  const note = input.note?.trim();
  const entry: PhysiqueEntry = {
    id,
    takenAt: takenAtDate.toISOString(),
    dateKey,
    monthKey: dateKey.slice(0, 7),
    angle: input.angle,
    localFilePath: destination,
    ...(weightKg !== undefined ? { weightKg } : {}),
    ...(waistCm !== undefined ? { waistCm } : {}),
    ...(note ? { note } : {}),
  };

  try {
    const entries = await readIndex();
    await writeIndex([...entries, entry]);
  } catch (error) {
    // Don't orphan a photo that has no index record.
    await deleteFile(destination);
    throw error;
  }
  return entry;
}

/** Deletes the photo file and its index record. Returns false if not found. */
export async function deletePhysiqueEntry(id: string): Promise<boolean> {
  const entries = await readIndex();
  const target = entries.find((e) => e.id === id);
  if (!target) return false;
  await deleteFile(target.localFilePath);
  await writeIndex(entries.filter((e) => e.id !== id));
  return true;
}

/**
 * Pairs the latest `angle` photo of `monthA` (before) with the latest `angle`
 * photo of `monthB` (after). Months are `YYYY-MM`; order is preserved as given.
 */
export async function getBeforeAfterPair(
  angle: PhysiqueAngle,
  monthA: string,
  monthB: string,
): Promise<BeforeAfterPair> {
  const [aList, bList] = await Promise.all([
    listPhysiqueEntries({ monthKey: monthA, angle }),
    listPhysiqueEntries({ monthKey: monthB, angle }),
  ]);
  const before = aList[0] ?? null;
  const after = bList[0] ?? null;
  const pair: BeforeAfterPair = { angle, monthA, monthB, before, after };
  if (before && after) {
    if (before.weightKg !== undefined && after.weightKg !== undefined) {
      pair.weightDeltaKg = Math.round((after.weightKg - before.weightKg) * 10) / 10;
    }
    if (before.waistCm !== undefined && after.waistCm !== undefined) {
      pair.waistDeltaCm = Math.round((after.waistCm - before.waistCm) * 10) / 10;
    }
  }
  return pair;
}

/**
 * Permanently deletes every vault photo and the index. Also removes the whole
 * `physique_vault/` directory so orphaned files cannot survive.
 */
export async function wipePhysiqueVault(): Promise<void> {
  const entries = await readIndex();
  await Promise.all(entries.map((e) => deleteFile(e.localFilePath)));
  const dir = await getVaultDirUri();
  await deleteFile(dir.replace(/\/+$/, ''));
  await deleteFile(dir);
  for (const path of Array.from(memoryFiles)) {
    if (path.startsWith(dir)) memoryFiles.delete(path);
  }
  await clearIndexChunks();
  await secureDelete(PHYSIQUE_VAULT_INDEX_KEY);
}

/**
 * Security assertion: throws `PhysiqueLeakError` if any export bundle (or any
 * JSON-serialisable payload bound for the cloud / an AI provider) mentions the
 * physique vault — its directory, a stored photo path, an entry id, or a
 * physique-looking field name.
 */
export async function assertNoPhysiqueLeak(exportBundle: unknown): Promise<void> {
  let serialized: string;
  try {
    serialized = typeof exportBundle === 'string' ? exportBundle : JSON.stringify(exportBundle) ?? '';
  } catch {
    throw new PhysiqueLeakError('Export bundle could not be serialised for the leak check.');
  }
  const haystack = serialized.toLowerCase();

  if (haystack.includes(PHYSIQUE_VAULT_DIR_NAME)) {
    throw new PhysiqueLeakError(`Export contains a "${PHYSIQUE_VAULT_DIR_NAME}" path.`);
  }
  if (haystack.includes(PHYSIQUE_VAULT_INDEX_KEY)) {
    throw new PhysiqueLeakError('Export references the physique vault index key.');
  }
  if (/"physique[a-z_]*"\s*:/i.test(serialized)) {
    throw new PhysiqueLeakError('Export contains a physique field.');
  }

  const entries = await readIndex();
  for (const entry of entries) {
    const needles = [entry.id, entry.localFilePath, entry.localFilePath.split('/').pop() ?? ''];
    for (const needle of needles) {
      if (needle && haystack.includes(needle.toLowerCase())) {
        throw new PhysiqueLeakError('Export contains a physique vault entry.');
      }
    }
  }
}
