import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import {
  BellIcon,
  CheckIcon,
  ChevronRightIcon,
  CodeIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  EyeIcon,
  FlameIcon,
  HeartIcon,
  KeyIcon,
  MinusIcon,
  PlusIcon,
  RefreshIcon,
  ShieldIcon,
  SparklesIcon,
  TargetIcon,
  TrashIcon,
  XIcon,
} from '../components/AppIcons';
import {
  getMascotEvolution,
  KakiMascot,
  MascotEvolutionModal,
} from '../components/KakiMascot';
import { useApp } from '../context/AppContext';
import {
  clearAiTraces,
  formatAiTracesForCopy,
  getAiTraces,
  type AiTraceEntry,
} from '../services/aiTrace';
import { buildAppleHealthPayload } from '../services/exportData';
import {
  getSoundEnabled,
  playGoalComplete,
  playStreakEvolve,
  playTap,
  setSoundEnabled,
} from '../services/feedback';
import { scheduleMealReminders } from '../services/notifications';
import {
  testGeminiApiKey,
  testOpenRouterApiKey,
  type SubscriptionPlan,
} from '../services/secureKeys';
import { colors, mealTypeMeta, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type {
  AiProviderMode,
  DailyGoals,
  MealReminderConfig,
  TrainingStyle,
} from '../types';

export interface SettingsScreenProps {
  onRerunOnboarding?: () => void;
  onOpenPhysique?: () => void;
}

type McpClientTab = 'claude' | 'cursor' | 'hermes';
type BillingChoice = 'annual' | 'monthly';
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

const GOAL_PRESETS: Record<
  DailyGoals['goalMode'],
  { label: string; kcal: number; protein: number; carbs: number; fat: number }
> = {
  cut: { label: 'Lose Fat', kcal: 1750, protein: 145, carbs: 175, fat: 52 },
  maintain: { label: 'Maintain', kcal: 2050, protein: 140, carbs: 225, fat: 65 },
  bulk: { label: 'Gain Muscle', kcal: 2550, protein: 165, carbs: 310, fat: 72 },
};

const TRAINING_STYLE_LABELS: Record<TrainingStyle, string> = {
  gym: 'Gym',
  running: 'Running',
  hyrox: 'HYROX',
  bft: 'BFT',
  revel: 'Revel',
  ippt: 'IPPT',
};

const PLAN_BADGE_LABELS: Record<SubscriptionPlan, string> = {
  none: 'Free',
  trial: '3-Day Trial',
  pro_monthly: 'Pro Monthly',
  pro_annual: 'Pro Annual',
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
  const {
    providerState,
    goals,
    todaySummary,
    biometrics,
    streakDays,
    subscriptionPlan,
    developerModeEnabled,
    openRouterKey,
    openRouterMonthlyCap,
    openRouterScansUsed,
    cloudUsage,
    ensureAndSyncCloudSession,
    refreshCloudUsage,
    mascotStyle,
    setMascotStyle,
    mascotUpgrade,
    setMascotUpgrade,
    expenseTrackingEnabled,
    setExpenseTrackingEnabled,
    saveGoals,
    saveProviderSettings,
    saveSubscriptionPlan,
    saveDeveloperByok,
    openOnboardingModal,
    generateMcpToken,
    exportDataJson,
    exportDataCsv,
    resetAllLocalData,
  } = useApp();

  // Mascot evolution modal
  const [evolutionModalOpen, setEvolutionModalOpen] = useState(false);

  // Plain-English info modals
  const [planInfoModalOpen, setPlanInfoModalOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);

  // Subscription & live cloud trial status
  const [billing, setBilling] = useState<BillingChoice>(
    subscriptionPlan === 'pro_monthly' ? 'monthly' : 'annual',
  );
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
  const [mcpClient, setMcpClient] = useState<McpClientTab>('claude');
  const [healthPreviewOpen, setHealthPreviewOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState<'json' | 'csv' | null>(null);
  const [selectedMode, setSelectedMode] = useState<AiProviderMode>(providerState.preferredMode);
  const [devModeSwitch, setDevModeSwitch] = useState<boolean>(developerModeEnabled);
  const [geminiInput, setGeminiInput] = useState(providerState.geminiKey);
  const [openRouterInput, setOpenRouterInput] = useState(openRouterKey);
  const [capSelection, setCapSelection] = useState<number>(openRouterMonthlyCap);
  const [deepseekInput, setDeepseekInput] = useState(providerState.deepseekKey);
  const [showSecrets, setShowSecrets] = useState(false);
  const [testingKey, setTestingKey] = useState<'gemini' | 'openrouter' | 'deepseek' | null>(null);
  const [keyStatus, setKeyStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const evolution = useMemo(
    () => getMascotEvolution(streakDays, mascotStyle),
    [streakDays, mascotStyle],
  );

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
    const endpoint = providerState.supabaseUrl
      ? `${providerState.supabaseUrl.replace(/\/$/, '')}/mcp`
      : HOSTED_CONVEX_MCP_URL;

    if (mcpClient === 'hermes') {
      return JSON.stringify(
        {
          mcp_servers: {
            caloriekaki: {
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
          caloriekaki: {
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
  }, [mcpClient, activeToken, providerState.supabaseUrl]);

  const healthPreviewJson = useMemo(() => {
    const sampleMeal = todaySummary.meals[0];
    if (!sampleMeal) return '';
    return JSON.stringify(buildAppleHealthPayload(sampleMeal), null, 2);
  }, [todaySummary.meals]);

  const isTrialActive =
    subscriptionPlan === 'trial' || Boolean(cloudUsage?.trialActive && subscriptionPlan === 'none');
  const isPaidPro =
    subscriptionPlan === 'pro_annual' || subscriptionPlan === 'pro_monthly';
  const isProActive = isTrialActive || isPaidPro;

  const allowancePct = useMemo(() => {
    if (!cloudUsage || cloudUsage.spendCapUsd <= 0) return 100;
    return Math.max(
      0,
      Math.min(100, Math.round((cloudUsage.remainingUsd / cloudUsage.spendCapUsd) * 100)),
    );
  }, [cloudUsage]);

  const handleActivatePlan = async () => {
    setSavingPlan(true);
    try {
      const targetPlan: SubscriptionPlan =
        subscriptionPlan === 'none' || subscriptionPlan === 'byok_dev'
          ? 'trial'
          : billing === 'annual'
            ? 'pro_annual'
            : 'pro_monthly';

      if (targetPlan === 'trial') {
        playStreakEvolve();
        await ensureAndSyncCloudSession();
      } else {
        playGoalComplete();
      }

      await saveSubscriptionPlan(targetPlan);
      Alert.alert(
        targetPlan === 'trial' ? '3-Day Free Trial Started' : 'Plan Updated',
        targetPlan === 'trial'
          ? `Your 3-day free trial is active with AI meal scans and coaching included, then ${billing === 'annual' ? 'S$39.98/yr' : 'S$4.98/mo'}.`
          : `Active plan updated to ${PLAN_BADGE_LABELS[targetPlan]}.`,
      );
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
        caloriesKcal: Math.max(800, Number.parseInt(kcalInput, 10) || goals.caloriesKcal),
        proteinG: Math.max(20, Number.parseInt(proteinInput, 10) || goals.proteinG),
        carbsG: Math.max(20, Number.parseInt(carbsInput, 10) || goals.carbsG),
        fatG: Math.max(15, Number.parseInt(fatInput, 10) || goals.fatG),
      };
      await saveGoals(next, { syncReminders: true });
      playGoalComplete();
      Alert.alert('Goals Updated', 'Your daily targets and meal reminders are saved.');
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
    void scheduleMealReminders(updatedReminders);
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
    } catch (err) {
      Alert.alert('Export failed', err instanceof Error ? err.message : 'Could not export file.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleResetData = () => {
    Alert.alert(
      'Reset all local data?',
      'This deletes your logged meals, workouts, habits, biometrics, and Keychain API keys from this device. Export JSON first if you want a backup.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset Everything',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              await resetAllLocalData();
              playTap();
              Alert.alert('Cleared', 'All local CalorieKaki data has been reset.');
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
    setKeyStatus({ ok: true, msg: 'Keys & monthly cap saved securely to device Keychain.' });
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
            msg: 'Gemini key (gemini-3.5-flash-lite) verified & stored in Keychain.',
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
          setKeyStatus({ ok: true, msg: 'DeepSeek key verified & stored in Keychain.' });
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
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Profile</Text>
            <Text style={styles.subtitle}>
              {evolution.current.name} · {streakDays} day streak
            </Text>
          </View>
          <View style={[styles.planBadge, (isProActive || cloudUsage?.trialActive) && styles.planBadgeActive]}>
            <Text style={[styles.planBadgeText, (isProActive || cloudUsage?.trialActive) && styles.planBadgeTextActive]}>
              {subscriptionPlan === 'none' && cloudUsage?.trialActive
                ? 'Trial'
                : PLAN_BADGE_LABELS[subscriptionPlan]}
            </Text>
          </View>
        </View>

        {/* 1. Kaki Companion Card */}
        <View style={styles.card}>
          <View style={styles.companionTopRow}>
            <View
              style={[
                styles.companionAvatarBox,
                {
                  backgroundColor: evolution.current.badgeBg,
                  borderColor: `${evolution.current.accentColor}40`,
                },
              ]}
            >
              <KakiMascot
                streakDays={streakDays}
                style={mascotStyle}
                upgrade={mascotUpgrade}
                mood="happy"
                size={56}
              />
            </View>

            <View style={styles.companionInfo}>
              <View style={styles.companionTitleRow}>
                <Text style={styles.companionName}>{evolution.current.name}</Text>
                <View style={styles.streakPill}>
                  <FlameIcon size={12} color={colors.primary} />
                  <Text style={styles.streakPillText}>{streakDays}d</Text>
                </View>
              </View>
              <Text style={styles.companionSub}>
                Stage {evolution.current.stage} of 5 ·{' '}
                {evolution.next
                  ? `${evolution.daysToNext} ${evolution.daysToNext === 1 ? 'day' : 'days'} to ${evolution.next.name}`
                  : 'Max evolution reached'}
              </Text>
              <View style={styles.companionBarTrack}>
                <View
                  style={[
                    styles.companionBarFill,
                    {
                      width: `${evolution.progressPct}%`,
                      backgroundColor: evolution.current.accentColor,
                    },
                  ]}
                />
              </View>
            </View>
          </View>

          <Pressable
            onPress={() => {
              playTap();
              setEvolutionModalOpen(true);
            }}
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedSubtle]}
          >
            <SparklesIcon size={14} color={colors.ink} />
            <Text style={styles.secondaryBtnText}>View Evolutions</Text>
          </Pressable>
        </View>

        {/* 2. CalorieKaki Pro / 3-Day Free Trial Card */}
        <View style={[styles.card, styles.proCard]}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.primarySoft }]}>
              <SparklesIcon size={17} color={colors.primaryDark} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>
                {isTrialActive ? '3-Day Free Trial Active' : 'CalorieKaki Pro'}
              </Text>
              <Text style={styles.cardSub}>
                {isTrialActive
                  ? `${cloudUsage ? formatTrialDaysRemaining(cloudUsage.trialExpiresAt) : 'Included with your free trial'}`
                  : isPaidPro
                    ? `${PLAN_BADGE_LABELS[subscriptionPlan]} · Smart meal scans & coaching active`
                    : '3-day free trial · Ready right away'}
              </Text>
            </View>
          </View>

          {isProActive && (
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
                'Smart coaching plus Gym, HYROX, BFT & IPPT tracking',
              ].map((perk) => (
                <View key={perk} style={styles.perkRow}>
                  <CheckIcon size={13} color={colors.protein} strokeWidth={2.6} />
                  <Text style={styles.perkText}>{perk}</Text>
                </View>
              ))}
            </View>
          )}

          <View style={styles.planGrid}>
            <Pressable
              onPress={() => {
                playTap();
                setBilling('annual');
              }}
              style={[styles.planOption, billing === 'annual' && styles.planOptionActive]}
            >
              <View style={styles.planOptionTop}>
                <Text
                  style={[
                    styles.planOptionTitle,
                    billing === 'annual' && styles.planOptionTitleActive,
                  ]}
                >
                  Annual
                </Text>
                <View style={styles.saveTag}>
                  <Text style={styles.saveTagText}>−33%</Text>
                </View>
              </View>
              <Text style={styles.planOptionPrice}>
                S$39.98<Text style={styles.planOptionUnit}>/yr</Text>
              </Text>
              <Text style={styles.planOptionSub}>S$3.33 / mo</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                playTap();
                setBilling('monthly');
              }}
              style={[styles.planOption, billing === 'monthly' && styles.planOptionActive]}
            >
              <View style={styles.planOptionTop}>
                <Text
                  style={[
                    styles.planOptionTitle,
                    billing === 'monthly' && styles.planOptionTitleActive,
                  ]}
                >
                  Monthly
                </Text>
              </View>
              <Text style={styles.planOptionPrice}>
                S$4.98<Text style={styles.planOptionUnit}>/mo</Text>
              </Text>
              <Text style={styles.planOptionSub}>Cancel anytime</Text>
            </Pressable>
          </View>

          <Pressable
            onPress={() => void handleActivatePlan()}
            disabled={savingPlan}
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
          >
            {savingPlan ? (
              <ActivityIndicator size="small" color={colors.inkInverse} />
            ) : (
              <Text style={styles.primaryBtnText}>
                {isProActive
                  ? `Choose ${billing === 'annual' ? 'Annual (S$39.98/yr)' : 'Monthly (S$4.98/mo)'}`
                  : 'Start 3-Day Free Trial'}
              </Text>
            )}
          </Pressable>

          {!isProActive && (
            <Text style={styles.trialSubNote}>
              No payment now · Free for 3 days, then S$39.98/yr or S$4.98/mo
            </Text>
          )}
        </View>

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
              <Text style={styles.vaultTitle}>Private Physique Vault</Text>
              <Text style={styles.vaultSub}>
                Protected by Face ID · Never leaves your phone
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
              <Text style={styles.cardTitle}>Your Personal Plan</Text>
              <Text style={styles.cardSub}>
                {biometrics
                  ? `${Math.round(goals.caloriesKcal).toLocaleString('en-SG')} kcal daily target · Saved on your phone`
                  : 'Set up your daily energy & macro targets'}
              </Text>
            </View>
          </View>

          {biometrics ? (
            <>
              <View style={styles.bioMetricsRow}>
                <View style={styles.bioCell}>
                  <Text style={styles.bioLabel}>RESTING BURN</Text>
                  <Text style={styles.bioValue}>
                    {Math.round(biometrics.bmrKcal).toLocaleString('en-SG')}
                  </Text>
                </View>
                <View style={styles.bioPipe} />
                <View style={styles.bioCell}>
                  <Text style={styles.bioLabel}>DAILY BURN</Text>
                  <Text style={styles.bioValue}>
                    {Math.round(biometrics.tdeeKcal).toLocaleString('en-SG')}
                  </Text>
                </View>
                <View style={styles.bioPipe} />
                <View style={styles.bioCell}>
                  <Text style={styles.bioLabel}>WEIGHT</Text>
                  <Text style={styles.bioValue}>
                    {biometrics.currentWeightKg}→{biometrics.targetWeightKg}
                    <Text style={styles.bioUnit}> kg</Text>
                  </Text>
                </View>
              </View>

              {biometrics.trainingStyles.length > 0 && (
                <View style={styles.styleChipsRow}>
                  {biometrics.trainingStyles.map((styleId) => (
                    <View key={styleId} style={styles.styleChip}>
                      <Text style={styles.styleChipText}>
                        {TRAINING_STYLE_LABELS[styleId] ?? styleId}
                      </Text>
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
            <Text style={styles.secondaryBtnText}>Update My Plan</Text>
          </Pressable>
        </View>

        {/* 5. Goals & Meal Reminders + Sounds & Haptics Card */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.proteinSoft }]}>
              <BellIcon size={17} color={colors.protein} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Goals &amp; Meal Reminders</Text>
              <Text style={styles.cardSub}>Daily targets, gentle nudges &amp; feedback</Text>
            </View>
          </View>

          <View style={styles.presetRow}>
            {(['cut', 'maintain', 'bulk'] as const).map((gm) => {
              const p = GOAL_PRESETS[gm];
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
                  <Text style={[styles.goalChipLabel, active && styles.goalChipLabelActive]}>
                    {p.label}
                  </Text>
                  <Text style={styles.goalChipSub}>{p.kcal} kcal</Text>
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
                style={styles.input}
              />
            </View>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>PROTEIN (G)</Text>
              <TextInput
                value={proteinInput}
                onChangeText={setProteinInput}
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>CARBS (G)</Text>
              <TextInput
                value={carbsInput}
                onChangeText={setCarbsInput}
                keyboardType="number-pad"
                style={styles.input}
              />
            </View>
            <View style={styles.macroInputCell}>
              <Text style={styles.fieldLabel}>FAT (G)</Text>
              <TextInput
                value={fatInput}
                onChangeText={setFatInput}
                keyboardType="number-pad"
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
            <Text style={styles.primaryBtnText}>{savingGoals ? 'Saving…' : 'Save Goals'}</Text>
          </Pressable>

          <View style={styles.divider} />

          <View style={styles.remindersSection}>
            <View style={styles.remindersHeaderRow}>
              <Text style={styles.fieldLabel}>DAILY MEAL REMINDERS</Text>
              <Text style={styles.remindersHint}>Tap a time to adjust</Text>
            </View>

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
          </View>

          <View style={styles.divider} />

          <View style={styles.switchRow}>
            <View style={styles.soundLabelWrap}>
              <View style={styles.soundIconBadge}>
                <SoundIcon size={15} color={colors.ink} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.switchTitle}>Sound Effects &amp; Haptics</Text>
                <Text style={styles.switchSub}>Celebratory chimes &amp; gentle taps</Text>
              </View>
            </View>
            <Switch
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
                <Text style={styles.switchTitle}>Track Meal Expenses (S$)</Text>
                <Text style={styles.switchSub}>
                  Optional — log what each meal costs alongside calories
                </Text>
              </View>
            </View>
            <Switch
              value={expenseTrackingEnabled}
              onValueChange={(v) => void handleToggleExpenseTracking(v)}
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
            Your meals and workouts are saved on your phone, and private Physique Vault photos never leave your device. Only the food photos or chat questions you send to Kaki AI are processed to calculate calories.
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
                <Text style={styles.devHeaderTitle}>Developer &amp; Advanced</Text>
                <Text style={styles.devHeaderSub}>Optional power-user settings</Text>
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
                      All keys stay strictly in device Keychain / Keystore
                    </Text>
                  </View>
                  <Switch
                    value={devModeSwitch}
                    onValueChange={(v) => {
                      setDevModeSwitch(v);
                      void saveDeveloperByok({ developerModeEnabled: v });
                    }}
                    trackColor={{ false: colors.borderStrong, true: colors.primary }}
                    thumbColor="#FFFFFF"
                  />
                </View>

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
                  <Text style={styles.secondaryBtnText}>Save Keys to Keychain</Text>
                </Pressable>
              </View>

              <View style={styles.divider} />

              {/* Sub-section B: Hosted Convex MCP Server & Token */}
              <View style={styles.devSubsection}>
                <View style={styles.devSubHead}>
                  <CodeIcon size={15} color={colors.fatDark} />
                  <View style={styles.flex}>
                    <Text style={styles.devSubTitle}>Hosted Convex MCP Server &amp; Token</Text>
                    <Text style={styles.devSubCaption} numberOfLines={1}>
                      {HOSTED_CONVEX_MCP_URL}
                    </Text>
                  </View>
                </View>

                <View style={styles.tokenDisplay}>
                  <Text style={styles.tokenValue} numberOfLines={1} selectable>
                    {providerState.mcpToken || 'No token generated yet'}
                  </Text>
                  <View style={styles.tokenActions}>
                    <Pressable
                      onPress={() => {
                        void (async () => {
                          await generateMcpToken();
                          playGoalComplete();
                        })();
                      }}
                      style={styles.smallBtn}
                    >
                      <RefreshIcon size={13} color={colors.ink} />
                      <Text style={styles.smallBtnText}>
                        {providerState.mcpToken ? 'Rotate' : 'Generate'}
                      </Text>
                    </Pressable>
                    {providerState.mcpToken ? (
                      <Pressable
                        onPress={() => void copyOrShareText(providerState.mcpToken, 'MCP Token')}
                        style={styles.smallBtn}
                      >
                        <CopyIcon size={13} color={colors.primaryDark} />
                        <Text style={[styles.smallBtnText, { color: colors.primaryDark }]}>
                          Copy
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>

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

                <View style={styles.codeBlock}>
                  <Text style={styles.codeText} selectable>
                    {mcpSnippet}
                  </Text>
                </View>

                <Pressable
                  onPress={() =>
                    void copyOrShareText(mcpSnippet, `CalorieKaki ${mcpClient} MCP config`)
                  }
                  style={styles.secondaryBtn}
                >
                  <CopyIcon size={14} color={colors.ink} />
                  <Text style={styles.secondaryBtnText}>Copy MCP Config</Text>
                </Pressable>
              </View>

              <View style={styles.divider} />

              {/* Sub-section C: Data Portability (JSON / CSV / HealthKit / Reset) */}
              <View style={styles.devSubsection}>
                <View style={styles.devSubHead}>
                  <DownloadIcon size={15} color={colors.ink} />
                  <View style={styles.flex}>
                    <Text style={styles.devSubTitle}>Data Export &amp; Reset</Text>
                    <Text style={styles.devSubCaption}>
                      Export local SQLite logs or preview HealthKit payloads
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

                <Pressable
                  onPress={() => {
                    playTap();
                    setHealthPreviewOpen((v) => !v);
                  }}
                  style={styles.healthRow}
                >
                  <HeartIcon size={16} color={colors.danger} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.switchTitle}>Apple HealthKit Preview</Text>
                    <Text style={styles.switchSub}>
                      {healthPreviewOpen
                        ? 'Tap to hide payload'
                        : 'Inspect DietaryEnergyConsumed payload'}
                    </Text>
                  </View>
                </Pressable>

                {healthPreviewOpen && (
                  <View style={styles.codeBlock}>
                    <Text style={styles.codeText} selectable>
                      {healthPreviewJson ||
                        'Log at least one meal to preview the HealthKit DietaryEnergyConsumed & macros payload.'}
                    </Text>
                  </View>
                )}

                <Pressable onPress={handleResetData} style={styles.resetBtn}>
                  <TrashIcon size={14} color={colors.danger} />
                  <Text style={styles.resetBtnText}>Reset Local Data</Text>
                </Pressable>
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

      {/* Mascot Evolution Showcase Modal */}
      <MascotEvolutionModal
        visible={evolutionModalOpen}
        streakDays={streakDays}
        style={mascotStyle}
        upgrade={mascotUpgrade}
        onSelectStyle={(next) => {
          playTap();
          void setMascotStyle(next);
        }}
        onSelectUpgrade={(next) => {
          playTap();
          void setMascotUpgrade(next);
        }}
        onClose={() => setEvolutionModalOpen(false)}
      />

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
          <View style={styles.sheetContainer}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View>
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
          <View style={styles.sheetContainer}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View>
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
                  Your meals and workouts are saved on your phone, and private Physique Vault photos never leave your device. Only the food photos or chat questions you send to Kaki AI are processed to calculate calories.
                </Text>
              </View>
              <View style={styles.infoCard}>
                <Text style={styles.infoCardTitle}>Private Physique Vault stays locked</Text>
                <Text style={styles.infoCardBody}>
                  Progress photos are protected by Face ID and never leave your device, never sync to the cloud, and are never included in exports.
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
  companionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  companionAvatarBox: {
    width: 68,
    height: 68,
    borderRadius: radii.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  companionInfo: {
    flex: 1,
    gap: 5,
  },
  companionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  companionName: {
    fontSize: 16.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.25,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  streakPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  companionSub: {
    fontSize: 12,
    color: colors.inkSecondary,
    ...tabularNums,
  },
  companionBarTrack: {
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  companionBarFill: {
    height: '100%',
    borderRadius: radii.pill,
  },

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
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  allowanceLabel: {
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
  planGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  planOption: {
    flex: 1,
    backgroundColor: colors.background,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 3,
  },
  planOptionActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  planOptionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  planOptionTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  planOptionTitleActive: {
    color: colors.primaryDark,
  },
  saveTag: {
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  saveTagText: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  planOptionPrice: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.4,
    marginTop: 2,
    ...tabularNums,
  },
  planOptionUnit: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  planOptionSub: {
    fontSize: 11.5,
    color: colors.inkMuted,
    ...tabularNums,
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
    gap: spacing.sm,
  },
  macroInputCell: {
    width: '48%',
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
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
