/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ProductSubscriptionAndroid, PurchaseAndroid } from 'expo-iap';

const mockIap = {
  initConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(async (_args?: unknown): Promise<ProductSubscriptionAndroid[]> => []),
  requestPurchase: jest.fn(async (_args?: unknown): Promise<PurchaseAndroid[] | PurchaseAndroid | null> => []),
  getAvailablePurchases: jest.fn(async (_args?: unknown): Promise<PurchaseAndroid[]> => []),
  restorePurchases: jest.fn(async () => undefined),
  finishTransaction: jest.fn(async (_args?: unknown) => undefined),
  deepLinkToSubscriptions: jest.fn(async (_args?: unknown) => undefined),
};

const mockPlatform = { OS: 'android' as 'android' | 'ios' };

jest.mock('react-native', () => ({ Platform: mockPlatform }));
jest.mock('expo-iap', () => mockIap);

import { googleObfuscatedAccountId } from '../src/server/googlePlay';
import {
  billingTermsCopy,
  restoreNotFoundCopy,
  storeTermsUrl,
  subscriptionPendingCopy,
} from '../src/services/platformCopy';
import {
  APP_PACKAGE_NAME,
  buildAndroidOffers,
  buyPro,
  checkGoogleBillingEnabled,
  claimOnServer,
  clearOfferTokenCache,
  isAndroidBillingEnabled,
  loadOffers,
  manageSubscription,
  playObfuscatedAccountId,
  PRO_ANNUAL,
  PRO_MONTHLY,
  subscriptionsManageUrl,
  syncPro,
} from '../src/services/purchases';
import { clearAllSecureKeys, getCloudSessionToken, setCloudSessionToken, setCloudUserKey } from '../src/services/secureKeys';

const realFetch = globalThis.fetch;
const realEnv = { ...process.env };

const makeMonthlyProduct = (overrides: Partial<ProductSubscriptionAndroid> = {}): ProductSubscriptionAndroid => ({
  id: PRO_MONTHLY,
  platform: 'android',
  title: 'Otterly Fit Pro Monthly',
  description: 'Monthly plan',
  nameAndroid: 'Otterly Fit Pro Monthly',
  currency: 'SGD',
  displayPrice: 'S$9.98',
  price: 9.98,
  productStatusAndroid: 'ok',
  type: 'subs',
  subscriptionOffers: [
    {
      id: 'promo-first-month',
      basePlanIdAndroid: 'monthly',
      offerTokenAndroid: 'offer-promo-m',
      displayPrice: 'S$1.00',
      price: 1,
      currency: 'SGD',
      type: 'introductory',
      pricingPhasesAndroid: {
        pricingPhaseList: [
          { billingCycleCount: 1, billingPeriod: 'P1M', formattedPrice: 'S$1.00', priceAmountMicros: '1000000', priceCurrencyCode: 'SGD', recurrenceMode: 2 },
          { billingCycleCount: 0, billingPeriod: 'P1M', formattedPrice: 'S$9.98', priceAmountMicros: '9980000', priceCurrencyCode: 'SGD', recurrenceMode: 1 },
        ],
      },
    },
    {
      id: '',
      basePlanIdAndroid: 'monthly',
      offerTokenAndroid: 'offer-base-m',
      displayPrice: 'S$9.98',
      price: 9.98,
      currency: 'SGD',
      type: 'introductory',
      pricingPhasesAndroid: {
        pricingPhaseList: [
          { billingCycleCount: 0, billingPeriod: 'P1M', formattedPrice: 'S$9.98', priceAmountMicros: '9980000', priceCurrencyCode: 'SGD', recurrenceMode: 1 },
        ],
      },
    },
  ],
  ...overrides,
});

const makeAnnualProduct = (overrides: Partial<ProductSubscriptionAndroid> = {}): ProductSubscriptionAndroid => ({
  id: PRO_ANNUAL,
  platform: 'android',
  title: 'Otterly Fit Pro Yearly',
  description: 'Yearly plan',
  nameAndroid: 'Otterly Fit Pro Yearly',
  currency: 'SGD',
  displayPrice: 'S$59.88',
  price: 59.88,
  productStatusAndroid: 'ok',
  type: 'subs',
  subscriptionOffers: [
    {
      id: '',
      basePlanIdAndroid: 'annual',
      offerTokenAndroid: 'offer-base-y',
      displayPrice: 'S$59.88',
      price: 59.88,
      currency: 'SGD',
      type: 'introductory',
      pricingPhasesAndroid: {
        pricingPhaseList: [
          { billingCycleCount: 0, billingPeriod: 'P1Y', formattedPrice: 'S$59.88', priceAmountMicros: '59880000', priceCurrencyCode: 'SGD', recurrenceMode: 1 },
        ],
      },
    },
  ],
  ...overrides,
});

const makePurchase = (overrides: Partial<PurchaseAndroid> = {}): PurchaseAndroid => ({
  id: 'gpa.1',
  productId: PRO_MONTHLY,
  purchaseState: 'purchased',
  purchaseToken: 'play-tok-1',
  quantity: 1,
  isAutoRenewing: true,
  isAcknowledgedAndroid: false,
  isSuspendedAndroid: false,
  store: 'google',
  storeId: 'play',
  transactionDate: Date.now(),
  ...overrides,
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  jest.clearAllMocks();
  clearOfferTokenCache();
  await clearAllSecureKeys();
  mockPlatform.OS = 'android';
  process.env = { ...realEnv };
  delete process.env.EXPO_PUBLIC_ANDROID_BILLING;
  globalThis.fetch = jest.fn(async () => jsonResponse({ enabled: true })) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  process.env = realEnv;
});

describe('Android billing switch and gating', () => {
  it('is off by default and accepts 1 or true', () => {
    expect(isAndroidBillingEnabled()).toBe(false);
    process.env.EXPO_PUBLIC_ANDROID_BILLING = '0';
    expect(isAndroidBillingEnabled()).toBe(false);
    process.env.EXPO_PUBLIC_ANDROID_BILLING = 'false';
    expect(isAndroidBillingEnabled()).toBe(false);
    process.env.EXPO_PUBLIC_ANDROID_BILLING = '1';
    expect(isAndroidBillingEnabled()).toBe(true);
    process.env.EXPO_PUBLIC_ANDROID_BILLING = 'true';
    expect(isAndroidBillingEnabled()).toBe(true);
  });

  it('keeps all Play purchase calls inactive when switch is off', async () => {
    expect(await loadOffers()).toEqual([]);
    expect(await buyPro(PRO_MONTHLY, 'tok')).toBe('failed');
    expect(await syncPro('tok', true)).toBeNull();
    await expect(manageSubscription(PRO_MONTHLY)).resolves.toBeUndefined();
    expect(mockIap.initConnection).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('hides offers when server reports Google Play billing is not configured', async () => {
    process.env.EXPO_PUBLIC_ANDROID_BILLING = '1';
    globalThis.fetch = jest.fn(async () => jsonResponse({ enabled: false })) as unknown as typeof fetch;
    expect(await loadOffers()).toEqual([]);
    expect(mockIap.fetchProducts).not.toHaveBeenCalled();
  });

  it('hides offers when status check fails offline', async () => {
    process.env.EXPO_PUBLIC_ANDROID_BILLING = '1';
    globalThis.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await checkGoogleBillingEnabled()).toBe(false);
    expect(await loadOffers()).toEqual([]);
    expect(mockIap.fetchProducts).not.toHaveBeenCalled();
  });
});

describe('Android offer building and obfuscated account id', () => {
  it('prefers the base plan offer and reads priceAmountMicros from recurring phase', () => {
    const offers = buildAndroidOffers([makeMonthlyProduct(), makeAnnualProduct()]);
    expect(offers).toHaveLength(2);
    expect(offers[0]).toMatchObject({
      id: PRO_ANNUAL,
      period: 'year',
      price: 'S$59.88',
      perMonth: 'S$4.99',
      saving: 50,
      offerToken: 'offer-base-y',
      basePlanId: 'annual',
    });
    expect(offers[1]).toMatchObject({
      id: PRO_MONTHLY,
      period: 'month',
      price: 'S$9.98',
      offerToken: 'offer-base-m',
      basePlanId: 'monthly',
    });
  });

  it('skips unavailable products and offers without offerToken', () => {
    expect(
      buildAndroidOffers([
        makeMonthlyProduct({ productStatusAndroid: 'not-found' }),
        makeAnnualProduct({ subscriptionOffers: [{ id: '', displayPrice: 'S$60', price: 60, type: 'introductory', offerTokenAndroid: null }] }),
      ]),
    ).toEqual([]);
  });

  it('produces a deterministic 64-char obfuscated account id matching the server', async () => {
    const userKey = 'dev_abc123def456789012345678';
    const appId = playObfuscatedAccountId(userKey);
    const serverId = await googleObfuscatedAccountId(userKey);
    expect(appId).toMatch(/^[0-9a-f]{64}$/);
    expect(appId).not.toContain(userKey);
    expect(appId).toBe(serverId);
    expect(playObfuscatedAccountId('other-user')).not.toBe(appId);
  });
});

describe('Android buy, restore, acknowledge and manage flows', () => {
  beforeEach(async () => {
    process.env.EXPO_PUBLIC_ANDROID_BILLING = '1';
    await setCloudUserKey('dev_test_user_key');
    mockIap.fetchProducts.mockResolvedValue([makeMonthlyProduct(), makeAnnualProduct()]);
  });

  it('passes offerToken and obfuscatedAccountId and acknowledges only after server confirms', async () => {
    const purchase = makePurchase({ productId: PRO_MONTHLY, purchaseToken: 'tok-ok' });
    mockIap.requestPurchase.mockResolvedValue([purchase]);
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/billing/google/status')) return jsonResponse({ enabled: true });
      if (url.endsWith('/billing/google')) return jsonResponse({ pro: true, expiresAt: Date.now() + 86_400_000 });
      return jsonResponse({}, 404);
    }) as unknown as typeof fetch;

    await loadOffers();
    expect(await buyPro(PRO_MONTHLY, 'session-tok')).toBe('bought');

    expect(mockIap.requestPurchase).toHaveBeenCalledWith({
      request: {
        google: {
          skus: [PRO_MONTHLY],
          subscriptionOffers: [{ sku: PRO_MONTHLY, offerToken: 'offer-base-m' }],
          obfuscatedAccountId: playObfuscatedAccountId('dev_test_user_key'),
        },
      },
      type: 'subs',
    });
    expect(mockIap.finishTransaction).toHaveBeenCalledWith({ purchase, isConsumable: false });
  });

  it('passes replacement params when switching between monthly and annual', async () => {
    mockIap.getAvailablePurchases.mockResolvedValue([
      makePurchase({ productId: PRO_MONTHLY, purchaseToken: 'old-monthly-tok', isAcknowledgedAndroid: true }),
    ]);
    mockIap.requestPurchase.mockResolvedValue([
      makePurchase({ productId: PRO_ANNUAL, purchaseToken: 'new-annual-tok' }),
    ]);
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/billing/google/status')) return jsonResponse({ enabled: true });
      return jsonResponse({ pro: true, expiresAt: Date.now() + 86_400_000 });
    }) as unknown as typeof fetch;

    await loadOffers();
    expect(await buyPro(PRO_ANNUAL, 'session-tok')).toBe('bought');
    expect(mockIap.requestPurchase).toHaveBeenCalledWith({
      request: {
        google: {
          skus: [PRO_ANNUAL],
          subscriptionOffers: [{ sku: PRO_ANNUAL, offerToken: 'offer-base-y' }],
          obfuscatedAccountId: playObfuscatedAccountId('dev_test_user_key'),
          purchaseToken: 'old-monthly-tok',
          subscriptionProductReplacementParams: {
            oldProductId: PRO_MONTHLY,
            replacementMode: 'with-time-proration',
          },
        },
      },
      type: 'subs',
    });
  });

  it('does not unlock or acknowledge pending cash/slow payments', async () => {
    mockIap.requestPurchase.mockResolvedValue([makePurchase({ purchaseState: 'pending', purchaseToken: 'tok-pending' })]);
    const result = await buyPro(PRO_MONTHLY, 'session-tok');
    expect(result).toBe('pending');
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(mockIap.finishTransaction).not.toHaveBeenCalled();
  });

  it('does not unlock or acknowledge suspended subscriptions', async () => {
    mockIap.requestPurchase.mockResolvedValue([makePurchase({ isSuspendedAndroid: true, purchaseToken: 'tok-suspended' })]);
    expect(await buyPro(PRO_MONTHLY, 'session-tok')).toBe('failed');
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(mockIap.finishTransaction).not.toHaveBeenCalled();
  });

  it('leaves purchase unacknowledged when server is offline or refuses', async () => {
    mockIap.requestPurchase.mockResolvedValue([makePurchase({ purchaseToken: 'tok-offline' })]);
    globalThis.fetch = jest.fn(async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    expect(await buyPro(PRO_MONTHLY, 'session-tok')).toBe('pending');
    expect(mockIap.finishTransaction).not.toHaveBeenCalled();

    globalThis.fetch = jest.fn(async () => jsonResponse({ pro: false, expiresAt: 0 })) as unknown as typeof fetch;
    expect(await buyPro(PRO_MONTHLY, 'session-tok')).toBe('failed');
    expect(mockIap.finishTransaction).not.toHaveBeenCalled();

    globalThis.fetch = jest.fn(async () => jsonResponse({ pro: false, expiresAt: 0, pending: true })) as unknown as typeof fetch;
    expect(await buyPro(PRO_MONTHLY, 'session-tok')).toBe('pending');
    expect(mockIap.finishTransaction).not.toHaveBeenCalled();
  });

  it('handles already-owned by syncing, user-cancelled, and offline errors', async () => {
    mockIap.requestPurchase.mockRejectedValueOnce({ code: 'already-owned' });
    mockIap.getAvailablePurchases.mockResolvedValue([makePurchase({ purchaseToken: 'owned-tok' })]);
    globalThis.fetch = jest.fn(async () => jsonResponse({ pro: true, expiresAt: Date.now() + 86_400_000 })) as unknown as typeof fetch;
    expect(await buyPro(PRO_MONTHLY, 'session-tok')).toBe('bought');
    expect(mockIap.finishTransaction).toHaveBeenCalledTimes(1);

    mockIap.requestPurchase.mockRejectedValueOnce({ code: 'user-cancelled' });
    expect(await buyPro(PRO_MONTHLY, 'session-tok')).toBe('cancelled');

    mockIap.requestPurchase.mockRejectedValueOnce({ code: 'network-error' });
    expect(await buyPro(PRO_MONTHLY, 'session-tok')).toBe('failed');
  });

  it('syncPro skips pending/suspended/acknowledged and preserves passive empty result', async () => {
    mockIap.getAvailablePurchases.mockResolvedValue([]);
    expect(await syncPro('session-tok', false)).toBeNull();
    expect(await syncPro('session-tok', true)).toEqual({ pro: false, expiresAt: 0 });

    const acked = makePurchase({ purchaseToken: 'tok-acked', isAcknowledgedAndroid: true });
    const unacked = makePurchase({ purchaseToken: 'tok-unacked', isAcknowledgedAndroid: false });
    const pending = makePurchase({ purchaseToken: 'tok-p', purchaseState: 'pending' });
    mockIap.getAvailablePurchases.mockResolvedValue([acked, unacked, pending]);
    const sentBodies: unknown[] = [];
    globalThis.fetch = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      sentBodies.push(JSON.parse(String(init?.body)));
      return jsonResponse({ pro: true, expiresAt: Date.now() + 86_400_000 });
    }) as unknown as typeof fetch;

    expect(await syncPro('session-tok', true)).toMatchObject({ pro: true });
    expect(sentBodies).toEqual([{ tokens: ['tok-acked', 'tok-unacked'] }]);
    expect(mockIap.finishTransaction).toHaveBeenCalledTimes(1);
    expect(mockIap.finishTransaction).toHaveBeenCalledWith({ purchase: unacked, isConsumable: false });
  });

  it('opens Google Play subscription management deep link', async () => {
    await manageSubscription(PRO_ANNUAL);
    expect(mockIap.deepLinkToSubscriptions).toHaveBeenCalledWith({
      packageNameAndroid: APP_PACKAGE_NAME,
      skuAndroid: PRO_ANNUAL,
    });
    expect(subscriptionsManageUrl(PRO_ANNUAL)).toBe(
      'https://play.google.com/store/account/subscriptions?package=com.emmannyyy.caloriekaki&sku=caloriekaki.pro.annual',
    );
  });

  it('retries /billing/google after HTTP 401 session refresh', async () => {
    await setCloudSessionToken('stale-tok');
    await setCloudUserKey('u1');
    const calls: Array<{ url: string; auth?: string; body?: string }> = [];
    const fetchMock = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      calls.push({ url, auth, body: init?.body ? String(init.body) : undefined });
      if (url.endsWith('/billing/google') && auth === 'Bearer stale-tok') {
        return jsonResponse({ error: 'unauthorized' }, 401);
      }
      if (url.endsWith('/auth/device-session')) {
        return jsonResponse({ token: 'fresh-tok', userKey: 'u1', tier: 'byok_free' });
      }
      return jsonResponse({ pro: true, expiresAt: 999999 });
    }) as unknown as typeof fetch;

    expect(await claimOnServer(['play-tok'], 'stale-tok', fetchMock, { platform: 'android' })).toEqual({
      pro: true,
      expiresAt: 999999,
    });
    expect(calls[0].url).toMatch(/\/billing\/google$/);
    expect(calls[0].body).toBe(JSON.stringify({ tokens: ['play-tok'] }));
    expect(calls[2].auth).toBe('Bearer fresh-tok');
    expect(await getCloudSessionToken()).toBe('fresh-tok');
  });
});

describe('Platform wording and build config switch', () => {
  it('uses Google Play wording on Android and keeps Apple wording on iOS', () => {
    mockPlatform.OS = 'android';
    for (const text of [
      subscriptionPendingCopy(),
      restoreNotFoundCopy(),
      billingTermsCopy({ price: 'S$9.98', period: 'month' }),
      storeTermsUrl(),
      subscriptionsManageUrl(),
    ]) {
      expect(text).not.toMatch(/Apple|App Store|stdeula/i);
    }
    expect(billingTermsCopy({ price: 'S$9.98', period: 'month' })).toMatch(/Google Play/);

    mockPlatform.OS = 'ios';
    expect(subscriptionPendingCopy()).toMatch(/Apple/);
    expect(restoreNotFoundCopy()).toMatch(/Apple Account/);
    expect(billingTermsCopy({ price: 'S$9.98', period: 'month' })).toMatch(/Apple Account/);
    expect(storeTermsUrl()).toMatch(/apple\.com/);
    expect(subscriptionsManageUrl()).toMatch(/apps\.apple\.com/);
  });

  it('toggles expo-iap autolinking and BILLING permission behind EXPO_PUBLIC_ANDROID_BILLING', async () => {
    const loadRnConfig = () => {
      jest.resetModules();
      return require('../react-native.config.js') as { dependencies: Record<string, { platforms?: { android?: null } }> };
    };

    delete process.env.EXPO_PUBLIC_ANDROID_BILLING;
    expect(loadRnConfig().dependencies['expo-iap']).toEqual({ platforms: { android: null } });

    process.env.EXPO_PUBLIC_ANDROID_BILLING = '1';
    expect(loadRnConfig().dependencies['expo-iap']).toBeUndefined();

    // Verify Expo config plugin manifest + settings.gradle mods in both modes.
    const withOtterlyAndroid = require('../plugins/withOtterlyAndroid.js');
    const makeConfig = (hasBillingPerm: boolean, settingsText: string) => {
      const config = {
        name: 'Otterly Fit',
        slug: 'caloriekaki',
        mods: {
          android: {
            manifest: async (c: any) => c,
            settingsGradle: async (c: any) => c,
          },
        },
        _manifest: {
          manifest: {
            application: [{ $: { 'android:name': '.MainApplication' }, activity: [{ $: { 'android:name': '.MainActivity' } }] }],
            'uses-permission': [
              { $: { 'android:name': 'android.permission.INTERNET' } },
              { $: { 'android:name': 'android.permission.ACCESS_BACKGROUND_LOCATION' } },
              ...(hasBillingPerm ? [{ $: { 'android:name': 'com.android.vending.BILLING' } }] : []),
            ],
          },
        },
        _settings: { contents: settingsText },
      };
      return config;
    };

    const runMods = async (billingEnv: string | undefined, settingsText: string) => {
      if (billingEnv === undefined) delete process.env.EXPO_PUBLIC_ANDROID_BILLING;
      else process.env.EXPO_PUBLIC_ANDROID_BILLING = billingEnv;
      const base = makeConfig(true, settingsText);
      const out = withOtterlyAndroid(base);
      const manifestMod = await out.mods.android.manifest({ modResults: base._manifest });
      const settingsMod = await out.mods.android.settingsGradle({ modResults: base._settings });
      const perms = manifestMod.modResults.manifest['uses-permission'].map((p: any) => p.$['android:name']);
      return { perms, settings: settingsMod.modResults.contents };
    };

    const off = await runMods(undefined, 'expoAutolinking.useExpoModules()\n');
    expect(off.perms).not.toContain('com.android.vending.BILLING');
    expect(off.perms).not.toContain('android.permission.ACCESS_BACKGROUND_LOCATION');
    expect(off.settings).toContain("expoAutolinking.exclude = (expoAutolinking.exclude ?: []) + ['expo-iap']");

    const on = await runMods('1', off.settings);
    expect(on.perms).toContain('com.android.vending.BILLING');
    expect(on.perms).not.toContain('android.permission.ACCESS_BACKGROUND_LOCATION');
    expect(on.settings).not.toContain('expo-iap');
  });
});
