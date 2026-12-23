import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  profiles: defineTable({
    userKey: v.string(),
    tier: v.union(v.literal('byok_free'), v.literal('paid_pro')),
    dailyScanLimit: v.number(),
    trialScansUsed: v.number(),
    goalsJson: v.string(),
    createdAt: v.number(),
    trialStartedAt: v.optional(v.number()),
    trialExpiresAt: v.optional(v.number()),
    spendCapUsd: v.optional(v.number()),
    spendUsedUsd: v.optional(v.number()),
    onboardingPlansUsed: v.optional(v.number()),
    onboardingSpendUsd: v.optional(v.number()),
    deviceFingerprint: v.optional(v.string()),
    /** When a paid plan ends. Missing on accounts made Pro by hand, which don't end. */
    proExpiresAt: v.optional(v.number()),
    /** Pro's AI allowance starts again every 30 days from here. */
    allowanceStartedAt: v.optional(v.number()),
    testerId: v.optional(v.id('testers')),
  }).index('by_user_key', ['userKey']),

  testers: defineTable({
    name: v.string(),
    codeHash: v.string(),
    active: v.boolean(),
    phones: v.array(v.string()),
    photos: v.number(),
    typedMeals: v.number(),
    coachRequests: v.number(),
    lastUsedAt: v.optional(v.number()),
    createdAt: v.number(),
  }).index('by_code', ['codeHash']),

  purchases: defineTable({
    originalTransactionId: v.string(),
    userKey: v.string(),
    productId: v.string(),
    expiresAt: v.number(),
    revoked: v.boolean(),
    sandbox: v.boolean(),
    signedAt: v.number(),
  })
    .index('by_transaction', ['originalTransactionId'])
    .index('by_user', ['userKey']),

  api_tokens: defineTable({
    userKey: v.string(),
    label: v.string(),
    tokenHash: v.string(),
    scopes: v.array(v.string()),
    lastUsedAt: v.optional(v.number()),
    createdAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index('by_user_key', ['userKey'])
    .index('by_token_hash', ['tokenHash']),

  sg_foods: defineTable({
    foodId: v.string(),
    name: v.string(),
    searchText: v.string(),
    aliases: v.array(v.string()),
    category: v.string(),
    servingDesc: v.string(),
    servingGrams: v.number(),
    calories: v.number(),
    proteinG: v.number(),
    carbsG: v.number(),
    fatG: v.number(),
    fiberG: v.optional(v.number()),
    sodiumMg: v.optional(v.number()),
    sugarG: v.optional(v.number()),
    source: v.string(),
    chainName: v.optional(v.string()),
    sourceUrl: v.optional(v.string()),
  })
    .index('by_food_id', ['foodId'])
    .index('by_source', ['source'])
    .searchIndex('search_sg_foods', {
      searchField: 'searchText',
      filterFields: ['source', 'chainName'],
    }),

  meals: defineTable({
    mealId: v.string(),
    userKey: v.string(),
    loggedAt: v.string(),
    dateKey: v.string(),
    mealType: v.string(),
    title: v.string(),
    photoUrl: v.optional(v.string()),
    notes: v.optional(v.string()),
    totalCalories: v.number(),
    totalProteinG: v.number(),
    totalCarbsG: v.number(),
    totalFatG: v.number(),
    uncertaintyPct: v.number(),
    aiProvider: v.string(),
    aiModel: v.string(),
    itemsJson: v.string(),
    createdAt: v.number(),
  })
    .index('by_meal_id', ['mealId'])
    .index('by_user_date', ['userKey', 'dateKey'])
    .index('by_user', ['userKey']),

  habits: defineTable({
    habitId: v.string(),
    userKey: v.string(),
    name: v.string(),
    icon: v.string(),
    targetCount: v.number(),
    unit: v.string(),
    color: v.string(),
    sortOrder: v.number(),
    archived: v.boolean(),
  })
    .index('by_user_key', ['userKey'])
    .index('by_user_habit', ['userKey', 'habitId']),

  habit_logs: defineTable({
    userKey: v.string(),
    habitId: v.string(),
    dateKey: v.string(),
    count: v.number(),
    updatedAt: v.string(),
  })
    .index('by_user_habit_date', ['userKey', 'habitId', 'dateKey'])
    .index('by_user_date', ['userKey', 'dateKey']),

  workouts: defineTable({
    workoutId: v.string(),
    userKey: v.string(),
    loggedAt: v.string(),
    dateKey: v.string(),
    title: v.string(),
    activityType: v.string(),
    durationMin: v.number(),
    caloriesBurned: v.number(),
    photoUrl: v.optional(v.string()),
    exercisesJson: v.optional(v.string()),
  }).index('by_user_date', ['userKey', 'dateKey']),

  daily_ai_usage: defineTable({
    userKey: v.string(),
    dateKey: v.string(),
    scansUsed: v.number(),
  }).index('by_user_date', ['userKey', 'dateKey']),

  rate_limits: defineTable({
    key: v.string(),
    windowStartMs: v.number(),
    count: v.number(),
  }).index('by_key', ['key']),

  coach_memories: defineTable({
    userKey: v.string(),
    memoryId: v.string(),
    category: v.string(),
    content: v.string(),
    updatedAt: v.number(),
  }).index('by_user', ['userKey']),
});
