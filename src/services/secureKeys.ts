/**
 * Secure key storage for CalorieKaki.
 *
 * Native iOS/Android uses `expo-secure-store` (Keychain / Keystore).
 * Web and Node (Jest / headless evals) fall back to localStorage when
 * available, then an in-memory map so the app never crashes on import.
 */

export type SecureKey =
  | 'gemini_api_key'
  | 'deepseek_api_key'
  | 'preferred_provider'
  | 'supabase_url'
  | 'supabase_anon_key'
  | 'mcp_api_token'
  | 'user_tier'
  | 'trial_scans_used';

export type UserTier = 'byok_free' | 'paid_pro';

export const SECURE_KEYS: readonly SecureKey[] = [
  'gemini_api_key',
  'deepseek_api_key',
  'preferred_provider',
  'supabase_url',
  'supabase_anon_key',
  'mcp_api_token',
  'user_tier',
  'trial_scans_used',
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
