/// <reference types="jest" />
/// <reference types="node" />
jest.mock('../convex/_generated/server', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').serverMock());
jest.mock('../convex/_generated/api', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').apiMock());
// Keep Apple JWS mocked identically to backendSecurity.test.ts to verify iOS still works untouched.
jest.mock('../src/server/appleJws', () => ({
  ...jest.requireActual<typeof import('../src/server/appleJws')>('../src/server/appleJws'),
  verifyAppleJws: (jws: string) => JSON.parse(jws),
}));

import * as ai from '../convex/ai';
import * as core from '../convex/core';
import * as foods from '../convex/foods';
import * as httpModule from '../convex/http';
import * as purchases from '../convex/purchases';
import schema from '../convex/schema';
import * as testers from '../convex/testers';
import {
  APP_PACKAGE_NAME,
  clearGoogleCaches,
  GOOGLE_PLAY_CERTS_URL,
  GOOGLE_PLAY_OAUTH_TOKEN_URL,
  googleObfuscatedAccountId,
  googleTransactionId,
  readGoogleSubscription,
} from '../src/server/googlePlay';
import { FakeConvex } from './support/fakeConvex';

const DAY = 86_400_000;
const START = Date.parse('2026-12-25T04:00:00Z');
const RTDN_AUDIENCE = 'https://pleasant-schnauzer-634.convex.site/billing/google-notifications';
const RTDN_EMAIL = 'otterly-rtdn@test-project.iam.gserviceaccount.com';
const API_EMAIL = 'otterly-play@test-project.iam.gserviceaccount.com';
const PRO_MONTHLY = 'caloriekaki.pro.monthly';
const PRO_ANNUAL = 'caloriekaki.pro.annual';

const realFetch = globalThis.fetch;
const realEnv = { ...process.env };

let db: FakeConvex;
let clock = START;
let serviceAccountJson = '';
let oidcKeyPair: CryptoKeyPair;
let oidcWrongKeyPair: CryptoKeyPair;
let oidcPublicJwk: JsonWebKey & { kid: string; alg: string; use: string };
let rotatedKeyPair: CryptoKeyPair;
let rotatedPublicJwk: JsonWebKey & { kid: string; alg: string; use: string };
let certsResponse: { keys: Array<JsonWebKey & { kid: string; alg: string; use: string }> };
let googleApiReplies: Record<string, () => Response>;
let googleApiCalls: string[] = [];
let certFetches = 0;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const b64url = (data: Buffer | string) => Buffer.from(data).toString('base64url');

const derToPem = (der: ArrayBuffer, label: string) => {
  const b64 = Buffer.from(der).toString('base64');
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
};

async function signJwt(
  privateKey: CryptoKey,
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): Promise<string> {
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, Buffer.from(body));
  return `${body}.${b64url(Buffer.from(sig))}`;
}

async function makeOidcJwt(
  overrides: {
    alg?: string;
    kid?: string;
    iss?: string;
    aud?: string;
    email?: string;
    email_verified?: boolean;
    exp?: number;
    iat?: number;
    key?: CryptoKey;
  } = {},
): Promise<string> {
  const nowSec = Math.floor(clock / 1000);
  return signJwt(
    overrides.key ?? oidcKeyPair.privateKey,
    { alg: overrides.alg ?? 'RS256', typ: 'JWT', kid: overrides.kid ?? 'kid-1' },
    {
      iss: overrides.iss ?? 'https://accounts.google.com',
      aud: overrides.aud ?? RTDN_AUDIENCE,
      email: overrides.email ?? RTDN_EMAIL,
      email_verified: overrides.email_verified ?? true,
      iat: overrides.iat ?? nowSec - 10,
      exp: overrides.exp ?? nowSec + 300,
    },
  );
}

const makePubSubBody = (notification: Record<string, unknown>) => ({
  message: {
    data: Buffer.from(JSON.stringify(notification)).toString('base64'),
    messageId: 'msg-1',
    publishTime: new Date(clock).toISOString(),
  },
  subscription: 'projects/test/subscriptions/rtdn',
});

const makeSubV2 = (overrides: Record<string, unknown> = {}) => ({
  kind: 'androidpublisher#subscriptionPurchaseV2',
  subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
  lineItems: [
    {
      productId: PRO_MONTHLY,
      expiryTime: new Date(clock + 30 * DAY).toISOString(),
    },
  ],
  ...overrides,
});

let phoneCounter = 0;
async function phone(deviceId = `android-dev-${(phoneCounter += 1)}`): Promise<{ token: string; userKey: string }> {
  const res = await db.fetch('/auth/device-session', { body: { deviceId } });
  expect(res.status).toBe(200);
  return (await res.json()) as { token: string; userKey: string };
}

const usage = async (token: string) => (await (await db.fetch('/auth/usage', { token })).json()) as Record<string, any>;
const claimGoogle = (token: string, tokens: string[], extra: Record<string, unknown> = {}) =>
  db.fetch('/billing/google', { token, body: { tokens, ...extra } });
const pushRtdn = async (notification: Record<string, unknown>, jwt?: string | null) =>
  db.fetch('/billing/google-notifications', {
    headers: jwt === null ? {} : { Authorization: `Bearer ${jwt ?? (await makeOidcJwt())}` },
    body: makePubSubBody(notification),
  });

beforeAll(async () => {
  const gen = () =>
    crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    );
  const serviceKey = await gen();
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', serviceKey.privateKey);
  serviceAccountJson = JSON.stringify({
    client_email: API_EMAIL,
    private_key: derToPem(pkcs8, 'PRIVATE KEY'),
  });

  oidcKeyPair = await gen();
  oidcWrongKeyPair = await gen();
  rotatedKeyPair = await gen();
  oidcPublicJwk = { ...(await crypto.subtle.exportKey('jwk', oidcKeyPair.publicKey)), kid: 'kid-1', alg: 'RS256', use: 'sig' };
  rotatedPublicJwk = { ...(await crypto.subtle.exportKey('jwk', rotatedKeyPair.publicKey)), kid: 'kid-2', alg: 'RS256', use: 'sig' };
});

beforeEach(() => {
  clock = START;
  clearGoogleCaches();
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  db = new FakeConvex({ ai, core, foods, http: httpModule as any, purchases, testers }, schema);
  certsResponse = { keys: [oidcPublicJwk] };
  googleApiReplies = {};
  googleApiCalls = [];
  certFetches = 0;

  process.env = {
    ...realEnv,
    OPENROUTER_API_KEY: 'or-key',
    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: serviceAccountJson,
    GOOGLE_PLAY_RTDN_AUDIENCE: RTDN_AUDIENCE,
    GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL: RTDN_EMAIL,
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === GOOGLE_PLAY_OAUTH_TOKEN_URL) {
      expect(init?.method).toBe('POST');
      const body = String(init?.body ?? '');
      expect(body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
      return json({ access_token: 'google-access-tok', expires_in: 3600 });
    }
    if (url === GOOGLE_PLAY_CERTS_URL) {
      certFetches += 1;
      return json(certsResponse, 200, { 'cache-control': 'public, max-age=3600' });
    }
    const prefix = `/applications/${encodeURIComponent(APP_PACKAGE_NAME)}/purchases/subscriptionsv2/tokens/`;
    const idx = url.indexOf(prefix);
    if (idx !== -1) {
      const token = decodeURIComponent(url.slice(idx + prefix.length));
      googleApiCalls.push(token);
      const reply = googleApiReplies[token];
      return reply ? reply() : json({ error: 'not found' }, 404);
    }
    return json({ choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }] });
  }) as unknown as typeof fetch;
});

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.fetch = realFetch;
  process.env = realEnv;
});

describe('Google Play server unconfigured behavior', () => {
  it('reports disabled and returns 503 when Google credentials are absent', async () => {
    delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
    delete process.env.GOOGLE_PLAY_RTDN_AUDIENCE;
    delete process.env.GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL;

    const statusRes = await db.fetch('/billing/google/status', { method: 'GET' });
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({ enabled: false });

    const { token } = await phone();
    const claimRes = await claimGoogle(token, ['tok-1']);
    expect(claimRes.status).toBe(503);
    expect(await claimRes.json()).toMatchObject({ ok: false, configured: false, pro: false, reason: 'not_configured' });

    const notifyRes = await pushRtdn({ packageName: APP_PACKAGE_NAME, testNotification: {} });
    expect(notifyRes.status).toBe(503);
    expect(await notifyRes.json()).toMatchObject({ ok: false, reason: 'not_configured' });
  });

  it('reports enabled when Google and its notifications are configured', async () => {
    const statusRes = await db.fetch('/billing/google/status', { method: 'GET' });
    expect(await statusRes.json()).toEqual({ enabled: true });
  });

  it.each(['GOOGLE_PLAY_RTDN_AUDIENCE', 'GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL'])('stays off without %s, because refunds would never arrive', async (missing) => {
    delete process.env[missing];
    expect(await (await db.fetch('/billing/google/status', { method: 'GET' })).json()).toEqual({ enabled: false });
    const { token, userKey } = await phone();
    googleApiReplies['real-monthly'] = () => json(makeSubV2());
    const claimRes = await claimGoogle(token, ['real-monthly']);
    expect(claimRes.status).toBe(503);
    expect(await claimRes.json()).toMatchObject({ configured: false, pro: false, reason: 'not_configured' });
    expect(await db.runAction({ file: 'purchases', name: 'claimGoogle' }, { userKey, tokens: ['real-monthly'] })).toMatchObject({ pro: false, reason: 'not_configured' });
    expect(db.rows('purchases')).toHaveLength(0);
  });
});

describe('Google Play subscription states and validation', () => {
  it('requires authentication and ignores spoofed client fields', async () => {
    expect((await db.fetch('/billing/google', { body: { tokens: ['t'] } })).status).toBe(401);

    const { token } = await phone();
    googleApiReplies['real-monthly'] = () => json(makeSubV2());
    const res = await claimGoogle(token, ['real-monthly'], {
      productId: PRO_ANNUAL,
      price: 0,
      expiresAt: clock + 999 * DAY,
      subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pro: true, expiresAt: clock + 30 * DAY });
    expect(db.rows('purchases')[0]).toMatchObject({
      store: 'google',
      productId: PRO_MONTHLY,
      expiresAt: clock + 30 * DAY,
      sandbox: false,
      storeState: 'SUBSCRIPTION_STATE_ACTIVE',
    });
  });

  it('rejects wrong package, wrong product, and unknown state', async () => {
    expect(await readGoogleSubscription(makeSubV2({ packageName: 'com.evil.app' }), 't1', clock)).toEqual({
      status: 'ignored',
      reason: 'wrong_package',
    });
    expect(
      await readGoogleSubscription(
        makeSubV2({ lineItems: [{ productId: 'gems.pack', expiryTime: new Date(clock + DAY).toISOString() }] }),
        't2',
        clock,
      ),
    ).toEqual({ status: 'ignored', reason: 'wrong_product' });
    expect(await readGoogleSubscription(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_FUTURE_THING' }), 't3', clock)).toEqual({
      status: 'ignored',
      reason: 'unknown_state',
    });

    const { token } = await phone();
    googleApiReplies['wrong-pkg'] = () => json(makeSubV2({ packageName: 'com.other.app' }));
    googleApiReplies['wrong-prod'] = () =>
      json(makeSubV2({ lineItems: [{ productId: 'coins', expiryTime: new Date(clock + DAY).toISOString() }] }));
    expect(await (await claimGoogle(token, ['wrong-pkg', 'wrong-prod'])).json()).toEqual({ pro: false, expiresAt: 0 });
    expect((await usage(token)).tier).toBe('byok_free');
  });

  it('does not unlock Pro for PENDING or PENDING_PURCHASE_CANCELED', async () => {
    const { token } = await phone();
    googleApiReplies['tok-pend'] = () => json({ kind: 'androidpublisher#subscriptionPurchaseV2', subscriptionState: 'SUBSCRIPTION_STATE_PENDING', lineItems: [{ productId: PRO_MONTHLY }] });
    expect(await (await claimGoogle(token, ['tok-pend'])).json()).toEqual({ pro: false, expiresAt: 0, pending: true });
    expect((await usage(token)).tier).toBe('byok_free');

    googleApiReplies['tok-pend-cancel'] = () => json(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED' }));
    expect(await (await claimGoogle(token, ['tok-pend-cancel'])).json()).toEqual({ pro: false, expiresAt: 0 });
    expect((await usage(token)).tier).toBe('byok_free');
  });

  it('keeps the plan someone already pays for when a switch is never paid', async () => {
    const { token } = await phone();
    googleApiReplies['tok-keep'] = () => json(makeSubV2({ lineItems: [{ productId: PRO_MONTHLY, expiryTime: new Date(clock + 20 * DAY).toISOString() }] }));
    expect((await (await claimGoogle(token, ['tok-keep'])).json()).pro).toBe(true);

    clock += 1000;
    googleApiReplies['tok-unpaid'] = () =>
      json(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED', linkedPurchaseToken: 'tok-keep', lineItems: [{ productId: PRO_ANNUAL, expiryTime: new Date(clock).toISOString() }] }));
    expect((await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'tok-unpaid', notificationType: 20 } })).status).toBe(200);
    expect((await usage(token)).tier).toBe('paid_pro');
    await claimGoogle(token, ['tok-unpaid']);
    expect((await usage(token)).tier).toBe('paid_pro');
  });

  it('keeps access during CANCELED (future expiry) and IN_GRACE_PERIOD, drops on ON_HOLD, PAUSED, EXPIRED and revoked', async () => {
    const { token } = await phone();
    const graceEnd = clock + 5 * DAY;

    googleApiReplies['tok-life'] = () => json(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_CANCELED', lineItems: [{ productId: PRO_MONTHLY, expiryTime: new Date(clock + 10 * DAY).toISOString() }] }));
    expect(await (await claimGoogle(token, ['tok-life'])).json()).toEqual({ pro: true, expiresAt: clock + 10 * DAY });

    clock += 1000;
    googleApiReplies['tok-life'] = () =>
      json(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', lineItems: [{ productId: PRO_MONTHLY, expiryTime: new Date(graceEnd).toISOString() }] }));
    expect(await (await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'tok-life', notificationType: 6 } })).status).toBe(200);
    expect((await usage(token)).tier).toBe('paid_pro');
    expect(db.rows('purchases')[0].graceEndsAt).toBe(graceEnd);

    // Moving to ON_HOLD must clear graceEndsAt immediately.
    clock += 1000;
    googleApiReplies['tok-life'] = () =>
      json(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_ON_HOLD', lineItems: [{ productId: PRO_MONTHLY, expiryTime: new Date(graceEnd).toISOString() }] }));
    await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'tok-life', notificationType: 5 } });
    expect((await usage(token)).tier).toBe('byok_free');
    expect(db.rows('purchases')[0].graceEndsAt).toBeUndefined();

    // Recovery -> ACTIVE, then PAUSED drops Pro immediately.
    clock += 1000;
    googleApiReplies['tok-life'] = () => json(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE' }));
    await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'tok-life', notificationType: 1 } });
    expect((await usage(token)).tier).toBe('paid_pro');

    clock += 1000;
    googleApiReplies['tok-life'] = () => json(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_PAUSED' }));
    await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'tok-life', notificationType: 10 } });
    expect((await usage(token)).tier).toBe('byok_free');

    // EXPIRED with revocationContext marks revoked: true.
    clock += 1000;
    googleApiReplies['tok-life'] = () =>
      json(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED', revocationContext: { fullRefund: {} } }));
    await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'tok-life', notificationType: 12 } });
    expect((await usage(token)).tier).toBe('byok_free');
    expect(db.rows('purchases')[0].revoked).toBe(true);
  });

  it('gives Google test purchases the same small sandbox allowance on the trial pool', async () => {
    const { token, userKey } = await phone();
    googleApiReplies['tok-test'] = () => json(makeSubV2({ testPurchase: {} }));
    await claimGoogle(token, ['tok-test']);
    expect(await usage(token)).toMatchObject({ tier: 'paid_pro', spendCapUsd: 2 });
    await db.runMutation({ file: 'ai', name: 'reserve' }, { userKey, kind: 'chat', estimatedUsd: 0.5, network: 'n' });
    const trialSum = db.rows('rate_limits').filter((r) => r.key.startsWith('ai:pool:2026-12-25:trial')).reduce((s, r) => s + r.count, 0);
    const proSum = db.rows('rate_limits').filter((r) => r.key.startsWith('ai:pool:2026-12-25:pro')).reduce((s, r) => s + r.count, 0);
    expect([trialSum, proSum]).toEqual([0.5, 0]);
  });

  it('handles linkedPurchaseToken so upgrades revoke the old plan and carry owner/spend/moves', async () => {
    const a = await phone();
    const b = await phone();
    const obfuscated = await googleObfuscatedAccountId(a.userKey);
    googleApiReplies['tok-m'] = () =>
      json(makeSubV2({ externalAccountIdentifiers: { obfuscatedExternalAccountId: obfuscated } }));
    await claimGoogle(a.token, ['tok-m']);
    // Simulate spending on the monthly plan.
    db.rows('purchases')[0].allowanceStartedAt = clock;
    db.rows('purchases')[0].aiSpendUsd = 3.5;
    // Also record one move to B and back.
    await claimGoogle(b.token, ['tok-m']);
    await claimGoogle(a.token, ['tok-m']);

    // Upgrade via RTDN arriving before the phone claims the new annual token.
    clock += 5000;
    googleApiReplies['tok-y'] = () =>
      json(
        makeSubV2({
          linkedPurchaseToken: 'tok-m',
          lineItems: [{ productId: PRO_ANNUAL, expiryTime: new Date(clock + 365 * DAY).toISOString() }],
        }),
      );
    await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'tok-y', notificationType: 2 } });

    const oldId = await googleTransactionId('tok-m');
    const newId = await googleTransactionId('tok-y');
    const oldRow = db.rows('purchases').find((r) => r.originalTransactionId === oldId)!;
    const newRow = db.rows('purchases').find((r) => r.originalTransactionId === newId)!;
    expect(oldRow.revoked).toBe(true);
    expect(oldRow.storeState).toBe('SUPERSEDED');
    expect(oldRow.graceEndsAt).toBeUndefined();
    expect(newRow.revoked).toBe(false);
    expect(newRow.userKey).toBe(a.userKey);
    expect(newRow.aiSpendUsd).toBe(3.5);
    expect(newRow.moves?.length).toBeGreaterThan(0);
    expect((await usage(a.token)).tier).toBe('paid_pro');
    expect((await usage(b.token)).tier).toBe('byok_free');

    // Old monthly token replayed later cannot resurrect the replaced plan.
    clock += 1000;
    expect((await (await claimGoogle(b.token, ['tok-m'])).json()).pro).toBe(false);
    expect((await usage(b.token)).tier).toBe('byok_free');
  });

  it('does not revoke the rightful owner plan when a linked upgrade transfer exceeds the 3-phone cap', async () => {
    const phones = [await phone(), await phone(), await phone(), await phone(), await phone()];
    googleApiReplies['cap-old'] = () => json(makeSubV2());
    for (const p of phones.slice(0, 4)) expect((await (await claimGoogle(p.token, ['cap-old'])).json()).pro).toBe(true);

    clock += 1000;
    googleApiReplies['cap-new'] = () =>
      json(makeSubV2({ linkedPurchaseToken: 'cap-old', lineItems: [{ productId: PRO_ANNUAL, expiryTime: new Date(clock + 365 * DAY).toISOString() }] }));
    const blocked = await (await claimGoogle(phones[4].token, ['cap-new'])).json();
    expect(blocked).toMatchObject({ pro: false, reason: 'too_many_phones' });
    expect((await usage(phones[3].token)).tier).toBe('paid_pro');
    expect((await usage(phones[4].token)).tier).toBe('byok_free');
    const oldRow = db.rows('purchases').find((r) => r.originalTransactionId !== undefined && r.userKey === phones[3].userKey);
    expect(oldRow?.revoked).toBe(false);
  });

  it('prevents token replay from unlocking multiple accounts and enforces 3-phone move cap', async () => {
    const phones = [await phone(), await phone(), await phone(), await phone(), await phone()];
    googleApiReplies['shared-tok'] = () => json(makeSubV2());

    expect((await (await claimGoogle(phones[0].token, ['shared-tok'])).json()).pro).toBe(true);
    // Moving to phone 1 removes Pro from phone 0 (never both live).
    expect((await (await claimGoogle(phones[1].token, ['shared-tok'])).json()).pro).toBe(true);
    expect((await usage(phones[0].token)).tier).toBe('byok_free');
    expect((await usage(phones[1].token)).tier).toBe('paid_pro');

    expect((await (await claimGoogle(phones[2].token, ['shared-tok'])).json()).pro).toBe(true);
    expect((await (await claimGoogle(phones[3].token, ['shared-tok'])).json()).pro).toBe(true);
    const refused = await (await claimGoogle(phones[4].token, ['shared-tok'])).json();
    expect(refused).toMatchObject({ pro: false, reason: 'too_many_phones' });
    expect((await usage(phones[3].token)).tier).toBe('paid_pro');
    expect((await usage(phones[4].token)).tier).toBe('byok_free');
  });

  it('rate limits repeated /billing/google claims', async () => {
    const { token } = await phone();
    googleApiReplies['rate-tok'] = () => json(makeSubV2());
    for (let i = 0; i < 20; i += 1) await claimGoogle(token, ['rate-tok']);
    expect((await claimGoogle(token, ['rate-tok'])).status).toBe(429);
  });
});

describe('Google Play RTDN Pub/Sub verification', () => {
  it('rejects missing, forged, wrong-issuer, wrong-aud, wrong-email, unverified, expired and wrong-alg OIDC tokens', async () => {
    const notif = { packageName: APP_PACKAGE_NAME, testNotification: {} };
    expect((await pushRtdn(notif, null)).status).toBe(401);
    expect((await pushRtdn(notif, await makeOidcJwt({ key: oidcWrongKeyPair.privateKey }))).status).toBe(401);
    expect((await pushRtdn(notif, await makeOidcJwt({ iss: 'https://evil.example' }))).status).toBe(401);
    expect((await pushRtdn(notif, await makeOidcJwt({ aud: 'https://wrong.example/hook' }))).status).toBe(401);
    expect((await pushRtdn(notif, await makeOidcJwt({ email: 'attacker@evil.iam.gserviceaccount.com' }))).status).toBe(401);
    expect((await pushRtdn(notif, await makeOidcJwt({ email_verified: false }))).status).toBe(401);
    expect((await pushRtdn(notif, await makeOidcJwt({ exp: Math.floor(clock / 1000) - 1 }))).status).toBe(401);
    expect((await pushRtdn(notif, await makeOidcJwt({ alg: 'HS256' }))).status).toBe(401);

    const valid = await makeOidcJwt();
    const [h, , s] = valid.split('.');
    const tampered = `${h}.${b64url(JSON.stringify({ iss: 'https://accounts.google.com', aud: RTDN_AUDIENCE, email: RTDN_EMAIL, email_verified: true, exp: Math.floor(clock / 1000) + 9999, iat: Math.floor(clock / 1000) }))}.${s}`;
    expect((await pushRtdn(notif, tampered)).status).toBe(401);
    expect(googleApiCalls).toHaveLength(0);
  });

  it('rejects wrong package in notification, handles test/key-rotation/duplicates/out-of-order and retries on 500', async () => {
    expect((await pushRtdn({ packageName: 'com.other.app', testNotification: {} })).status).toBe(400);
    expect((await pushRtdn({ packageName: APP_PACKAGE_NAME, testNotification: {} })).status).toBe(200);

    // Key rotation: unknown kid triggers one cert refresh.
    certsResponse = { keys: [oidcPublicJwk, rotatedPublicJwk] };
    googleApiReplies['rot-tok'] = () => json(makeSubV2());
    const rotatedJwt = await makeOidcJwt({ kid: 'kid-2', key: rotatedKeyPair.privateKey });
    expect((await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'rot-tok' } }, rotatedJwt)).status).toBe(200);
    expect(certFetches).toBeGreaterThanOrEqual(2);

    // Duplicate delivery is idempotent and always re-reads Google.
    const beforeCalls = googleApiCalls.length;
    expect((await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'rot-tok' } }, rotatedJwt)).status).toBe(200);
    expect(googleApiCalls.length).toBe(beforeCalls + 1);

    // Out-of-order older read cannot overwrite newer revoked state.
    const { token } = await phone();
    googleApiReplies['order-tok'] = () => json(makeSubV2());
    await claimGoogle(token, ['order-tok']);
    clock += 5000;
    googleApiReplies['order-tok'] = () => json(makeSubV2({ subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED', revocationContext: { fullRefund: {} } }));
    await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'order-tok' } }, rotatedJwt);
    expect((await usage(token)).tier).toBe('byok_free');
    // Simulate an older notification read with an earlier timestamp.
    await db.runMutation({ file: 'core', name: 'applyPurchase' }, {
      originalTransactionId: await googleTransactionId('order-tok'),
      productId: PRO_MONTHLY,
      expiresAt: clock + 30 * DAY,
      revoked: false,
      sandbox: false,
      signedAt: clock - 10_000,
      clearGrace: true,
      store: 'google',
    });
    expect((await usage(token)).tier).toBe('byok_free');

    // Transient Google 500 returns 500 so Pub/Sub retries.
    googleApiReplies['flaky-tok'] = () => json({ error: 'boom' }, 500);
    expect((await pushRtdn({ packageName: APP_PACKAGE_NAME, subscriptionNotification: { purchaseToken: 'flaky-tok' } }, rotatedJwt)).status).toBe(500);
  });

  it('keeps iOS Apple receipts and legacy purchase rows working unchanged', async () => {
    const { token, userKey } = await phone('ios-dev-1');
    const appleReceipt = JSON.stringify({
      bundleId: APP_PACKAGE_NAME,
      productId: PRO_MONTHLY,
      environment: 'Production',
      originalTransactionId: 'apple-999',
      expiresDate: clock + 30 * DAY,
      signedDate: clock,
    });
    const res = await db.fetch('/billing/apple', { token, body: { transactions: [appleReceipt] } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ pro: true, expiresAt: clock + 30 * DAY });
    expect((await usage(token)).tier).toBe('paid_pro');

    // Legacy row without store field continues to work.
    const legacy = await phone('ios-dev-2');
    db.rows('profiles').find((p) => p.userKey === legacy.userKey)!.tier = 'paid_pro';
    db.rows('profiles').find((p) => p.userKey === legacy.userKey)!.proExpiresAt = clock + DAY;
    db.rows('purchases').push({
      _id: 'purchases|legacy',
      _creationTime: 1,
      originalTransactionId: 'legacy-1',
      userKey: legacy.userKey,
      productId: PRO_MONTHLY,
      expiresAt: clock + DAY,
      revoked: false,
      sandbox: false,
      signedAt: 1,
    });
    expect((await usage(legacy.token)).tier).toBe('paid_pro');
    expect(userKey).not.toBe(legacy.userKey);
  });
});
