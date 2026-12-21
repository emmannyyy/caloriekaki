import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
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
import * as Haptics from 'expo-haptics';
import {
  BellIcon,
  CheckIcon,
  ChevronRightIcon,
  CodeIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  EyeIcon,
  HeartIcon,
  KeyIcon,
  RefreshIcon,
  ShieldIcon,
  SparklesIcon,
  TargetIcon,
  TrashIcon,
} from '../components/AppIcons';
import { useApp } from '../context/AppContext';
import { buildAppleHealthPayload } from '../services/exportData';
import {
  testGeminiApiKey,
  testOpenRouterApiKey,
  type SubscriptionPlan,
} from '../services/secureKeys';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type { AiProviderMode, DailyGoals, TrainingStyle } from '../types';

export interface SettingsScreenProps {
  onRerunOnboarding?: () => void;
}

type McpClientTab = 'claude' | 'cursor' | 'hermes';
type BillingChoice = 'annual' | 'monthly';

const HOSTED_CONVEX_MCP_URL = 'https://pleasant-schnauzer-634.convex.site/mcp';
const OPENROUTER_CAP_OPTIONS = [50, 150, 300, 500] as const;

const GOAL_PRESETS: Record<
  DailyGoals['goalMode'],
  { label: string; kcal: number; protein: number; carbs: number; fat: number }
> = {
  cut: { label: 'Cut', kcal: 1750, protein: 145, carbs: 175, fat: 52 },
  maintain: { label: 'Maintain', kcal: 2050, protein: 140, carbs: 225, fat: 65 },
  bulk: { label: 'Bulk', kcal: 2550, protein: 165, carbs: 310, fat: 72 },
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
  none: 'Free Offline',
  trial: '7-Day Trial',
  pro_monthly: 'Pro Monthly',
  pro_annual: 'Pro Annual',
  byok_dev: 'BYOK Dev',
};

async function copyOrShareText(text: string, label: string): Promise<void> {
  try {
    const nav = (globalThis as { navigator?: { clipboard?: { writeText?: (t: string) => Promise<void> } } }).navigator;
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

export function SettingsScreen({ onRerunOnboarding }: SettingsScreenProps) {
  const {
    providerState,
    goals,
    todaySummary,
    biometrics,
    strictDay,
    subscriptionPlan,
    developerModeEnabled,
    openRouterKey,
    openRouterMonthlyCap,
    openRouterScansUsed,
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

  // Subscription selector state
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

  // MCP & Export state
  const [mcpClient, setMcpClient] = useState<McpClientTab>('claude');
  const [healthPreviewOpen, setHealthPreviewOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState<'json' | 'csv' | null>(null);

  // Tucked-away Developer / BYOK disclosure (collapsed by default)
  const [devExpanded, setDevExpanded] = useState(false);
  const [selectedMode, setSelectedMode] = useState<AiProviderMode>(providerState.preferredMode);
  const [devModeSwitch, setDevModeSwitch] = useState<boolean>(developerModeEnabled);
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

  const isProActive =
    subscriptionPlan === 'trial' ||
    subscriptionPlan === 'pro_annual' ||
    subscriptionPlan === 'pro_monthly';

  const handleActivatePlan = async () => {
    setSavingPlan(true);
    try {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const targetPlan: SubscriptionPlan =
        subscriptionPlan === 'none' || subscriptionPlan === 'byok_dev'
          ? 'trial'
          : billing === 'annual'
            ? 'pro_annual'
            : 'pro_monthly';
      await saveSubscriptionPlan(targetPlan);
      Alert.alert(
        targetPlan === 'trial' ? '7-Day Free Trial Started' : 'Plan Updated',
        targetPlan === 'trial'
          ? `You're on CalorieKaki Pro (${billing === 'annual' ? 'S$39.98/yr' : 'S$4.98/mo'} after trial).`
          : `Active plan set to ${PLAN_BADGE_LABELS[targetPlan]}.`,
      );
    } finally {
      setSavingPlan(false);
    }
  };

  const handleRerunPlan = () => {
    void Haptics.selectionAsync().catch(() => {});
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
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      Alert.alert('Goals Updated', 'Daily targets and SGT meal reminders saved.');
    } finally {
      setSavingGoals(false);
    }
  };

  const handleToggleReminder = async (
    meal: 'breakfast' | 'lunch' | 'dinner',
    enabled: boolean,
  ) => {
    void Haptics.selectionAsync().catch(() => {});
    const next: DailyGoals = {
      ...goals,
      reminders: {
        ...goals.reminders,
        [meal]: { ...goals.reminders[meal], enabled },
      },
    };
    await saveGoals(next, { syncReminders: true });
  };

  const handleExport = async (kind: 'json' | 'csv') => {
    setExportBusy(kind);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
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
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
              Alert.alert('Cleared', 'All local CalorieKaki data has been reset.');
            })();
          },
        },
      ],
    );
  };

  const handleSelectEngine = async (mode: AiProviderMode) => {
    void Haptics.selectionAsync().catch(() => {});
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
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
          setKeyStatus({ ok: true, msg: 'Gemini key verified & stored in Keychain.' });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        } else {
          setKeyStatus({ ok: false, msg: res.error || 'Gemini rejected this key.' });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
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
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        } else {
          setKeyStatus({ ok: false, msg: res.error || 'OpenRouter rejected this key.' });
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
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
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
              {strictDay.rankTitle} · {strictDay.xpTotal.toLocaleString('en-SG')} XP
            </Text>
          </View>
          <View style={[styles.planBadge, isProActive && styles.planBadgeActive]}>
            <Text style={[styles.planBadgeText, isProActive && styles.planBadgeTextActive]}>
              {PLAN_BADGE_LABELS[subscriptionPlan]}
            </Text>
          </View>
        </View>

        {/* 1. Primary Happy Path: CalorieKaki Pro Subscription */}
        <View style={[styles.card, styles.proCard]}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.primarySoft }]}>
              <SparklesIcon size={17} color={colors.primaryDark} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>CalorieKaki Pro</Text>
              <Text style={styles.cardSub}>7-day free trial · Zero API key setup</Text>
            </View>
          </View>

          <View style={styles.perksList}>
            {[
              'Instant hawker & restaurant photo macro scans',
              'HPB SG & official chain portion matching',
              'Unified Gym, HYROX, BFT & IPPT tracking',
            ].map((perk) => (
              <View key={perk} style={styles.perkRow}>
                <CheckIcon size={13} color={colors.protein} strokeWidth={2.6} />
                <Text style={styles.perkText}>{perk}</Text>
              </View>
            ))}
          </View>

          <View style={styles.planGrid}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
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
                void Haptics.selectionAsync().catch(() => {});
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
                  ? `Switch to ${billing === 'annual' ? 'Annual (S$39.98/yr)' : 'Monthly (S$4.98/mo)'}`
                  : 'Start 7-Day Free Trial'}
              </Text>
            )}
          </Pressable>
        </View>

        {/* 2. Your Biometric Plan */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.surfaceSubtle }]}>
              <TargetIcon size={17} color={colors.ink} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Your Biometric Plan</Text>
              <Text style={styles.cardSub}>
                {biometrics
                  ? 'Mifflin-St Jeor baseline stored on-device'
                  : 'Calculate your BMR, TDEE & smart macros'}
              </Text>
            </View>
          </View>

          {biometrics ? (
            <>
              <View style={styles.bioMetricsRow}>
                <View style={styles.bioCell}>
                  <Text style={styles.bioLabel}>BMR</Text>
                  <Text style={styles.bioValue}>
                    {Math.round(biometrics.bmrKcal).toLocaleString('en-SG')}
                  </Text>
                </View>
                <View style={styles.bioPipe} />
                <View style={styles.bioCell}>
                  <Text style={styles.bioLabel}>TDEE</Text>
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

              {biometrics.projectedDate && (
                <Text style={styles.bioNote}>
                  Projected target date: {biometrics.projectedDate}
                  {biometrics.eatBackWorkouts ? ' · Workout eat-back ON' : ''}
                </Text>
              )}
            </>
          ) : (
            <Text style={styles.emptyBioText}>
              Complete the 45-second setup to personalise your daily calories, protein, hydration, and training baseline.
            </Text>
          )}

          <Pressable
            onPress={handleRerunPlan}
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressedSubtle]}
          >
            <RefreshIcon size={14} color={colors.ink} />
            <Text style={styles.secondaryBtnText}>Re-run Personalised Plan</Text>
          </Pressable>
        </View>

        {/* 3. Goals & SGT Meal Nudges */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.proteinSoft }]}>
              <BellIcon size={17} color={colors.protein} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Goals & SGT Meal Nudges</Text>
              <Text style={styles.cardSub}>Daily macro targets & Singapore reminders</Text>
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
                    void Haptics.selectionAsync().catch(() => {});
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
              <Text style={styles.fieldLabel}>KCAL</Text>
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

          {(['breakfast', 'lunch', 'dinner'] as const).map((mealKey) => {
            const cfg = goals.reminders[mealKey];
            const hh = String(cfg.hour).padStart(2, '0');
            const mm = String(cfg.minute).padStart(2, '0');
            const label =
              mealKey === 'breakfast' ? 'Breakfast' : mealKey === 'lunch' ? 'Lunch' : 'Dinner';
            return (
              <View key={mealKey} style={styles.switchRow}>
                <View>
                  <Text style={styles.switchTitle}>{label} Nudge</Text>
                  <Text style={styles.switchSub}>{hh}:{mm} SGT daily</Text>
                </View>
                <Switch
                  value={cfg.enabled}
                  onValueChange={(v) => void handleToggleReminder(mealKey, v)}
                  trackColor={{ false: colors.borderStrong, true: colors.primary }}
                  thumbColor="#FFFFFF"
                />
              </View>
            );
          })}
        </View>

        {/* 4. Hosted Convex MCP */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.fatSoft }]}>
              <CodeIcon size={17} color={colors.fatDark} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Hosted Convex MCP</Text>
              <Text style={styles.cardSub} numberOfLines={1}>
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
                    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
                  <Text style={[styles.smallBtnText, { color: colors.primaryDark }]}>Copy</Text>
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
                  onPress={() => setMcpClient(client)}
                  style={[styles.mcpTab, active && styles.mcpTabActive]}
                >
                  <Text style={[styles.mcpTabText, active && styles.mcpTabTextActive]}>{name}</Text>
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
            onPress={() => void copyOrShareText(mcpSnippet, `CalorieKaki ${mcpClient} MCP config`)}
            style={styles.secondaryBtn}
          >
            <CopyIcon size={14} color={colors.ink} />
            <Text style={styles.secondaryBtnText}>Copy MCP Config</Text>
          </Pressable>
        </View>

        {/* 5. 1-Tap Data Portability */}
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <View style={[styles.cardIcon, { backgroundColor: colors.surfaceSubtle }]}>
              <DownloadIcon size={17} color={colors.ink} />
            </View>
            <View style={styles.cardHeadText}>
              <Text style={styles.cardTitle}>Data Portability</Text>
              <Text style={styles.cardSub}>1-tap export of your local SQLite logs</Text>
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
            onPress={() => setHealthPreviewOpen((v) => !v)}
            style={styles.healthRow}
          >
            <HeartIcon size={16} color={colors.danger} />
            <View style={{ flex: 1 }}>
              <Text style={styles.switchTitle}>Apple HealthKit Preview</Text>
              <Text style={styles.switchSub}>
                {healthPreviewOpen ? 'Tap to hide payload' : 'Inspect DietaryEnergyConsumed payload'}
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

        {/* 6. Tucked-Away Collapsed Disclosure: Advanced · Developer & BYOK Keys */}
        <View style={styles.devCard}>
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              setDevExpanded((prev) => !prev);
            }}
            style={styles.devHeaderRow}
            accessibilityRole="button"
            accessibilityState={{ expanded: devExpanded }}
          >
            <View style={styles.devHeaderLeft}>
              <KeyIcon size={15} color={colors.inkMuted} />
              <Text style={styles.devHeaderTitle}>Advanced · Developer & BYOK Keys</Text>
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
                {([
                  { id: 'gemini_byok', label: 'Gemini' },
                  { id: 'openrouter_paid', label: 'OpenRouter' },
                  { id: 'deepseek_byok', label: 'DeepSeek' },
                  { id: 'local_heuristic', label: 'Offline' },
                ] as Array<{ id: AiProviderMode; label: string }>).map((opt) => {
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

              {/* Gemini API Key */}
              <View style={styles.byokSection}>
                <View style={styles.byokLabelRow}>
                  <Text style={styles.fieldLabel}>GEMINI API KEY</Text>
                  <Pressable onPress={() => setShowSecrets((s) => !s)} hitSlop={8}>
                    <View style={styles.toggleSecret}>
                      <EyeIcon size={13} color={colors.inkMuted} />
                      <Text style={styles.toggleSecretText}>{showSecrets ? 'Hide' : 'Show'}</Text>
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

              {/* OpenRouter API Key + Monthly Scan Cap + Live Counter */}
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
                          void Haptics.selectionAsync().catch(() => {});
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
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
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
  bioNote: {
    fontSize: 12,
    color: colors.inkMuted,
    ...tabularNums,
  },
  emptyBioText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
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
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    padding: 3,
  },
  mcpTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: radii.sm,
  },
  mcpTabActive: {
    backgroundColor: colors.surface,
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
    gap: 8,
  },
  devHeaderTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  devBody: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.md,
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
});
