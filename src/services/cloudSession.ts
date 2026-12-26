/**
 * Otterly Fit v3.0 secure cloud sessions + AI onboarding plan client.
 *
 * A device gets a 3-day free trial session from the Convex backend
 * (`POST /auth/device-session`) which enforces rate limits, a $5 hard spend
 * cap and server-side provider keys. Everything degrades gracefully offline
 * with a rich deterministic fallback plan.
 */

import type { UserBiometrics } from '../types';
import { secureDeviceId } from './secureRandom';
import {
  getCloudSessionToken,
  getCloudUserKey,
  getSecureItemOrThrow,
  getTrialStartedAt,
  setCloudDeviceId,
  removeCloudSessionToken,
  setCloudSessionToken,
  setCloudUserKey,
  setTrialStartedAt,
  setOnboardingPlanJson,
  getOnboardingPlanJson,
} from './secureKeys';

export const DEFAULT_CONVEX_SITE_URL = 'https://pleasant-schnauzer-634.convex.site';
export const TRIAL_DURATION_MS = 3 * 24 * 60 * 60 * 1000;
export const TRIAL_SPEND_CAP_USD = 5.0;

export type CloudTier = 'byok_free' | 'paid_pro';

export interface PersonalizedAiPlan {
  headline: string;
  summary: string;
  whyThisTarget: string;
  dailyStrategy: string[];
  sgMealSwaps: Array<{ insteadOf: string; tryThis: string; savedKcal: number }>;
  weeklyMilestones: string[];
  mascotGreeting: string;
  generatedBy: string;
}

export interface CloudSession {
  token: string;
  userKey: string;
  tier: CloudTier;
  trialStartedAt?: number;
  trialExpiresAt?: number;
  spendCapUsd: number;
  spendUsedUsd: number;
}

export interface CloudUsage {
  tier: CloudTier;
  trialActive: boolean;
  trialExpiresAt: number;
  spendCapUsd: number;
  spendUsedUsd: number;
  remainingUsd: number;
  onboardingPlansUsed: number;
  photosLeftToday?: number;
  /** Whether the server knows this is a real phone. Missing from older servers. */
  proven?: boolean;
  /** Set when a tester code is active on this phone. */
  testerName?: string;
  /** Set while a free month from friends is running: when it ends. */
  rewardEndsAt?: number;
}

export interface CloudRequestOptions {
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}

function resolveSiteUrl(siteUrl?: string): string {
  const trimmed = siteUrl?.trim();
  return (trimmed || DEFAULT_CONVEX_SITE_URL).replace(/\/+$/, '');
}

function resolveFetch(
  options?: CloudRequestOptions,
): ((input: string, init?: RequestInit) => Promise<Response>) | null {
  if (options?.fetchImpl) return options.fetchImpl;
  const globalFetch = (globalThis as { fetch?: typeof fetch }).fetch;
  return typeof globalFetch === 'function' ? globalFetch.bind(globalThis) : null;
}

async function fetchWithTimeout(
  fetchFn: (input: string, init?: RequestInit) => Promise<Response>,
  url: string,
  init: RequestInit,
  timeoutMs = 10000,
): Promise<Response> {
  if (typeof AbortController === 'undefined' || timeoutMs <= 0) {
    return fetchFn(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function generateDeviceId(): string {
  return secureDeviceId();
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/* -------------------------------------------------------------------------- */
/* Cloud session + usage                                                      */
/* -------------------------------------------------------------------------- */

export async function ensureCloudSession(
  siteUrl?: string,
  options?: CloudRequestOptions,
): Promise<CloudSession | null> {
  let existingToken: string | undefined;
  let deviceId: string | undefined;
  try {
    // While the phone is locked these can't be read. That isn't the same as having none:
    // making new ones would start a second, empty account.
    existingToken = (await getSecureItemOrThrow('cloud_session_token'))?.trim();
    deviceId = (await getSecureItemOrThrow('cloud_device_id'))?.trim();
  } catch {
    return null;
  }
  const existingUserKey = await getCloudUserKey();
  if (existingToken && existingUserKey) {
    const trialStartedAt = (await getTrialStartedAt()) ?? undefined;
    return {
      token: existingToken,
      userKey: existingUserKey,
      tier: 'byok_free',
      ...(trialStartedAt !== undefined
        ? {
            trialStartedAt,
            trialExpiresAt: trialStartedAt + TRIAL_DURATION_MS,
          }
        : {}),
      spendCapUsd: TRIAL_SPEND_CAP_USD,
      spendUsedUsd: 0,
    };
  }

  const fetchFn = resolveFetch(options);
  if (!fetchFn) return null;

  try {
    if (!deviceId) {
      deviceId = generateDeviceId();
      await setCloudDeviceId(deviceId);
    }
    const base = resolveSiteUrl(siteUrl);
    const response = await fetchWithTimeout(
      fetchFn,
      `${base}/auth/device-session`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ deviceId }),
      },
      options?.timeoutMs,
    );
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    const token = typeof data.token === 'string' ? data.token.trim() : '';
    const userKey = typeof data.userKey === 'string' ? data.userKey.trim() : '';
    if (!token || !userKey) return null;

    const trialExpiresAt = finiteNumber(data.trialExpiresAt, 0);
    const trialStartedAt =
      typeof data.trialStartedAt === 'number' && Number.isFinite(data.trialStartedAt)
        ? data.trialStartedAt
        : trialExpiresAt > 0
          ? trialExpiresAt - TRIAL_DURATION_MS
          : Date.now();
    const tier: CloudTier = data.tier === 'paid_pro' ? 'paid_pro' : 'byok_free';
    const spendCapUsd = finiteNumber(data.spendCapUsd, TRIAL_SPEND_CAP_USD);
    const spendUsedUsd = finiteNumber(data.spendUsedUsd, 0);

    await setCloudSessionToken(token);
    await setCloudUserKey(userKey);
    await setTrialStartedAt(trialStartedAt);

    return {
      token,
      userKey,
      tier,
      trialStartedAt,
      trialExpiresAt: trialExpiresAt > 0 ? trialExpiresAt : trialStartedAt + TRIAL_DURATION_MS,
      spendCapUsd,
      spendUsedUsd,
    };
  } catch {
    return null;
  }
}

export async function fetchCloudUsage(
  siteUrl?: string,
  options?: CloudRequestOptions,
): Promise<CloudUsage | null> {
  const fetchFn = resolveFetch(options);
  if (!fetchFn) return null;
  try {
    let token = await getCloudSessionToken();
    if (!token) return null;
    const base = resolveSiteUrl(siteUrl);
    const requestUsage = (authToken: string) =>
      fetchWithTimeout(
        fetchFn,
        `${base}/auth/usage`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${authToken}`,
            Accept: 'application/json',
          },
        },
        options?.timeoutMs,
      );

    let response = await requestUsage(token);
    if (response.status === 401) {
      // Cached token is stale (e.g. server rotated/revoked): clear it and retry
      // once with a fresh cloud device session.
      await removeCloudSessionToken();
      const freshSession = await ensureCloudSession(siteUrl, options);
      if (!freshSession?.token) return null;
      token = freshSession.token;
      response = await requestUsage(token);
    }
    if (!response.ok) return null;
    const data = (await response.json()) as Record<string, unknown>;
    const spendCapUsd = finiteNumber(data.spendCapUsd, TRIAL_SPEND_CAP_USD);
    const spendUsedUsd = finiteNumber(data.spendUsedUsd, 0);
    const remainingUsd = Math.max(
      0,
      finiteNumber(data.remainingUsd, spendCapUsd - spendUsedUsd),
    );
    return {
      tier: data.tier === 'paid_pro' ? 'paid_pro' : 'byok_free',
      trialActive: data.trialActive === true,
      trialExpiresAt: finiteNumber(data.trialExpiresAt, 0),
      ...(typeof data.testerName === 'string' ? { testerName: data.testerName } : {}),
      ...(typeof data.rewardEndsAt === 'number' && data.rewardEndsAt > 0 ? { rewardEndsAt: data.rewardEndsAt } : {}),
      ...(typeof data.photosLeftToday === 'number' ? { photosLeftToday: data.photosLeftToday } : {}),
      ...(typeof data.proven === 'boolean' ? { proven: data.proven } : {}),
      spendCapUsd,
      spendUsedUsd,
      remainingUsd,
      onboardingPlansUsed: Math.max(
        0,
        Math.floor(finiteNumber(data.onboardingPlansUsed, 0)),
      ),
    };
  } catch {
    return null;
  }
}

/**
 * Calls our server as this person. A session the server no longer knows is
 * renewed once, unless `renew` is false. Null when there is no session or the
 * server can't be reached.
 */
export async function authedRequest(
  path: string,
  init: { method: string; body?: unknown; renew?: boolean },
  options?: CloudRequestOptions,
): Promise<Response | null> {
  const fetchFn = resolveFetch(options);
  if (!fetchFn) return null;
  // Only renew a session. Making a first one would start the free trial.
  try {
    if (!(await getCloudUserKey())) return null;
  } catch {
    return null;
  }
  const send = (token: string) =>
    fetchWithTimeout(
      fetchFn,
      `${DEFAULT_CONVEX_SITE_URL}${path}`,
      {
        method: init.method,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      },
      options?.timeoutMs,
    );
  try {
    if (init.renew === false) {
      const token = await getCloudSessionToken();
      return token ? await send(token) : null;
    }
    const session = await ensureCloudSession(undefined, options);
    if (!session) return null;
    const response = await send(session.token);
    if (response.status !== 401) return response;
    await removeCloudSessionToken();
    const fresh = await ensureCloudSession(undefined, options);
    return fresh ? await send(fresh.token) : null;
  } catch {
    return null;
  }
}

const TESTER_CODE_PROBLEMS: Record<string, string> = {
  not_found: 'That code didn’t work. Check it and try again.',
  too_many_phones: 'That code is already on 3 phones. Ask for a new one.',
  too_many_tries: 'Too many tries today. Try again tomorrow.',
};

/** Returns null when the code worked, or what to tell the person. */
export async function redeemTesterCode(code: string, token: string, options?: CloudRequestOptions): Promise<string | null> {
  const offline = 'Couldn’t check the code. Check your internet and try again.';
  const fetchFn = resolveFetch(options);
  if (!fetchFn) return offline;
  const send = (authToken: string) =>
    fetchWithTimeout(
      fetchFn,
      `${resolveSiteUrl()}/auth/tester-code`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ code }),
      },
      options?.timeoutMs,
    );
  try {
    let response = await send(token);
    if (response.status === 401) {
      await removeCloudSessionToken();
      const fresh = await ensureCloudSession(undefined, options);
      if (!fresh?.token) return offline;
      response = await send(fresh.token);
    }
    if (response.ok) return null;
    const { reason } = (await response.json().catch(() => ({}))) as { reason?: string };
    return TESTER_CODE_PROBLEMS[reason ?? ''] ?? offline;
  } catch {
    return offline;
  }
}

/* -------------------------------------------------------------------------- */
/* Deterministic offline fallback plan                                         */
/* -------------------------------------------------------------------------- */

const ACTIVITY_MULTIPLIERS: Record<string, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  very_active: 1.725,
  athlete: 1.9,
};

const GOAL_LABELS: Record<string, string> = {
  lose_fat: 'fat loss',
  recomp: 'body recomposition',
  maintain: 'maintenance',
  lean_bulk: 'lean gain',
  race_performance: 'race-ready performance',
};

function roundToNearest(value: number, step: number): number {
  return Math.round(value / step) * step;
}

function formatKg(value: number): string {
  return `${Math.round(value * 10) / 10} kg`;
}

/** The daily numbers the plan screen already shows, so the words match them. */
export interface PlanTarget {
  caloriesKcal: number;
  proteinG: number;
}

const STYLE_NAMES: Record<string, string> = {
  gym: 'gym',
  running: 'running',
  hyrox: 'HYROX',
  bft: 'BFT',
  revel: 'Revel',
  f45: 'F45',
  ippt: 'IPPT',
};

const LOCAL_PLAN = 'caloriekaki-smart-fallback';

export function buildFallbackOnboardingPlan(
  biometrics: Partial<UserBiometrics> | null | undefined,
  target?: PlanTarget,
): PersonalizedAiPlan {
  const b = (biometrics ?? {}) as Partial<UserBiometrics>;
  const sex = b.sex ?? 'unspecified';
  const age = finiteNumber(b.age, 30);
  const heightCm = finiteNumber(b.heightCm, 170);
  const currentWeightKg = finiteNumber(b.currentWeightKg, 70);
  const targetWeightKg = finiteNumber(b.targetWeightKg, currentWeightKg);
  const activity = b.activityLevel ?? 'moderate';
  const goalType = b.goalType ?? 'maintain';
  const goalLabel = GOAL_LABELS[goalType] ?? 'healthy living';
  const trainingStyles = Array.isArray(b.trainingStyles) ? b.trainingStyles : [];
  const sessions = [
    ...trainingStyles.map((style) => STYLE_NAMES[style] ?? style),
    ...(Array.isArray(b.sports) ? b.sports : []).map((sport) => (/^HIIT$/.test(sport) ? sport : sport.toLowerCase())),
  ];
  const weeklyRateKg = finiteNumber(
    b.weeklyRateKg,
    goalType === 'lose_fat'
      ? -0.5
      : goalType === 'lean_bulk'
        ? 0.25
        : goalType === 'recomp'
          ? -0.15
          : 0,
  );

  const computedBmr =
    10 * currentWeightKg +
    6.25 * heightCm -
    5 * age +
    (sex === 'male' ? 5 : sex === 'female' ? -161 : -78);
  const bmrKcal = finiteNumber(b.bmrKcal, Math.round(computedBmr));
  const tdeeKcal = finiteNumber(
    b.tdeeKcal,
    Math.round(computedBmr * (ACTIVITY_MULTIPLIERS[activity] ?? 1.55)),
  );
  const floor = sex === 'female' ? 1200 : 1400;
  const rawTarget = tdeeKcal + (weeklyRateKg * 7700) / 7;
  const targetCalories = target?.caloriesKcal ?? Math.max(floor, roundToNearest(rawTarget, 10));
  const targetProteinG = target?.proteinG ?? Math.max(
    60,
    Math.round(
      currentWeightKg *
        (goalType === 'lose_fat' || goalType === 'recomp'
          ? 2.0
          : goalType === 'lean_bulk' || goalType === 'race_performance'
            ? 1.8
            : 1.6),
    ),
  );
  const kcal = (value: number) => Math.round(value).toLocaleString('en-SG');
  const weeklyRateLabel =
    Math.abs(weeklyRateKg) > 0.01
      ? `${weeklyRateKg > 0 ? '+' : ''}${weeklyRateKg.toFixed(2)} kg/week`
      : 'steady maintenance';
  const projectedWeeks = finiteNumber(
    b.projectedWeeks,
    Math.abs(targetWeightKg - currentWeightKg) > 0.1 && Math.abs(weeklyRateKg) > 0.01
      ? Math.ceil(Math.abs(targetWeightKg - currentWeightKg) / Math.abs(weeklyRateKg))
      : 0,
  );
  const timeline =
    projectedWeeks > 0
      ? `about ${Math.round(projectedWeeks)} week${projectedWeeks === 1 ? '' : 's'} to reach ${formatKg(targetWeightKg)}`
      : `holding around ${formatKg(currentWeightKg)}`;

  const trainingLine =
    sessions.length > 0
      ? `Anchor your week around your ${sessions
          .join(', ')
          .replace(/, ([^,]*)$/, ' and $1')} sessions and keep training days fuelled.`
      : 'Add 2-3 strength sessions and 6-8k steps daily so the calorie target works with your training.';

  const dailyStrategy = [
    `Hit about ${kcal(targetCalories)} kcal and ${targetProteinG}g protein per day — build each meal around a palm-sized protein plus veg and a controlled portion of rice/noodles.`,
    'Order kopi/teh o kosong or teh c kosong instead of default condensed-milk drinks to save 80–130 kcal per cup.',
    'Use cai fan as 1 carb + 2 veg + 1 lean protein (steamed egg, tofu, fish); ask for less rice and extra gravy on the side.',
    trainingLine,
    `Drink ~${Math.max(2000, Math.round(currentWeightKg * 35 / 100) * 100)} ml water daily and keep a light protein snack (soy milk, yoghurt, eggs) ready for hungry afternoons.`,
  ];

  const sgMealSwaps = [
    {
      insteadOf: 'Kaya toast set with default kopi (condensed milk + sugar)',
      tryThis: 'Kaya toast set with kopi o kosong',
      savedKcal: 112,
    },
    {
      insteadOf: 'Roasted chicken rice with extra rice + sweet iced tea',
      tryThis: 'Roasted chicken rice (normal rice) + teh o kosong',
      savedKcal: 190,
    },
    {
      insteadOf: 'McSpicy meal with medium fries + regular Coca-Cola',
      tryThis: 'McSpicy + medium fries + Coca-Cola Zero Sugar',
      savedKcal: 150,
    },
    {
      insteadOf: 'Char kway teow with extra egg and sweet drink',
      tryThis: 'Fishball noodles with extra veg + kopi o kosong',
      savedKcal: 230,
    },
  ];

  const milestoneWeight = (week: number) =>
    formatKg(currentWeightKg + weeklyRateKg * week);
  const weeklyMilestones = [
    `Week 1: log 5 days of meals and hit ${targetProteinG}g protein on at least 4 days.`,
    `Week 2: nail your water goal and keep kopi/teh kosong as the default drink (projected weight ~${milestoneWeight(2)}).`,
    `Week 3: repeat your best SG meal swaps consistently; projected weight ~${milestoneWeight(3)}.`,
    `Week 4: review your weekly average and energy — projected weight ~${milestoneWeight(4)}, aiming for ${formatKg(targetWeightKg)}.`,
  ];

  const headline =
    goalType === 'maintain'
      ? `${targetCalories} kcal + ${targetProteinG}g protein to maintain at ${formatKg(currentWeightKg)}`
      : `${targetCalories} kcal + ${targetProteinG}g protein for ${goalLabel} (${formatKg(currentWeightKg)} → ${formatKg(targetWeightKg)})`;

  return {
    headline,
    summary: `Built around your BMR (~${Math.round(bmrKcal)} kcal) and estimated TDEE (~${Math.round(tdeeKcal)} kcal), this ${goalLabel} plan targets ${targetCalories} kcal and ${targetProteinG}g protein daily with ${weeklyRateLabel} — ${timeline}. It is designed around Singapore hawker and kopitiam choices so you can keep eating the way you live.`,
    whyThisTarget: `You burn about ${kcal(tdeeKcal)} kcal a day with your activity, and about ${kcal(bmrKcal)} kcal at rest. Eating ${kcal(targetCalories)} kcal a day ${
      Math.abs(weeklyRateKg) > 0.01
        ? `aims for about ${Math.abs(Math.round(weeklyRateKg * 100) / 100)} kg ${weeklyRateKg < 0 ? 'lost' : 'gained'} a week`
        : 'aims to hold your weight steady'
    }, and ${targetProteinG}g protein protects your muscle and keeps you full between meals.`,
    dailyStrategy,
    sgMealSwaps,
    weeklyMilestones,
    mascotGreeting: `Eh, Kaki here! Your ${goalLabel} mission is set — ${targetCalories} kcal and ${targetProteinG}g protein a day, one kopi o kosong at a time. Let's make Singapore hawker food work for you!`,
    generatedBy: LOCAL_PLAN,
  };
}

export function normalizePersonalizedAiPlan(
  raw: unknown,
  fallback: PersonalizedAiPlan,
): PersonalizedAiPlan {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback;
  const record = raw as Record<string, unknown>;
  const readString = (value: unknown, fallbackValue: string): string =>
    typeof value === 'string' && value.trim() ? value.trim() : fallbackValue;
  const readStringArray = (value: unknown, fallbackValue: string[], min = 1): string[] => {
    if (!Array.isArray(value)) return fallbackValue;
    const cleaned = value
      .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      .map((entry) => entry.trim());
    return cleaned.length >= min ? cleaned : fallbackValue;
  };
  const swaps: PersonalizedAiPlan['sgMealSwaps'] = Array.isArray(record.sgMealSwaps)
    ? record.sgMealSwaps
        .filter(
          (entry): entry is Record<string, unknown> =>
            typeof entry === 'object' && entry !== null && !Array.isArray(entry),
        )
        .map((entry) => ({
          insteadOf:
            typeof entry.insteadOf === 'string' && entry.insteadOf.trim()
              ? entry.insteadOf.trim()
              : '',
          tryThis:
            typeof entry.tryThis === 'string' && entry.tryThis.trim() ? entry.tryThis.trim() : '',
          savedKcal: Math.max(0, Math.round(finiteNumber(entry.savedKcal, 0))),
        }))
        .filter((entry) => entry.insteadOf && entry.tryThis)
    : [];

  const looksValid =
    typeof record.headline === 'string' && record.headline.trim().length > 0;

  if (!looksValid) return fallback;

  return {
    headline: readString(record.headline, fallback.headline),
    summary: readString(record.summary, fallback.summary),
    whyThisTarget: readString(record.whyThisTarget, fallback.whyThisTarget),
    dailyStrategy: readStringArray(record.dailyStrategy, fallback.dailyStrategy, 2),
    sgMealSwaps: swaps.length >= 2 ? swaps : fallback.sgMealSwaps,
    weeklyMilestones: readStringArray(record.weeklyMilestones, fallback.weeklyMilestones, 2),
    mascotGreeting: readString(record.mascotGreeting, fallback.mascotGreeting),
    generatedBy: readString(record.generatedBy, fallback.generatedBy),
  };
}

async function cacheOnboardingPlan(plan: PersonalizedAiPlan): Promise<void> {
  try {
    await setOnboardingPlanJson(JSON.stringify(plan));
  } catch {
    // Cache writes must never fail onboarding.
  }
}

export async function generateAiOnboardingPlan(
  biometrics: UserBiometrics,
  siteUrl?: string,
  options?: CloudRequestOptions,
  target?: PlanTarget,
): Promise<PersonalizedAiPlan> {
  const fallback = buildFallbackOnboardingPlan(biometrics, target);
  // Nobody is asked about these, so the plan mustn't talk about them.
  const { sgPrefs: _notAsked, ...asked } = biometrics;
  try {
    const session = await ensureCloudSession(siteUrl, options);
    const fetchFn = resolveFetch(options);
    if (session && fetchFn) {
      const base = resolveSiteUrl(siteUrl);
      const requestPlan = (authToken: string) =>
        fetchWithTimeout(
          fetchFn,
          `${base}/ai/onboarding-plan`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({ biometrics: { ...asked, ...(target ? { dailyTarget: target } : {}) } }),
          },
          options?.timeoutMs ?? 20000,
        );

      let response = await requestPlan(session.token);
      if (response.status === 401) {
        // Stale cached token — clear it and retry once with a fresh session.
        await removeCloudSessionToken();
        const freshSession = await ensureCloudSession(siteUrl, options);
        if (freshSession?.token) {
          response = await requestPlan(freshSession.token);
        }
      }
      if (response.ok) {
        const payload: unknown = await response.json();
        const hasHeadline =
          Boolean(payload) &&
          typeof payload === 'object' &&
          !Array.isArray(payload) &&
          typeof (payload as Record<string, unknown>).headline === 'string' &&
          Boolean(((payload as Record<string, unknown>).headline as string).trim());
        // The server's own stand-in works the target out its own way; ours matches the screen.
        const standIn = (payload as Record<string, unknown> | null)?.generatedBy === LOCAL_PLAN;
        if (hasHeadline && !(target && standIn)) {
          const normalized = normalizePersonalizedAiPlan(payload, fallback);
          await cacheOnboardingPlan(normalized);
          return normalized;
        }
      }
    }
  } catch {
    // Offline/unreachable — use deterministic fallback below.
  }
  await cacheOnboardingPlan(fallback);
  return fallback;
}

export async function getCachedOnboardingPlan(): Promise<PersonalizedAiPlan | null> {
  try {
    const raw = await getOnboardingPlanJson();
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const fallback = buildFallbackOnboardingPlan(null);
    const normalized = normalizePersonalizedAiPlan(parsed, fallback);
    // Only return cached if it looked like a real plan (had headline).
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      typeof (parsed as Record<string, unknown>).headline === 'string'
    ) {
      return normalized;
    }
    return null;
  } catch {
    return null;
  }
}

/** Deletes everything our server holds for this person. True when there is nothing left. */
export async function deleteCloudData(options?: CloudRequestOptions): Promise<boolean> {
  let token: string | null;
  try {
    token = await getCloudSessionToken();
  } catch {
    return false;
  }
  if (!token) return true;
  const fetchFn = resolveFetch(options);
  if (!fetchFn) return false;
  try {
    const response = await fetchWithTimeout(
      fetchFn,
      `${DEFAULT_CONVEX_SITE_URL}/api/account`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } },
      options?.timeoutMs ?? 20000,
    );
    // An unknown token means the data behind it is already gone.
    return response.ok || response.status === 401;
  } catch {
    return false;
  }
}
