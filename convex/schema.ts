import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
  profiles: defineTable({
    userKey: v.string(),
    tier: v.union(v.literal('byok_free'), v.literal('paid_pro')),
    dailyScanLimit: v.number(),
    trialScansUsed: v.number(),
    goalsJson: v.string(),
    /** When the phone last synced real daily goals (ms). Missing means server only has defaults. */
    goalsUpdatedAt: v.optional(v.number()),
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
    testerExpiresAt: v.optional(v.number()),
    /** Free months from friends: how many were started, and when the last one ends. See referrals.ts. */
    rewardMonthsUsed: v.optional(v.number()),
    rewardEndsAt: v.optional(v.number()),
    /** Months used before this person deleted their data. */
    rewardMonthsBefore: v.optional(v.number()),
    /** Real AI cost in US$: over the whole trial, and in this 30-day Pro allowance when there is no purchase. */
    trialSpendUsd: v.optional(v.number()),
    aiSpendUsd: v.optional(v.number()),
    /** How many rows this person has added. */
    rows: v.optional(v.object({ meals: v.number(), habitLogs: v.number() })),
    /** Counter for incremental meal change cursors. */
    mealSeq: v.optional(v.number()),
    /** When Apple vouched for this phone, and a hash of the key it did so with. See attest.ts. */
    attestedAt: v.optional(v.number()),
    attestKeyHash: v.optional(v.string()),
  })
    .index('by_user_key', ['userKey'])
    .index('by_attest_key', ['attestKeyHash']),

  /** Challenges given to phones that are about to prove themselves. Each works once. */
  attest_challenges: defineTable({
    userKey: v.string(),
    hash: v.string(),
    expiresAt: v.number(),
  })
    .index('by_user_hash', ['userKey', 'hash'])
    .index('by_expiry', ['expiresAt']),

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
    /** Missing until a phone sends the receipt. */
    userKey: v.optional(v.string()),
    productId: v.string(),
    expiresAt: v.number(),
    revoked: v.boolean(),
    sandbox: v.boolean(),
    signedAt: v.number(),
    /** When Apple's or Google's grace period for a failed payment ends. */
    graceEndsAt: v.optional(v.number()),
    /** Which store sold this plan. Missing on older rows, which are Apple. */
    store: v.optional(v.union(v.literal('apple'), v.literal('google'))),
    /** Google Play subscription state for diagnostics. */
    storeState: v.optional(v.string()),
    /** Earlier subscription replaced by an upgrade or downgrade. */
    linkedTransactionId: v.optional(v.string()),
    /** Non-raw account id sent to Google Play at purchase time. */
    obfuscatedAccountId: v.optional(v.string()),
    /** The subscription's AI allowance, whichever phone it is on. */
    allowanceStartedAt: v.optional(v.number()),
    aiSpendUsd: v.optional(v.number()),
    /** Moves to a new phone in the last 30 days. */
    moves: v.optional(v.array(v.object({ from: v.string(), to: v.string(), at: v.number() }))),
  })
    .index('by_transaction', ['originalTransactionId'])
    .index('by_user', ['userKey']),

  api_tokens: defineTable({
    userKey: v.string(),
    label: v.string(),
    tokenHash: v.string(),
    scopes: v.array(v.string()),
    /** Within the hour. */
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
    /** The phone's own id for this meal. */
    clientId: v.optional(v.string()),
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
    /** Last time this meal row changed on the server (ms). */
    updatedAt: v.optional(v.number()),
    /** Monotonic per-user sequence number for incremental sync. */
    changeSeq: v.optional(v.number()),
    /** Whether the phone or an AI agent added this meal. */
    origin: v.optional(v.union(v.literal('phone'), v.literal('agent'))),
    /** Who made the most recent edit. */
    lastEditedBy: v.optional(v.union(v.literal('phone'), v.literal('agent'))),
    /** True when the meal was deleted; kept briefly so phones can pull the delete. */
    deleted: v.optional(v.boolean()),
    /** When the tombstone was written (ms). */
    deletedAt: v.optional(v.number()),
    /** On a tombstone: it still counts in the owner's `rows`. Missing on older ones, which were taken off when deleted. */
    countsAsRow: v.optional(v.boolean()),
  })
    .index('by_meal_id', ['mealId'])
    .index('by_user_date', ['userKey', 'dateKey'])
    .index('by_user_client', ['userKey', 'clientId'])
    .index('by_user', ['userKey'])
    .index('by_user_seq', ['userKey', 'changeSeq', 'createdAt'])
    .index('by_deleted_at', ['deleted', 'deletedAt']),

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
    /** When the total starts over, so the row can go. Missing on older rows. */
    expiresAt: v.optional(v.number()),
  })
    .index('by_key', ['key'])
    .index('by_expiry', ['expiresAt', 'windowStartMs']),

  /** AI calls that are running. Each is deleted when its real cost is known; see ai.ts. */
  ai_reservations: defineTable({
    profileId: v.id('profiles'),
    purchaseId: v.optional(v.id('purchases')),
    accountId: v.string(),
    isTrial: v.boolean(),
    dateKey: v.string(),
    usd: v.number(),
    pools: v.array(v.string()),
    dailyKey: v.optional(v.string()),
    /** The voice note count this call added to. */
    voiceKey: v.optional(v.string()),
    /** The scans this call is a try of. */
    scans: v.optional(v.array(v.object({ id: v.id('photo_scans'), hashes: v.array(v.string()) }))),
    /** No longer written. */
    photoKeys: v.optional(v.array(v.string())),
    isPlan: v.boolean(),
    createdAt: v.number(),
  }).index('by_created', ['createdAt']),

  /** One photo scan off someone's daily count, and the photos it covers. See ai.ts. */
  photo_scans: defineTable({
    accountId: v.string(),
    /** The app's id for the meal, so a side or drink can join it. */
    scanId: v.optional(v.string()),
    dateKey: v.string(),
    dailyKey: v.string(),
    photos: v.array(v.object({ hash: v.string(), tries: v.number() })),
    /** Calls that are running or were answered. At zero the scan is given back. */
    uses: v.number(),
    createdAt: v.number(),
  })
    .index('by_account', ['accountId', 'createdAt'])
    .index('by_created', ['createdAt']),

  /** What each account's AI cost, by day. */
  ai_daily_spend: defineTable({
    accountId: v.string(),
    kind: v.string(),
    dateKey: v.string(),
    usd: v.number(),
    requests: v.number(),
  })
    .index('by_account', ['accountId', 'dateKey'])
    .index('by_day_spend', ['dateKey', 'usd']),

  coach_memories: defineTable({
    userKey: v.string(),
    memoryId: v.string(),
    category: v.string(),
    content: v.string(),
    updatedAt: v.number(),
  }).index('by_user', ['userKey']),

  referral_codes: defineTable({
    userKey: v.string(),
    code: v.string(),
    createdAt: v.number(),
  })
    .index('by_user_key', ['userKey'])
    .index('by_code', ['code']),

  referrals: defineTable({
    referrerUserKey: v.string(),
    inviteeUserKey: v.string(),
    inviteeFingerprint: v.optional(v.string()),
    code: v.string(),
    status: v.union(v.literal('pending'), v.literal('qualified')),
    activeDays: v.array(v.string()),
    rewardClams: v.number(),
    createdAt: v.number(),
    qualifiedAt: v.optional(v.number()),
    /** When this friend first counted towards a free month. They keep counting from then on. */
    countedAt: v.optional(v.number()),
  })
    .index('by_referrer', ['referrerUserKey'])
    .index('by_invitee', ['inviteeUserKey'])
    .index('by_invitee_fingerprint', ['inviteeFingerprint']),
});
