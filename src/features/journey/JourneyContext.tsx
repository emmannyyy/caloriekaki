import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Keyboard, Linking } from 'react-native';
import type { KakiAccessory, KakiBackground, KakiOutfit, KakiPet } from '../../components/kaki';
import { useApp } from '../../context/AppContext';
import { playClamEarn, playStreakEvolve, playTap } from '../../services/feedback';
import { askReminderPermission, getReminderPermission, syncJourneyReminders } from '../../services/notifications';
import { fetchReferralStatus, redeemInviteCode } from '../../services/referrals';
import type { ClamLedgerEntry, ReferralCache } from '../../types';
import { BADGE_DEFS, computeBadges } from './badges';
import { computeClams, STREAK_CLAM_REWARDS } from './clams';
import { CelebrationScreen } from './components/CelebrationScreen';
import { ClamToast } from './components/ClamToast';
import { JourneySheet } from './components/JourneySheet';
import { describeCelebration, type Celebration } from './engine';
import { useCelebrationsHeld, useHoldCelebrations } from './hold';
import { JourneyContext, type JourneyContextValue, type JourneyTab, type RecapCardFormat } from './look';
import { eveningMinutes, followsMealReminders, planReminders } from './reminders';
import { findShopItem, ownedItemIdsFromLedger, type ShopSlot } from './shop';
import { firstState, newAchievements, wornLook, type JourneyState } from './state';
import { computeWeeklyVibe } from './weeklyVibe';

/** Long enough for a closing sheet to slide away and for the log's own chime. */
const SETTLE_MS = 900;

export function JourneyProvider({ children }: { children: ReactNode }) {
  const {
    repo,
    isLoading,
    hasOnboarded,
    onboardingModalOpen,
    journey,
    activeDateKeys,
    allMeals,
    allHabitLogs,
    allHabits,
    recentWorkouts,
    todayDateKey,
    dataVersion,
    goals,
  } = useApp();
  const [state, setState] = useState<JourneyState | null>(null);
  const stateRef = useRef<JourneyState | null>(null);
  const [ledger, setLedger] = useState<ClamLedgerEntry[]>([]);
  const [referralStatus, setReferralStatus] = useState<ReferralCache | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<JourneyTab>('journey');
  const [recapFormat, setRecapFormat] = useState<RecapCardFormat>('4:5');
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const [clamToast, setClamToast] = useState<{ key: number; amount: number; reason?: string } | null>(null);
  const toastSeq = useRef(0);
  const prevEarned = useRef<number | null>(null);
  const [permission, setPermission] = useState({ granted: false, canAsk: false });
  const [inFront, setInFront] = useState(AppState.currentState === 'active');
  const held = useCelebrationsHeld();
  useHoldCelebrations(sheetOpen);

  const update = useCallback(
    (change: Partial<JourneyState>) => {
      if (!stateRef.current) return;
      const next = { ...stateRef.current, ...change };
      stateRef.current = next;
      setState(next);
      void repo.saveJourneyState(next).catch(() => undefined);
    },
    [repo],
  );

  // Compute badges, weekly vibe, clams & owned items purely from history + spend ledger.
  const badges = useMemo(
    () =>
      computeBadges({
        meals: allMeals,
        workouts: recentWorkouts,
        habitLogs: allHabitLogs,
        habits: allHabits,
        goals,
        journey: journey ?? { best: 0 },
        todayDateKey,
      }),
    [allHabitLogs, allHabits, allMeals, goals, journey, recentWorkouts, todayDateKey],
  );

  const weeklyVibe = useMemo(
    () =>
      computeWeeklyVibe({
        meals: allMeals,
        workouts: recentWorkouts,
        activeDateKeys,
        goals,
        todayDateKey,
      }),
    [activeDateKeys, allMeals, goals, recentWorkouts, todayDateKey],
  );

  const ownedItemIds = useMemo(() => ownedItemIdsFromLedger(ledger), [ledger]);

  const clams = useMemo(
    () =>
      computeClams({
        meals: allMeals,
        workouts: recentWorkouts,
        habitLogs: allHabitLogs,
        habits: allHabits,
        goals,
        journey: journey ?? { best: 0 },
        badges,
        ledger,
        referralBonusClams: referralStatus?.bonusClamsEarned ?? 0,
        todayDateKey,
      }),
    [allHabitLogs, allHabits, allMeals, badges, goals, journey, ledger, recentWorkouts, referralStatus?.bonusClamsEarned, todayDateKey],
  );

  // Loaded once the logs are in, and again after everything was deleted.
  const journeyRef = useRef(journey);
  journeyRef.current = journey;
  const badgeIdsRef = useRef(badges.earnedIds);
  badgeIdsRef.current = badges.earnedIds;
  const ready = !isLoading && journey !== null;
  useEffect(() => {
    if (!ready) return;
    let active = true;
    stateRef.current = null;
    prevEarned.current = null;
    setState(null);
    setCelebration(null);
    setClamToast(null);
    void (async () => {
      const [saved, savedLedger, savedReferral] = await Promise.all([
        repo.getJourneyState(),
        repo.listClamLedger(),
        repo.getReferralCache(),
      ]);
      if (!active || !journeyRef.current) return;
      let next = saved ?? firstState(journeyRef.current, badgeIdsRef.current);
      // Pre-existing installs before badges existed mark current earned badges as seen once.
      if (saved && !saved.badgesSeeded) {
        const merged = [...new Set([...saved.celebrated, ...badgeIdsRef.current])];
        next = { ...saved, celebrated: merged, badgesSeeded: true };
        await repo.saveJourneyState(next);
      }
      stateRef.current = next;
      setState(next);
      setLedger(savedLedger);
      setReferralStatus(savedReferral);
      if (!saved) await repo.saveJourneyState(next);
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [ready, repo, dataVersion]);

  // Trigger subtle "+X clams" feedback pill when earned clams increase after hydration.
  useEffect(() => {
    if (!state || !hasOnboarded) return;
    if (prevEarned.current === null) {
      prevEarned.current = clams.earned;
      return;
    }
    const delta = clams.earned - prevEarned.current;
    prevEarned.current = clams.earned;
    if (delta > 0 && !celebration) {
      toastSeq.current += 1;
      setClamToast({ key: toastSeq.current, amount: delta, reason: delta >= 8 ? 'Big win!' : 'Nice log!' });
      playClamEarn();
    }
  }, [celebration, clams.earned, hasOnboarded, state]);

  const checkPermission = useCallback(async () => {
    const next = await getReminderPermission();
    setPermission((before) => (before.granted === next.granted && before.canAsk === next.canAsk ? before : next));
  }, []);
  useEffect(() => {
    void checkPermission();
    const sub = AppState.addEventListener('change', (next) => {
      setInFront(next === 'active');
      if (next === 'active') void checkPermission();
    });
    return () => sub.remove();
  }, [checkPermission]);

  /* ------------------------------ referrals ------------------------------- */

  const refreshReferrals = useCallback(
    async (ensureSession = false): Promise<ReferralCache | null> => {
      const fresh = await fetchReferralStatus({ ensureSession });
      if (fresh) {
        setReferralStatus(fresh);
        void repo.saveReferralCache(fresh).catch(() => undefined);
      }
      return fresh;
    },
    [repo],
  );

  const applyInviteCode = useCallback(
    async (rawCode: string): Promise<{ ok: true } | { ok: false; message: string }> => {
      const res = await redeemInviteCode(rawCode);
      if (!res.ok) return { ok: false, message: res.message };
      const fresh = await refreshReferrals(true);
      if (!fresh) {
        const nextCache: ReferralCache = {
          code: referralStatus?.code ?? '',
          qualifiedCount: referralStatus?.qualifiedCount ?? 0,
          pendingCount: referralStatus?.pendingCount ?? 0,
          bonusClamsEarned: referralStatus?.bonusClamsEarned ?? 0,
          inviteOutfitUnlocked: referralStatus?.inviteOutfitUnlocked ?? false,
          redeemed: res.redeemed,
          updatedAt: Date.now(),
        };
        setReferralStatus(nextCache);
        void repo.saveReferralCache(nextCache).catch(() => undefined);
      }
      return { ok: true };
    },
    [referralStatus, refreshReferrals, repo],
  );

  /* ------------------------------ celebrations ------------------------------ */

  const waiting = useMemo(
    () => (state && journey ? newAchievements(state, journey, badges.earnedIds) : []),
    [badges.earnedIds, state, journey],
  );
  const canShow =
    waiting.length > 0 && !celebration && !held && !sheetOpen && inFront && hasOnboarded && !onboardingModalOpen;
  useEffect(() => {
    if (!canShow) return;
    const timer = setTimeout(() => {
      if (!journey || !stateRef.current) return;
      // Marked before it shows, so closing the app halfway never brings it back.
      update({ celebrated: [...stateRef.current.celebrated, ...waiting] });
      Keyboard.dismiss();
      setCelebration(describeCelebration(waiting, journey, BADGE_DEFS, STREAK_CLAM_REWARDS));
      playStreakEvolve();
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [canShow, journey, update, waiting]);

  /* -------------------------------- reminders ------------------------------- */

  const wantsReminders = state !== null && (state.reminders ?? followsMealReminders(goals.reminders));
  const minutes = eveningMinutes(goals.reminders);
  useEffect(() => {
    if (!state || !journey) return;
    void syncJourneyReminders(
      wantsReminders && permission.granted
        ? planReminders({ journey, dateKeys: activeDateKeys, now: new Date(), minutes })
        : [],
    );
    // The rest of the state (outfit, celebrations) doesn't change the plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state === null, journey, activeDateKeys, wantsReminders, permission.granted, minutes]);

  const setReminders = useCallback(
    async (on: boolean) => {
      update({ reminders: on, askedReminders: true });
      if (!on) return;
      const granted = (await getReminderPermission()).granted || (await askReminderPermission());
      await checkPermission();
      if (!granted) {
        Alert.alert('Notifications are off', 'Allow them for Otterly Fit in your phone’s settings to get the evening check-in.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => void Linking.openSettings() },
        ]);
      }
    },
    [checkPermission, update],
  );

  const closeCelebration = useCallback(() => {
    const shown = celebration;
    setCelebration(null);
    const current = stateRef.current;
    if (!shown?.milestone || !current || current.askedReminders || current.reminders === false) return;
    if (permission.granted || !permission.canAsk) return;
    update({ askedReminders: true });
    Alert.alert('Want an evening check-in?', 'Kaki can remind you around 8:30pm, only on days with nothing logged.', [
      { text: 'No thanks', style: 'cancel', onPress: () => update({ reminders: false }) },
      { text: 'Yes please', onPress: () => void setReminders(true) },
    ]);
  }, [celebration, permission, setReminders, update]);

  /* --------------------------------- actions -------------------------------- */

  const wear = useCallback((outfit: KakiOutfit | 'none') => update({ outfit }), [update]);

  const equip = useCallback(
    (slot: ShopSlot, key: string | 'none') => {
      if (slot === 'outfit') update({ outfit: key as KakiOutfit | 'none' });
      else if (slot === 'accessory') update({ accessory: key as KakiAccessory | 'none' });
      else if (slot === 'pet') update({ pet: key as KakiPet | 'none' });
      else update({ background: key as KakiBackground | 'none' });
    },
    [update],
  );

  const buyItem = useCallback(
    async (itemId: string): Promise<boolean> => {
      const item = findShopItem(itemId);
      if (!item || item.source !== 'shop') return false;
      if (ownedItemIds.has(item.id)) return true;
      if (clams.balance < item.price) return false;
      const entry: ClamLedgerEntry = {
        id: `spend-${Date.now()}-${item.id}`,
        kind: 'spend',
        itemId: item.id,
        amount: item.price,
        createdAt: new Date().toISOString(),
      };
      await repo.recordClamSpend(entry);
      setLedger((prev) => (prev.some((row) => row.id === entry.id) ? prev : [...prev, entry]));
      return true;
    },
    [clams.balance, ownedItemIds, repo],
  );

  const openJourney = useCallback((tab?: JourneyTab, options?: { recapFormat?: RecapCardFormat }) => {
    playTap();
    const nextTab = typeof tab === 'string' ? tab : 'journey';
    setSheetTab(nextTab);
    if (options?.recapFormat) setRecapFormat(options.recapFormat);
    else if (nextTab === 'recap') setRecapFormat('4:5');
    setSheetOpen(true);
  }, []);

  const closeJourney = useCallback(() => setSheetOpen(false), []);

  const stage = journey?.stage ?? 'pup';
  const equipped = wornLook(state, journey, ownedItemIds, referralStatus?.inviteOutfitUnlocked ?? false);
  const celebrating = celebration !== null || waiting.length > 0;
  const remindersOn = wantsReminders && permission.granted;

  const value = useMemo<JourneyContextValue>(
    () => ({
      look: { stage, ...equipped, vibe: weeklyVibe.vibe },
      wear,
      equip,
      buyItem,
      clams,
      badges,
      weeklyVibe,
      ownedItemIds,
      referralStatus,
      refreshReferrals,
      applyInviteCode,
      sheetOpen,
      openJourney,
      closeJourney,
      remindersOn,
      setReminders,
      celebrating,
    }),
    [
      stage,
      equipped,
      weeklyVibe,
      wear,
      equip,
      buyItem,
      clams,
      badges,
      ownedItemIds,
      referralStatus,
      refreshReferrals,
      applyInviteCode,
      sheetOpen,
      openJourney,
      closeJourney,
      remindersOn,
      setReminders,
      celebrating,
    ],
  );

  return (
    <JourneyContext.Provider value={value}>
      {children}
      {journey ? (
        <JourneySheet
          visible={sheetOpen}
          journey={journey}
          initialTab={sheetTab}
          initialRecapFormat={recapFormat}
          onClose={closeJourney}
        />
      ) : null}
      {clamToast && !celebration && !held ? (
        <ClamToast
          key={clamToast.key}
          amount={clamToast.amount}
          reason={clamToast.reason}
          onDone={() => setClamToast(null)}
        />
      ) : null}
      {celebration ? (
        <CelebrationScreen
          celebration={celebration}
          onWear={(picked) => {
            wear(picked);
            closeCelebration();
          }}
          onClose={closeCelebration}
        />
      ) : null}
    </JourneyContext.Provider>
  );
}
