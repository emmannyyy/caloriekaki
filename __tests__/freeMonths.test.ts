/// <reference types="jest" />
jest.mock('../convex/_generated/server', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').serverMock());
jest.mock('../convex/_generated/api', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').apiMock());
// A "receipt" here is just its contents. Real signatures are checked in purchases.test.ts.
jest.mock('../src/server/appleJws', () => ({
  ...jest.requireActual<typeof import('../src/server/appleJws')>('../src/server/appleJws'),
  verifyAppleJws: (jws: string) => JSON.parse(jws),
}));

import * as ai from '../convex/ai';
import * as core from '../convex/core';
import * as foods from '../convex/foods';
import * as httpModule from '../convex/http';
import * as purchases from '../convex/purchases';
import * as referrals from '../convex/referrals';
import schema from '../convex/schema';
import * as testers from '../convex/testers';
import { FakeConvex } from './support/fakeConvex';

const DAY = 86_400_000;
const MONTH = 30 * DAY;
const START = Date.parse('2026-12-26T04:00:00Z');

let db: FakeConvex;
let clock = START;
const realEnv = { ...process.env };

beforeEach(() => {
  clock = START;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  db = new FakeConvex({ ai, core, foods, http: httpModule as any, purchases, referrals, testers }, schema);
  process.env = { ...realEnv };
  delete process.env.APP_ATTEST_OFF;
});
afterEach(() => {
  jest.restoreAllMocks();
  process.env = realEnv;
});

type Person = { token: string; userKey: string };
async function phone(deviceId: string): Promise<Person> {
  const response = await db.fetch('/auth/device-session', { body: { deviceId } });
  expect(response.status).toBe(200);
  return (await response.json()) as Person;
}
const profile = (userKey: string) => db.rows('profiles').find((row) => row.userKey === userKey)!;
const status = async ({ token }: Person) => (await (await db.fetch('/api/referrals/status', { token })).json()) as Record<string, any>;
const usage = async ({ token }: Person) => (await (await db.fetch('/auth/usage', { token })).json()) as Record<string, any>;
async function claimMonth({ token }: Person) {
  const response = await db.fetch('/api/referrals/claim-month', { method: 'POST', token });
  return { status: response.status, body: (await response.json()) as Record<string, any> };
}
let friendsMade = 0;
/** Friends who joined with this person's code and finished their days. */
function bringFriends({ userKey }: Person, count: number, proven = true): string[] {
  return Array.from({ length: count }, () => {
    const friend = `friend_${(friendsMade += 1)}`;
    db.prove(friend);
    if (!proven) delete profile(friend).attestedAt;
    db.rows('referrals').push({
      _id: `referrals|f${friendsMade}`,
      _creationTime: clock + friendsMade / 1000,
      referrerUserKey: userKey,
      inviteeUserKey: friend,
      code: 'SEEDED',
      status: 'qualified',
      activeDays: ['2026-12-20', '2026-12-21', '2026-12-22'],
      rewardClams: 40,
      createdAt: clock,
      qualifiedAt: clock,
    });
    return friend;
  });
}
const receipt = (extra: object = {}) =>
  JSON.stringify({
    bundleId: 'com.emmannyyy.caloriekaki',
    productId: 'caloriekaki.pro.monthly',
    environment: 'Production',
    originalTransactionId: '1000',
    expiresDate: clock + 10 * DAY,
    signedDate: clock,
    ...extra,
  });
const buy = ({ token }: Person, extra?: object) => db.fetch('/billing/apple', { token, body: { transactions: [receipt(extra)] } });
const refund = () =>
  db.fetch('/billing/apple-notifications', {
    body: { signedPayload: JSON.stringify({ data: { signedTransactionInfo: receipt({ signedDate: clock + 1, revocationDate: clock }) } }) },
  });
const reserve = ({ userKey }: Person, estimatedUsd = 0.01) =>
  db.runMutation({ file: 'ai', name: 'reserve' }, { userKey, kind: 'chat', estimatedUsd, network: 'home' });
const pool = (name: string) =>
  db.rows('rate_limits').filter((row) => row.key.startsWith('ai:pool:') && row.key.includes(`:${name}:`)).reduce((sum, row) => sum + row.count, 0);

describe('earning free months', () => {
  it.each([
    [4, 0],
    [5, 1],
    [14, 2],
    [15, 3],
    [20, 3],
  ])('%i friends make %i months', async (friends, months) => {
    const me = await phone('me');
    bringFriends(me, friends);
    expect(await status(me)).toMatchObject({
      friendsPerMonth: 5,
      monthDays: 30,
      maxMonths: 3,
      qualifiedCount: friends,
      friendsCounted: friends,
      monthsEarned: months,
      monthsUsed: 0,
      monthsReady: months,
      rewardEndsAt: 0,
    });
  });

  it('doesn’t count friends still getting started', async () => {
    const me = await phone('me');
    bringFriends(me, 5);
    db.rows('referrals')[0].status = 'pending';
    expect(await status(me)).toMatchObject({ friendsCounted: 4, monthsReady: 0 });
    expect(await claimMonth(me)).toEqual({ status: 400, body: { ok: false, reason: 'none_ready' } });
  });

  it('counts a friend whose phone is proven later, and keeps counting them', async () => {
    const me = await phone('me');
    bringFriends(me, 4);
    const [late] = bringFriends(me, 1, false);
    expect(await status(me)).toMatchObject({ qualifiedCount: 5, bonusClamsEarned: 200, friendsCounted: 4, monthsReady: 0 });
    expect((await claimMonth(me)).body.reason).toBe('none_ready');
    db.prove(late);
    // Claiming checks too, without the status being read first.
    expect((await claimMonth(me)).body).toMatchObject({ ok: true, monthsUsed: 1 });
    delete profile(late).attestedAt;
    expect(await status(me)).toMatchObject({ friendsCounted: 5, monthsEarned: 1 });
  });

  it('doesn’t take a friend’s own free month as proof', async () => {
    const me = await phone('me');
    bringFriends(me, 4);
    const [friend] = bringFriends(me, 1, false);
    profile(friend).rewardEndsAt = clock + MONTH;
    expect((await status(me)).friendsCounted).toBe(4);
  });

  it('keeps a friend who deletes their data', async () => {
    const me = await phone('me');
    const [friend, unproven] = [...bringFriends(me, 1), ...bringFriends(me, 1, false)];
    for (const userKey of [friend, unproven]) await db.runMutation({ file: 'core', name: 'deleteUserData' }, { userKey });
    expect(await status(me)).toMatchObject({ qualifiedCount: 2, friendsCounted: 1 });
  });
});

describe('starting a free month', () => {
  it('gives Pro counts for 30 days with its own AI limits, then ends by itself', async () => {
    const me = await phone('me');
    const trialEnds = profile(me.userKey).trialExpiresAt;
    bringFriends(me, 5);
    const ends = START + MONTH;
    expect(await claimMonth(me)).toEqual({ status: 200, body: { ok: true, monthsUsed: 1, monthsReady: 0, rewardEndsAt: ends } });
    expect(await usage(me)).toMatchObject({ tier: 'paid_pro', trialActive: false, spendCapUsd: 3, spendUsedUsd: 0, photosLeftToday: 120, rewardEndsAt: ends });
    expect(profile(me.userKey).trialExpiresAt).toBe(trialEnds);

    expect((await reserve(me, 0.2)).allowed).toBe(true);
    // Counted with testers, and nothing taken from trials.
    expect([pool('pro'), pool('tester'), pool('trial'), pool('unproven')]).toEqual([0.2, 0.2, 0, 0]);
    expect((await reserve(me, 0.4)).reason).toBe('daily_limit');
    profile(me.userKey).aiSpendUsd = 2.95;
    expect((await reserve(me, 0.1)).reason).toBe('spend_cap_reached');

    clock = ends - 1;
    expect((await usage(me)).tier).toBe('paid_pro');
    clock = ends;
    const after = await usage(me);
    expect(after).toMatchObject({ tier: 'byok_free', trialActive: false });
    expect(after.rewardEndsAt).toBeUndefined();
    expect((await reserve(me)).reason).toBe('trial_expired');
  });

  it('can’t crowd out paying people', async () => {
    process.env.AI_TESTER_DAILY_BUDGET_USD = '0.2';
    const [me, payer] = [await phone('me'), await phone('payer')];
    bringFriends(me, 5);
    await claimMonth(me);
    await buy(payer);
    expect((await reserve(me, 0.15)).allowed).toBe(true);
    expect((await reserve(me, 0.15)).reason).toBe('busy_today');
    expect((await reserve(payer, 0.15)).allowed).toBe(true);
  });

  it('two claims at once use one month', async () => {
    const me = await phone('me');
    bringFriends(me, 5);
    const both = await Promise.all([claimMonth(me), claimMonth(me)]);
    expect(both.map((reply) => reply.status).sort()).toEqual([200, 400]);
    expect(profile(me.userKey)).toMatchObject({ rewardMonthsUsed: 1, rewardEndsAt: START + MONTH });
  });

  it('adds a second month on the end, with an AI allowance for each', async () => {
    const me = await phone('me');
    bringFriends(me, 10);
    await claimMonth(me);
    await reserve(me, 0.3);
    clock += 10 * DAY;
    expect((await claimMonth(me)).body).toMatchObject({ ok: true, monthsReady: 0, rewardEndsAt: START + 2 * MONTH });
    expect((await usage(me)).spendUsedUsd).toBe(0.3);
    clock = START + MONTH;
    expect(await usage(me)).toMatchObject({ tier: 'paid_pro', spendUsedUsd: 0 });
    clock = START + 2 * MONTH;
    expect((await usage(me)).tier).toBe('byok_free');
  });

  it('never gives a fourth', async () => {
    const me = await phone('me');
    bringFriends(me, 25);
    for (let i = 0; i < 3; i += 1) expect((await claimMonth(me)).status).toBe(200);
    expect((await claimMonth(me)).body.reason).toBe('none_ready');
    expect(await status(me)).toMatchObject({ monthsEarned: 3, monthsUsed: 3, monthsReady: 0, rewardEndsAt: START + 3 * MONTH });
  });

  it('is for the phone only, and stops after 10 tries a day', async () => {
    const me = await phone('me');
    expect((await db.fetch('/api/referrals/claim-month', { method: 'POST' })).status).toBe(401);
    const { token } = (await (await db.fetch('/api/tokens', { token: me.token, body: { label: 'Agent' } })).json()) as { token: string };
    expect((await db.fetch('/api/referrals/claim-month', { method: 'POST', token })).status).toBe(403);
    for (let i = 0; i < 10; i += 1) expect((await claimMonth(me)).status).toBe(400);
    expect(await claimMonth(me)).toEqual({ status: 429, body: { ok: false, reason: 'too_many_tries' } });
  });
});

describe('free months and other plans', () => {
  it('waits while they pay, and can be started after', async () => {
    const me = await phone('me');
    bringFriends(me, 5);
    await buy(me);
    expect(await claimMonth(me)).toEqual({ status: 400, body: { ok: false, reason: 'has_plan' } });
    expect(await status(me)).toMatchObject({ monthsUsed: 0, monthsReady: 1 });
    clock += 10 * DAY;
    expect((await claimMonth(me)).body).toMatchObject({ ok: true, rewardEndsAt: clock + MONTH });
  });

  it('waits while a tester code is on, and doesn’t show as a tester after', async () => {
    const me = await phone('me');
    bringFriends(me, 5);
    await db.runMutation({ file: 'testers', name: 'create' }, { name: 'Mei', codeHash: 'c' });
    await db.runMutation({ file: 'testers', name: 'redeem' }, { userKey: me.userKey, codeHash: 'c' });
    expect((await claimMonth(me)).body.reason).toBe('has_plan');
    clock += 90 * DAY;
    expect((await claimMonth(me)).body.ok).toBe(true);
    const now = await usage(me);
    expect(now).toMatchObject({ tier: 'paid_pro', spendCapUsd: 3 });
    expect(now.testerName).toBeUndefined();
  });

  it('older tester rows without an end date of their own are ended by it too', async () => {
    const me = await phone('me');
    bringFriends(me, 5);
    await db.runMutation({ file: 'testers', name: 'create' }, { name: 'Mei', codeHash: 'c' });
    await db.runMutation({ file: 'testers', name: 'redeem' }, { userKey: me.userKey, codeHash: 'c' });
    delete profile(me.userKey).testerExpiresAt;
    clock += 90 * DAY;
    await claimMonth(me);
    expect(await usage(me)).toMatchObject({ spendCapUsd: 3 });
  });

  it('switching a tester off leaves a running month alone', async () => {
    const me = await phone('me');
    bringFriends(me, 5);
    await claimMonth(me);
    await db.runMutation({ file: 'testers', name: 'create' }, { name: 'Mei', codeHash: 'c' });
    await db.runMutation({ file: 'testers', name: 'redeem' }, { userKey: me.userKey, codeHash: 'c' });
    expect(await usage(me)).toMatchObject({ spendCapUsd: 20, testerName: 'Mei' });
    await db.runMutation({ file: 'testers', name: 'setActive' }, { name: 'Mei', active: false });
    expect(await usage(me)).toMatchObject({ tier: 'paid_pro', spendCapUsd: 3, rewardEndsAt: START + MONTH });
  });

  it('a plan bought during a free month comes first, and the month is still there after', async () => {
    const me = await phone('me');
    bringFriends(me, 10);
    await claimMonth(me);
    clock += DAY;
    await buy(me);
    const paying = await usage(me);
    expect(paying).toMatchObject({ tier: 'paid_pro', spendCapUsd: 20 });
    expect(paying.rewardEndsAt).toBeUndefined();
    expect(await status(me)).toMatchObject({ monthsUsed: 1, monthsReady: 1, rewardEndsAt: START + MONTH });
    // The plan runs out without a word from Apple.
    clock += 10 * DAY;
    expect(await usage(me)).toMatchObject({ tier: 'paid_pro', spendCapUsd: 3, rewardEndsAt: START + MONTH });
    expect((await claimMonth(me)).body).toMatchObject({ ok: true, rewardEndsAt: START + 2 * MONTH });
  });

  it('a refund goes back to the free month, then to nothing', async () => {
    const me = await phone('me');
    bringFriends(me, 5);
    await claimMonth(me);
    await buy(me);
    expect((await refund()).status).toBe(200);
    expect(await usage(me)).toMatchObject({ tier: 'paid_pro', spendCapUsd: 3, rewardEndsAt: START + MONTH });
    clock = START + MONTH;
    expect((await usage(me)).tier).toBe('byok_free');
  });

  it('leaves Pro that was given by hand alone', async () => {
    const me = await phone('me');
    bringFriends(me, 5);
    profile(me.userKey).tier = 'paid_pro';
    expect((await claimMonth(me)).body.reason).toBe('has_plan');
    expect(await usage(me)).toMatchObject({ spendCapUsd: 1 });
  });
});

describe('deleting and starting again', () => {
  it('keeps the months used, and new friends count on from there', async () => {
    const me = await phone('me');
    bringFriends(me, 10);
    await claimMonth(me);
    await claimMonth(me);
    expect((await db.fetch('/api/account', { method: 'DELETE', token: me.token })).status).toBe(200);
    const again = await phone('me');
    expect(again.userKey).toBe(me.userKey);
    expect(await status(again)).toMatchObject({ friendsCounted: 0, monthsEarned: 2, monthsUsed: 2, monthsReady: 0 });
    // Deleting twice changes nothing more.
    await db.fetch('/api/account', { method: 'DELETE', token: again.token });
    const third = await phone('me');
    bringFriends(third, 15);
    expect(await status(third)).toMatchObject({ monthsEarned: 3, monthsReady: 1 });
    expect((await claimMonth(third)).status).toBe(200);
    expect((await claimMonth(third)).body.reason).toBe('none_ready');
  });

  it('puts free months in the export once there are any', async () => {
    const me = await phone('me');
    const exported = () => db.runQuery({ file: 'core', name: 'exportUserData' }, { userKey: me.userKey });
    expect(await exported()).not.toHaveProperty('freeMonths');
    bringFriends(me, 5);
    await claimMonth(me);
    expect((await exported()).freeMonths).toEqual({ used: 1, endsAt: START + MONTH });
  });
});
