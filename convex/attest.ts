import { internalMutation } from './_generated/server';
import { v } from 'convex/values';
import { addToWindow, getSgtDateKey, profileOf, readWindow, takeFromWindow } from './core';
import { LIMITS } from './limits';

/**
 * Remembers which phones Apple has vouched for with App Attest. The checking is
 * in attestVerify.ts. Phones that haven't proved themselves aren't blocked: their
 * free AI comes out of a small total of their own. See ai.ts.
 */
export const CHALLENGE_MS = 5 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** How many phones proved themselves on a day. */
export const attestedKey = (dateKey: string) => `attested:${dateKey}`;

/** False when this account has asked too often. */
export const saveChallenge = internalMutation({
  args: { userKey: v.string(), hash: v.string() },
  handler: async (ctx, { userKey, hash }) => {
    const now = Date.now();
    if (!(await takeFromWindow(ctx, `attest_hour:${userKey}`, 1, LIMITS.attestChallengesPerHour, now, HOUR_MS))) return false;
    await ctx.db.insert('attest_challenges', { userKey, hash, expiresAt: now + CHALLENGE_MS });
    return true;
  },
});

/** Uses up a challenge. `proven` means this account needs no more checking. */
export const takeChallenge = internalMutation({
  args: { userKey: v.string(), hash: v.string() },
  handler: async (ctx, { userKey, hash }): Promise<'unknown' | 'proven' | 'ok'> => {
    const challenge = await ctx.db.query('attest_challenges').withIndex('by_user_hash', (q) => q.eq('userKey', userKey).eq('hash', hash)).first();
    if (!challenge) return 'unknown';
    await ctx.db.delete(challenge._id);
    if (challenge.expiresAt <= Date.now()) return 'unknown';
    return (await profileOf(ctx, userKey))?.attestedAt === undefined ? 'ok' : 'proven';
  },
});

/** Marks an account as a real phone. False when the key already belongs to another account. */
export const save = internalMutation({
  args: { userKey: v.string(), keyHash: v.string() },
  handler: async (ctx, { userKey, keyHash }) => {
    const now = Date.now();
    const owner = await ctx.db.query('profiles').withIndex('by_attest_key', (q) => q.eq('attestKeyHash', keyHash)).first();
    if (owner && owner.userKey !== userKey) {
      console.error('Attestation refused: key in use');
      return false;
    }
    const profile = await profileOf(ctx, userKey);
    if (!profile) return false;
    if (profile.attestedAt !== undefined) return true;
    await ctx.db.patch(profile._id, { attestedAt: now, attestKeyHash: keyHash });
    const key = attestedKey(getSgtDateKey(new Date(now)));
    await addToWindow(ctx, key, 1, now);
    console.log(`Phones proven today: ${await readWindow(ctx, key, now)}`);
    return true;
  },
});
