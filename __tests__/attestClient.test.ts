/// <reference types="node" />
/// <reference types="jest" />
jest.mock('../convex/_generated/server', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').serverMock());
jest.mock('../convex/_generated/api', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').apiMock());
const mockRoot = { pem: '' };
jest.mock('../src/server/appAttest', () => {
  const real = jest.requireActual<typeof import('../src/server/appAttest')>('../src/server/appAttest');
  return {
    ...real,
    verifyAttestation: (proof: any, options: object) => real.verifyAttestation(proof, { ...options, rootPem: mockRoot.pem, now: new Date(Date.now()) }),
  };
});
const mockKeychain = new Map<string, { value: string; access?: number }>();
const mockLock = { on: false };
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 0,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: async (key: string) => {
    if (mockLock.on) throw new Error('locked');
    return mockKeychain.get(key)?.value ?? null;
  },
  setItemAsync: async (key: string, value: string, options?: { keychainAccessible?: number }) => void mockKeychain.set(key, { value, access: options?.keychainAccessible }),
  deleteItemAsync: async (key: string) => void mockKeychain.delete(key),
}));
const mockNative: { module: object | null } = { module: null };
jest.mock('expo', () => ({ requireOptionalNativeModule: (name: string) => (name === 'AppAttest' ? mockNative.module : null) }));

import { createHash, randomBytes, type KeyObject } from 'node:crypto';
import * as ai from '../convex/ai';
import * as attest from '../convex/attest';
import * as attestVerify from '../convex/attestVerify';
import * as core from '../convex/core';
import * as foods from '../convex/foods';
import * as httpModule from '../convex/http';
import * as purchases from '../convex/purchases';
import schema from '../convex/schema';
import * as testers from '../convex/testers';
import { sha256, sha256Base64 } from '../src/services/sha256';
import { FakeApple, newKeys } from './support/fakeAppAttest';
import { FakeConvex } from './support/fakeConvex';

const HOUR = 3_600_000;
const START = Date.parse('2026-12-26T01:00:00Z');
const apple = new FakeApple(START);
mockRoot.pem = apple.rootPem;

let clock = START;
let db: FakeConvex;
/** Paths our server was asked for. */
let asked: string[] = [];
let offline = false;
/** Changes how our server answers. */
let answer: ((path: string) => Response | undefined) | null = null;
const fetchImpl = async (url: string, init: RequestInit = {}) => {
  if (offline) throw new Error('offline');
  const path = new URL(url).pathname;
  asked.push(path);
  const token = /^Bearer (\S+)/.exec((init.headers as Record<string, string>)?.Authorization ?? '')?.[1];
  return answer?.(path) ?? (await db.fetch(path, { method: init.method, token, body: init.body as string | undefined }));
};

/** Stands in for the Secure Enclave and Apple's servers. */
class Phone {
  isReal = true;
  /** What attestKey throws next. */
  problem: string | null = null;
  generated = 0;
  attested: string[] = [];
  private keys = new Map<string, { publicKey: KeyObject; privateKey: KeyObject }>();
  private spent = new Set<string>();
  isSupported = () => this.isReal;
  generateKey = async () => {
    this.generated += 1;
    const keys = newKeys();
    const { keyId } = apple.attest({ challenge: '', keys, now: clock });
    this.keys.set(keyId, keys);
    return keyId;
  };
  attestKey = async (keyId: string, hash: string) => {
    this.attested.push(keyId);
    if (this.problem) throw Object.assign(new Error('no'), { code: `ERR_APP_ATTEST_${this.problem}` });
    if (!this.keys.has(keyId) || this.spent.has(keyId)) throw Object.assign(new Error('no'), { code: 'ERR_APP_ATTEST_INVALID_KEY' });
    this.spent.add(keyId);
    return apple.attest({ challengeHash: Buffer.from(hash, 'base64'), keys: this.keys.get(keyId)!, now: clock, category: 4 }).attestation;
  };
  /** Reinstalled or restored: the keys stay behind. */
  loseKeys() {
    this.keys.clear();
  }
}

/** The app being opened: nothing in memory, everything in the keychain. */
async function launch() {
  let app!: { cloud: typeof import('../src/services/cloudSession'); attest: typeof import('../src/services/appAttest') };
  await jest.isolateModulesAsync(async () => {
    app = { cloud: await import('../src/services/cloudSession'), attest: await import('../src/services/appAttest') };
  });
  const open = async () => {
    const usage = await app.cloud.fetchCloudUsage(undefined, { fetchImpl });
    if (usage) await app.attest.proveThisPhone(usage, { fetchImpl });
    return usage;
  };
  return { ...app, open };
}
const open = async () => (await launch()).open();
const startTrial = async () => (await launch()).cloud.ensureCloudSession(undefined, { fetchImpl });
const profile = () => db.rows('profiles')[0];
const attestCalls = () => asked.filter((path) => path.startsWith('/auth/attest')).length;
let device: Phone;

beforeEach(() => {
  clock = START;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  db = new FakeConvex({ ai, attest, attestVerify, core, foods, http: httpModule as any, purchases, testers }, schema);
  mockKeychain.clear();
  mockLock.on = false;
  asked = [];
  offline = false;
  answer = null;
  device = new Phone();
  mockNative.module = device;
});
afterEach(() => jest.restoreAllMocks());

describe('SHA-256', () => {
  it('matches Node’s', () => {
    for (const size of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
      const data = randomBytes(size);
      expect(Buffer.from(sha256(data)).toString('hex')).toBe(createHash('sha256').update(data).digest('hex'));
    }
    for (let i = 0; i < 100; i += 1) {
      const text = randomBytes(32).toString('base64url');
      expect(sha256Base64(text)).toBe(createHash('sha256').update(text).digest('base64'));
    }
  });
});

describe('proving this phone', () => {
  it('works from start to finish, once', async () => {
    await startTrial();
    expect((await open())?.proven).toBe(false);
    expect(profile().attestedAt).toBe(clock);
    // Nothing is left to keep.
    expect([mockKeychain.has('app_attest_key_id'), mockKeychain.has('app_attest_tries')]).toEqual([false, false]);
    asked = [];
    expect((await open())?.proven).toBe(true);
    expect(asked).toEqual(['/auth/usage']);
    expect(device.generated).toBe(1);
  });

  it('never makes an account to do it with', async () => {
    const { attest: service, open: again } = await launch();
    expect(await again()).toBeNull();
    await service.proveThisPhone({ proven: false }, { fetchImpl });
    expect(asked).toEqual([]);
    expect(db.rows('profiles')).toHaveLength(0);
  });

  it('doesn’t bring back a session that was just deleted', async () => {
    await startTrial();
    db.tables.api_tokens = [];
    await (await launch()).attest.proveThisPhone({ proven: false }, { fetchImpl });
    expect(asked.filter((path) => path === '/auth/device-session')).toHaveLength(1);
    expect(device.generated).toBe(0);
  });

  it('does nothing in builds and on phones that can’t, or with an older server', async () => {
    await startTrial();
    mockNative.module = null;
    await open();
    device.isReal = false;
    mockNative.module = device;
    await open();
    device.isReal = true;
    await (await launch()).attest.proveThisPhone({}, { fetchImpl });
    expect(attestCalls()).toBe(0);
    // And that doesn't use up a try.
    expect(mockKeychain.has('app_attest_tries')).toBe(false);
  });

  it('tries at most once each time the app opens', async () => {
    await startTrial();
    device.problem = 'SERVER_UNAVAILABLE';
    const app = await launch();
    await Promise.all([app.open(), app.open(), app.open()]);
    clock += 5 * HOUR;
    await app.open();
    expect(device.attested).toHaveLength(1);
  });

  it('keeps the same key while Apple can’t be reached, and waits longer each time', async () => {
    await startTrial();
    device.problem = 'SERVER_UNAVAILABLE';
    await open();
    expect(mockKeychain.get('app_attest_key_id')?.access).toBe(6);
    clock += HOUR - 1;
    await open();
    expect(device.attested).toHaveLength(1);
    clock += 1;
    await open();
    expect(device.attested).toHaveLength(2);
    clock += 2 * HOUR - 1;
    await open();
    expect(device.attested).toHaveLength(2);
    clock += 1;
    device.problem = null;
    await open();
    expect(profile().attestedAt).toBe(clock);
    expect(device.generated).toBe(1);
    expect(new Set(device.attested).size).toBe(1);
  });

  it('makes a new key the next time when the old one is no good', async () => {
    await startTrial();
    device.problem = 'SERVER_UNAVAILABLE';
    await open();
    // Reinstalled, or the backup went onto this phone again.
    device.loseKeys();
    device.problem = null;
    clock += HOUR;
    await open();
    expect(profile().attestedAt).toBeUndefined();
    expect(mockKeychain.has('app_attest_key_id')).toBe(false);
    await open();
    expect(profile().attestedAt).toBe(clock);
    expect(device.generated).toBe(2);
  });

  it('drops the key after any other problem, and waits', async () => {
    await startTrial();
    device.problem = 'FAILED';
    await open();
    expect(mockKeychain.has('app_attest_key_id')).toBe(false);
    await open();
    expect(device.attested).toHaveLength(1);
  });

  it('tries at most 3 times a day', async () => {
    await startTrial();
    device.problem = 'INVALID_KEY';
    for (let i = 0; i < 6; i += 1) await open();
    expect(device.attested).toHaveLength(3);
    clock += 24 * HOUR - 1;
    await open();
    expect(device.attested).toHaveLength(3);
    clock += 1;
    await open();
    expect(device.attested).toHaveLength(4);
  });

  it('isn’t held up by a clock that was wrong', async () => {
    await startTrial();
    device.problem = 'SERVER_UNAVAILABLE';
    clock += 400 * 24 * HOUR;
    const usage = { proven: false };
    await (await launch()).attest.proveThisPhone(usage, { fetchImpl });
    clock = START + HOUR;
    device.problem = null;
    await open();
    expect(profile().attestedAt).toBe(clock);
  });

  it('starts over with a new key when our server refuses, or can’t answer', async () => {
    await startTrial();
    answer = (path) => (path === '/auth/attest' ? new Response('{}', { status: 500 }) : undefined);
    await open();
    expect(mockKeychain.has('app_attest_key_id')).toBe(false);
    answer = null;
    clock += HOUR;
    await open();
    expect(profile().attestedAt).toBe(clock);
    expect(device.generated).toBe(2);
  });

  it('makes no key when there is no challenge to answer', async () => {
    await startTrial();
    const { attest: service } = await launch();
    offline = true;
    await service.proveThisPhone({ proven: false }, { fetchImpl });
    offline = false;
    clock += HOUR;
    for (const reply of [new Response('{}', { status: 429 }), new Response('{}'), new Response('oops')]) {
      mockKeychain.delete('app_attest_tries');
      answer = (path) => (path === '/auth/attest/challenge' ? reply : undefined);
      await open();
    }
    expect(device.generated).toBe(0);
  });

  it('says nothing and saves nothing when the keychain is locked', async () => {
    await startTrial();
    const { attest: service } = await launch();
    mockLock.on = true;
    await expect(service.proveThisPhone({ proven: false }, { fetchImpl })).resolves.toBeUndefined();
    expect(attestCalls()).toBe(0);
  });

  it('is fine with two launches racing', async () => {
    await startTrial();
    const [one, two] = [await launch(), await launch()];
    await Promise.all([one.open(), two.open()]);
    expect(profile().attestedAt).toBe(clock);
    expect((await open())?.proven).toBe(true);
  });

  it('has nothing to do after deleting everything', async () => {
    await startTrial();
    await open();
    const app = await launch();
    expect(await app.cloud.deleteCloudData({ fetchImpl })).toBe(true);
    // Everything but the device id goes.
    for (const key of [...mockKeychain.keys()]) if (key !== 'cloud_device_id') mockKeychain.delete(key);
    await startTrial();
    expect((await open())?.proven).toBe(true);
    expect(device.generated).toBe(1);
  });

  it('works on a new phone that wasn’t proven before', async () => {
    await startTrial();
    device.problem = 'SERVER_UNAVAILABLE';
    await open();
    // Only what may leave the phone moves with it.
    for (const [key, { access }] of [...mockKeychain]) if (access === 6) mockKeychain.delete(key);
    device = new Phone();
    mockNative.module = device;
    await startTrial();
    await open();
    expect(profile().attestedAt).toBe(clock);
    expect(db.rows('profiles')).toHaveLength(1);
  });
});
