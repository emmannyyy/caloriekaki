import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockState = {
  os: 'ios' as 'ios' | 'android' | 'web',
  locked: false,
  keychain: new Map<string, string>(),
};

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockState.os;
    },
    select: (spec: Record<string, unknown>) => spec[mockState.os] ?? spec.default,
  },
}));

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 0,
  WHEN_UNLOCKED: 5,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => {
    if (mockState.locked) throw new Error('Keychain is locked');
    return mockState.keychain.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string) => {
    if (mockState.locked) throw new Error('Keychain is locked');
    mockState.keychain.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    if (mockState.locked) throw new Error('Keychain is locked');
    mockState.keychain.delete(key);
  },
}));

import {
  getSecureItem,
  getSecureItemOrThrow,
  removeSecureItem,
  setSecureItem,
} from '../src/services/secureKeys';
import {
  loadCoachMemory,
  saveCoachFact,
  saveCoachMemoryState,
  createEmptyCoachMemory,
} from '../src/services/coachMemory';

function createFakeLocalStorage() {
  const store = new Map<string, string>();
  return {
    store,
    storage: {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: jest.fn((key: string) => store.get(key) ?? null),
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      removeItem: jest.fn((key: string) => {
        store.delete(key);
      }),
      setItem: jest.fn((key: string, value: string) => {
        store.set(key, value);
      }),
    },
  };
}

describe('Item 5: no plain-text localStorage fallback on iOS and Android', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  let originalLocalStorage: PropertyDescriptor | undefined;
  let fake: ReturnType<typeof createFakeLocalStorage>;

  beforeEach(() => {
    mockState.os = 'ios';
    mockState.locked = false;
    mockState.keychain.clear();
    originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    fake = createFakeLocalStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: fake.storage,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    } else {
      delete g.localStorage;
    }
  });

  it.each(['ios', 'android'] as const)(
    'secureKeys never falls back to localStorage when keychain fails on %s',
    async (os) => {
      mockState.os = os;
      await setSecureItem('gemini_api_key', 'AIza-secret');
      expect(fake.store.size).toBe(0);

      // Lock the phone: reads, writes, and deletes must throw ("try later"), never touch localStorage
      mockState.locked = true;
      await expect(setSecureItem('gemini_api_key', 'AIza-new')).rejects.toThrow(/locked/i);
      await expect(getSecureItem('gemini_api_key')).rejects.toThrow(/locked/i);
      await expect(getSecureItemOrThrow('gemini_api_key')).rejects.toThrow(/locked/i);
      await expect(removeSecureItem('gemini_api_key')).rejects.toThrow(/locked/i);

      expect(fake.storage.setItem).not.toHaveBeenCalled();
      expect(fake.storage.getItem).not.toHaveBeenCalled();
      expect(fake.storage.removeItem).not.toHaveBeenCalled();
      expect(fake.store.size).toBe(0);

      // Unlock: original value is still intact
      mockState.locked = false;
      expect(await getSecureItem('gemini_api_key')).toBe('AIza-secret');
    },
  );

  it.each(['ios', 'android'] as const)(
    'coachMemory never falls back to localStorage and treats locked keychain as try-later on %s',
    async (os) => {
      mockState.os = os;
      await saveCoachFact('allergy', 'Severe peanut allergy');
      expect(fake.store.size).toBe(0);

      mockState.locked = true;
      await expect(loadCoachMemory()).rejects.toThrow(/locked/i);
      await expect(saveCoachFact('note', 'Likes kopi o kosong')).rejects.toThrow(/locked/i);
      await expect(saveCoachMemoryState(createEmptyCoachMemory())).rejects.toThrow(/locked/i);

      expect(fake.storage.setItem).not.toHaveBeenCalled();
      expect(fake.storage.getItem).not.toHaveBeenCalled();
      expect(fake.store.size).toBe(0);

      // Unlock: allergy fact is still intact and not wiped
      mockState.locked = false;
      const loaded = await loadCoachMemory();
      expect(loaded.facts.map((f) => f.content)).toContain('Severe peanut allergy');
    },
  );

  it('keeps localStorage fallback on web when SecureStore fails', async () => {
    mockState.os = 'web';
    mockState.locked = true;

    await setSecureItem('preferred_provider', 'local_heuristic');
    expect(await getSecureItem('preferred_provider')).toBe('local_heuristic');
    expect(fake.storage.setItem).toHaveBeenCalled();

    await saveCoachFact('preference', 'No sugar');
    const mem = await loadCoachMemory();
    expect(mem.facts.map((f) => f.content)).toContain('No sugar');
  });
});
