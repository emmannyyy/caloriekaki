'use node';

import { v } from 'convex/values';
import { readProPurchase, verifyAppleJws } from '../src/server/appleJws';
import {
  fetchGoogleSubscription,
  isGooglePlayConfigured,
  isGooglePlayRtdnConfigured,
  readGoogleRtdnMessage,
  verifyGoogleOidcJwt,
} from '../src/server/googlePlay';
import { internal } from './_generated/api';
import { internalAction } from './_generated/server';

/** A slow payment that never came. Its linked plan is still being paid for, so it must not be replaced. */
const NEVER_PAID = 'SUBSCRIPTION_STATE_PENDING_PURCHASE_CANCELED';

const TOO_MANY_PHONES_ERROR =
  'This subscription has moved to 3 new phones in the last 30 days. Use it on one of those, or try again later.';

/** Purchases sent by the app after buying, restoring or opening. */
export const claim = internalAction({
  args: { userKey: v.string(), transactions: v.array(v.string()) },
  handler: async (ctx, { userKey, transactions }): Promise<{ pro: boolean; expiresAt: number; reason?: string; error?: string }> => {
    let best = 0;
    let blocked = false;
    for (const jws of transactions.slice(0, 10)) {
      try {
        const purchase = readProPurchase(verifyAppleJws(jws));
        if (!purchase) continue;
        const saved = await ctx.runMutation(internal.core.applyPurchase, { ...purchase, userKey });
        best = Math.max(best, saved.activeUntil);
        if (saved.reason) blocked = true;
      } catch (error) {
        console.error('Purchase rejected', error instanceof Error ? error.message : 'unknown');
      }
    }
    if (best === 0 && blocked) {
      return {
        pro: false,
        expiresAt: 0,
        reason: 'too_many_phones',
        error: TOO_MANY_PHONES_ERROR,
      };
    }
    return { pro: best > Date.now(), expiresAt: best };
  },
});

/** Renewals, refunds and expiries sent by Apple. Forged calls fail the signature check. */
export const notify = internalAction({
  args: { signedPayload: v.string() },
  handler: async (ctx, { signedPayload }): Promise<boolean> => {
    try {
      const { data } = verifyAppleJws(signedPayload) as { data?: { signedTransactionInfo?: string; signedRenewalInfo?: string } };
      if (!data?.signedTransactionInfo) return true;
      const purchase = readProPurchase(verifyAppleJws(data.signedTransactionInfo));
      if (!purchase) return true;
      let graceEndsAt: number | undefined;
      if (data.signedRenewalInfo) {
        // Apple keeps access on during a billing problem until this date.
        const { gracePeriodExpiresDate } = verifyAppleJws(data.signedRenewalInfo);
        if (typeof gracePeriodExpiresDate === 'number') graceEndsAt = gracePeriodExpiresDate;
      }
      await ctx.runMutation(internal.core.applyPurchase, { ...purchase, ...(graceEndsAt ? { graceEndsAt } : {}) });
      return true;
    } catch (error) {
      console.error('Apple notification rejected', error instanceof Error ? error.message : 'unknown');
      return false;
    }
  },
});

/** Google Play tokens sent by the Android app; verified straight with Google. */
export const claimGoogle = internalAction({
  args: { userKey: v.string(), tokens: v.array(v.string()) },
  handler: async (
    ctx,
    { userKey, tokens },
  ): Promise<{
    pro: boolean;
    expiresAt: number;
    pending?: boolean;
    reason?: string;
    error?: string;
    serverError?: boolean;
  }> => {
    if (!isGooglePlayConfigured(process.env)) {
      return {
        pro: false,
        expiresAt: 0,
        reason: 'not_configured',
        error: 'Google Play billing is not configured on this server.',
      };
    }
    let best = 0;
    let blocked = false;
    let sawPending = false;
    let sawTransientError = false;
    let sawValidResult = false;
    for (const purchaseToken of tokens.slice(0, 10)) {
      const result = await fetchGoogleSubscription(purchaseToken, process.env);
      if (result.status === 'transient_error') {
        sawTransientError = true;
        console.error('Google purchase check failed', result.detail);
        continue;
      }
      if (result.status !== 'ok') continue;
      sawValidResult = true;
      if (result.state === NEVER_PAID) continue;
      if (result.pending) {
        sawPending = true;
        // Pending cash or slow payments must not unlock Pro.
        continue;
      }
      const saved = await ctx.runMutation(internal.core.applyPurchase, { ...result.record, userKey });
      best = Math.max(best, saved.activeUntil);
      if (saved.reason) blocked = true;
    }
    if (best === 0 && blocked) {
      return {
        pro: false,
        expiresAt: 0,
        reason: 'too_many_phones',
        error: TOO_MANY_PHONES_ERROR,
      };
    }
    if (!sawValidResult && sawTransientError) {
      return {
        pro: false,
        expiresAt: 0,
        serverError: true,
        error: 'Could not verify with Google Play right now. Please try again shortly.',
      };
    }
    return { pro: best > Date.now(), expiresAt: best, ...(best === 0 && sawPending ? { pending: true } : {}) };
  },
});

/** Pub/Sub push notifications from Google Play: verify OIDC token, then re-read from Google. */
export const notifyGoogle = internalAction({
  args: { authHeader: v.string(), bodyJson: v.string() },
  handler: async (
    ctx,
    { authHeader, bodyJson },
  ): Promise<{ status: number; ok: boolean; reason?: string; error?: string }> => {
    if (!isGooglePlayRtdnConfigured(process.env)) {
      return {
        status: 503,
        ok: false,
        reason: 'not_configured',
        error: 'Google Play notifications are not configured on this server.',
      };
    }
    const bearer = /^Bearer\s+(\S+)$/i.exec(authHeader.trim())?.[1];
    if (!bearer) return { status: 401, ok: false, error: 'Unauthorized' };
    try {
      await verifyGoogleOidcJwt(bearer, {
        audience: process.env.GOOGLE_PLAY_RTDN_AUDIENCE!.trim(),
        serviceAccountEmail: process.env.GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT_EMAIL!.trim(),
      });
    } catch (error) {
      console.error('Google RTDN OIDC rejected', error instanceof Error ? error.message : 'unknown');
      return { status: 401, ok: false, error: 'Unauthorized' };
    }

    let body: unknown;
    try {
      body = JSON.parse(bodyJson);
    } catch {
      return { status: 400, ok: false, error: 'Invalid JSON body' };
    }
    const parsed = readGoogleRtdnMessage(body);
    if (parsed.kind === 'invalid') return { status: 400, ok: false, error: parsed.error };
    if (parsed.kind === 'wrong_package') return { status: 400, ok: false, error: 'Wrong package' };
    if (parsed.kind !== 'subscription') return { status: 200, ok: true };

    const result = await fetchGoogleSubscription(parsed.purchaseToken, process.env);
    if (result.status === 'transient_error') {
      console.error('Google RTDN re-read failed', result.detail);
      return { status: 500, ok: false, error: 'Could not reach Google Play' };
    }
    if (result.status !== 'ok' || result.pending || result.state === NEVER_PAID) return { status: 200, ok: true };
    await ctx.runMutation(internal.core.applyPurchase, { ...result.record });
    return { status: 200, ok: true };
  },
});
