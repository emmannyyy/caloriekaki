/// <reference types="node" />
/// <reference types="jest" />
jest.mock('../convex/_generated/server', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').serverMock());
jest.mock('../convex/_generated/api', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').apiMock());
// The real checks, under a root of our own and the test's clock.
const mockRoot = { pem: '' };
jest.mock('../src/server/appAttest', () => {
  const real = jest.requireActual<typeof import('../src/server/appAttest')>('../src/server/appAttest');
  return {
    ...real,
    verifyAttestation: (proof: any, options: object) => real.verifyAttestation(proof, { ...options, rootPem: mockRoot.pem, now: new Date(Date.now()) }),
  };
});
jest.mock('../src/server/appleJws', () => ({
  ...jest.requireActual<typeof import('../src/server/appleJws')>('../src/server/appleJws'),
  verifyAppleJws: (jws: string) => JSON.parse(jws),
}));

import * as ai from '../convex/ai';
import * as attest from '../convex/attest';
import * as attestVerify from '../convex/attestVerify';
import * as core from '../convex/core';
import * as foods from '../convex/foods';
import * as httpModule from '../convex/http';
import { networkKey } from '../convex/limits';
import * as purchases from '../convex/purchases';
import schema from '../convex/schema';
import * as testers from '../convex/testers';
import { type AttestOptions, FakeApple, newKeys } from './support/fakeAppAttest';
import { FakeConvex } from './support/fakeConvex';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.parse('2026-12-26T01:00:00Z'); // 09:00 in Singapore
const TODAY = '2026-12-26';
const ref = (file: string, name: string) => ({ file, name });
const apple = new FakeApple(START);
mockRoot.pem = apple.rootPem;

let db: FakeConvex;
let clock = START;
let logged: jest.SpyInstance;
const realFetch = globalThis.fetch;
const realEnv = { ...process.env };

beforeEach(() => {
  clock = START;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  logged = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  db = new FakeConvex({ ai, attest, attestVerify, core, foods, http: httpModule as any, purchases, testers }, schema);
  process.env = { ...realEnv, OPENROUTER_API_KEY: 'or-key' };
  for (const key of Object.keys(process.env)) if (/^(APP_ATTEST|AI_|TOKEN_PASS|OPENCODE)/.test(key)) delete process.env[key];
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }], usage: { prompt_tokens: 4000, completion_tokens: 300 } }), {
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;
});
afterEach(() => {
  jest.restoreAllMocks();
  globalThis.fetch = realFetch;
  process.env = realEnv;
});

let phones = 0;
async function phone(deviceId = `device-${(phones += 1)}`): Promise<{ token: string; userKey: string }> {
  const response = await db.fetch('/auth/device-session', { body: { deviceId } });
  expect(response.status).toBe(200);
  return (await response.json()) as { token: string; userKey: string };
}
const profile = (userKey: string) => db.rows('profiles').find((row) => row.userKey === userKey)!;
const counter = (prefix: string) => db.rows('rate_limits').filter((row) => row.key.startsWith(prefix)).reduce((sum, row) => sum + row.count, 0);
const usage = async (token: string) => (await (await db.fetch('/auth/usage', { token })).json()) as Record<string, any>;
const challengeFor = async (token: string): Promise<string> => {
  const response = await db.fetch('/auth/attest/challenge', { token, body: {} });
  expect(response.status).toBe(200);
  return ((await response.json()) as { challenge: string }).challenge;
};
const send = async (token: string, challenge: string, options: Partial<AttestOptions> = {}, extra: object = {}) => {
  const made = apple.attest({ challenge, now: clock, ...options });
  const response = await db.fetch('/auth/attest', { token, body: { ...made, challenge, ...extra } });
  return { status: response.status, ...((await response.json()) as { ok?: boolean; proven?: boolean; reason?: string }) };
};
const reserve = (userKey: string, usd: number, network = 'n', extra: object = {}) =>
  db.runMutation(ref('ai', 'reserve'), { userKey, kind: 'chat', estimatedUsd: usd, network, ...extra });
const chat = (token: string) => db.fetch('/ai/chat', { token, body: { messages: [{ role: 'user', content: 'hello' }] } });
const status = () => db.runQuery(ref('ai', 'status'));
const refused = { status: 400, ok: false };

describe('a phone proving itself', () => {
  it('works once Apple vouches for it, and is remembered', async () => {
    const { token, userKey } = await phone();
    expect((await usage(token)).proven).toBe(false);
    const challenge = await challengeFor(token);
    expect(challenge).toMatch(/^[\w-]{43}$/);
    // Only a hash is kept.
    expect(JSON.stringify(db.tables)).not.toContain(challenge);
    expect(await send(token, challenge)).toEqual({ status: 200, ok: true, proven: true });
    expect((await usage(token)).proven).toBe(true);
    expect(profile(userKey)).toMatchObject({ attestedAt: clock, attestKeyHash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(db.rows('attest_challenges')).toHaveLength(0);
  });

  it('gives a different challenge every time', async () => {
    const { token } = await phone();
    expect(await challengeFor(token)).not.toBe(await challengeFor(token));
  });

  it('can use a challenge once, whether or not the first try worked', async () => {
    const [good, bad] = [await phone(), await phone()];
    const first = await challengeFor(good.token);
    expect((await send(good.token, first)).ok).toBe(true);
    expect(await send(good.token, first)).toMatchObject({ ...refused, reason: 'bad_challenge' });

    const second = await challengeFor(bad.token);
    expect(await send(bad.token, second, { counter: 1 })).toMatchObject({ ...refused, reason: 'not_accepted' });
    expect(await send(bad.token, second)).toMatchObject({ ...refused, reason: 'bad_challenge' });
    expect((await usage(bad.token)).proven).toBe(false);
  });

  it('can’t send the same challenge twice at once', async () => {
    const { token } = await phone();
    const challenge = await challengeFor(token);
    const results = await Promise.all([send(token, challenge), send(token, challenge)]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 400]);
  });

  it('has 5 minutes', async () => {
    const { token } = await phone();
    const [early, late] = [await challengeFor(token), await challengeFor(token)];
    clock += 5 * MINUTE;
    expect(await send(token, late)).toMatchObject({ ...refused, reason: 'bad_challenge' });
    clock -= 1;
    expect((await send(token, early)).ok).toBe(true);
  });

  it('can’t use someone else’s challenge, or use it up for them', async () => {
    const [mine, theirs] = [await phone(), await phone()];
    const challenge = await challengeFor(theirs.token);
    expect(await send(mine.token, challenge)).toMatchObject({ ...refused, reason: 'bad_challenge' });
    expect(await send(mine.token, 'made-up')).toMatchObject({ ...refused, reason: 'bad_challenge' });
    expect((await send(theirs.token, challenge)).ok).toBe(true);
  });

  it('can’t send an answer made for another challenge', async () => {
    const { token } = await phone();
    const [one, two] = [await challengeFor(token), await challengeFor(token)];
    expect(await send(token, two, { challenge: one })).toMatchObject({ ...refused, reason: 'not_accepted' });
    expect(logged).toHaveBeenCalledWith('Attestation refused:', 'wrong nonce');
  });

  it('can’t share its key with another account', async () => {
    const keys = newKeys();
    const [first, second] = [await phone(), await phone()];
    expect((await send(first.token, await challengeFor(first.token), { keys })).ok).toBe(true);
    expect(await send(second.token, await challengeFor(second.token), { keys })).toMatchObject({ ...refused, reason: 'key_in_use' });
    expect((await usage(second.token)).proven).toBe(false);
    expect((await send(second.token, await challengeFor(second.token))).ok).toBe(true);
  });

  it('gives a shared key to one account when both ask at once', async () => {
    const keys = newKeys();
    const people = await Promise.all([phone(), phone()]);
    const challenges = await Promise.all(people.map(({ token }) => challengeFor(token)));
    const results = await Promise.all(people.map(({ token }, i) => send(token, challenges[i], { keys })));
    expect(results.map((result) => result.reason ?? 'ok').sort()).toEqual(['key_in_use', 'ok']);
  });

  it('is fine with two launches at once', async () => {
    const { token, userKey } = await phone();
    const challenges = [await challengeFor(token), await challengeFor(token)];
    const results = await Promise.all(challenges.map((challenge) => send(token, challenge)));
    expect(results.map((result) => result.ok)).toEqual([true, true]);
    expect(profile(userKey).attestedAt).toBe(clock);
    expect((await status()).attestedToday).toBe(1);
  });

  it('gets 10 challenges an hour', async () => {
    const { token } = await phone();
    for (let i = 0; i < 10; i += 1) await challengeFor(token);
    const response = await db.fetch('/auth/attest/challenge', { token, body: {} });
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ reason: 'rate_limited' });
    expect((await db.fetch('/auth/attest/challenge', { token: (await phone()).token, body: {} })).status).toBe(200);
    clock += HOUR;
    await challengeFor(token);
  });

  it('needs the phone’s own token', async () => {
    const { token } = await phone();
    const agent = ((await (await db.fetch('/api/tokens', { token, body: {} })).json()) as { token: string }).token;
    for (const path of ['/auth/attest/challenge', '/auth/attest']) {
      expect((await db.fetch(path, { body: {} })).status).toBe(401);
      expect((await db.fetch(path, { token: agent, body: {} })).status).toBe(403);
    }
  });

  it('refuses malformed and oversized bodies without using up the challenge', async () => {
    const { token } = await phone();
    const challenge = await challengeFor(token);
    for (const body of ['{oops', [], {}, { keyId: 1, attestation: 'a', challenge }, { keyId: 'k', attestation: 'a' }, { keyId: 'k'.repeat(101), attestation: 'a', challenge }]) {
      expect((await db.fetch('/auth/attest', { token, body })).status).toBe(400);
    }
    expect((await db.fetch('/auth/attest', { token, body: { keyId: 'k', challenge, attestation: 'A'.repeat(24_000) } })).status).toBe(413);
    expect((await send(token, challenge)).ok).toBe(true);
  });

  it('answers rubbish politely', async () => {
    const { token } = await phone();
    for (const attestation of ['', '!!!', 'AAAA', 'o2NmbXRv', '/'.repeat(20_000)]) {
      expect(await send(token, await challengeFor(token), {}, { attestation })).toMatchObject({ ...refused, reason: 'not_accepted' });
    }
  });

  it('accepts builds run from Xcode only where staging says so', async () => {
    const { token } = await phone();
    const development = { aaguid: 'appattestdevelop' };
    expect((await send(token, await challengeFor(token), development)).reason).toBe('not_accepted');
    process.env.APP_ATTEST_ALLOW_DEVELOPMENT = '1';
    expect((await send(token, await challengeFor(token), development)).ok).toBe(true);
  });

  it('stays proven after deleting everything, and on a new phone with the same account', async () => {
    const { token, userKey } = await phone('same');
    await send(token, await challengeFor(token));
    expect((await db.fetch('/api/account', { method: 'DELETE', token })).status).toBe(200);
    const again = await phone('same');
    expect(again.userKey).toBe(userKey);
    expect((await usage(again.token)).proven).toBe(true);
  });

  it('leaves no old challenges behind', async () => {
    const { token } = await phone();
    await challengeFor(token);
    clock += 4 * MINUTE;
    await db.runMutation(ref('ai', 'cleanUp'));
    expect(db.rows('attest_challenges')).toHaveLength(1);
    clock += 2 * MINUTE;
    await db.runMutation(ref('ai', 'cleanUp'));
    expect(db.rows('attest_challenges')).toHaveLength(0);
  });
});

describe('who counts as proven', () => {
  const claim = async (token: string, environment: string) => {
    const transaction = { bundleId: 'com.emmannyyy.caloriekaki', productId: 'caloriekaki.pro.monthly', environment, originalTransactionId: `t-${token}`, expiresDate: clock + 30 * DAY, signedDate: clock };
    await db.fetch('/billing/apple', { token, body: { transactions: [JSON.stringify(transaction)] } });
  };

  it('includes anyone Apple sold something to, test purchases too', async () => {
    const [sandbox, paid] = [await phone(), await phone()];
    await claim(sandbox.token, 'Sandbox');
    await claim(paid.token, 'Production');
    expect([(await usage(sandbox.token)).proven, (await usage(paid.token)).proven]).toEqual([true, true]);
    expect((await reserve(sandbox.userKey, 0.4)).allowed).toBe(true);
    expect([counter(`ai:pool:${TODAY}:trial`), counter(`ai:pool:${TODAY}:unproven`)]).toEqual([0.4, 0]);
    // It was the purchase that counted, not the phone.
    clock += 31 * DAY;
    expect((await usage(sandbox.token)).proven).toBe(false);
  });

  it('adds only `proven` to the usage reply', async () => {
    const { token } = await phone();
    expect(Object.keys(await usage(token)).sort()).toEqual(
      ['tier', 'trialActive', 'trialExpiresAt', 'spendCapUsd', 'spendUsedUsd', 'remainingUsd', 'onboardingPlansUsed', 'photosLeftToday', 'proven'].sort(),
    );
  });
});

describe('the pools', () => {
  const pool = (name: string) => counter(`ai:pool:${TODAY}:${name}:`);
  const drain = async (userKey: string, network: string, usd = 0.05) => {
    for (;;) {
      const result = await reserve(userKey, usd, network);
      if (!result.allowed) return result.reason as string;
      clock += 5_000;
    }
  };

  it('split the trials’ total, without changing it', () => {
    expect(ai.budgets()).toEqual({ trial: 4, unproven: 1, pro: 15, tester: 5 });
    for (const total of ['0', '0.5', '1', '2', '4', '8', '20', '100']) {
      process.env.AI_DAILY_BUDGET_USD = total;
      const { trial, unproven, pro } = ai.budgets();
      expect(trial + unproven + pro).toBeCloseTo(Number(total), 6);
      expect(Math.min(trial, unproven, pro)).toBeGreaterThanOrEqual(0);
    }
    process.env.AI_DAILY_BUDGET_USD = '20';
    process.env.AI_UNPROVEN_DAILY_BUDGET_USD = '9';
    expect(ai.budgets()).toMatchObject({ trial: 0, unproven: 5, pro: 15 });
  });

  it('100 made-up accounts on 50 networks can’t touch what real phones have', async () => {
    for (let i = 0; i < 100; i += 1) await drain(`fake-${i}`, `198.51.100.${i % 50}`);
    expect(pool('unproven')).toBeGreaterThan(0.9);
    expect(pool('unproven')).toBeLessThanOrEqual(1);
    expect([pool('trial'), pool('pro')]).toEqual([0, 0]);
    expect(await reserve('fake-new', 0.05, 'elsewhere')).toMatchObject({ allowed: false, reason: 'busy_today', status: 503 });

    // Even on a network they have used up.
    db.ip = '198.51.100.3';
    const { token } = await phone();
    expect((await chat(token)).status).toBe(503);
    expect((await send(token, await challengeFor(token))).ok).toBe(true);
    expect((await chat(token)).status).toBe(200);
  });

  it('holds when they all ask at once', async () => {
    const results = await Promise.all(Array.from({ length: 100 }, (_, i) => reserve(`fake-${i}`, 0.09, `198.51.100.${i % 50}`)));
    expect(results.filter((result) => result.allowed)).toHaveLength(8);
    expect(pool('unproven')).toBeCloseTo(0.72, 6);
    expect(pool('trial')).toBe(0);
  });

  it('real phones can’t use up the small pool either', async () => {
    for (let i = 0; i < 60; i += 1) {
      db.prove(`real-${i}`);
      await drain(`real-${i}`, `net-${i}`);
    }
    expect(pool('trial')).toBeGreaterThan(3.8);
    expect(pool('unproven')).toBe(0);
    expect((await reserve('old-build', 0.05, 'home')).allowed).toBe(true);
  });

  it('limits an unproven account, network and /48', async () => {
    expect(await drain('one', 'a')).toBe('daily_limit');
    expect(counter('ai:unproven_net:')).toBeCloseTo(0.2, 6);
    expect(await drain('two', 'a')).toBe('busy_today');
    expect(counter('ai:unproven_net:')).toBeCloseTo(0.25, 6);

    clock += DAY;
    for (let i = 0; i < 6; i += 1) await drain(`six-${i}`, networkKey(`2001:db8:1:${i}::1`));
    expect(counter('ai:unproven_wide:')).toBeCloseTo(0.5, 6);
    expect(counter('ai:net:')).toBe(0);
    // Proven phones keep their own limits.
    db.prove('real');
    expect(await drain('real', 'a')).toBe('daily_limit');
    expect(counter('ai:net:')).toBeCloseTo(0.5, 6);
  });

  it('leaves the second half for networks that have hardly used any', async () => {
    expect((await reserve('busy', 0.11, 'office')).allowed).toBe(true);
    for (let i = 0; pool('unproven') < 0.5; i += 1) await reserve(`fake-${i}`, 0.05, `net-${i}`);
    expect((await reserve('busy', 0.01, 'office')).reason).toBe('busy_today');
    expect((await reserve('quiet', 0.05, 'home')).allowed).toBe(true);
  });

  it('serves people on older builds on a normal day', async () => {
    const people: Array<{ token: string }> = [];
    for (let i = 0; i < 20; i += 1) {
      db.ip = `203.0.113.${i}`;
      people.push(await phone());
    }
    const bad: number[] = [];
    for (let round = 0; round < 8; round += 1) {
      clock += HOUR;
      await Promise.all(
        people.map(async ({ token }, i) => {
          db.ip = `203.0.113.${i}`;
          const { status: code } = await chat(token);
          if (code !== 200) bad.push(code);
        }),
      );
    }
    expect(bad).toEqual([]);
  });

  it('fits the largest request into every share of the small pool', () => {
    const image = { type: 'image_url', image_url: { url: 'x' } };
    const largest = httpModule.estimateRequestUsd({ messages: [{ role: 'user', content: [{ type: 'text', text: '饭'.repeat(90_000) }, image, image, image, image] }], maxTokens: 2500, hasVision: true });
    for (const total of ['2', '4', '8', '20']) {
      process.env.AI_DAILY_BUDGET_USD = total;
      const { unproven } = ai.budgets();
      expect(unproven / ai.sharesIn(unproven)).toBeGreaterThan(largest);
    }
    expect(largest).toBeLessThan(ai.UNPROVEN_ACCOUNT_DAILY_USD);
  });

  it('settles into the pool a call came from, even if the phone was proven meanwhile', async () => {
    const held = await reserve('someone', 0.1);
    db.prove('someone');
    await db.runMutation(ref('ai', 'settle'), { reservationId: held.reservationId, usd: 0.01, failed: false });
    expect([pool('unproven'), counter('ai:unproven_net:'), pool('trial')]).toEqual([0.01, 0.01, 0]);
  });

  it('are in ai:status, with today’s new accounts', async () => {
    const [real, old] = [await phone(), await phone()];
    await send(real.token, await challengeFor(real.token));
    await chat(real.token);
    await chat(old.token);
    expect(await status()).toMatchObject({
      pools: { trial: { usedUsd: expect.any(Number), limitUsd: 4 }, unproven: { usedUsd: expect.any(Number), limitUsd: 1 } },
      trialNetworks: { count: 1, limitUsd: 0.75 },
      unprovenNetworks: { count: 1, limitUsd: 0.25 },
      newPhonesToday: 2,
      newPhonesByProof: { attested: 1, unproven: 1 },
      attestedToday: 1,
    });
    expect((await status()).pools.unproven.usedUsd).toBeGreaterThan(0);
    // Tomorrow the older one updates.
    clock += DAY;
    await send(old.token, await challengeFor(old.token));
    expect(await status()).toMatchObject({ newPhonesByProof: { attested: 0, unproven: 0 }, attestedToday: 1 });
  });
});

describe('the off switch', () => {
  it('goes back to one pool, with everyone proven', async () => {
    process.env.APP_ATTEST_OFF = '1';
    expect(ai.budgets()).toEqual({ trial: 5, unproven: 0, pro: 15, tester: 5 });
    const { token, userKey } = await phone();
    expect((await usage(token)).proven).toBe(true);
    expect((await reserve(userKey, 0.4)).allowed).toBe(true);
    expect([counter('ai:pool:2026-12-26:trial'), counter('ai:pool:2026-12-26:unproven')]).toEqual([0.4, 0]);
    process.env.APP_ATTEST_OFF = '';
    expect((await usage(token)).proven).toBe(false);
  });
});
