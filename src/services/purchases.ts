/**
 * Otterly Fit Pro, bought through the App Store or Google Play. The phone never
 * decides who is Pro: each purchase is verified on our server before unlocking
 * or acknowledging it.
 */
import { Platform } from 'react-native';
import type {
  PricingPhaseAndroid,
  ProductSubscriptionAndroid,
  ProductSubscriptionIOS,
  Purchase,
  PurchaseAndroid,
  SubscriptionOffer,
} from 'expo-iap';
import { DEFAULT_CONVEX_SITE_URL, ensureCloudSession, type CloudRequestOptions } from './cloudSession';
import { getCloudUserKey, removeCloudSessionToken } from './secureKeys';

export const APP_PACKAGE_NAME = 'com.emmannyyy.caloriekaki';
export const PRO_ANNUAL = 'caloriekaki.pro.annual';
export const PRO_MONTHLY = 'caloriekaki.pro.monthly';

export const APPLE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions';
export const PLAY_SUBSCRIPTIONS_URL = `https://play.google.com/store/account/subscriptions?package=${encodeURIComponent(APP_PACKAGE_NAME)}`;

const PRO_SKUS: readonly string[] = [PRO_ANNUAL, PRO_MONTHLY];
const GOOGLE_ACCOUNT_ID_PREFIX = 'otterly-play-v1:';

export interface ProOffer {
  id: string;
  period: 'year' | 'month';
  /** The store's own price text, in the person's currency. */
  price: string;
  /** Yearly plan only: what it works out to per month. */
  perMonth?: string;
  /** Yearly plan only: percent saved against paying monthly. */
  saving?: number;
  /** Google Play offer token required when launching the purchase sheet. */
  offerToken?: string;
  /** Google Play base plan id associated with the selected offer. */
  basePlanId?: string;
}

export type BuyResult = 'bought' | 'cancelled' | 'pending' | 'failed';

export interface ClaimResult {
  pro: boolean;
  expiresAt: number;
  pending?: boolean;
  reason?: string;
  error?: string;
}

/**
 * Single build-time switch for Google Play Billing on Android.
 * Off by default until Play Console, Cloud Pub/Sub and Convex secrets are ready.
 */
export function isAndroidBillingEnabled(): boolean {
  const raw = process.env.EXPO_PUBLIC_ANDROID_BILLING;
  return typeof raw === 'string' && /^(1|true)$/i.test(raw.trim());
}

export function subscriptionsManageUrl(sku?: string): string {
  if (Platform.OS === 'android') {
    return sku ? `${PLAY_SUBSCRIPTIONS_URL}&sku=${encodeURIComponent(sku)}` : PLAY_SUBSCRIPTIONS_URL;
  }
  return APPLE_SUBSCRIPTIONS_URL;
}

/** Pure-JS UTF-8 + SHA-256 (FIPS 180-4) so Hermes never needs crypto.subtle or a new package. */
const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function utf8Bytes(text: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      }
    }
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return bytes;
}

function sha256HexSync(input: string): string {
  const msg = utf8Bytes(input);
  const bitLen = msg.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  msg.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
  msg.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Array<number>(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < msg.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      w[i] = ((msg[j] << 24) | (msg[j + 1] << 16) | (msg[j + 2] << 8) | msg[j + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
}

/** Obfuscated Play account id (64 hex chars): matches the server, never exposes raw userKey. */
export function playObfuscatedAccountId(userKey: string): string {
  return sha256HexSync(`${GOOGLE_ACCOUNT_ID_PREFIX}${userKey}`);
}

const load = () => import('expo-iap');
let connection: Promise<unknown> | null = null;
const cachedOfferTokens = new Map<string, string>();

export function clearOfferTokenCache(): void {
  cachedOfferTokens.clear();
}

async function store() {
  const iap = await load();
  connection ??= iap.initConnection().catch((error: unknown) => {
    connection = null;
    throw error;
  });
  await connection;
  return iap;
}

function buildAnnualOffer(
  annual: {
    id: string;
    displayPrice: string;
    price?: number | null;
    currency: string;
    offerToken?: string;
    basePlanId?: string;
  },
  monthlyPrice: number | null | undefined,
): ProOffer {
  const perMonth = annual.price ? annual.price / 12 : null;
  const saving = perMonth && monthlyPrice ? Math.floor((1 - perMonth / monthlyPrice) * 100) : 0;
  let perMonthText: string | undefined;
  if (perMonth) {
    try {
      perMonthText = new Intl.NumberFormat('en-SG', { style: 'currency', currency: annual.currency }).format(perMonth);
      // Write the currency the way the store does beside it ("S$", "$").
      const sign = /^[^\d]+/.exec(annual.displayPrice)?.[0];
      if (sign) perMonthText = perMonthText.replace(/^[^\d]+/, sign);
    } catch {
      // Without a known currency, show only the store's price.
    }
  }
  return {
    id: annual.id,
    period: 'year',
    price: annual.displayPrice,
    ...(perMonthText ? { perMonth: perMonthText } : {}),
    ...(saving >= 5 ? { saving } : {}),
    ...(annual.offerToken ? { offerToken: annual.offerToken } : {}),
    ...(annual.basePlanId ? { basePlanId: annual.basePlanId } : {}),
  };
}

export function buildOffers(products: ReadonlyArray<Pick<ProductSubscriptionIOS, 'id' | 'displayPrice' | 'price' | 'currency'>>): ProOffer[] {
  const annual = products.find((item) => item.id === PRO_ANNUAL);
  const monthly = products.find((item) => item.id === PRO_MONTHLY);
  const offers: ProOffer[] = [];
  if (annual) offers.push(buildAnnualOffer(annual, monthly?.price));
  if (monthly) offers.push({ id: monthly.id, period: 'month', price: monthly.displayPrice });
  return offers;
}

function recurringPhase(offer: SubscriptionOffer, expectedPeriod: 'P1Y' | 'P1M'): PricingPhaseAndroid | undefined {
  const phases = offer.pricingPhasesAndroid?.pricingPhaseList ?? [];
  return (
    phases.find((phase) => phase.recurrenceMode === 1 && phase.billingPeriod === expectedPeriod) ??
    phases.find((phase) => phase.recurrenceMode === 1) ??
    phases[phases.length - 1]
  );
}

function pickAndroidOffer(product: ProductSubscriptionAndroid, expectedPeriod: 'P1Y' | 'P1M'): SubscriptionOffer | null {
  if (product.productStatusAndroid && product.productStatusAndroid !== 'ok') return null;
  const usable = (product.subscriptionOffers ?? []).filter((offer) => Boolean(offer.offerTokenAndroid?.trim()));
  if (usable.length === 0) return null;
  // Prefer the standard base plan (empty offerId) so the displayed price matches immediate billing.
  const baseWithPeriod = usable.find(
    (offer) => !offer.id && offer.pricingPhasesAndroid?.pricingPhaseList?.some((p) => p.recurrenceMode === 1 && p.billingPeriod === expectedPeriod),
  );
  if (baseWithPeriod) return baseWithPeriod;
  const anyBase = usable.find((offer) => !offer.id);
  if (anyBase) return anyBase;
  const periodMatch = usable.find((offer) =>
    offer.pricingPhasesAndroid?.pricingPhaseList?.some((p) => p.recurrenceMode === 1 && p.billingPeriod === expectedPeriod),
  );
  return periodMatch ?? usable[0];
}

function normalizeAndroidOffer(
  product: ProductSubscriptionAndroid,
  expectedPeriod: 'P1Y' | 'P1M',
): { id: string; displayPrice: string; price: number | null; currency: string; offerToken: string; basePlanId?: string } | null {
  const chosen = pickAndroidOffer(product, expectedPeriod);
  const offerToken = chosen?.offerTokenAndroid?.trim();
  if (!chosen || !offerToken) return null;
  const phase = recurringPhase(chosen, expectedPeriod);
  const micros = phase?.priceAmountMicros ? Number(phase.priceAmountMicros) : NaN;
  const price = Number.isFinite(micros) && micros > 0 ? micros / 1_000_000 : chosen.price || product.price || null;
  const displayPrice = phase?.formattedPrice || chosen.displayPrice || product.displayPrice;
  const currency = phase?.priceCurrencyCode || chosen.currency || product.currency;
  if (!displayPrice) return null;
  return {
    id: product.id,
    displayPrice,
    price,
    currency,
    offerToken,
    ...(chosen.basePlanIdAndroid ? { basePlanId: chosen.basePlanIdAndroid } : {}),
  };
}

export function buildAndroidOffers(products: ReadonlyArray<ProductSubscriptionAndroid>): ProOffer[] {
  const annualProduct = products.find((item) => item.id === PRO_ANNUAL);
  const monthlyProduct = products.find((item) => item.id === PRO_MONTHLY);
  const annual = annualProduct ? normalizeAndroidOffer(annualProduct, 'P1Y') : null;
  const monthly = monthlyProduct ? normalizeAndroidOffer(monthlyProduct, 'P1M') : null;
  const offers: ProOffer[] = [];
  if (annual) offers.push(buildAnnualOffer(annual, monthly?.price));
  if (monthly) {
    offers.push({
      id: monthly.id,
      period: 'month',
      price: monthly.displayPrice,
      offerToken: monthly.offerToken,
      ...(monthly.basePlanId ? { basePlanId: monthly.basePlanId } : {}),
    });
  }
  return offers;
}

export async function checkGoogleBillingEnabled(
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8_000,
): Promise<boolean> {
  const url = `${DEFAULT_CONVEX_SITE_URL}/billing/google/status`;
  const send = (): Promise<Response> => {
    if (typeof AbortController === 'undefined' || timeoutMs <= 0) {
      return fetchImpl(url, { method: 'GET' });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    return fetchImpl(url, { method: 'GET', signal: controller.signal }).finally(() => clearTimeout(timer));
  };
  try {
    const response = await send();
    if (!response.ok) return false;
    const data = (await response.json()) as { enabled?: unknown };
    return data.enabled === true;
  } catch {
    return false;
  }
}

/** Empty when nothing is on sale, or when Android billing is switched off. */
export async function loadOffers(): Promise<ProOffer[]> {
  if (Platform.OS === 'android') {
    if (!isAndroidBillingEnabled()) return [];
    try {
      if (!(await checkGoogleBillingEnabled())) return [];
      const products = await (await store()).fetchProducts({ skus: [PRO_ANNUAL, PRO_MONTHLY], type: 'subs' });
      const offers = buildAndroidOffers((products ?? []) as ProductSubscriptionAndroid[]);
      cachedOfferTokens.clear();
      for (const offer of offers) {
        if (offer.offerToken) cachedOfferTokens.set(offer.id, offer.offerToken);
      }
      return offers;
    } catch {
      return [];
    }
  }
  if (Platform.OS !== 'ios') return [];
  try {
    const products = await (await store()).fetchProducts({ skus: [PRO_ANNUAL, PRO_MONTHLY], type: 'subs' });
    return buildOffers((products ?? []) as ProductSubscriptionIOS[]);
  } catch {
    return [];
  }
}

export async function claimOnServer(
  transactions: string[],
  token: string,
  fetchImpl: typeof fetch = fetch,
  options?: { timeoutMs?: number; platform?: 'ios' | 'android' },
): Promise<ClaimResult | null> {
  if (transactions.length === 0) return { pro: false, expiresAt: 0 };
  const targetPlatform = options?.platform ?? (Platform.OS === 'android' ? 'android' : 'ios');
  const url = `${DEFAULT_CONVEX_SITE_URL}${targetPlatform === 'android' ? '/billing/google' : '/billing/apple'}`;
  const payload = targetPlatform === 'android' ? { tokens: transactions } : { transactions };
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const send = async (authToken: string): Promise<Response> => {
    const init: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(payload),
    };
    if (typeof AbortController === 'undefined' || timeoutMs <= 0) {
      return fetchImpl(url, init);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    let response = await send(token);
    if (response.status === 401) {
      await removeCloudSessionToken();
      const fresh = await ensureCloudSession(undefined, {
        fetchImpl: fetchImpl as CloudRequestOptions['fetchImpl'],
        timeoutMs,
      });
      if (!fresh?.token) return null;
      response = await send(fresh.token);
    }
    return response.ok ? ((await response.json()) as ClaimResult) : null;
  } catch {
    return null;
  }
}

const isSuspendedAndroidPurchase = (item: Purchase): boolean =>
  'isSuspendedAndroid' in item && item.isSuspendedAndroid === true;

const isAcknowledgedAndroidPurchase = (item: Purchase): boolean =>
  'isAcknowledgedAndroid' in item && item.isAcknowledgedAndroid === true;

const claimablePurchases = (purchases: readonly Purchase[]): Purchase[] =>
  purchases.filter(
    (item) =>
      Boolean(item.purchaseToken) &&
      PRO_SKUS.includes(item.productId) &&
      item.purchaseState !== 'pending' &&
      !isSuspendedAndroidPurchase(item),
  );

const signed = (purchases: readonly Purchase[]) =>
  claimablePurchases(purchases).flatMap((item) => (item.purchaseToken ? [item.purchaseToken] : []));

async function buyProAndroid(id: string, token: string, offerTokenArg?: string): Promise<BuyResult> {
  if (!isAndroidBillingEnabled()) return 'failed';
  let iap: Awaited<ReturnType<typeof store>>;
  try {
    iap = await store();
  } catch {
    return 'failed';
  }
  try {
    let offerToken = offerTokenArg?.trim() || cachedOfferTokens.get(id);
    if (!offerToken) {
      const products = await iap.fetchProducts({ skus: [PRO_ANNUAL, PRO_MONTHLY], type: 'subs' });
      const offers = buildAndroidOffers((products ?? []) as ProductSubscriptionAndroid[]);
      cachedOfferTokens.clear();
      for (const offer of offers) {
        if (offer.offerToken) cachedOfferTokens.set(offer.id, offer.offerToken);
      }
      offerToken = cachedOfferTokens.get(id);
    }
    if (!offerToken) return 'failed';

    const userKey = await getCloudUserKey();
    const obfuscatedAccountId = userKey ? playObfuscatedAccountId(userKey) : undefined;

    // If switching between monthly and annual, tell Play which purchase is being replaced.
    const existing = ((await iap.getAvailablePurchases({ includeSuspendedAndroid: false }).catch(() => [])) as PurchaseAndroid[]).find(
      (item) =>
        Boolean(item.purchaseToken) &&
        item.purchaseState === 'purchased' &&
        !isSuspendedAndroidPurchase(item) &&
        PRO_SKUS.includes(item.productId) &&
        item.productId !== id,
    );

    const result = await iap.requestPurchase({
      request: {
        google: {
          skus: [id],
          subscriptionOffers: [{ sku: id, offerToken }],
          ...(obfuscatedAccountId ? { obfuscatedAccountId } : {}),
          ...(existing?.purchaseToken
            ? {
                purchaseToken: existing.purchaseToken,
                subscriptionProductReplacementParams: {
                  oldProductId: existing.productId,
                  replacementMode: 'with-time-proration',
                },
              }
            : {}),
        },
      },
      type: 'subs',
    });
    const purchases = (Array.isArray(result) ? result : result ? [result] : []) as Purchase[];
    if (purchases.length === 0) return 'cancelled';
    if (purchases.some((item) => isSuspendedAndroidPurchase(item)) && claimablePurchases(purchases).length === 0) {
      return 'failed';
    }
    if (purchases.every((item) => item.purchaseState === 'pending')) return 'pending';

    const ready = claimablePurchases(purchases);
    if (ready.length === 0) return 'failed';
    const claimed = await claimOnServer(signed(ready), token, fetch, { platform: 'android' });
    // Leave unacknowledged until the server confirms, so a paid plan is never dropped.
    if (!claimed || claimed.pending) return 'pending';
    if (!claimed.pro) return 'failed';
    for (const purchase of ready) {
      if (!isAcknowledgedAndroidPurchase(purchase)) {
        await iap.finishTransaction({ purchase, isConsumable: false });
      }
    }
    return 'bought';
  } catch (error) {
    const code = String((error as { code?: unknown })?.code ?? '');
    if (/already.?owned/i.test(code)) {
      const synced = await syncPro(token, false);
      if (!synced) return 'pending';
      return synced.pro ? 'bought' : 'failed';
    }
    return /cancel/i.test(code) ? 'cancelled' : /pending|deferred/i.test(code) ? 'pending' : 'failed';
  }
}

/** Opens the store's payment sheet, then waits for our server to confirm. */
export async function buyPro(id: string, token: string, options?: { offerToken?: string }): Promise<BuyResult> {
  if (Platform.OS === 'android') return buyProAndroid(id, token, options?.offerToken);
  if (Platform.OS !== 'ios') return 'failed';
  let iap: Awaited<ReturnType<typeof store>>;
  try {
    iap = await store();
  } catch {
    return 'failed';
  }
  try {
    const result = await iap.requestPurchase({ request: { apple: { sku: id } }, type: 'subs' });
    const purchases = (Array.isArray(result) ? result : result ? [result] : []) as Purchase[];
    if (purchases.length === 0) return 'cancelled';
    if (purchases.every((item) => item.purchaseState === 'pending')) return 'pending';
    const claimed = await claimOnServer(signed(purchases), token);
    // Left unfinished, Apple offers it again next time, so a payment is never lost.
    if (!claimed) return 'pending';
    for (const purchase of purchases) await iap.finishTransaction({ purchase, isConsumable: false });
    return claimed.pro ? 'bought' : 'failed';
  } catch (error) {
    const code = String((error as { code?: unknown })?.code ?? '');
    return /cancel/i.test(code) ? 'cancelled' : /pending|deferred/i.test(code) ? 'pending' : 'failed';
  }
}

/** Sends what this store account owns to the server. Null when it couldn't check. */
export async function syncPro(token: string, askStore = false): Promise<{ pro: boolean; expiresAt: number } | null> {
  if (Platform.OS === 'android') {
    if (!isAndroidBillingEnabled()) return null;
    try {
      const iap = await store();
      if (askStore) await iap.restorePurchases();
      const owned = (await iap.getAvailablePurchases({ includeSuspendedAndroid: false })) as Purchase[];
      const ready = claimablePurchases(owned);
      // Avoid clearing tester or cross-platform Pro during passive sync when Play has no owned subs.
      if (ready.length === 0) return askStore ? { pro: false, expiresAt: 0 } : null;
      const claimed = await claimOnServer(signed(ready), token, fetch, { platform: 'android' });
      if (claimed?.pro) {
        for (const purchase of ready) {
          if (!isAcknowledgedAndroidPurchase(purchase)) {
            await iap.finishTransaction({ purchase, isConsumable: false }).catch(() => undefined);
          }
        }
      }
      return claimed ? { pro: claimed.pro, expiresAt: claimed.expiresAt } : null;
    } catch {
      return null;
    }
  }
  if (Platform.OS !== 'ios') return null;
  try {
    const iap = await store();
    if (askStore) await iap.restorePurchases();
    const owned = (await iap.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true })) as Purchase[];
    const claimed = await claimOnServer(signed(owned), token);
    if (claimed?.pro) for (const purchase of owned) await iap.finishTransaction({ purchase, isConsumable: false }).catch(() => undefined);
    return claimed;
  } catch {
    return null;
  }
}

export async function manageSubscription(sku?: string): Promise<void> {
  if (Platform.OS === 'android') {
    if (!isAndroidBillingEnabled()) return;
    await (await store()).deepLinkToSubscriptions({
      packageNameAndroid: APP_PACKAGE_NAME,
      ...(sku ? { skuAndroid: sku } : {}),
    });
    return;
  }
  if (Platform.OS !== 'ios') return;
  await (await store()).deepLinkToSubscriptions({});
}
