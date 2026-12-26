import { internalMutation, internalQuery } from './_generated/server';
import { v } from 'convex/values';
import { refreshPlan, takeFromWindow } from './core';

/**
 * Named codes for TestFlight testers. A code gives Pro limits and counts AI use
 * under the person's name. Run from the terminal; see docs/LAUNCH.md.
 */
const PHONES_PER_CODE = 3;
const GUESSES_PER_DAY = 10;
const ACCESS_MS = 90 * 24 * 60 * 60 * 1000;

export const create = internalMutation({
  args: { name: v.string(), codeHash: v.string() },
  handler: async (ctx, { name, codeHash }) => {
    const existing = (await ctx.db.query('testers').collect()).find((tester) => tester.name === name);
    if (existing) throw new Error(`${name} already has a code`);
    await ctx.db.insert('testers', { name, codeHash, active: true, phones: [], photos: 0, typedMeals: 0, coachRequests: 0, createdAt: Date.now() });
  },
});

export const redeem = internalMutation({
  args: { userKey: v.string(), codeHash: v.string() },
  handler: async (ctx, { userKey, codeHash }) => {
    const now = Date.now();
    if (!(await takeFromWindow(ctx, `day:tester_guess:${userKey}`, 1, GUESSES_PER_DAY, now))) return { ok: false as const, reason: 'too_many_tries' as const };
    const tester = await ctx.db.query('testers').withIndex('by_code', (q) => q.eq('codeHash', codeHash)).first();
    if (!tester?.active) return { ok: false as const, reason: 'not_found' as const };
    const known = tester.phones.includes(userKey);
    if (!known && tester.phones.length >= PHONES_PER_CODE) return { ok: false as const, reason: 'too_many_phones' as const };
    const profile = await ctx.db.query('profiles').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).first();
    if (!profile) return { ok: false as const, reason: 'not_found' as const };
    if (known) {
      // Typing the code again changes nothing: same end date, same allowance.
      const endsAt = profile.testerExpiresAt ?? profile.proExpiresAt ?? 0;
      if (endsAt <= now) return { ok: false as const, reason: 'not_found' as const };
      await ctx.db.patch(profile._id, { testerId: tester._id, testerExpiresAt: endsAt, tier: 'paid_pro', proExpiresAt: Math.max(profile.proExpiresAt ?? 0, endsAt) });
      return { ok: true as const, name: tester.name };
    }
    await ctx.db.patch(tester._id, { phones: [...tester.phones, userKey] });
    await ctx.db.patch(profile._id, {
      testerId: tester._id,
      testerExpiresAt: now + ACCESS_MS,
      tier: 'paid_pro',
      proExpiresAt: Math.max(profile.proExpiresAt ?? 0, now + ACCESS_MS),
      aiSpendUsd: 0,
      allowanceStartedAt: now,
    });
    return { ok: true as const, name: tester.name };
  },
});

export const setActive = internalMutation({
  args: { name: v.string(), active: v.boolean() },
  handler: async (ctx, { name, active }) => {
    const now = Date.now();
    const tester = (await ctx.db.query('testers').collect()).find((row) => row.name === name);
    if (!tester) throw new Error(`No tester called ${name}`);
    await ctx.db.patch(tester._id, { active });
    for (const userKey of tester.phones) {
      const profile = await ctx.db.query('profiles').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).first();
      if (profile?.testerId !== tester._id) continue;
      if (active) {
        const endsAt = now + ACCESS_MS;
        await ctx.db.patch(profile._id, { tier: 'paid_pro', proExpiresAt: Math.max(profile.proExpiresAt ?? 0, endsAt), testerExpiresAt: endsAt });
      } else {
        // A plan they bought stays.
        await ctx.db.patch(profile._id, { testerExpiresAt: 0 });
        await refreshPlan(ctx, userKey, now);
      }
    }
  },
});

export const usage = internalQuery({
  args: {},
  handler: async (ctx) =>
    (await ctx.db.query('testers').collect()).map((tester) => ({
      name: tester.name,
      active: tester.active,
      phones: tester.phones.length,
      photos: tester.photos,
      typedMeals: tester.typedMeals,
      coachRequests: tester.coachRequests,
      lastUsed: tester.lastUsedAt ? new Date(tester.lastUsedAt).toISOString() : 'never',
    })),
});
