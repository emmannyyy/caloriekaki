import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from './_generated/server';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { v } from 'convex/values';
import {
  accountOf,
  addToWindow,
  createProfile,
  dailyAiLimit,
  getSgtDateKey,
  isAttestOff,
  isFreeAccount,
  isProven,
  ONBOARDING_PLAN_LIFETIME_LIMIT,
  ONBOARDING_PLAN_SPEND_CAP_USD,
  profileOf,
  purgeTombstones,
  RATE_LIMIT_MAX_REQUESTS,
  RATE_LIMIT_WINDOW_MS,
  readWindow,
  round6,
  takeFromWindow,
  type Account,
} from './core';
import { attestedKey } from './attest';
import { widerNetwork } from './limits';

declare const process: { env: Record<string, string | undefined> };

/**
 * What AI may cost. Every call is reserved here first, at the most it should
 * cost, then settled to what the provider says it used. All amounts are US$.
 */

/** Everyone together, a day. */
export const DAILY_BUDGET_USD = 20;
/** Free trials and test purchases together, or a quarter of a smaller total. Taken out of the total, so they can't stop paying users. */
export const TRIAL_DAILY_BUDGET_USD = 5;
/**
 * The part of that for trials that haven't shown they are a real phone, or a
 * fifth of a smaller total. They share only this, so they can't use up what
 * proven phones have. See attest.ts.
 */
export const UNPROVEN_DAILY_BUDGET_USD = 1;
/** Everyone on a tester code or a free month from friends together, inside the paying side's share. */
export const TESTER_DAILY_BUDGET_USD = 5;
/**
 * What free accounts on one network may use, proven and unproven apart. Phones
 * on one mobile carrier can share an address. `wide` is for an IPv6 /48, which
 * one person can hold all of.
 */
export const NETWORK_DAILY_USD = {
  trial: { one: 0.75, wide: 1.5, oneKey: 'ai:net', wideKey: 'ai:wide' },
  unproven: { one: 0.25, wide: 0.5, oneKey: 'ai:unproven_net', wideKey: 'ai:unproven_wide' },
} as const;
/** Once half of a free total is used, a network past this waits for tomorrow, so the rest is left for everybody else. Twice this for a /48. */
export const FAIR_NETWORK_USD = 0.1;
/** One account, a day. Real people use a cent or two. */
export const ACCOUNT_DAILY_USD: Record<Account['kind'], number> = { trial: 0.5, sandbox: 0.5, pro: 1.5, tester: 1.5, reward: 0.5 };
export const UNPROVEN_ACCOUNT_DAILY_USD = 0.2;
/** Times one photo can be sent before it counts again: automatic retries and "something off?" fixes. */
export const TRIES_PER_PHOTO = 4;
/** Times one voice note can be sent for one answer: Coach looks things up in between. */
export const ROUNDS_PER_VOICE_NOTE = 8;
/** Different photos one scan covers: a meal, then its sides and drinks. */
export const PHOTOS_PER_SCAN = 4;
/** How long a side or drink can still join the meal. It also has to be the same day. */
export const SCAN_OPEN_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function envUsd(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function budgets(): Record<PoolName, number> {
  const total = envUsd('AI_DAILY_BUDGET_USD', DAILY_BUDGET_USD);
  const free = Math.min(total, envUsd('AI_TRIAL_DAILY_BUDGET_USD', Math.min(TRIAL_DAILY_BUDGET_USD, total / 4)));
  // Never so little that the largest request can't fit, unless there isn't enough for both.
  const share = Math.max(free / 5, Math.min(MIN_SHARE_USD, free / 2));
  const unproven = isAttestOff() ? 0 : round6(Math.min(free, envUsd('AI_UNPROVEN_DAILY_BUDGET_USD', Math.min(UNPROVEN_DAILY_BUDGET_USD, share))));
  const pro = round6(total - free);
  return { trial: round6(free - unproven), unproven, pro, tester: Math.min(pro, envUsd('AI_TESTER_DAILY_BUDGET_USD', TESTER_DAILY_BUDGET_USD)) };
}

/** Each day's total is split, so people using AI at the same moment don't block each other. */
const SHARES = 4;
/** A total too small for four shares of this gets fewer, so the largest request (about US$0.10) still fits one. */
export const MIN_SHARE_USD = 0.25;
export const sharesIn = (budget: number): number => Math.min(SHARES, Math.max(1, Math.floor(budget / MIN_SHARE_USD)));

/** `trial` is for free accounts that are proven to be real phones. */
type PoolName = 'trial' | 'unproven' | 'pro' | 'tester';
type Pool = { name: PoolName; budget: number; key: string };

const poolKey = (dateKey: string, name: PoolName, share: number) => `ai:pool:${dateKey}:${name}:${share}`;

/** All the shares together. */
async function poolUsed(ctx: QueryCtx, dateKey: string, name: PoolName, now: number): Promise<number> {
  const shares = await Promise.all(Array.from({ length: SHARES }, (_, share) => readWindow(ctx, poolKey(dateKey, name, share), now)));
  return round6(shares.reduce((sum, usd) => sum + usd, 0));
}

/**
 * Finds room for `usd` in every total this account's use counts towards.
 * Returns where to add it, or null when one of the totals is full.
 */
async function roomFor(
  ctx: QueryCtx,
  account: Account,
  proven: boolean,
  network: string,
  dateKey: string,
  usd: number,
  now: number,
): Promise<{ keys: string[]; pools: Pool[] } | null> {
  const limit = budgets();
  const free = isFreeAccount(account) ? (proven ? 'trial' : 'unproven') : null;
  const names: PoolName[] = free ? [free] : account.kind === 'tester' || account.kind === 'reward' ? ['pro', 'tester'] : ['pro'];
  const pools: Pool[] = [];
  for (const name of names) {
    const budget = limit[name];
    const shares = sharesIn(budget);
    const first = Math.floor(Math.random() * shares);
    let found: string | undefined;
    for (let i = 0; i < shares && !found; i += 1) {
      const key = poolKey(dateKey, name, (first + i) % shares);
      if (round6((await readWindow(ctx, key, now)) + usd) <= budget / shares) found = key;
    }
    if (!found) {
      console.error(`Today's AI budget is used up: ${name}`);
      return null;
    }
    pools.push({ name, budget, key: found });
  }
  const keys = pools.map((pool) => pool.key);
  if (free) {
    const { one, wide, oneKey, wideKey } = NETWORK_DAILY_USD[free];
    const wider = widerNetwork(network);
    const networks: Array<[key: string, budget: number, fair: number]> = [
      [`${oneKey}:${dateKey}:${network}`, one, FAIR_NETWORK_USD],
      ...(wider ? [[`${wideKey}:${dateKey}:${wider}`, wide, 2 * FAIR_NETWORK_USD] as [string, number, number]] : []),
    ];
    for (const [key, budget, fair] of networks) {
      const used = await readWindow(ctx, key, now);
      if (round6(used + usd) > budget) return null;
      // Reads every share, so only for networks it could apply to.
      if (used > fair && (await poolUsed(ctx, dateKey, free, now)) >= limit[free] / 2) return null;
      keys.push(key);
    }
  }
  return { keys, pools };
}

/** Logs once a day when half of a total is used, while there is still time to look. */
async function warnAtHalf(ctx: MutationCtx, { name, budget, key }: Pool, dateKey: string, now: number): Promise<void> {
  // Reading every share makes people wait for each other, so not while this one is nearly empty.
  if ((await readWindow(ctx, key, now)) < budget / sharesIn(budget) / 4) return;
  const warned = `ai:half:${dateKey}:${name}`;
  if ((await readWindow(ctx, warned, now)) > 0) return;
  const used = await poolUsed(ctx, dateKey, name, now);
  if (used < budget / 2) return;
  await addToWindow(ctx, warned, 1, now);
  console.error(`Half of today's AI budget is used: ${name}, US$${used.toFixed(2)} of US$${budget.toFixed(2)}`);
}

/** Photos a day without a meal in them that don't use up a scan. What they cost is still counted. */
const EMPTY_PHOTOS_FORGIVEN = 3;

/** A scan already counted, and the photos of it in this call. */
type Join = { scan: Doc<'photo_scans'>; hashes: string[] };

/**
 * Matches photos to scans already counted today, or returns null when this is a
 * new scan. A photo sent before belongs to its scan. A new one can join the scan
 * with the same id, within the limits above.
 */
function matchPhotos(
  scans: Doc<'photo_scans'>[],
  hashes: string[],
  { scanId, dateKey, now }: { scanId?: string; dateKey: string; now: number },
): Join[] | null {
  const joins = new Map<string, Join>();
  const join = (scan: Doc<'photo_scans'>, hash: string) => {
    const entry = joins.get(scan._id) ?? { scan, hashes: [] };
    entry.hashes.push(hash);
    joins.set(scan._id, entry);
  };
  const added: string[] = [];
  for (const hash of hashes) {
    const scan = scans.find((row) => row.photos.some((photo) => photo.hash === hash));
    if (!scan) added.push(hash);
    else if (scan.photos.find((photo) => photo.hash === hash)!.tries >= TRIES_PER_PHOTO) return null;
    else join(scan, hash);
  }
  if (added.length > 0) {
    const open = scanId ? scans.find((row) => row.scanId === scanId) : undefined;
    if (!open || open.dateKey !== dateKey || now - open.createdAt >= SCAN_OPEN_MS || open.photos.length + added.length > PHOTOS_PER_SCAN) return null;
    for (const hash of added) join(open, hash);
  }
  return [...joins.values()];
}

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
    /** The hash of the voice note in the request. */
    voice: v.optional(v.string()),
    /** A later round of an answer already being given. */
    isToolRound: v.optional(v.boolean()),
    /** The app's id for the meal being scanned. */
    scanId: v.optional(v.string()),
    estimatedUsd: v.number(),
    network: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const dateKey = getSgtDateKey(new Date(now));
    const estimatedUsd = Number.isFinite(args.estimatedUsd) ? round6(Math.max(0, args.estimatedUsd)) : 1;
    const profile = (await profileOf(ctx, args.userKey)) ?? (await createProfile(ctx, args.userKey, now));
    const account = await accountOf(ctx, profile, now);
    const proven = isProven(profile, account);
    const refuse = (reason: string, status = 429) => ({
      allowed: false as const,
      reason,
      status,
      ...usageReply(account, account.usedUsd, profile),
    });

    if (!(await takeFromWindow(ctx, `minute:${args.userKey}`, 1, RATE_LIMIT_MAX_REQUESTS, now, RATE_LIMIT_WINDOW_MS))) return refuse('rate_limited');
    if (account.kind === 'trial' && !((profile.trialExpiresAt ?? 0) > now)) return refuse('trial_expired');
    if (round6(account.usedUsd + estimatedUsd) > account.capUsd) return refuse('spend_cap_reached');
    const today = await spendOn(ctx, account.id, dateKey);
    if (round6((today?.usd ?? 0) + estimatedUsd) > (proven ? ACCOUNT_DAILY_USD[account.kind] : UNPROVEN_ACCOUNT_DAILY_USD)) return refuse('daily_limit');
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
    const hashes = [...new Set(args.photos ?? [])];
    let joins: Join[] = [];
    let newScanId: string | undefined;
    if (args.kind === 'photo') {
      // Newest first, so a photo counted again belongs to its latest scan.
      const scans = await ctx.db
        .query('photo_scans')
        .withIndex('by_account', (q) => q.eq('accountId', account.id).gte('createdAt', now - DAY_MS))
        .order('desc')
        .take(300);
      // Only photos already counted can be part of a later round.
      const isToolRound = args.isToolRound && hashes.every((hash) => scans.some((row) => row.photos.some((photo) => photo.hash === hash)));
      const matched = isToolRound ? [] : matchPhotos(scans, hashes, { scanId: args.scanId, dateKey, now });
      if (isToolRound) {
        // The rest of the same answer is chat, and isn't another try.
        counted = 'chat';
      } else if (matched) {
        counted = null;
        joins = matched;
      } else if (!scans.some((row) => row.scanId === args.scanId)) {
        // An id opens one scan. Using it again later doesn't cover more photos.
        newScanId = args.scanId;
      }
    }
    const dailyKey = counted ? `day:${counted}:${account.id}` : undefined;
    if (counted && dailyKey && (await readWindow(ctx, dailyKey, now)) + 1 > dailyAiLimit(account, counted)) {
      return refuse(counted === 'photo' ? 'daily_photo_limit' : 'daily_limit');
    }
    let voiceKey: string | undefined;
    const noteKey = args.voice && isFreeAccount(account) ? `voice:${account.id}:${args.voice}` : undefined;
    if (noteKey) {
      // Later rounds of the same answer send the note again. That isn't another note.
      const rounds = await readWindow(ctx, noteKey, now);
      if (!args.isToolRound || rounds === 0 || rounds >= ROUNDS_PER_VOICE_NOTE) voiceKey = `day:voice:${account.id}`;
      if (voiceKey && (await readWindow(ctx, voiceKey, now)) + 1 > dailyAiLimit(account, 'voice')) return refuse('daily_limit');
    }
    const room = await roomFor(ctx, account, proven, args.network, dateKey, estimatedUsd, now);
    if (!room) return refuse('busy_today', 503);

    // Everything said yes. From here on it is only writing down.
    for (const key of room.keys) await addToWindow(ctx, key, estimatedUsd, now);
    for (const pool of room.pools) await warnAtHalf(ctx, pool, dateKey, now);
    for (const key of [dailyKey, noteKey, voiceKey]) if (key) await addToWindow(ctx, key, 1, now);
    const scans: Array<{ id: Id<'photo_scans'>; hashes: string[] }> = [];
    if (counted === 'photo' && dailyKey) {
      const id = await ctx.db.insert('photo_scans', {
        accountId: account.id,
        ...(newScanId ? { scanId: newScanId } : {}),
        dateKey,
        dailyKey,
        photos: hashes.map((hash) => ({ hash, tries: 1 })),
        uses: 1,
        createdAt: now,
      });
      scans.push({ id, hashes });
    }
    for (const { scan, hashes: sent } of joins) {
      const known = scan.photos.map((photo) => (sent.includes(photo.hash) ? { ...photo, tries: photo.tries + 1 } : photo));
      const added = sent.filter((hash) => !scan.photos.some((photo) => photo.hash === hash)).map((hash) => ({ hash, tries: 1 }));
      await ctx.db.patch(scan._id, { photos: [...known, ...added], uses: scan.uses + 1 });
      scans.push({ id: scan._id, hashes: sent });
    }
    const usedUsd = round6(account.usedUsd + estimatedUsd);
    await setSpend(ctx, account, usedUsd, now);
    if (isPlan) {
      await ctx.db.patch(profile._id, {
        onboardingPlansUsed: (profile.onboardingPlansUsed ?? 0) + 1,
        onboardingSpendUsd: round6((profile.onboardingSpendUsd ?? 0) + estimatedUsd),
      });
    }
    await addToDay(ctx, account, dateKey, estimatedUsd, 1);
    const tester = profile.testerId && account.kind !== 'reward' ? await ctx.db.get(profile.testerId) : null;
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
      pools: room.keys,
      // A photo's daily count is kept with its scan, because several tries share it.
      ...(dailyKey && counted !== 'photo' ? { dailyKey } : {}),
      ...(voiceKey ? { voiceKey } : {}),
      scans,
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

const spendOn = (ctx: QueryCtx, accountId: string, dateKey: string) =>
  ctx.db
    .query('ai_daily_spend')
    .withIndex('by_account', (q) => q.eq('accountId', accountId).eq('dateKey', dateKey))
    .first();

async function addToDay(ctx: MutationCtx, account: Pick<Account, 'id' | 'kind'>, dateKey: string, usd: number, requests: number) {
  const row = await spendOn(ctx, account.id, dateKey);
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
    /** True when the photo had no meal in it. Their first few a day don't use up a scan. */
    empty: v.optional(v.boolean()),
  },
  handler: async (ctx, { reservationId, usd, failed, empty }) => {
    const now = Date.now();
    const held = await ctx.db.get(reservationId);
    if (!held) return { settled: false };
    await ctx.db.delete(reservationId);
    const forgiven =
      !failed && empty === true && (held.scans ?? []).length > 0 && (await takeFromWindow(ctx, `day:empty:${held.accountId}`, 1, EMPTY_PHOTOS_FORGIVEN, now));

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
      const day = await spendOn(ctx, held.accountId, held.dateKey);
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
    if (failed || forgiven) {
      for (const key of [held.dailyKey, held.voiceKey]) if (key) await addToWindow(ctx, key, -1, now, held.createdAt);
      for (const { id, hashes } of held.scans ?? []) {
        const scan = await ctx.db.get(id);
        if (!scan) continue;
        if (scan.uses <= 1) {
          // Every try failed, so the scan is given back, once.
          await addToWindow(ctx, scan.dailyKey, -1, now, scan.createdAt);
          await ctx.db.delete(id);
          continue;
        }
        const photos = scan.photos
          .map((photo) => (hashes.includes(photo.hash) ? { ...photo, tries: photo.tries - 1 } : photo))
          .filter((photo) => photo.tries > 0);
        await ctx.db.patch(id, { photos, uses: scan.uses - 1 });
      }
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
    const pool = async (name: PoolName) => ({ usedUsd: await poolUsed(ctx, dateKey, name, now), limitUsd: limit[name] });
    const top = await ctx.db.query('ai_daily_spend').withIndex('by_day_spend', (q) => q.eq('dateKey', dateKey)).order('desc').take(10);
    const networks = async (name: keyof typeof NETWORK_DAILY_USD) => {
      const { one, oneKey } = NETWORK_DAILY_USD[name];
      const prefix = `${oneKey}:${dateKey}:`;
      const rows = await ctx.db.query('rate_limits').withIndex('by_key', (q) => q.gte('key', prefix).lt('key', `${oneKey}:${dateKey};`)).take(1000);
      return {
        count: rows.length,
        limitUsd: one,
        top: rows
          .sort((a, b) => b.count - a.count)
          .slice(0, 5)
          .map((row) => ({ network: masked(row.key.slice(prefix.length)), usd: row.count })),
      };
    };
    const NEW_MAX = 5000;
    const newPhones = await ctx.db.query('profiles').withIndex('by_creation_time', (q) => q.gte('_creationTime', dayStart)).take(NEW_MAX);
    const attested = newPhones.filter((row) => row.attestedAt !== undefined).length;
    const running = await ctx.db.query('ai_reservations').withIndex('by_created', (q) => q.gte('createdAt', now - 5 * 60_000)).take(1000);
    return {
      day: dateKey,
      // Testers and free months from friends share `tester`, and are also counted in pro.
      // Trial is phones proven to be real. Unproven is every other free account.
      pools: { trial: await pool('trial'), unproven: await pool('unproven'), pro: await pool('pro'), tester: await pool('tester') },
      topAccounts: top.map((row) => ({ account: masked(row.accountId), kind: row.kind, usd: row.usd, requests: row.requests })),
      trialNetworks: await networks('trial'),
      unprovenNetworks: await networks('unproven'),
      newPhonesToday: newPhones.length === NEW_MAX ? `${NEW_MAX} or more` : newPhones.length,
      newPhonesByProof: { attested, unproven: newPhones.length - attested },
      /** Older phones that proved themselves today are in this one too. */
      attestedToday: await readWindow(ctx, attestedKey(dateKey), now),
      notYetSettled: running.length,
    };
  },
});

/** Clears counters nobody reads any more. Runs from crons.ts. */
export const cleanUp = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ done: boolean }> => {
    const now = Date.now();
    const old = now - 2 * DAY_MS;
    const counters = await ctx.db.query('rate_limits').withIndex('by_expiry', (q) => q.gte('expiresAt', 0).lt('expiresAt', now)).take(500);
    // Rows from before `expiresAt` existed. The longest any of them ran was a week.
    const olderCounters = await ctx.db
      .query('rate_limits')
      .withIndex('by_expiry', (q) => q.eq('expiresAt', undefined).lt('windowStartMs', now - 8 * DAY_MS))
      .take(500);
    const reservations = await ctx.db.query('ai_reservations').withIndex('by_created', (q) => q.lt('createdAt', old)).take(500);
    const days = await ctx.db
      .query('ai_daily_spend')
      .withIndex('by_day_spend', (q) => q.lt('dateKey', getSgtDateKey(new Date(now - 90 * DAY_MS))))
      .take(500);
    const scans = await ctx.db.query('photo_scans').withIndex('by_created', (q) => q.lt('createdAt', old)).take(500);
    const challenges = await ctx.db.query('attest_challenges').withIndex('by_expiry', (q) => q.lt('expiresAt', now)).take(500);
    const tombstoneCutoff = now - 90 * DAY_MS;
    const tombstones = await ctx.db
      .query('meals')
      .withIndex('by_deleted_at', (q) => q.eq('deleted', true).lt('deletedAt', tombstoneCutoff))
      .take(500);
    for (const row of [...counters, ...olderCounters, ...reservations, ...days, ...scans, ...challenges]) await ctx.db.delete(row._id);
    await purgeTombstones(ctx, tombstones);
    const done = Math.max(counters.length, olderCounters.length, reservations.length, days.length, scans.length, challenges.length, tombstones.length) < 500;
    if (!done) await ctx.scheduler.runAfter(0, internal.ai.cleanUp, {});
    return { done };
  },
});
