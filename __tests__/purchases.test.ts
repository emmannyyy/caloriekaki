/// <reference types="node" />
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, sign, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readProPurchase, verifyAppleJws } from '../src/server/appleJws';
import { buildOffers, claimOnServer, PRO_ANNUAL, PRO_MONTHLY } from '../src/services/purchases';
import { clearAllSecureKeys, getCloudSessionToken, setCloudSessionToken, setCloudUserKey } from '../src/services/secureKeys';

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

/** Builds a stand-in for Apple's certificate chain, so real signatures get checked. */
describe('Apple receipts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ck-jws-'));
  const file = (name: string) => join(dir, name);
  const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
  const der = (name: string) => new X509Certificate(readFileSync(file(`${name}.pem`))).raw.toString('base64');
  let rootSha256 = '';

  const issue = (name: string, parent: string, ext: string) => {
    writeFileSync(file(`${name}.ext`), ext);
    openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${name}.key`);
    openssl('req', '-new', '-key', `${name}.key`, '-subj', `/CN=${name}`, '-out', `${name}.csr`);
    openssl('x509', '-req', '-in', `${name}.csr`, '-CA', `${parent}.pem`, '-CAkey', `${parent}.key`, '-set_serial', String(name.length + 10), '-days', '30', '-extfile', `${name}.ext`, '-out', `${name}.pem`);
  };
  const jws = (payload: object, leaf = 'leaf', intermediate = 'mid') => {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const body = `${part({ alg: 'ES256', x5c: [der(leaf), der(intermediate), der('root')] })}.${part(payload)}`;
    const key = createPrivateKey(readFileSync(file(`${leaf}.key`)));
    return `${body}.${sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  };

  beforeAll(() => {
    openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'root.key');
    openssl('req', '-x509', '-new', '-key', 'root.key', '-subj', '/CN=root', '-days', '30', '-out', 'root.pem');
    issue('mid', 'root', 'basicConstraints=critical,CA:TRUE\n1.2.840.113635.100.6.2.1=ASN1:NULL\n');
    issue('leaf', 'mid', 'basicConstraints=CA:FALSE\n1.2.840.113635.100.6.11.1=ASN1:NULL\n');
    issue('plain', 'mid', 'basicConstraints=CA:FALSE\n');
    rootSha256 = createHash('sha256').update(new X509Certificate(readFileSync(file('root.pem'))).raw).digest('hex');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('accepts a properly signed purchase', () => {
    expect(verifyAppleJws(jws({ productId: 'x' }), { rootSha256 })).toEqual({ productId: 'x' });
  });
  it('rejects anything not signed under Apple’s own root', () => {
    expect(() => verifyAppleJws(jws({ productId: 'x' }))).toThrow('untrusted root');
  });
  it('rejects edited contents, odd certificates and expired ones', () => {
    const [head, , signature] = jws({ expiresDate: 1 }).split('.');
    const edited = Buffer.from(JSON.stringify({ expiresDate: 9e12 })).toString('base64url');
    expect(() => verifyAppleJws(`${head}.${edited}.${signature}`, { rootSha256 })).toThrow('bad signature');
    expect(() => verifyAppleJws(jws({}, 'plain'), { rootSha256 })).toThrow('not an App Store certificate');
    expect(() => verifyAppleJws(jws({}), { rootSha256, now: new Date('2040-01-01') })).toThrow('not valid now');
    expect(() => verifyAppleJws('a.b', { rootSha256 })).toThrow('malformed');
  });
  it('reads only Otterly Fit subscriptions', () => {
    const tx = { bundleId: 'com.emmannyyy.caloriekaki', productId: PRO_ANNUAL, environment: 'Production', originalTransactionId: 7, expiresDate: 99, signedDate: 5 };
    expect(readProPurchase(tx)).toEqual({ originalTransactionId: '7', productId: PRO_ANNUAL, expiresAt: 99, revoked: false, sandbox: false, signedAt: 5 });
    expect(readProPurchase({ ...tx, revocationDate: 6 })?.revoked).toBe(true);
    expect(readProPurchase({ ...tx, bundleId: 'com.other' })).toBeNull();
    expect(readProPurchase({ ...tx, productId: 'gems' })).toBeNull();
    expect(readProPurchase({ ...tx, environment: 'Xcode' })).toBeNull();
  });
});

describe('offers', () => {
  const monthly = { id: PRO_MONTHLY, displayPrice: 'S$10.00', price: 10, currency: 'SGD' };
  const annual = { id: PRO_ANNUAL, displayPrice: 'S$60.00', price: 60, currency: 'SGD' };
  it('works out the yearly saving from real store prices', () => {
    const [year, month] = buildOffers([monthly, annual]);
    expect(year).toMatchObject({ period: 'year', price: 'S$60.00', saving: 50 });
    expect(year.perMonth).toBe('S$5.00');
    expect(month).toEqual({ id: PRO_MONTHLY, period: 'month', price: 'S$10.00' });
  });
  it('never claims a saving that isn’t there', () => {
    expect(buildOffers([annual])[0].saving).toBeUndefined();
    expect(buildOffers([monthly, { ...annual, price: 120 }])[0].saving).toBeUndefined();
    expect(buildOffers([])).toEqual([]);
  });
  it('treats a server problem as unknown, not as unpaid', async () => {
    const down = (async () => ({ ok: false })) as unknown as typeof fetch;
    expect(await claimOnServer(['x'], 't', down)).toBeNull();
  });
});

describe('claimOnServer 401 refresh', () => {
  beforeEach(async () => {
    await clearAllSecureKeys();
  });

  it('refreshes the session on HTTP 401 and retries /billing/apple with the new token', async () => {
    await setCloudSessionToken('stale-token');
    await setCloudUserKey('user-1');

    const calls: Array<{ url: string; auth?: string; hasSignal: boolean }> = [];
    const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      calls.push({ url, auth, hasSignal: Boolean(init?.signal) });
      if (url.endsWith('/billing/apple') && auth === 'Bearer stale-token') {
        return { ok: false, status: 401, json: async () => ({ error: 'unauthorized' }) } as Response;
      }
      if (url.endsWith('/auth/device-session')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ token: 'fresh-token', userKey: 'user-1', tier: 'byok_free' }),
        } as Response;
      }
      if (url.endsWith('/billing/apple') && auth === 'Bearer fresh-token') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ pro: true, expiresAt: 123456 }),
        } as Response;
      }
      return { ok: false, status: 500, json: async () => ({}) } as Response;
    }) as unknown as typeof fetch;

    const result = await claimOnServer(['tx-jws-1'], 'stale-token', fetchMock);
    expect(result).toEqual({ pro: true, expiresAt: 123456 });
    expect(calls).toHaveLength(3);
    expect(calls[0].url).toMatch(/\/billing\/apple$/);
    expect(calls[0].auth).toBe('Bearer stale-token');
    expect(calls[0].hasSignal).toBe(true);
    expect(calls[1].url).toMatch(/\/auth\/device-session$/);
    expect(calls[2].url).toMatch(/\/billing\/apple$/);
    expect(calls[2].auth).toBe('Bearer fresh-token');
    expect(await getCloudSessionToken()).toBe('fresh-token');
  });

  it('returns null when HTTP 401 refresh fails', async () => {
    await setCloudSessionToken('stale-token');
    await setCloudUserKey('user-1');

    const calls: string[] = [];
    const fetchMock = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/billing/apple')) {
        return { ok: false, status: 401, json: async () => ({ error: 'unauthorized' }) } as Response;
      }
      return { ok: false, status: 500, json: async () => ({ error: 'boom' }) } as Response;
    }) as unknown as typeof fetch;

    const result = await claimOnServer(['tx-jws-1'], 'stale-token', fetchMock);
    expect(result).toBeNull();
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatch(/\/billing\/apple$/);
    expect(calls[1]).toMatch(/\/auth\/device-session$/);
    expect(await getCloudSessionToken()).toBeNull();
  });
});
