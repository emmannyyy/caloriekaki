import type { FreeMonths, ReferralCache, ReferralRedeemedStatus } from '../types';
import { authedRequest, ensureCloudSession, type CloudRequestOptions } from './cloudSession';

export const INVITE_REWARD_CLAMS = 40;
export const INVITE_REQUIRED_DAYS = 3;

export function normalizeInviteCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}

const REFERRAL_ERRORS: Record<string, string> = {
  not_found: 'That invite code didn’t work. Check it and try again.',
  self_referral: 'You can’t use your own invite code.',
  already_redeemed: 'An invite code has already been used on this phone.',
  circular_referral: 'You and your friend can’t invite each other.',
  too_many_tries: 'Too many tries for now. Try again tomorrow.',
};

const OFFLINE_MESSAGE = 'Couldn’t check that code right now. Check your internet and try again.';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonNegativeInt(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

function parseRedeemed(raw: unknown): ReferralRedeemedStatus | null {
  if (!isObject(raw)) return null;
  if (raw.status !== 'pending' && raw.status !== 'qualified') return null;
  return {
    status: raw.status,
    daysLogged: asNonNegativeInt(raw.daysLogged, 0),
    daysRequired: Math.max(1, asNonNegativeInt(raw.daysRequired, INVITE_REQUIRED_DAYS)),
    rewardClams: asNonNegativeInt(raw.rewardClams, INVITE_REWARD_CLAMS),
  };
}

/** Undefined from a server that doesn't have free months yet. */
export function parseFreeMonths(data: Record<string, unknown>): FreeMonths | undefined {
  const friendsPerMonth = asNonNegativeInt(data.friendsPerMonth);
  const monthDays = asNonNegativeInt(data.monthDays);
  const maxMonths = asNonNegativeInt(data.maxMonths);
  if (!friendsPerMonth || !monthDays || !maxMonths) return undefined;
  return {
    friendsPerMonth,
    monthDays,
    maxMonths,
    friendsCounted: asNonNegativeInt(data.friendsCounted),
    monthsEarned: asNonNegativeInt(data.monthsEarned),
    monthsUsed: asNonNegativeInt(data.monthsUsed),
    monthsReady: asNonNegativeInt(data.monthsReady),
    rewardEndsAt: asNonNegativeInt(data.rewardEndsAt),
  };
}

export interface FetchReferralStatusOptions extends CloudRequestOptions {
  /** Only set true from an explicit user action (e.g. tapping "Get my invite code"). */
  ensureSession?: boolean;
}

export async function fetchReferralStatus(options?: FetchReferralStatusOptions): Promise<ReferralCache | null> {
  try {
    if (options?.ensureSession) {
      const session = await ensureCloudSession(undefined, options);
      if (!session) return null;
    }
    const response = await authedRequest('/api/referrals/status', { method: 'GET' }, options);
    if (!response || !response.ok) return null;
    const data: unknown = await response.json();
    if (!isObject(data) || typeof data.code !== 'string' || !data.code.trim()) return null;
    const freeMonths = parseFreeMonths(data);
    return {
      code: data.code.trim().toUpperCase(),
      qualifiedCount: asNonNegativeInt(data.qualifiedCount, 0),
      pendingCount: asNonNegativeInt(data.pendingCount, 0),
      bonusClamsEarned: asNonNegativeInt(data.bonusClamsEarned, 0),
      inviteOutfitUnlocked: data.inviteOutfitUnlocked === true,
      redeemed: parseRedeemed(data.redeemed),
      ...(freeMonths ? { freeMonths } : {}),
      updatedAt: Date.now(),
    };
  } catch {
    return null;
  }
}

export type RedeemInviteResult =
  | { ok: true; redeemed: ReferralRedeemedStatus }
  | { ok: false; reason: string; message: string };

export async function redeemInviteCode(rawCode: string, options?: CloudRequestOptions): Promise<RedeemInviteResult> {
  const cleaned = normalizeInviteCode(rawCode);
  if (cleaned.length < 4) {
    return {
      ok: false,
      reason: 'not_found',
      message: 'Type your friend’s 6-letter invite code first.',
    };
  }
  try {
    const session = await ensureCloudSession(undefined, options);
    if (!session) {
      return { ok: false, reason: 'offline', message: OFFLINE_MESSAGE };
    }
    const response = await authedRequest(
      '/api/referrals/redeem',
      { method: 'POST', body: { code: cleaned } },
      options,
    );
    if (!response) {
      return { ok: false, reason: 'offline', message: OFFLINE_MESSAGE };
    }
    const data: unknown = await response.json().catch(() => null);
    if (response.ok && isObject(data) && data.ok === true) {
      const redeemed = parseRedeemed(data.redeemed) ?? {
        status: 'pending' as const,
        daysLogged: 0,
        daysRequired: INVITE_REQUIRED_DAYS,
        rewardClams: INVITE_REWARD_CLAMS,
      };
      return { ok: true, redeemed };
    }
    const reason = isObject(data) && typeof data.reason === 'string' ? data.reason : 'offline';
    return {
      ok: false,
      reason,
      message: REFERRAL_ERRORS[reason] ?? OFFLINE_MESSAGE,
    };
  } catch {
    return { ok: false, reason: 'offline', message: OFFLINE_MESSAGE };
  }
}

const MONTH_ERRORS: Record<string, string> = {
  has_plan: 'You’re on Pro already, so we’ve saved your free month for when your plan ends.',
  none_ready: 'You don’t have a free month to start yet.',
  too_many_tries: 'Too many tries for now. Try again tomorrow.',
};

export type StartMonthResult = { ok: true; rewardEndsAt: number } | { ok: false; reason: string; message: string };

/** Starts a free month earned by bringing friends. */
export async function startFreeMonth(options?: CloudRequestOptions): Promise<StartMonthResult> {
  const offline = { ok: false as const, reason: 'offline', message: 'Couldn’t start your free month. Check your internet and try again.' };
  try {
    const response = await authedRequest('/api/referrals/claim-month', { method: 'POST' }, options);
    if (!response) return offline;
    const data: unknown = await response.json().catch(() => null);
    if (!isObject(data)) return offline;
    if (response.ok && data.ok === true) return { ok: true, rewardEndsAt: asNonNegativeInt(data.rewardEndsAt) };
    const reason = typeof data.reason === 'string' ? data.reason : 'offline';
    return { ok: false, reason, message: MONTH_ERRORS[reason] ?? offline.message };
  } catch {
    return offline;
  }
}

export interface ReferralCheckinResult {
  tracked: boolean;
  status: 'pending' | 'qualified' | null;
  daysLogged: number;
  daysRequired: number;
  newlyQualified: boolean;
}

/**
 * Passive daily check-in sent after logging a meal or workout.
 * Never creates a cloud session on its own, so offline/new users never start a trial.
 */
export async function recordReferralCheckin(
  options?: CloudRequestOptions,
): Promise<ReferralCheckinResult | null> {
  try {
    const response = await authedRequest('/api/referrals/checkin', { method: 'POST' }, options);
    if (!response || !response.ok) return null;
    const data: unknown = await response.json();
    if (!isObject(data)) return null;
    return {
      tracked: data.tracked === true,
      status: data.status === 'pending' || data.status === 'qualified' ? data.status : null,
      daysLogged: asNonNegativeInt(data.daysLogged, 0),
      daysRequired: Math.max(1, asNonNegativeInt(data.daysRequired, INVITE_REQUIRED_DAYS)),
      newlyQualified: data.newlyQualified === true,
    };
  } catch {
    return null;
  }
}
