import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TESTER_CODES_ENABLED, TesterCodeCard } from '../components/TesterCodeCard';
import { readGoalNumber } from '../services/goalTarget';
import { formatWeightKg, resolveCurrentEnergy } from '../services/energy';
import { AiPlanCard } from '../components/AiPlanCard';
import { AI_PLANS, shouldShowDeveloperByokControls } from '../ai/aiPlans';
import { HealthCard } from '../components/train/HealthCard';
import { UpgradeSheet } from '../components/UpgradeSheet';
import { isAndroidBillingEnabled, manageSubscription, subscriptionsManageUrl } from '../services/purchases';
import {
  BellIcon,
  CheckIcon,
  ChevronRightIcon,
  CodeIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  EyeIcon,
  KeyIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  RefreshIcon,
  ShieldIcon,
  SparklesIcon,
  TargetIcon,
  TrashIcon,
  XIcon,
} from '../components/AppIcons';
import { useApp } from '../context/AppContext';
import {
  clearAiTraces,
  formatAiTracesForCopy,
  getAiTraces,
  type AiTraceEntry,
} from '../services/aiTrace';
import {
  getSoundEnabled,
  playGoalComplete,
  playStreakEvolve,
  playTap,
  setSoundEnabled,
} from '../services/feedback';
import { ClamIcon } from '../components/kaki';
import { ReminderRow, useHoldCelebrations, useJourney } from '../features/journey';
import { isMonthRunning, shortDate } from '../features/journey/friends';
import { askReminderPermission, getReminderPermission, scheduleMealReminders } from '../services/notifications';
import {
  testGeminiApiKey,
  testOpenRouterApiKey,
  type SubscriptionPlan,
} from '../services/secureKeys';
import {
  biometricShortCopy,
  healthPlatformName,
  keystoreName,
  phoneLabel,
  vaultLockSubCopy,
} from '../services/platformCopy';
import { colors, mealTypeMeta, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type {
  AiProviderMode,
  DailyGoals,
  MealReminderConfig,
  TrainingStyle,
  UserBiometrics,
} from '../types';
import { computeTailoredPlan } from './OnboardingModal';

export interface SettingsScreenProps {
  onRerunOnboarding?: () => void;
  onOpenPhysique?: () => void;
}

type McpClientTab = 'claude' | 'cursor' | 'hermes';
type ReminderMealKey = 'breakfast' | 'lunch' | 'dinner';

const REMINDER_MEAL_ORDER: readonly ReminderMealKey[] = [
  'breakfast',
  'lunch',
  'dinner',
];

const REMINDER_PRESETS: Record<
  ReminderMealKey,
  ReadonlyArray<{ hour: number; minute: number }>
> = {
  breakfast: [
    { hour: 7, minute: 30 },
    { hour: 8, minute: 0 },
    { hour: 8, minute: 30 },
    { hour: 9, minute: 0 },
    { hour: 10, minute: 0 },
  ],
  lunch: [
    { hour: 11, minute: 30 },
    { hour: 12, minute: 0 },
    { hour: 12, minute: 30 },
    { hour: 13, minute: 0 },
    { hour: 13, minute: 30 },
  ],
  dinner: [
    { hour: 18, minute: 0 },
    { hour: 18, minute: 30 },
    { hour: 19, minute: 0 },
    { hour: 19, minute: 30 },
    { hour: 20, minute: 0 },
  ],
};

function formatReminderTime24(hour: number, minute: number): string {
  const hh = String(((Math.floor(hour) % 24) + 24) % 24).padStart(2, '0');
  const mm = String(((Math.floor(minute) % 60) + 60) % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatReminderTime12(hour: number, minute: number): string {
  const normHour = ((Math.floor(hour) % 24) + 24) % 24;
  const normMin = ((Math.floor(minute) % 60) + 60) % 60;
  const period = normHour >= 12 ? 'PM' : 'AM';
  const h12 = normHour % 12 === 0 ? 12 : normHour % 12;
  return `${h12}:${String(normMin).padStart(2, '0')} ${period}`;
}

function shiftReminderTime(
  hour: number,
  minute: number,
  deltaMinutes: number,
): { hour: number; minute: number } {
  const total = (((hour * 60 + minute + deltaMinutes) % 1440) + 1440) % 1440;
  return {
    hour: Math.floor(total / 60),
    minute: total % 60,
  };
}

function ClockIcon({
  size = 12,
  color = colors.inkSecondary,
  strokeWidth = 2,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={strokeWidth} />
      <Path
        d="M12 7.5V12L15 13.75"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

const HOSTED_CONVEX_MCP_URL = 'https://pleasant-schnauzer-634.convex.site/mcp';
const OPENROUTER_CAP_OPTIONS = [50, 150, 300, 500] as const;

type GoalPreset = { label: string; kcal: number; protein: number; carbs: number; fat: number };

const GOAL_PRESETS: Record<DailyGoals['goalMode'], GoalPreset> = {
  cut: { label: 'Lose fat', kcal: 1750, protein: 145, carbs: 175, fat: 52 },
  maintain: { label: 'Maintain', kcal: 2050, protein: 140, carbs: 225, fat: 65 },
  bulk: { label: 'Gain muscle', kcal: 2550, protein: 165, carbs: 310, fat: 72 },
};

/** The goal in use keeps its own numbers; the others are worked out for this body when we know it. */
function goalPreset(mode: DailyGoals['goalMode'], goals: DailyGoals, body: UserBiometrics | null): GoalPreset {
  const { label } = GOAL_PRESETS[mode];
  if (goals.goalMode === mode) {
    return { label, kcal: Math.round(goals.caloriesKcal), protein: Math.round(goals.proteinG), carbs: Math.round(goals.carbsG), fat: Math.round(goals.fatG) };
  }
  if (!body) return GOAL_PRESETS[mode];
  const plan = computeTailoredPlan({
    ...body,
    goalType: mode === 'cut' ? 'lose_fat' : mode === 'bulk' ? 'lean_bulk' : 'maintain',
    paceKgPerWeek: mode === 'bulk' ? 0.25 : 0.5,
  });
  return { label, kcal: plan.caloriesKcal, protein: plan.proteinG, carbs: plan.carbsG, fat: plan.fatG };
}

const TRAINING_STYLE_LABELS: Record<TrainingStyle, string> = {
  gym: 'Gym',
  running: 'Running',
  hyrox: 'HYROX',
  bft: 'BFT',
  revel: 'Revel',
  f45: 'F45',
  ippt: 'IPPT',
  other: 'Other sports',
};

const PLAN_BADGE_LABELS: Record<SubscriptionPlan, string> = {
  none: 'Free',
  trial: '3-day trial',
  pro_monthly: 'Pro',
  pro_annual: 'Pro',
  byok_dev: 'Developer Key',
};

function LockBadgeIcon({
  size = 18,
  color = '#FFFFFF',
  strokeWidth = 2,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x={5}
        y={10.5}
        width={14}
        height={10}
        rx={2.5}
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Path
        d="M8 10.5V7.5A4 4 0 0 1 16 7.5V10.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Circle cx={12} cy={15.5} r={1.25} fill={color} />
    </Svg>
  );
}

function InfoCircleIcon({
  size = 13,
  color = colors.inkMuted,
  strokeWidth = 2,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={strokeWidth} />
      <Line
        x1={12}
        y1={11}
        x2={12}
        y2={16}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Circle cx={12} cy={7.6} r={1.1} fill={color} />
    </Svg>
  );
}

function SoundIcon({
  size = 16,
  color = colors.ink,
  strokeWidth = 1.9,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M11 5L6 9H3V15H6L11 19V5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Path
        d="M15.5 8.5C16.8 9.8 16.8 14.2 15.5 15.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <Path
        d="M18.5 5.5C21.2 8.2 21.2 15.8 18.5 18.5"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function WalletIcon({
  size = 16,
  color = colors.ink,
  strokeWidth = 1.9,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect
        x={3}
        y={6}
        width={18}
        height={13}
        rx={2.5}
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Path
        d="M16 12.5H21V15.5H16C15.17 15.5 14.5 14.83 14.5 14C14.5 13.17 15.17 12.5 16 12.5Z"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <Path
        d="M6 6V5.5C6 4.67 6.67 4 7.5 4H17"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function ActivityPulseIcon({
  size = 15,
  color = colors.ink,
  strokeWidth = 1.9,
}: {
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 12H7L9.5 6L14 18L16.5 12H21"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function formatTraceTime(timestampIso: string): string {
  const dt = new Date(timestampIso);
  if (Number.isNaN(dt.getTime())) return '--:--:--';
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  const ss = String(dt.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatTraceDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs < 0) return '0.0s';
  if (durationMs < 100) return `${Math.round(durationMs)}ms`;
  return `${(durationMs / 1000).toFixed(1)}s`;
}

async function copyOrShareText(text: string, label: string): Promise<void> {
  try {
    const nav = (
      globalThis as {
        navigator?: { clipboard?: { writeText?: (t: string) => Promise<void> } };
      }
    ).navigator;
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
      Alert.alert('Copied', `${label} copied to clipboard.`);
      return;
    }
  } catch {
    // Fall back to Share sheet on native iOS
  }
  await Share.share({ message: text, title: label });
}

function formatTrialDaysRemaining(trialExpiresAt: number): string {
  if (!trialExpiresAt || trialExpiresAt <= 0) return '3-day trial active';
  const diffMs = trialExpiresAt - Date.now();
  if (diffMs <= 0) return 'Trial ended';
  const hours = Math.ceil(diffMs / (60 * 60 * 1000));
  if (hours <= 24) {
    return hours === 1 ? 'About 1 hour left' : `About ${hours} hours left`;
  }
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  return days === 1 ? '1 day left' : `${days} days left`;
}

export function SettingsScreen({
  onRerunOnboarding,
  onOpenPhysique,
}: SettingsScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    providerState,
    goals,
    biometrics,
    adaptiveTdee,
    streakDays,
    subscriptionPlan,
    pro,
    developerModeEnabled,
    aiPlans,
    openRouterKey,
    openRouterMonthlyCap,
    openRouterScansUsed,
    cloudUsage,
    ensureAndSyncCloudSession,
    refreshCloudUsage,
    expenseTrackingEnabled,
    setExpenseTrackingEnabled,
    trackByHandEnabled,
    setTrackByHandEnabled,
    saveGoals,
    saveProviderSettings,
    saveSubscriptionPlan,
    saveDeveloperByok,
    openOnboardingModal,
    generateMcpToken,
    turnOffConnector,
    exportDataJson,
    exportDataCsv,
    resetAllLocalData,
  } = useApp();


  // Plain-English info modals
  const [planInfoModalOpen, setPlanInfoModalOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const currentEnergy = useMemo(
    () => resolveCurrentEnergy(biometrics, adaptiveTdee.latestWeightKg),
    [biometrics, adaptiveTdee.latestWeightKg],
  );

  // Subscription & live cloud trial status
  const [savingPlan, setSavingPlan] = useState(false);

  // Goals state
  const [goalMode, setGoalMode] = useState<DailyGoals['goalMode']>(goals.goalMode);
  const [kcalInput, setKcalInput] = useState(String(Math.round(goals.caloriesKcal)));
  const [proteinInput, setProteinInput] = useState(String(Math.round(goals.proteinG)));
  const [carbsInput, setCarbsInput] = useState(String(Math.round(goals.carbsG)));
  const [fatInput, setFatInput] = useState(String(Math.round(goals.fatG)));
  const [savingGoals, setSavingGoals] = useState(false);

  // Sound Effects & Haptics switch
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(() => getSoundEnabled());

  // Expanded inline meal reminder time-tweak tray
  const [expandedReminder, setExpandedReminder] = useState<ReminderMealKey | null>(null);

  // Collapsed-by-default single Developer & Advanced accordion
  const [devExpanded, setDevExpanded] = useState(false);
  const [traceEntries, setTraceEntries] = useState<AiTraceEntry[]>([]);
  const { openJourney, clams, referralStatus } = useJourney();
  const [mcpClient, setMcpClient] = useState<McpClientTab>('claude');
  const [exportBusy, setExportBusy] = useState<'json' | 'csv' | null>(null);
  const [selectedMode, setSelectedMode] = useState<AiProviderMode>(providerState.preferredMode);
  const [devModeSwitch, setDevModeSwitch] = useState<boolean>(developerModeEnabled);
  const ownPlanName = aiPlans.active ? AI_PLANS[aiPlans.active].name : null;
  const showByokControls = shouldShowDeveloperByokControls({
    developerModeEnabled: devModeSwitch,
    activePlan: aiPlans.active,
  });
  const [geminiInput, setGeminiInput] = useState(providerState.geminiKey);
  const [openRouterInput, setOpenRouterInput] = useState(openRouterKey);
  const [capSelection, setCapSelection] = useState<number>(openRouterMonthlyCap);
  const [deepseekInput, setDeepseekInput] = useState(providerState.deepseekKey);
  const [showSecrets, setShowSecrets] = useState(false);
  const [testingKey, setTestingKey] = useState<'gemini' | 'openrouter' | 'deepseek' | null>(null);
  const [keyStatus, setKeyStatus] = useState<{ ok: boolean; msg: string } | null>(null);


  useEffect(() => {
    setSelectedMode(providerState.preferredMode);
    setGeminiInput(providerState.geminiKey);
    setDeepseekInput(providerState.deepseekKey);
  }, [providerState]);

  useEffect(() => {
    setDevModeSwitch(developerModeEnabled);
    setOpenRouterInput(openRouterKey);
    setCapSelection(openRouterMonthlyCap);
  }, [developerModeEnabled, openRouterKey, openRouterMonthlyCap]);

  useEffect(() => {
    setGoalMode(goals.goalMode);
    setKcalInput(String(Math.round(goals.caloriesKcal)));
    setProteinInput(String(Math.round(goals.proteinG)));
    setCarbsInput(String(Math.round(goals.carbsG)));
    setFatInput(String(Math.round(goals.fatG)));
  }, [goals]);

  // Refresh trial / Pro status from shared AppContext
  useEffect(() => {
    void refreshCloudUsage();
  }, [refreshCloudUsage, subscriptionPlan]);

  // Refresh AI diagnostic traces when developer accordion opens
  useEffect(() => {
    if (devExpanded) {
      setTraceEntries(getAiTraces());
    }
  }, [devExpanded]);

  const activeToken = providerState.mcpToken || 'ck_live_GENERATE_TOKEN_ABOVE';

  const mcpSnippet = useMemo(() => {
    const endpoint = HOSTED_CONVEX_MCP_URL;

    if (mcpClient === 'hermes') {
      return JSON.stringify(
        {
          mcp_servers: {
            otterlyfit: {
              url: endpoint,
              headers: {
                Authorization: `Bearer ${activeToken}`,
              },
            },
          },
        },
        null,
        2,
      );
    }
    return JSON.stringify(
      {
        mcpServers: {
          otterlyfit: {
            url: endpoint,
            headers: {
              Authorization: `Bearer ${activeToken}`,
            },
          },
        },
      },
      null,
      2,
    );
  }, [mcpClient, activeToken]);

  const trialOver = Boolean(cloudUsage && cloudUsage.tier === 'byok_free' && cloudUsage.trialExpiresAt > 0 && !cloudUsage.trialActive);
  /** A free month from friends. It ends by itself, so there is no subscription to manage. */
  const freeMonthEnds = cloudUsage?.tier === 'paid_pro' && isMonthRunning(cloudUsage.rewardEndsAt) ? cloudUsage.rewardEndsAt! : null;
  const isTrialActive =
    freeMonthEnds === null &&
    ((subscriptionPlan === 'trial' && !trialOver) || Boolean(cloudUsage?.trialActive && subscriptionPlan === 'none'));
  const isPaidPro =
    freeMonthEnds === null &&
    (subscriptionPlan === 'pro_annual' || subscriptionPlan === 'pro_monthly');
  const testerName = cloudUsage?.testerName;
  const isProActive = isTrialActive || isPaidPro || freeMonthEnds !== null;

  const allowancePct = useMemo(() => {
    if (!cloudUsage || cloudUsage.spendCapUsd <= 0) return 100;
    return Math.max(
      0,
      Math.min(100, Math.round((cloudUsage.remainingUsd / cloudUsage.spendCapUsd) * 100)),
    );
  }, [cloudUsage]);

  // Paid plans need App Store purchases, which are not wired up yet, so the
  // free trial is the only plan that can be started here.
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  useHoldCelebrations(upgradeOpen || planInfoModalOpen || privacyModalOpen);

  const handleActivatePlan = async () => {
    setSavingPlan(true);
    try {
      const token = await ensureAndSyncCloudSession();
      if (!token) {
        Alert.alert('Could not start the trial', 'Check your internet connection and try again.');
        return;
      }
      await saveSubscriptionPlan('trial');
      playStreakEvolve();
    } finally {
      setSavingPlan(false);
    }
  };

  const handleRerunPlan = () => {
    playTap();
    if (onRerunOnboarding) {
      onRerunOnboarding();
    } else {
      openOnboardingModal();
    }
  };

  const handleSaveGoals = async () => {
    setSavingGoals(true);
    try {
      const next: DailyGoals = {
        ...goals,
        goalMode,
        caloriesKcal: readGoalNumber(kcalInput, goals.caloriesKcal, 800, 10000),
        proteinG: readGoalNumber(proteinInput, goals.proteinG, 20, 1000),
        carbsG: readGoalNumber(carbsInput, goals.carbsG, 20, 1000),
        fatG: readGoalNumber(fatInput, goals.fatG, 15, 1000),
      };
      // Show what was really saved when a number was empty or out of range.
      setKcalInput(String(Math.round(next.caloriesKcal)));
      setProteinInput(String(Math.round(next.proteinG)));
      setCarbsInput(String(Math.round(next.carbsG)));
      setFatInput(String(Math.round(next.fatG)));
      await saveGoals(next, { syncReminders: true });
      playGoalComplete();
      Alert.alert('Goals saved', `${Math.round(next.caloriesKcal).toLocaleString('en-SG')} kcal a day, ${Math.round(next.proteinG)}g protein. Meal reminders are saved too.`);
    } finally {
      setSavingGoals(false);
    }
  };

  const persistReminders = async (updatedReminders: MealReminderConfig) => {
    const next: DailyGoals = {
      ...goals,
      reminders: updatedReminders,
    };
    await saveGoals(next);
    void scheduleMealReminders(updatedReminders, { byHand: trackByHandEnabled });
  };

  // A switch can be on while the phone blocks every reminder; say so instead of staying quiet.
  const [notifications, setNotifications] = useState({ granted: true, canAsk: false });
  const checkNotifications = useCallback(async () => setNotifications(await getReminderPermission()), []);
  useEffect(() => {
    void checkNotifications();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void checkNotifications();
    });
    return () => sub.remove();
  }, [checkNotifications]);
  const remindersBlocked =
    !notifications.granted && REMINDER_MEAL_ORDER.some((meal) => goals.reminders[meal].enabled);
  const allowNotifications = async () => {
    playTap();
    if (!notifications.canAsk) {
      void Linking.openSettings();
      return;
    }
    if (await askReminderPermission()) void scheduleMealReminders(goals.reminders, { byHand: trackByHandEnabled });
    await checkNotifications();
  };

  const handleToggleReminder = async (meal: ReminderMealKey, enabled: boolean) => {
    playTap();
    const updatedReminders: MealReminderConfig = {
      ...goals.reminders,
      [meal]: { ...goals.reminders[meal], enabled },
    };
    await persistReminders(updatedReminders);
  };

  const handleSetReminderTime = async (
    meal: ReminderMealKey,
    hour: number,
    minute: number,
  ) => {
    playTap();
    const updatedReminders: MealReminderConfig = {
      ...goals.reminders,
      [meal]: { ...goals.reminders[meal], hour, minute },
    };
    await persistReminders(updatedReminders);
  };

  const handleShiftReminderTime = async (
    meal: ReminderMealKey,
    deltaMinutes: number,
  ) => {
    const current = goals.reminders[meal];
    const shifted = shiftReminderTime(current.hour, current.minute, deltaMinutes);
    await handleSetReminderTime(meal, shifted.hour, shifted.minute);
  };

  const handleToggleSound = async (nextEnabled: boolean) => {
    setSoundEnabledState(nextEnabled);
    await setSoundEnabled(nextEnabled);
    if (nextEnabled) {
      playGoalComplete();
    }
  };

  const handleToggleExpenseTracking = async (nextEnabled: boolean) => {
    playTap();
    await setExpenseTrackingEnabled(nextEnabled);
  };

  const handleToggleTrackByHand = async (nextEnabled: boolean) => {
    playTap();
    await setTrackByHandEnabled(nextEnabled);
  };

  const handleRefreshTraces = () => {
    playTap();
    setTraceEntries(getAiTraces());
  };

  const handleCopyTraces = () => {
    playTap();
    void copyOrShareText(formatAiTracesForCopy(), 'AI Diagnostic Trace');
  };

  const handleClearTraces = () => {
    playTap();
    clearAiTraces();
    setTraceEntries([]);
  };

  const handleExport = async (kind: 'json' | 'csv') => {
    setExportBusy(kind);
    try {
      playTap();
      if (kind === 'json') {
        await exportDataJson();
      } else {
        await exportDataCsv();
      }
    } catch {
      Alert.alert('Couldn’t export your data', 'Please try again in a moment.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleResetData = () => {
    Alert.alert(
      'Delete all your data?',
      `Your meals, workouts, habits, physique photos and keys are deleted from this phone, along with anything saved on our server. This can’t be undone. Anything already in ${healthPlatformName()} stays there.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () => {
            playTap();
            confirmResetData();
          },
        },
      ],
    );
  };

  // Three stacked buttons, so a second tap in the same spot doesn't land on delete.
  const confirmResetData = () => {
    Alert.alert('Last check', 'Once deleted, nobody can get it back, not even us. Want a copy of your meals first?', [
      { text: 'Export my meals first', onPress: () => void handleExport('csv') },
      {
        text: 'Delete everything',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              const done = await resetAllLocalData();
              playTap();
              if (done) Alert.alert('Deleted', 'All your Otterly Fit data is gone.');
              else Alert.alert('Nothing was deleted', 'We couldn’t reach our server. Check your connection and try again.');
            } catch (error) {
              Alert.alert('Not everything was deleted', error instanceof Error ? error.message : 'Please try again.');
            }
          })();
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const handleTurnOffConnector = () => {
    Alert.alert(
      'Turn off the connector?',
      'Your token stops working and new meals stay on this phone. Meals already copied to our server stay there until you use Delete my data.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Turn off',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              const result = await turnOffConnector();
              playTap();
              if (result === 'failed') {
                Alert.alert('Still on', 'We couldn’t reach our server to cancel the token. Check your internet and try again.');
              } else if (result === 'unsupported') {
                Alert.alert('Meals have stopped copying', 'We couldn’t cancel the old token yet, so remove it from your AI agent.');
              }
            })();
          },
        },
      ],
    );
  };

  const handleSelectEngine = async (mode: AiProviderMode) => {
    playTap();
    setSelectedMode(mode);
    setKeyStatus(null);
    await saveProviderSettings({ preferredMode: mode });
  };

  const handleSaveDeveloperKeys = async () => {
    await saveProviderSettings({
      preferredMode: selectedMode,
      geminiKey: geminiInput,
      deepseekKey: deepseekInput,
    });
    await saveDeveloperByok({
      developerModeEnabled: devModeSwitch,
      geminiKey: geminiInput,
      deepseekKey: deepseekInput,
      openRouterKey: openRouterInput,
      openRouterMonthlyCap: capSelection,
    });
    playGoalComplete();
    setKeyStatus({ ok: true, msg: `Keys & monthly cap saved securely to device ${keystoreName()}.` });
  };

  const handleTestByok = async (provider: 'gemini' | 'openrouter' | 'deepseek') => {
    setTestingKey(provider);
    setKeyStatus(null);
    try {
      if (provider === 'gemini') {
        const res = await testGeminiApiKey(geminiInput);
        if (res.valid) {
          await saveProviderSettings({ geminiKey: geminiInput, preferredMode: 'gemini_byok' });
          await saveDeveloperByok({ developerModeEnabled: true, geminiKey: geminiInput });
          setDevModeSwitch(true);
          setSelectedMode('gemini_byok');
          setKeyStatus({
            ok: true,
            msg: `Gemini key (gemini-3.5-flash-lite) verified & stored in ${keystoreName()}.`,
          });
          playGoalComplete();
        } else {
          setKeyStatus({ ok: false, msg: res.error || 'Gemini rejected this key.' });
        }
      } else if (provider === 'openrouter') {
        const res = await testOpenRouterApiKey(openRouterInput);
        if (res.valid) {
          await saveProviderSettings({ preferredMode: 'openrouter_paid' });
          await saveDeveloperByok({
            developerModeEnabled: true,
            openRouterKey: openRouterInput,
            openRouterMonthlyCap: capSelection,
          });
          setDevModeSwitch(true);
          setSelectedMode('openrouter_paid');
          const creditNote =
            typeof res.limitRemaining === 'number'
              ? ` ($${res.limitRemaining.toFixed(2)} remaining)`
              : '';
          setKeyStatus({ ok: true, msg: `OpenRouter key verified${creditNote}.` });
          playGoalComplete();
        } else {
          setKeyStatus({ ok: false, msg: res.error || 'OpenRouter rejected this key.' });
        }
      } else {
        const key = deepseekInput.trim();
        if (!key) {
          setKeyStatus({ ok: false, msg: 'Paste your DeepSeek API key first.' });
          return;
        }
        const response = await fetch('https://api.deepseek.com/models', {
          headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        });
        if (response.ok) {
          await saveProviderSettings({ deepseekKey: key, preferredMode: 'deepseek_byok' });
          await saveDeveloperByok({ developerModeEnabled: true, deepseekKey: key });
          setDevModeSwitch(true);
          setSelectedMode('deepseek_byok');
          setKeyStatus({ ok: true, msg: `DeepSeek key verified & stored in ${keystoreName()}.` });
          playGoalComplete();
        } else {
          setKeyStatus({ ok: false, msg: `DeepSeek returned HTTP ${response.status}.` });
        }
      }
    } catch (err) {
      setKeyStatus({
        ok: false,
        msg: err instanceof Error ? err.message : 'Network error verifying key.',
      });
    } finally {
      setTestingKey(null);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Profile</Text>
            <Text style={styles.subtitle}>
              {streakDays} day streak
            </Text>
          </View>
          <View style={[styles.planBadge, (isProActive || cloudUsage?.trialActive) && styles.planBadgeActive]}>
            <Text style={[styles.planBadgeText, (isProActive || cloudUsage?.trialActive) && styles.planBadgeTextActive]}>
              {testerName
                ? 'Tester'
                : freeMonthEnds
                ? 'Pro'
                : subscriptionPlan === 'none' && cloudUsage?.trialActive
                ? 'Trial'
                : PLAN_BADGE_LABELS[subscriptionPlan]}
            </Text>
          </View>
        </View>

        {/* 2. Otterly Fit Pro / 3-Day Free Trial Card */}
        <View style={[styles.card, styles.proCard]}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.primarySoft }]}>
              <SparklesIcon size={17} color={colors.primaryDark} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>
                {testerName ? 'Tester access' : isTrialActive ? '3-day free trial' : 'Otterly Fit Pro'}
              </Text>
              <Text style={styles.cardSub}>
                {testerName
                  ? `Thanks for testing, ${testerName}. Scans and Coach are on us.`
                  : freeMonthEnds
                  ? `Free month from friends, until ${shortDate(freeMonthEnds)}`
                  : isTrialActive
                  ? `${cloudUsage ? formatTrialDaysRemaining(cloudUsage.trialExpiresAt) : 'Included with your free trial'}`
                  : isPaidPro
                    ? `${PLAN_BADGE_LABELS[subscriptionPlan]} · Smart meal scans & coaching active`
                    : trialOver ? 'Your free trial has ended. Logging by hand is still free.' : '3-day free trial · Ready right away'}
              </Text>
            </View>
          </View>

          {isTrialActive && cloudUsage?.photosLeftToday !== undefined ? (
            <View style={styles.allowanceBox}>
              <View style={styles.allowanceHeader}>
                <Text style={styles.allowanceLabel}>Photo scans left today</Text>
                <Text style={styles.allowancePct}>{testerName ? cloudUsage.photosLeftToday : `${cloudUsage.photosLeftToday} of 3`}</Text>
              </View>
              <Text style={styles.allowanceHint}>Fixing a scan or adding a drink to the same meal doesn’t use another one.</Text>
            </View>
          ) : null}

          {(isPaidPro || freeMonthEnds) && (
            <View style={styles.allowanceBox}>
              <View style={styles.allowanceHeader}>
                <Text style={styles.allowanceLabel}>Smart allowance remaining</Text>
                <Text style={styles.allowancePct}>{allowancePct}%</Text>
              </View>
              <View style={styles.allowanceTrack}>
                <View
                  style={[
                    styles.allowanceFill,
                    {
                      width: `${Math.max(4, allowancePct)}%`,
                      backgroundColor: allowancePct > 20 ? colors.protein : colors.carbs,
                    },
                  ]}
                />
              </View>
              <Text style={styles.allowanceHint}>
                Covers photo meal logs, voice logging, and daily coaching tips.
              </Text>
            </View>
          )}

          {!isProActive && (
            <View style={styles.perksList}>
              {[
                'Instant hawker & restaurant photo meal scans',
                'Verified Singapore food & portion matching',
                'A coach who logs and plans with you',
              ].map((perk) => (
                <View key={perk} style={styles.perkRow}>
                  <CheckIcon size={13} color={colors.protein} strokeWidth={2.6} />
                  <Text style={styles.perkText}>{perk}</Text>
                </View>
              ))}
            </View>
          )}

          {!isProActive && !trialOver && (
            <>
              <Pressable
                onPress={() => void handleActivatePlan()}
                disabled={savingPlan}
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
              >
                {savingPlan ? (
                  <ActivityIndicator size="small" color={colors.inkInverse} />
                ) : (
                  <Text style={styles.primaryBtnText}>Start 3-day free trial</Text>
                )}
              </Pressable>
              <Text style={styles.trialSubNote}>No card needed. Nothing is charged when it ends.</Text>
            </>
          )}

          {isPaidPro ? (
            Platform.OS === 'ios' || (Platform.OS === 'android' && isAndroidBillingEnabled()) ? (
              <Pressable
                onPress={() => {
                  playTap();
                  void manageSubscription().catch(() => Linking.openURL(subscriptionsManageUrl()));
                }}
                style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedSubtle]}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryBtnText}>Manage plan</Text>
              </Pressable>
            ) : null
          ) : pro.offers.length > 0 && !testerName && !freeMonthEnds ? (
            <Pressable
              onPress={() => {
                playTap();
                setUpgradeOpen(true);
              }}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedSubtle]}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryBtnText}>{isTrialActive ? 'Keep Pro after your trial' : 'See Pro plans'}</Text>
            </Pressable>
          ) : null}
          <UpgradeSheet visible={upgradeOpen} onClose={() => setUpgradeOpen(false)} />
        </View>

        {TESTER_CODES_ENABLED && !testerName && !isPaidPro ? <TesterCodeCard /> : null}

        {/* Kaki World: Shop, Badges, Weekly Recap & Invite Friends */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.carbsSoft }]}>
              <ClamIcon size={18} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Kaki world &amp; friends</Text>
              <Text style={styles.cardSub}>
                {clams.balance.toLocaleString('en-SG')} clams
                {referralStatus?.code ? ` · Invite code ${referralStatus.code}` : ' · Shop, badges & share cards'}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Pressable
              onPress={() => openJourney('invite')}
              style={({ pressed }) => [styles.primaryBtn, { flex: 1 }, pressed && styles.btnPressed]}
              accessibilityRole="button"
            >
              <Text style={styles.primaryBtnText}>Bring friends</Text>
            </Pressable>
            <Pressable
              onPress={() => openJourney('recap')}
              style={({ pressed }) => [styles.secondaryBtn, { flex: 1 }, pressed && styles.pressedSubtle]}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryBtnText}>Weekly recap</Text>
            </Pressable>
          </View>
        </View>

        <HealthCard />

        {/* 3. Private Physique Vault Card */}
        {onOpenPhysique && (
          <Pressable
            onPress={() => {
              playTap();
              onOpenPhysique();
            }}
            style={({ pressed }) => [
              styles.vaultCard,
              pressed && styles.vaultCardPressed,
            ]}
            accessibilityRole="button"
          >
            <View style={styles.vaultIconBox}>
              <LockBadgeIcon size={18} color="#FBD3C5" />
            </View>
            <View style={styles.vaultTextCol}>
              <Text style={styles.vaultTitle}>Private physique vault</Text>
              <Text style={styles.vaultSub}>
                {vaultLockSubCopy()}
              </Text>
            </View>
            <ChevronRightIcon size={18} color="rgba(255,255,255,0.65)" />
          </Pressable>
        )}

        {/* 4. Your Personal Plan Card */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.surfaceSubtle }]}>
              <TargetIcon size={17} color={colors.ink} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Your personal plan</Text>
              <Text style={styles.cardSub}>
                {biometrics
                  ? `${Math.round(goals.caloriesKcal).toLocaleString('en-SG')} kcal daily target · Saved on your phone`
                  : 'Set up your daily energy & macro targets'}
              </Text>
            </View>
          </View>

          {biometrics && currentEnergy ? (
            <>
              <View style={styles.bioMetricsRow}>
                <View style={styles.bioCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.bioLabel}>RESTING BURN</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.bioValue}>
                    {currentEnergy.bmrKcal.toLocaleString('en-SG')}
                  </Text>
                </View>
                <View style={styles.bioPipe} />
                <View style={styles.bioCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.bioLabel}>DAILY BURN</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.bioValue}>
                    {currentEnergy.tdeeKcal.toLocaleString('en-SG')}
                  </Text>
                </View>
                <View style={styles.bioPipe} />
                <View style={styles.bioCell}>
                  <Text maxFontSizeMultiplier={1.15} style={styles.bioLabel}>WEIGHT</Text>
                  <Text maxFontSizeMultiplier={1.4} style={styles.bioValue}>
                    {currentEnergy.weightKg === biometrics.targetWeightKg
                      ? formatWeightKg(currentEnergy.weightKg)
                      : `${formatWeightKg(currentEnergy.weightKg)}→${formatWeightKg(biometrics.targetWeightKg)}`}
                    <Text style={styles.bioUnit}> kg</Text>
                  </Text>
                </View>
              </View>

              {biometrics.trainingStyles.length + (biometrics.sports?.length ?? 0) > 0 && (
                <View style={styles.styleChipsRow}>
                  {biometrics.trainingStyles.map((styleId) => (
                    <View key={styleId} style={styles.styleChip}>
                      <Text style={styles.styleChipText}>
                        {TRAINING_STYLE_LABELS[styleId] ?? styleId}
                      </Text>
                    </View>
                  ))}
                  {(biometrics.sports ?? []).map((sport) => (
                    <View key={sport} style={styles.styleChip}>
                      <Text style={styles.styleChipText}>{sport}</Text>
                    </View>
                  ))}
                </View>
              )}

              <View style={styles.planMetaFooter}>
                {biometrics.projectedDate ? (
                  <Text style={styles.bioNote}>
                    Est. target date: {biometrics.projectedDate}
                  </Text>
                ) : (
                  <Text style={styles.bioNote}>Steady maintenance plan</Text>
                )}

                <Pressable
                  onPress={() => {
                    playTap();
                    setPlanInfoModalOpen(true);
                  }}
                  hitSlop={8}
                  style={styles.infoPillBtn}
                >
                  <InfoCircleIcon size={12} color={colors.inkSecondary} />
                  <Text style={styles.infoPillText}>How it works</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <Text style={styles.emptyBioText}>
              Take 45 seconds to build a personalised plan for your daily calories, protein, hydration, and training focus.
            </Text>
          )}

          <Pressable
            onPress={handleRerunPlan}
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedSubtle]}
          >
            <RefreshIcon size={14} color={colors.ink} />
            <Text style={styles.secondaryBtnText}>{biometrics ? 'Update my plan' : 'Build my plan'}</Text>
          </Pressable>
        </View>

        {/* 5. Goals & Meal Reminders + Sounds & Haptics Card */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.proteinSoft }]}>
              <BellIcon size={17} color={colors.protein} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Goals &amp; meal reminders</Text>
              <Text style={styles.cardSub}>Daily targets, gentle nudges &amp; feedback</Text>
            </View>
          </View>

          <View style={styles.presetRow}>
            {(['cut', 'maintain', 'bulk'] as const).map((gm) => {
              const p = goalPreset(gm, goals, biometrics);
              const active = goalMode === gm;
              return (
                <Pressable
                  key={gm}
                  onPress={() => {
                    playTap();
                    setGoalMode(gm);
                    setKcalInput(String(p.kcal));
                    setProteinInput(String(p.protein));
                    setCarbsInput(String(p.carbs));
                    setFatInput(String(p.fat));
                  }}
                  style={[styles.goalChip, active && styles.goalChipActive]}
                >
                  <Text maxFontSizeMultiplier={1.15} style={[styles.goalChipLabel, active && styles.goalChipLabelActive]}>
                    {p.label}
                  </Text>
                  <Text maxFontSizeMultiplier={1.15} style={styles.goalChipSub}>{p.kcal.toLocaleString('en-SG')} kcal</Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.macroInputsGrid}>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>CALORIES</Text>
              <TextInput
                value={kcalInput}
                onChangeText={setKcalInput}
                keyboardType="number-pad"
                returnKeyType="done"
                style={styles.input}
              />
            </View>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>PROTEIN (G)</Text>
              <TextInput
                value={proteinInput}
                onChangeText={setProteinInput}
                keyboardType="number-pad"
                returnKeyType="done"
                style={styles.input}
              />
            </View>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>CARBS (G)</Text>
              <TextInput
                value={carbsInput}
                onChangeText={setCarbsInput}
                keyboardType="number-pad"
                returnKeyType="done"
                style={styles.input}
              />
            </View>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>FAT (G)</Text>
              <TextInput
                value={fatInput}
                onChangeText={setFatInput}
                keyboardType="number-pad"
                returnKeyType="done"
                style={styles.input}
              />
            </View>
          </View>

          <Pressable
            onPress={() => void handleSaveGoals()}
            disabled={savingGoals}
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
          >
            <CheckIcon size={15} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>{savingGoals ? 'Saving…' : 'Save goals'}</Text>
          </Pressable>

          <View style={styles.divider} />

          <View style={styles.remindersSection}>
            <View style={styles.remindersHeaderRow}>
              <Text style={styles.fieldLabel}>DAILY MEAL REMINDERS</Text>
              <Text style={styles.remindersHint}>Tap a time to adjust</Text>
            </View>
            {remindersBlocked ? (
              <Pressable onPress={() => void allowNotifications()} hitSlop={8} accessibilityRole="button">
                <Text style={styles.remindersBlocked}>
                  Notifications are off, so these won’t arrive. <Text style={styles.remindersBlockedLink}>Turn on</Text>
                </Text>
              </Pressable>
            ) : null}

            <View style={styles.remindersList}>
              {REMINDER_MEAL_ORDER.map((mealKey, idx) => {
                const cfg = goals.reminders[mealKey];
                const meta = mealTypeMeta[mealKey];
                const time24 = formatReminderTime24(cfg.hour, cfg.minute);
                const time12 = formatReminderTime12(cfg.hour, cfg.minute);
                const isExpanded = expandedReminder === mealKey;
                const presets = REMINDER_PRESETS[mealKey];

                return (
                  <View key={mealKey}>
                    {idx > 0 && <View style={styles.reminderHairline} />}
                    <View style={styles.reminderRow}>
                      <View style={styles.reminderMetaCol}>
                        <View style={styles.reminderTitleRow}>
                          <View
                            style={[
                              styles.reminderDot,
                              {
                                backgroundColor: cfg.enabled
                                  ? meta.accentColor
                                  : colors.borderStrong,
                              },
                            ]}
                          />
                          <Text
                            style={[
                              styles.switchTitle,
                              !cfg.enabled && styles.reminderTitleMuted,
                            ]}
                            numberOfLines={1}
                            maxFontSizeMultiplier={1.35}
                          >
                            {meta.label}
                          </Text>
                        </View>
                        <Text style={styles.reminderSubText}>
                          {cfg.enabled ? `${time12} daily` : 'Paused'}
                        </Text>
                      </View>

                      <View style={styles.reminderControls}>
                        <Pressable
                          onPress={() => {
                            playTap();
                            setExpandedReminder((prev) =>
                              prev === mealKey ? null : mealKey,
                            );
                          }}
                          style={({ pressed }) => [
                            styles.timePill,
                            isExpanded && styles.timePillActive,
                            !cfg.enabled && !isExpanded && styles.timePillMuted,
                            pressed && styles.pressedSubtle,
                          ]}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: isExpanded }}
                          accessibilityLabel={`Edit ${meta.label} reminder time, currently ${time12}`}
                        >
                          <ClockIcon
                            size={12}
                            color={
                              isExpanded
                                ? colors.primaryDark
                                : cfg.enabled
                                  ? colors.inkSecondary
                                  : colors.inkMuted
                            }
                          />
                          <Text
                            style={[
                              styles.timePillText,
                              isExpanded && styles.timePillTextActive,
                              !cfg.enabled && !isExpanded && styles.timePillTextMuted,
                            ]}
                          >
                            {time24}
                          </Text>
                          <View
                            style={{
                              transform: [{ rotate: isExpanded ? '-90deg' : '90deg' }],
                            }}
                          >
                            <ChevronRightIcon
                              size={11}
                              color={
                                isExpanded ? colors.primaryDark : colors.inkMuted
                              }
                              strokeWidth={2.4}
                            />
                          </View>
                        </Pressable>

                        <Switch
                          accessibilityLabel={`${mealTypeMeta[mealKey].label} reminder`}
                          value={cfg.enabled}
                          onValueChange={(v) => void handleToggleReminder(mealKey, v)}
                          trackColor={{ false: colors.borderStrong, true: colors.primary }}
                          thumbColor="#FFFFFF"
                        />
                      </View>
                    </View>

                    {isExpanded && (
                      <View style={styles.reminderTray}>
                        <View style={styles.reminderStepperRow}>
                          <Pressable
                            onPress={() => void handleShiftReminderTime(mealKey, -15)}
                            style={({ pressed }) => [
                              styles.reminderStepCol,
                              pressed && styles.pressedSubtle,
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel={`Move ${meta.label} reminder 15 minutes earlier`}
                          >
                            <View style={styles.reminderStepBtn}>
                              <MinusIcon size={16} color={colors.ink} />
                            </View>
                            <Text style={styles.reminderStepCaption}>−15 min</Text>
                          </Pressable>

                          <View style={styles.reminderCenterTime}>
                            <Text style={styles.reminderBigTime}>{time24}</Text>
                            <Text style={styles.reminderBigTimeSub}>{time12}</Text>
                          </View>

                          <Pressable
                            onPress={() => void handleShiftReminderTime(mealKey, 15)}
                            style={({ pressed }) => [
                              styles.reminderStepCol,
                              pressed && styles.pressedSubtle,
                            ]}
                            accessibilityRole="button"
                            accessibilityLabel={`Move ${meta.label} reminder 15 minutes later`}
                          >
                            <View style={styles.reminderStepBtn}>
                              <PlusIcon size={16} color={colors.ink} />
                            </View>
                            <Text style={styles.reminderStepCaption}>+15 min</Text>
                          </Pressable>
                        </View>

                        <View style={styles.reminderPresetsWrap}>
                          <Text style={styles.reminderPresetsLabel}>QUICK PRESETS</Text>
                          <View style={styles.reminderPresetRow}>
                            {presets.map((preset) => {
                              const label = formatReminderTime24(
                                preset.hour,
                                preset.minute,
                              );
                              const active =
                                cfg.hour === preset.hour &&
                                cfg.minute === preset.minute;
                              return (
                                <Pressable
                                  key={label}
                                  onPress={() =>
                                    void handleSetReminderTime(
                                      mealKey,
                                      preset.hour,
                                      preset.minute,
                                    )
                                  }
                                  style={({ pressed }) => [
                                    styles.reminderPresetChip,
                                    active && styles.reminderPresetChipActive,
                                    pressed && styles.pressedSubtle,
                                  ]}
                                  accessibilityRole="button"
                                  accessibilityState={{ selected: active }}
                                >
                                  <Text
                                    style={[
                                      styles.reminderPresetText,
                                      active && styles.reminderPresetTextActive,
                                    ]}
                                  >
                                    {label}
                                  </Text>
                                </Pressable>
                              );
                            })}
                          </View>
                        </View>

                        {!cfg.enabled && (
                          <Text style={styles.reminderOffHint}>
                            Toggle the switch above to activate this daily nudge.
                          </Text>
                        )}
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
            <ReminderRow />
          </View>

          <View style={styles.divider} />

          <View style={styles.switchRow}>
            <View style={styles.soundLabelWrap}>
              <View style={styles.soundIconBadge}>
                <SoundIcon size={15} color={colors.ink} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.switchTitle}>Sounds &amp; vibration</Text>
                <Text style={styles.switchSub}>Celebratory chimes &amp; gentle taps</Text>
              </View>
            </View>
            <Switch
              accessibilityLabel="Sounds and vibration"
              value={soundEnabled}
              onValueChange={(v) => void handleToggleSound(v)}
              trackColor={{ false: colors.borderStrong, true: colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.switchRow}>
            <View style={styles.soundLabelWrap}>
              <View style={styles.soundIconBadge}>
                <WalletIcon size={15} color={colors.ink} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.switchTitle}>Track meal costs (S$)</Text>
                <Text style={styles.switchSub}>
                  Optional — log what each meal costs alongside calories
                </Text>
              </View>
            </View>
            <Switch
              accessibilityLabel="Track meal costs"
              value={expenseTrackingEnabled}
              onValueChange={(v) => void handleToggleExpenseTracking(v)}
              trackColor={{ false: colors.borderStrong, true: colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.switchRow}>
            <View style={styles.soundLabelWrap}>
              <View style={styles.soundIconBadge}>
                <PencilIcon size={15} color={colors.ink} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.switchTitle}>Track food by hand</Text>
                <Text style={styles.switchSub}>
                  Add food opens your food list instead of the camera. AI won’t guess anything.
                </Text>
              </View>
            </View>
            <Switch
              accessibilityLabel="Track food by hand"
              value={trackByHandEnabled}
              onValueChange={(v) => void handleToggleTrackByHand(v)}
              trackColor={{ false: colors.borderStrong, true: colors.primary }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        {/* 6. Your Privacy & Data Card (Simple, Reassuring, Zero Jargon) */}
        <View style={[styles.card, styles.privacyCard]}>
          <View style={styles.privacyHeaderRow}>
            <View style={styles.privacyShieldBadge}>
              <ShieldIcon size={18} color={colors.protein} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Your data stays yours</Text>
              <Text style={styles.privacyBadgeSub}>Private by design</Text>
            </View>
          </View>

          <Text style={styles.privacyBodyText}>
            Your meals, workouts and photos are saved on this phone. Vault photos are never sent anywhere. Kaki AI only gets what you send it, plus what it needs to answer, like your saved notes and that day’s meals.
          </Text>

          <Pressable
            onPress={() => {
              playTap();
              setPrivacyModalOpen(true);
            }}
            hitSlop={6}
            style={({ pressed }) => [styles.privacyLearnBtn, pressed && { opacity: 0.7 }]}
          >
            <InfoCircleIcon size={13} color={colors.protein} />
            <Text style={styles.privacyLearnText}>Learn how we protect you</Text>
          </Pressable>
          <View style={styles.dataRow}>
            <Pressable onPress={() => void handleExport('csv')} disabled={exportBusy !== null} style={[styles.secondaryBtn, styles.flex]} accessibilityRole="button">
              <Text style={styles.secondaryBtnText}>{exportBusy === 'csv' ? 'Exporting…' : 'Export meals'}</Text>
            </Pressable>
            <Pressable onPress={handleResetData} style={[styles.secondaryBtn, styles.flex]} accessibilityRole="button">
              <Text style={[styles.secondaryBtnText, { color: colors.danger }]}>Delete my data</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.sourcesCard}>
          <Text style={styles.cardTitle}>Where the numbers come from</Text>
          <Text style={styles.privacyBodyText}>
            Contains information from the Singapore Food Insights Database (SG FoodID), accessed on 21 Oct 2026 from the
            Health Promotion Board, made available under its terms of use. It is provided “as is”, with no warranty that
            it is accurate or complete. HPB does not endorse this app.
          </Text>
          <Text style={styles.privacyBodyText}>
            Restaurant items use figures the chains publish. Barcodes come from Open Food Facts (ODbL). Dishes marked
            “Estimate” are worked out from typical ingredients using HPB and USDA FoodData Central figures, and can be 20%
            or more away from the real dish.
          </Text>
          {[
            ['SG FoodID terms', 'https://pphtpc.hpb.gov.sg/web/sgfoodid'],
            ['Open Food Facts', 'https://world.openfoodfacts.org'],
            ['USDA FoodData Central', 'https://fdc.nal.usda.gov'],
          ].map(([label, url]) => (
            <Pressable key={url} onPress={() => void Linking.openURL(url)} hitSlop={4} style={styles.sourceLink} accessibilityRole="link">
              <Text style={styles.sourceLinkText}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {/* 7. SINGLE Collapsed-by-Default "Developer & Advanced" Accordion */}
        <View style={styles.devCard}>
          <Pressable
            onPress={() => {
              playTap();
              setDevExpanded((prev) => !prev);
            }}
            style={styles.devHeaderRow}
            accessibilityRole="button"
            accessibilityState={{ expanded: devExpanded }}
          >
            <View style={styles.devHeaderLeft}>
              <KeyIcon size={15} color={colors.inkMuted} />
              <View>
                <Text style={styles.devHeaderTitle}>Developer options</Text>
                <Text style={styles.devHeaderSub}>Your own AI plan, API keys and MCP</Text>
              </View>
            </View>
            <View
              style={{
                transform: [{ rotate: devExpanded ? '90deg' : '0deg' }],
              }}
            >
              <ChevronRightIcon size={16} color={colors.inkMuted} />
            </View>
          </Pressable>

          {devExpanded && (
            <View style={styles.devBody}>
              <View style={styles.divider} />
              <AiPlanCard />

              {/* Sub-section A: Developer API Keys */}
              <View style={styles.devSubsection}>
                <View style={styles.devSubHead}>
                  <KeyIcon size={15} color={colors.ink} />
                  <Text style={styles.devSubTitle}>Developer API Keys (BYOK)</Text>
                </View>

                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.switchTitle}>Developer BYOK Mode</Text>
                    <Text style={styles.switchSub}>
                      {ownPlanName
                        ? `Paused while your ${ownPlanName} plan is in use`
                        : `All keys stay strictly in device ${keystoreName()}`}
                    </Text>
                  </View>
                  <Switch
                    accessibilityLabel="Developer mode"
                    value={devModeSwitch}
                    disabled={Boolean(ownPlanName)}
                    onValueChange={(v) => {
                      setDevModeSwitch(v);
                      void saveDeveloperByok({ developerModeEnabled: v });
                    }}
                    trackColor={{ false: colors.borderStrong, true: colors.primary }}
                    thumbColor="#FFFFFF"
                  />
                </View>

                {showByokControls ? (
                <>
                <Text style={styles.fieldLabel}>PREFERRED AI ENGINE</Text>
                <View style={styles.engineChipsRow}>
                  {(
                    [
                      { id: 'gemini_byok', label: 'Gemini' },
                      { id: 'openrouter_paid', label: 'OpenRouter' },
                      { id: 'deepseek_byok', label: 'DeepSeek' },
                      { id: 'local_heuristic', label: 'Offline' },
                    ] as Array<{ id: AiProviderMode; label: string }>
                  ).map((opt) => {
                    const active = selectedMode === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => void handleSelectEngine(opt.id)}
                        style={[styles.engineChip, active && styles.engineChipActive]}
                      >
                        <Text
                          style={[
                            styles.engineChipText,
                            active && styles.engineChipTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {/* Gemini Free Key (gemini-3.5-flash-lite) */}
                <View style={styles.byokSection}>
                  <View style={styles.byokLabelRow}>
                    <Text style={styles.fieldLabel}>
                      GEMINI FREE KEY (GEMINI-3.5-FLASH-LITE)
                    </Text>
                    <Pressable onPress={() => setShowSecrets((s) => !s)} hitSlop={8}>
                      <View style={styles.toggleSecret}>
                        <EyeIcon size={13} color={colors.inkMuted} />
                        <Text style={styles.toggleSecretText}>
                          {showSecrets ? 'Hide' : 'Show'}
                        </Text>
                      </View>
                    </Pressable>
                  </View>
                  <View style={styles.secretRow}>
                    <TextInput
                      value={geminiInput}
                      onChangeText={setGeminiInput}
                      placeholder="AIzaSy..."
                      placeholderTextColor={colors.inkMuted}
                      secureTextEntry={!showSecrets}
                      textContentType="oneTimeCode"
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[styles.input, { flex: 1 }]}
                    />
                    <Pressable
                      onPress={() => void handleTestByok('gemini')}
                      disabled={testingKey !== null}
                      style={styles.verifyBtn}
                    >
                      {testingKey === 'gemini' ? (
                        <ActivityIndicator size="small" color={colors.ink} />
                      ) : (
                        <Text style={styles.verifyBtnText}>Test</Text>
                      )}
                    </Pressable>
                  </View>
                  <Pressable
                    onPress={() => void Linking.openURL('https://aistudio.google.com/apikey')}
                    style={styles.guideLink}
                  >
                    <ExternalLinkIcon size={12} color={colors.primaryDark} />
                    <Text style={styles.guideLinkText}>Get free key at aistudio.google.com</Text>
                  </Pressable>
                </View>

                {/* OpenRouter API Key + Monthly Cap */}
                <View style={styles.byokSection}>
                  <View style={styles.byokLabelRow}>
                    <Text style={styles.fieldLabel}>OPENROUTER API KEY</Text>
                    <Text style={styles.usageCounter}>
                      {openRouterScansUsed} / {openRouterMonthlyCap} scans used (SGT)
                    </Text>
                  </View>
                  <View style={styles.secretRow}>
                    <TextInput
                      value={openRouterInput}
                      onChangeText={setOpenRouterInput}
                      placeholder="sk-or-..."
                      placeholderTextColor={colors.inkMuted}
                      secureTextEntry={!showSecrets}
                      textContentType="oneTimeCode"
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[styles.input, { flex: 1 }]}
                    />
                    <Pressable
                      onPress={() => void handleTestByok('openrouter')}
                      disabled={testingKey !== null}
                      style={styles.verifyBtn}
                    >
                      {testingKey === 'openrouter' ? (
                        <ActivityIndicator size="small" color={colors.ink} />
                      ) : (
                        <Text style={styles.verifyBtnText}>Test</Text>
                      )}
                    </Pressable>
                  </View>

                  <Text style={styles.fieldLabel}>MONTHLY SCAN CAP</Text>
                  <View style={styles.capRow}>
                    {OPENROUTER_CAP_OPTIONS.map((cap) => {
                      const active = capSelection === cap;
                      return (
                        <Pressable
                          key={cap}
                          onPress={() => {
                            playTap();
                            setCapSelection(cap);
                          }}
                          style={[styles.capChip, active && styles.capChipActive]}
                        >
                          <Text style={[styles.capChipText, active && styles.capChipTextActive]}>
                            {cap}/mo
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* DeepSeek API Key */}
                <View style={styles.byokSection}>
                  <Text style={styles.fieldLabel}>DEEPSEEK API KEY</Text>
                  <View style={styles.secretRow}>
                    <TextInput
                      value={deepseekInput}
                      onChangeText={setDeepseekInput}
                      placeholder="sk-..."
                      placeholderTextColor={colors.inkMuted}
                      secureTextEntry={!showSecrets}
                      textContentType="oneTimeCode"
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={[styles.input, { flex: 1 }]}
                    />
                    <Pressable
                      onPress={() => void handleTestByok('deepseek')}
                      disabled={testingKey !== null}
                      style={styles.verifyBtn}
                    >
                      {testingKey === 'deepseek' ? (
                        <ActivityIndicator size="small" color={colors.ink} />
                      ) : (
                        <Text style={styles.verifyBtnText}>Test</Text>
                      )}
                    </Pressable>
                  </View>
                </View>

                {keyStatus && (
                  <View
                    style={[
                      styles.statusBanner,
                      keyStatus.ok ? styles.statusOk : styles.statusErr,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusText,
                        { color: keyStatus.ok ? colors.protein : colors.danger },
                      ]}
                    >
                      {keyStatus.msg}
                    </Text>
                  </View>
                )}

                <Pressable
                  onPress={() => void handleSaveDeveloperKeys()}
                  style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedSubtle]}
                >
                  <ShieldIcon size={14} color={colors.ink} />
                  <Text style={styles.secondaryBtnText}>Save Keys to {keystoreName()}</Text>
                </Pressable>
                </>
                ) : null}
              </View>

              <View style={styles.divider} />

              {/* Sub-section B: AI connector (Claude / Cursor / Hermes) */}
              <View style={styles.devSubsection}>
                <View style={styles.devSubHead}>
                  <CodeIcon size={15} color={colors.fatDark} />
                  <View style={styles.flex}>
                    <Text style={styles.devSubTitle}>Use Otterly Fit from Claude or another AI</Text>
                    <Text style={styles.devSubCaption}>
                      Works with a Claude subscription (Free, Pro or Max). ChatGPT Plus and Pro do not support custom connectors yet.
                    </Text>
                  </View>
                </View>

                <View style={styles.tokenDisplay}>
                  <Text style={styles.devSubCaption}>Address</Text>
                  <Text style={styles.tokenValue} numberOfLines={Platform.OS === 'android' ? undefined : 1} selectable>
                    {HOSTED_CONVEX_MCP_URL}
                  </Text>
                  <View style={styles.tokenActions}>
                    <Pressable
                      onPress={() => void copyOrShareText(HOSTED_CONVEX_MCP_URL, 'Connector address')}
                      style={styles.smallBtn}
                      accessibilityRole="button"
                    >
                      <CopyIcon size={13} color={colors.primaryDark} />
                      <Text style={[styles.smallBtnText, { color: colors.primaryDark }]}>
                        Copy or send address
                      </Text>
                    </Pressable>
                  </View>
                </View>

                <View style={styles.tokenDisplay}>
                  <Text style={styles.devSubCaption}>Key</Text>
                  <Text style={styles.tokenValue} numberOfLines={Platform.OS === 'android' ? undefined : 1} selectable>
                    {providerState.mcpToken || 'Not turned on yet'}
                  </Text>
                  <View style={styles.tokenActions}>
                    <Pressable
                      onPress={() => {
                        void (async () => {
                          try {
                            await generateMcpToken();
                            playGoalComplete();
                          } catch (error) {
                            Alert.alert('No key made', error instanceof Error ? error.message : 'Please try again.');
                          }
                        })();
                      }}
                      style={styles.smallBtn}
                      accessibilityRole="button"
                    >
                      <RefreshIcon size={13} color={colors.ink} />
                      <Text style={styles.smallBtnText}>
                        {providerState.mcpToken ? 'New key' : 'Turn on'}
                      </Text>
                    </Pressable>
                    {providerState.mcpToken ? (
                      <Pressable
                        onPress={() => void copyOrShareText(providerState.mcpToken, 'Connector key')}
                        style={styles.smallBtn}
                        accessibilityRole="button"
                      >
                        <CopyIcon size={13} color={colors.primaryDark} />
                        <Text style={[styles.smallBtnText, { color: colors.primaryDark }]}>
                          Copy or send key
                        </Text>
                      </Pressable>
                    ) : null}
                    {providerState.mcpToken ? (
                      <Pressable onPress={handleTurnOffConnector} style={styles.smallBtn} accessibilityRole="button">
                        <Text style={[styles.smallBtnText, { color: colors.danger }]}>Turn off</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
                <Text style={styles.devSubCaption}>
                  {providerState.mcpToken
                    ? 'On. Your daily goals and the meals you log, edit or delete are copied to our server while this is on. Meals your AI logs, changes or deletes show up here. Making a new key cancels the old one.'
                    : 'Off. Turning this on copies your daily goals and the meals you log to our server while it is on, so your AI can read, add, change and delete meals.'}
                </Text>

                <View style={styles.mcpTabs}>
                  {(['claude', 'cursor', 'hermes'] as const).map((client) => {
                    const active = mcpClient === client;
                    const name =
                      client === 'claude' ? 'Claude' : client === 'cursor' ? 'Cursor' : 'Hermes';
                    return (
                      <Pressable
                        key={client}
                        onPress={() => {
                          playTap();
                          setMcpClient(client);
                        }}
                        style={[styles.mcpTab, active && styles.mcpTabActive]}
                      >
                        <Text style={[styles.mcpTabText, active && styles.mcpTabTextActive]}>
                          {name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {mcpClient === 'claude' ? (
                  <View style={styles.claudeSteps}>
                    <Text style={styles.devSubCaption}>1. Turn on the connector above, then copy the key or send it to your computer.</Text>
                    <Text style={styles.devSubCaption}>2. On claude.ai, open Customize &gt; Connectors (or Settings &gt; Connectors) and pick Add custom connector.</Text>
                    <Text style={styles.devSubCaption}>3. Paste the address above.</Text>
                    <Text style={styles.devSubCaption}>4. Choose API key, pick &quot;Authorization: Bearer&quot;, and paste the key.</Text>
                    <Text style={styles.devSubCaption}>5. Save, then ask Claude: &quot;log my lunch: chicken rice&quot;.</Text>
                  </View>
                ) : (
                  <>
                    <View style={styles.codeBlock}>
                      <Text style={styles.codeText} selectable>
                        {mcpSnippet}
                      </Text>
                    </View>

                    <Pressable
                      onPress={() =>
                        void copyOrShareText(mcpSnippet, `Otterly Fit ${mcpClient} MCP config`)
                      }
                      style={styles.secondaryBtn}
                    >
                      <CopyIcon size={14} color={colors.ink} />
                      <Text style={styles.secondaryBtnText}>Copy MCP Config</Text>
                    </Pressable>
                  </>
                )}
              </View>

              <View style={styles.divider} />

              {/* Sub-section C: Data Portability (JSON / CSV) */}
              <View style={styles.devSubsection}>
                <View style={styles.devSubHead}>
                  <DownloadIcon size={15} color={colors.ink} />
                  <View style={styles.flex}>
                    <Text style={styles.devSubTitle}>Data export</Text>
                    <Text style={styles.devSubCaption}>
                      Everything in your diary as a file
                    </Text>
                  </View>
                </View>

                <View style={styles.privacyNotice}>
                  <ShieldIcon size={14} color={colors.protein} />
                  <Text style={styles.privacyNoticeText}>
                    Physique Vault photos are strictly local and never included in JSON or CSV exports.
                  </Text>
                </View>

                <View style={styles.exportRow}>
                  <Pressable
                    onPress={() => void handleExport('json')}
                    disabled={exportBusy !== null}
                    style={[styles.secondaryBtn, { flex: 1 }]}
                  >
                    <DownloadIcon size={14} color={colors.ink} />
                    <Text style={styles.secondaryBtnText}>
                      {exportBusy === 'json' ? 'Exporting…' : 'Export JSON'}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleExport('csv')}
                    disabled={exportBusy !== null}
                    style={[styles.secondaryBtn, { flex: 1 }]}
                  >
                    <DownloadIcon size={14} color={colors.ink} />
                    <Text style={styles.secondaryBtnText}>
                      {exportBusy === 'csv' ? 'Exporting…' : 'Export CSV'}
                    </Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.divider} />

              {/* Sub-section D: AI Diagnostics Trace (hidden from normal users) */}
              <View style={styles.devSubsection}>
                <View style={styles.devSubHead}>
                  <ActivityPulseIcon size={15} color={colors.ink} />
                  <View style={styles.flex}>
                    <Text style={styles.devSubTitle}>AI Diagnostics Trace</Text>
                    <Text style={styles.devSubCaption}>
                      Last {Math.min(6, traceEntries.length)} of {traceEntries.length} recorded calls (keys &amp; images redacted)
                    </Text>
                  </View>
                </View>

                <View style={styles.traceActionsRow}>
                  <Pressable onPress={handleRefreshTraces} style={styles.smallBtn}>
                    <RefreshIcon size={13} color={colors.ink} />
                    <Text style={styles.smallBtnText}>Refresh</Text>
                  </Pressable>
                  <Pressable onPress={handleCopyTraces} style={styles.smallBtn}>
                    <CopyIcon size={13} color={colors.primaryDark} />
                    <Text style={[styles.smallBtnText, { color: colors.primaryDark }]}>
                      Copy Trace
                    </Text>
                  </Pressable>
                  <Pressable onPress={handleClearTraces} style={styles.smallBtn}>
                    <TrashIcon size={13} color={colors.danger} />
                    <Text style={[styles.smallBtnText, { color: colors.danger }]}>Clear</Text>
                  </Pressable>
                </View>

                {traceEntries.length === 0 ? (
                  <View style={styles.traceEmptyBox}>
                    <Text style={styles.traceEmptyText}>
                      No traces yet. Run a meal scan or coach message, then tap Refresh.
                    </Text>
                  </View>
                ) : (
                  <View style={styles.traceList}>
                    {traceEntries.slice(0, 6).map((entry) => {
                      const statusLabel =
                        entry.status === 'ok'
                          ? 'OK'
                          : entry.status === 'fallback'
                            ? 'FALLBACK'
                            : 'ERR';
                      const pillStyle =
                        entry.status === 'ok'
                          ? styles.tracePillOk
                          : entry.status === 'fallback'
                            ? styles.tracePillFallback
                            : styles.tracePillErr;
                      const pillTextStyle =
                        entry.status === 'ok'
                          ? styles.tracePillTextOk
                          : entry.status === 'fallback'
                            ? styles.tracePillTextFallback
                            : styles.tracePillTextErr;
                      return (
                        <View key={entry.id} style={styles.traceCard}>
                          <View style={styles.traceTopRow}>
                            <Text style={styles.traceOpText}>
                              {formatTraceTime(entry.timestampIso)} · {entry.operation}
                            </Text>
                            <View style={[styles.tracePill, pillStyle]}>
                              <Text style={[styles.tracePillText, pillTextStyle]}>
                                {statusLabel}
                              </Text>
                            </View>
                          </View>
                          <View style={styles.traceMetaRow}>
                            <Text style={styles.traceModelText} numberOfLines={1}>
                              {entry.model}
                            </Text>
                            <Text style={styles.traceDurationText}>
                              {formatTraceDuration(entry.durationMs)}
                              {entry.httpStatus !== undefined ? ` · HTTP ${entry.httpStatus}` : ''}
                            </Text>
                          </View>
                          {entry.errorMessage ? (
                            <Text style={styles.traceErrText} numberOfLines={2}>
                              {entry.errorMessage}
                            </Text>
                          ) : entry.note ? (
                            <Text style={styles.traceNoteText} numberOfLines={1}>
                              {entry.note}
                            </Text>
                          ) : null}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Plan Science Explainer Modal (only when user taps "How it works") */}
      <Modal
        visible={planInfoModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPlanInfoModalOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPlanInfoModalOpen(false)}
          />
          <View style={[styles.sheetContainer, { paddingBottom: Math.max(spacing.xl, insets.bottom + spacing.md) }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View style={styles.flex}>
                <Text style={styles.sheetEyebrow}>THE SCIENCE</Text>
                <Text style={styles.sheetTitle}>How your plan works</Text>
              </View>
              <Pressable
                onPress={() => {
                  playTap();
                  setPlanInfoModalOpen(false);
                }}
                style={styles.sheetCloseBtn}
                accessibilityLabel="Close plan explanation"
              >
                <XIcon size={18} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetBody}
            >
              <View style={styles.infoCard}>
                <Text style={styles.infoCardTitle}>Resting Burn (BMR)</Text>
                <Text style={styles.infoCardBody}>
                  Estimated using the Mifflin-St Jeor equation from your sex, age, height, and current weight — this is the energy your body uses just to keep running at rest.
                </Text>
              </View>
              <View style={styles.infoCard}>
                <Text style={styles.infoCardTitle}>Daily Burn (TDEE)</Text>
                <Text style={styles.infoCardBody}>
                  We multiply your resting burn by your weekly activity factor to estimate how many calories you burn across an average day including workouts.
                </Text>
              </View>
              <View style={styles.infoCard}>
                <Text style={styles.infoCardTitle}>Protein &amp; Safe Targets</Text>
                <Text style={styles.infoCardBody}>
                  Protein is set around 1.7–2.0 g per kg of body weight to support muscle recovery and keep you full, while safe minimum calorie floors protect your energy levels.
                </Text>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Plain-English Privacy Explainer Modal */}
      <Modal
        visible={privacyModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPrivacyModalOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPrivacyModalOpen(false)}
          />
          <View style={[styles.sheetContainer, { paddingBottom: Math.max(spacing.xl, insets.bottom + spacing.md) }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View style={styles.flex}>
                <Text style={styles.sheetEyebrow}>PRIVACY &amp; TRUST</Text>
                <Text style={styles.sheetTitle}>How we protect you</Text>
              </View>
              <Pressable
                onPress={() => {
                  playTap();
                  setPrivacyModalOpen(false);
                }}
                style={styles.sheetCloseBtn}
                accessibilityLabel="Close privacy details"
              >
                <XIcon size={18} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetBody}
            >
              <View style={styles.infoCard}>
                <Text style={styles.infoCardTitle}>Stored safely on your phone</Text>
                <Text style={styles.infoCardBody}>
                  Your meals and workouts are saved on your phone, and physique vault photos are never sent to us or to AI. What you read in from {healthPlatformName()} stays here too. When you use Kaki AI, it gets the photos and messages you send, plus what it needs to answer, like your saved notes and that day’s meals and workouts. Your age, height, weight and goal are sent when it writes your plan. Your meals are copied to our server only if you turn on the AI connector.
                </Text>
              </View>
              <View style={styles.infoCard}>
                <Text style={styles.infoCardTitle}>Your physique vault stays locked</Text>
                <Text style={styles.infoCardBody}>
                  Progress photos open only with {biometricShortCopy()}. They are never sent to our server or to AI, and never included in exports. Open the vault to see if they are left out of {phoneLabel()} backups.
                </Text>
              </View>
              <View style={styles.infoCard}>
                <Text style={styles.infoCardTitle}>No ads, no selling your data</Text>
                <Text style={styles.infoCardBody}>
                  We never sell your eating habits, weight trends, or personal photos to advertisers or third parties. You stay in complete control.
                </Text>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  dataRow: { flexDirection: 'row', gap: spacing.sm },
  sourcesCard: { backgroundColor: colors.surface, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.sm },
  sourceLink: { minHeight: 36, justifyContent: 'center' },
  sourceLinkText: { fontSize: 14, fontWeight: '600', color: colors.primaryDark },
  flex: {
    flex: 1,
  },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: 118,
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingBottom: 2,
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: colors.ink,
  },
  subtitle: {
    fontSize: 13,
    color: colors.inkMuted,
    fontWeight: '500',
    ...tabularNums,
  },
  planBadge: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  planBadgeActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  planBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  planBadgeTextActive: {
    color: colors.primaryDark,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.card,
  },
  proCard: {
    borderColor: colors.primaryBorder,
    backgroundColor: colors.surface,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  cardIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeadText: {
    flex: 1,
    gap: 1,
  },
  cardTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  cardSub: {
    fontSize: 12,
    color: colors.inkMuted,
  },

  /* Kaki Companion Card */

  /* Fair-use allowance bar */
  allowanceBox: {
    backgroundColor: colors.background,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 6,
  },
  allowanceHeader: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  allowanceLabel: {
    flexShrink: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.ink,
  },
  allowancePct: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.protein,
    ...tabularNums,
  },
  allowanceTrack: {
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  allowanceFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  allowanceHint: {
    fontSize: 11.5,
    color: colors.inkMuted,
  },

  /* Private Physique Vault Card */
  vaultCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.ink,
    borderRadius: radii.xl,
    paddingHorizontal: spacing.lg,
    paddingVertical: 16,
    ...shadows.elevated,
  },
  vaultCardPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  vaultIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(224, 82, 36, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(224, 82, 36, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vaultTextCol: {
    flex: 1,
    gap: 2,
  },
  vaultTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.2,
  },
  vaultSub: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.68)',
  },

  perksList: {
    gap: 7,
  },
  perkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  perkText: {
    flex: 1,
    fontSize: 13,
    color: colors.inkSecondary,
  },
  trialSubNote: {
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.inkMuted,
    textAlign: 'center',
    marginTop: -spacing.xs,
  },

  /* Personal Plan Card */
  bioMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 11,
  },
  bioCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  bioPipe: {
    width: 1,
    height: 24,
    backgroundColor: colors.divider,
  },
  bioLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: colors.inkMuted,
  },
  bioValue: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  bioUnit: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  styleChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  styleChip: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  styleChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  planMetaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  bioNote: {
    flex: 1,
    fontSize: 12,
    color: colors.inkMuted,
    ...tabularNums,
  },
  infoPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  infoPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  emptyBioText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },

  /* Forms & Buttons */
  fieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.inkMuted,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.ink,
    ...tabularNums,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 12.5,
    ...shadows.button,
  },
  btnPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.985 }],
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingVertical: 11,
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.ink,
  },
  pressedSubtle: {
    opacity: 0.72,
  },
  presetRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  goalChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: radii.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 1,
  },
  goalChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  goalChipLabel: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  goalChipLabelActive: {
    color: colors.primaryDark,
  },
  goalChipSub: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  macroInputsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: spacing.sm,
  },
  macroInputCell: {
    width: '48.5%',
    gap: 4,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  switchTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  switchSub: {
    fontSize: 12,
    color: colors.inkMuted,
    ...tabularNums,
  },
  remindersSection: {
    gap: spacing.sm,
  },
  remindersHeaderRow: {
    flexWrap: 'wrap',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  remindersBlocked: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary, paddingVertical: 4 },
  remindersBlockedLink: { fontWeight: '700', color: colors.primaryDark },
  remindersHint: {
    fontSize: 11.5,
    color: colors.inkMuted,
    fontWeight: '500',
  },
  remindersList: {
    gap: 2,
  },
  reminderHairline: {
    height: 1,
    backgroundColor: colors.divider,
    marginVertical: 6,
  },
  reminderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: 4,
  },
  reminderMetaCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  reminderTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  reminderDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  reminderTitleMuted: {
    color: colors.inkMuted,
  },
  reminderSubText: {
    fontSize: 12,
    color: colors.inkMuted,
    paddingLeft: 14,
    ...tabularNums,
  },
  reminderControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 0,
  },
  timePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  timePillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  timePillMuted: {
    opacity: 0.65,
  },
  timePillText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  timePillTextActive: {
    color: colors.primaryDark,
  },
  timePillTextMuted: {
    color: colors.inkMuted,
  },
  reminderTray: {
    marginTop: 8,
    marginBottom: 4,
    backgroundColor: colors.background,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  reminderStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
  },
  reminderStepCol: {
    alignItems: 'center',
    gap: 4,
  },
  reminderStepBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  reminderStepCaption: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  reminderCenterTime: {
    alignItems: 'center',
    gap: 1,
  },
  reminderBigTime: {
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: colors.ink,
    ...tabularNums,
  },
  reminderBigTimeSub: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  reminderPresetsWrap: {
    gap: 6,
  },
  reminderPresetsLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.inkMuted,
  },
  reminderPresetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  reminderPresetChip: {
    flexGrow: 1,
    minWidth: 54,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reminderPresetChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  reminderPresetText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  reminderPresetTextActive: {
    color: colors.inkInverse,
    fontWeight: '700',
  },
  reminderOffHint: {
    fontSize: 11.5,
    color: colors.inkMuted,
    textAlign: 'center',
  },
  soundLabelWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  soundIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Your Privacy & Data Card */
  privacyCard: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
    gap: spacing.sm + 2,
  },
  privacyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  privacyShieldBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyBadgeSub: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.protein,
  },
  privacyBodyText: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: colors.ink,
  },
  privacyLearnBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: 2,
  },
  privacyLearnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.protein,
  },

  /* Collapsed-by-default Developer & Advanced Accordion */
  devCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  devHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
  },
  devHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  devHeaderTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  devHeaderSub: {
    fontSize: 11.5,
    color: colors.inkMuted,
  },
  devBody: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.lg,
  },
  devSubsection: {
    gap: spacing.md,
  },
  devSubHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  devSubTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  devSubCaption: {
    fontSize: 11.5,
    color: colors.inkMuted,
  },
  engineChipsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  engineChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  engineChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  engineChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  engineChipTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  byokSection: {
    gap: 6,
  },
  byokLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  toggleSecret: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  toggleSecretText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  usageCounter: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primaryDark,
    ...tabularNums,
  },
  secretRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  verifyBtn: {
    minWidth: 56,
    height: 41,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifyBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.ink,
  },
  capRow: {
    flexDirection: 'row',
    gap: 6,
  },
  capChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  capChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  capChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  capChipTextActive: {
    color: colors.inkInverse,
    fontWeight: '700',
  },
  guideLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: 1,
  },
  guideLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  statusBanner: {
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    borderWidth: 1,
  },
  statusOk: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  statusErr: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerBorder,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  tokenDisplay: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  tokenValue: {
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: colors.ink,
  },
  tokenActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  mcpTabs: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  mcpTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: radii.sm,
  },
  mcpTabActive: {
    backgroundColor: colors.surfaceSubtle,
    ...shadows.soft,
  },
  mcpTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  mcpTabTextActive: {
    color: colors.ink,
    fontWeight: '700',
  },
  claudeSteps: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: 6,
  },
  codeBlock: {
    backgroundColor: '#1C1917',
    borderRadius: radii.md,
    padding: spacing.md,
  },
  codeText: {
    fontSize: 11,
    lineHeight: 16,
    color: '#F5EFE6',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  privacyNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
  },
  privacyNoticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.protein,
    fontWeight: '600',
  },
  exportRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  healthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  resetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radii.md,
    paddingVertical: 11,
  },
  resetBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.danger,
  },
  traceActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  traceEmptyBox: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  traceEmptyText: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkMuted,
  },
  traceList: {
    gap: 6,
  },
  traceCard: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    gap: 3,
  },
  traceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  traceOpText: {
    fontSize: 11,
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: colors.inkSecondary,
    flexShrink: 1,
  },
  tracePill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  tracePillOk: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  tracePillFallback: {
    backgroundColor: colors.warningSoft,
    borderColor: colors.warningBorder,
  },
  tracePillErr: {
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerBorder,
  },
  tracePillText: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  tracePillTextOk: {
    color: colors.protein,
  },
  tracePillTextFallback: {
    color: colors.warning,
  },
  tracePillTextErr: {
    color: colors.danger,
  },
  traceMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  traceModelText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    color: colors.ink,
  },
  traceDurationText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
    ...tabularNums,
  },
  traceErrText: {
    fontSize: 11,
    lineHeight: 15,
    color: colors.danger,
  },
  traceNoteText: {
    fontSize: 11,
    lineHeight: 15,
    color: colors.inkMuted,
  },

  /* Bottom Sheet Explainer Modals */
  sheetBackdrop: {
    flex: 1,
    backgroundColor: colors.scrimMedium,
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    maxHeight: '78%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginBottom: spacing.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sheetEyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.0,
    color: colors.primaryDark,
  },
  sheetTitle: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.ink,
    marginTop: 2,
  },
  sheetCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: {
    gap: spacing.sm + 2,
    paddingBottom: spacing.lg,
  },
  infoCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 5,
  },
  infoCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  infoCardBody: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
});
