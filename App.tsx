import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Appearance,
  BackHandler,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  OtterMark,
  ChatBubbleIcon,
  DumbbellIcon,
  HomeIcon,
  PlusIcon,
  SettingsIcon,
  XIcon,
} from './src/components/AppIcons';
import { AddExerciseSheet } from './src/components/AddExerciseSheet';
import { LoggedToast } from './src/components/LoggedToast';
import { TabPane } from './src/components/TabPane';
import { JourneyProvider, openModals, useHoldCelebrations, useJourney } from './src/features/journey';
import { AppProvider, useApp } from './src/context/AppContext';
import { ScanQueueProvider, useDiscardedScan, useScanJobs, useScanQueue } from './src/context/ScanQueueContext';
import { resolveCurrentEnergy } from './src/services/energy';
import type { ScanJob } from './src/services/scanQueue';
import { CoachChatScreen } from './src/screens/CoachChatScreen';
import { DayCardScreen } from './src/screens/DayCardScreen';
import { OnboardingModal } from './src/screens/OnboardingModal';
import { PhysiqueScreen } from './src/screens/PhysiqueScreen';
import { ScanScreen } from './src/screens/ScanScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { TodayScreen, formatFriendlyDate, type ScanInitialMode } from './src/screens/TodayScreen';
import { TrainScreen } from './src/screens/TrainScreen';
import { playLogSuccess, playTap } from './src/services/feedback';
import { defaultFoodEntryMode, resolveFoodEntryMode } from './src/services/manualMode';
import { setVaultPrivacyCover } from './src/services/vaultProtection';
import { trainNav } from './src/services/trainNavigation';
import { androidRipple } from './src/theme/platform';
import type { MealLog, WorkoutSession } from './src/types';
import { colors, radii, shadows, spacing } from './src/theme/tokens';

// The app is light only, so keyboards, alerts and maps should be too.
Appearance.setColorScheme('light');

const SCAN_MODES: ScanInitialMode[] = ['snap', 'type', 'barcode', 'search'];

type TabKey = 'today' | 'train' | 'coach' | 'profile';

function TabBar({
  activeTab,
  onSelectTab,
  onPressScan,
  onLongPressScan,
  trackByHand,
}: {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  onPressScan: () => void;
  onLongPressScan: () => void;
  trackByHand: boolean;
}) {
  const insets = useSafeAreaInsets();
  /** Photos waiting on Today for a look or an answer. */
  const toCheck = useScanJobs((jobs) => jobs.filter((job) => job.status === 'ready' || job.status === 'asking').length);
  const bottomOffset = Math.max(insets.bottom, 10);

  const renderTab = (
    key: TabKey,
    label: string,
    icon: (color: string, active: boolean) => React.ReactNode,
  ) => {
    const active = activeTab === key;
    const tint = active ? colors.primaryDark : colors.inkSecondary;
    return (
      <Pressable
        key={key}
        onPress={() => {
          playTap();
          onSelectTab(key);
        }}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={key === 'today' && toCheck > 0 ? `${label}, ${toCheck} to check` : label}
        android_ripple={androidRipple()}
        style={styles.tabItem}
      >
        <View>
          {icon(tint, active)}
          {key === 'today' && toCheck > 0 ? (
            <View style={styles.tabBadge}>
              <Text maxFontSizeMultiplier={1} style={styles.tabBadgeText}>{toCheck}</Text>
            </View>
          ) : null}
        </View>
        <Text maxFontSizeMultiplier={1.15} style={[styles.tabLabel, active && styles.tabLabelActive]}>
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={[styles.tabBarWrap, { paddingBottom: bottomOffset }]} pointerEvents="box-none">
      <View style={[styles.tabBarBase, { height: bottomOffset + 36 }]} />
      <View style={styles.tabBar}>
        {renderTab('today', 'Today', (c, a) => (
          <HomeIcon size={20} color={c} strokeWidth={a ? 2.2 : 1.75} />
        ))}
        {renderTab('train', 'Train', (c, a) => (
          <DumbbellIcon size={20} color={c} strokeWidth={a ? 2.2 : 1.75} />
        ))}

        <View style={styles.scanSlot}>
          <Pressable
            onPress={() => {
              playTap();
              onPressScan();
            }}
            onLongPress={() => {
              playTap();
              onLongPressScan();
            }}
            delayLongPress={350}
            accessibilityRole="button"
            accessibilityLabel={trackByHand ? 'Add food by hand' : 'Scan or log a meal'}
            accessibilityHint="Long press for more options, including exercise"
            style={({ pressed }) => [styles.scanFab, pressed && styles.scanFabPressed]}
          >
            <PlusIcon size={25} color="#FFFFFF" strokeWidth={2.5} />
          </Pressable>
        </View>

        {renderTab('coach', 'Coach', (c, a) => (
          <ChatBubbleIcon size={20} color={c} strokeWidth={a ? 2.2 : 1.75} />
        ))}
        {renderTab('profile', 'Profile', (c, a) => (
          <SettingsIcon size={20} color={c} strokeWidth={a ? 2.2 : 1.75} />
        ))}
      </View>
    </View>
  );
}

function MainShell() {
  const {
    isLoading,
    hasOnboarded,
    onboardingModalOpen,
    openOnboardingModal,
    completeOnboarding,
    loadSampleSgDay,
    todaySummary,
    selectedDateKey,
    setSelectedDateKey,
    todayDateKey,
    goals,
    biometrics,
    adaptiveTdee,
    workoutsToday,
    recentWorkouts,
    totalWorkoutXp,
    strictDay,
    saveWorkout,
    deleteMeal,
    deleteWorkout,
    resetCount,
    trackByHandEnabled,
  } = useApp();
  const energyNow = useMemo(() => resolveCurrentEnergy(biometrics, adaptiveTdee.latestWeightKg), [biometrics, adaptiveTdee.latestWeightKg]);

  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [scanOpen, setScanOpen] = useState(false);
  const [exerciseOpen, setExerciseOpen] = useState(false);
  const [collageOpen, setCollageOpen] = useState(false);
  const [physiqueOpen, setPhysiqueOpen] = useState(false);
  const covered = scanOpen || exerciseOpen || collageOpen || physiqueOpen;
  // Visited tabs stay mounted so a half-logged workout or a chat isn't lost.
  const visitedTabs = useRef(new Set<TabKey>()).current;
  visitedTabs.add(activeTab);
  const tabPane = (key: TabKey, screen: React.ReactNode) =>
    visitedTabs.has(key) ? (
      <TabPane key={key} active={activeTab === key} covered={covered}>{screen}</TabPane>
    ) : null;
  const [scanJob, setScanJob] = useState<ScanJob | null>(null);
  const { undoDiscard, finishDiscard } = useScanQueue();
  const discarded = useDiscardedScan();
  /** Goes up each time Today should show its top. */
  const [todayTop, setTodayTop] = useState(0);
  const [scanMode, setScanMode] = useState<ScanInitialMode>('snap');
  useHoldCelebrations(covered);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    void setVaultPrivacyCover(physiqueOpen);
    return () => {
      if (physiqueOpen) void setVaultPrivacyCover(false);
    };
  }, [physiqueOpen]);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (scanOpen || collageOpen || physiqueOpen || onboardingModalOpen) return false;
      if (activeTab !== 'today') {
        setSelectedDateKey(todayDateKey);
        setActiveTab('today');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [activeTab, collageOpen, onboardingModalOpen, physiqueOpen, scanOpen, setSelectedDateKey, todayDateKey]);
  const { sheetOpen: journeyOpen, openJourney, closeJourney } = useJourney();
  const [justLogged, setJustLogged] = useState<MealLog | null>(null);
  const [justLoggedWorkout, setJustLoggedWorkout] = useState<WorkoutSession | null>(null);
  const showLogged = useCallback((meal: MealLog) => {
    setActiveTab('today');
    finishDiscard();
    setJustLoggedWorkout(null);
    setJustLogged(meal);
    playLogSuccess();
  }, [finishDiscard]);
  const showLoggedWorkout = useCallback((workout: WorkoutSession) => {
    finishDiscard();
    setJustLogged(null);
    setJustLoggedWorkout(workout);
    playLogSuccess();
  }, [finishDiscard]);
  const clearJustLogged = useCallback(() => setJustLogged(null), []);
  const clearJustLoggedWorkout = useCallback(() => setJustLoggedWorkout(null), []);
  const caloriesLeft = Math.round(goals.caloriesKcal - todaySummary.totalCalories);

  const openScan = (mode?: ScanInitialMode) => {
    setScanJob(null);
    setScanMode(resolveFoodEntryMode(mode, trackByHandEnabled));
    setScanOpen(true);
  };
  const openAddMenu = () => {
    const options = trackByHandEnabled
      ? ['Add food by hand', 'Snap a meal', 'Add exercise', 'Cancel']
      : ['Snap a meal', 'Type a meal', 'Add exercise', 'Cancel'];
    const handle = (index: number) => {
      if (index === 0) openScan(trackByHandEnabled ? 'search' : 'snap');
      else if (index === 1) openScan(trackByHandEnabled ? 'snap' : 'type');
      else if (index === 2) setExerciseOpen(true);
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options,
          cancelButtonIndex: 3,
        },
        handle,
      );
    } else {
      Alert.alert('Add to your log', undefined, [
        { text: options[0], onPress: () => handle(0) },
        { text: options[1], onPress: () => handle(1) },
        { text: options[2], onPress: () => handle(2) },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };
  const openExerciseFromScan = () => {
    setScanOpen(false);
    // Let the camera modal finish dismissing before opening the exercise sheet.
    setTimeout(() => setExerciseOpen(true), 600);
  };
  const reviewScan = (job: ScanJob) => {
    setScanJob(job);
    setScanMode('snap');
    setScanOpen(true);
  };

  const handleUrlRef = useRef<(url: string | null | undefined) => Promise<void>>(async () => {});
  handleUrlRef.current = async (rawUrl) => {
    // The old name still opens the app from links saved before the rename.
    const link = /^(?:otterlyfit|caloriekaki):\/\//;
    if (!rawUrl || !link.test(rawUrl)) return;
    const cleaned = rawUrl.replace(link, '');
    const [routePart, queryPart = ''] = cleaned.split('?');
    const route = routePart.replace(/\/+$/, '').toLowerCase();
    const params = new URLSearchParams(queryPart);

    // A web page can open these links, so they may only move between screens.
    if (route !== 'onboarding' && !hasOnboarded) return;
    // Someone editing a meal or recording a run keeps what they're doing. iOS can't show a
    // second page over it, and trying used to leave the + button dead until a restart.
    const ownModals = (covered ? 1 : 0) + (journeyOpen ? 1 : 0);
    if (onboardingModalOpen || openModals() > ownModals) return;
    if (__DEV__ && params.get('demo') === '1' && todaySummary.meals.length === 0) {
      await loadSampleSgDay();
    }
    if (route !== 'journey' && route !== 'shop' && route !== 'badges' && route !== 'recap' && route !== 'invite') closeJourney();
    // Another sheet has to finish closing before iOS will show the next one.
    const present = (open: () => void) => setTimeout(open, 600);
    if (route === 'today' || route === 'train' || route === 'coach' || route === 'profile') {
      setScanOpen(false);
      setExerciseOpen(false);
      setCollageOpen(false);
      setPhysiqueOpen(false);
      setActiveTab(route);
    } else if (route === 'journey' || route === 'shop' || route === 'badges' || route === 'recap' || route === 'invite') {
      const fmt = params.get('format');
      const recapFormat: '4:5' | '9:16' = fmt === '9:16' || fmt === '9x16' || fmt === 'story' ? '9:16' : '4:5';
      const options = route === 'recap' ? { recapFormat } : undefined;
      if (journeyOpen && !covered) {
        openJourney(route, options);
      } else {
        setScanOpen(false);
        setExerciseOpen(false);
        setCollageOpen(false);
        setPhysiqueOpen(false);
        present(() => openJourney(route, options));
      }
    } else if (route === 'physique') {
      setScanOpen(false);
      setExerciseOpen(false);
      setCollageOpen(false);
      present(() => setPhysiqueOpen(true));
    } else if (route === 'settings') {
      setScanOpen(false);
      setExerciseOpen(false);
      setCollageOpen(false);
      setPhysiqueOpen(false);
      setActiveTab('profile');
    } else if (route === 'collage') {
      setScanOpen(false);
      setExerciseOpen(false);
      setPhysiqueOpen(false);
      present(() => setCollageOpen(true));
    } else if (route === 'scan') {
      const requested = SCAN_MODES.find((known) => known === params.get('mode'));
      const mode = requested ?? (trackByHandEnabled ? 'search' : 'type');
      setExerciseOpen(false);
      setCollageOpen(false);
      setPhysiqueOpen(false);
      setScanJob(null);
      setScanMode(mode);
      present(() => setScanOpen(true));
    }
  };

  // Open the right food tab when a meal reminder notification is tapped.
  const openMealReminderRef = useRef<() => void>(() => {});
  openMealReminderRef.current = () => {
    if (!hasOnboarded || onboardingModalOpen || openModals() > (covered ? 1 : 0)) return;
    setExerciseOpen(false);
    setCollageOpen(false);
    setPhysiqueOpen(false);
    setScanJob(null);
    setScanMode(defaultFoodEntryMode(trackByHandEnabled));
    setScanOpen(true);
  };
  useEffect(() => {
    if (isLoading) return;
    let active = true;
    let removeSub: (() => void) | null = null;
    void (async () => {
      try {
        const Notifications = await import('expo-notifications');
        if (!active || typeof Notifications.addNotificationResponseReceivedListener !== 'function') return;
        const sub = Notifications.addNotificationResponseReceivedListener((response) => {
          const kind = response?.notification?.request?.content?.data?.kind;
          if (kind === 'meal_nudge') openMealReminderRef.current();
        });
        removeSub = () => sub.remove();
      } catch {
        // Notifications not available in this runtime.
      }
    })();
    return () => {
      active = false;
      removeSub?.();
    };
  }, [isLoading]);

  // Once per launch: the link that opened the app must not run again after each meal.
  useEffect(() => {
    if (isLoading) return;
    void Linking.getInitialURL().then((url) => handleUrlRef.current(url));
    const sub = Linking.addEventListener('url', ({ url }) => {
      void handleUrlRef.current(url);
    });
    return () => sub.remove();
  }, [isLoading]);

  if (isLoading) {
    return (
      <View style={styles.splash}>
        <OtterMark size={52} />
        <Text style={styles.splashTitle}>Otterly Fit</Text>
        <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: spacing.sm }} />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <StatusBar style="dark" />
      <View key={resetCount} style={styles.content}>
        {tabPane(
          'today',
          <TodayScreen
            onOpenScan={openScan}
            onReviewScan={reviewScan}
            onOpenExercise={() => setExerciseOpen(true)}
            onOpenCollage={() => setCollageOpen(true)}
            onOpenTrain={() => setActiveTab('train')}
            onOpenPhysique={() => setPhysiqueOpen(true)}
            onOpenCoach={() => setActiveTab('coach')}
            onLogged={showLogged}
            toTop={todayTop}
          />,
        )}
        {tabPane(
          'train',
          <TrainScreen
            workoutsToday={workoutsToday}
            recentWorkouts={recentWorkouts}
            totalXp={totalWorkoutXp}
            strictStreakDays={strictDay.strictStreakDays}
            userWeightKg={energyNow?.weightKg ?? biometrics?.currentWeightKg}
            restingKcal={energyNow?.bmrKcal}
            userAge={biometrics?.age}
            dateKey={selectedDateKey}
            onSaveWorkout={saveWorkout}
            onDeleteWorkout={deleteWorkout}
          />,
        )}
        {tabPane(
          'coach',
          <CoachChatScreen onOpenProfile={() => setActiveTab('profile')} />,
        )}
        {tabPane(
          'profile',
          <SettingsScreen
            onRerunOnboarding={openOnboardingModal}
            onOpenPhysique={() => setPhysiqueOpen(true)}
          />,
        )}
      </View>

      <TabBar
        activeTab={activeTab}
        onSelectTab={(tab) => {
          // Off the Today tab nobody can see which day is picked, so logging must mean today.
          setSelectedDateKey(todayDateKey);
          setActiveTab(tab);
        }}
        onPressScan={() => openScan()}
        onLongPressScan={openAddMenu}
        trackByHand={trackByHandEnabled}
      />

      <ScanScreen
        visible={scanOpen}
        initialMode={scanMode}
        job={scanJob}
        onClose={() => setScanOpen(false)}
        onCheckQueue={() => {
          setActiveTab('today');
          setTodayTop((n) => n + 1);
          setScanOpen(false);
        }}
        onSaved={showLogged}
        onOpenExercise={openExerciseFromScan}
      />

      <AddExerciseSheet
        visible={exerciseOpen}
        dateKey={selectedDateKey}
        todayDateKey={todayDateKey}
        dateLabel={formatFriendlyDate(selectedDateKey, todayDateKey)}
        weightKg={energyNow?.weightKg ?? biometrics?.currentWeightKg ?? 70}
        restingKcal={energyNow?.bmrKcal}
        sports={biometrics?.sports}
        recentWorkouts={recentWorkouts}
        onClose={() => setExerciseOpen(false)}
        onStartRun={({ resume }) => {
          // Live runs always record for today, even if opened while viewing an earlier day.
          setSelectedDateKey(todayDateKey);
          trainNav.request({ kind: 'start_run', resume });
          setActiveTab('train');
        }}
        onOpenGym={() => {
          trainNav.request({ kind: 'gym' });
          setActiveTab('train');
        }}
        onOpenPastRun={() => {
          trainNav.request({ kind: 'past_run' });
          setActiveTab('train');
        }}
        onSaveWorkout={saveWorkout}
        onWorkoutLogged={showLoggedWorkout}
      />

      <Modal
        visible={physiqueOpen}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setPhysiqueOpen(false)}
      >
        <SafeAreaView style={styles.physiqueModal} edges={['top', 'bottom']}>
          <PhysiqueScreen onClose={() => setPhysiqueOpen(false)} />
        </SafeAreaView>
      </Modal>

      <Modal
        visible={collageOpen}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setCollageOpen(false)}
      >
        <SafeAreaView style={styles.collageModal} edges={['top', 'bottom']}>
          <View style={styles.collageHeader}>
            <Text style={styles.collageTitle} accessibilityRole="header">Share your day</Text>
            <Pressable
              onPress={() => setCollageOpen(false)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close"
              testID="day-card-close"
              style={({ pressed }) => [styles.collageCloseBtn, pressed && { opacity: 0.7 }]}
            >
              <XIcon size={19} color={colors.ink} />
            </Pressable>
          </View>
          <View style={styles.content}>
            <DayCardScreen />
          </View>
        </SafeAreaView>
      </Modal>

      {discarded && !scanOpen ? (
        <LoggedToast
          key={discarded.id}
          removed
          title={discarded.draft?.title || discarded.text || (discarded.photoUris.length > 1 ? 'Photos' : 'Photo')}
          detail="Deleted. Not added to your log"
          onUndo={undoDiscard}
          onDone={finishDiscard}
        />
      ) : justLoggedWorkout && !scanOpen && !exerciseOpen ? (
        <LoggedToast
          key={justLoggedWorkout.id}
          title={justLoggedWorkout.title}
          detail={`${justLoggedWorkout.durationMin} min · ${Math.round(justLoggedWorkout.caloriesBurned).toLocaleString('en-SG')} kcal burned`}
          onUndo={() => {
            void deleteWorkout(justLoggedWorkout.id);
            clearJustLoggedWorkout();
          }}
          onDone={clearJustLoggedWorkout}
        />
      ) : justLogged && !scanOpen && !exerciseOpen ? (
        <LoggedToast
          key={justLogged.id}
          title={justLogged.title}
          detail={`${Math.round(justLogged.totalCalories).toLocaleString('en-SG')} kcal logged · ${
            caloriesLeft >= 0
              ? `${caloriesLeft.toLocaleString('en-SG')} left`
              : `${(-caloriesLeft).toLocaleString('en-SG')} over`
          }`}
          onUndo={() => {
            void deleteMeal(justLogged.id);
            clearJustLogged();
          }}
          onDone={clearJustLogged}
        />
      ) : null}

      <OnboardingModal visible={!hasOnboarded || onboardingModalOpen} />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <ScanQueueProvider>
          <JourneyProvider>
            <MainShell />
          </JourneyProvider>
        </ScanQueueProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
  },
  splash: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  splashTitle: {
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: colors.ink,
  },
  tabBarWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  tabBarBase: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.background,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.xs,
    paddingVertical: 8,
    ...shadows.elevated,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
  },
  tabBadge: {
    position: 'absolute',
    top: -6,
    right: -11,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBadgeText: { fontSize: 11, fontWeight: '800', color: colors.inkInverse },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSecondary,
    letterSpacing: -0.05,
  },
  tabLabelActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  scanSlot: {
    width: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanFab: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -20,
    borderWidth: 3.5,
    borderColor: colors.background,
    ...shadows.button,
  },
  scanFabPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.94 }],
  },
  collageModal: {
    flex: 1,
    backgroundColor: colors.background,
  },
  physiqueModal: {
    flex: 1,
    backgroundColor: colors.background,
  },
  collageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  collageTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
  },
  collageCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
