'use node';

import { v } from 'convex/values';
import { readProPurchase, verifyAppleJws } from '../src/server/appleJws';
import { internal } from './_generated/api';
import { internalAction } from './_generated/server';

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
        error: 'This subscription has moved to 3 new phones in the last 30 days. Use it on one of those, or try again later.',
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
