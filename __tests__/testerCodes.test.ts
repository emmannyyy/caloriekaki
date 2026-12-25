import { beforeEach, describe, expect, it } from '@jest/globals';
import { normalizeTesterCode } from '../convex/testerCode';
import { redeemTesterCode } from '../src/services/cloudSession';
import { clearAllSecureKeys, getCloudSessionToken, setCloudSessionToken, setCloudUserKey } from '../src/services/secureKeys';

const reply = (status: number, body: unknown) => async () =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

describe('tester codes', () => {
  beforeEach(async () => {
    await clearAllSecureKeys();
  });

  it('reads a code however it was typed', () => {
    expect(normalizeTesterCode(' kaki abcde–fghjk\n')).toBe('KAKIABCDEFGHJK');
  });

  it('says what went wrong in plain words', async () => {
    expect(await redeemTesterCode('x', 't', { fetchImpl: reply(200, { ok: true }) })).toBeNull();
    expect(await redeemTesterCode('x', 't', { fetchImpl: reply(400, { reason: 'not_found' }) })).toMatch(/didn’t work/);
    expect(await redeemTesterCode('x', 't', { fetchImpl: reply(400, { reason: 'too_many_phones' }) })).toMatch(/3 phones/);
    expect(await redeemTesterCode('x', 't', { fetchImpl: reply(500, {}) })).toMatch(/internet/);
  });

  it('refreshes the session on HTTP 401 and retries /auth/tester-code with the new token', async () => {
    await setCloudSessionToken('stale-token');
    await setCloudUserKey('user-1');

    const calls: Array<{ url: string; auth?: string }> = [];
    const fetchImpl = async (url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      calls.push({ url, auth });
      if (url.endsWith('/auth/tester-code') && auth === 'Bearer stale-token') {
        return { ok: false, status: 401, json: async () => ({ error: 'unauthorized' }) } as Response;
      }
      if (url.endsWith('/auth/device-session')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ token: 'fresh-token', userKey: 'user-1', tier: 'byok_free' }),
        } as Response;
      }
      if (url.endsWith('/auth/tester-code') && auth === 'Bearer fresh-token') {
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
      }
      return { ok: false, status: 500, json: async () => ({}) } as Response;
    };

    expect(await redeemTesterCode('KAKI1234', 'stale-token', { fetchImpl })).toBeNull();
    expect(calls).toHaveLength(3);
    expect(calls[0].url).toMatch(/\/auth\/tester-code$/);
    expect(calls[0].auth).toBe('Bearer stale-token');
    expect(calls[1].url).toMatch(/\/auth\/device-session$/);
    expect(calls[2].url).toMatch(/\/auth\/tester-code$/);
    expect(calls[2].auth).toBe('Bearer fresh-token');
    expect(await getCloudSessionToken()).toBe('fresh-token');
  });

  it('returns the offline error when HTTP 401 refresh fails', async () => {
    await setCloudSessionToken('stale-token');
    await setCloudUserKey('user-1');

    const calls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls.push(url);
      if (url.endsWith('/auth/tester-code')) {
        return { ok: false, status: 401, json: async () => ({ error: 'unauthorized' }) } as Response;
      }
      return { ok: false, status: 500, json: async () => ({ error: 'boom' }) } as Response;
    };

    expect(await redeemTesterCode('KAKI1234', 'stale-token', { fetchImpl })).toBe(
      'Couldn’t check the code. Check your internet and try again.',
    );
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatch(/\/auth\/tester-code$/);
    expect(calls[1]).toMatch(/\/auth\/device-session$/);
    expect(await getCloudSessionToken()).toBeNull();
  });
});
