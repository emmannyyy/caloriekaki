/// <reference types="jest" />

/* -------------------------------------------------------------------------- */
/* Native module mocks (in-memory Keychain, file system, local authentication) */
/* -------------------------------------------------------------------------- */

const mockKeychain = new Map<string, string>();
const mockSecureSetOptions: Array<Record<string, unknown> | undefined> = [];
const mockFiles = new Set<string>();
const mockDirs = new Set<string>();
const mockAuth = {
  hasHardware: true,
  enrolled: true,
  success: true,
  error: undefined as string | undefined,
  authenticateCalls: [] as Array<Record<string, unknown> | undefined>,
};

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => mockKeychain.get(key) ?? null,
  setItemAsync: async (key: string, value: string, options?: Record<string, unknown>) => {
    mockSecureSetOptions.push(options);
    mockKeychain.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    mockKeychain.delete(key);
  },
}));

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///var/mobile/Containers/Data/Application/ABC/Documents/',
  getInfoAsync: async (uri: string) => ({
    exists: mockFiles.has(uri) || mockDirs.has(uri.replace(/\/+$/, '') + '/'),
  }),
  makeDirectoryAsync: async (uri: string) => {
    mockDirs.add(uri.replace(/\/+$/, '') + '/');
  },
  copyAsync: async ({ from, to }: { from: string; to: string }) => {
    if (!mockFiles.has(from)) throw new Error(`copy source missing: ${from}`);
    mockFiles.add(to);
  },
  deleteAsync: async (uri: string) => {
    mockFiles.delete(uri);
    if (uri.endsWith('/') || mockDirs.has(uri + '/')) {
      const dir = uri.replace(/\/+$/, '') + '/';
      mockDirs.delete(dir);
      for (const f of Array.from(mockFiles)) {
        if (f.startsWith(dir)) mockFiles.delete(f);
      }
    }
  },
}));

jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: async () => mockAuth.hasHardware,
  isEnrolledAsync: async () => mockAuth.enrolled,
  supportedAuthenticationTypesAsync: async () => [2],
  authenticateAsync: async (options?: Record<string, unknown>) => {
    mockAuth.authenticateCalls.push(options);
    return mockAuth.success
      ? { success: true }
      : { success: false, error: mockAuth.error ?? 'user_cancel' };
  },
}));

import { analyzeMealStream } from '../src/ai/analyzer';
import type { ToolDependencies } from '../src/ai/tools';
import { InMemoryRepository } from '../src/db/repository';
import {
  PHYSIQUE_VAULT_INDEX_KEY,
  PhysiqueLeakError,
  addPhysiqueEntry,
  assertNoPhysiqueLeak,
  authenticateVault,
  deletePhysiqueEntry,
  getBeforeAfterPair,
  listPhysiqueEntries,
  listPhysiqueMonths,
  wipePhysiqueVault,
} from '../src/services/physiqueVault';
import {
  DEFAULT_OPENROUTER_MONTHLY_SCAN_CAP,
  clearAllSecureKeys,
  getDeveloperModeEnabled,
  getOpenRouterApiKey,
  getOpenRouterByokAnalyzerFields,
  getOpenRouterQuotaStatus,
  getSubscriptionPlan,
  getUserBiometrics,
  incrementOpenRouterByokScan,
  setDeveloperModeEnabled,
  setOpenRouterApiKey,
  setOpenRouterMonthlyScanCap,
  setSubscriptionPlan,
  setUserBiometrics,
  testOpenRouterApiKey,
} from '../src/services/secureKeys';
import type { MealLog, SgFoodItem, StreamEvent, UserBiometrics } from '../src/types';

const DOCS = 'file:///var/mobile/Containers/Data/Application/ABC/Documents/';
const VAULT_DIR = `${DOCS}physique_vault/`;

let tempCounter = 0;
function tempPhoto(ext = 'jpg'): string {
  tempCounter += 1;
  const uri = `file:///var/mobile/tmp/ImagePicker/photo-${tempCounter}.${ext}`;
  mockFiles.add(uri);
  return uri;
}

beforeEach(async () => {
  mockKeychain.clear();
  mockSecureSetOptions.length = 0;
  mockFiles.clear();
  mockDirs.clear();
  mockAuth.hasHardware = true;
  mockAuth.enrolled = true;
  mockAuth.success = true;
  mockAuth.error = undefined;
  mockAuth.authenticateCalls = [];
  await clearAllSecureKeys();
});

/* -------------------------------------------------------------------------- */
/* Physique vault                                                             */
/* -------------------------------------------------------------------------- */

describe('authenticateVault', () => {
  it('prompts with device fallback enabled and reports success', async () => {
    const result = await authenticateVault();
    expect(result).toEqual({ authenticated: true, method: 'biometric' });
    expect(mockAuth.authenticateCalls).toHaveLength(1);
    expect(mockAuth.authenticateCalls[0]).toMatchObject({ disableDeviceFallback: false });
  });

  it('reports unavailable when hardware or enrolment is missing, without prompting', async () => {
    mockAuth.hasHardware = false;
    expect(await authenticateVault()).toMatchObject({
      authenticated: false,
      method: 'unavailable',
    });
    mockAuth.hasHardware = true;
    mockAuth.enrolled = false;
    const result = await authenticateVault();
    expect(result.authenticated).toBe(false);
    expect(result.method).toBe('unavailable');
    expect(result.error).toBeTruthy();
    expect(mockAuth.authenticateCalls).toHaveLength(0);
  });

  it('returns the failure reason when the user cancels', async () => {
    mockAuth.success = false;
    mockAuth.error = 'user_cancel';
    expect(await authenticateVault()).toEqual({
      authenticated: false,
      method: 'biometric',
      error: 'user_cancel',
    });
  });
});

describe('physique vault storage', () => {
  it('copies the photo into the private vault under a UUID name and deletes the temp file', async () => {
    const src = tempPhoto('jpeg');
    const entry = await addPhysiqueEntry({
      sourceUri: src,
      angle: 'front',
      weightKg: 78.44,
      waistCm: 84,
      note: '  morning, fasted ',
      takenAt: '2026-12-21T01:00:00.000Z',
    });

    expect(entry.localFilePath.startsWith(VAULT_DIR)).toBe(true);
    expect(entry.localFilePath).toMatch(
      /physique_vault\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/,
    );
    expect(entry.localFilePath).not.toContain('front');
    expect(entry.localFilePath).not.toContain('2026');
    expect(mockFiles.has(entry.localFilePath)).toBe(true);
    expect(mockFiles.has(src)).toBe(false); // temp file removed
    expect(mockDirs.has(VAULT_DIR)).toBe(true);
    expect(entry).toMatchObject({
      angle: 'front',
      dateKey: '2026-12-21',
      monthKey: '2026-12',
      weightKg: 78.4,
      waistCm: 84,
      note: 'morning, fasted',
    });
  });

  it('stores the index only in the Keychain with WHEN_UNLOCKED_THIS_DEVICE_ONLY', async () => {
    await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'side' });
    expect(mockKeychain.has(PHYSIQUE_VAULT_INDEX_KEY)).toBe(true);
    expect(PHYSIQUE_VAULT_INDEX_KEY).toBe('ck_physique_vault_entries_v1');
    expect(mockSecureSetOptions.length).toBeGreaterThan(0);
    for (const options of mockSecureSetOptions) {
      expect(options).toEqual({ keychainAccessible: 6 });
    }
  });

  it('lists entries newest-first and groups them by month and angle', async () => {
    await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'front', takenAt: '2026-10-05T04:00:00Z' });
    await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'side', takenAt: '2026-10-05T04:01:00Z' });
    await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'front', takenAt: '2026-11-03T04:00:00Z' });
    await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'back', takenAt: '2026-12-02T04:00:00Z' });
    await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'front', takenAt: '2026-12-20T04:00:00Z' });

    const all = await listPhysiqueEntries();
    expect(all.map((e) => e.takenAt.slice(0, 10))).toEqual([
      '2026-12-20',
      '2026-12-02',
      '2026-11-03',
      '2026-10-05',
      '2026-10-05',
    ]);

    expect(await listPhysiqueMonths()).toEqual([
      { monthKey: '2026-12', count: 2, angles: ['front', 'back'] },
      { monthKey: '2026-11', count: 1, angles: ['front'] },
      { monthKey: '2026-10', count: 2, angles: ['front', 'side'] },
    ]);

    expect((await listPhysiqueEntries({ monthKey: '2026-10' })).map((e) => e.angle).sort()).toEqual([
      'front',
      'side',
    ]);
    expect(await listPhysiqueEntries({ angle: 'back' })).toHaveLength(1);
    expect(await listPhysiqueEntries({ monthKey: '2026-11', angle: 'side' })).toEqual([]);
  });

  it('uses the Singapore date for month keys (UTC 16:00 on the 31st is already next month)', async () => {
    const entry = await addPhysiqueEntry({
      sourceUri: tempPhoto(),
      angle: 'front',
      takenAt: '2026-11-30T16:30:00Z',
    });
    expect(entry.dateKey).toBe('2026-12-01');
    expect(entry.monthKey).toBe('2026-12');
  });

  it('pairs the latest photo per month for the same angle with weight/waist deltas', async () => {
    await addPhysiqueEntry({
      sourceUri: tempPhoto(),
      angle: 'front',
      weightKg: 82,
      waistCm: 90,
      takenAt: '2026-09-02T04:00:00Z',
    });
    const lateSep = await addPhysiqueEntry({
      sourceUri: tempPhoto(),
      angle: 'front',
      weightKg: 81,
      waistCm: 89,
      takenAt: '2026-09-28T04:00:00Z',
    });
    await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'side', takenAt: '2026-09-28T04:00:00Z' });
    const dec = await addPhysiqueEntry({
      sourceUri: tempPhoto(),
      angle: 'front',
      weightKg: 77.5,
      waistCm: 84,
      takenAt: '2026-12-15T04:00:00Z',
    });

    const pair = await getBeforeAfterPair('front', '2026-09', '2026-12');
    expect(pair.before?.id).toBe(lateSep.id);
    expect(pair.after?.id).toBe(dec.id);
    expect(pair.weightDeltaKg).toBe(-3.5);
    expect(pair.waistDeltaCm).toBe(-5);

    const missing = await getBeforeAfterPair('back', '2026-09', '2026-12');
    expect(missing.before).toBeNull();
    expect(missing.after).toBeNull();
    expect(missing.weightDeltaKg).toBeUndefined();

    const sideOnly = await getBeforeAfterPair('side', '2026-09', '2026-12');
    expect(sideOnly.before).not.toBeNull();
    expect(sideOnly.after).toBeNull();
  });

  it('deletes a single entry (file + index record)', async () => {
    const a = await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'front' });
    const b = await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'back' });
    expect(await deletePhysiqueEntry(a.id)).toBe(true);
    expect(mockFiles.has(a.localFilePath)).toBe(false);
    expect(mockFiles.has(b.localFilePath)).toBe(true);
    expect((await listPhysiqueEntries()).map((e) => e.id)).toEqual([b.id]);
    expect(await deletePhysiqueEntry('nope')).toBe(false);
  });

  it('rejects invalid input and does not leave stray files', async () => {
    await expect(
      addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'top' as never }),
    ).rejects.toThrow(/angle/i);
    await expect(addPhysiqueEntry({ sourceUri: '  ', angle: 'front' })).rejects.toThrow();
    expect(await listPhysiqueEntries()).toEqual([]);
  });

  it('shards a large index across Keychain items and still round-trips', async () => {
    const created = [];
    for (let i = 0; i < 14; i += 1) {
      created.push(
        await addPhysiqueEntry({
          sourceUri: tempPhoto(),
          angle: 'front',
          note: `check-in number ${i} with a reasonably long note to bulk up the index`,
          takenAt: new Date(Date.UTC(2026, 0, 1 + i, 4)).toISOString(),
        }),
      );
    }
    expect(mockKeychain.get(PHYSIQUE_VAULT_INDEX_KEY)).toMatch(/^#chunks:\d+$/);
    for (const value of mockKeychain.values()) expect(value.length).toBeLessThanOrEqual(1500);
    const listed = await listPhysiqueEntries();
    expect(listed).toHaveLength(14);
    expect(new Set(listed.map((e) => e.id))).toEqual(new Set(created.map((e) => e.id)));

    // Deleting down to a small index cleans up the shards.
    for (const e of created.slice(1)) await deletePhysiqueEntry(e.id);
    expect(mockKeychain.get(PHYSIQUE_VAULT_INDEX_KEY)).not.toMatch(/^#chunks/);
    expect([...mockKeychain.keys()].filter((k) => k.includes('.part'))).toEqual([]);
  });

  it('permanently wipes photos, the vault folder and the index', async () => {
    const a = await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'front' });
    const b = await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'side' });
    // An orphan the index does not know about must also go.
    mockFiles.add(`${VAULT_DIR}orphan.jpg`);

    await wipePhysiqueVault();

    expect(mockFiles.has(a.localFilePath)).toBe(false);
    expect(mockFiles.has(b.localFilePath)).toBe(false);
    expect(mockFiles.has(`${VAULT_DIR}orphan.jpg`)).toBe(false);
    expect(mockDirs.has(VAULT_DIR)).toBe(false);
    expect(mockKeychain.has(PHYSIQUE_VAULT_INDEX_KEY)).toBe(false);
    expect(await listPhysiqueEntries()).toEqual([]);
    expect(await listPhysiqueMonths()).toEqual([]);
  });
});

describe('physique vault never leaves the device', () => {
  function makeMeal(): MealLog {
    return {
      id: 'meal-1',
      loggedAt: '2026-12-21T04:30:00.000Z',
      dateKey: '2026-12-21',
      mealType: 'lunch',
      title: 'Chicken Rice',
      totalCalories: 620,
      totalProteinG: 32,
      totalCarbsG: 78,
      totalFatG: 18,
      uncertaintyPct: 8,
      aiProvider: 'gemini_byok',
      aiModel: 'gemini-2.5-flash',
      items: [],
    };
  }

  it('exportAllData() contains zero physique vault entries or paths', async () => {
    const entries = [
      await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'front', weightKg: 80, note: 'secret' }),
      await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'back' }),
    ];

    const repo = new InMemoryRepository();
    await repo.saveMeal(makeMeal());
    const bundle = await repo.exportAllData();
    const json = JSON.stringify(bundle);

    expect(json).not.toContain('physique_vault');
    expect(json.toLowerCase()).not.toContain('physique');
    expect(json).not.toContain('secret');
    for (const e of entries) {
      expect(json).not.toContain(e.id);
      expect(json).not.toContain(e.localFilePath);
    }
    expect(Object.keys(bundle)).not.toEqual(expect.arrayContaining(['physique']));
    await expect(assertNoPhysiqueLeak(bundle)).resolves.toBeUndefined();
  });

  it('assertNoPhysiqueLeak throws when a bundle does leak vault data', async () => {
    const entry = await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'front' });
    const repo = new InMemoryRepository();
    const clean = await repo.exportAllData();

    await expect(
      assertNoPhysiqueLeak({ ...clean, extra: { path: `${VAULT_DIR}abc.jpg` } }),
    ).rejects.toBeInstanceOf(PhysiqueLeakError);
    await expect(
      assertNoPhysiqueLeak({ ...clean, physiqueEntries: [] }),
    ).rejects.toBeInstanceOf(PhysiqueLeakError);
    await expect(
      assertNoPhysiqueLeak({ ...clean, notes: `id=${entry.id}` }),
    ).rejects.toBeInstanceOf(PhysiqueLeakError);
    await expect(
      assertNoPhysiqueLeak(JSON.stringify({ file: entry.localFilePath.split('/').pop() })),
    ).rejects.toBeInstanceOf(PhysiqueLeakError);
  });

  it('wipePhysiqueVault + vault files are not part of any secure-key clearing/export surface', async () => {
    await addPhysiqueEntry({ sourceUri: tempPhoto(), angle: 'front' });
    // Clearing app secure keys must not be mistaken for (or trigger) a vault export.
    await clearAllSecureKeys();
    expect((await listPhysiqueEntries()).length).toBe(1);
  });
});

/* -------------------------------------------------------------------------- */
/* Secure keys: developer BYOK + quota                                        */
/* -------------------------------------------------------------------------- */

describe('OpenRouter BYOK secure storage and monthly cap', () => {
  const dec = new Date('2026-12-21T04:00:00Z');

  it('defaults to a 150 scan cap with nothing used', async () => {
    expect(DEFAULT_OPENROUTER_MONTHLY_SCAN_CAP).toBe(150);
    expect(await getOpenRouterQuotaStatus(dec)).toEqual({
      monthKey: '2026-12',
      cap: 150,
      used: 0,
      remaining: 150,
      exceeded: false,
    });
  });

  it('stores the key trimmed, plus plan, developer mode and biometrics', async () => {
    await setOpenRouterApiKey('  sk-or-v1-abc ');
    expect(await getOpenRouterApiKey()).toBe('sk-or-v1-abc');

    expect(await getSubscriptionPlan()).toBe('none');
    await setSubscriptionPlan('byok_dev');
    expect(await getSubscriptionPlan()).toBe('byok_dev');
    mockKeychain.set('subscription_plan', 'bogus');
    expect(await getSubscriptionPlan()).toBe('none');

    expect(await getDeveloperModeEnabled()).toBe(false);
    await setDeveloperModeEnabled(true);
    expect(await getDeveloperModeEnabled()).toBe(true);

    const bio = {
      sex: 'male',
      age: 28,
      heightCm: 175,
      currentWeightKg: 78,
      targetWeightKg: 72,
      activityLevel: 'moderate',
      goalType: 'cut',
      weeklyRateKg: -0.5,
      trainingStyles: [],
      sgPrefs: {},
    } as unknown as UserBiometrics;
    expect(await getUserBiometrics()).toBeNull();
    await setUserBiometrics(bio);
    expect(await getUserBiometrics()).toEqual(bio);
    mockKeychain.set('user_biometrics_json', '{not json');
    expect(await getUserBiometrics()).toBeNull();
  });

  it('counts scans and stops at the cap', async () => {
    await setOpenRouterMonthlyScanCap(3);
    expect((await incrementOpenRouterByokScan(dec)).used).toBe(1);
    expect((await incrementOpenRouterByokScan(dec)).used).toBe(2);
    const third = await incrementOpenRouterByokScan(dec);
    expect(third).toMatchObject({ used: 3, remaining: 0, exceeded: true });

    const fourth = await incrementOpenRouterByokScan(dec);
    expect(fourth.used).toBe(3); // never counts past the cap
    expect((await getOpenRouterQuotaStatus(dec)).exceeded).toBe(true);
  });

  it('rolls over automatically when the (SGT) month changes', async () => {
    await setOpenRouterMonthlyScanCap(2);
    await incrementOpenRouterByokScan(dec);
    await incrementOpenRouterByokScan(dec);
    expect((await getOpenRouterQuotaStatus(dec)).exceeded).toBe(true);

    // 2026-12-31 16:00 UTC is 2027-01-01 00:00 in Singapore.
    const newMonth = new Date('2026-12-31T16:00:00Z');
    const status = await getOpenRouterQuotaStatus(newMonth);
    expect(status).toEqual({
      monthKey: '2027-01',
      cap: 2,
      used: 0,
      remaining: 2,
      exceeded: false,
    });
    expect(mockKeychain.get('openrouter_scans_month_key')).toBe('2027-01');
    expect(mockKeychain.get('openrouter_scans_used')).toBe('0');
    expect((await incrementOpenRouterByokScan(newMonth)).used).toBe(1);

    // Still December in SGT one minute earlier.
    await clearAllSecureKeys();
    await setOpenRouterMonthlyScanCap(2);
    await incrementOpenRouterByokScan(new Date('2026-12-31T15:59:00Z'));
    expect((await getOpenRouterQuotaStatus(new Date('2026-12-31T15:59:30Z'))).used).toBe(1);
  });

  it('only exposes analyzer BYOK fields when developer mode is on and a key exists', async () => {
    expect(await getOpenRouterByokAnalyzerFields(dec)).toBeNull();
    await setOpenRouterApiKey('sk-or-v1-key');
    expect(await getOpenRouterByokAnalyzerFields(dec)).toBeNull();
    await setDeveloperModeEnabled(true);
    await setOpenRouterMonthlyScanCap(10);

    const fields = await getOpenRouterByokAnalyzerFields(dec);
    expect(fields).toMatchObject({
      openRouterByokKey: 'sk-or-v1-key',
      openRouterMonthlyCap: 10,
      openRouterScansUsed: 0,
    });
  });

  describe('testOpenRouterApiKey', () => {
    const realFetch = globalThis.fetch;
    afterEach(() => {
      globalThis.fetch = realFetch;
    });

    it('rejects an empty key without a network call', async () => {
      const fetchMock = jest.fn();
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      expect(await testOpenRouterApiKey('   ')).toEqual({ valid: false, error: 'API key is empty' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('accepts a valid key and reports the remaining credit', async () => {
      const fetchMock = jest.fn(
        async () =>
          new Response(JSON.stringify({ data: { limit_remaining: 4.2 } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const result = await testOpenRouterApiKey(' sk-or-v1-good ');
      expect(result).toEqual({ valid: true, status: 200, limitRemaining: 4.2 });
      const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(call[0]).toBe('https://openrouter.ai/api/v1/key');
      expect((call[1].headers as Record<string, string>).Authorization).toBe('Bearer sk-or-v1-good');
    });

    it('surfaces auth failures and network errors without throwing', async () => {
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ error: { message: 'No auth credentials found' } }), {
          status: 401,
        })) as unknown as typeof fetch;
      expect(await testOpenRouterApiKey('bad')).toEqual({
        valid: false,
        status: 401,
        error: 'No auth credentials found',
      });

      globalThis.fetch = (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch;
      expect(await testOpenRouterApiKey('bad')).toEqual({ valid: false, error: 'offline' });
    });
  });
});

/* -------------------------------------------------------------------------- */
/* Analyzer: direct OpenRouter BYOK                                           */
/* -------------------------------------------------------------------------- */

function sseData(payload: unknown): string {
  return `data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`;
}

function chunk(delta: Record<string, unknown>, finish: string | null = null) {
  return { id: 'gen-1', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] };
}

function textSse(text: string, size = 17): string {
  let out = sseData(chunk({ role: 'assistant', content: '' }));
  for (let i = 0; i < text.length; i += size) {
    out += sseData(chunk({ content: text.slice(i, i + size) }));
  }
  out += sseData(chunk({}, 'stop'));
  return out + sseData('[DONE]');
}

function toolCallSse(id: string, name: string, args: string): string {
  let out = sseData(
    chunk({
      role: 'assistant',
      content: null,
      tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: args.slice(0, 10) } }],
    }),
  );
  out += sseData(chunk({ tool_calls: [{ index: 0, function: { arguments: args.slice(10) } }] }));
  out += sseData(chunk({}, 'tool_calls'));
  return out + sseData('[DONE]');
}

function streamResponse(body: string, pieces = 23): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < body.length; i += pieces) {
        controller.enqueue(encoder.encode(body.slice(i, i + pieces)));
      }
      controller.close();
    },
  });
  return new Response(stream as unknown as BodyInit, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

const MCSPICY: SgFoodItem = {
  id: 'mcd_sg_mcspicy_001',
  name: 'McSpicy',
  aliases: ['mcspicy'],
  category: 'Burger',
  servingDesc: '1 burger (185 g)',
  servingGrams: 185,
  calories: 530,
  proteinG: 27,
  carbsG: 44,
  fatG: 27,
  sodiumMg: 1020,
  source: 'sg_chain',
  chainName: "McDonald's",
};

const FINAL_MEAL_JSON = JSON.stringify({
  title: 'McSpicy',
  mealType: 'lunch',
  items: [
    {
      name: 'McSpicy',
      matchedFoodId: MCSPICY.id,
      source: 'sg_chain',
      portionLabel: '1 burger (185 g)',
      portionMultiplier: 1,
      grams: 185,
      calories: 530,
      proteinG: 27,
      carbsG: 44,
      fatG: 27,
      sodiumMg: 1020,
      uncertaintyPct: 6,
      confidence: 0.95,
      reasoning: 'Exact chain menu match.',
    },
  ],
  totalCalories: 530,
  totalProteinG: 27,
  totalCarbsG: 44,
  totalFatG: 27,
  uncertaintyPct: 6,
  reasoning: 'Grounded.',
});

const noopDeps: ToolDependencies = {};

describe('analyzer: direct OpenRouter BYOK', () => {
  const baseInput = { text: 'mcspicy', mealType: 'lunch' as const, now: '2026-12-21T12:30:00+08:00' };

  it('streams directly from openrouter.ai with the user key, running the tool loop', async () => {
    const lookupChainMenu = jest.fn(async () => [MCSPICY]);
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit): Promise<Response> =>
      fetchMock.mock.calls.length === 1
        ? streamResponse(
            toolCallSse('call_1', 'lookup_chain_menu', '{"chain_name":"McDonald\'s","item_query":"McSpicy"}'),
          )
        : streamResponse(textSse(FINAL_MEAL_JSON)),
    );
    const onScan = jest.fn();
    const events: StreamEvent[] = [];

    const draft = await analyzeMealStream(
      baseInput,
      {
        mode: 'openrouter_paid',
        openRouterByokKey: ' sk-or-v1-user ',
        openRouterMonthlyCap: 150,
        openRouterScansUsed: 3,
        onOpenRouterByokScan: onScan,
        fetchImpl: fetchMock,
      },
      { lookupChainMenu },
      (e) => events.push(e),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(lookupChainMenu).toHaveBeenCalledWith("McDonald's", 'McSpicy');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-or-v1-user');
    expect(headers.Accept).toBe('text/event-stream');
    expect(headers.apikey).toBeUndefined(); // no Supabase involvement
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe('deepseek/deepseek-v4.1-flash');
    expect(body.stream).toBe(true);
    expect(Array.isArray(body.tools)).toBe(true);
    expect(body.mode).toBeUndefined();

    // Second request carries the tool result back.
    const body2 = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string);
    expect(body2.messages.some((m: { role: string }) => m.role === 'tool')).toBe(true);

    expect(draft.aiProvider).toBe('openrouter_paid');
    expect(draft.aiModel).toBe('deepseek/deepseek-v4.1-flash');
    expect(draft.totalCalories).toBe(530);
    expect(events.some((e) => e.type === 'tool_call')).toBe(true);
    expect(events.some((e) => e.type === 'token')).toBe(true);
    expect(events.at(-1)?.type).toBe('final_meal');
    expect(onScan).toHaveBeenCalledTimes(1);
  });

  it('honours a custom model and never touches the Supabase proxy', async () => {
    const fetchMock = jest.fn(async () => streamResponse(textSse(FINAL_MEAL_JSON)));
    const draft = await analyzeMealStream(
      baseInput,
      {
        mode: 'openrouter_paid',
        openRouterByokKey: 'sk-or-v1-user',
        openRouterModel: 'anthropic/claude-haiku-5.5',
        supabaseUrl: 'https://demo.supabase.co',
        fetchImpl: fetchMock,
      },
      noopDeps,
      () => undefined,
    );
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toContain('openrouter.ai');
    expect(JSON.parse(call[1].body as string).model).toBe('anthropic/claude-haiku-5.5');
    expect(draft.aiModel).toBe('anthropic/claude-haiku-5.5');
  });

  it('refuses before any network call once the monthly cap is reached', async () => {
    const fetchMock = jest.fn();
    const onScan = jest.fn();
    const events: StreamEvent[] = [];
    await expect(
      analyzeMealStream(
        baseInput,
        {
          mode: 'openrouter_paid',
          openRouterByokKey: 'sk-or-v1-user',
          openRouterMonthlyCap: 5,
          openRouterScansUsed: 5,
          onOpenRouterByokScan: onScan,
          fetchImpl: fetchMock as never,
        },
        noopDeps,
        (e) => events.push(e),
      ),
    ).rejects.toMatchObject({
      code: 'byok_monthly_cap_reached',
      quotaExceeded: true,
      provider: 'openrouter_byok',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(onScan).not.toHaveBeenCalled();
    expect(events.at(-1)?.type).toBe('error');
  });

  it('allows the last scan under the cap and does not count failed scans', async () => {
    const ok = jest.fn(async () => streamResponse(textSse(FINAL_MEAL_JSON)));
    const onScan = jest.fn();
    await analyzeMealStream(
      baseInput,
      {
        mode: 'openrouter_paid',
        openRouterByokKey: 'k',
        openRouterMonthlyCap: 5,
        openRouterScansUsed: 4,
        onOpenRouterByokScan: onScan,
        fetchImpl: ok,
      },
      noopDeps,
      () => undefined,
    );
    expect(onScan).toHaveBeenCalledTimes(1);

    const failing = jest.fn(
      async () => new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 }),
    );
    const onScan2 = jest.fn();
    await expect(
      analyzeMealStream(
        baseInput,
        { mode: 'openrouter_paid', openRouterByokKey: 'k', onOpenRouterByokScan: onScan2, fetchImpl: failing },
        noopDeps,
        () => undefined,
      ),
    ).rejects.toThrow(/rejected the API credentials/);
    expect(failing).toHaveBeenCalledTimes(1); // 401 never falls back
    expect(onScan2).not.toHaveBeenCalled();
  });

  it('falls back to google/gemini-3.5-flash-lite when the primary model is unavailable', async () => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit): Promise<Response> =>
      fetchMock.mock.calls.length === 1
        ? new Response(JSON.stringify({ error: { message: 'No endpoints found' } }), { status: 404 })
        : streamResponse(textSse(FINAL_MEAL_JSON)),
    );
    const draft = await analyzeMealStream(
      baseInput,
      { mode: 'openrouter_paid', openRouterByokKey: 'k', fetchImpl: fetchMock },
      noopDeps,
      () => undefined,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string).model).toBe(
      'deepseek/deepseek-v4.1-flash',
    );
    expect(JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string).model).toBe(
      'google/gemini-3.5-flash-lite',
    );
    expect(draft.aiModel).toBe('google/gemini-3.5-flash-lite');
  });

  it('surfaces the error when the fallback model also fails', async () => {
    const fetchMock = jest.fn(async () => new Response('{"error":{"message":"down"}}', { status: 503 }));
    await expect(
      analyzeMealStream(
        baseInput,
        { mode: 'openrouter_paid', openRouterByokKey: 'k', fetchImpl: fetchMock as never },
        noopDeps,
        () => undefined,
      ),
    ).rejects.toThrow(/OpenRouter error 503/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('still uses the Supabase proxy when no BYOK key is supplied', async () => {
    const fetchMock = jest.fn(async () => streamResponse(textSse(FINAL_MEAL_JSON)));
    await analyzeMealStream(
      baseInput,
      {
        mode: 'openrouter_paid',
        supabaseUrl: 'https://demo.supabase.co',
        supabaseAnonKey: 'anon',
        fetchImpl: fetchMock,
      },
      noopDeps,
      () => undefined,
    );
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe('https://demo.supabase.co/functions/v1/ai-analyze-proxy');
  });

  it('end-to-end: secureKeys quota fields drive the analyzer and persist the count', async () => {
    await setDeveloperModeEnabled(true);
    await setOpenRouterApiKey('sk-or-v1-e2e');
    await setOpenRouterMonthlyScanCap(1);

    const fetchMock = jest.fn(async () => streamResponse(textSse(FINAL_MEAL_JSON)));
    const fields = await getOpenRouterByokAnalyzerFields();
    expect(fields).not.toBeNull();
    await analyzeMealStream(
      baseInput,
      { mode: 'openrouter_paid', ...fields!, fetchImpl: fetchMock },
      noopDeps,
      () => undefined,
    );
    expect((await getOpenRouterQuotaStatus()).used).toBe(1);

    const next = await getOpenRouterByokAnalyzerFields();
    await expect(
      analyzeMealStream(
        baseInput,
        { mode: 'openrouter_paid', ...next!, fetchImpl: fetchMock },
        noopDeps,
        () => undefined,
      ),
    ).rejects.toMatchObject({ code: 'byok_monthly_cap_reached' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
