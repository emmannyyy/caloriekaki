/**
 * Secure key storage for Otterly Fit.
 *
 * Native iOS/Android uses `expo-secure-store` (Keychain / Keystore).
 * Web and Node (Jest / headless evals) fall back to localStorage when
 * available, then an in-memory map so the app never crashes on import.
 */

import { Platform } from 'react-native';
import type { AiPlanId } from '../ai/aiPlans';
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
  | 'user_biometrics_json'
  | 'cloud_session_token'
  | 'cloud_user_key'
  | 'cloud_device_id'
  | 'sound_effects_enabled'
  | 'trial_started_at'
  | 'onboarding_plan_json'
  | 'mascot_style'
  | 'mascot_accessory'
  | 'expense_tracking_enabled'
  | 'track_by_hand_enabled'
  | 'health_prompt_hidden'
  | 'ai_plan_token_pass_key'
  | 'ai_plan_opencode_go_key'
  | 'ai_plan_claude_key'
  | 'ai_plan_openai_key'
  | 'ai_plan_active'
  | 'keychain_access_version';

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
  'cloud_session_token',
  'cloud_user_key',
  'cloud_device_id',
  'sound_effects_enabled',
  'trial_started_at',
  'onboarding_plan_json',
  'mascot_style',
  'mascot_accessory',
  'expense_tracking_enabled',
  'track_by_hand_enabled',
  'health_prompt_hidden',
  'ai_plan_token_pass_key',
  'ai_plan_opencode_go_key',
  'ai_plan_claude_key',
  'ai_plan_openai_key',
  'ai_plan_active',
  'keychain_access_version',
] as const;

/** Keys and tokens that must never leave this phone, not even inside a backup. */
export const THIS_PHONE_ONLY_KEYS: readonly SecureKey[] = [
  'gemini_api_key',
  'deepseek_api_key',
  'openrouter_api_key',
  'ai_plan_token_pass_key',
  'ai_plan_opencode_go_key',
  'ai_plan_claude_key',
  'ai_plan_openai_key',
  'supabase_anon_key',
  'mcp_api_token',
  'cloud_session_token',
] as const;

const memoryFallback = new Map<string, string>();

type SecureStoreModule = {
  getItemAsync: (key: string) => Promise<string | null>;
  setItemAsync: (key: string, value: string, options?: { keychainAccessible?: number }) => Promise<void>;
  deleteItemAsync: (key: string) => Promise<void>;
  WHEN_UNLOCKED_THIS_DEVICE_ONLY?: number;
  AFTER_FIRST_UNLOCK?: number;
};

/**
 * When iOS may read each item, and whether it moves to a new phone.
 *
 * The anonymous device id does move, through an encrypted backup or a phone
 * transfer. It names this person's data on our server, so without it a new
 * phone could neither reach nor delete that data, and would start over with a
 * new trial. It is readable from the first unlock on, so work that runs while
 * the phone is locked can't mistake "can't read it" for "none" and make another.
 */
function accessOptions(store: SecureStoreModule, key: SecureKey): { keychainAccessible?: number } {
  const access =
    key === 'cloud_device_id'
      ? store.AFTER_FIRST_UNLOCK
      : THIS_PHONE_ONLY_KEYS.includes(key)
        ? store.WHEN_UNLOCKED_THIS_DEVICE_ONLY
        : undefined;
  return access === undefined ? {} : { keychainAccessible: access };
}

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

function isNativeMobile(): boolean {
  const os = (Platform as { OS?: string } | undefined)?.OS;
  return os === 'ios' || os === 'android';
}

export async function getSecureItem(key: SecureKey): Promise<string | null> {
  const secureStore = await loadSecureStore();
  if (secureStore && isNativeMobile()) {
    // On iOS/Android, never fall back to plaintext localStorage; a locked keychain means "try later".
    return await secureStore.getItemAsync(key);
  }
  if (secureStore) {
    try {
      return await secureStore.getItemAsync(key);
    } catch {
      // Fall through to web / memory fallback on web and tests.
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

/** Like `getSecureItem`, but throws when the Keychain is locked instead of returning null. */
export async function getSecureItemOrThrow(key: SecureKey): Promise<string | null> {
  const secureStore = await loadSecureStore();
  if (secureStore && isNativeMobile()) {
    return await secureStore.getItemAsync(key);
  }
  const stored = secureStore ? await secureStore.getItemAsync(key) : null;
  return stored ?? getSecureItem(key);
}

const KEYCHAIN_ACCESS_VERSION = '1';

/**
 * Gives values saved by older versions the access rules above, once. iOS updates
 * an item in place, so a failed write leaves the old value as it was. Anything
 * that fails is tried again the next time the app opens.
 */
export async function tightenStoredKeys(): Promise<void> {
  const store = await loadSecureStore();
  if (!store) return;
  try {
    if ((await store.getItemAsync('keychain_access_version')) === KEYCHAIN_ACCESS_VERSION) return;
    for (const key of [...THIS_PHONE_ONLY_KEYS, 'cloud_device_id'] as const) {
      const value = await store.getItemAsync(key);
      if (value !== null) await store.setItemAsync(key, value, accessOptions(store, key));
    }
    await store.setItemAsync('keychain_access_version', KEYCHAIN_ACCESS_VERSION);
  } catch {
    // The old values are untouched.
  }
}

export async function setSecureItem(key: SecureKey, value: string): Promise<void> {
  const secureStore = await loadSecureStore();
  if (secureStore && isNativeMobile()) {
    // On iOS/Android, never fall back to plaintext localStorage when the keychain fails.
    await secureStore.setItemAsync(key, value, accessOptions(secureStore, key));
    return;
  }
  if (secureStore) {
    try {
      await secureStore.setItemAsync(key, value, accessOptions(secureStore, key));
      return;
    } catch {
      // Fall through to web / memory fallback on web and tests.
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
  if (secureStore && isNativeMobile()) {
    await secureStore.deleteItemAsync(key);
    return;
  }
  if (secureStore) {
    try {
      await secureStore.deleteItemAsync(key);
    } catch {
      // Ignore and still clear fallbacks on web and tests.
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

/** The anonymous device id stays, as the privacy page says, so a wipe can't restart the free trial. */
export async function clearAllSecureKeys(): Promise<void> {
  await Promise.all(SECURE_KEYS.filter((key) => key !== 'cloud_device_id').map((key) => removeSecureItem(key)));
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

/** Shows the welcome screens again on the next load. */
export async function clearPreferredProvider(): Promise<void> {
  await removeSecureItem('preferred_provider');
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

export async function removeMcpApiToken(): Promise<void> {
  await removeSecureItem('mcp_api_token');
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
const GEMINI_TEST_MODEL_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite';
const GEMINI_KEY_TEST_TIMEOUT_MS = 10_000;

async function fetchGeminiKeyEndpoint(
  url: string,
  apiKey: string,
): Promise<Response> {
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), GEMINI_KEY_TEST_TIMEOUT_MS)
    : null;
  try {
    return await fetch(url, {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey,
        Accept: 'application/json',
      },
      ...(controller ? { signal: controller.signal } : {}),
    });
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Verifies a Google AI Studio Gemini API key against the current default
 * `gemini-3.5-flash-lite` model endpoint using the `x-goog-api-key` header
 * only (never putting the key in the URL). If that model endpoint returns 404
 * (model temporarily unavailable or renamed), falls back to the `/models` list
 * endpoint so a valid key is never rejected because of a retired model alias.
 *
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
    let response = await fetchGeminiKeyEndpoint(
      GEMINI_TEST_MODEL_ENDPOINT,
      trimmed,
    );

    if (response.status === 404) {
      response = await fetchGeminiKeyEndpoint(
        GEMINI_MODELS_ENDPOINT,
        trimmed,
      );
    }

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

/* ------------------ v3.0 Cloud session / Coach / polish keys ---------------- */

export async function getCloudSessionToken(): Promise<string | null> {
  const stored = await getSecureItem('cloud_session_token');
  return stored && stored.trim() ? stored.trim() : null;
}

export async function setCloudSessionToken(token: string): Promise<void> {
  await setSecureItem('cloud_session_token', token.trim());
}

export async function removeCloudSessionToken(): Promise<void> {
  await removeSecureItem('cloud_session_token');
}

export async function getCloudUserKey(): Promise<string | null> {
  const stored = await getSecureItem('cloud_user_key');
  return stored && stored.trim() ? stored.trim() : null;
}

export async function setCloudUserKey(userKey: string): Promise<void> {
  await setSecureItem('cloud_user_key', userKey.trim());
}

export async function removeCloudUserKey(): Promise<void> {
  await removeSecureItem('cloud_user_key');
}

/** Stable random device identifier used to bind a free-trial cloud session. */
export async function getCloudDeviceId(): Promise<string | null> {
  const stored = await getSecureItem('cloud_device_id');
  return stored && stored.trim() ? stored.trim() : null;
}

export async function setCloudDeviceId(deviceId: string): Promise<void> {
  await setSecureItem('cloud_device_id', deviceId.trim());
}

export async function removeCloudDeviceId(): Promise<void> {
  await removeSecureItem('cloud_device_id');
}

export async function getSoundEffectsEnabled(): Promise<boolean> {
  const stored = await getSecureItem('sound_effects_enabled');
  if (stored === null || stored === '') return true;
  return stored !== 'false' && stored !== '0';
}

export async function setSoundEffectsEnabled(enabled: boolean): Promise<void> {
  await setSecureItem('sound_effects_enabled', enabled ? 'true' : 'false');
}

/** Unix epoch milliseconds when the 3-day cloud trial started. */
export async function getTrialStartedAt(): Promise<number | null> {
  const stored = await getSecureItem('trial_started_at');
  if (stored === null || !stored.trim()) return null;
  const parsed = Number(stored);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export async function setTrialStartedAt(value: number | string): Promise<void> {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (Number.isFinite(parsed) && parsed > 0) {
    await setSecureItem('trial_started_at', String(Math.floor(parsed)));
  }
}

export async function removeTrialStartedAt(): Promise<void> {
  await removeSecureItem('trial_started_at');
}

export async function getOnboardingPlanJson(): Promise<string | null> {
  return getSecureItem('onboarding_plan_json');
}

export async function setOnboardingPlanJson(json: string): Promise<void> {
  await setSecureItem('onboarding_plan_json', json);
}

export async function removeOnboardingPlanJson(): Promise<void> {
  await removeSecureItem('onboarding_plan_json');
}

/* --------------------- v5.0 optional expense tracking -------------------- */

export async function getExpenseTrackingEnabled(): Promise<boolean> {
  return (await getSecureItem('expense_tracking_enabled')) === 'true';
}

export async function setExpenseTrackingEnabled(enabled: boolean): Promise<void> {
  await setSecureItem('expense_tracking_enabled', enabled ? 'true' : 'false');
}

/* --------------------- Track food by hand preference ---------------------- */

/** The Connect card on Today, once someone has closed it. */
export async function getHealthPromptHidden(): Promise<boolean> {
  return (await getSecureItem('health_prompt_hidden')) === 'true';
}

export async function setHealthPromptHidden(hidden: boolean): Promise<void> {
  await setSecureItem('health_prompt_hidden', hidden ? 'true' : 'false');
}

export async function getTrackByHandEnabled(): Promise<boolean> {
  return (await getSecureItem('track_by_hand_enabled')) === 'true';
}

export async function setTrackByHandEnabled(enabled: boolean): Promise<void> {
  await setSecureItem('track_by_hand_enabled', enabled ? 'true' : 'false');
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

/* ------------------------------ Own AI plans ----------------------------- */

export interface AiPlanSettings {
  keys: Partial<Record<AiPlanId, string>>;
  /** The plan in use, or null to use Otterly Fit AI. */
  active: AiPlanId | null;
}

const AI_PLAN_KEY_NAMES = {
  token_pass: 'ai_plan_token_pass_key',
  opencode_go: 'ai_plan_opencode_go_key',
  claude: 'ai_plan_claude_key',
  openai: 'ai_plan_openai_key',
} as const satisfies Record<AiPlanId, SecureKey>;

export async function getAiPlanSettings(): Promise<AiPlanSettings> {
  const ids = Object.keys(AI_PLAN_KEY_NAMES) as AiPlanId[];
  const [values, active] = await Promise.all([
    Promise.all(ids.map((id) => getSecureItem(AI_PLAN_KEY_NAMES[id]))),
    getSecureItem('ai_plan_active'),
  ]);
  const keys: AiPlanSettings['keys'] = {};
  ids.forEach((id, index) => {
    const trimmed = values[index]?.trim();
    if (trimmed) keys[id] = trimmed;
  });
  const chosen = active && active in AI_PLAN_KEY_NAMES ? (active as AiPlanId) : null;
  return { keys, active: chosen && keys[chosen] ? chosen : null };
}

export async function saveAiPlanSettings(settings: AiPlanSettings): Promise<void> {
  await Promise.all([
    ...(Object.keys(AI_PLAN_KEY_NAMES) as AiPlanId[]).map((id) => {
      const key = settings.keys[id]?.trim();
      return key ? setSecureItem(AI_PLAN_KEY_NAMES[id], key) : removeSecureItem(AI_PLAN_KEY_NAMES[id]);
    }),
    settings.active ? setSecureItem('ai_plan_active', settings.active) : removeSecureItem('ai_plan_active'),
  ]);
}
