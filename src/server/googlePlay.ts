/**
 * Verifies Google Play subscriptions and Pub/Sub Real-time Developer Notifications
 * on the server using Web Crypto (no extra dependencies).
 *
 * Never trusts the phone for product, price, state or expiry: every claim and
 * every notification re-reads `purchases.subscriptionsv2.get` from Google.
 */

export const APP_PACKAGE_NAME = 'com.emmannyyy.caloriekaki';
export const PRO_PRODUCT_IDS: readonly string[] = ['caloriekaki.pro.monthly', 'caloriekaki.pro.annual'];

export const GOOGLE_PLAY_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_PLAY_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
export const GOOGLE_PLAY_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
export const GOOGLE_PLAY_API_BASE = 'https://androidpublisher.googleapis.com/androidpublisher/v3';
export const GOOGLE_OIDC_ISSUERS: ReadonlySet<string> = new Set(['https://accounts.google.com', 'accounts.google.com']);
const GOOGLE_ACCOUNT_ID_PREFIX = 'otterly-play-v1:';

export type EnvMap = Record<string, string | undefined>;

export interface GoogleServiceAccount {
  client_email: string;
  private_key: string;
}

export interface GoogleSubscriptionRecord {
  originalTransactionId: string;
  productId: string;
  expiresAt: number;
  revoked: boolean;
  sandbox: boolean;
  signedAt: number;
  graceEndsAt?: number;
  clearGrace: boolean;
  store: 'google';
  storeState: string;
  linkedTransactionId?: string;
  obfuscatedAccountId?: string;
}

export type GoogleSubscriptionReadResult =
  | { status: 'ok'; state: string; pending: boolean; record: GoogleSubscriptionRecord }
  | { status: 'ignored'; reason: 'wrong_package' | 'wrong_product' | 'unknown_state' | 'malformed' };

export type GoogleFetchResult =
  | { status: 'ok'; state: string; pending: boolean; record: GoogleSubscriptionRecord }
  | { status: 'ignored'; reason: 'wrong_package' | 'wrong_product' | 'unknown_state' | 'malformed' }
  | { status: 'not_found' }
  | { status: 'transient_error'; detail: string };

export type GoogleRtdnParseResult =
  | { kind: 'subscription'; packageName: string; purchaseToken: string; notificationType?: number }
  | { kind: 'test'; packageName: string }
  | { kind: 'ignored'; packageName: string }
  | { kind: 'wrong_package'; packageName: string }
  | { kind: 'invalid'; error: string };

interface GoogleLineItem {
  productId?: unknown;
  expiryTime?: unknown;
}

interface SubscriptionPurchaseV2 {
  kind?: unknown;
  packageName?: unknown;
  subscriptionState?: unknown;
  lineItems?: unknown;
  linkedPurchaseToken?: unknown;
  testPurchase?: unknown;
  externalAccountIdentifiers?: {
    obfuscatedExternalAccountId?: unknown;
  };
  canceledStateContext?: Record<string, unknown>;
  revocationContext?: Record<string, unknown>;
  revocationTime?: unknown;
}

const KNOWN_STATES = new Set([
  'SUBSCRIPTION_STATE_PENDING',
  'SUBSCRIPTION_STATE_ACTIVE',
  'SUBSCRIPTION_STATE_PAUSED',
  'SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
  'SUBSCRIPTION_STATE_ON_HOLD',
  'SUBSCRIPTION_STATE_CANCELED',
  'SUBSCRIPTION_STATE_EXPIRED',
  'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED',
]);

let cachedAccessToken: { email: string; token: string; expiresAtMs: number } | null = null;
let cachedCerts: { keys: JsonWebKeyWithKid[]; expiresAtMs: number } | null = null;

interface JsonWebKeyWithKid extends JsonWebKey {
  kid?: string;
}

export function clearGoogleCaches(): void {
  cachedAccessToken = null;
  cachedCerts = null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64ToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const rem = padded.length % 4;
  const full = rem === 0 ? padded : padded + '='.repeat(4 - rem);
  const binary = atob(full);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function jsonToBase64Url(value: unknown): string {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function decodeBase64UrlJson(part: string): Record<string, unknown> {
  const text = new TextDecoder().decode(base64ToBytes(part));
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new Error('expected JSON object');
  return parsed;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const bytes = base64ToBytes(cleaned);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

/** Deterministic, non-raw identifier matching what the Android app sends Play. */
export async function googleObfuscatedAccountId(userKey: string): Promise<string> {
  return sha256Hex(`${GOOGLE_ACCOUNT_ID_PREFIX}${userKey}`);
}

/** Stores a hashed token id so raw purchase tokens are never kept in counters or spend rows. */
export async function googleTransactionId(purchaseToken: string): Promise<string> {
  return `google:${await sha256Hex(purchaseToken)}`;
}

export function parseServiceAccount(env: EnvMap): GoogleServiceAccount | null {
  const raw = env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const client_email = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
    const private_key = typeof parsed.private_key === 'string' ? parsed.private_key.trim() : '';
    if (!client_email || !private_key || !private_key.includes('PRIVATE KEY')) return null;
    return { client_email, private_key };
  } catch {
    return null;
  }
}

export function isGooglePlayConfigured(env: EnvMap): boolean {
  return parseServiceAccount(env) !== null;
}

export function isGooglePlayRtdnConfigured(env: EnvMap): boolean {
  return (
    isGooglePlayConfigured(env) &&
    Boolean(env.GOOGLE_PLAY_RTDN_AUDIENCE?.trim()) &&
    Boolean(env.GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL?.trim())
  );
}

/** Signs an RS256 service-account JWT assertion using Web Crypto. */
export async function signServiceAccountJwt(
  serviceAccount: GoogleServiceAccount,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(serviceAccount.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const header = jsonToBase64Url({ alg: 'RS256', typ: 'JWT' });
  const payload = jsonToBase64Url({
    iss: serviceAccount.client_email,
    scope: GOOGLE_PLAY_SCOPE,
    aud: GOOGLE_PLAY_OAUTH_TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  });
  const body = `${header}.${payload}`;
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(body),
  );
  return `${body}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

export async function getGoogleAccessToken(
  serviceAccount: GoogleServiceAccount,
  options: { fetchImpl?: typeof fetch; nowMs?: number } = {},
): Promise<string> {
  const nowMs = options.nowMs ?? Date.now();
  if (
    cachedAccessToken &&
    cachedAccessToken.email === serviceAccount.client_email &&
    cachedAccessToken.expiresAtMs > nowMs
  ) {
    return cachedAccessToken.token;
  }
  const fetchFn = options.fetchImpl ?? fetch;
  const assertion = await signServiceAccountJwt(serviceAccount, Math.floor(nowMs / 1000));
  const response = await fetchFn(GOOGLE_PLAY_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${encodeURIComponent(assertion)}`,
  });
  if (!response.ok) {
    throw new Error(`Google OAuth token exchange failed: HTTP ${response.status}`);
  }
  const data = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
  if (typeof data.access_token !== 'string' || !data.access_token.trim()) {
    throw new Error('Google OAuth token response missing access_token');
  }
  const expiresInSec = typeof data.expires_in === 'number' && Number.isFinite(data.expires_in) ? data.expires_in : 3600;
  cachedAccessToken = {
    email: serviceAccount.client_email,
    token: data.access_token,
    // Refresh a minute early so requests don't race expiry.
    expiresAtMs: nowMs + Math.max(30, expiresInSec - 60) * 1000,
  };
  return data.access_token;
}

function isRevokedSubscription(data: SubscriptionPurchaseV2, state: string): boolean {
  if (state === 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED') return true;
  if (data.revocationContext !== undefined || data.revocationTime !== undefined) return true;
  if (state === 'SUBSCRIPTION_STATE_EXPIRED' && isRecord(data.canceledStateContext)) {
    // Google sets replacement/system/developer cancellation contexts when access is cut off.
    if (isRecord(data.canceledStateContext.replacementCancellation)) return true;
    if (isRecord(data.canceledStateContext.developerInitiatedCancellation)) return true;
  }
  return false;
}

/**
 * Validates and normalizes a `purchases.subscriptionsv2.get` response.
 * Fails closed on unknown states, wrong package, or wrong product.
 */
export async function readGoogleSubscription(
  raw: unknown,
  purchaseToken: string,
  fetchedAt: number,
): Promise<GoogleSubscriptionReadResult> {
  if (!isRecord(raw)) return { status: 'ignored', reason: 'malformed' };
  const data = raw as SubscriptionPurchaseV2;

  if (data.kind !== undefined && data.kind !== 'androidpublisher#subscriptionPurchaseV2') {
    return { status: 'ignored', reason: 'malformed' };
  }
  if (data.packageName !== undefined && data.packageName !== APP_PACKAGE_NAME) {
    return { status: 'ignored', reason: 'wrong_package' };
  }
  if (typeof data.subscriptionState !== 'string' || !KNOWN_STATES.has(data.subscriptionState)) {
    return { status: 'ignored', reason: 'unknown_state' };
  }
  const state = data.subscriptionState;
  if (!Array.isArray(data.lineItems) || data.lineItems.length === 0) {
    return { status: 'ignored', reason: 'malformed' };
  }

  let bestItem: { productId: string; expiryMs: number } | null = null;
  for (const rawItem of data.lineItems) {
    if (!isRecord(rawItem)) continue;
    const item = rawItem as GoogleLineItem;
    if (typeof item.productId !== 'string' || !PRO_PRODUCT_IDS.includes(item.productId)) continue;
    const expiryMs = typeof item.expiryTime === 'string' ? Date.parse(item.expiryTime) : NaN;
    if (!Number.isFinite(expiryMs)) continue;
    if (!bestItem || expiryMs > bestItem.expiryMs) {
      bestItem = { productId: item.productId, expiryMs };
    }
  }
  if (!bestItem) {
    // Pending purchases may omit expiryTime on the line item until paid.
    if (state === 'SUBSCRIPTION_STATE_PENDING') {
      const matching = data.lineItems.find(
        (rawItem): rawItem is { productId: string } =>
          isRecord(rawItem) && typeof rawItem.productId === 'string' && PRO_PRODUCT_IDS.includes(rawItem.productId),
      );
      if (!matching) return { status: 'ignored', reason: 'wrong_product' };
      const originalTransactionId = await googleTransactionId(purchaseToken);
      const linkedTransactionId =
        typeof data.linkedPurchaseToken === 'string' && data.linkedPurchaseToken.trim()
          ? await googleTransactionId(data.linkedPurchaseToken.trim())
          : undefined;
      const obfuscatedAccountId =
        typeof data.externalAccountIdentifiers?.obfuscatedExternalAccountId === 'string' &&
        data.externalAccountIdentifiers.obfuscatedExternalAccountId.trim()
          ? data.externalAccountIdentifiers.obfuscatedExternalAccountId.trim()
          : undefined;
      return {
        status: 'ok',
        state,
        pending: true,
        record: {
          originalTransactionId,
          productId: matching.productId,
          expiresAt: 0,
          revoked: false,
          sandbox: Boolean(data.testPurchase),
          signedAt: fetchedAt,
          clearGrace: true,
          store: 'google',
          storeState: state,
          ...(linkedTransactionId && linkedTransactionId !== originalTransactionId ? { linkedTransactionId } : {}),
          ...(obfuscatedAccountId ? { obfuscatedAccountId } : {}),
        },
      };
    }
    return { status: 'ignored', reason: 'wrong_product' };
  }

  const originalTransactionId = await googleTransactionId(purchaseToken);
  const linkedTransactionId =
    typeof data.linkedPurchaseToken === 'string' && data.linkedPurchaseToken.trim()
      ? await googleTransactionId(data.linkedPurchaseToken.trim())
      : undefined;
  const obfuscatedAccountId =
    typeof data.externalAccountIdentifiers?.obfuscatedExternalAccountId === 'string' &&
    data.externalAccountIdentifiers.obfuscatedExternalAccountId.trim()
      ? data.externalAccountIdentifiers.obfuscatedExternalAccountId.trim()
      : undefined;

  const revoked = isRevokedSubscription(data, state);
  const pending = state === 'SUBSCRIPTION_STATE_PENDING';
  const entitled =
    state === 'SUBSCRIPTION_STATE_ACTIVE' ||
    state === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' ||
    state === 'SUBSCRIPTION_STATE_CANCELED';

  const expiresAt = revoked || !entitled ? 0 : bestItem.expiryMs;
  const graceEndsAt = state === 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' && !revoked ? bestItem.expiryMs : undefined;
  const clearGrace = state !== 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD';

  return {
    status: 'ok',
    state,
    pending,
    record: {
      originalTransactionId,
      productId: bestItem.productId,
      expiresAt,
      revoked,
      sandbox: Boolean(data.testPurchase),
      signedAt: fetchedAt,
      ...(graceEndsAt ? { graceEndsAt } : {}),
      clearGrace,
      store: 'google',
      storeState: state,
      ...(linkedTransactionId && linkedTransactionId !== originalTransactionId ? { linkedTransactionId } : {}),
      ...(obfuscatedAccountId ? { obfuscatedAccountId } : {}),
    },
  };
}

/**
 * Fetches authoritative subscription state directly from Google Play Developer API v3.
 * Captures `fetchedAt` before the request so a slower older read cannot overwrite a newer read.
 */
export async function fetchGoogleSubscription(
  purchaseToken: string,
  env: EnvMap,
  options: { fetchImpl?: typeof fetch; nowMs?: number } = {},
): Promise<GoogleFetchResult> {
  const serviceAccount = parseServiceAccount(env);
  if (!serviceAccount) return { status: 'transient_error', detail: 'not_configured' };

  const cleanToken = purchaseToken.trim();
  if (!cleanToken || cleanToken.length > 20_000) return { status: 'not_found' };

  const fetchFn = options.fetchImpl ?? fetch;
  const fetchedAt = options.nowMs ?? Date.now();
  try {
    const accessToken = await getGoogleAccessToken(serviceAccount, { fetchImpl: fetchFn, nowMs: fetchedAt });
    const url = `${GOOGLE_PLAY_API_BASE}/applications/${encodeURIComponent(APP_PACKAGE_NAME)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(cleanToken)}`;
    const response = await fetchFn(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 400 || response.status === 404 || response.status === 410) {
      return { status: 'not_found' };
    }
    if (!response.ok) {
      return { status: 'transient_error', detail: `HTTP ${response.status}` };
    }
    const payload: unknown = await response.json();
    return await readGoogleSubscription(payload, cleanToken, fetchedAt);
  } catch (error) {
    return { status: 'transient_error', detail: error instanceof Error ? error.message : 'network' };
  }
}

function parseMaxAgeSeconds(cacheControl: string | null): number {
  const match = cacheControl ? /max-age=(\d+)/i.exec(cacheControl) : null;
  const raw = match ? Number(match[1]) : 3600;
  if (!Number.isFinite(raw)) return 3600;
  return Math.min(86_400, Math.max(60, raw));
}

async function getGoogleCerts(
  fetchFn: typeof fetch,
  nowMs: number,
  forceRefresh = false,
): Promise<JsonWebKeyWithKid[]> {
  if (!forceRefresh && cachedCerts && cachedCerts.expiresAtMs > nowMs) {
    return cachedCerts.keys;
  }
  const response = await fetchFn(GOOGLE_PLAY_CERTS_URL, { method: 'GET' });
  if (!response.ok) throw new Error(`Failed to fetch Google OIDC certs: HTTP ${response.status}`);
  const data = (await response.json()) as { keys?: unknown };
  if (!Array.isArray(data.keys)) throw new Error('Invalid Google OIDC certs response');
  const keys = data.keys.filter((k): k is JsonWebKeyWithKid => isRecord(k));
  cachedCerts = {
    keys,
    expiresAtMs: nowMs + parseMaxAgeSeconds(response.headers.get('cache-control')) * 1000,
  };
  return keys;
}

/**
 * Verifies a Cloud Pub/Sub push OIDC JWT signed by Google:
 * checks alg, kid, issuer, audience, service account email, email_verified,
 * exp/iat, and RSASSA-PKCS1-v1_5 SHA-256 signature against Google's JWKs.
 */
export async function verifyGoogleOidcJwt(
  jwt: string,
  options: {
    audience: string;
    serviceAccountEmail: string;
    fetchImpl?: typeof fetch;
    nowMs?: number;
  },
): Promise<Record<string, unknown>> {
  const parts = jwt.trim().split('.');
  if (parts.length !== 3 || parts.some((p) => !p)) throw new Error('malformed');

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = decodeBase64UrlJson(parts[0]);
    payload = decodeBase64UrlJson(parts[1]);
  } catch {
    throw new Error('malformed');
  }

  if (header.alg !== 'RS256') throw new Error('wrong algorithm');
  if (typeof header.kid !== 'string' || !header.kid.trim()) throw new Error('missing kid');

  const nowMs = options.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  if (typeof payload.iss !== 'string' || !GOOGLE_OIDC_ISSUERS.has(payload.iss)) {
    throw new Error('wrong issuer');
  }
  if (payload.aud !== options.audience) {
    throw new Error('wrong audience');
  }
  if (payload.email !== options.serviceAccountEmail) {
    throw new Error('wrong email');
  }
  if (payload.email_verified !== true) {
    throw new Error('email not verified');
  }
  if (typeof payload.exp !== 'number' || nowSec >= payload.exp) {
    throw new Error('token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) {
    throw new Error('token issued in future');
  }

  const fetchFn = options.fetchImpl ?? fetch;
  let keys = await getGoogleCerts(fetchFn, nowMs, false);
  let jwk = keys.find(
    (item) =>
      item.kid === header.kid &&
      item.kty === 'RSA' &&
      (item.use === undefined || item.use === 'sig') &&
      (item.alg === undefined || item.alg === 'RS256'),
  );
  // Refresh once if Google rotated signing keys since the cache was populated.
  if (!jwk) {
    keys = await getGoogleCerts(fetchFn, nowMs, true);
    jwk = keys.find(
      (item) =>
        item.kid === header.kid &&
        item.kty === 'RSA' &&
        (item.use === undefined || item.use === 'sig') &&
        (item.alg === undefined || item.alg === 'RS256'),
    );
  }
  if (!jwk) throw new Error('unknown signing key');

  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const sigBytes = base64ToBytes(parts[2]);
  const signedBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    sigBytes.buffer.slice(sigBytes.byteOffset, sigBytes.byteOffset + sigBytes.byteLength) as ArrayBuffer,
    signedBytes,
  );
  if (!ok) throw new Error('bad signature');
  return payload;
}

/** Extracts a DeveloperNotification from a Cloud Pub/Sub push envelope. */
export function readGoogleRtdnMessage(body: unknown): GoogleRtdnParseResult {
  if (!isRecord(body) || !isRecord(body.message) || typeof body.message.data !== 'string') {
    return { kind: 'invalid', error: 'Missing Pub/Sub message.data' };
  }
  let notification: unknown;
  try {
    const decoded = new TextDecoder().decode(base64ToBytes(body.message.data));
    notification = JSON.parse(decoded);
  } catch {
    return { kind: 'invalid', error: 'Invalid base64 JSON in message.data' };
  }
  if (!isRecord(notification) || typeof notification.packageName !== 'string') {
    return { kind: 'invalid', error: 'Missing packageName in notification' };
  }
  if (notification.packageName !== APP_PACKAGE_NAME) {
    return { kind: 'wrong_package', packageName: notification.packageName };
  }
  if (isRecord(notification.testNotification)) {
    return { kind: 'test', packageName: notification.packageName };
  }
  if (isRecord(notification.subscriptionNotification)) {
    const sub = notification.subscriptionNotification;
    if (typeof sub.purchaseToken !== 'string' || !sub.purchaseToken.trim()) {
      return { kind: 'invalid', error: 'Missing subscriptionNotification.purchaseToken' };
    }
    return {
      kind: 'subscription',
      packageName: notification.packageName,
      purchaseToken: sub.purchaseToken.trim(),
      ...(typeof sub.notificationType === 'number' ? { notificationType: sub.notificationType } : {}),
    };
  }
  return { kind: 'ignored', packageName: notification.packageName };
}
