/// <reference types="jest" />
// How the vault keeps its files and records in step, and what it does when something fails.

const mockKeychain = new Map<string, string>();
const mockFiles = new Set<string>();
const mockGuard = { calls: [] as string[] };
const mockState = { docs: 'file:///app/OLD/Documents/', keychainLocked: false, failWrites: false, failDeletes: false, guard: true };

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => {
    if (mockState.keychainLocked) throw new Error('locked');
    return mockKeychain.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string) => {
    if (mockState.failWrites) throw new Error('full');
    mockKeychain.set(key, value);
  },
  deleteItemAsync: async (key: string) => void mockKeychain.delete(key),
}));

jest.mock('expo-file-system/legacy', () => ({
  get documentDirectory() {
    return mockState.docs;
  },
  getInfoAsync: async (uri: string) => ({
    modificationTime: Date.UTC(2026, 10, 3, 4) / 1000,
    exists: mockFiles.has(uri) || (uri.endsWith('/') && [...mockFiles].some((file) => file.startsWith(uri))),
  }),
  makeDirectoryAsync: async () => undefined,
  readDirectoryAsync: async (dir: string) =>
    [...mockFiles].filter((file) => file.startsWith(dir)).map((file) => file.slice(dir.length)),
  copyAsync: async ({ from, to }: { from: string; to: string }) => {
    if (!mockFiles.has(from)) throw new Error('missing');
    mockFiles.add(to);
  },
  deleteAsync: async (uri: string) => {
    if (mockState.failDeletes) throw new Error('busy');
    for (const file of [...mockFiles]) if (file === uri || (uri.endsWith('/') && file.startsWith(uri))) mockFiles.delete(file);
  },
}));

jest.mock('expo', () => ({
  requireOptionalNativeModule: () =>
    mockState.guard
      ? {
          excludeFromBackup: async (path: string) => !!mockGuard.calls.push(`backup ${path}`),
          setCompleteProtection: async (path: string) => !!mockGuard.calls.push(`protect ${path}`),
        }
      : null,
}));

import {
  PHYSIQUE_VAULT_INDEX_KEY as INDEX,
  RECOVERED_NOTE,
  addPhysiqueEntry,
  deletePhysiqueEntry,
  discardVaultDraft,
  listPhysiqueEntries,
  openPhysiqueVault,
  protectPhysiqueVault,
  wipePhysiqueVault,
} from '../src/services/physiqueVault';

const vault = () => `${mockState.docs}physique_vault/`;
const PICKED = 'file:///app/Caches/ImagePicker/picked.jpg';

async function add(note?: string) {
  mockFiles.add(PICKED);
  return addPhysiqueEntry({ sourceUri: PICKED, angle: 'front', note });
}

/** iOS gives the app a new folder on every update, with the same files in it. */
function moveApp() {
  const before = mockState.docs;
  mockState.docs = 'file:///app/NEW/Documents/';
  for (const file of [...mockFiles]) {
    if (!file.startsWith(before)) continue;
    mockFiles.delete(file);
    mockFiles.add(mockState.docs + file.slice(before.length));
  }
}

beforeEach(() => {
  mockKeychain.clear();
  mockFiles.clear();
  mockGuard.calls = [];
  Object.assign(mockState, { docs: 'file:///app/OLD/Documents/', keychainLocked: false, failWrites: false, failDeletes: false, guard: true });
});

it('stores filenames only and finds the photos after the app folder moves', async () => {
  const entry = await add();
  expect(mockKeychain.get(INDEX)).not.toContain('/');
  moveApp();
  const [found] = await listPhysiqueEntries();
  expect(found.localFilePath.startsWith(vault())).toBe(true);
  expect(mockFiles.has(found.localFilePath)).toBe(true);
  await deletePhysiqueEntry(entry.id);
  expect(mockFiles.size).toBe(0);
});

it('moves old full-path records over when the vault opens, and keeps their photos', async () => {
  await add();
  const [record] = JSON.parse(mockKeychain.get(INDEX)!);
  mockKeychain.set(INDEX, JSON.stringify([{ ...record, localFilePath: `file:///app/ANCIENT/Documents/physique_vault/${record.localFilePath}` }]));
  await openPhysiqueVault();
  expect(JSON.parse(mockKeychain.get(INDEX)!)).toEqual([record]);
  expect(mockFiles.has((await listPhysiqueEntries())[0].localFilePath)).toBe(true);
});

it('removes leftover photos on open, but only ones without a record', async () => {
  const kept = await add();
  mockFiles.add(`${vault()}leftover.jpg`);
  await openPhysiqueVault();
  expect([...mockFiles]).toEqual([kept.localFilePath]);
});

describe('photos whose list did not come with them', () => {
  /** A phone restored from a backup: the files are there, the this-device-only list isn't. */
  const restored = async () => {
    await add();
    await add();
    mockKeychain.clear();
    moveApp();
    return [...mockFiles].sort();
  };

  it('are recovered, not deleted, and stay on the next open', async () => {
    const files = await restored();
    expect(await openPhysiqueVault()).toEqual({ recovered: 2 });
    expect(await openPhysiqueVault()).toEqual({ recovered: 0 });
    expect([...mockFiles].sort()).toEqual(files);
    const entries = await listPhysiqueEntries();
    expect(entries.map((entry) => entry.localFilePath).sort()).toEqual(files);
    expect(entries[0]).toMatchObject({ angle: 'front', dateKey: '2026-11-03', monthKey: '2026-11', note: RECOVERED_NOTE });
  });

  it('are kept when the new list can’t be saved', async () => {
    const files = await restored();
    mockState.failWrites = true;
    await expect(openPhysiqueVault()).rejects.toThrow();
    mockState.failWrites = false;
    expect([...mockFiles].sort()).toEqual(files);
    // Adding a photo first must not turn the old ones into leftovers.
    await add();
    await openPhysiqueVault();
    expect(await listPhysiqueEntries()).toHaveLength(3);
    expect(mockFiles.size).toBe(3);
  });

  it('are recovered when an older version already started a new list', async () => {
    await restored();
    const added = await add();
    // As the older version saved it: only the new photo, with its full path.
    mockKeychain.set(INDEX, JSON.stringify([added]));
    expect(await openPhysiqueVault()).toEqual({ recovered: 2 });
    expect(await listPhysiqueEntries()).toHaveLength(3);
    expect(mockFiles.size).toBe(3);
  });
});

it('opens empty on a new install, and after the last photo is deleted', async () => {
  expect(await openPhysiqueVault()).toEqual({ recovered: 0 });
  expect(mockKeychain.size).toBe(0);
  const entry = await add();
  await deletePhysiqueEntry(entry.id);
  mockFiles.add(`${vault()}leftover.jpg`);
  expect(await openPhysiqueVault()).toEqual({ recovered: 0 });
  expect(await listPhysiqueEntries()).toEqual([]);
  expect(mockFiles.size).toBe(0);
});

describe('photos are safe when their records can’t be read', () => {
  const breakIt: Record<string, () => void> = {
    'the Keychain is locked': () => (mockState.keychainLocked = true),
    'the list is damaged': () => mockKeychain.set(INDEX, '[{"id":'),
    'part of a long list is missing': () => mockKeychain.set(INDEX, '#chunks:2'),
  };
  it.each(Object.keys(breakIt))('%s', async (name) => {
    const entry = await add();
    breakIt[name]();
    await expect(openPhysiqueVault()).rejects.toThrow();
    await expect(listPhysiqueEntries()).rejects.toThrow();
    // A new photo mustn't replace the unreadable list either.
    const before = mockKeychain.get(INDEX);
    await expect(add()).rejects.toThrow();
    expect(mockKeychain.get(INDEX)).toBe(before);
    expect([...mockFiles].sort()).toEqual([PICKED, entry.localFilePath].sort());
  });

  it('one record is unreadable', async () => {
    const entry = await add();
    const odd = { id: 'x', from: 'a newer version' };
    mockKeychain.set(INDEX, JSON.stringify([...JSON.parse(mockKeychain.get(INDEX)!), odd]));
    mockFiles.add(`${vault()}maybe-its-photo.jpg`);
    await openPhysiqueVault();
    expect(mockFiles.size).toBe(2);
    await deletePhysiqueEntry(entry.id);
    expect(JSON.parse(mockKeychain.get(INDEX)!)).toEqual([odd]);
  });
});

it('keeps the record when the photo can’t be deleted', async () => {
  const entry = await add();
  mockState.failDeletes = true;
  await expect(deletePhysiqueEntry(entry.id)).rejects.toThrow();
  await expect(wipePhysiqueVault()).rejects.toThrow();
  expect(await listPhysiqueEntries()).toHaveLength(1);
  mockState.failDeletes = false;
  await wipePhysiqueVault();
  expect(mockFiles.size + mockKeychain.size).toBe(0);
});

it('keeps the picked photo to try again when the record can’t be saved', async () => {
  mockState.failWrites = true;
  await expect(add()).rejects.toThrow();
  expect([...mockFiles]).toEqual([PICKED]);
});

it('keeps the old list when saving a longer one fails part-way', async () => {
  const note = 'x'.repeat(600);
  for (let i = 0; i < 4; i += 1) await add(note);
  const before = new Map(mockKeychain);
  mockState.failWrites = true;
  await expect(add(note)).rejects.toThrow();
  expect(mockKeychain).toEqual(before);
  mockState.failWrites = false;
  await add(note);
  expect(await listPhysiqueEntries()).toHaveLength(5);
});

it('never mistakes a photo being saved for a leftover', async () => {
  await Promise.all([add(), openPhysiqueVault()]);
  const [entry] = await listPhysiqueEntries();
  expect(mockFiles.has(entry.localFilePath)).toBe(true);
});

it('deletes picked photos but never vault ones', async () => {
  const entry = await add();
  mockFiles.add(PICKED);
  await discardVaultDraft(PICKED);
  await discardVaultDraft(entry.localFilePath);
  await discardVaultDraft('ph://library/1');
  await discardVaultDraft(null);
  expect([...mockFiles]).toEqual([entry.localFilePath]);
});

it('protects the folder on every save, and says so only when iOS confirms it', async () => {
  await add();
  expect(mockGuard.calls).toEqual([`backup ${vault()}`, `protect ${vault()}`]);
  expect(await protectPhysiqueVault()).toBe(true);
  mockState.guard = false;
  expect(await protectPhysiqueVault()).toBe(false);
  await add();
  expect(await listPhysiqueEntries()).toHaveLength(2);
});
