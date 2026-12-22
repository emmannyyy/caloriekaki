'use node';

import { v } from 'convex/values';
import { readProPurchase, verifyAppleJws } from '../src/server/appleJws';
import { internal } from './_generated/api';
import { internalAction } from './_generated/server';

/** Purchases sent by the app after buying, restoring or opening. */
export const claim = internalAction({
  args: { userKey: v.string(), transactions: v.array(v.string()) },
  handler: async (ctx, { userKey, transactions }): Promise<{ pro: boolean; expiresAt: number }> => {
    let best = 0;
    for (const jws of transactions.slice(0, 10)) {
      try {
        const purchase = readProPurchase(verifyAppleJws(jws));
        if (!purchase) continue;
        const saved = await ctx.runMutation(internal.core.applyPurchase, { ...purchase, userKey });
        best = Math.max(best, saved.activeUntil);
      } catch (error) {
        console.error('Purchase rejected', error instanceof Error ? error.message : 'unknown');
      }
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
      if (data.signedRenewalInfo) {
        // Apple keeps access on during a billing problem until this date.
        const { gracePeriodExpiresDate } = verifyAppleJws(data.signedRenewalInfo);
        if (typeof gracePeriodExpiresDate === 'number') purchase.expiresAt = Math.max(purchase.expiresAt, gracePeriodExpiresDate);
      }
      await ctx.runMutation(internal.core.applyPurchase, purchase);
      return true;
    } catch (error) {
      console.error('Apple notification rejected', error instanceof Error ? error.message : 'unknown');
      return false;
    }
  },
});
