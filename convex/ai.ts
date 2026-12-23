import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from './_generated/server';
import { v } from 'convex/values';
import {
  accountOf,
  addToWindow,
  createProfile,
  DAILY_AI_LIMITS,
  getSgtDateKey,
  ONBOARDING_PLAN_LIFETIME_LIMIT,
  ONBOARDING_PLAN_SPEND_CAP_USD,
  profileOf,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  readWindow,
  round6,
  takeFromWindow,
  type Account,
} from './core';

declare const process: { env: Record<string, string | undefined> };

/**
 * What AI may cost. Every call is reserved here first, at the most it should
 * cost, then settled to what the provider says it used. All amounts are US$.
 */

/** Everyone together, a day. */
export const DAILY_BUDGET_USD = 40;
/** Free trials and test purchases together, or a quarter of a smaller total. Taken out of the total, so they can't stop paying users. */
export const TRIAL_DAILY_BUDGET_USD = 10;
/** Everyone on a tester code together, inside the paying side's share. */
export const TESTER_DAILY_BUDGET_USD = 10;
/** Free trials on one network. Phones on one mobile carrier can share an address. */
export const NETWORK_DAILY_BUDGET_USD = 3;
/** Times one photo can be sent before it counts again: automatic retries and "something off?" fixes. */
export const TRIES_PER_PHOTO = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

function envUsd(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function budgets(): { trial: number; pro: number; tester: number } {
  const total = envUsd('AI_DAILY_BUDGET_USD', DAILY_BUDGET_USD);
  const trial = Math.min(total, envUsd('AI_TRIAL_DAILY_BUDGET_USD', Math.min(TRIAL_DAILY_BUDGET_USD, total / 4)));
  const pro = round6(total - trial);
  return { trial, pro, tester: Math.min(pro, envUsd('AI_TESTER_DAILY_BUDGET_USD', TESTER_DAILY_BUDGET_USD)) };
}

/** Each day's total is split, so people using AI at the same moment don't block each other. */
const SHARES = 4;

/**
 * Finds room for `usd` in every total this account's use counts towards.
 * Returns the rows to add it to, or null when one of the totals is full.
 */
async function roomFor(ctx: QueryCtx, account: Account, network: string, dateKey: string, usd: number, now: number): Promise<string[] | null> {
  const limit = budgets();
  const isFree = account.kind === 'trial' || account.kind === 'sandbox';
  const pools: Array<[string, number]> = isFree
    ? [['trial', limit.trial]]
    : [['pro', limit.pro], ...(account.kind === 'tester' ? [['tester', limit.tester] as [string, number]] : [])];
  const keys: string[] = [];
  for (const [name, budget] of pools) {
    const first = Math.floor(Math.random() * SHARES);
    let found: string | undefined;
    for (let i = 0; i < SHARES && !found; i += 1) {
      const key = poolKey(dateKey, name, (first + i) % SHARES);
      if (round6((await readWindow(ctx, key, now)) + usd) <= budget / SHARES) found = key;
    }
    if (!found) {
      console.error(`Today's AI budget is used up: ${name}`);
      return null;
    }
    keys.push(found);
  }
  if (isFree) {
    const key = `ai:net:${dateKey}:${network}`;
    if (round6((await readWindow(ctx, key, now)) + usd) > NETWORK_DAILY_BUDGET_USD) return null;
    keys.push(key);
  }
  return keys;
}

const poolKey = (dateKey: string, name: string, share: number) => `ai:pool:${dateKey}:${name}:${share}`;

const usageReply = (account: Account, usedUsd: number, profile: { trialExpiresAt?: number; onboardingPlansUsed?: number }) => ({
  tier: account.tier,
  spendCapUsd: account.capUsd,
  spendUsedUsd: usedUsd,
  remainingUsd: round6(Math.max(0, account.capUsd - usedUsd)),
  onboardingPlansUsed: profile.onboardingPlansUsed ?? 0,
  trialExpiresAt: profile.trialExpiresAt ?? 0,
});

/**
 * Checks every limit, then takes from all of them at once. Nothing is taken
 * when any of them says no, apart from the per-minute count.
 */
export const reserve = internalMutation({
  args: {
    userKey: v.string(),
    kind: v.union(v.literal('photo'), v.literal('scan'), v.literal('chat'), v.literal('onboarding_plan')),
    /** One hash per photo in the request. */
    photos: v.optional(v.array(v.string())),
    /** A later round of an answer already being given. */
    isToolRound: v.optional(v.boolean()),
    estimatedUsd: v.number(),
    network: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const dateKey = getSgtDateKey(new Date(now));
    const estimatedUsd = Number.isFinite(args.estimatedUsd) ? round6(Math.max(0, args.estimatedUsd)) : 1;
    const profile = (await profileOf(ctx, args.userKey)) ?? (await createProfile(ctx, args.userKey, now));
    const account = await accountOf(ctx, profile, now);
    const refuse = (reason: string, status = 429) => ({
      allowed: false as const,
      reason,
      status,
      ...usageReply(account, account.usedUsd, profile),
    });

    if (!(await takeFromWindow(ctx, `minute:${args.userKey}`, 1, RATE_LIMIT_MAX_REQUESTS, now, RATE_LIMIT_WINDOW_MS))) return refuse('rate_limited');
    if (account.kind === 'trial' && !((profile.trialExpiresAt ?? 0) > now)) return refuse('trial_expired');
    if (round6(account.usedUsd + estimatedUsd) > account.capUsd) return refuse('spend_cap_reached');
    const isPlan = args.kind === 'onboarding_plan';
    if (
      isPlan &&
      ((profile.onboardingPlansUsed ?? 0) >= ONBOARDING_PLAN_LIFETIME_LIMIT ||
        round6((profile.onboardingSpendUsd ?? 0) + estimatedUsd) > ONBOARDING_PLAN_SPEND_CAP_USD)
    ) {
      return refuse('onboarding_limit_reached');
    }

    // Which daily count this uses, if any.
    let counted: 'photo' | 'scan' | 'chat' | null = isPlan ? null : (args.kind as 'photo' | 'scan' | 'chat');
    const photoTries: Array<{ key: string; seen: number }> = [];
    if (args.kind === 'photo') {
      for (const hash of new Set(args.photos ?? [])) {
        const key = `photo:${account.id}:${hash}`;
        photoTries.push({ key, seen: await readWindow(ctx, key, now) });
      }
      const allSeen = photoTries.length > 0 && photoTries.every((photo) => photo.seen > 0);
      if (allSeen && args.isToolRound) {
        // The rest of the same answer is chat, and isn't another try.
        counted = 'chat';
        photoTries.length = 0;
      } else if (allSeen && photoTries.every((photo) => photo.seen < TRIES_PER_PHOTO)) {
        counted = null;
      }
    }
    const dailyKey = counted ? `day:${counted}:${account.id}` : undefined;
    if (counted && dailyKey && (await readWindow(ctx, dailyKey, now)) + 1 > DAILY_AI_LIMITS[counted][account.tier]) {
      return refuse(counted === 'photo' ? 'daily_photo_limit' : 'daily_limit');
    }
    const pools = await roomFor(ctx, account, args.network, dateKey, estimatedUsd, now);
    if (!pools) return refuse('busy_today', 503);

    // Everything said yes. From here on it is only writing down.
    for (const key of pools) await addToWindow(ctx, key, estimatedUsd, now);
    if (dailyKey) await addToWindow(ctx, dailyKey, 1, now);
    for (const { key, seen } of photoTries) await addToWindow(ctx, key, seen >= TRIES_PER_PHOTO ? 1 - seen : 1, now);
    const usedUsd = round6(account.usedUsd + estimatedUsd);
    await setSpend(ctx, account, usedUsd, now);
    if (isPlan) {
      await ctx.db.patch(profile._id, {
        onboardingPlansUsed: (profile.onboardingPlansUsed ?? 0) + 1,
        onboardingSpendUsd: round6((profile.onboardingSpendUsd ?? 0) + estimatedUsd),
      });
    }
    await addToDay(ctx, account, dateKey, estimatedUsd, 1);
    const tester = profile.testerId ? await ctx.db.get(profile.testerId) : null;
    if (tester && !isPlan) {
      const counter = args.kind === 'photo' ? 'photos' : args.kind === 'scan' ? 'typedMeals' : 'coachRequests';
      const isNew = counted === args.kind;
      await ctx.db.patch(tester._id, { lastUsedAt: now, [counter]: tester[counter] + (isNew ? 1 : 0) });
    }
    const reservationId = await ctx.db.insert('ai_reservations', {
      profileId: profile._id,
      ...(account.purchase ? { purchaseId: account.purchase._id } : {}),
      accountId: account.id,
      isTrial: account.kind === 'trial',
      dateKey,
      usd: estimatedUsd,
      pools,
      ...(dailyKey ? { dailyKey } : {}),
      photoKeys: photoTries.map((photo) => photo.key),
      isPlan,
      createdAt: now,
    });
    return {
      allowed: true as const,
      reason: 'ok',
      status: 200,
      reservationId,
      ...usageReply(account, usedUsd, profile),
    };
  },
});

async function setSpend(ctx: MutationCtx, account: Account, usd: number, now: number): Promise<void> {
  if (account.kind === 'trial') {
    await ctx.db.patch(account.profileId, { trialSpendUsd: usd });
    return;
  }
  const patch = { aiSpendUsd: round6(Math.max(0, usd)), ...(account.startsNow ? { allowanceStartedAt: now } : {}) };
  if (account.purchase) await ctx.db.patch(account.purchase._id, patch);
  else await ctx.db.patch(account.profileId, patch);
}

async function addToDay(ctx: MutationCtx, account: Pick<Account, 'id' | 'kind'>, dateKey: string, usd: number, requests: number) {
  const row = await ctx.db
    .query('ai_daily_spend')
    .withIndex('by_account', (q) => q.eq('accountId', account.id).eq('dateKey', dateKey))
    .first();
  if (row) await ctx.db.patch(row._id, { usd: round6(Math.max(0, row.usd + usd)), requests: row.requests + requests });
  else await ctx.db.insert('ai_daily_spend', { accountId: account.id, kind: account.kind, dateKey, usd: round6(Math.max(0, usd)), requests });
}

/**
 * Replaces a reservation with what the call really cost. A reservation can be
 * settled once: it is deleted here, so a second try finds nothing.
 */
export const settle = internalMutation({
  args: {
    reservationId: v.id('ai_reservations'),
    /** Left out when the provider didn't say, which keeps the estimate. */
    usd: v.optional(v.number()),
    /** True when the person got no answer, which gives their daily count back. */
    failed: v.boolean(),
  },
  handler: async (ctx, { reservationId, usd, failed }) => {
    const now = Date.now();
    const held = await ctx.db.get(reservationId);
    if (!held) return { settled: false };
    await ctx.db.delete(reservationId);

    const actual = usd !== undefined && Number.isFinite(usd) ? round6(Math.max(0, usd)) : held.usd;
    const change = round6(actual - held.usd);
    if (change !== 0) {
      for (const key of held.pools) await addToWindow(ctx, key, change, now, held.createdAt);
      const profile = await ctx.db.get(held.profileId);
      const purchase = held.purchaseId ? await ctx.db.get(held.purchaseId) : null;
      const holder = purchase ?? profile;
      if (held.isTrial) {
        if (profile) await ctx.db.patch(profile._id, { trialSpendUsd: round6(Math.max(0, (profile.trialSpendUsd ?? 0) + change)) });
      } else if (holder && (holder.allowanceStartedAt ?? 0) <= held.createdAt) {
        // Skipped when a new 30-day allowance has started since, because this call isn't part of it.
        const patch = { aiSpendUsd: round6(Math.max(0, (holder.aiSpendUsd ?? 0) + change)) };
        if (purchase) await ctx.db.patch(purchase._id, patch);
        else await ctx.db.patch(held.profileId, patch);
      }
      const day = await ctx.db
        .query('ai_daily_spend')
        .withIndex('by_account', (q) => q.eq('accountId', held.accountId).eq('dateKey', held.dateKey))
        .first();
      if (day) await ctx.db.patch(day._id, { usd: round6(Math.max(0, day.usd + change)) });
    }
    if (held.isPlan) {
      const profile = await ctx.db.get(held.profileId);
      if (profile) {
        await ctx.db.patch(profile._id, {
          onboardingSpendUsd: round6(Math.max(0, (profile.onboardingSpendUsd ?? 0) + change)),
          ...(failed && actual === 0 ? { onboardingPlansUsed: Math.max(0, (profile.onboardingPlansUsed ?? 0) - 1) } : {}),
        });
      }
    }
    if (failed) {
      let answeredBefore = false;
      for (const key of held.photoKeys) {
        await addToWindow(ctx, key, -1, now, held.createdAt);
        if ((await readWindow(ctx, key, now)) > 0) answeredBefore = true;
      }
      // Another try of the same photo is running or got its answer, so the scan was used.
      if (held.dailyKey && !answeredBefore) await addToWindow(ctx, held.dailyKey, -1, now, held.createdAt);
    }
    return { settled: true };
  },
});

/** Hides most of an address or id, so the output can be pasted anywhere. */
function masked(value: string): string {
  const parts = value.split(value.includes(':') ? ':' : '.');
  return value.length > 6 && parts.length > 2 ? `${parts.slice(0, 2).join(value.includes(':') ? ':' : '.')}.…` : `${value.slice(0, 10)}…`;
}

/** Today's AI spending and new phones: `npx convex run --prod ai:status`. Times are Singapore. */
export const status = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const dateKey = getSgtDateKey(new Date(now));
    const dayStart = Date.parse(`${dateKey}T00:00:00+08:00`);
    const limit = budgets();
    const pool = async (name: 'trial' | 'pro' | 'tester') => ({
      usedUsd: round6(
        (await Promise.all(Array.from({ length: SHARES }, (_, share) => readWindow(ctx, poolKey(dateKey, name, share), now)))).reduce((sum, usd) => sum + usd, 0),
      ),
      limitUsd: limit[name],
    });
    const top = await ctx.db.query('ai_daily_spend').withIndex('by_day_spend', (q) => q.eq('dateKey', dateKey)).order('desc').take(10);
    const networks = await ctx.db
      .query('rate_limits')
      .withIndex('by_key', (q) => q.gte('key', `ai:net:${dateKey}:`).lt('key', `ai:net:${dateKey};`))
      .take(1000);
    const NEW_MAX = 5000;
    const newPhones = await ctx.db.query('profiles').withIndex('by_creation_time', (q) => q.gte('_creationTime', dayStart)).take(NEW_MAX);
    const running = await ctx.db.query('ai_reservations').withIndex('by_created', (q) => q.gte('createdAt', now - 5 * 60_000)).take(1000);
    return {
      day: dateKey,
      // Testers are also counted in pro.
      pools: { trial: await pool('trial'), pro: await pool('pro'), tester: await pool('tester') },
      topAccounts: top.map((row) => ({ account: masked(row.accountId), kind: row.kind, usd: row.usd, requests: row.requests })),
      trialNetworks: {
        count: networks.length,
        limitUsd: NETWORK_DAILY_BUDGET_USD,
        top: networks
          .sort((a, b) => b.count - a.count)
          .slice(0, 5)
          .map((row) => ({ network: masked(row.key.slice(`ai:net:${dateKey}:`.length)), usd: row.count })),
      },
      newPhonesToday: newPhones.length === NEW_MAX ? `${NEW_MAX} or more` : newPhones.length,
      notYetSettled: running.length,
    };
  },
});

/** Clears counters nobody reads any more. Runs from crons.ts. */
export const cleanUp = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = Date.now() - 2 * DAY_MS;
    const counters = await ctx.db.query('rate_limits').withIndex('by_window', (q) => q.lt('windowStartMs', old)).take(500);
    const reservations = await ctx.db.query('ai_reservations').withIndex('by_created', (q) => q.lt('createdAt', old)).take(500);
    const days = await ctx.db
      .query('ai_daily_spend')
      .withIndex('by_day_spend', (q) => q.lt('dateKey', getSgtDateKey(new Date(Date.now() - 90 * DAY_MS))))
      .take(500);
    for (const row of [...counters, ...reservations, ...days]) await ctx.db.delete(row._id);
    return { done: Math.max(counters.length, reservations.length, days.length) < 500 };
  },
});
