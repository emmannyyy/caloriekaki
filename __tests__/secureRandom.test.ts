import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe('Item 1: strong random ids', () => {
  const g = globalThis as unknown as Record<string, unknown>;
  let originalExpoDescriptor: PropertyDescriptor | undefined;
  let originalCryptoDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalExpoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'expo');
    originalCryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  });

  afterEach(() => {
    if (originalExpoDescriptor) {
      Object.defineProperty(globalThis, 'expo', originalExpoDescriptor);
    } else {
      delete g.expo;
    }
    if (originalCryptoDescriptor) {
      Object.defineProperty(globalThis, 'crypto', originalCryptoDescriptor);
    } else {
      delete g.crypto;
    }
    jest.restoreAllMocks();
  });

  function setProp(name: 'expo' | 'crypto', value: unknown) {
    Object.defineProperty(globalThis, name, {
      value,
      configurable: true,
      writable: true,
    });
  }

  it('uses globalThis.expo.uuidv4 when available (native path)', async () => {
    const { secureUuid, secureDeviceId } = await import('../src/services/secureRandom');
    let n = 0;
    const nativeIds = [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
    ];
    setProp('expo', { uuidv4: () => nativeIds[n++] });
    setProp('crypto', undefined);

    expect(secureUuid()).toBe(nativeIds[0]);
    expect(secureDeviceId()).toBe(`ck_device_${nativeIds[1]}_${nativeIds[2]}`);
  });

  it('uses Web Crypto when expo.uuidv4 is absent and throws when no secure source exists', async () => {
    const { secureUuid } = await import('../src/services/secureRandom');
    setProp('expo', undefined);
    expect(secureUuid()).toMatch(UUID_V4_RE);

    // Fallback to crypto.getRandomValues when randomUUID is absent
    setProp('crypto', {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i += 1) arr[i] = (i * 17 + 3) & 0xff;
        return arr;
      },
    });
    expect(secureUuid()).toMatch(UUID_V4_RE);

    // Neither expo.uuidv4 nor crypto -> must throw, never call Math.random
    const mathRandomSpy = jest.spyOn(Math, 'random');
    setProp('crypto', undefined);
    expect(() => secureUuid()).toThrow(/secure random/i);
    expect(mathRandomSpy).not.toHaveBeenCalled();
  });

  it('ensureCloudSession joins two native uuids for a new device id and returns null if no secure source exists', async () => {
    const { ensureCloudSession } = await import('../src/services/cloudSession');
    const { clearAllSecureKeys, removeCloudDeviceId, getCloudDeviceId, setCloudDeviceId } = await import(
      '../src/services/secureKeys'
    );

    await clearAllSecureKeys();
    await removeCloudDeviceId();

    // No secure source -> "no session yet" (null), not a crash, nothing stored
    setProp('expo', undefined);
    setProp('crypto', undefined);
    const fetchMock = jest.fn(async () => new Response('{}', { status: 200 }));
    expect(await ensureCloudSession('https://example.test', { fetchImpl: fetchMock })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await getCloudDeviceId()).toBeNull();

    // Native expo.uuidv4 -> two uuids joined
    const ids = [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    ];
    let idx = 0;
    setProp('expo', { uuidv4: () => ids[idx++] });
    const sentBodies: string[] = [];
    const session = await ensureCloudSession('https://example.test', {
      fetchImpl: async (_url, init) => {
        sentBodies.push(String(init?.body ?? ''));
        return new Response(
          JSON.stringify({ token: 'ck_live_tok', userKey: 'u_1', tier: 'byok_free' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });
    expect(session?.token).toBe('ck_live_tok');
    const expectedId = `ck_device_${ids[0]}_${ids[1]}`;
    expect(await getCloudDeviceId()).toBe(expectedId);
    expect(JSON.parse(sentBodies[0]).deviceId).toBe(expectedId);

    // Existing legacy device id is preserved as-is
    await clearAllSecureKeys();
    await setCloudDeviceId('ck_device_legacy_existing');
    setProp('expo', undefined);
    setProp('crypto', undefined);
    const legacyBodies: string[] = [];
    const legacySession = await ensureCloudSession('https://example.test', {
      fetchImpl: async (_url, init) => {
        legacyBodies.push(String(init?.body ?? ''));
        return new Response(
          JSON.stringify({ token: 'ck_live_tok2', userKey: 'u_legacy', tier: 'byok_free' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });
    expect(legacySession?.userKey).toBe('u_legacy');
    expect(JSON.parse(legacyBodies[0]).deviceId).toBe('ck_device_legacy_existing');
  });

  it('shareSecret uses native secure source and never falls back to Math.random', async () => {
    const { shareSecret, clearTrainStore } = await import('../src/services/trainStore');
    await clearTrainStore();

    const mathRandomSpy = jest.spyOn(Math, 'random');
    setProp('expo', undefined);
    setProp('crypto', undefined);
    await expect(shareSecret()).rejects.toThrow(/secure random/i);
    expect(mathRandomSpy).not.toHaveBeenCalled();

    let n = 0;
    const ids = [
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    ];
    setProp('expo', { uuidv4: () => ids[n++] });
    const secret = await shareSecret();
    expect(secret).toContain(ids[0]);
    expect(secret).toContain(ids[1]);
    expect(mathRandomSpy).not.toHaveBeenCalled();
    // Second call returns the same persisted secret
    expect(await shareSecret()).toBe(secret);
  });

  it('physiqueVault filenames use native secure source and never fall back to Math.random', async () => {
    const { addPhysiqueEntry, wipePhysiqueVault } = await import('../src/services/physiqueVault');
    await wipePhysiqueVault();

    const mathRandomSpy = jest.spyOn(Math, 'random');
    setProp('expo', undefined);
    setProp('crypto', undefined);
    await expect(
      addPhysiqueEntry({ sourceUri: 'file:///tmp/photo.jpg', angle: 'front' }),
    ).rejects.toThrow(/secure random/i);
    expect(mathRandomSpy).not.toHaveBeenCalled();

    let n = 0;
    const ids = [
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      'ffffffff-ffff-4fff-8fff-ffffffffffff',
    ];
    setProp('expo', { uuidv4: () => ids[n++] });
    const entry = await addPhysiqueEntry({ sourceUri: 'file:///tmp/photo.jpg', angle: 'front' });
    expect(entry.id).toBe(ids[0]);
    expect(entry.localFilePath.endsWith(`${ids[1]}.jpg`)).toBe(true);
    expect(mathRandomSpy).not.toHaveBeenCalled();
    await wipePhysiqueVault();
  });
});
