/**
 * Otterly Fit Pro, bought through the App Store. The phone never decides who is
 * Pro: Apple signs each purchase and our server checks it.
 */
import { Platform } from 'react-native';
import type { ProductSubscriptionIOS, Purchase } from 'expo-iap';
import { DEFAULT_CONVEX_SITE_URL, ensureCloudSession, type CloudRequestOptions } from './cloudSession';
import { removeCloudSessionToken } from './secureKeys';

export const PRO_ANNUAL = 'caloriekaki.pro.annual';
export const PRO_MONTHLY = 'caloriekaki.pro.monthly';

export interface ProOffer {
  id: string;
  period: 'year' | 'month';
  /** The App Store's own price text, in the person's currency. */
  price: string;
  /** Yearly plan only: what it works out to per month. */
  perMonth?: string;
  /** Yearly plan only: percent saved against paying monthly. */
  saving?: number;
}

export type BuyResult = 'bought' | 'cancelled' | 'pending' | 'failed';

const load = () => import('expo-iap');
let connection: Promise<unknown> | null = null;

async function store() {
  const iap = await load();
  connection ??= iap.initConnection().catch((error: unknown) => {
    connection = null;
    throw error;
  });
  await connection;
  return iap;
}

export function buildOffers(products: ReadonlyArray<Pick<ProductSubscriptionIOS, 'id' | 'displayPrice' | 'price' | 'currency'>>): ProOffer[] {
  const annual = products.find((item) => item.id === PRO_ANNUAL);
  const monthly = products.find((item) => item.id === PRO_MONTHLY);
  const offers: ProOffer[] = [];
  if (annual) {
    const perMonth = annual.price ? annual.price / 12 : null;
    const saving = perMonth && monthly?.price ? Math.floor((1 - perMonth / monthly.price) * 100) : 0;
    let perMonthText: string | undefined;
    if (perMonth) {
      try {
        perMonthText = new Intl.NumberFormat('en-SG', { style: 'currency', currency: annual.currency }).format(perMonth);
        // Write the currency the way the App Store does beside it ("S$", "$").
        const sign = /^[^\d]+/.exec(annual.displayPrice)?.[0];
        if (sign) perMonthText = perMonthText.replace(/^[^\d]+/, sign);
      } catch {
        // Without a known currency, show only the App Store's price.
      }
    }
    offers.push({
      id: annual.id,
      period: 'year',
      price: annual.displayPrice,
      ...(perMonthText ? { perMonth: perMonthText } : {}),
      ...(saving >= 5 ? { saving } : {}),
    });
  }
  if (monthly) offers.push({ id: monthly.id, period: 'month', price: monthly.displayPrice });
  return offers;
}

/** Empty when nothing is on sale, so upgrade buttons can stay hidden. */
export async function loadOffers(): Promise<ProOffer[]> {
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
  options?: { timeoutMs?: number },
): Promise<{ pro: boolean; expiresAt: number } | null> {
  if (transactions.length === 0) return { pro: false, expiresAt: 0 };
  const timeoutMs = options?.timeoutMs ?? 15_000;
  const send = async (authToken: string): Promise<Response> => {
    const init: RequestInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ transactions }),
    };
    if (typeof AbortController === 'undefined' || timeoutMs <= 0) {
      return fetchImpl(`${DEFAULT_CONVEX_SITE_URL}/billing/apple`, init);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(`${DEFAULT_CONVEX_SITE_URL}/billing/apple`, { ...init, signal: controller.signal });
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
    return response.ok ? ((await response.json()) as { pro: boolean; expiresAt: number }) : null;
  } catch {
    return null;
  }
}

const signed = (purchases: readonly Purchase[]) =>
  purchases.flatMap((item) => (item.purchaseToken && [PRO_ANNUAL, PRO_MONTHLY].includes(item.productId) ? [item.purchaseToken] : []));

/** Opens Apple's payment sheet, then waits for our server to confirm. */
export async function buyPro(id: string, token: string): Promise<BuyResult> {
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

/** Sends what this Apple Account owns to the server. Null when it couldn't check. */
export async function syncPro(token: string, askApple = false): Promise<{ pro: boolean; expiresAt: number } | null> {
  if (Platform.OS !== 'ios') return null;
  try {
    const iap = await store();
    if (askApple) await iap.restorePurchases();
    const owned = (await iap.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true })) as Purchase[];
    const claimed = await claimOnServer(signed(owned), token);
    if (claimed?.pro) for (const purchase of owned) await iap.finishTransaction({ purchase, isConsumable: false }).catch(() => undefined);
    return claimed;
  } catch {
    return null;
  }
}

export async function manageSubscription(): Promise<void> {
  if (Platform.OS !== 'ios') return;
  await (await store()).deepLinkToSubscriptions({});
}
