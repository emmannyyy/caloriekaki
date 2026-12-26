import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from './_generated/server';
import type { Doc, Id } from './_generated/dataModel';
import { ConvexError, v } from 'convex/values';
import { LIMITS, networkLimits, TOKEN_TOUCH_MS, widerNetwork } from './limits';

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
/** Whole trial, at real cost. */
export const TRIAL_SPEND_CAP_USD = 1.0;
/** Every 30 days, at real cost. */
export const DEFAULT_PRO_SPEND_CAP_USD = 20.0;
/** Test purchases cost nothing to make, so they get far less. */
export const SANDBOX_SPEND_CAP_USD = 2.0;
/** Every 30 days of a free month from friends. Most people use about a cent or two a day. */
export const REWARD_SPEND_CAP_USD = 3.0;
/** New phones one subscription can move to in 30 days. Going back to one of them is free. */
export const MAX_NEW_PHONES = 3;
export const ONBOARDING_PLAN_LIFETIME_LIMIT = 2;
export const ONBOARDING_PLAN_SPEND_CAP_USD = 0.75;
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const RATE_LIMIT_MAX_REQUESTS = 20;
/** AI requests one person can make in 24 hours. One Coach message can take a few. */
export const DAILY_AI_LIMITS: Record<'photo' | 'scan' | 'chat' | 'voice', { byok_free: number; paid_pro: number }> = {
  /** Meals scanned by photo. */
  photo: { byok_free: 3, paid_pro: 120 },
  /** Meals typed in. */
  scan: { byok_free: 40, paid_pro: 120 },
  chat: { byok_free: 150, paid_pro: 400 },
  /** Voice notes to Coach. Paid plans are held by the chat count. */
  voice: { byok_free: 20, paid_pro: Infinity },
};
/** Enough for App Review to try Pro. */
const SANDBOX_DAILY_PHOTOS = 10;

/** Test purchases show as Pro, but get the free counts. */
export function dailyAiLimit(account: Account, counted: 'photo' | 'scan' | 'chat' | 'voice'): number {
  if (account.kind === 'sandbox' && counted === 'photo') return SANDBOX_DAILY_PHOTOS;
  return DAILY_AI_LIMITS[counted][isFreeAccount(account) ? 'byok_free' : 'paid_pro'];
}
const DAY_MS = 24 * 60 * 60 * 1000;
const ALLOWANCE_MS = 30 * DAY_MS;
export const DEVICE_SESSION_WINDOW_MS = 60 * 60 * 1000;
/** Per device. */
export const DEVICE_SESSION_MAX_PER_DEVICE = 5;
/** Per IP: offices, campuses and mobile carriers put many people behind one address. */
export const DEVICE_SESSION_MAX_PER_IP = 40;

export function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function getSgtDateKey(now = new Date()): string {
  const sgt = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return sgt.toISOString().slice(0, 10);
}

/** What a refused write tells the caller. http.ts turns it into a response. */
function refuse(status: number, error: string): never {
  throw new ConvexError({ status, error });
}

export async function profileOf(ctx: QueryCtx, userKey: string): Promise<Doc<'profiles'> | null> {
  return await ctx.db.query('profiles').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).first();
}

export async function createProfile(ctx: MutationCtx, userKey: string, now: number, deviceFingerprint?: string): Promise<Doc<'profiles'>> {
  const id = await ctx.db.insert('profiles', {
    userKey,
    tier: 'byok_free',
    dailyScanLimit: 10,
    trialScansUsed: 0,
    goalsJson: JSON.stringify(DEFAULT_GOALS),
    createdAt: now,
    trialStartedAt: now,
    trialExpiresAt: now + TRIAL_DURATION_MS,
    spendCapUsd: TRIAL_SPEND_CAP_USD,
    onboardingPlansUsed: 0,
    onboardingSpendUsd: 0,
    ...(deviceFingerprint ? { deviceFingerprint } : {}),
  });
  for (const h of STARTER_HABITS) await ctx.db.insert('habits', { ...h, userKey, archived: false });
  return (await ctx.db.get(id))!;
}

/* ---------------------------------- Tokens --------------------------------- */

const SESSION_LABEL = 'Cloud device session';

/**
 * The phone's own token can do everything. A connector token, made for an AI
 * agent, can only read and add to the diary. Tokens from before scopes existed
 * are told apart by the label the server gave the phone's.
 */
export function tokenKind(token: { scopes: string[]; label: string }): 'session' | 'connector' {
  if (token.scopes.includes('session')) return 'session';
  if (token.scopes.includes('connector')) return 'connector';
  return token.label === SESSION_LABEL ? 'session' : 'connector';
}

/** Adds a token, dropping the oldest once someone has too many. A phone signing in never drops the connector's. */
async function addToken(ctx: MutationCtx, token: { userKey: string; label: string; tokenHash: string; scopes: string[]; createdAt: number }) {
  const rows = await ctx.db.query('api_tokens').withIndex('by_user_key', (q) => q.eq('userKey', token.userKey)).order('asc').take(500);
  const live = rows.filter((row) => !row.revokedAt);
  const spare = Math.max(0, live.length - (LIMITS.tokensPerPerson - 1));
  const oldest = [...rows.filter((row) => row.revokedAt), ...live.filter((row) => tokenKind(row) === 'session').slice(0, spare)];
  for (const row of oldest) await ctx.db.delete(row._id);
  await ctx.db.insert('api_tokens', token);
}

async function dropConnectorTokens(ctx: MutationCtx, userKey: string): Promise<number> {
  const rows = await ctx.db.query('api_tokens').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).take(500);
  const connectors = rows.filter((row) => tokenKind(row) === 'connector');
  for (const row of connectors) await ctx.db.delete(row._id);
  return connectors.length;
}

/** One connector token at a time: a new one replaces the last. */
export const issueConnectorToken = internalMutation({
  args: { userKey: v.string(), label: v.string(), tokenHash: v.string() },
  handler: async (ctx, args) => {
    await dropConnectorTokens(ctx, args.userKey);
    await addToken(ctx, { ...args, scopes: ['connector'], createdAt: Date.now() });
  },
});

export const revokeConnectorTokens = internalMutation({
  args: { userKey: v.string() },
  handler: async (ctx, { userKey }) => ({ revoked: await dropConnectorTokens(ctx, userKey) }),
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
      kind: tokenKind(token),
      tokenId: token._id,
      createdAt: token.createdAt,
      lastUsedAt: token.lastUsedAt,
    };
  },
});

/** Notes that a token was used, at most hourly so that reading stays cheap. */
export const touchToken = internalMutation({
  args: { tokenId: v.id('api_tokens') },
  handler: async (ctx, { tokenId }) => {
    const now = Date.now();
    const token = await ctx.db.get(tokenId);
    if (token && now - (token.lastUsedAt ?? 0) >= TOKEN_TOUCH_MS) await ctx.db.patch(tokenId, { lastUsedAt: now });
  },
});

export interface SyncedGoals {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl?: number;
  goalMode?: 'cut' | 'maintain' | 'bulk';
}

const GOALS_UNKNOWN_MESSAGE =
  'Daily goals are not known yet. Open Otterly Fit with the connector on to sync your real targets.';

function readSyncedGoals(profile: Doc<'profiles'> | null): {
  goalsKnown: boolean;
  goals: SyncedGoals | null;
  goalsUpdatedAt: number | null;
} {
  if (!profile || profile.goalsUpdatedAt === undefined) {
    return { goalsKnown: false, goals: null, goalsUpdatedAt: null };
  }
  try {
    const parsed: unknown = JSON.parse(profile.goalsJson);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed) ||
      typeof (parsed as Record<string, unknown>).caloriesKcal !== 'number' ||
      !Number.isFinite((parsed as Record<string, unknown>).caloriesKcal)
    ) {
      return { goalsKnown: false, goals: null, goalsUpdatedAt: null };
    }
    const raw = parsed as Record<string, unknown>;
    const goals: SyncedGoals = {
      caloriesKcal: raw.caloriesKcal as number,
      proteinG: typeof raw.proteinG === 'number' && Number.isFinite(raw.proteinG) ? raw.proteinG : 0,
      carbsG: typeof raw.carbsG === 'number' && Number.isFinite(raw.carbsG) ? raw.carbsG : 0,
      fatG: typeof raw.fatG === 'number' && Number.isFinite(raw.fatG) ? raw.fatG : 0,
      ...(typeof raw.waterMl === 'number' && Number.isFinite(raw.waterMl) ? { waterMl: raw.waterMl } : {}),
      ...(raw.goalMode === 'cut' || raw.goalMode === 'maintain' || raw.goalMode === 'bulk'
        ? { goalMode: raw.goalMode }
        : {}),
    };
    return { goalsKnown: true, goals, goalsUpdatedAt: profile.goalsUpdatedAt };
  } catch {
    return { goalsKnown: false, goals: null, goalsUpdatedAt: null };
  }
}

export const getGoals = internalQuery({
  args: { userKey: v.string() },
  handler: async (ctx, args) => {
    const profile = await profileOf(ctx, args.userKey);
    const { goalsKnown, goals, goalsUpdatedAt } = readSyncedGoals(profile);
    if (!goalsKnown) {
      return { goalsKnown: false, goals: null, updatedAt: null, message: GOALS_UNKNOWN_MESSAGE };
    }
    return { goalsKnown: true, goals, updatedAt: goalsUpdatedAt };
  },
});

export const saveGoals = internalMutation({
  args: {
    userKey: v.string(),
    network: v.string(),
    goalsJson: v.string(),
    updatedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await countWrite(ctx, args.userKey, args.network, now);
    const requestedAt =
      args.updatedAt !== undefined && Number.isFinite(args.updatedAt) && args.updatedAt > 0
        ? Math.min(Math.floor(args.updatedAt), now)
        : now;
    const profile = await profileOf(ctx, args.userKey);
    if (profile) {
      if (profile.goalsUpdatedAt !== undefined && requestedAt < profile.goalsUpdatedAt) {
        const existing = readSyncedGoals(profile);
        return {
          ok: true,
          updated: false,
          goalsKnown: existing.goalsKnown,
          goals: existing.goals,
          updatedAt: existing.goalsUpdatedAt,
        };
      }
      await ctx.db.patch(profile._id, { goalsJson: args.goalsJson, goalsUpdatedAt: requestedAt });
    } else {
      await ctx.db.insert('profiles', {
        userKey: args.userKey,
        tier: 'byok_free',
        dailyScanLimit: 10,
        trialScansUsed: 0,
        goalsJson: args.goalsJson,
        goalsUpdatedAt: requestedAt,
        createdAt: now,
      });
    }
    const saved = readSyncedGoals(await profileOf(ctx, args.userKey));
    return {
      ok: true,
      updated: true,
      goalsKnown: saved.goalsKnown,
      goals: saved.goals,
      updatedAt: saved.goalsUpdatedAt,
    };
  },
});

/* ---------------------------------- Diary ---------------------------------- */

/** Counts a write to the diary, and refuses it when someone writes too fast. */
async function countWrite(ctx: MutationCtx, userKey: string, network: string, now: number): Promise<void> {
  const profile = await profileOf(ctx, userKey);
  const isFree = !profile || isFreeAccount(await accountOf(ctx, profile, now));
  const wider = widerNetwork(network);
  const limits: Array<[key: string, limit: number, windowMs?: number]> = [
    [`write_min:${userKey}`, LIMITS.writesPerMinute, RATE_LIMIT_WINDOW_MS],
    [`write_day:${userKey}`, isFree ? LIMITS.freeWritesPerDay : LIMITS.writesPerDay],
    ...(isFree ? [[`write_net:${network}`, LIMITS.networkWritesPerDay] as [string, number]] : []),
    ...(isFree && wider ? [[`write_net:${wider}`, 2 * LIMITS.networkWritesPerDay] as [string, number]] : []),
  ];
  for (const [key, limit, windowMs] of limits) {
    if (!(await takeFromWindow(ctx, key, 1, limit, now, windowMs))) refuse(429, 'Too many changes. Please try again later.');
  }
}

/** Keeps count of someone's rows, so the database can't be filled up. */
async function addRow(ctx: MutationCtx, userKey: string, kind: 'meals' | 'habitLogs', max: number): Promise<void> {
  const profile = await profileOf(ctx, userKey);
  if (!profile) return;
  const rows = profile.rows ?? { meals: 0, habitLogs: 0 };
  if (rows[kind] >= max) refuse(409, 'Your online diary is full.');
  await ctx.db.patch(profile._id, { rows: { ...rows, [kind]: rows[kind] + 1 } });
}

/** Deletes tombstones for good, and takes each off its owner's count. */
export async function purgeTombstones(ctx: MutationCtx, tombstones: Doc<'meals'>[]): Promise<void> {
  const counted = new Map<string, number>();
  for (const { _id, userKey, countsAsRow } of tombstones) {
    await ctx.db.delete(_id);
    if (countsAsRow) counted.set(userKey, (counted.get(userKey) ?? 0) + 1);
  }
  for (const [userKey, gone] of counted) {
    const profile = await profileOf(ctx, userKey);
    if (profile?.rows) await ctx.db.patch(profile._id, { rows: { ...profile.rows, meals: Math.max(0, profile.rows.meals - gone) } });
  }
}

const mealItem = v.object({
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
});

function itemTotals(items: Array<{ calories: number; proteinG: number; carbsG: number; fatG: number; uncertaintyPct?: number }>) {
  const sum = (pick: (item: (typeof items)[number]) => number) => items.reduce((total, item) => total + pick(item), 0);
  return {
    totalCalories: Math.round(sum((item) => item.calories)),
    totalProteinG: Number(sum((item) => item.proteinG).toFixed(1)),
    totalCarbsG: Number(sum((item) => item.carbsG).toFixed(1)),
    totalFatG: Number(sum((item) => item.fatG).toFixed(1)),
    uncertaintyPct: items.length ? Math.round(sum((item) => item.uncertaintyPct ?? 7) / items.length) : 8,
    itemsJson: JSON.stringify(items),
  };
}

const mealReply = (meal: Doc<'meals'>) => ({
  id: meal.mealId,
  ...(meal.clientId ? { clientId: meal.clientId } : {}),
  dateKey: meal.dateKey,
  loggedAt: meal.loggedAt,
  title: meal.title,
  mealType: meal.mealType,
  totalCalories: meal.totalCalories,
  totalProteinG: meal.totalProteinG,
  totalCarbsG: meal.totalCarbsG,
  totalFatG: meal.totalFatG,
  uncertaintyPct: meal.uncertaintyPct,
  updatedAt: meal.updatedAt ?? meal.createdAt,
  origin: meal.origin ?? (meal.clientId ? 'phone' : 'agent'),
  ...(meal.lastEditedBy ? { lastEditedBy: meal.lastEditedBy } : {}),
});

const mealByClientId = async (ctx: QueryCtx, userKey: string, clientId: string): Promise<Doc<'meals'> | null> => {
  const matches = await ctx.db
    .query('meals')
    .withIndex('by_user_client', (q) => q.eq('userKey', userKey).eq('clientId', clientId))
    .collect();
  return matches.find((meal) => !meal.deleted) ?? null;
};

/** Matches the phone's clientId first, then an agent meal's server mealId for the same user. Ignores tombstones. */
async function findUserMeal(ctx: QueryCtx, userKey: string, id: string): Promise<Doc<'meals'> | null> {
  const byClient = await mealByClientId(ctx, userKey, id);
  if (byClient) return byClient;
  const byServer = await ctx.db.query('meals').withIndex('by_meal_id', (q) => q.eq('mealId', id)).first();
  return byServer && byServer.userKey === userKey && !byServer.deleted ? byServer : null;
}

async function nextMealSeq(ctx: MutationCtx, userKey: string): Promise<number> {
  const profile = await profileOf(ctx, userKey);
  if (!profile) return 1;
  const next = (profile.mealSeq ?? 0) + 1;
  await ctx.db.patch(profile._id, { mealSeq: next });
  return next;
}

function safeParseItems(itemsJson: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(itemsJson || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function checkRoomOnDate(ctx: QueryCtx, userKey: string, dateKey: string): Promise<void> {
  const sameDate = await ctx.db
    .query('meals')
    .withIndex('by_user_date', (q) => q.eq('userKey', userKey).eq('dateKey', dateKey))
    .collect();
  if (sameDate.filter((meal) => !meal.deleted).length >= LIMITS.mealsPerDate) {
    refuse(409, 'That day already has too many meals.');
  }
}

/** Fields are checked by readMealFields in limits.ts first. */
export const logMeal = internalMutation({
  args: {
    userKey: v.string(),
    network: v.string(),
    title: v.string(),
    mealType: v.string(),
    dateKey: v.optional(v.string()),
    notes: v.optional(v.string()),
    /** The phone's own id for the meal. Sending the same one again adds nothing. */
    clientId: v.optional(v.string()),
    origin: v.optional(v.union(v.literal('phone'), v.literal('agent'))),
    items: v.array(mealItem),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await countWrite(ctx, args.userKey, args.network, now);
    if (args.clientId) {
      const existing = await mealByClientId(ctx, args.userKey, args.clientId);
      if (existing) return mealReply(existing);
    }
    const dateKey = args.dateKey ?? getSgtDateKey();
    await checkRoomOnDate(ctx, args.userKey, dateKey);
    await addRow(ctx, args.userKey, 'meals', LIMITS.mealsPerPerson);
    const changeSeq = await nextMealSeq(ctx, args.userKey);
    const origin = args.origin ?? (args.clientId ? 'phone' : 'agent');
    const id = await ctx.db.insert('meals', {
      mealId: `meal_${now}_${Math.random().toString(36).slice(2, 8)}`,
      userKey: args.userKey,
      ...(args.clientId ? { clientId: args.clientId } : {}),
      loggedAt: new Date(now).toISOString(),
      dateKey,
      mealType: args.mealType,
      title: args.title,
      notes: args.notes,
      ...itemTotals(args.items),
      aiProvider: 'mcp_agent',
      aiModel: 'external',
      createdAt: now,
      updatedAt: now,
      changeSeq,
      origin,
      lastEditedBy: origin,
    });
    return mealReply((await ctx.db.get(id))!);
  },
});

/** Null when this person has no active meal with that id. */
export const updateMeal = internalMutation({
  args: {
    userKey: v.string(),
    network: v.string(),
    clientId: v.string(),
    editedBy: v.optional(v.union(v.literal('phone'), v.literal('agent'))),
    title: v.optional(v.string()),
    mealType: v.optional(v.string()),
    dateKey: v.optional(v.string()),
    notes: v.optional(v.string()),
    items: v.optional(v.array(mealItem)),
  },
  handler: async (ctx, { userKey, network, clientId, editedBy, items, ...fields }) => {
    const now = Date.now();
    await countWrite(ctx, userKey, network, now);
    const meal = await findUserMeal(ctx, userKey, clientId);
    if (!meal) return null;
    if (fields.dateKey && fields.dateKey !== meal.dateKey) await checkRoomOnDate(ctx, userKey, fields.dateKey);
    const changeSeq = await nextMealSeq(ctx, userKey);
    await ctx.db.patch(meal._id, {
      ...fields,
      ...(items ? itemTotals(items) : {}),
      updatedAt: now,
      changeSeq,
      lastEditedBy: editedBy ?? 'phone',
    });
    return mealReply((await ctx.db.get(meal._id))!);
  },
});

export const deleteMeal = internalMutation({
  args: {
    userKey: v.string(),
    network: v.string(),
    clientId: v.string(),
    deletedBy: v.optional(v.union(v.literal('phone'), v.literal('agent'))),
  },
  handler: async (ctx, { userKey, network, clientId, deletedBy }) => {
    const now = Date.now();
    await countWrite(ctx, userKey, network, now);
    const meal = await findUserMeal(ctx, userKey, clientId);
    if (!meal) return { deleted: false };
    const changeSeq = await nextMealSeq(ctx, userKey);
    // Keep a blank tombstone so phones can pull the delete; ai.cleanUp purges it after 90 days
    // and takes it off the owner's count then. Without a date, that day's reads skip it.
    await ctx.db.patch(meal._id, {
      dateKey: '',
      title: '',
      itemsJson: '[]',
      notes: undefined,
      photoUrl: undefined,
      totalCalories: 0,
      totalProteinG: 0,
      totalCarbsG: 0,
      totalFatG: 0,
      deleted: true,
      deletedAt: now,
      countsAsRow: true,
      updatedAt: now,
      changeSeq,
      lastEditedBy: deletedBy ?? 'phone',
    });
    return { deleted: true };
  },
});

export const listMealChanges = internalQuery({
  args: {
    userKey: v.string(),
    cursorKind: v.union(v.literal('start'), v.literal('legacy'), v.literal('seq')),
    cursorSeq: v.optional(v.number()),
    cursorCreatedAt: v.optional(v.number()),
    cursorMealId: v.optional(v.string()),
    limit: v.number(),
  },
  handler: async (ctx, args) => {
    const limit = Math.min(LIMITS.mealChangesMaxLimit, Math.max(1, Math.floor(args.limit)));
    const page: Doc<'meals'>[] = [];
    let hasMore = false;
    let nextCursor = 's:0';

    if (args.cursorKind === 'start' || args.cursorKind === 'legacy') {
      const afterCreatedAt = args.cursorKind === 'legacy' ? (args.cursorCreatedAt ?? 0) : 0;
      const afterMealId = args.cursorKind === 'legacy' ? (args.cursorMealId ?? '') : '';
      const rawLegacy = await ctx.db
        .query('meals')
        .withIndex('by_user_seq', (q) =>
          q.eq('userKey', args.userKey).eq('changeSeq', undefined).gte('createdAt', afterCreatedAt),
        )
        .order('asc')
        .take(limit + 25);
      const legacy = rawLegacy
        .sort((a, b) => a.createdAt - b.createdAt || a.mealId.localeCompare(b.mealId))
        .filter((row) => args.cursorKind !== 'legacy' || row.createdAt > afterCreatedAt || row.mealId > afterMealId);

      if (legacy.length > limit) {
        page.push(...legacy.slice(0, limit));
        const last = page[page.length - 1];
        hasMore = true;
        nextCursor = `l:${last.createdAt}:${last.mealId}`;
      } else {
        page.push(...legacy);
        const remaining = limit - page.length;
        const seqRows = await ctx.db
          .query('meals')
          .withIndex('by_user_seq', (q) => q.eq('userKey', args.userKey).gte('changeSeq', 1))
          .order('asc')
          .take(remaining + 1);
        if (seqRows.length > remaining) {
          page.push(...seqRows.slice(0, remaining));
          hasMore = true;
          const lastSeq = page[page.length - 1]?.changeSeq;
          nextCursor = lastSeq !== undefined ? `s:${lastSeq}` : 's:0';
        } else {
          page.push(...seqRows);
          const lastSeq = seqRows[seqRows.length - 1]?.changeSeq;
          nextCursor = lastSeq !== undefined ? `s:${lastSeq}` : 's:0';
        }
      }
    } else {
      const sinceSeq = Math.max(0, Math.floor(args.cursorSeq ?? 0));
      const seqRows = await ctx.db
        .query('meals')
        .withIndex('by_user_seq', (q) => q.eq('userKey', args.userKey).gte('changeSeq', sinceSeq + 1))
        .order('asc')
        .take(limit + 1);
      hasMore = seqRows.length > limit;
      page.push(...seqRows.slice(0, limit));
      const lastSeq = page[page.length - 1]?.changeSeq;
      nextCursor = lastSeq !== undefined ? `s:${lastSeq}` : `s:${sinceSeq}`;
    }

    return {
      meals: page.map((meal) => {
        if (meal.deleted) {
          return {
            id: meal.mealId,
            ...(meal.clientId ? { clientId: meal.clientId } : {}),
            origin: meal.origin ?? (meal.clientId ? 'phone' : 'agent'),
            ...(meal.lastEditedBy ? { lastEditedBy: meal.lastEditedBy } : {}),
            updatedAt: meal.updatedAt ?? meal.deletedAt ?? meal.createdAt,
            deleted: true,
          };
        }
        return {
          ...mealReply(meal),
          ...(meal.notes !== undefined ? { notes: meal.notes } : {}),
          items: safeParseItems(meal.itemsJson),
        };
      }),
      nextCursor,
      hasMore,
    };
  },
});

export const getDailySummary = internalQuery({
  args: { userKey: v.string(), dateKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const dateKey = args.dateKey ?? getSgtDateKey();
    const meals = (
      await ctx.db
        .query('meals')
        .withIndex('by_user_date', (q) => q.eq('userKey', args.userKey).eq('dateKey', dateKey))
        .collect()
    ).filter((meal) => !meal.deleted);

    const workouts = await ctx.db
      .query('workouts')
      .withIndex('by_user_date', (q) => q.eq('userKey', args.userKey).eq('dateKey', dateKey))
      .collect();

    const profile = await profileOf(ctx, args.userKey);
    const { goalsKnown, goals } = readSyncedGoals(profile);

    const totalCalories = Math.round(meals.reduce((s, m) => s + m.totalCalories, 0));
    const totalProteinG = Number(meals.reduce((s, m) => s + m.totalProteinG, 0).toFixed(1));
    const totalCarbsG = Number(meals.reduce((s, m) => s + m.totalCarbsG, 0).toFixed(1));
    const totalFatG = Number(meals.reduce((s, m) => s + m.totalFatG, 0).toFixed(1));

    const exerciseIncluded = workouts.length > 0;
    const exerciseCalories = exerciseIncluded
      ? Math.round(workouts.reduce((s, w) => s + Math.max(0, w.caloriesBurned || 0), 0))
      : null;

    return {
      dateKey,
      totalCalories,
      totalProteinG,
      totalCarbsG,
      totalFatG,
      remainingCalories: goalsKnown && goals ? Math.max(0, goals.caloriesKcal - totalCalories) : null,
      mealCount: meals.length,
      goalsKnown,
      goals,
      ...(!goalsKnown ? { goalsNote: GOALS_UNKNOWN_MESSAGE } : {}),
      exerciseIncluded,
      exerciseCalories,
      exerciseNote: exerciseIncluded
        ? 'exerciseCalories is listed separately; remainingCalories compares food eaten against your daily goal only.'
        : 'Exercise is not included on the server, so remainingCalories compares food eaten against your daily goal only.',
      ...(exerciseIncluded
        ? {
            workouts: workouts.map((w) => ({
              id: w.workoutId,
              title: w.title,
              activityType: w.activityType,
              durationMin: w.durationMin,
              caloriesBurned: w.caloriesBurned,
            })),
          }
        : {}),
      meals: meals.map((m) => ({
        id: m.mealId,
        loggedAt: m.loggedAt,
        ...(m.clientId ? { clientId: m.clientId } : {}),
        dateKey: m.dateKey,
        mealType: m.mealType,
        title: m.title,
        ...(m.notes !== undefined ? { notes: m.notes } : {}),
        totalCalories: m.totalCalories,
        totalProteinG: m.totalProteinG,
        totalCarbsG: m.totalCarbsG,
        totalFatG: m.totalFatG,
        uncertaintyPct: m.uncertaintyPct,
        items: safeParseItems(m.itemsJson),
      })),
    };
  },
});

export const logHabit = internalMutation({
  args: {
    userKey: v.string(),
    network: v.string(),
    habitNameOrId: v.string(),
    delta: v.optional(v.number()),
    dateKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await countWrite(ctx, args.userKey, args.network, Date.now());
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

    const nextCount = Math.min(1_000_000, Math.max(0, (existing?.count ?? 0) + delta));
    const updatedAt = new Date().toISOString();

    if (existing) {
      await ctx.db.patch(existing._id, { count: nextCount, updatedAt });
    } else {
      const sameDate = await ctx.db
        .query('habit_logs')
        .withIndex('by_user_date', (q) => q.eq('userKey', args.userKey).eq('dateKey', dateKey))
        .take(LIMITS.habitsPerDate);
      if (sameDate.length >= LIMITS.habitsPerDate) refuse(409, 'That day already has too many habits.');
      await addRow(ctx, args.userKey, 'habitLogs', LIMITS.habitLogsPerPerson);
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
    const meals = (
      await ctx.db
        .query('meals')
        .withIndex('by_user', (q) => q.eq('userKey', args.userKey))
        .collect()
    ).filter((meal) => !meal.deleted);
    const habits = await ctx.db
      .query('habits')
      .withIndex('by_user_key', (q) => q.eq('userKey', args.userKey))
      .collect();
    const profile = await profileOf(ctx, args.userKey);
    const { goalsKnown, goals } = readSyncedGoals(profile);

    return {
      schemaVersion: '1.0.0',
      app: 'Otterly Fit',
      exportedAt: new Date().toISOString(),
      goalsKnown,
      goals,
      meals: meals.map((m) => ({
        id: m.mealId,
        loggedAt: m.loggedAt,
        ...(m.clientId ? { clientId: m.clientId } : {}),
        dateKey: m.dateKey,
        mealType: m.mealType,
        title: m.title,
        totalCalories: m.totalCalories,
        totalProteinG: m.totalProteinG,
        totalCarbsG: m.totalCarbsG,
        totalFatG: m.totalFatG,
        uncertaintyPct: m.uncertaintyPct,
        items: safeParseItems(m.itemsJson),
      })),
      habits,
      ...(profile?.rewardMonthsUsed ? { freeMonths: { used: profile.rewardMonthsUsed, endsAt: profile.rewardEndsAt ?? null } } : {}),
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
    /** From networkKey, or 'unknown'. */
    network: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    // Phones on an unknown network aren't counted together, so they can't lock each other out.
    const limits = [
      ...(args.network === 'unknown' ? [] : [{ key: `device_session_hour:${args.network}`, max: DEVICE_SESSION_MAX_PER_IP }]),
      { key: `device_session_hour_device:${args.deviceFingerprint}`, max: DEVICE_SESSION_MAX_PER_DEVICE },
    ];
    // Check every limit before counting any: a blocked phone must not use up the Wi-Fi's share.
    for (const { key, max } of limits) {
      const row = await windowRow(ctx, key);
      if (row && now - row.windowStartMs < DEVICE_SESSION_WINDOW_MS && row.count >= max) {
        return {
          allowed: false as const,
          reason: 'rate_limited',
          retryAfterSeconds: Math.max(1, Math.ceil((row.windowStartMs + DEVICE_SESSION_WINDOW_MS - now) / 1000)),
        };
      }
    }
    for (const { key } of limits) await addToWindow(ctx, key, 1, now, undefined, DEVICE_SESSION_WINDOW_MS);

    let profile = await profileOf(ctx, args.userKey);
    if (!profile) {
      profile = await createProfile(ctx, args.userKey, now, args.deviceFingerprint);
    } else if (profile.trialExpiresAt === undefined || !profile.deviceFingerprint) {
      await ctx.db.patch(profile._id, {
        trialStartedAt: profile.trialStartedAt ?? now,
        trialExpiresAt: profile.trialExpiresAt ?? now + TRIAL_DURATION_MS,
        deviceFingerprint: profile.deviceFingerprint ?? args.deviceFingerprint,
      });
      profile = (await ctx.db.get(profile._id))!;
    }

    await addToken(ctx, { userKey: args.userKey, label: SESSION_LABEL, tokenHash: args.tokenHash, scopes: ['session'], createdAt: now });
    const account = await accountOf(ctx, profile, now);
    return {
      allowed: true as const,
      userKey: args.userKey,
      tier: account.tier,
      trialExpiresAt: profile.trialExpiresAt ?? now + TRIAL_DURATION_MS,
      spendCapUsd: account.capUsd,
      spendUsedUsd: account.usedUsd,
    };
  },
});

export const getUsage = internalQuery({
  args: { userKey: v.string() },
  handler: async (ctx, args) => {
    const profile = await profileOf(ctx, args.userKey);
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
        proven: isAttestOff(),
      };
    }
    const account = await accountOf(ctx, profile, now);
    const trialExpiresAt = profile.trialExpiresAt ?? 0;
    const tester = account.tier === 'paid_pro' && account.kind !== 'reward' && profile.testerId ? await ctx.db.get(profile.testerId) : null;
    return {
      ...(tester?.active ? { testerName: tester.name } : {}),
      ...(account.kind === 'reward' ? { rewardEndsAt: profile.rewardEndsAt } : {}),
      tier: account.tier,
      trialActive: account.kind === 'trial' && trialExpiresAt > now,
      trialExpiresAt,
      spendCapUsd: account.capUsd,
      spendUsedUsd: account.usedUsd,
      remainingUsd: round6(Math.max(0, account.capUsd - account.usedUsd)),
      onboardingPlansUsed: profile.onboardingPlansUsed ?? 0,
      photosLeftToday: Math.max(0, dailyAiLimit(account, 'photo') - (await readWindow(ctx, `day:photo:${account.id}`, now))),
      proven: isProven(profile, account),
    };
  },
});

type Tier = 'byok_free' | 'paid_pro';

/** Whether a free month from friends is running. See referrals.ts. */
const rewardRuns = (profile: { rewardEndsAt?: number }, now: number): boolean => (profile.rewardEndsAt ?? 0) > now;

/** Paid access ends by itself, even if Apple's message about it never arrives. A free month still running takes over then. */
export function tierOf(profile: { tier: Tier; proExpiresAt?: number; rewardEndsAt?: number } | null, now: number): Tier {
  if (profile && rewardRuns(profile, now)) return 'paid_pro';
  if (profile?.tier !== 'paid_pro') return 'byok_free';
  return profile.proExpiresAt === undefined || profile.proExpiresAt > now ? 'paid_pro' : 'byok_free';
}

/** Whose allowance a request uses. */
export interface Account {
  kind: 'trial' | 'pro' | 'sandbox' | 'tester' | 'reward';
  tier: Tier;
  /** Daily counts and spending belong to this: the subscription if there is one, else the phone. */
  id: string;
  capUsd: number;
  usedUsd: number;
  /** A new 30-day allowance begins with this request. */
  startsNow: boolean;
  profileId: Id<'profiles'>;
  purchase?: Doc<'purchases'>;
}

/** Trials and test purchases, which cost nothing to make. */
export const isFreeAccount = (account: Account): boolean => account.kind === 'trial' || account.kind === 'sandbox';

/** For emergencies: treats every phone as proven, as before App Attest. */
export const isAttestOff = (): boolean => /^(1|true|yes|on)$/i.test(process.env.APP_ATTEST_OFF?.trim() ?? '');

/** Whether an account is known to be a real phone: Apple vouched for it, or it has more than a free trial. */
export const isProven = (profile: Doc<'profiles'>, account: Account): boolean =>
  isAttestOff() || account.kind !== 'trial' || profile.attestedAt !== undefined;

/** Whether a friend counts towards a free month. Being on a free month themselves isn't proof of a phone. */
export async function isProvenFriend(ctx: QueryCtx, friend: Doc<'profiles'>, now: number): Promise<boolean> {
  const account = await accountOf(ctx, friend, now);
  return isProven(friend, account) && (account.kind !== 'reward' || isAttestOff() || friend.attestedAt !== undefined);
}

/** Apple keeps access on for a while when a payment fails. A refund ends it either way. */
const purchaseEndsAt = (row: Doc<'purchases'>): number => (row.revoked ? 0 : Math.max(row.expiresAt, row.graceEndsAt ?? 0));

async function activePurchase(ctx: QueryCtx, userKey: string, now: number): Promise<Doc<'purchases'> | undefined> {
  const rows = await ctx.db.query('purchases').withIndex('by_user', (q) => q.eq('userKey', userKey)).order('desc').take(50);
  // A real purchase beats a test one.
  return rows
    .filter((row) => purchaseEndsAt(row) > now)
    .sort((a, b) => Number(a.sandbox) - Number(b.sandbox) || purchaseEndsAt(b) - purchaseEndsAt(a))[0];
}

/** When tester access ends. Zero without a code. */
const testerEndsAt = (profile: Doc<'profiles'>): number => (profile.testerId ? (profile.testerExpiresAt ?? profile.proExpiresAt ?? 0) : 0);

/** The owner made this account Pro by hand, which doesn't end. */
const isProByHand = (profile: Doc<'profiles'>): boolean => profile.tier === 'paid_pro' && profile.proExpiresAt === undefined;

/** Whether someone has Pro from anything other than a free month. Free months wait for that to end. */
export async function hasOtherPlan(ctx: QueryCtx, profile: Doc<'profiles'>, now: number): Promise<boolean> {
  return isProByHand(profile) || testerEndsAt(profile) > now || (await activePurchase(ctx, profile.userKey, now)) !== undefined;
}

export async function accountOf(ctx: QueryCtx, profile: Doc<'profiles'>, now: number): Promise<Account> {
  const base = { profileId: profile._id, startsNow: false };
  if (tierOf(profile, now) === 'byok_free') {
    return { ...base, kind: 'trial', tier: 'byok_free', id: profile.userKey, capUsd: TRIAL_SPEND_CAP_USD, usedUsd: profile.trialSpendUsd ?? 0 };
  }
  const purchase = await activePurchase(ctx, profile.userKey, now);
  const holder = purchase ?? profile;
  const startsNow = now - (holder.allowanceStartedAt ?? 0) >= ALLOWANCE_MS;
  const paid = { ...base, tier: 'paid_pro' as const, startsNow, usedUsd: startsNow ? 0 : (holder.aiSpendUsd ?? 0) };
  if (purchase) {
    return {
      ...paid,
      kind: purchase.sandbox ? 'sandbox' : 'pro',
      id: `tx:${purchase.originalTransactionId}`,
      capUsd: purchase.sandbox ? SANDBOX_SPEND_CAP_USD : DEFAULT_PRO_SPEND_CAP_USD,
      purchase,
    };
  }
  if (rewardRuns(profile, now) && !isProByHand(profile) && testerEndsAt(profile) <= now) {
    return { ...paid, kind: 'reward', id: profile.userKey, capUsd: REWARD_SPEND_CAP_USD };
  }
  // Without a purchase or a code, the owner made this account Pro by hand and may have set its cap.
  return {
    ...paid,
    kind: profile.testerId ? 'tester' : 'pro',
    id: profile.userKey,
    capUsd: profile.testerId ? DEFAULT_PRO_SPEND_CAP_USD : (profile.spendCapUsd ?? DEFAULT_PRO_SPEND_CAP_USD),
  };
}

/** Sets a profile's plan from what it holds now: a purchase, else a tester code, else a free month, else nothing. */
export async function refreshPlan(ctx: MutationCtx, userKey: string, now: number): Promise<void> {
  const profile = await profileOf(ctx, userKey);
  if (!profile) return;
  const testerUntil = testerEndsAt(profile);
  const keepTester = profile.testerId && profile.testerExpiresAt === undefined ? { testerExpiresAt: testerUntil } : {};
  const purchase = await activePurchase(ctx, userKey, now);
  if (purchase) {
    await ctx.db.patch(profile._id, { tier: 'paid_pro', proExpiresAt: purchaseEndsAt(purchase), ...keepTester });
    return;
  }
  const tester = profile.testerId ? await ctx.db.get(profile.testerId) : null;
  if (tester?.active && testerUntil > now) {
    await ctx.db.patch(profile._id, { tier: 'paid_pro', proExpiresAt: testerUntil, ...keepTester });
  } else if (rewardRuns(profile, now) && !isProByHand(profile)) {
    await ctx.db.patch(profile._id, { tier: 'paid_pro', proExpiresAt: profile.rewardEndsAt, ...keepTester });
  } else if (profile.proExpiresAt !== undefined) {
    await ctx.db.patch(profile._id, { tier: 'byok_free', proExpiresAt: 0 });
  }
}

/** Slows down someone sending receipts over and over. */
export const countClaim = internalMutation({
  args: { userKey: v.string() },
  handler: async (ctx, { userKey }) => await takeFromWindow(ctx, `claim_hour:${userKey}`, 1, LIMITS.claimsPerHour, Date.now(), 60 * 60 * 1000),
});

/** Records a purchase Apple or Google has verified. Only `purchases.ts` calls this. */
export const applyPurchase = internalMutation({
  args: {
    /** Left out for store messages that don't know our user. */
    userKey: v.optional(v.string()),
    originalTransactionId: v.string(),
    productId: v.string(),
    expiresAt: v.number(),
    revoked: v.boolean(),
    sandbox: v.boolean(),
    signedAt: v.number(),
    /** Only Apple's messages and Google's v2 grace state set this. */
    graceEndsAt: v.optional(v.number()),
    /** Set by Google reads so moving to ON_HOLD, PAUSED or EXPIRED drops an old grace period. */
    clearGrace: v.optional(v.boolean()),
    store: v.optional(v.union(v.literal('apple'), v.literal('google'))),
    storeState: v.optional(v.string()),
    linkedTransactionId: v.optional(v.string()),
    obfuscatedAccountId: v.optional(v.string()),
  },
  handler: async (ctx, { userKey, graceEndsAt, clearGrace, ...purchase }): Promise<{ activeUntil: number; reason?: 'too_many_phones' }> => {
    const now = Date.now();
    const known = await ctx.db
      .query('purchases')
      .withIndex('by_transaction', (q) => q.eq('originalTransactionId', purchase.originalTransactionId))
      .first();

    // Messages can arrive out of order; the newest verified state wins. Kept even
    // with no owner yet, so an older receipt from before a refund can't be used later.
    const isSuperseded = known !== null && known.store === 'google' && known.storeState === 'SUPERSEDED';
    const isOld =
      known !== null &&
      (isSuperseded ||
        known.signedAt > purchase.signedAt ||
        (known.revoked && known.signedAt === purchase.signedAt));
    const linked =
      !isOld && purchase.linkedTransactionId && purchase.linkedTransactionId !== purchase.originalTransactionId
        ? await ctx.db
            .query('purchases')
            .withIndex('by_transaction', (q) => q.eq('originalTransactionId', purchase.linkedTransactionId!))
            .first()
        : null;

    const id = known?._id ?? (await ctx.db.insert('purchases', purchase));
    const revoked = isOld ? known.revoked : purchase.revoked;
    // Apple keeps the later grace period until a refund; Google re-reads are authoritative.
    const grace = revoked
      ? 0
      : !isOld && clearGrace
        ? (graceEndsAt ?? 0)
        : Math.max(known?.graceEndsAt ?? 0, graceEndsAt ?? 0);
    await ctx.db.patch(id, { ...(isOld ? {} : purchase), graceEndsAt: grace || undefined });

    const current = (await ctx.db.get(id))!;
    const endsAt = purchaseEndsAt(current);
    const activeUntil = endsAt > now ? endsAt : 0;

    const linkedOwner = linked?.userKey;
    const before = current.userKey ?? linkedOwner;
    const recentMovesSource = current.moves?.length ? current.moves : (linked?.moves ?? []);
    const moves = recentMovesSource.filter((move) => now - move.at < ALLOWANCE_MS);
    const isNewPhone = Boolean(before) && Boolean(userKey) && userKey !== before && !moves.some((move) => move.from === userKey || move.to === userKey);
    const transferBlocked = activeUntil > 0 && Boolean(userKey) && userKey !== before && isNewPhone && moves.length >= MAX_NEW_PHONES;

    if (transferBlocked) {
      // Don't revoke the rightful owner's linked plan when the transfer itself is refused.
      if (before) await refreshPlan(ctx, before, now);
      return { activeUntil: 0, reason: 'too_many_phones' };
    }

    if (linked) {
      // An upgrade/downgrade replaces the old plan so two plans never stay live together.
      await ctx.db.patch(linked._id, {
        revoked: true,
        storeState: 'SUPERSEDED',
        graceEndsAt: undefined,
        signedAt: Math.max(linked.signedAt, purchase.signedAt),
      });
      const inherited: Partial<Pick<Doc<'purchases'>, 'moves' | 'allowanceStartedAt' | 'aiSpendUsd'>> = {};
      if (!current.moves?.length && moves.length > 0) inherited.moves = moves;
      if (
        !current.allowanceStartedAt &&
        linked.allowanceStartedAt &&
        now - linked.allowanceStartedAt < ALLOWANCE_MS
      ) {
        inherited.allowanceStartedAt = linked.allowanceStartedAt;
        inherited.aiSpendUsd = linked.aiSpendUsd ?? 0;
      }
      if (Object.keys(inherited).length > 0) await ctx.db.patch(id, inherited);
    }

    if (activeUntil > 0 && userKey && userKey !== before) {
      // One subscription covers one phone at a time, so it moves with a restore.
      await ctx.db.patch(id, { userKey, moves: isNewPhone ? [...moves, { from: before!, to: userKey, at: now }] : moves });
      if (before) await refreshPlan(ctx, before, now);
      await refreshPlan(ctx, userKey, now);
    } else if (activeUntil > 0 && !current.userKey && linkedOwner) {
      // RTDN arrived before the phone sent the upgraded token: keep the same owner seamlessly.
      await ctx.db.patch(id, { userKey: linkedOwner });
      await refreshPlan(ctx, linkedOwner, now);
    } else {
      if (current.userKey) await refreshPlan(ctx, current.userKey, now);
      if (linkedOwner && linkedOwner !== current.userKey) await refreshPlan(ctx, linkedOwner, now);
    }
    return { activeUntil: userKey ? activeUntil : 0 };
  },
});

/* --------------------------------- Counters -------------------------------- */

const windowRow = (ctx: QueryCtx, key: string) => ctx.db.query('rate_limits').withIndex('by_key', (q) => q.eq('key', key)).first();

/** Adds to a total that starts over after `windowMs`, or returns false and adds nothing if it would pass the limit. */
export async function takeFromWindow(ctx: MutationCtx, key: string, amount: number, limit: number, now: number, windowMs = DAY_MS): Promise<boolean> {
  if (round6((await readWindow(ctx, key, now, windowMs)) + amount) > limit) return false;
  await addToWindow(ctx, key, amount, now, undefined, windowMs);
  return true;
}

/**
 * Adds without a limit, never going below zero. With `since`, it corrects
 * something added then, and does nothing if the total has started over.
 */
export async function addToWindow(ctx: MutationCtx, key: string, amount: number, now: number, since?: number, windowMs = DAY_MS): Promise<void> {
  const row = await windowRow(ctx, key);
  if (since !== undefined) {
    if (row && row.windowStartMs <= since) await ctx.db.patch(row._id, { count: round6(Math.max(0, row.count + amount)) });
    return;
  }
  const fresh = { windowStartMs: now, count: round6(Math.max(0, amount)), expiresAt: now + windowMs };
  if (!row) await ctx.db.insert('rate_limits', { key, ...fresh });
  else if (now - row.windowStartMs >= windowMs) await ctx.db.patch(row._id, fresh);
  else await ctx.db.patch(row._id, { count: round6(Math.max(0, row.count + amount)), expiresAt: row.windowStartMs + windowMs });
}

export async function readWindow(ctx: QueryCtx, key: string, now: number, windowMs = DAY_MS): Promise<number> {
  const row = await windowRow(ctx, key);
  return row && now - row.windowStartMs < windowMs ? row.count : 0;
}

/** Counts a request towards each limit in turn. False when one of them has had too many this minute. */
export const countRequest = internalMutation({
  args: { counts: v.array(v.object({ key: v.string(), limit: v.number() })) },
  handler: async (ctx, { counts }) => {
    const now = Date.now();
    for (const { key, limit } of counts) {
      if (!(await takeFromWindow(ctx, `req_min:${key}`, 1, limit, now, RATE_LIMIT_WINDOW_MS))) return false;
    }
    return true;
  },
});

const readNetworks = (network: string) => networkLimits('read_net', network, LIMITS.networkReadBytesPerDay);

/** Whether someone may read more today. Asked before the large queries run. `now` keeps the answer out of the query cache. */
export const canRead = internalQuery({
  args: { userKey: v.string(), network: v.string(), now: v.number() },
  handler: async (ctx, { userKey, network, now }) => {
    const used = await readWindow(ctx, `read_day:${userKey}`, now);
    let isOver = used >= LIMITS.freeReadBytesPerDay;
    for (const { key, limit } of readNetworks(network)) isOver ||= (await readWindow(ctx, key, now)) >= limit;
    if (!isOver) return true;
    // Only now does it matter what plan they have.
    const profile = await profileOf(ctx, userKey);
    const isFree = !profile || isFreeAccount(await accountOf(ctx, profile, now));
    return !isFree && used < LIMITS.paidReadBytesPerDay;
  },
});

export const addRead = internalMutation({
  args: { userKey: v.string(), network: v.string(), bytes: v.number() },
  handler: async (ctx, { userKey, network, bytes }) => {
    const now = Date.now();
    await addToWindow(ctx, `read_day:${userKey}`, bytes, now);
    const profile = await profileOf(ctx, userKey);
    if (profile && !isFreeAccount(await accountOf(ctx, profile, now))) return;
    for (const { key } of readNetworks(network)) await addToWindow(ctx, key, bytes, now);
  },
});

/** An export reads the whole diary. False when someone has had enough of them today. */
export const countExport = internalMutation({
  args: { userKey: v.string() },
  handler: async (ctx, { userKey }) => await takeFromWindow(ctx, `export_day:${userKey}`, 1, LIMITS.exportsPerDay, Date.now()),
});

/* --------------------------- Shared Coach memory --------------------------- */

export const saveCoachMemory = internalMutation({
  args: {
    userKey: v.string(),
    network: v.string(),
    memoryId: v.string(),
    category: v.string(),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    await countWrite(ctx, args.userKey, args.network, Date.now());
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
      if (memories.length >= LIMITS.memoriesPerPerson) refuse(409, 'There are too many saved notes. Remove one first.');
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
 * so deleting data can't restart the free trial, and so does whether it is a
 * proven phone and how many free months it has had. Call until `done`.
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

    // Invites: drop their code and unlink their name from invites they sent or used.
    // The invite rows stay (anonymised) so a deleted-and-remade account can't
    // redeem a second invite from the same phone.
    const codes = await ctx.db.query('referral_codes').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).take(LIMIT);
    for (const row of codes) await ctx.db.delete(row._id);
    const [asInvitee, asReferrer] = await Promise.all([
      ctx.db.query('referrals').withIndex('by_invitee', (q) => q.eq('inviteeUserKey', userKey)).take(LIMIT),
      ctx.db.query('referrals').withIndex('by_referrer', (q) => q.eq('referrerUserKey', userKey)).take(LIMIT),
    ]);
    // The friend who invited them keeps what they have already earned.
    const leaving = await profileOf(ctx, userKey);
    const countedAt = leaving && !isAttestOff() && (await isProvenFriend(ctx, leaving, Date.now())) ? Date.now() : undefined;
    for (const row of asInvitee) {
      await ctx.db.patch(row._id, {
        inviteeUserKey: `deleted:${row._id}`,
        activeDays: [],
        ...(countedAt && row.status === 'qualified' && row.countedAt === undefined ? { countedAt } : {}),
      });
    }
    for (const row of asReferrer) await ctx.db.patch(row._id, { referrerUserKey: `deleted:${row._id}` });
    if (codes.length === LIMIT || asInvitee.length === LIMIT || asReferrer.length === LIMIT) return { done: false };

    // Tokens go last, so a request that fails halfway can be sent again.
    const tokens = await ctx.db.query('api_tokens').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).take(LIMIT);
    for (const token of tokens) await ctx.db.delete(token._id);
    const profile = await ctx.db.query('profiles').withIndex('by_user_key', (q) => q.eq('userKey', userKey)).first();
    if (profile) {
      await ctx.db.patch(profile._id, {
        goalsJson: JSON.stringify(DEFAULT_GOALS),
        goalsUpdatedAt: undefined,
        rows: { meals: 0, habitLogs: 0 },
        // Their friends are unlinked above, so new ones count on from the months already used.
        ...(profile.rewardMonthsUsed ? { rewardMonthsBefore: profile.rewardMonthsUsed } : {}),
      });
    }
    return { done: tokens.length < LIMIT };
  },
});
