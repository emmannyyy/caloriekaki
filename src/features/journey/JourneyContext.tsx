import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Keyboard, Linking } from 'react-native';
import type { KakiOutfit } from '../../components/kaki';
import { useApp } from '../../context/AppContext';
import { playStreakEvolve, playTap } from '../../services/feedback';
import { askReminderPermission, getReminderPermission, syncJourneyReminders } from '../../services/notifications';
import { CelebrationScreen } from './components/CelebrationScreen';
import { JourneySheet } from './components/JourneySheet';
import { describeCelebration, type Celebration } from './engine';
import { useCelebrationsHeld } from './hold';
import { JourneyContext, type JourneyContextValue } from './look';
import { eveningMinutes, followsMealReminders, planReminders } from './reminders';
import { firstState, newAchievements, wornOutfit, type JourneyState } from './state';

/** Long enough for a closing sheet to slide away and for the log's own chime. */
const SETTLE_MS = 900;

export function JourneyProvider({ children }: { children: ReactNode }) {
  const { repo, isLoading, hasOnboarded, onboardingModalOpen, journey, activeDateKeys, dataVersion, goals } = useApp();
  const [state, setState] = useState<JourneyState | null>(null);
  const stateRef = useRef<JourneyState | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const [permission, setPermission] = useState({ granted: false, canAsk: false });
  const [inFront, setInFront] = useState(AppState.currentState === 'active');
  const held = useCelebrationsHeld();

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

  // Loaded once the logs are in, and again after everything was deleted.
  const journeyRef = useRef(journey);
  journeyRef.current = journey;
  const ready = !isLoading && journey !== null;
  useEffect(() => {
    if (!ready) return;
    let active = true;
    stateRef.current = null;
    setState(null);
    setCelebration(null);
    void (async () => {
      const saved = await repo.getJourneyState();
      if (!active || !journeyRef.current) return;
      const next = saved ?? firstState(journeyRef.current);
      stateRef.current = next;
      setState(next);
      if (!saved) await repo.saveJourneyState(next);
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, [ready, repo, dataVersion]);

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

  /* ------------------------------ celebrations ------------------------------ */

  const waiting = useMemo(() => (state && journey ? newAchievements(state, journey) : []), [state, journey]);
  const canShow =
    waiting.length > 0 && !celebration && !held && !sheetOpen && inFront && hasOnboarded && !onboardingModalOpen;
  useEffect(() => {
    if (!canShow) return;
    const timer = setTimeout(() => {
      if (!journey || !stateRef.current) return;
      // Marked before it shows, so closing the app halfway never brings it back.
      update({ celebrated: [...stateRef.current.celebrated, ...waiting] });
      Keyboard.dismiss();
      setCelebration(describeCelebration(waiting, journey));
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
  const openJourney = useCallback(() => {
    playTap();
    setSheetOpen(true);
  }, []);

  const closeJourney = useCallback(() => setSheetOpen(false), []);

  const stage = journey?.stage ?? 'pup';
  const outfit = wornOutfit(state, journey);
  const celebrating = celebration !== null || waiting.length > 0;
  const remindersOn = wantsReminders && permission.granted;
  const value = useMemo<JourneyContextValue>(
    () => ({ look: { stage, outfit }, wear, openJourney, closeJourney, remindersOn, setReminders, celebrating }),
    [stage, outfit, wear, openJourney, closeJourney, remindersOn, setReminders, celebrating],
  );

  return (
    <JourneyContext.Provider value={value}>
      {children}
      {journey ? <JourneySheet visible={sheetOpen} journey={journey} onClose={closeJourney} /> : null}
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
