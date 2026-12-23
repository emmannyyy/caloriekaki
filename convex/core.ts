import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from './_generated/server';
import { v } from 'convex/values';

declare const process: { env: Record<string, string | undefined> };

const DEFAULT_GOALS = {
  caloriesKcal: 2000,
  proteinG: 140,
  carbsG: 220,
  fatG: 65,
  waterMl: 2500,
  goalMode: 'maintain',
  reminders: {
    breakfast: { enabled: true, hour: 8, minute: 30 },
    lunch: { enabled: true, hour: 12, minute: 30 },
    dinner: { enabled: true, hour: 19, minute: 0 },
  },
};

const STARTER_HABITS = [
  { habitId: 'water', name: 'Drink 2.5L Water', icon: 'droplet', targetCount: 8, unit: 'cups', color: '#2563EB', sortOrder: 0 },
  { habitId: 'protein', name: 'Hit Protein Target', icon: 'target', targetCount: 1, unit: 'day', color: '#15803D', sortOrder: 1 },
  { habitId: 'kosong', name: 'No Sugary Drinks (Kosong)', icon: 'leaf', targetCount: 1, unit: 'day', color: '#D97706', sortOrder: 2 },
  { habitId: 'meals', name: 'Log All 3 Meals', icon: 'utensils', targetCount: 3, unit: 'meals', color: '#E85D2A', sortOrder: 3 },
];

export const TRIAL_DURATION_MS = 3 * 24 * 60 * 60 * 1000;
export const TRIAL_SPEND_CAP_USD = 5.0;
export const DEFAULT_PRO_SPEND_CAP_USD = 20.0;
export const ONBOARDING_PLAN_LIFETIME_LIMIT = 2;
export const ONBOARDING_PLAN_SPEND_CAP_USD = 0.75;
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX_REQUESTS = 20;
/** AI requests one person can make in 24 hours. One Coach message can take a few. */
export const DAILY_AI_LIMITS: Record<string, { byok_free: number; paid_pro: number }> = {
  /** Meals scanned by photo. */
  photo: { byok_free: 3, paid_pro: 120 },
  /** Meals typed in. */
  scan: { byok_free: 40, paid_pro: 120 },
  chat: { byok_free: 150, paid_pro: 400 },
};
/**
 * Stops everyone's AI for the day if the total runs away, for example when
 * someone scripts many fake devices. Counted in our own estimates, which are
 * well above real cost. Override with AI_DAILY_BUDGET_USD.
 */
export const GLOBAL_DAILY_BUDGET_USD = 40;
/** Split so people using AI at the same moment don't block each other. */
const BUDGET_SHARDS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Tries one photo can have before it counts again: automatic retries and "something off?" fixes. */
const TRIES_PER_PHOTO = 4;
export const DEVICE_SESSION_WINDOW_MS = 60 * 60 * 1000;
/** Per device. */
export const DEVICE_SESSION_MAX_PER_DEVICE = 5;
/** Per IP: offices, campuses and mobile carriers put many people behind one address. */
export const DEVICE_SESSION_MAX_PER_IP = 40;

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function getSgtDateKey(now = new Date()): string {
  const sgt = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return sgt.toISOString().slice(0, 10);
}

export const registerApiToken = internalMutation({
  args: {
    userKey: v.string(),
    label: v.string(),
    tokenHash: v.string(),
    scopes: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const existingProfile = await ctx.db
      .query('profiles')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .first();

    if (!existingProfile) {
      const now = Date.now();
      await ctx.db.insert('profiles', {
        userKey: args.userKey,
        tier: 'byok_free',
        dailyScanLimit: 10,
        trialScansUsed: 0,
        goalsJson: JSON.stringify(DEFAULT_GOALS),
        createdAt: now,
        trialStartedAt: now,
        trialExpiresAt: now + TRIAL_DURATION_MS,
        spendCapUsd: TRIAL_SPEND_CAP_USD,
        spendUsedUsd: 0,
        onboardingPlansUsed: 0,
        onboardingSpendUsd: 0,
      });
      for (const h of STARTER_HABITS) {
        await ctx.db.insert('habits', {
          ...h,
          userKey: args.userKey,
          archived: false,
        });
      }
    }

    await ctx.db.insert('api_tokens', {
      userKey: args.userKey,
      label: args.label,
      tokenHash: args.tokenHash,
      scopes: args.scopes ?? ['read', 'write', 'ai'],
      createdAt: Date.now(),
    });
    return { ok: true };
  },
});

export const resolveApiToken = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    const token = await ctx.db
      .query('api_tokens')
      .withIndex('by_token_hash', (q) => q.eq('tokenHash', args.tokenHash))
      .first();
    if (!token || token.revokedAt) return null;
    return {
      userKey: token.userKey,
      scopes: token.scopes,
      label: token.label,
    };
  },
});

export const getGoals = internalQuery({
  args: { userKey: v.string() },
  handler: async (ctx, args) => {
    const profile = await ctx.db
      .query('profiles')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .first();
    if (!profile) return DEFAULT_GOALS;
    try {
      return JSON.parse(profile.goalsJson);
    } catch {
      return DEFAULT_GOALS;
    }
  },
});

export const saveGoals = internalMutation({
  args: { userKey: v.string(), goalsJson: v.string() },
  handler: async (ctx, args) => {
    const profile = await ctx.db
      .query('profiles')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .first();
    if (profile) {
      await ctx.db.patch(profile._id, { goalsJson: args.goalsJson });
    } else {
      await ctx.db.insert('profiles', {
        userKey: args.userKey,
        tier: 'byok_free',
        dailyScanLimit: 10,
        trialScansUsed: 0,
        goalsJson: args.goalsJson,
        createdAt: Date.now(),
      });
    }
    return { ok: true };
  },
});

export const logMeal = internalMutation({
  args: {
    userKey: v.string(),
    title: v.string(),
    mealType: v.string(),
    dateKey: v.optional(v.string()),
    notes: v.optional(v.string()),
    photoUrl: v.optional(v.string()),
    aiProvider: v.optional(v.string()),
    aiModel: v.optional(v.string()),
    items: v.array(
      v.object({
        name: v.string(),
        matchedFoodId: v.optional(v.string()),
        portionLabel: v.optional(v.string()),
        portionMultiplier: v.optional(v.number()),
        grams: v.optional(v.number()),
        calories: v.number(),
        proteinG: v.number(),
        carbsG: v.number(),
        fatG: v.number(),
        source: v.optional(v.string()),
        sourceLabel: v.optional(v.string()),
        uncertaintyPct: v.optional(v.number()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const dateKey = args.dateKey ?? getSgtDateKey();
    const loggedAt = new Date().toISOString();
    const mealId = `meal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const totalCalories = Math.round(args.items.reduce((s, i) => s + i.calories, 0));
    const totalProteinG = Number(args.items.reduce((s, i) => s + i.proteinG, 0).toFixed(1));
    const totalCarbsG = Number(args.items.reduce((s, i) => s + i.carbsG, 0).toFixed(1));
    const totalFatG = Number(args.items.reduce((s, i) => s + i.fatG, 0).toFixed(1));
    const uncertaintyPct = args.items.length
      ? Math.round(args.items.reduce((s, i) => s + (i.uncertaintyPct ?? 7), 0) / args.items.length)
      : 8;

    await ctx.db.insert('meals', {
      mealId,
      userKey: args.userKey,
      loggedAt,
      dateKey,
      mealType: args.mealType,
      title: args.title,
      photoUrl: args.photoUrl,
      notes: args.notes,
      totalCalories,
      totalProteinG,
      totalCarbsG,
      totalFatG,
      uncertaintyPct,
      aiProvider: args.aiProvider ?? 'mcp_agent',
      aiModel: args.aiModel ?? 'external',
      itemsJson: JSON.stringify(args.items),
      createdAt: Date.now(),
    });

    return {
      id: mealId,
      dateKey,
      loggedAt,
      title: args.title,
      mealType: args.mealType,
      totalCalories,
      totalProteinG,
      totalCarbsG,
      totalFatG,
      uncertaintyPct,
    };
  },
});

export const getDailySummary = internalQuery({
  args: { userKey: v.string(), dateKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const dateKey = args.dateKey ?? getSgtDateKey();
    const meals = await ctx.db
      .query('meals')
      .withIndex('by_user_date', (q) => q.eq('userKey', args.userKey).eq('dateKey', dateKey))
      .collect();

    const profile = await ctx.db
      .query('profiles')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .first();

    let goals = DEFAULT_GOALS;
    if (profile) {
      try {
        goals = JSON.parse(profile.goalsJson);
      } catch {
        goals = DEFAULT_GOALS;
      }
    }

    const totalCalories = Math.round(meals.reduce((s, m) => s + m.totalCalories, 0));
    const totalProteinG = Number(meals.reduce((s, m) => s + m.totalProteinG, 0).toFixed(1));
    const totalCarbsG = Number(meals.reduce((s, m) => s + m.totalCarbsG, 0).toFixed(1));
    const totalFatG = Number(meals.reduce((s, m) => s + m.totalFatG, 0).toFixed(1));

    return {
      dateKey,
      totalCalories,
      totalProteinG,
      totalCarbsG,
      totalFatG,
      remainingCalories: Math.max(0, goals.caloriesKcal - totalCalories),
      mealCount: meals.length,
      goals,
      meals: meals.map((m) => ({
        id: m.mealId,
        loggedAt: m.loggedAt,
        dateKey: m.dateKey,
        mealType: m.mealType,
        title: m.title,
        totalCalories: m.totalCalories,
        totalProteinG: m.totalProteinG,
        totalCarbsG: m.totalCarbsG,
        totalFatG: m.totalFatG,
        uncertaintyPct: m.uncertaintyPct,
        items: JSON.parse(m.itemsJson || '[]'),
      })),
    };
  },
});

export const logHabit = internalMutation({
  args: {
    userKey: v.string(),
    habitNameOrId: v.string(),
    delta: v.optional(v.number()),
    dateKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const dateKey = args.dateKey ?? getSgtDateKey();
    const delta = args.delta ?? 1;
    const habits = await ctx.db
      .query('habits')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .collect();

    const needle = args.habitNameOrId.toLowerCase().trim();
    const match = habits.find(
      (h) => h.habitId.toLowerCase() === needle || h.name.toLowerCase().includes(needle),
    );
    const habitId = match ? match.habitId : needle;
    const habitName = match ? match.name : args.habitNameOrId;

    const existing = await ctx.db
      .query('habit_logs')
      .withIndex('by_user_habit_date', (q) =>
        q.eq('userKey', args.userKey).eq('habitId', habitId).eq('dateKey', dateKey),
      )
      .first();

    const nextCount = Math.max(0, (existing?.count ?? 0) + delta);
    const updatedAt = new Date().toISOString();

    if (existing) {
      await ctx.db.patch(existing._id, { count: nextCount, updatedAt });
    } else {
      await ctx.db.insert('habit_logs', {
        userKey: args.userKey,
        habitId,
        dateKey,
        count: nextCount,
        updatedAt,
      });
    }

    return { habitId, name: habitName, dateKey, count: nextCount, targetCount: match?.targetCount ?? 1 };
  },
});

export const exportUserData = internalQuery({
  args: { userKey: v.string() },
  handler: async (ctx, args) => {
    const meals = await ctx.db
      .query('meals')
      .withIndex('by_user', (q) => q.eq('userKey', args.userKey))
      .collect();
    const habits = await ctx.db
      .query('habits')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .collect();
    const profile = await ctx.db
      .query('profiles')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .first();

    return {
      schemaVersion: '1.0.0',
      app: 'Otterly Fit',
      exportedAt: new Date().toISOString(),
      goals: profile ? JSON.parse(profile.goalsJson) : DEFAULT_GOALS,
      meals: meals.map((m) => ({
        id: m.mealId,
        loggedAt: m.loggedAt,
        dateKey: m.dateKey,
        mealType: m.mealType,
        title: m.title,
        totalCalories: m.totalCalories,
        totalProteinG: m.totalProteinG,
        totalCarbsG: m.totalCarbsG,
        totalFatG: m.totalFatG,
        uncertaintyPct: m.uncertaintyPct,
        items: JSON.parse(m.itemsJson || '[]'),
      })),
      habits,
    };
  },
});

export const consumeAiScanQuota = internalMutation({
  args: { userKey: v.string(), dateKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const dateKey = args.dateKey ?? getSgtDateKey();
    let profile = await ctx.db
      .query('profiles')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .first();

    if (!profile) {
      const id = await ctx.db.insert('profiles', {
        userKey: args.userKey,
        tier: 'byok_free',
        dailyScanLimit: 10,
        trialScansUsed: 0,
        goalsJson: JSON.stringify(DEFAULT_GOALS),
        createdAt: Date.now(),
      });
      profile = (await ctx.db.get(id))!;
    }

    if (profile.tier === 'byok_free') {
      if (profile.trialScansUsed >= 3) {
        return { allowed: false, reason: 'trial_exhausted', remaining: 0, tier: 'byok_free' };
      }
      await ctx.db.patch(profile._id, { trialScansUsed: profile.trialScansUsed + 1 });
      return {
        allowed: true,
        reason: 'trial_ok',
        remaining: 3 - (profile.trialScansUsed + 1),
        tier: 'byok_free',
      };
    }

    const usage = await ctx.db
      .query('daily_ai_usage')
      .withIndex('by_user_date', (q) => q.eq('userKey', args.userKey).eq('dateKey', dateKey))
      .first();

    const used = usage?.scansUsed ?? 0;
    const limit = profile.dailyScanLimit || 10;
    if (used >= limit) {
      return { allowed: false, reason: 'daily_limit_reached', remaining: 0, tier: 'paid_pro' };
    }

    if (usage) {
      await ctx.db.patch(usage._id, { scansUsed: used + 1 });
    } else {
      await ctx.db.insert('daily_ai_usage', { userKey: args.userKey, dateKey, scansUsed: 1 });
    }

    return { allowed: true, reason: 'pro_ok', remaining: limit - (used + 1), tier: 'paid_pro' };
  },
});


/* -------------------------------------------------------------------------- */
/* v3.0 Cloud trial sessions, usage, atomic budget/rate limits & memory       */
/* -------------------------------------------------------------------------- */

export const createDeviceSession = internalMutation({
  args: {
    userKey: v.string(),
    deviceFingerprint: v.string(),
    tokenHash: v.string(),
    ip: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    // Hourly caps on new sessions per IP and per device (atomic via rate_limits).
    // Skip the shared IP bucket when the caller could not resolve an IP, so
    // devices behind an unknown-IP proxy can never exhaust one global bucket.
    const rateLimits = [
      ...(args.ip ? [{ key: `device_session_hour:${args.ip}`, max: DEVICE_SESSION_MAX_PER_IP }] : []),
      {
        key: `device_session_hour_device:${args.deviceFingerprint || args.userKey}`,
        max: DEVICE_SESSION_MAX_PER_DEVICE,
      },
    ];

    // Check EVERY bucket before mutating ANY of them: a blocked device must not
    // consume the shared Wi-Fi IP quota (or vice versa).
    const existingLimits: Array<{
      key: string;
      existing: { _id: any; windowStartMs: number; count: number } | null;
    }> = [];
    for (const { key, max } of rateLimits) {
      const existingRl = await ctx.db
        .query('rate_limits')
        .withIndex('by_key', (q) => q.eq('key', key))
        .first();
      if (
        existingRl &&
        now - existingRl.windowStartMs < DEVICE_SESSION_WINDOW_MS &&
        existingRl.count >= max
      ) {
        return {
          allowed: false,
          reason: 'rate_limited',
          status: 429,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((existingRl.windowStartMs + DEVICE_SESSION_WINDOW_MS - now) / 1000),
          ),
        };
      }
      existingLimits.push({ key, existing: existingRl });
    }

    for (const { key, existing } of existingLimits) {
      if (!existing || now - existing.windowStartMs >= DEVICE_SESSION_WINDOW_MS) {
        if (existing) {
          await ctx.db.patch(existing._id, { windowStartMs: now, count: 1 });
        } else {
          await ctx.db.insert('rate_limits', { key, windowStartMs: now, count: 1 });
        }
      } else {
        await ctx.db.patch(existing._id, { count: existing.count + 1 });
      }
    }

    let profile = await ctx.db
      .query('profiles')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .first();

    if (!profile) {
      const profileId = await ctx.db.insert('profiles', {
        userKey: args.userKey,
        tier: 'byok_free',
        dailyScanLimit: 10,
        trialScansUsed: 0,
        goalsJson: JSON.stringify(DEFAULT_GOALS),
        createdAt: now,
        trialStartedAt: now,
        trialExpiresAt: now + TRIAL_DURATION_MS,
        spendCapUsd: TRIAL_SPEND_CAP_USD,
        spendUsedUsd: 0,
        onboardingPlansUsed: 0,
        onboardingSpendUsd: 0,
        deviceFingerprint: args.deviceFingerprint,
      });
      for (const h of STARTER_HABITS) {
        await ctx.db.insert('habits', {
          ...h,
          userKey: args.userKey,
          archived: false,
        });
      }
      profile = (await ctx.db.get(profileId))!;
    } else {
      const patch: Record<string, unknown> = {};
      if (typeof profile.trialStartedAt !== 'number') patch.trialStartedAt = now;
      if (typeof profile.trialExpiresAt !== 'number') {
        patch.trialExpiresAt = now + TRIAL_DURATION_MS;
      }
      if (typeof profile.spendCapUsd !== 'number') {
        patch.spendCapUsd =
          profile.tier === 'paid_pro' ? DEFAULT_PRO_SPEND_CAP_USD : TRIAL_SPEND_CAP_USD;
      }
      if (typeof profile.spendUsedUsd !== 'number') patch.spendUsedUsd = 0;
      if (typeof profile.onboardingPlansUsed !== 'number') patch.onboardingPlansUsed = 0;
      if (typeof profile.onboardingSpendUsd !== 'number') patch.onboardingSpendUsd = 0;
      if (!profile.deviceFingerprint) patch.deviceFingerprint = args.deviceFingerprint;
      if (Object.keys(patch).length > 0) {
        await ctx.db.patch(profile._id, patch);
        profile = (await ctx.db.get(profile._id))!;
      }
    }

    await ctx.db.insert('api_tokens', {
      userKey: args.userKey,
      label: 'Cloud device session',
      tokenHash: args.tokenHash,
      scopes: ['read', 'write', 'ai'],
      createdAt: now,
    });

    return {
      allowed: true,
      userKey: args.userKey,
      tier: tierOf(profile, now),
      trialStartedAt: profile.trialStartedAt ?? now,
      trialExpiresAt: profile.trialExpiresAt ?? now + TRIAL_DURATION_MS,
      spendCapUsd:
        profile.spendCapUsd ??
        (profile.tier === 'paid_pro' ? DEFAULT_PRO_SPEND_CAP_USD : TRIAL_SPEND_CAP_USD),
      spendUsedUsd: profile.spendUsedUsd ?? 0,
      onboardingPlansUsed: profile.onboardingPlansUsed ?? 0,
    };
  },
});

export const getUsage = internalQuery({
  args: { userKey: v.string() },
  handler: async (ctx, args) => {
    const profile = await ctx.db
      .query('profiles')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .first();
    const now = Date.now();
    if (!profile) {
      return {
        tier: 'byok_free' as const,
        trialActive: false,
        trialExpiresAt: 0,
        spendCapUsd: TRIAL_SPEND_CAP_USD,
        spendUsedUsd: 0,
        remainingUsd: TRIAL_SPEND_CAP_USD,
        onboardingPlansUsed: 0,
        photosLeftToday: DAILY_AI_LIMITS.photo.byok_free,
      };
    }
    const tier = tierOf(profile, now);
    const trialExpiresAt = profile.trialExpiresAt ?? 0;
    const trialActive = tier === 'byok_free' && trialExpiresAt > now;
    const spendCapUsd =
      profile.spendCapUsd ??
      (tier === 'paid_pro' ? DEFAULT_PRO_SPEND_CAP_USD : TRIAL_SPEND_CAP_USD);
    const spendUsedUsd = profile.spendUsedUsd ?? 0;
    const remainingUsd = round6(Math.max(0, spendCapUsd - spendUsedUsd));
    const tester = tier === 'paid_pro' && profile.testerId ? await ctx.db.get(profile.testerId) : null;
    return {
      ...(tester?.active ? { testerName: tester.name } : {}),
      tier,
      trialActive,
      trialExpiresAt,
      spendCapUsd,
      spendUsedUsd,
      remainingUsd,
      onboardingPlansUsed: profile.onboardingPlansUsed ?? 0,
      photosLeftToday: Math.max(0, DAILY_AI_LIMITS.photo[tier] - (await readWindow(ctx, `day:photo:${args.userKey}`, now))),
    };
  },
});

type Tier = 'byok_free' | 'paid_pro';

/** Paid access ends by itself, even if Apple's message about it never arrives. */
export function tierOf(profile: { tier: Tier; proExpiresAt?: number } | null, now: number): Tier {
  if (profile?.tier !== 'paid_pro') return 'byok_free';
  return profile.proExpiresAt === undefined || profile.proExpiresAt > now ? 'paid_pro' : 'byok_free';
}

/** Records a purchase Apple has signed. Only `purchases.ts` calls this. */
export const applyPurchase = internalMutation({
  args: {
    /** Left out for messages from Apple, which don't know our user. */
    userKey: v.optional(v.string()),
    originalTransactionId: v.string(),
    productId: v.string(),
    expiresAt: v.number(),
    revoked: v.boolean(),
    sandbox: v.boolean(),
    signedAt: v.number(),
  },
  handler: async (ctx, { userKey, ...purchase }) => {
    const now = Date.now();
    const known = await ctx.db
      .query('purchases')
      .withIndex('by_transaction', (q) => q.eq('originalTransactionId', purchase.originalTransactionId))
      .first();
    const owner = userKey ?? known?.userKey;
    if (!owner) return { activeUntil: 0 };

    // Messages can arrive out of order; the newest one Apple signed wins.
    const current = known && known.signedAt > purchase.signedAt ? { ...purchase, expiresAt: known.expiresAt, revoked: known.revoked, signedAt: known.signedAt } : purchase;
    if (known) await ctx.db.patch(known._id, { ...current, userKey: owner });
    else await ctx.db.insert('purchases', { ...current, userKey: owner });

    const profileOf = (key: string) => ctx.db.query('profiles').withIndex('by_user_key', (q) => q.eq('userKey', key)).first();
    // One subscription covers one phone at a time, so it moves with a restore.
    if (known && known.userKey !== owner) {
      const before = await profileOf(known.userKey);
      if (before) await ctx.db.patch(before._id, { tier: 'byok_free', proExpiresAt: 0, spendCapUsd: TRIAL_SPEND_CAP_USD });
    }
    const profile = await profileOf(owner);
    const activeUntil = current.revoked ? 0 : current.expiresAt;
    if (profile) {
      const wasPro = tierOf(profile, now) === 'paid_pro';
      if (activeUntil > now) {
        await ctx.db.patch(profile._id, {
          tier: 'paid_pro',
          proExpiresAt: activeUntil,
          ...(wasPro ? {} : { spendCapUsd: DEFAULT_PRO_SPEND_CAP_USD, spendUsedUsd: 0, allowanceStartedAt: now }),
        });
      } else if (profile.proExpiresAt !== undefined) {
        await ctx.db.patch(profile._id, { tier: 'byok_free', proExpiresAt: 0, spendCapUsd: TRIAL_SPEND_CAP_USD });
      }
    }
    return { activeUntil };
  },
});

/** Adds to a 24-hour total, or returns false and adds nothing if it would pass the limit. */
export async function takeFromWindow(ctx: MutationCtx, key: string, amount: number, limit: number, now: number): Promise<boolean> {
  const row = await ctx.db.query('rate_limits').withIndex('by_key', (q) => q.eq('key', key)).first();
  const fresh = !row || now - row.windowStartMs >= DAY_MS;
  const total = round6((fresh ? 0 : row.count) + amount);
  if (total > limit) return false;
  if (row) await ctx.db.patch(row._id, fresh ? { windowStartMs: now, count: total } : { count: total });
  else await ctx.db.insert('rate_limits', { key, windowStartMs: now, count: total });
  return true;
}

async function readWindow(ctx: QueryCtx, key: string, now: number): Promise<number> {
  const row = await ctx.db.query('rate_limits').withIndex('by_key', (q) => q.eq('key', key)).first();
  return row && now - row.windowStartMs < DAY_MS ? row.count : 0;
}

/** Gives a photo scan back when our AI failed to answer. */
export const refundPhoto = internalMutation({
  args: { userKey: v.string(), scanId: v.optional(v.string()) },
  handler: async (ctx, { userKey, scanId }) => {
    const now = Date.now();
    if (scanId) {
      const key = `try:${userKey}:${scanId}`;
      const tries = await readWindow(ctx, key, now);
      if (tries > 0) await takeFromWindow(ctx, key, -1, TRIES_PER_PHOTO, now);
      // Earlier tries got an answer, so the scan itself was used.
      if (tries > 1) return;
    }
    const key = `day:photo:${userKey}`;
    if ((await readWindow(ctx, key, now)) > 0) await takeFromWindow(ctx, key, -1, Infinity, now);
  },
});

async function takeGlobalBudget(ctx: MutationCtx, usd: number, now: number): Promise<boolean> {
  const configured = Number(process.env.AI_DAILY_BUDGET_USD);
  const budget = Number.isFinite(configured) && configured > 0 ? configured : GLOBAL_DAILY_BUDGET_USD;
  const first = Math.floor(Math.random() * BUDGET_SHARDS);
  // A full share tries one other before giving up.
  for (const shard of [first, (first + 1) % BUDGET_SHARDS]) {
    if (await takeFromWindow(ctx, `day:global:${shard}`, usd, budget / BUDGET_SHARDS, now)) return true;
  }
  console.error('Daily AI budget reached');
  return false;
}

export const consumeBudgetAndRateLimit = internalMutation({
  args: {
    userKey: v.string(),
    endpoint: v.string(),
    estimatedUsd: v.number(),
    /** Ties retries and corrections to the photo they belong to. */
    scanId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const endpoint = args.endpoint.trim().toLowerCase();
    const estimatedUsd = Number.isFinite(args.estimatedUsd)
      ? Math.max(0, args.estimatedUsd)
      : 0;

    // 1. Per-minute burst rate limit: max 20 requests / 60s per userKey.
    const rlKey = `minute:${args.userKey}`;
    const existingRl = await ctx.db
      .query('rate_limits')
      .withIndex('by_key', (q) => q.eq('key', rlKey))
      .first();

    if (!existingRl || now - existingRl.windowStartMs >= RATE_LIMIT_WINDOW_MS) {
      if (existingRl) {
        await ctx.db.patch(existingRl._id, { windowStartMs: now, count: 1 });
      } else {
        await ctx.db.insert('rate_limits', { key: rlKey, windowStartMs: now, count: 1 });
      }
    } else if (existingRl.count >= RATE_LIMIT_MAX_REQUESTS) {
      const profile = await ctx.db
        .query('profiles')
        .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
        .first();
      const tier = tierOf(profile, now);
      const spendCapUsd =
        profile?.spendCapUsd ??
        (tier === 'paid_pro' ? DEFAULT_PRO_SPEND_CAP_USD : TRIAL_SPEND_CAP_USD);
      const spendUsedUsd = profile?.spendUsedUsd ?? 0;
      return {
        allowed: false,
        reason: 'rate_limited',
        status: 429,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((existingRl.windowStartMs + RATE_LIMIT_WINDOW_MS - now) / 1000),
        ),
        tier,
        spendCapUsd,
        spendUsedUsd,
        remainingUsd: round6(Math.max(0, spendCapUsd - spendUsedUsd)),
        onboardingPlansUsed: profile?.onboardingPlansUsed ?? 0,
        trialExpiresAt: profile?.trialExpiresAt ?? 0,
      };
    } else {
      await ctx.db.patch(existingRl._id, { count: existingRl.count + 1 });
    }

    // 2. Load (or create) profile for budget enforcement.
    let profile = await ctx.db
      .query('profiles')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .first();
    if (!profile) {
      const profileId = await ctx.db.insert('profiles', {
        userKey: args.userKey,
        tier: 'byok_free',
        dailyScanLimit: 10,
        trialScansUsed: 0,
        goalsJson: JSON.stringify(DEFAULT_GOALS),
        createdAt: now,
        trialStartedAt: now,
        trialExpiresAt: now + TRIAL_DURATION_MS,
        spendCapUsd: TRIAL_SPEND_CAP_USD,
        spendUsedUsd: 0,
        onboardingPlansUsed: 0,
        onboardingSpendUsd: 0,
      });
      profile = (await ctx.db.get(profileId))!;
    }

    const tier = tierOf(profile, now);
    if (tier === 'paid_pro' && now - (profile.allowanceStartedAt ?? 0) >= 30 * DAY_MS) {
      await ctx.db.patch(profile._id, { spendUsedUsd: 0, allowanceStartedAt: now });
      profile = { ...profile, spendUsedUsd: 0, allowanceStartedAt: now };
    }
    const spendCapUsd =
      profile.spendCapUsd ??
      (tier === 'paid_pro' ? DEFAULT_PRO_SPEND_CAP_USD : TRIAL_SPEND_CAP_USD);
    const spendUsedUsd = profile.spendUsedUsd ?? 0;
    const onboardingPlansUsed = profile.onboardingPlansUsed ?? 0;
    const onboardingSpendUsd = profile.onboardingSpendUsd ?? 0;
    const trialExpiresAt = profile.trialExpiresAt ?? 0;
    const remainingUsd = round6(Math.max(0, spendCapUsd - spendUsedUsd));

    const denied = (reason: string, extra: Record<string, unknown> = {}) => ({
      allowed: false,
      reason,
      status: 429,
      tier,
      spendCapUsd,
      spendUsedUsd,
      remainingUsd,
      onboardingPlansUsed,
      trialExpiresAt,
      ...extra,
    });

    // 3. Onboarding plan: active trial + global spend cap + max 2 calls lifetime,
    //    budgeted up to $0.75.
    if (endpoint === 'onboarding_plan') {
      if (tier === 'byok_free' && !(trialExpiresAt > now)) {
        return denied('trial_expired');
      }
      if (round6(spendUsedUsd + estimatedUsd) > spendCapUsd + 1e-9) {
        return denied('spend_cap_reached');
      }
      if (
        onboardingPlansUsed >= ONBOARDING_PLAN_LIFETIME_LIMIT ||
        round6(onboardingSpendUsd + estimatedUsd) > ONBOARDING_PLAN_SPEND_CAP_USD + 1e-9
      ) {
        return denied('onboarding_limit_reached');
      }
      if (!(await takeGlobalBudget(ctx, estimatedUsd, now))) return denied('busy_today', { status: 503 });
      const nextSpendUsed = round6(spendUsedUsd + estimatedUsd);
      const nextOnboardingSpend = round6(onboardingSpendUsd + estimatedUsd);
      const nextOnboardingPlansUsed = onboardingPlansUsed + 1;
      await ctx.db.patch(profile._id, {
        onboardingPlansUsed: nextOnboardingPlansUsed,
        onboardingSpendUsd: nextOnboardingSpend,
        spendUsedUsd: nextSpendUsed,
      });
      return {
        allowed: true,
        reason: 'ok',
        status: 200,
        tier,
        spendCapUsd,
        spendUsedUsd: nextSpendUsed,
        remainingUsd: round6(Math.max(0, spendCapUsd - nextSpendUsed)),
        onboardingPlansUsed: nextOnboardingPlansUsed,
        trialExpiresAt,
      };
    }

    // 4. Scan / chat: enforce active trial for byok_free + global spend cap.
    if (tier === 'byok_free' && !(trialExpiresAt > now)) {
      return denied('trial_expired');
    }
    if (round6(spendUsedUsd + estimatedUsd) > spendCapUsd + 1e-9) {
      return denied('spend_cap_reached');
    }
    const daily = DAILY_AI_LIMITS[endpoint];
    let isRetry = false;
    if (daily) {
      const window = `day:${endpoint}:${args.userKey}`;
      const tries = args.scanId ? `try:${args.userKey}:${args.scanId}` : null;
      const seen = tries ? await readWindow(ctx, tries, now) : 0;
      const sameScan = seen > 0 && seen < TRIES_PER_PHOTO;
      isRetry = sameScan;
      if (!sameScan && !(await takeFromWindow(ctx, window, 1, daily[tier], now))) return denied('daily_limit');
      if (tries) await takeFromWindow(ctx, tries, sameScan ? 1 : 1 - seen, TRIES_PER_PHOTO, now);
    }
    if (!(await takeGlobalBudget(ctx, estimatedUsd, now))) return denied('busy_today', { status: 503 });
    const nextSpendUsed = round6(spendUsedUsd + estimatedUsd);
    await ctx.db.patch(profile._id, { spendUsedUsd: nextSpendUsed });
    const tester = profile.testerId ? await ctx.db.get(profile.testerId) : null;
    if (tester) {
      const counter = endpoint === 'photo' ? 'photos' : endpoint === 'scan' ? 'typedMeals' : 'coachRequests';
      await ctx.db.patch(tester._id, { lastUsedAt: now, [counter]: tester[counter] + (isRetry ? 0 : 1) });
    }
    return {
      allowed: true,
      reason: 'ok',
      status: 200,
      tier,
      spendCapUsd,
      spendUsedUsd: nextSpendUsed,
      remainingUsd: round6(Math.max(0, spendCapUsd - nextSpendUsed)),
      onboardingPlansUsed,
      trialExpiresAt,
    };
  },
});

/* --------------------------- Shared Coach memory --------------------------- */

export const saveCoachMemory = internalMutation({
  args: {
    userKey: v.string(),
    memoryId: v.string(),
    category: v.string(),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    const memories = await ctx.db
      .query('coach_memories')
      .withIndex('by_user', (q) => q.eq('userKey', args.userKey))
      .collect();
    const existing = memories.find((memory) => memory.memoryId === args.memoryId);
    const updatedAt = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        category: args.category,
        content: args.content,
        updatedAt,
      });
    } else {
      await ctx.db.insert('coach_memories', {
        userKey: args.userKey,
        memoryId: args.memoryId,
        category: args.category,
        content: args.content,
        updatedAt,
      });
    }
    return { ok: true, memoryId: args.memoryId };
  },
});

export const listCoachMemories = internalQuery({
  args: { userKey: v.string() },
  handler: async (ctx, args) => {
    const memories = await ctx.db
      .query('coach_memories')
      .withIndex('by_user', (q) => q.eq('userKey', args.userKey))
      .collect();
    return memories.map((memory) => ({
      id: memory.memoryId,
      category: memory.category,
      content: memory.content,
      updatedAt: memory.updatedAt,
    }));
  },
});

export const deleteCoachMemory = internalMutation({
  args: { userKey: v.string(), memoryId: v.string() },
  handler: async (ctx, args) => {
    const memories = await ctx.db
      .query('coach_memories')
      .withIndex('by_user', (q) => q.eq('userKey', args.userKey))
      .collect();
    const matches = memories.filter((memory) => memory.memoryId === args.memoryId);
    for (const memory of matches) {
      await ctx.db.delete(memory._id);
    }
    return { ok: true, deleted: matches.length };
  },
});

/**
 * Deletes what a person stored on our server. The device's usage total stays,
 * so deleting data can't restart the free trial. Call until `done`.
 */
export const deleteUserData = internalMutation({
  args: { userKey: v.string() },
  handler: async (ctx, { userKey }) => {
    const LIMIT = 200;
    const batches = await Promise.all([
      ctx.db.query('meals').withIndex('by_user', (q) => q.eq('userKey', userKey)).take(LIMIT),
      ctx.db.query('habits').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).take(LIMIT),
      ctx.db.query('habit_logs').withIndex('by_user_date', (q) => q.eq('userKey', userKey)).take(LIMIT),
      ctx.db.query('workouts').withIndex('by_user_date', (q) => q.eq('userKey', userKey)).take(LIMIT),
      ctx.db.query('coach_memories').withIndex('by_user', (q) => q.eq('userKey', userKey)).take(LIMIT),
    ]);
    for (const row of batches.flat()) await ctx.db.delete(row._id);
    if (batches.some((rows) => rows.length === LIMIT)) return { done: false };

    // Tokens go last, so a request that fails halfway can be sent again.
    const tokens = await ctx.db.query('api_tokens').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).take(LIMIT);
    for (const token of tokens) await ctx.db.delete(token._id);
    const profile = await ctx.db.query('profiles').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).first();
    if (profile) await ctx.db.patch(profile._id, { goalsJson: JSON.stringify(DEFAULT_GOALS) });
    return { done: tokens.length < LIMIT };
  },
});
