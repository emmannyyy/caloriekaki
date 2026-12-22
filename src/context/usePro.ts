import { useCallback, useEffect, useMemo, useState } from 'react';
import { buyPro, loadOffers, syncPro, type BuyResult, type ProOffer } from '../services/purchases';

export interface ProState {
  /** Plans on sale right now. Empty hides every upgrade button. */
  offers: ProOffer[];
  buy: (id: string) => Promise<BuyResult>;
  /** True when a paid plan was found. */
  restore: () => Promise<boolean>;
}

export function usePro(deps: {
  ready: boolean;
  /** Starts a session when there isn't one yet. */
  getToken: () => Promise<string>;
  /** The session this phone already has, or an empty string. */
  currentToken: string;
  /** Told whenever the server confirms whether this person is on a paid plan. */
  onPro: (active: boolean) => Promise<void>;
}): ProState {
  const { ready, getToken, currentToken, onPro } = deps;
  const [offers, setOffers] = useState<ProOffer[]>([]);

  useEffect(() => {
    if (ready) void loadOffers().then(setOffers);
  }, [ready]);

  // Picks up renewals, and purchases that finished while the app was closed.
  useEffect(() => {
    if (!currentToken) return;
    void syncPro(currentToken).then((result) => {
      if (result) void onPro(result.pro);
    });
  }, [currentToken, onPro]);

  const buy = useCallback(
    async (id: string): Promise<BuyResult> => {
      const token = await getToken();
      // Never take money without a session to attach it to.
      if (!token) return 'failed';
      const result = await buyPro(id, token);
      if (result === 'bought') await onPro(true);
      return result;
    },
    [getToken, onPro],
  );

  const restore = useCallback(async () => {
    const token = await getToken();
    const result = token ? await syncPro(token, true) : null;
    if (result?.pro) await onPro(true);
    return result?.pro ?? false;
  }, [getToken, onPro]);

  return useMemo(() => ({ offers, buy, restore }), [offers, buy, restore]);
}
