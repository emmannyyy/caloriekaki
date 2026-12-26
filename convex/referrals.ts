import { internalMutation, type MutationCtx } from './_generated/server';
import type { Id } from './_generated/dataModel';
import { ConvexError, v } from 'convex/values';
import { getSgtDateKey, profileOf, takeFromWindow } from './core';

export const INVITE_REWARD_CLAMS = 40;
export const INVITE_REQUIRED_DAYS = 3;
export const MAX_REWARDED_REFERRALS = 20;

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Tries a day, right or wrong. */
const TRIES_PER_PERSON = 5;
const TRIES_PER_NETWORK = 60;
/** Invites accepted on one network in 7 days. */
const REDEEMED_PER_NETWORK = 10;
const REDEEMED_WINDOW_MS = 7 * DAY_MS;

export function normalizeInviteCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

function randomInviteCode(): string {
  const bytes = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    // CODE_CHARS.length === 32 divides 256 evenly, so masking avoids modulo bias.
    out += CODE_CHARS[bytes[i] & 31];
  }
  return out;
}

/**
 * Extension hook for future referral Pro-day grants.
 *
 * Phase 2 rewards are cosmetic ONLY (+40 clams + Squad Scarf outfit after
 * 3 distinct server-verified SGT active days). Do NOT mutate `tier`,
 * `proExpiresAt`, or `trialExpiresAt` here unless the owner approves free Pro time.
 */
export async function grantReferralProDaysHook(
  _ctx: MutationCtx,
  _input: {
    referrerUserKey: string;
    inviteeUserKey: string;
    referralId: Id<'referrals'>;
  },
): Promise<{ proDaysGranted: number }> {
  return { proDaysGranted: 0 };
}

export const getOrCreateStatus = internalMutation({
  args: { userKey: v.string() },
  handler: async (ctx, { userKey }) => {
    let codeRow = await ctx.db
      .query('referral_codes')
      .withIndex('by_user_key', (q) => q.eq('userKey', userKey))
      .first();

    if (!codeRow) {
      let generated: string | null = null;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const candidate = randomInviteCode();
        const taken = await ctx.db
          .query('referral_codes')
          .withIndex('by_code', (q) => q.eq('code', candidate))
          .first();
        if (!taken) {
          generated = candidate;
          break;
        }
      }
      if (!generated) {
        throw new ConvexError({
          status: 500,
          error: 'Could not create an invite code. Please try again.',
        });
      }
      const id = await ctx.db.insert('referral_codes', {
        userKey,
        code: generated,
        createdAt: Date.now(),
      });
      codeRow = (await ctx.db.get(id))!;
    }

    const [outgoing, redeemed] = await Promise.all([
      ctx.db
        .query('referrals')
        .withIndex('by_referrer', (q) => q.eq('referrerUserKey', userKey))
        .take(200),
      ctx.db
        .query('referrals')
        .withIndex('by_invitee', (q) => q.eq('inviteeUserKey', userKey))
        .first(),
    ]);

    const qualifiedCount = outgoing.filter((row) => row.status === 'qualified').length;
    const pendingCount = outgoing.filter((row) => row.status === 'pending').length;
    const inviteeQualified = redeemed?.status === 'qualified';

    const referrerBonus = Math.min(qualifiedCount, MAX_REWARDED_REFERRALS) * INVITE_REWARD_CLAMS;
    const inviteeBonus = inviteeQualified ? redeemed.rewardClams : 0;

    return {
      code: codeRow.code,
      qualifiedCount,
      pendingCount,
      bonusClamsEarned: referrerBonus + inviteeBonus,
      inviteOutfitUnlocked: qualifiedCount > 0 || inviteeQualified,
      redeemed: redeemed
        ? {
            status: redeemed.status,
            daysLogged: redeemed.activeDays.length,
            daysRequired: INVITE_REQUIRED_DAYS,
            rewardClams: redeemed.rewardClams,
          }
        : null,
      requiredDays: INVITE_REQUIRED_DAYS,
      rewardClams: INVITE_REWARD_CLAMS,
    };
  },
});

export const redeemCode = internalMutation({
  args: {
    userKey: v.string(),
    code: v.string(),
    network: v.string(),
  },
  handler: async (ctx, { userKey, code, network }) => {
    const now = Date.now();
    const tooMany = { ok: false as const, reason: 'too_many_tries' as const };
    // Someone out of tries of their own doesn't use up their network's.
    if (!(await takeFromWindow(ctx, `ref_redeem_user:${userKey}`, 1, TRIES_PER_PERSON, now, DAY_MS))) return tooMany;
    if (!(await takeFromWindow(ctx, `ref_try_net:${network}`, 1, TRIES_PER_NETWORK, now, DAY_MS))) return tooMany;

    const cleaned = normalizeInviteCode(code);
    if (cleaned.length < 4) {
      return { ok: false as const, reason: 'not_found' as const };
    }

    const codeRow = await ctx.db
      .query('referral_codes')
      .withIndex('by_code', (q) => q.eq('code', cleaned))
      .first();
    if (!codeRow) {
      return { ok: false as const, reason: 'not_found' as const };
    }

    if (codeRow.userKey === userKey) {
      return { ok: false as const, reason: 'self_referral' as const };
    }

    const existingInvitee = await ctx.db
      .query('referrals')
      .withIndex('by_invitee', (q) => q.eq('inviteeUserKey', userKey))
      .first();
    if (existingInvitee) {
      return { ok: false as const, reason: 'already_redeemed' as const };
    }

    const [profile, referrerProfile, outgoing] = await Promise.all([
      profileOf(ctx, userKey),
      profileOf(ctx, codeRow.userKey),
      ctx.db
        .query('referrals')
        .withIndex('by_referrer', (q) => q.eq('referrerUserKey', userKey))
        .take(200),
    ]);

    if (
      profile?.deviceFingerprint &&
      referrerProfile?.deviceFingerprint &&
      profile.deviceFingerprint === referrerProfile.deviceFingerprint
    ) {
      return { ok: false as const, reason: 'self_referral' as const };
    }

    if (profile?.deviceFingerprint) {
      const sameDevice = await ctx.db
        .query('referrals')
        .withIndex('by_invitee_fingerprint', (q) => q.eq('inviteeFingerprint', profile.deviceFingerprint))
        .first();
      if (sameDevice) {
        return { ok: false as const, reason: 'already_redeemed' as const };
      }
    }

    if (outgoing.some((row) => row.inviteeUserKey === codeRow.userKey)) {
      return { ok: false as const, reason: 'circular_referral' as const };
    }

    // Last, so only invites that work are counted.
    if (!(await takeFromWindow(ctx, `ref_redeemed_net:${network}`, 1, REDEEMED_PER_NETWORK, now, REDEEMED_WINDOW_MS))) return tooMany;

    await ctx.db.insert('referrals', {
      referrerUserKey: codeRow.userKey,
      inviteeUserKey: userKey,
      ...(profile?.deviceFingerprint ? { inviteeFingerprint: profile.deviceFingerprint } : {}),
      code: cleaned,
      status: 'pending',
      activeDays: [],
      rewardClams: INVITE_REWARD_CLAMS,
      createdAt: now,
    });

    return {
      ok: true as const,
      redeemed: {
        status: 'pending' as const,
        daysLogged: 0,
        daysRequired: INVITE_REQUIRED_DAYS,
        rewardClams: INVITE_REWARD_CLAMS,
      },
    };
  },
});

export const recordActiveDay = internalMutation({
  args: { userKey: v.string() },
  handler: async (ctx, { userKey }) => {
    const referral = await ctx.db
      .query('referrals')
      .withIndex('by_invitee', (q) => q.eq('inviteeUserKey', userKey))
      .first();

    if (!referral) {
      return {
        tracked: false as const,
        status: null,
        daysLogged: 0,
        daysRequired: INVITE_REQUIRED_DAYS,
        newlyQualified: false,
      };
    }

    if (referral.status === 'qualified') {
      return {
        tracked: true as const,
        status: 'qualified' as const,
        daysLogged: referral.activeDays.length,
        daysRequired: INVITE_REQUIRED_DAYS,
        newlyQualified: false,
      };
    }

    const now = Date.now();
    // Always use the server's SGT clock so clients cannot backfill 3 days at once.
    const todayKey = getSgtDateKey(new Date(now));
    if (referral.activeDays.includes(todayKey)) {
      return {
        tracked: true as const,
        status: 'pending' as const,
        daysLogged: referral.activeDays.length,
        daysRequired: INVITE_REQUIRED_DAYS,
        newlyQualified: false,
      };
    }

    const nextDays = [...referral.activeDays, todayKey];
    if (nextDays.length >= INVITE_REQUIRED_DAYS) {
      await ctx.db.patch(referral._id, {
        activeDays: nextDays,
        status: 'qualified',
        qualifiedAt: now,
      });
      await grantReferralProDaysHook(ctx, {
        referrerUserKey: referral.referrerUserKey,
        inviteeUserKey: userKey,
        referralId: referral._id,
      });
      return {
        tracked: true as const,
        status: 'qualified' as const,
        daysLogged: nextDays.length,
        daysRequired: INVITE_REQUIRED_DAYS,
        newlyQualified: true,
      };
    }

    await ctx.db.patch(referral._id, { activeDays: nextDays });
    return {
      tracked: true as const,
      status: 'pending' as const,
      daysLogged: nextDays.length,
      daysRequired: INVITE_REQUIRED_DAYS,
      newlyQualified: false,
    };
  },
});
