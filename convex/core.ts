import { mutation, query } from './_generated/server';
import { v } from 'convex/values';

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

export function getSgtDateKey(now = new Date()): string {
  const sgt = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return sgt.toISOString().slice(0, 10);
}

export const registerApiToken = mutation({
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
      await ctx.db.insert('profiles', {
        userKey: args.userKey,
        tier: 'byok_free',
        dailyScanLimit: 10,
        trialScansUsed: 0,
        goalsJson: JSON.stringify(DEFAULT_GOALS),
        createdAt: Date.now(),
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

export const resolveApiToken = query({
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

export const getGoals = query({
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

export const saveGoals = mutation({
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

export const logMeal = mutation({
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

export const getDailySummary = query({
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

export const logHabit = mutation({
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

export const exportUserData = query({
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
      app: 'CalorieKaki',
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

export const consumeAiScanQuota = mutation({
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
