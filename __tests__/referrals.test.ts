/// <reference types="jest" />
jest.mock('../convex/_generated/server', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').serverMock());
jest.mock('../convex/_generated/api', () => jest.requireActual<typeof import('./support/fakeConvex')>('./support/fakeConvex').apiMock());

import * as ai from '../convex/ai';
import * as core from '../convex/core';
import * as foods from '../convex/foods';
import * as httpModule from '../convex/http';
import * as purchases from '../convex/purchases';
import * as referrals from '../convex/referrals';
import schema from '../convex/schema';
import * as testers from '../convex/testers';
import { FakeConvex } from './support/fakeConvex';
import {
  INVITE_REQUIRED_DAYS,
  INVITE_REWARD_CLAMS,
  fetchReferralStatus,
  normalizeInviteCode,
  recordReferralCheckin,
} from '../src/services/referrals';

const DAY = 86_400_000;
const START = Date.parse('2026-12-20T04:00:00Z'); // 12:00 SGT
const CODE_ALPHABET = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

let db: FakeConvex;
let clock = START;
let seq = 0;

beforeEach(() => {
  clock = START;
  seq = 0;
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
  db = new FakeConvex({ ai, core, foods, http: httpModule as any, purchases, referrals, testers }, schema);
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function makePhone(deviceId = `device-${(seq += 1)}`): Promise<{ token: string; userKey: string }> {
  const res = await db.fetch('/auth/device-session', { body: { deviceId } });
  expect(res.status).toBe(200);
  return (await res.json()) as { token: string; userKey: string };
}

async function getStatus(token: string) {
  const res = await db.fetch('/api/referrals/status', { token });
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, any>;
}

async function redeem(token: string, code: string) {
  const res = await db.fetch('/api/referrals/redeem', { token, body: { code } });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

async function checkin(token: string, body?: unknown) {
  const res = await db.fetch('/api/referrals/checkin', { method: 'POST', token, body });
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, any>;
}

const profileOf = (userKey: string) => db.rows('profiles').find((row) => row.userKey === userKey)!;

describe('referral backend (Phase 2)', () => {
  it('generates a stable 6-char unambiguous code per user', async () => {
    const a = await makePhone('dev-a');
    const b = await makePhone('dev-b');

    const first = await getStatus(a.token);
    const second = await getStatus(a.token);
    const other = await getStatus(b.token);

    expect(first.code).toMatch(CODE_ALPHABET);
    expect(second.code).toBe(first.code);
    expect(other.code).toMatch(CODE_ALPHABET);
    expect(other.code).not.toBe(first.code);
    expect(first.requiredDays).toBe(INVITE_REQUIRED_DAYS);
    expect(first.rewardClams).toBe(INVITE_REWARD_CLAMS);
    expect(first.qualifiedCount).toBe(0);
    expect(first.pendingCount).toBe(0);
    expect(first.bonusClamsEarned).toBe(0);
    expect(first.inviteOutfitUnlocked).toBe(false);
    expect(first.redeemed).toBeNull();
  });

  it('unlocks cosmetic rewards for both sides only after 3 distinct SGT days, with zero Pro grant', async () => {
    const referrer = await makePhone('dev-ref');
    const invitee = await makePhone('dev-inv');
    const beforeTrial = profileOf(referrer.userKey).trialExpiresAt;
    const invBeforeTrial = profileOf(invitee.userKey).trialExpiresAt;

    const refStatus0 = await getStatus(referrer.token);
    const redemption = await redeem(invitee.token, ` ${refStatus0.code.toLowerCase()} `);
    expect(redemption.status).toBe(200);
    expect(redemption.body).toEqual({
      ok: true,
      redeemed: { status: 'pending', daysLogged: 0, daysRequired: 3, rewardClams: 40 },
    });

    // Day 1: two check-ins (and an attempted client date override) count as 1 day only.
    const d1a = await checkin(invitee.token, { dateKey: '2026-12-01' });
    const d1b = await checkin(invitee.token, { dateKey: '2026-12-02' });
    expect(d1a).toEqual({ tracked: true, status: 'pending', daysLogged: 1, daysRequired: 3, newlyQualified: false });
    expect(d1b).toEqual({ tracked: true, status: 'pending', daysLogged: 1, daysRequired: 3, newlyQualified: false });

    // Day 2: still pending, no clams or scarf yet.
    clock += DAY;
    const d2 = await checkin(invitee.token);
    expect(d2).toEqual({ tracked: true, status: 'pending', daysLogged: 2, daysRequired: 3, newlyQualified: false });
    expect((await getStatus(referrer.token)).bonusClamsEarned).toBe(0);
    expect((await getStatus(referrer.token)).pendingCount).toBe(1);
    expect((await getStatus(invitee.token)).inviteOutfitUnlocked).toBe(false);

    // Day 3 (just across SGT midnight boundary: 2026-12-21T16:05Z is 2026-12-22 00:05 SGT)
    clock = Date.parse('2026-12-21T16:05:00Z');
    const d3 = await checkin(invitee.token);
    expect(d3).toEqual({ tracked: true, status: 'qualified', daysLogged: 3, daysRequired: 3, newlyQualified: true });

    // Day 4: idempotent
    clock += DAY;
    const d4 = await checkin(invitee.token);
    expect(d4).toEqual({ tracked: true, status: 'qualified', daysLogged: 3, daysRequired: 3, newlyQualified: false });

    const refFinal = await getStatus(referrer.token);
    const invFinal = await getStatus(invitee.token);
    expect(refFinal.qualifiedCount).toBe(1);
    expect(refFinal.pendingCount).toBe(0);
    expect(refFinal.bonusClamsEarned).toBe(40);
    expect(refFinal.inviteOutfitUnlocked).toBe(true);
    expect(invFinal.bonusClamsEarned).toBe(40);
    expect(invFinal.inviteOutfitUnlocked).toBe(true);
    expect(invFinal.redeemed).toEqual({ status: 'qualified', daysLogged: 3, daysRequired: 3, rewardClams: 40 });

    // No free Pro days or trial extension granted.
    expect(profileOf(referrer.userKey).tier).toBe('byok_free');
    expect(profileOf(referrer.userKey).proExpiresAt).toBeUndefined();
    expect(profileOf(referrer.userKey).trialExpiresAt).toBe(beforeTrial);
    expect(profileOf(invitee.userKey).tier).toBe('byok_free');
    expect(profileOf(invitee.userKey).proExpiresAt).toBeUndefined();
    expect(profileOf(invitee.userKey).trialExpiresAt).toBe(invBeforeTrial);

    const hookResult = await referrals.grantReferralProDaysHook({} as any, {
      referrerUserKey: referrer.userKey,
      inviteeUserKey: invitee.userKey,
      referralId: 'referrals|1' as any,
    });
    expect(hookResult).toEqual({ proDaysGranted: 0 });
  });

  it('blocks self-referral, duplicate redemption, same device fingerprint, circular invites, and bad codes', async () => {
    const a = await makePhone('fp-a');
    const b = await makePhone('fp-b');
    const c = await makePhone('fp-c');
    const statusA = await getStatus(a.token);
    const statusB = await getStatus(b.token);

    // Self-referral
    const selfRes = await redeem(a.token, statusA.code);
    expect(selfRes.status).toBe(400);
    expect(selfRes.body.reason).toBe('self_referral');

    // Invalid / short
    const badRes = await redeem(b.token, 'ZZZZZZ');
    expect(badRes.status).toBe(400);
    expect(badRes.body.reason).toBe('not_found');

    const emptyRes = await redeem(b.token, '   ');
    expect(emptyRes.status).toBe(400);
    expect(emptyRes.body.reason).toBe('not_found');

    // Valid B redeems A
    expect((await redeem(b.token, statusA.code)).status).toBe(200);

    // Circular A -> B rejected
    const circ = await redeem(a.token, statusB.code);
    expect(circ.status).toBe(400);
    expect(circ.body.reason).toBe('circular_referral');

    // Already redeemed by same user
    const statusC = await getStatus(c.token);
    const dupUser = await redeem(b.token, statusC.code);
    expect(dupUser.status).toBe(400);
    expect(dupUser.body.reason).toBe('already_redeemed');

    // Already redeemed by another user sharing the same deviceFingerprint
    const clone = await makePhone('fp-clone');
    const cloneProfile = profileOf(clone.userKey);
    cloneProfile.deviceFingerprint = profileOf(b.userKey).deviceFingerprint;
    const dupFp = await redeem(clone.token, statusA.code);
    expect(dupFp.status).toBe(400);
    expect(dupFp.body.reason).toBe('already_redeemed');
  });

  it('gives each person 5 tries a day', async () => {
    const u1 = await makePhone('rl-1');
    for (let i = 0; i < 5; i += 1) {
      const r = await redeem(u1.token, `BAD00${i}`);
      expect(r.status).toBe(400);
      expect(r.body.reason).toBe('not_found');
    }
    const sixth = await redeem(u1.token, 'BAD006');
    expect(sixth.status).toBe(429);
    expect(sixth.body.reason).toBe('too_many_tries');
  });

  it('wrong codes on shared Wi-Fi don’t use up everyone’s invites', async () => {
    const { code } = await getStatus((await makePhone()).token);
    for (let person = 0; person < 4; person += 1) {
      const { token } = await makePhone();
      for (let i = 0; i < 5; i += 1) expect((await redeem(token, `BAD00${i}`)).status).toBe(400);
    }
    expect((await redeem((await makePhone()).token, code)).status).toBe(200);
  });

  it('stops at 60 tries a day on one network', async () => {
    const { code } = await getStatus((await makePhone()).token);
    for (let person = 0; person < 12; person += 1) {
      const { token } = await makePhone();
      // More than their own 5, which shouldn't count against the others.
      for (let i = 0; i < 8; i += 1) await redeem(token, `BAD00${i}`);
    }
    const next = await makePhone();
    expect(await redeem(next.token, code)).toMatchObject({ status: 429, body: { reason: 'too_many_tries' } });
    db.ip = '198.51.100.9';
    expect((await redeem((await makePhone()).token, code)).status).toBe(200);
    db.ip = '203.0.113.7';
    clock += DAY;
    expect((await redeem(next.token, code)).status).toBe(200);
  });

  it('accepts 10 invites a week on one network, even after old counters are cleared', async () => {
    const { code } = await getStatus((await makePhone()).token);
    for (let i = 0; i < 10; i += 1) expect((await redeem((await makePhone()).token, code)).status).toBe(200);
    const next = await makePhone();
    for (const days of [0, 2.5, 2.5, 1.9]) {
      clock += days * DAY;
      await db.runMutation({ file: 'ai', name: 'cleanUp' });
      expect(await redeem(next.token, code)).toMatchObject({ status: 429, body: { reason: 'too_many_tries' } });
    }
    clock += 0.2 * DAY;
    await db.runMutation({ file: 'ai', name: 'cleanUp' });
    expect((await redeem(next.token, code)).status).toBe(200);
  });

  it('rejects unauthenticated and connector tokens on referral routes', async () => {
    const user = await makePhone('auth-1');
    const tokenRes = await db.fetch('/api/tokens', { method: 'POST', token: user.token, body: { label: 'Agent' } });
    const { token: connectorToken } = (await tokenRes.json()) as { token: string };

    for (const [path, method, body] of [
      ['/api/referrals/status', 'GET', undefined],
      ['/api/referrals/redeem', 'POST', { code: 'ABCDEF' }],
      ['/api/referrals/checkin', 'POST', undefined],
    ] as const) {
      expect((await db.fetch(path, { method, body })).status).toBe(401);
      expect((await db.fetch(path, { method, token: connectorToken, body })).status).toBe(403);
    }
  });

  it('caps referrer bonus clams at MAX_REWARDED_REFERRALS (20)', async () => {
    const ref = await makePhone('cap-ref');
    for (let i = 0; i < 21; i += 1) {
      db.rows('referrals').push({
        _id: `referrals|seed-${i}`,
        _creationTime: clock + i,
        referrerUserKey: ref.userKey,
        inviteeUserKey: `inv_${i}`,
        code: 'SEEDED',
        status: 'qualified',
        activeDays: ['2026-12-18', '2026-12-19', '2026-12-20'],
        rewardClams: 40,
        createdAt: clock,
        qualifiedAt: clock,
      });
    }
    const status = await getStatus(ref.token);
    expect(status.qualifiedCount).toBe(21);
    expect(status.bonusClamsEarned).toBe(20 * INVITE_REWARD_CLAMS);
  });
});

describe('referral client helpers', () => {
  it('normalizes codes cleanly and degrades gracefully when no cloud session exists', async () => {
    expect(normalizeInviteCode(' ab-c 23! ')).toBe('ABC23');
    expect(normalizeInviteCode('abcdefghijklmnop')).toBe('ABCDEFGHIJKL');

    const called = jest.fn();
    expect(await fetchReferralStatus({ fetchImpl: called })).toBeNull();
    expect(await recordReferralCheckin({ fetchImpl: called })).toBeNull();
    expect(called).not.toHaveBeenCalled();
  });
});
