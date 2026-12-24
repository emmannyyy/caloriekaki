/**
 * Physique Progress Vault — strictly on-device.
 *
 * Security contract:
 *  - Photos and check-in metadata NEVER leave the device. Nothing here talks to
 *    Convex, Supabase, or any AI provider, and nothing here is part of
 *    `exportAllData()` / `ExportBundle`.
 *  - Access is gated by `authenticateVault()` (Face ID / Touch ID / passcode).
 *    A phone with no passcode can't open the vault at all.
 *  - Photos live in the app-private `${documentDirectory}physique_vault/` folder
 *    under random UUID filenames (no dates or angles leak through file names).
 *    Records keep only the filename, because the app's folder moves on updates.
 *  - `vaultProtection` keeps the folder out of phone backups and encrypted while
 *    the phone is locked, when the native module is in the build.
 *  - The entry index lives in `expo-secure-store` (Keychain) with
 *    `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, so it is not synced or restored onto
 *    another device.
 *
 * In Node/Jest (no native modules) every dependency degrades to an in-memory
 * fallback so the module never crashes on import.
 */

import { Platform } from 'react-native';
import type { PhysiqueAngle, PhysiqueEntry } from '../types';
import { noPasscodeMessage } from './platformCopy';
import { protectVaultPath } from './vaultProtection';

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
  /** The phone has no passcode, so there is nothing to lock the vault with. */
  noPasscode?: boolean;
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
  getInfoAsync: (uri: string) => Promise<{ exists: boolean; modificationTime?: number }>;
  makeDirectoryAsync: (uri: string, options?: { intermediates?: boolean }) => Promise<void>;
  copyAsync: (options: { from: string; to: string }) => Promise<void>;
  deleteAsync: (uri: string, options?: { idempotent?: boolean }) => Promise<void>;
  readDirectoryAsync?: (uri: string) => Promise<string[]>;
};

type LocalAuthLike = {
  /** 0 is no lock, 1 is passcode only, above that is Face ID or Touch ID. */
  getEnrolledLevelAsync: () => Promise<number>;
  authenticateAsync: (options?: Record<string, unknown>) => Promise<{
    success: boolean;
    error?: string;
    warning?: string;
  }>;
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
      hasFunctions<LocalAuthLike>(mod, ['getEnrolledLevelAsync', 'authenticateAsync'])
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

/** Throws when the Keychain can't be read, so "couldn't load" never looks like "no photos". */
async function secureGet(key: string): Promise<string | null> {
  const store = await loadSecureStore();
  return store ? store.getItemAsync(key, secureOptions(store)) : memorySecure.get(key) ?? null;
}

async function secureSet(key: string, value: string): Promise<void> {
  const store = await loadSecureStore();
  if (store) await store.setItemAsync(key, value, secureOptions(store));
  else memorySecure.set(key, value);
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

/** Throws unless the file or folder is really gone afterwards. */
async function deleteFile(uri: string): Promise<void> {
  const fs = await loadFileSystem();
  if (fs) {
    await fs.deleteAsync(uri, { idempotent: true });
    if ((await fs.getInfoAsync(uri)).exists) throw new Error('The photo could not be deleted.');
  }
  memoryFiles.delete(uri);
}

const fileNameOf = (path: string) => path.split('/').pop() ?? '';

/** Vault work runs one at a time, so a save can't be mistaken for a leftover file. */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

/* -------------------------------------------------------------------------- */
/* Entry index persistence (sharded across Keychain items if it gets large)   */
/* -------------------------------------------------------------------------- */

/** `#chunks:3` keeps its parts under `.part0`…, `#chunks:3:b` under `.b.part0`…. */
const SHARD_HEAD = /^#chunks:(\d+)(:b)?$/;

function shardKeys(head: string | null): string[] {
  const shard = head ? SHARD_HEAD.exec(head) : null;
  if (!shard) return [];
  const slot = shard[2] ? '.b' : '';
  return Array.from({ length: Number(shard[1]) }, (_, i) => `${PHYSIQUE_VAULT_INDEX_KEY}${slot}.part${i}`);
}

interface VaultIndex {
  /** False when this phone has no list at all: a new install, or one restored from a backup. */
  exists: boolean;
  entries: PhysiqueEntry[];
  /** Records this version can't read. They are kept, and so are their photos. */
  unreadable: unknown[];
  /** Some records still hold a full path from an older version. */
  hasOldPaths: boolean;
}

/** Throws when the records exist but can't be read. */
async function readIndex(): Promise<VaultIndex> {
  const head = await secureGet(PHYSIQUE_VAULT_INDEX_KEY);
  if (!head) return { exists: false, entries: [], unreadable: [], hasOldPaths: false };
  let json = head;
  if (SHARD_HEAD.test(head)) {
    const parts = await Promise.all(shardKeys(head).map(secureGet));
    if (parts.some((part) => part === null)) throw new Error('Part of the vault list is missing.');
    json = parts.join('');
  }
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) throw new Error('The vault list could not be read.');
  const dir = await getVaultDirUri();
  const index: VaultIndex = { exists: true, entries: [], unreadable: [], hasOldPaths: false };
  for (const raw of parsed as Array<PhysiqueEntry | null>) {
    if (
      raw &&
      typeof raw === 'object' &&
      typeof raw.id === 'string' &&
      typeof raw.takenAt === 'string' &&
      typeof raw.localFilePath === 'string' &&
      fileNameOf(raw.localFilePath) &&
      typeof raw.monthKey === 'string' &&
      isAngle(raw.angle)
    ) {
      if (raw.localFilePath.includes('/')) index.hasOldPaths = true;
      index.entries.push({ ...raw, localFilePath: dir + fileNameOf(raw.localFilePath) });
    } else {
      index.unreadable.push(raw);
    }
  }
  return index;
}

/** The new list is complete before the old one is let go, so a crash can't lose it. */
async function writeIndex({ entries, unreadable }: Pick<VaultIndex, 'entries' | 'unreadable'>): Promise<void> {
  const oldHead = await secureGet(PHYSIQUE_VAULT_INDEX_KEY);
  const records = [...entries.map((e) => ({ ...e, localFilePath: fileNameOf(e.localFilePath) })), ...unreadable];
  const json = JSON.stringify(records);
  if (json.length <= MAX_CHUNK_CHARS) {
    await secureSet(PHYSIQUE_VAULT_INDEX_KEY, json);
  } else {
    const slot = oldHead && SHARD_HEAD.exec(oldHead) && !oldHead.endsWith(':b') ? ':b' : '';
    const head = `#chunks:${Math.ceil(json.length / MAX_CHUNK_CHARS)}${slot}`;
    await Promise.all(
      shardKeys(head).map((key, i) => secureSet(key, json.slice(i * MAX_CHUNK_CHARS, (i + 1) * MAX_CHUNK_CHARS))),
    );
    await secureSet(PHYSIQUE_VAULT_INDEX_KEY, head);
  }
  await Promise.all(shardKeys(oldHead).map(secureDelete));
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

function makeNoPasscode(): VaultAuthResult {
  return {
    authenticated: false,
    method: 'unavailable',
    noPasscode: true,
    error: noPasscodeMessage(),
  };
}

/**
 * Gates vault access behind biometrics (Face ID / Touch ID / fingerprint), falling
 * back to the device passcode / screen lock. Never throws.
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
    const level = await auth.getEnrolledLevelAsync();
    if (level === 0) return makeNoPasscode();
    const method = level === 1 ? 'passcode' : 'biometric';
    const result = await auth.authenticateAsync({
      promptMessage: 'Unlock your private Physique Vault',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
    });
    if (result.success) return { authenticated: true, method };
    if (result.error === 'passcode_not_set' || (Platform.OS === 'android' && result.error === 'not_enrolled')) {
      return makeNoPasscode();
    }
    return { authenticated: false, method, error: result.error ?? 'Authentication failed.' };
  } catch (error) {
    return {
      authenticated: false,
      method: 'unavailable',
      error: error instanceof Error ? error.message : 'Authentication failed.',
    };
  }
}

export const RECOVERED_NOTE = 'Recovered photo. Its date and angle are a guess.';

/** Photo files in the vault folder that no record points to. */
async function filesWithoutRecord({ entries }: VaultIndex): Promise<string[]> {
  const fs = await loadFileSystem();
  if (!fs?.readDirectoryAsync) return [];
  const known = new Set(entries.map((entry) => fileNameOf(entry.localFilePath)));
  return (await fs.readDirectoryAsync(await ensureVaultDir())).filter((name) => !known.has(name));
}

/**
 * Reads the list, first giving a record to photos that lost theirs. The list
 * stays on one phone, so a phone restored from a backup has the photos without
 * it. A list from an older version may have been started after such a restore.
 */
async function readIndexWithRecovery(): Promise<{ index: VaultIndex; recovered: number }> {
  const index = await readIndex();
  if (index.exists && !index.hasOldPaths) return { index, recovered: 0 };
  const fs = await loadFileSystem();
  const dir = await getVaultDirUri();
  // With a record that can't be read, its photo may be one of these, so leave them all alone.
  const lost = index.unreadable.length > 0 ? [] : await filesWithoutRecord(index);
  const names = lost.filter((name) => !name.startsWith('.'));
  for (const name of names) {
    const { modificationTime } = (await fs?.getInfoAsync(dir + name)) ?? {};
    const taken = modificationTime ? new Date(modificationTime * 1000) : new Date();
    const dateKey = sgtDateKey(taken);
    index.entries.push({
      id: randomUuid(),
      takenAt: taken.toISOString(),
      dateKey,
      monthKey: dateKey.slice(0, 7),
      angle: 'front',
      localFilePath: dir + name,
      note: RECOVERED_NOTE,
    });
  }
  if (names.length > 0 || index.hasOldPaths) await writeIndex(index);
  return { index, recovered: names.length };
}

/**
 * Call when the vault opens, before listing it. Protects the folder, recovers
 * photos that lost their record, and otherwise removes leftovers. Throws when
 * the records can't be read, and then no photo is touched.
 */
export function openPhysiqueVault(): Promise<{ recovered: number }> {
  return oneAtATime(async () => {
    const { index, recovered } = await readIndexWithRecovery();
    await protectPhysiqueVault();
    // Leftovers can only be told apart with a list this version wrote, read in full, from the real Keychain.
    if (index.exists && !index.hasOldPaths && index.unreadable.length === 0 && (await loadSecureStore())) {
      const dir = await getVaultDirUri();
      for (const name of await filesWithoutRecord(index)) {
        await deleteFile(dir + name).catch(() => undefined); // Tried again next time.
      }
    }
    return { recovered };
  });
}

/** Keeps the vault folder out of backups. True when the phone confirmed it. */
export async function protectPhysiqueVault(): Promise<boolean> {
  try {
    return await protectVaultPath(await ensureVaultDir());
  } catch {
    return false;
  }
}

/** Deletes a photo that was picked but not saved. Anything already in the vault is left alone. */
export async function discardVaultDraft(uri: string | null | undefined): Promise<void> {
  if (!uri?.startsWith('file://') || uri.includes(`/${PHYSIQUE_VAULT_DIR_NAME}/`)) return;
  await deleteFile(uri).catch(() => undefined);
}

const readEntries = () => oneAtATime(async () => (await readIndex()).entries);

/** All entries, newest first. */
export async function listPhysiqueEntries(filter?: {
  monthKey?: string;
  angle?: PhysiqueAngle;
}): Promise<PhysiqueEntry[]> {
  const entries = await readEntries();
  return entries
    .filter((e) => (filter?.monthKey ? e.monthKey === filter.monthKey : true))
    .filter((e) => (filter?.angle ? e.angle === filter.angle : true))
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt));
}

/** Months that have at least one check-in, newest first. */
export async function listPhysiqueMonths(): Promise<PhysiqueMonthSummary[]> {
  const entries = await readEntries();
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
export function addPhysiqueEntry(input: AddPhysiqueEntryInput): Promise<PhysiqueEntry> {
  return oneAtATime(() => addEntry(input));
}

async function addEntry(input: AddPhysiqueEntryInput): Promise<PhysiqueEntry> {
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

  const fs = await loadFileSystem();
  try {
    // Recovers first, so a new list can't make older photos look like leftovers.
    const { entries, unreadable } = (await readIndexWithRecovery()).index;
    if (fs) await fs.copyAsync({ from: input.sourceUri, to: destination });
    else memoryFiles.add(destination);
    await protectVaultPath(dir);
    await writeIndex({ entries: [...entries, entry], unreadable });
  } catch (error) {
    // Don't orphan a photo that has no index record. The picked photo is still there to try again.
    await deleteFile(destination).catch(() => undefined);
    throw error;
  }
  // Only the vault should hold the photo now.
  await discardVaultDraft(input.sourceUri);
  return entry;
}

/**
 * Deletes the photo, then its record once the photo is confirmed gone. Returns
 * false if not found, and throws (keeping the record) if the photo is still there.
 */
export function deletePhysiqueEntry(id: string): Promise<boolean> {
  return oneAtATime(async () => {
    const { entries, unreadable } = await readIndex();
    const target = entries.find((e) => e.id === id);
    if (!target) return false;
    await deleteFile(target.localFilePath);
    await writeIndex({ entries: entries.filter((e) => e.id !== id), unreadable });
    return true;
  });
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
 * Permanently deletes the whole `physique_vault/` folder, leftovers included,
 * and then the index. Throws, keeping the index, if any photo is still there.
 */
export function wipePhysiqueVault(): Promise<void> {
  return oneAtATime(async () => {
    await deleteFile(await getVaultDirUri());
    memoryFiles.clear();
    const shards = shardKeys(await secureGet(PHYSIQUE_VAULT_INDEX_KEY).catch(() => null));
    await Promise.all(shards.map(secureDelete));
    await secureDelete(PHYSIQUE_VAULT_INDEX_KEY);
    if (await secureGet(PHYSIQUE_VAULT_INDEX_KEY)) throw new Error('The vault list could not be deleted.');
  });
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

  const entries = await readEntries();
  for (const entry of entries) {
    const needles = [entry.id, entry.localFilePath, entry.localFilePath.split('/').pop() ?? ''];
    for (const needle of needles) {
      if (needle && haystack.includes(needle.toLowerCase())) {
        throw new PhysiqueLeakError('Export contains a physique vault entry.');
      }
    }
  }
}
