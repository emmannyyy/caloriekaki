/**
 * Secure key storage for CalorieKaki.
 *
 * Native iOS/Android uses `expo-secure-store` (Keychain / Keystore).
 * Web and Node (Jest / headless evals) fall back to localStorage when
 * available, then an in-memory map so the app never crashes on import.
 */

import type { UserBiometrics } from '../types';

export type SecureKey =
  | 'gemini_api_key'
  | 'deepseek_api_key'
  | 'preferred_provider'
  | 'supabase_url'
  | 'supabase_anon_key'
  | 'mcp_api_token'
  | 'user_tier'
  | 'trial_scans_used'
  | 'openrouter_api_key'
  | 'openrouter_monthly_scan_cap'
  | 'openrouter_scans_month_key'
  | 'openrouter_scans_used'
  | 'developer_mode_enabled'
  | 'subscription_plan'
  | 'user_biometrics_json';

export type UserTier = 'byok_free' | 'paid_pro';

export type SubscriptionPlan =
  | 'none'
  | 'trial'
  | 'pro_monthly'
  | 'pro_annual'
  | 'byok_dev';

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlan[] = [
  'none',
  'trial',
  'pro_monthly',
  'pro_annual',
  'byok_dev',
] as const;

export const SECURE_KEYS: readonly SecureKey[] = [
  'gemini_api_key',
  'deepseek_api_key',
  'preferred_provider',
  'supabase_url',
  'supabase_anon_key',
  'mcp_api_token',
  'user_tier',
  'trial_scans_used',
  'openrouter_api_key',
  'openrouter_monthly_scan_cap',
  'openrouter_scans_month_key',
  'openrouter_scans_used',
  'developer_mode_enabled',
  'subscription_plan',
  'user_biometrics_json',
] as const;

const memoryFallback = new Map<string, string>();

type SecureStoreModule = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
};

async function loadSecureStore(): Promise<SecureStoreModule | null> {
  try {
    const mod = (await import('expo-secure-store')) as Partial<SecureStoreModule>;
    if (
      typeof mod.getItemAsync === 'function' &&
      typeof mod.setItemAsync === 'function' &&
      typeof mod.deleteItemAsync === 'function'
    ) {
      return mod as SecureStoreModule;
    }
  } catch {
    // Not running in an Expo native runtime (e.g. Jest Node environment).
  }
  return null;
}

function getWebStorage(): Storage | null {
  try {
    const candidate = (globalThis as { localStorage?: Storage }).localStorage;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      return candidate;
    }
  } catch {
    // Access to localStorage can throw in restricted webviews.
  }
  return null;
}

const WEB_PREFIX = 'caloriekaki.secure.';

export async function getSecureItem(key: SecureKey): Promise<string | null> {
  const secureStore = await loadSecureStore();
  if (secureStore) {
    try {
      return await secureStore.getItemAsync(key);
    } catch {
      // Fall through to web / memory fallback.
    }
  }
  const webStorage = getWebStorage();
  if (webStorage) {
    try {
      return webStorage.getItem(WEB_PREFIX + key);
    } catch {
      // Fall through to memory.
    }
  }
  return memoryFallback.get(key) ?? null;
}

export async function setSecureItem(key: SecureKey, value: string): Promise<void> {
  const secureStore = await loadSecureStore();
  if (secureStore) {
    try {
      await secureStore.setItemAsync(key, value);
      return;
    } catch {
      // Fall through to web / memory fallback.
    }
  }
  const webStorage = getWebStorage();
  if (webStorage) {
    try {
      webStorage.setItem(WEB_PREFIX + key, value);
      return;
    } catch {
      // Fall through to memory.
    }
  }
  memoryFallback.set(key, value);
}

export async function removeSecureItem(key: SecureKey): Promise<void> {
  const secureStore = await loadSecureStore();
  if (secureStore) {
    try {
      await secureStore.deleteItemAsync(key);
    } catch {
      // Ignore and still clear fallbacks.
    }
  }
  const webStorage = getWebStorage();
  if (webStorage) {
    try {
      webStorage.removeItem(WEB_PREFIX + key);
    } catch {
      // Ignore.
    }
  }
  memoryFallback.delete(key);
}

export async function clearAllSecureKeys(): Promise<void> {
  await Promise.all(SECURE_KEYS.map((key) => removeSecureItem(key)));
}

/* ----------------------------- typed helpers ----------------------------- */

export async function getGeminiApiKey(): Promise<string | null> {
  return getSecureItem('gemini_api_key');
}

export async function setGeminiApiKey(apiKey: string): Promise<void> {
  await setSecureItem('gemini_api_key', apiKey.trim());
}

export async function getDeepseekApiKey(): Promise<string | null> {
  return getSecureItem('deepseek_api_key');
}

export async function setDeepseekApiKey(apiKey: string): Promise<void> {
  await setSecureItem('deepseek_api_key', apiKey.trim());
}

export async function getPreferredProvider(): Promise<string | null> {
  return getSecureItem('preferred_provider');
}

export async function setPreferredProvider(provider: string): Promise<void> {
  await setSecureItem('preferred_provider', provider);
}

export async function getSupabaseConfig(): Promise<{
  url: string | null;
  anonKey: string | null;
}> {
  const [url, anonKey] = await Promise.all([
    getSecureItem('supabase_url'),
    getSecureItem('supabase_anon_key'),
  ]);
  return { url, anonKey };
}

export async function setSupabaseConfig(url: string, anonKey: string): Promise<void> {
  await Promise.all([
    setSecureItem('supabase_url', url.trim()),
    setSecureItem('supabase_anon_key', anonKey.trim()),
  ]);
}

export async function getMcpApiToken(): Promise<string | null> {
  return getSecureItem('mcp_api_token');
}

export async function setMcpApiToken(token: string): Promise<void> {
  await setSecureItem('mcp_api_token', token.trim());
}

export async function getUserTier(): Promise<UserTier> {
  const stored = await getSecureItem('user_tier');
  return stored === 'paid_pro' ? 'paid_pro' : 'byok_free';
}

export async function setUserTier(tier: UserTier): Promise<void> {
  await setSecureItem('user_tier', tier);
}

export async function getTrialScansUsed(): Promise<number> {
  const stored = await getSecureItem('trial_scans_used');
  const parsed = stored === null ? 0 : Number.parseInt(stored, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export async function setTrialScansUsed(count: number): Promise<void> {
  const safe = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  await setSecureItem('trial_scans_used', String(safe));
}

/* --------------------------- Gemini key testing --------------------------- */

export interface GeminiKeyTestResult {
  valid: boolean;
  status?: number;
  error?: string;
}

const GEMINI_MODELS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * Pings Google AI Studio's models endpoint to verify a Gemini API key.
 * Never throws — network/auth failures resolve to `{ valid: false, error }`.
 */
export async function testGeminiApiKey(
  apiKey: string,
): Promise<GeminiKeyTestResult> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { valid: false, error: 'API key is empty' };
  }
  try {
    const response = await fetch(GEMINI_MODELS_ENDPOINT, {
      method: 'GET',
      headers: {
        'x-goog-api-key': trimmed,
        Accept: 'application/json',
      },
    });
    if (response.ok) {
      return { valid: true, status: response.status };
    }
    let message = `Google AI Studio rejected the key (HTTP ${response.status})`;
    try {
      const body = (await response.json()) as {
        error?: { message?: string };
      };
      if (body?.error?.message) {
        message = body.error.message;
      }
    } catch {
      // Keep generic message if body isn't JSON.
    }
    return { valid: false, status: response.status, error: message };
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Network error',
    };
  }
}

/* ------------------- v2.0 developer BYOK (OpenRouter) --------------------- */

/** Default number of OpenRouter BYOK scans allowed per calendar month (SGT). */
export const DEFAULT_OPENROUTER_MONTHLY_SCAN_CAP = 150;

const OPENROUTER_KEY_ENDPOINT = 'https://openrouter.ai/api/v1/key';
const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;

/** `YYYY-MM` in Singapore time, so the quota rolls over at SGT midnight on the 1st. */
export function getSgtMonthKey(date: Date = new Date()): string {
  return new Date(date.getTime() + SGT_OFFSET_MS).toISOString().slice(0, 7);
}

function parseNonNegativeInt(stored: string | null): number | null {
  if (stored === null) return null;
  const parsed = Number.parseInt(stored, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export async function getOpenRouterApiKey(): Promise<string | null> {
  const stored = await getSecureItem('openrouter_api_key');
  return stored && stored.trim() ? stored : null;
}

export async function setOpenRouterApiKey(apiKey: string): Promise<void> {
  await setSecureItem('openrouter_api_key', apiKey.trim());
}

export async function removeOpenRouterApiKey(): Promise<void> {
  await removeSecureItem('openrouter_api_key');
}

export async function getOpenRouterMonthlyScanCap(): Promise<number> {
  const parsed = parseNonNegativeInt(await getSecureItem('openrouter_monthly_scan_cap'));
  return parsed ?? DEFAULT_OPENROUTER_MONTHLY_SCAN_CAP;
}

export async function setOpenRouterMonthlyScanCap(cap: number): Promise<void> {
  const safe = Math.max(
    0,
    Math.floor(Number.isFinite(cap) ? cap : DEFAULT_OPENROUTER_MONTHLY_SCAN_CAP),
  );
  await setSecureItem('openrouter_monthly_scan_cap', String(safe));
}

export async function getDeveloperModeEnabled(): Promise<boolean> {
  return (await getSecureItem('developer_mode_enabled')) === 'true';
}

export async function setDeveloperModeEnabled(enabled: boolean): Promise<void> {
  await setSecureItem('developer_mode_enabled', enabled ? 'true' : 'false');
}

export async function getSubscriptionPlan(): Promise<SubscriptionPlan> {
  const stored = await getSecureItem('subscription_plan');
  return (SUBSCRIPTION_PLANS as readonly string[]).includes(stored ?? '')
    ? (stored as SubscriptionPlan)
    : 'none';
}

export async function setSubscriptionPlan(plan: SubscriptionPlan): Promise<void> {
  await setSecureItem(
    'subscription_plan',
    (SUBSCRIPTION_PLANS as readonly string[]).includes(plan) ? plan : 'none',
  );
}

/** Persists the biometric profile on-device only (Keychain / Keystore). */
export async function getUserBiometrics(): Promise<UserBiometrics | null> {
  const stored = await getSecureItem('user_biometrics_json');
  if (!stored) return null;
  try {
    const parsed: unknown = JSON.parse(stored);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as UserBiometrics;
    }
  } catch {
    // Corrupt payload: treat as absent.
  }
  return null;
}

export async function setUserBiometrics(biometrics: UserBiometrics): Promise<void> {
  await setSecureItem('user_biometrics_json', JSON.stringify(biometrics));
}

export async function removeUserBiometrics(): Promise<void> {
  await removeSecureItem('user_biometrics_json');
}

export interface OpenRouterQuotaStatus {
  /** Month the counter applies to (`YYYY-MM`, SGT). */
  monthKey: string;
  cap: number;
  used: number;
  remaining: number;
  /** True when no more BYOK scans are allowed this month. */
  exceeded: boolean;
}

/**
 * Reads the OpenRouter BYOK monthly quota. If the stored month differs from
 * the current month the counter is reset to 0 and persisted (auto rollover).
 */
export async function getOpenRouterQuotaStatus(
  now: Date = new Date(),
): Promise<OpenRouterQuotaStatus> {
  const monthKey = getSgtMonthKey(now);
  const [cap, storedMonth, storedUsed] = await Promise.all([
    getOpenRouterMonthlyScanCap(),
    getSecureItem('openrouter_scans_month_key'),
    getSecureItem('openrouter_scans_used'),
  ]);

  let used = parseNonNegativeInt(storedUsed) ?? 0;
  if (storedMonth !== monthKey) {
    used = 0;
    await Promise.all([
      setSecureItem('openrouter_scans_month_key', monthKey),
      setSecureItem('openrouter_scans_used', '0'),
    ]);
  }

  const remaining = Math.max(0, cap - used);
  return { monthKey, cap, used, remaining, exceeded: used >= cap };
}

/**
 * Records one completed OpenRouter BYOK scan. Rolls the month over first, and
 * never increments past the cap (callers should check `exceeded` beforehand).
 */
export async function incrementOpenRouterByokScan(
  now: Date = new Date(),
): Promise<OpenRouterQuotaStatus> {
  const status = await getOpenRouterQuotaStatus(now);
  if (status.exceeded) return status;
  const used = status.used + 1;
  await setSecureItem('openrouter_scans_used', String(used));
  const remaining = Math.max(0, status.cap - used);
  return { ...status, used, remaining, exceeded: used >= status.cap };
}

/** Fields to spread into `AnalyzerConfig` for tucked-away developer BYOK. */
export interface OpenRouterByokAnalyzerFields {
  openRouterByokKey: string;
  openRouterMonthlyCap: number;
  openRouterScansUsed: number;
  onOpenRouterByokScan: () => Promise<void>;
}

/**
 * Returns the analyzer fields when developer mode is on and a key is stored,
 * otherwise null. The analyzer enforces the cap and calls the callback after
 * each successful scan, which bumps the persisted monthly counter.
 */
export async function getOpenRouterByokAnalyzerFields(
  now: Date = new Date(),
): Promise<OpenRouterByokAnalyzerFields | null> {
  if (!(await getDeveloperModeEnabled())) return null;
  const apiKey = await getOpenRouterApiKey();
  if (!apiKey) return null;
  const status = await getOpenRouterQuotaStatus(now);
  return {
    openRouterByokKey: apiKey,
    openRouterMonthlyCap: status.cap,
    openRouterScansUsed: status.used,
    onOpenRouterByokScan: async () => {
      await incrementOpenRouterByokScan();
    },
  };
}

export interface OpenRouterKeyTestResult {
  valid: boolean;
  status?: number;
  error?: string;
  /** Remaining credit on the key in USD, when OpenRouter reports one. */
  limitRemaining?: number | null;
}

/**
 * Pings OpenRouter's `/api/v1/key` endpoint to verify an API key.
 * Never throws — failures resolve to `{ valid: false, error }`.
 */
export async function testOpenRouterApiKey(
  apiKey: string,
): Promise<OpenRouterKeyTestResult> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return { valid: false, error: 'API key is empty' };
  }
  try {
    const response = await fetch(OPENROUTER_KEY_ENDPOINT, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmed}`,
        Accept: 'application/json',
      },
    });
    if (response.ok) {
      let limitRemaining: number | null | undefined;
      try {
        const body = (await response.json()) as {
          data?: { limit_remaining?: number | null };
        };
        limitRemaining = body?.data?.limit_remaining;
      } catch {
        // Body is optional.
      }
      return {
        valid: true,
        status: response.status,
        ...(limitRemaining !== undefined ? { limitRemaining } : {}),
      };
    }
    let message = `OpenRouter rejected the key (HTTP ${response.status})`;
    try {
      const body = (await response.json()) as { error?: { message?: string } };
      if (body?.error?.message) message = body.error.message;
    } catch {
      // Keep generic message if body isn't JSON.
    }
    return { valid: false, status: response.status, error: message };
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Network error',
    };
  }
}
