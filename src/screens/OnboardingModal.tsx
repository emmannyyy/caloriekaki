import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BrandBowlMark,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DatabaseIcon,
  DumbbellIcon,
  ExternalLinkIcon,
  FlameIcon,
  KeyIcon,
  MinusIcon,
  PlusIcon,
  ShieldIcon,
  SparklesIcon,
  TargetIcon,
} from '../components/AppIcons';
import { useApp } from '../context/AppContext';
import { testGeminiApiKey } from '../services/secureKeys';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type {
  ActivityLevel,
  BiologicalSex,
  DailyGoals,
  FitnessGoalType,
  TrainingStyle,
  UserBiometrics,
} from '../types';

export interface OnboardingModalProps {
  visible: boolean;
}

type OnboardingStep = 0 | 1 | 2 | 3 | 4 | 5 | 6;
type ByokProvider = 'gemini' | 'openrouter';
type PlanBilling = 'annual' | 'monthly';

const TOTAL_PROGRESS_STEPS = 6;

const SEX_OPTIONS: Array<{ id: BiologicalSex; label: string; hint: string }> = [
  { id: 'male', label: 'Male', hint: 'Standard male BMR constant' },
  { id: 'female', label: 'Female', hint: 'Standard female BMR constant' },
  { id: 'unspecified', label: 'Prefer not to say', hint: 'Balanced midpoint estimate' },
];

const GOAL_OPTIONS: Array<{
  id: FitnessGoalType;
  title: string;
  desc: string;
  mode: DailyGoals['goalMode'];
}> = [
  {
    id: 'lose_fat',
    title: 'Lose Fat',
    desc: 'Sustainable deficit while protecting lean muscle',
    mode: 'cut',
  },
  {
    id: 'recomp',
    title: 'Lean Recomp',
    desc: 'Build strength while gradually trimming body fat',
    mode: 'maintain',
  },
  {
    id: 'maintain',
    title: 'Maintain',
    desc: 'Steady daily energy with balanced SG macros',
    mode: 'maintain',
  },
  {
    id: 'lean_bulk',
    title: 'Lean Bulk',
    desc: 'Controlled surplus for clean muscle gain',
    mode: 'bulk',
  },
  {
    id: 'race_performance',
    title: 'Race & Hybrid Performance',
    desc: 'Fuel HYROX, marathons, and high-output blocks',
    mode: 'maintain',
  },
];

const PACE_OPTIONS: Array<{ rate: number; label: string; sub: string }> = [
  { rate: 0.25, label: 'Gentle', sub: '0.25 kg/wk' },
  { rate: 0.5, label: 'Steady', sub: '0.5 kg/wk' },
  { rate: 0.75, label: 'Focused', sub: '0.75 kg/wk' },
];

const ACTIVITY_OPTIONS: Array<{
  id: ActivityLevel;
  title: string;
  desc: string;
  multiplier: number;
}> = [
  {
    id: 'light',
    title: 'Desk / Light',
    desc: 'Mostly seated, 1–2 casual sessions weekly',
    multiplier: 1.375,
  },
  {
    id: 'moderate',
    title: 'Moderate 3–4×/wk',
    desc: 'Consistent gym, runs, or studio classes',
    multiplier: 1.55,
  },
  {
    id: 'very_active',
    title: 'Active 5–6×/wk',
    desc: 'Structured training nearly every day',
    multiplier: 1.725,
  },
  {
    id: 'athlete',
    title: 'Athlete / Hybrid',
    desc: 'High volume, double days, or race prep',
    multiplier: 1.9,
  },
];

const TRAINING_STYLE_OPTIONS: Array<{ id: TrainingStyle; label: string }> = [
  { id: 'gym', label: 'Weightlifting / Gym' },
  { id: 'running', label: 'Running / Marathon' },
  { id: 'hyrox', label: 'HYROX' },
  { id: 'bft', label: 'BFT' },
  { id: 'revel', label: 'Revel' },
  { id: 'ippt', label: 'SG IPPT' },
];

const SCAN_CAP_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 100, label: '100' },
  { value: 300, label: '300' },
  { value: 500, label: '500' },
  { value: 0, label: '∞' },
];

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function formatDateSgt(date: Date): string {
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

function getBmiMeta(bmi: number): {
  label: string;
  dotColor: string;
  bgColor: string;
  textColor: string;
  borderColor: string;
} {
  if (bmi < 18.5) {
    return {
      label: 'Below range · SG HPB',
      dotColor: colors.fat,
      bgColor: colors.fatSoft,
      textColor: colors.fatDark,
      borderColor: colors.fatBorder,
    };
  }
  if (bmi < 23) {
    return {
      label: 'Healthy range · SG HPB',
      dotColor: colors.protein,
      bgColor: colors.proteinSoft,
      textColor: colors.protein,
      borderColor: colors.proteinBorder,
    };
  }
  if (bmi < 27.5) {
    return {
      label: 'Moderate risk · SG HPB',
      dotColor: colors.carbs,
      bgColor: colors.carbsSoft,
      textColor: colors.carbsDark,
      borderColor: colors.carbsBorder,
    };
  }
  return {
    label: 'Elevated · SG HPB',
    dotColor: colors.primary,
    bgColor: colors.primarySoft,
    textColor: colors.primaryDark,
    borderColor: colors.primaryBorder,
  };
}

interface ComputedPlan {
  bmrKcal: number;
  tdeeKcal: number;
  caloriesKcal: number;
  dailyDeltaKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  waterMl: number;
  goalMode: DailyGoals['goalMode'];
  weeklyRateKg: number;
  projectedWeeks?: number;
  projectedDate?: string;
}

/**
 * Pure Mifflin-St Jeor calculation tuned for lean retention & SG hybrid training.
 */
function computeTailoredPlan(params: {
  sex: BiologicalSex;
  age: number;
  heightCm: number;
  currentWeightKg: number;
  targetWeightKg: number;
  goalType: FitnessGoalType;
  paceKgPerWeek: number;
  activityLevel: ActivityLevel;
}): ComputedPlan {
  const { sex, age, heightCm, currentWeightKg, targetWeightKg, goalType, paceKgPerWeek, activityLevel } =
    params;

  const base = 10 * currentWeightKg + 6.25 * heightCm - 5 * age;
  const sexOffset = sex === 'male' ? 5 : sex === 'female' ? -161 : -78;
  const bmrKcal = Math.round(base + sexOffset);

  const multiplier =
    ACTIVITY_OPTIONS.find((a) => a.id === activityLevel)?.multiplier ?? 1.55;
  const tdeeKcal = Math.round(bmrKcal * multiplier);

  const minFloor = sex === 'male' ? 1400 : 1200;
  let dailyDelta = 0;
  let signedWeeklyRate = 0;
  let goalMode: DailyGoals['goalMode'] = 'maintain';

  if (goalType === 'lose_fat') {
    goalMode = 'cut';
    signedWeeklyRate = -paceKgPerWeek;
    dailyDelta = -Math.round((paceKgPerWeek * 7700) / 7);
  } else if (goalType === 'recomp') {
    goalMode = 'maintain';
    const losingSlightly = targetWeightKg < currentWeightKg - 0.5;
    signedWeeklyRate = losingSlightly ? -0.2 : 0;
    dailyDelta = losingSlightly ? -200 : -120;
  } else if (goalType === 'maintain') {
    goalMode = 'maintain';
    signedWeeklyRate = 0;
    dailyDelta = 0;
  } else if (goalType === 'lean_bulk') {
    goalMode = 'bulk';
    const cappedPace = Math.min(paceKgPerWeek, 0.5);
    signedWeeklyRate = cappedPace;
    dailyDelta = Math.round((cappedPace * 6300) / 7);
  } else {
    goalMode = 'maintain';
    const weightDiff = targetWeightKg - currentWeightKg;
    if (weightDiff < -1) {
      signedWeeklyRate = -Math.min(paceKgPerWeek, 0.35);
      dailyDelta = -220;
    } else if (weightDiff > 1) {
      signedWeeklyRate = Math.min(paceKgPerWeek, 0.3);
      dailyDelta = 200;
    } else {
      signedWeeklyRate = 0;
      dailyDelta = 120;
    }
  }

  const rawTarget = Math.max(minFloor, tdeeKcal + dailyDelta);
  const caloriesKcal = Math.round(rawTarget / 10) * 10;
  const effectiveDelta = caloriesKcal - tdeeKcal;

  // Evidence-based protein anchored to body weight
  const proteinPerKg: Record<FitnessGoalType, number> = {
    lose_fat: 2.0,
    recomp: 2.0,
    maintain: 1.7,
    lean_bulk: 1.8,
    race_performance: 1.8,
  };
  const rawProtein = Math.round(currentWeightKg * proteinPerKg[goalType]);
  const proteinG = clamp(
    rawProtein,
    Math.round((caloriesKcal * 0.2) / 4),
    Math.round((caloriesKcal * 0.38) / 4),
  );

  const fatShare: Record<FitnessGoalType, number> = {
    lose_fat: 0.26,
    recomp: 0.27,
    maintain: 0.28,
    lean_bulk: 0.25,
    race_performance: 0.24,
  };
  const fatG = Math.max(
    Math.round(currentWeightKg * 0.7),
    Math.round((caloriesKcal * fatShare[goalType]) / 9),
  );

  const remainingForCarbs = caloriesKcal - proteinG * 4 - fatG * 9;
  const carbsG = Math.max(80, Math.round(remainingForCarbs / 4));

  const activityHydrationBonus =
    activityLevel === 'athlete'
      ? 700
      : activityLevel === 'very_active'
        ? 450
        : activityLevel === 'moderate'
          ? 250
          : 0;
  const waterMl = Math.round((currentWeightKg * 35 + activityHydrationBonus) / 50) * 50;

  let projectedWeeks: number | undefined;
  let projectedDate: string | undefined;
  const deltaKg = Math.abs(targetWeightKg - currentWeightKg);
  if (deltaKg >= 0.3 && Math.abs(signedWeeklyRate) > 0) {
    const weeks = Math.max(1, Math.ceil(deltaKg / Math.abs(signedWeeklyRate)));
    projectedWeeks = weeks;
    const target = new Date();
    target.setDate(target.getDate() + weeks * 7);
    projectedDate = formatDateSgt(target);
  }

  return {
    bmrKcal,
    tdeeKcal,
    caloriesKcal,
    dailyDeltaKcal: effectiveDelta,
    proteinG,
    carbsG,
    fatG,
    waterMl,
    goalMode,
    weeklyRateKg: signedWeeklyRate,
    projectedWeeks,
    projectedDate,
  };
}

export function OnboardingModal({ visible }: OnboardingModalProps) {
  const {
    goals,
    saveGoals,
    saveBiometrics,
    saveSubscriptionPlan,
    saveDeveloperByok,
    saveProviderSettings,
    completeOnboarding,
  } = useApp();

  const [step, setStep] = useState<OnboardingStep>(0);

  // Step 1 — Sex & Age
  const [sex, setSex] = useState<BiologicalSex>('male');
  const [age, setAge] = useState<number>(27);

  // Step 2 — Height & Weight
  const [heightCm, setHeightCm] = useState<number>(173);
  const [currentWeightKg, setCurrentWeightKg] = useState<number>(70);

  // Step 3 — Goal & Pace
  const [goalType, setGoalType] = useState<FitnessGoalType>('lose_fat');
  const [targetWeightKg, setTargetWeightKg] = useState<number>(65);
  const [hasEditedTargetWeight, setHasEditedTargetWeight] = useState<boolean>(false);
  const [paceKgPerWeek, setPaceKgPerWeek] = useState<number>(0.5);

  // Step 4 — Activity & Training
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>('moderate');
  const [trainingStyles, setTrainingStyles] = useState<TrainingStyle[]>(['gym', 'running']);

  // Step 6 — Subscription & Developer BYOK drawer
  const [billing, setBilling] = useState<PlanBilling>('annual');
  const [showByokDrawer, setShowByokDrawer] = useState<boolean>(false);
  const [byokProvider, setByokProvider] = useState<ByokProvider>('gemini');
  const [byokKey, setByokKey] = useState<string>('');
  const [monthlyScanCap, setMonthlyScanCap] = useState<number>(300);
  const [saving, setSaving] = useState<boolean>(false);
  const [byokMsg, setByokMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const progressAnim = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: step / TOTAL_PROGRESS_STEPS,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [progressAnim, step]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const bmi = useMemo(() => {
    const heightM = heightCm / 100;
    if (heightM <= 0) return 0;
    return Math.round((currentWeightKg / (heightM * heightM)) * 10) / 10;
  }, [currentWeightKg, heightCm]);

  const bmiMeta = useMemo(() => getBmiMeta(bmi), [bmi]);

  const plan = useMemo(
    () =>
      computeTailoredPlan({
        sex,
        age,
        heightCm,
        currentWeightKg,
        targetWeightKg,
        goalType,
        paceKgPerWeek,
        activityLevel,
      }),
    [activityLevel, age, currentWeightKg, goalType, heightCm, paceKgPerWeek, sex, targetWeightKg],
  );

  const macroPcts = useMemo(() => {
    const pCal = plan.proteinG * 4;
    const cCal = plan.carbsG * 4;
    const fCal = plan.fatG * 9;
    const total = Math.max(1, pCal + cCal + fCal);
    return {
      protein: Math.round((pCal / total) * 100),
      carbs: Math.round((cCal / total) * 100),
      fat: Math.round((fCal / total) * 100),
    };
  }, [plan.carbsG, plan.fatG, plan.proteinG]);

  const builtGoals: DailyGoals = useMemo(
    () => ({
      ...goals,
      goalMode: plan.goalMode,
      caloriesKcal: plan.caloriesKcal,
      proteinG: plan.proteinG,
      carbsG: plan.carbsG,
      fatG: plan.fatG,
      waterMl: plan.waterMl,
    }),
    [goals, plan],
  );

  const builtBiometrics: UserBiometrics = useMemo(
    () => ({
      sex,
      age,
      heightCm,
      currentWeightKg,
      targetWeightKg,
      activityLevel,
      goalType,
      weeklyRateKg: plan.weeklyRateKg,
      trainingStyles,
      sgPrefs: {
        hawkerRegular: true,
        highProtein: true,
        kosongDrinks: false,
      },
      eatBackWorkouts: goalType === 'race_performance',
      bmrKcal: plan.bmrKcal,
      tdeeKcal: plan.tdeeKcal,
      projectedWeeks: plan.projectedWeeks,
      projectedDate: plan.projectedDate,
    }),
    [
      activityLevel,
      age,
      currentWeightKg,
      goalType,
      heightCm,
      plan.bmrKcal,
      plan.projectedDate,
      plan.projectedWeeks,
      plan.tdeeKcal,
      plan.weeklyRateKg,
      sex,
      targetWeightKg,
      trainingStyles,
    ],
  );

  const goNext = () => {
    void Haptics.selectionAsync().catch(() => {});
    setStep((prev) => Math.min(6, prev + 1) as OnboardingStep);
  };

  const goBack = () => {
    void Haptics.selectionAsync().catch(() => {});
    setStep((prev) => Math.max(0, prev - 1) as OnboardingStep);
  };

  const handleSelectGoalType = (next: FitnessGoalType) => {
    void Haptics.selectionAsync().catch(() => {});
    setGoalType(next);
    if (!hasEditedTargetWeight) {
      if (next === 'lose_fat') {
        setTargetWeightKg(Math.max(40, Math.round((currentWeightKg - 5) * 2) / 2));
      } else if (next === 'lean_bulk') {
        setTargetWeightKg(Math.round((currentWeightKg + 4) * 2) / 2);
      } else if (next === 'recomp') {
        setTargetWeightKg(Math.max(40, Math.round((currentWeightKg - 1) * 2) / 2));
      } else {
        setTargetWeightKg(currentWeightKg);
      }
    }
  };

  const handleToggleTrainingStyle = (styleId: TrainingStyle) => {
    void Haptics.selectionAsync().catch(() => {});
    setTrainingStyles((prev) =>
      prev.includes(styleId) ? prev.filter((item) => item !== styleId) : [...prev, styleId],
    );
  };

  const persistAndComplete = async (options: {
    mode: 'local_heuristic' | 'gemini_byok' | 'openrouter_paid';
    geminiKey?: string;
    userTier?: 'byok_free' | 'paid_pro';
    subscriptionPlan?: 'none' | 'trial' | 'pro_monthly' | 'pro_annual' | 'byok_dev';
  }) => {
    setSaving(true);
    try {
      await saveBiometrics(builtBiometrics);
      await saveGoals(builtGoals, { syncReminders: false });
      if (options.subscriptionPlan) {
        await saveSubscriptionPlan(options.subscriptionPlan);
      } else if (options.userTier) {
        await saveProviderSettings({ userTier: options.userTier });
      }
      await completeOnboarding({
        mode: options.mode,
        geminiKey: options.geminiKey,
        goals: builtGoals,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleStartTrial = async () => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    await persistAndComplete({
      mode: 'local_heuristic',
      userTier: 'paid_pro',
      subscriptionPlan: 'trial',
    });
  };

  const handleContinueOffline = async () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    await persistAndComplete({
      mode: 'local_heuristic',
      userTier: 'byok_free',
      subscriptionPlan: 'none',
    });
  };

  const handleVerifyByok = async () => {
    const trimmed = byokKey.trim();
    if (!trimmed) {
      setByokMsg({ ok: false, text: 'Paste an API key first, or continue with Free Offline DB.' });
      return;
    }
    setSaving(true);
    setByokMsg(null);
    try {
      if (byokProvider === 'gemini') {
        const res = await testGeminiApiKey(trimmed);
        if (res.valid) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          await saveBiometrics(builtBiometrics);
          await saveGoals(builtGoals, { syncReminders: false });
          await saveSubscriptionPlan('byok_dev');
          await saveDeveloperByok({
            developerModeEnabled: true,
            geminiKey: trimmed,
          });
          await completeOnboarding({
            mode: 'gemini_byok',
            geminiKey: trimmed,
            goals: builtGoals,
          });
        } else {
          setByokMsg({
            ok: false,
            text: res.error || 'Gemini key check failed. Double-check the key or use offline mode.',
          });
        }
      } else {
        if (!trimmed.startsWith('sk-or-')) {
          setByokMsg({
            ok: false,
            text: 'OpenRouter keys usually start with sk-or-. Verify and try again.',
          });
          return;
        }
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        const resolvedCap = monthlyScanCap > 0 ? monthlyScanCap : 99999;
        await saveBiometrics(builtBiometrics);
        await saveGoals(builtGoals, { syncReminders: false });
        await saveSubscriptionPlan('byok_dev');
        await saveDeveloperByok({
          developerModeEnabled: true,
          openRouterKey: trimmed,
          openRouterMonthlyCap: resolvedCap,
        });
        await completeOnboarding({
          mode: 'openrouter_paid',
          goals: builtGoals,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const goalDeltaLabel =
    plan.dailyDeltaKcal === 0
      ? 'Maintenance'
      : `${plan.dailyDeltaKcal > 0 ? '+' : '−'}${Math.abs(plan.dailyDeltaKcal)} kcal/day`;

  const sexLabel = sex === 'male' ? 'Male' : sex === 'female' ? 'Female' : 'Unspecified';

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen">
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Minimalist Top Navigation & Animated Progress Hairline */}
          <View style={styles.topBar}>
            {step > 0 ? (
              <Pressable
                onPress={goBack}
                hitSlop={10}
                style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.6 }]}
                accessibilityLabel="Go back"
              >
                <ChevronLeftIcon size={20} color={colors.ink} strokeWidth={2} />
              </Pressable>
            ) : (
              <View style={styles.iconBtnPlaceholder} />
            )}

            {step > 0 ? (
              <View style={styles.progressWrap}>
                <View style={styles.progressTrack}>
                  <Animated.View style={[styles.progressFill, { width: progressWidth }]} />
                </View>
              </View>
            ) : (
              <View style={styles.flex} />
            )}

            {step === 0 ? (
              <Pressable
                onPress={() => void handleContinueOffline()}
                hitSlop={10}
                style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.6 }]}
              >
                <Text style={styles.skipText}>Skip</Text>
              </Pressable>
            ) : (
              <Text style={styles.stepCounter}>
                {step}/{TOTAL_PROGRESS_STEPS}
              </Text>
            )}
          </View>

          <ScrollView
            ref={scrollRef}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* -------------------------------------------------------------- */}
            {/*  STEP 0 — WELCOME                                              */}
            {/* -------------------------------------------------------------- */}
            {step === 0 && (
              <View style={styles.welcomeWrap}>
                <View style={styles.welcomeHero}>
                  <View style={styles.brandRingOuter}>
                    <View style={styles.brandRingInner}>
                      <BrandBowlMark size={52} bgColor={colors.primary} />
                    </View>
                  </View>

                  <Text style={styles.welcomeEyebrow}>CALORIEKAKI · SINGAPORE</Text>
                  <Text style={styles.welcomeTitle}>
                    Singapore&apos;s smartest calorie &amp; hybrid fitness tracker.
                  </Text>
                  <Text style={styles.welcomeSubtitle}>
                    Built for hawker lunches, official SG chains, and serious training blocks — fast, calm, and private.
                  </Text>
                </View>

                <View style={styles.valueList}>
                  <View style={styles.valueRow}>
                    <View style={[styles.valueIconBox, { backgroundColor: colors.primarySoft }]}>
                      <DatabaseIcon size={16} color={colors.primaryDark} />
                    </View>
                    <View style={styles.valueTextCol}>
                      <Text style={styles.valueTitle}>HPB + SG Chains</Text>
                      <Text style={styles.valueSub}>2,782 verified local dishes offline</Text>
                    </View>
                  </View>

                  <View style={styles.hairlineDivider} />

                  <View style={styles.valueRow}>
                    <View style={[styles.valueIconBox, { backgroundColor: colors.surfaceSubtle }]}>
                      <DumbbellIcon size={16} color={colors.ink} />
                    </View>
                    <View style={styles.valueTextCol}>
                      <Text style={styles.valueTitle}>Gym / HYROX / BFT / IPPT</Text>
                      <Text style={styles.valueSub}>Unified strength, cardio &amp; NS scoring</Text>
                    </View>
                  </View>

                  <View style={styles.hairlineDivider} />

                  <View style={styles.valueRow}>
                    <View style={[styles.valueIconBox, { backgroundColor: colors.proteinSoft }]}>
                      <ShieldIcon size={16} color={colors.protein} />
                    </View>
                    <View style={styles.valueTextCol}>
                      <Text style={styles.valueTitle}>Private On-Device Vault</Text>
                      <Text style={styles.valueSub}>Local SQLite &amp; Keychain. Your data stays yours.</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.footerPush}>
                  <Pressable
                    onPress={goNext}
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                  >
                    <Text style={styles.primaryBtnText}>Build My Plan</Text>
                    <ChevronRightIcon size={18} color={colors.inkInverse} strokeWidth={2.2} />
                  </Pressable>
                  <Text style={styles.microFooterNote}>Takes under 45 seconds · No account required</Text>
                </View>
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 1 — SEX & AGE                                            */}
            {/* -------------------------------------------------------------- */}
            {step === 1 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 1 · METABOLIC BASELINE</Text>
                  <Text style={styles.title}>Sex &amp; age</Text>
                  <Text style={styles.subtitle}>
                    The Mifflin-St Jeor equation uses biological sex and age to estimate your resting basal metabolic rate accurately.
                  </Text>
                </View>

                <View style={styles.section}>
                  <Text style={styles.fieldLabel}>BIOLOGICAL SEX</Text>
                  <View style={styles.optionStack}>
                    {SEX_OPTIONS.map((opt) => {
                      const active = sex === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => {
                            void Haptics.selectionAsync().catch(() => {});
                            setSex(opt.id);
                          }}
                          style={({ pressed }) => [
                            styles.selectCard,
                            active && styles.selectCardActive,
                            pressed && styles.cardPressed,
                          ]}
                        >
                          <View style={styles.selectCardText}>
                            <Text style={[styles.selectTitle, active && styles.selectTitleActive]}>
                              {opt.label}
                            </Text>
                            <Text style={styles.selectHint}>{opt.hint}</Text>
                          </View>
                          <View style={[styles.radioCircle, active && styles.radioCircleActive]}>
                            {active && <CheckIcon size={12} color={colors.inkInverse} strokeWidth={3} />}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.section}>
                  <Text style={styles.fieldLabel}>AGE</Text>
                  <View style={styles.stepperCard}>
                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setAge((v) => clamp(v - 1, 16, 75));
                      }}
                      style={({ pressed }) => [styles.stepperBtn, pressed && styles.stepperBtnPressed]}
                      accessibilityLabel="Decrease age"
                    >
                      <MinusIcon size={18} color={colors.ink} />
                    </Pressable>

                    <View style={styles.stepperValueWrap}>
                      <TextInput
                        value={String(age)}
                        onChangeText={(raw) => {
                          const cleaned = raw.replace(/[^0-9]/g, '');
                          if (!cleaned) return;
                          setAge(clamp(Number.parseInt(cleaned, 10), 16, 75));
                        }}
                        keyboardType="number-pad"
                        maxLength={2}
                        style={styles.stepperInput}
                      />
                      <Text style={styles.stepperUnit}>years old</Text>
                    </View>

                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setAge((v) => clamp(v + 1, 16, 75));
                      }}
                      style={({ pressed }) => [styles.stepperBtn, pressed && styles.stepperBtnPressed]}
                      accessibilityLabel="Increase age"
                    >
                      <PlusIcon size={18} color={colors.ink} />
                    </Pressable>
                  </View>
                </View>

                <View style={styles.footerPush}>
                  <Pressable
                    onPress={goNext}
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                  >
                    <Text style={styles.primaryBtnText}>Continue</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 2 — HEIGHT & WEIGHT                                      */}
            {/* -------------------------------------------------------------- */}
            {step === 2 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 2 · BODY METRICS</Text>
                  <Text style={styles.title}>Height &amp; weight</Text>
                  <Text style={styles.subtitle}>
                    Baseline measurements for calorie expenditure, protein anchors, and hydration targets.
                  </Text>
                </View>

                <View style={styles.section}>
                  <Text style={styles.fieldLabel}>HEIGHT (CM)</Text>
                  <View style={styles.stepperCard}>
                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setHeightCm((v) => clamp(v - 1, 130, 230));
                      }}
                      style={({ pressed }) => [styles.stepperBtn, pressed && styles.stepperBtnPressed]}
                      accessibilityLabel="Decrease height"
                    >
                      <MinusIcon size={18} color={colors.ink} />
                    </Pressable>

                    <View style={styles.stepperValueWrap}>
                      <TextInput
                        value={String(heightCm)}
                        onChangeText={(raw) => {
                          const cleaned = raw.replace(/[^0-9]/g, '');
                          if (!cleaned) return;
                          const parsed = Number.parseInt(cleaned, 10);
                          if (parsed >= 130 && parsed <= 230) {
                            setHeightCm(parsed);
                          }
                        }}
                        keyboardType="number-pad"
                        maxLength={3}
                        style={styles.stepperInput}
                      />
                      <Text style={styles.stepperUnit}>cm</Text>
                    </View>

                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setHeightCm((v) => clamp(v + 1, 130, 230));
                      }}
                      style={({ pressed }) => [styles.stepperBtn, pressed && styles.stepperBtnPressed]}
                      accessibilityLabel="Increase height"
                    >
                      <PlusIcon size={18} color={colors.ink} />
                    </Pressable>
                  </View>
                </View>

                <View style={styles.section}>
                  <Text style={styles.fieldLabel}>CURRENT WEIGHT (KG)</Text>
                  <View style={styles.stepperCard}>
                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setCurrentWeightKg((v) => {
                          const next = clamp(Math.round((v - 0.5) * 10) / 10, 35, 220);
                          if (!hasEditedTargetWeight && goalType === 'maintain') {
                            setTargetWeightKg(next);
                          }
                          return next;
                        });
                      }}
                      style={({ pressed }) => [styles.stepperBtn, pressed && styles.stepperBtnPressed]}
                      accessibilityLabel="Decrease weight"
                    >
                      <MinusIcon size={18} color={colors.ink} />
                    </Pressable>

                    <View style={styles.stepperValueWrap}>
                      <Text style={styles.stepperDisplay}>{currentWeightKg.toFixed(1)}</Text>
                      <Text style={styles.stepperUnit}>kg</Text>
                    </View>

                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => {});
                        setCurrentWeightKg((v) => {
                          const next = clamp(Math.round((v + 0.5) * 10) / 10, 35, 220);
                          if (!hasEditedTargetWeight && goalType === 'maintain') {
                            setTargetWeightKg(next);
                          }
                          return next;
                        });
                      }}
                      style={({ pressed }) => [styles.stepperBtn, pressed && styles.stepperBtnPressed]}
                      accessibilityLabel="Increase weight"
                    >
                      <PlusIcon size={18} color={colors.ink} />
                    </Pressable>
                  </View>
                </View>

                {/* Live BMI Context Pill */}
                <View
                  style={[
                    styles.bmiPill,
                    { backgroundColor: bmiMeta.bgColor, borderColor: bmiMeta.borderColor },
                  ]}
                >
                  <View style={[styles.bmiDot, { backgroundColor: bmiMeta.dotColor }]} />
                  <Text style={[styles.bmiValue, { color: bmiMeta.textColor }]}>
                    BMI {bmi.toFixed(1)}
                  </Text>
                  <Text style={[styles.bmiLabel, { color: bmiMeta.textColor }]}>
                    {bmiMeta.label}
                  </Text>
                </View>

                <View style={styles.footerPush}>
                  <Pressable
                    onPress={goNext}
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                  >
                    <Text style={styles.primaryBtnText}>Continue</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 3 — GOAL & TARGET PACE                                   */}
            {/* -------------------------------------------------------------- */}
            {step === 3 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 3 · OBJECTIVE</Text>
                  <Text style={styles.title}>Goal &amp; target pace</Text>
                  <Text style={styles.subtitle}>
                    Pick your primary focus right now. You can shift phases anytime without losing history.
                  </Text>
                </View>

                <View style={styles.optionStack}>
                  {GOAL_OPTIONS.map((opt) => {
                    const active = goalType === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => handleSelectGoalType(opt.id)}
                        style={({ pressed }) => [
                          styles.selectCard,
                          active && styles.selectCardActive,
                          pressed && styles.cardPressed,
                        ]}
                      >
                        <View style={styles.selectCardText}>
                          <Text style={[styles.selectTitle, active && styles.selectTitleActive]}>
                            {opt.title}
                          </Text>
                          <Text style={styles.selectHint}>{opt.desc}</Text>
                        </View>
                        <View style={[styles.radioCircle, active && styles.radioCircleActive]}>
                          {active && <CheckIcon size={12} color={colors.inkInverse} strokeWidth={3} />}
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                {goalType !== 'maintain' && (
                  <View style={styles.section}>
                    <Text style={styles.fieldLabel}>TARGET WEIGHT (KG)</Text>
                    <View style={styles.inlineStepper}>
                      <Pressable
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setHasEditedTargetWeight(true);
                          setTargetWeightKg((v) => clamp(Math.round((v - 0.5) * 10) / 10, 35, 220));
                        }}
                        style={({ pressed }) => [styles.inlineStepBtn, pressed && styles.stepperBtnPressed]}
                      >
                        <MinusIcon size={16} color={colors.ink} />
                      </Pressable>
                      <View style={styles.inlineStepCenter}>
                        <Text style={styles.inlineStepVal}>{targetWeightKg.toFixed(1)} kg</Text>
                        <Text style={styles.inlineStepSub}>
                          {Math.abs(targetWeightKg - currentWeightKg) < 0.2
                            ? 'Same as current'
                            : `${targetWeightKg < currentWeightKg ? '−' : '+'}${Math.abs(
                                targetWeightKg - currentWeightKg,
                              ).toFixed(1)} kg from today`}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => {
                          void Haptics.selectionAsync().catch(() => {});
                          setHasEditedTargetWeight(true);
                          setTargetWeightKg((v) => clamp(Math.round((v + 0.5) * 10) / 10, 35, 220));
                        }}
                        style={({ pressed }) => [styles.inlineStepBtn, pressed && styles.stepperBtnPressed]}
                      >
                        <PlusIcon size={16} color={colors.ink} />
                      </Pressable>
                    </View>
                  </View>
                )}

                {(goalType === 'lose_fat' || goalType === 'lean_bulk') && (
                  <View style={styles.section}>
                    <Text style={styles.fieldLabel}>WEEKLY PACE</Text>
                    <View style={styles.paceRow}>
                      {PACE_OPTIONS.filter((p) => goalType !== 'lean_bulk' || p.rate <= 0.5).map(
                        (pace) => {
                          const active = paceKgPerWeek === pace.rate;
                          return (
                            <Pressable
                              key={pace.rate}
                              onPress={() => {
                                void Haptics.selectionAsync().catch(() => {});
                                setPaceKgPerWeek(pace.rate);
                              }}
                              style={[styles.paceChip, active && styles.paceChipActive]}
                            >
                              <Text style={[styles.paceLabel, active && styles.paceLabelActive]}>
                                {pace.label}
                              </Text>
                              <Text style={[styles.paceSub, active && styles.paceSubActive]}>
                                {pace.sub}
                              </Text>
                            </Pressable>
                          );
                        },
                      )}
                    </View>
                  </View>
                )}

                <View style={styles.footerPush}>
                  <Pressable
                    onPress={goNext}
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                  >
                    <Text style={styles.primaryBtnText}>Continue</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 4 — ACTIVITY & TRAINING STYLE                            */}
            {/* -------------------------------------------------------------- */}
            {step === 4 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 4 · TRAINING PROFILE</Text>
                  <Text style={styles.title}>Activity &amp; training style</Text>
                  <Text style={styles.subtitle}>
                    Calibrates your daily energy expenditure and highlights the workouts you care about.
                  </Text>
                </View>

                <View style={styles.section}>
                  <Text style={styles.fieldLabel}>WEEKLY ACTIVITY LEVEL</Text>
                  <View style={styles.optionStack}>
                    {ACTIVITY_OPTIONS.map((opt) => {
                      const active = activityLevel === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => {
                            void Haptics.selectionAsync().catch(() => {});
                            setActivityLevel(opt.id);
                          }}
                          style={({ pressed }) => [
                            styles.selectCard,
                            active && styles.selectCardActive,
                            pressed && styles.cardPressed,
                          ]}
                        >
                          <View style={styles.selectCardText}>
                            <Text style={[styles.selectTitle, active && styles.selectTitleActive]}>
                              {opt.title}
                            </Text>
                            <Text style={styles.selectHint}>{opt.desc}</Text>
                          </View>
                          <View style={[styles.radioCircle, active && styles.radioCircleActive]}>
                            {active && (
                              <CheckIcon size={12} color={colors.inkInverse} strokeWidth={3} />
                            )}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.section}>
                  <Text style={styles.fieldLabel}>TRAINING STYLES (SELECT ANY)</Text>
                  <View style={styles.chipGrid}>
                    {TRAINING_STYLE_OPTIONS.map((styleOpt) => {
                      const active = trainingStyles.includes(styleOpt.id);
                      return (
                        <Pressable
                          key={styleOpt.id}
                          onPress={() => handleToggleTrainingStyle(styleOpt.id)}
                          style={[styles.styleChip, active && styles.styleChipActive]}
                        >
                          {active && <CheckIcon size={13} color={colors.inkInverse} strokeWidth={2.8} />}
                          <Text style={[styles.styleChipText, active && styles.styleChipTextActive]}>
                            {styleOpt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.footerPush}>
                  <Pressable
                    onPress={goNext}
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                  >
                    <Text style={styles.primaryBtnText}>Reveal My Plan</Text>
                    <SparklesIcon size={16} color={colors.inkInverse} />
                  </Pressable>
                </View>
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 5 — TAILORED PLAN REVEAL (OBSIDIAN CONTRAST CARD)        */}
            {/* -------------------------------------------------------------- */}
            {step === 5 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 5 · YOUR BLUEPRINT</Text>
                  <Text style={styles.title}>Built for your body.</Text>
                  <Text style={styles.subtitle}>
                    Calculated with Mifflin-St Jeor and tuned to preserve lean mass across your training week.
                  </Text>
                </View>

                {/* Sleek Obsidian Summary Card */}
                <View style={styles.obsidianCard}>
                  <View style={styles.obsidianTopRow}>
                    <Text style={styles.obsidianEyebrow}>DAILY TARGET</Text>
                    <View style={styles.deltaPill}>
                      <FlameIcon size={12} color={colors.primary} />
                      <Text style={styles.deltaPillText}>{goalDeltaLabel}</Text>
                    </View>
                  </View>

                  <View style={styles.obsidianHeroRow}>
                    <Text style={styles.obsidianKcal}>
                      {plan.caloriesKcal.toLocaleString()}
                    </Text>
                    <Text style={styles.obsidianUnit}>kcal / day</Text>
                  </View>

                  {/* Macro Split Bar */}
                  <View style={styles.macroBarTrack}>
                    <View
                      style={[
                        styles.macroBarSeg,
                        { flex: macroPcts.protein, backgroundColor: '#4ADE80' },
                      ]}
                    />
                    <View
                      style={[
                        styles.macroBarSeg,
                        { flex: macroPcts.carbs, backgroundColor: '#FBBF24' },
                      ]}
                    />
                    <View
                      style={[
                        styles.macroBarSeg,
                        { flex: macroPcts.fat, backgroundColor: '#60A5FA' },
                      ]}
                    />
                  </View>

                  {/* Macro Columns */}
                  <View style={styles.obsidianMacroRow}>
                    <View style={styles.obsidianMacroCell}>
                      <View style={styles.obsidianMacroLabelRow}>
                        <View style={[styles.macroDot, { backgroundColor: '#4ADE80' }]} />
                        <Text style={styles.obsidianMacroLbl}>Protein</Text>
                      </View>
                      <Text style={styles.obsidianMacroVal}>{plan.proteinG}g</Text>
                      <Text style={styles.obsidianMacroPct}>{macroPcts.protein}%</Text>
                    </View>

                    <View style={styles.obsidianPipe} />

                    <View style={styles.obsidianMacroCell}>
                      <View style={styles.obsidianMacroLabelRow}>
                        <View style={[styles.macroDot, { backgroundColor: '#FBBF24' }]} />
                        <Text style={styles.obsidianMacroLbl}>Carbs</Text>
                      </View>
                      <Text style={styles.obsidianMacroVal}>{plan.carbsG}g</Text>
                      <Text style={styles.obsidianMacroPct}>{macroPcts.carbs}%</Text>
                    </View>

                    <View style={styles.obsidianPipe} />

                    <View style={styles.obsidianMacroCell}>
                      <View style={styles.obsidianMacroLabelRow}>
                        <View style={[styles.macroDot, { backgroundColor: '#60A5FA' }]} />
                        <Text style={styles.obsidianMacroLbl}>Fat</Text>
                      </View>
                      <Text style={styles.obsidianMacroVal}>{plan.fatG}g</Text>
                      <Text style={styles.obsidianMacroPct}>{macroPcts.fat}%</Text>
                    </View>
                  </View>

                  <View style={styles.obsidianDivider} />

                  {/* BMR / TDEE / Water Metrics */}
                  <View style={styles.metaGrid}>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>BMR</Text>
                      <Text style={styles.metaVal}>{plan.bmrKcal.toLocaleString()}</Text>
                    </View>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>TDEE</Text>
                      <Text style={styles.metaVal}>{plan.tdeeKcal.toLocaleString()}</Text>
                    </View>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>WATER</Text>
                      <Text style={styles.metaVal}>{(plan.waterMl / 1000).toFixed(2)} L</Text>
                    </View>
                  </View>

                  {/* Projected Target Date */}
                  <View style={styles.projectionRow}>
                    <TargetIcon size={14} color={colors.primary} />
                    <Text style={styles.projectionText}>
                      {plan.projectedDate && plan.projectedWeeks
                        ? `Target ${targetWeightKg.toFixed(1)} kg in ~${plan.projectedWeeks} wks · est. ${plan.projectedDate}`
                        : `Performance maintenance baseline · ${currentWeightKg.toFixed(1)} kg`}
                    </Text>
                  </View>
                </View>

                {/* Crisp Context Chips */}
                <View style={styles.summaryMetaCard}>
                  <Text style={styles.summaryMetaLine}>
                    {sexLabel} · {age} yrs · {heightCm} cm · {currentWeightKg.toFixed(1)} kg
                  </Text>
                  {trainingStyles.length > 0 && (
                    <Text style={styles.summaryMetaSub}>
                      Focus:{' '}
                      {trainingStyles
                        .map((id) => TRAINING_STYLE_OPTIONS.find((s) => s.id === id)?.label ?? id)
                        .join(' · ')}
                    </Text>
                  )}
                </View>

                <View style={styles.footerPush}>
                  <Pressable
                    onPress={goNext}
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                  >
                    <Text style={styles.primaryBtnText}>Continue</Text>
                    <ChevronRightIcon size={18} color={colors.inkInverse} strokeWidth={2.2} />
                  </Pressable>
                </View>
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 6 — CALORIEKAKI PRO + TUCKED DEVELOPER BYOK DRAWER       */}
            {/* -------------------------------------------------------------- */}
            {step === 6 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 6 · GET STARTED</Text>
                  <Text style={styles.title}>CalorieKaki Pro</Text>
                  <Text style={styles.subtitle}>
                    Instant AI meal photo &amp; voice logging cross-checked with Singapore&apos;s HPB &amp; chain database.
                  </Text>
                </View>

                <View style={styles.perksCard}>
                  {[
                    'Snap any hawker plate or cai png for instant macro breakdown',
                    'Automatic HPB SG & official chain portion matching',
                    'Hybrid training, HYROX splits & SG IPPT score tracking',
                  ].map((perk) => (
                    <View key={perk} style={styles.perkRow}>
                      <View style={styles.perkCheck}>
                        <CheckIcon size={12} color={colors.protein} strokeWidth={2.8} />
                      </View>
                      <Text style={styles.perkText}>{perk}</Text>
                    </View>
                  ))}
                </View>

                {/* Subscription Happy Path Selector */}
                <View style={styles.planStack}>
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setBilling('annual');
                    }}
                    style={[styles.planCard, billing === 'annual' && styles.planCardActive]}
                  >
                    <View style={styles.planLeft}>
                      <View style={styles.planTitleRow}>
                        <Text
                          style={[
                            styles.planTitle,
                            billing === 'annual' && styles.planTitleActive,
                          ]}
                        >
                          Annual
                        </Text>
                        <View style={styles.saveBadge}>
                          <Text style={styles.saveBadgeText}>Save 33%</Text>
                        </View>
                      </View>
                      <Text style={styles.planSub}>7-day free trial · S$3.33 / mo billed yearly</Text>
                    </View>
                    <View style={styles.planRight}>
                      <Text style={styles.planPrice}>S$39.98</Text>
                      <Text style={styles.planCycle}>/year</Text>
                    </View>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setBilling('monthly');
                    }}
                    style={[styles.planCard, billing === 'monthly' && styles.planCardActive]}
                  >
                    <View style={styles.planLeft}>
                      <Text
                        style={[
                          styles.planTitle,
                          billing === 'monthly' && styles.planTitleActive,
                        ]}
                      >
                        Monthly
                      </Text>
                      <Text style={styles.planSub}>Flexible billing · Cancel anytime</Text>
                    </View>
                    <View style={styles.planRight}>
                      <Text style={styles.planPrice}>S$4.98</Text>
                      <Text style={styles.planCycle}>/month</Text>
                    </View>
                  </Pressable>
                </View>

                <Pressable
                  onPress={() => void handleStartTrial()}
                  disabled={saving}
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color={colors.inkInverse} />
                  ) : (
                    <>
                      <Text style={styles.primaryBtnText}>Start 7-Day Free Trial</Text>
                    </>
                  )}
                </Pressable>

                <Pressable
                  onPress={() => void handleContinueOffline()}
                  disabled={saving}
                  style={({ pressed }) => [styles.offlineLinkBtn, pressed && { opacity: 0.65 }]}
                >
                  <Text style={styles.offlineLinkText}>Continue with Free Offline DB</Text>
                </Pressable>

                {/* Tucked-away Developer / BYOK Drawer */}
                <View style={styles.byokFooter}>
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => {});
                      setShowByokDrawer((prev) => !prev);
                      setByokMsg(null);
                    }}
                    hitSlop={10}
                    style={styles.devLink}
                  >
                    <Text style={styles.devLinkText}>
                      {showByokDrawer ? 'Hide developer options' : 'Developer / BYOK key'}
                    </Text>
                  </Pressable>
                </View>

                {showByokDrawer && (
                  <View style={styles.byokDrawer}>
                    <View style={styles.byokHead}>
                      <KeyIcon size={14} color={colors.inkSecondary} />
                      <Text style={styles.byokTitle}>Bring Your Own API Key</Text>
                    </View>
                    <Text style={styles.byokDesc}>
                      Unlock unlimited free AI scans forever with your own key. Stored locally on this device.
                    </Text>

                    {/* Provider Segmented Toggle */}
                    <View style={styles.providerSwitch}>
                      {(['gemini', 'openrouter'] as const).map((prov) => {
                        const active = byokProvider === prov;
                        return (
                          <Pressable
                            key={prov}
                            onPress={() => {
                              setByokProvider(prov);
                              setByokMsg(null);
                            }}
                            style={[styles.providerTab, active && styles.providerTabActive]}
                          >
                            <Text
                              style={[
                                styles.providerTabText,
                                active && styles.providerTabTextActive,
                              ]}
                            >
                              {prov === 'gemini' ? 'Gemini' : 'OpenRouter'}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <View style={styles.keyInputWrap}>
                      <TextInput
                        value={byokKey}
                        onChangeText={setByokKey}
                        placeholder={
                          byokProvider === 'gemini'
                            ? 'AIzaSy... Gemini API key'
                            : 'sk-or-... OpenRouter API key'
                        }
                        placeholderTextColor={colors.inkMuted}
                        autoCapitalize="none"
                        autoCorrect={false}
                        secureTextEntry
                        style={styles.keyInput}
                      />
                    </View>

                    <View style={styles.capRow}>
                      <Text style={styles.capLabel}>Monthly scan cap</Text>
                      <View style={styles.capChips}>
                        {SCAN_CAP_OPTIONS.map((opt) => {
                          const active = monthlyScanCap === opt.value;
                          return (
                            <Pressable
                              key={opt.value}
                              onPress={() => setMonthlyScanCap(opt.value)}
                              style={[styles.capChip, active && styles.capChipActive]}
                            >
                              <Text style={[styles.capChipText, active && styles.capChipTextActive]}>
                                {opt.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>

                    <Pressable
                      onPress={() =>
                        void Linking.openURL(
                          byokProvider === 'gemini'
                            ? 'https://aistudio.google.com/apikey'
                            : 'https://openrouter.ai/keys',
                        )
                      }
                      style={styles.byokLinkRow}
                    >
                      <ExternalLinkIcon size={12} color={colors.primaryDark} />
                      <Text style={styles.byokLinkText}>
                        {byokProvider === 'gemini'
                          ? 'Get free key at aistudio.google.com'
                          : 'Manage key at openrouter.ai/keys'}
                      </Text>
                    </Pressable>

                    {byokMsg && (
                      <View style={[styles.msgBox, !byokMsg.ok && styles.msgErr]}>
                        <Text style={[styles.msgText, !byokMsg.ok && { color: colors.danger }]}>
                          {byokMsg.text}
                        </Text>
                      </View>
                    )}

                    <Pressable
                      onPress={() => void handleVerifyByok()}
                      disabled={saving}
                      style={({ pressed }) => [styles.byokSubmitBtn, pressed && { opacity: 0.85 }]}
                    >
                      {saving ? (
                        <ActivityIndicator size="small" color={colors.inkInverse} />
                      ) : (
                        <Text style={styles.byokSubmitText}>Unlock BYOK Free</Text>
                      )}
                    </Pressable>
                  </View>
                )}
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
    gap: spacing.md,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnPlaceholder: {
    width: 34,
    height: 34,
  },
  progressWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  progressTrack: {
    height: 2.5,
    borderRadius: 99,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressFill: {
    height: 2.5,
    borderRadius: 99,
    backgroundColor: colors.primary,
  },
  skipBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  skipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  stepCounter: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
    minWidth: 34,
    textAlign: 'right',
    ...tabularNums,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
  },

  /* Step 0 — Welcome */
  welcomeWrap: {
    flex: 1,
    justifyContent: 'space-between',
    gap: spacing.xxl,
  },
  welcomeHero: {
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingTop: spacing.xl,
  },
  brandRingOuter: {
    padding: 8,
    borderRadius: 24,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  brandRingInner: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  welcomeEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: colors.primaryDark,
    marginTop: spacing.xs,
  },
  welcomeTitle: {
    fontSize: 32,
    lineHeight: 37,
    fontWeight: '700',
    letterSpacing: -0.9,
    color: colors.ink,
  },
  welcomeSubtitle: {
    fontSize: 15.5,
    lineHeight: 23,
    color: colors.inkSecondary,
    maxWidth: 330,
  },
  valueList: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
    ...shadows.soft,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 14,
  },
  valueIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  valueTextCol: {
    flex: 1,
    gap: 1,
  },
  valueTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
    letterSpacing: -0.15,
  },
  valueSub: {
    fontSize: 12.5,
    color: colors.inkMuted,
  },
  hairlineDivider: {
    height: 1,
    backgroundColor: colors.divider,
  },

  /* Shared Step Layout */
  stepWrap: {
    flex: 1,
    gap: spacing.xl,
  },
  stepHeader: {
    gap: spacing.xs + 2,
    paddingTop: spacing.xs,
  },
  overline: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.0,
    color: colors.primaryDark,
  },
  title: {
    fontSize: 27,
    lineHeight: 32,
    fontWeight: '700',
    letterSpacing: -0.65,
    color: colors.ink,
  },
  subtitle: {
    fontSize: 14.5,
    lineHeight: 21,
    color: colors.inkSecondary,
  },
  section: {
    gap: spacing.sm,
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: colors.inkMuted,
  },
  optionStack: {
    gap: 10,
  },
  selectCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: 15,
    ...shadows.soft,
  },
  selectCardActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  cardPressed: {
    opacity: 0.85,
  },
  selectCardText: {
    flex: 1,
    gap: 2,
  },
  selectTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  selectTitleActive: {
    color: colors.primaryDark,
  },
  selectHint: {
    fontSize: 12.5,
    color: colors.inkSecondary,
  },
  radioCircle: {
    width: 22,
    height: 22,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },

  /* Tactile Steppers */
  stepperCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.lg,
    ...shadows.soft,
  },
  stepperBtn: {
    width: 48,
    height: 48,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnPressed: {
    backgroundColor: colors.surfacePressed,
    transform: [{ scale: 0.96 }],
  },
  stepperValueWrap: {
    alignItems: 'center',
    gap: 2,
  },
  stepperInput: {
    fontSize: 40,
    lineHeight: 46,
    fontWeight: '700',
    letterSpacing: -1.1,
    color: colors.ink,
    textAlign: 'center',
    minWidth: 96,
    padding: 0,
    ...tabularNums,
  },
  stepperDisplay: {
    fontSize: 40,
    lineHeight: 46,
    fontWeight: '700',
    letterSpacing: -1.1,
    color: colors.ink,
    ...tabularNums,
  },
  stepperUnit: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },

  /* BMI Pill */
  bmiPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  bmiDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  bmiValue: {
    fontSize: 13,
    fontWeight: '700',
    ...tabularNums,
  },
  bmiLabel: {
    fontSize: 12.5,
    fontWeight: '500',
  },

  /* Step 3 Inline Target & Pace */
  inlineStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    ...shadows.soft,
  },
  inlineStepBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineStepCenter: {
    alignItems: 'center',
    gap: 1,
  },
  inlineStepVal: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  inlineStepSub: {
    fontSize: 12,
    color: colors.inkMuted,
    ...tabularNums,
  },
  paceRow: {
    flexDirection: 'row',
    gap: 8,
  },
  paceChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 2,
  },
  paceChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  paceLabel: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.ink,
  },
  paceLabelActive: {
    color: colors.inkInverse,
  },
  paceSub: {
    fontSize: 11.5,
    color: colors.inkMuted,
    ...tabularNums,
  },
  paceSubActive: {
    color: 'rgba(255,255,255,0.72)',
  },

  /* Step 4 Multi-select Training Chips */
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  styleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  styleChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  styleChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  styleChipTextActive: {
    color: colors.inkInverse,
  },

  /* Step 5 Obsidian Plan Reveal Card */
  obsidianCard: {
    backgroundColor: colors.ink,
    borderRadius: radii.xxl,
    padding: spacing.xl,
    gap: spacing.lg,
    ...shadows.elevated,
  },
  obsidianTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  obsidianEyebrow: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.0,
    color: 'rgba(255,255,255,0.56)',
  },
  deltaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(224, 82, 36, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(224, 82, 36, 0.35)',
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  deltaPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#FBD3C5',
    ...tabularNums,
  },
  obsidianHeroRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  obsidianKcal: {
    fontSize: 48,
    lineHeight: 52,
    fontWeight: '700',
    letterSpacing: -1.6,
    color: '#FFFFFF',
    ...tabularNums,
  },
  obsidianUnit: {
    fontSize: 15,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.62)',
  },
  macroBarTrack: {
    flexDirection: 'row',
    height: 6,
    borderRadius: 99,
    overflow: 'hidden',
    gap: 3,
  },
  macroBarSeg: {
    height: 6,
    borderRadius: 99,
  },
  obsidianMacroRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  obsidianMacroCell: {
    flex: 1,
    gap: 3,
  },
  obsidianMacroLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  macroDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  obsidianMacroLbl: {
    fontSize: 11.5,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.6)',
  },
  obsidianMacroVal: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.5,
    ...tabularNums,
  },
  obsidianMacroPct: {
    fontSize: 11.5,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.46)',
    ...tabularNums,
  },
  obsidianPipe: {
    width: 1,
    height: 36,
    backgroundColor: 'rgba(255,255,255,0.1)',
    marginHorizontal: spacing.md,
  },
  obsidianDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  metaGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metaCell: {
    gap: 2,
  },
  metaLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: 'rgba(255,255,255,0.48)',
  },
  metaVal: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
    ...tabularNums,
  },
  projectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  projectionText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.88)',
    ...tabularNums,
  },
  summaryMetaCard: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    gap: 3,
  },
  summaryMetaLine: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.ink,
    ...tabularNums,
  },
  summaryMetaSub: {
    fontSize: 12.5,
    color: colors.inkSecondary,
  },

  /* Step 6 Pro Happy Path */
  perksCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: 12,
    ...shadows.soft,
  },
  perkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  perkCheck: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.proteinSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perkText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.ink,
  },
  planStack: {
    gap: 10,
  },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: 16,
    ...shadows.soft,
  },
  planCardActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  planLeft: {
    flex: 1,
    gap: 3,
  },
  planTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  planTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  planTitleActive: {
    color: colors.primaryDark,
  },
  saveBadge: {
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  saveBadgeText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  planSub: {
    fontSize: 12,
    color: colors.inkSecondary,
  },
  planRight: {
    alignItems: 'flex-end',
  },
  planPrice: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  planCycle: {
    fontSize: 11.5,
    color: colors.inkMuted,
  },
  offlineLinkBtn: {
    alignItems: 'center',
    paddingVertical: 8,
    marginTop: -spacing.sm,
  },
  offlineLinkText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },

  /* Tucked-away Developer / BYOK Drawer */
  byokFooter: {
    alignItems: 'flex-end',
    marginTop: spacing.xs,
  },
  devLink: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  devLinkText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
    textDecorationLine: 'underline',
  },
  byokDrawer: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  byokHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  byokTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  byokDesc: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkSecondary,
  },
  providerSwitch: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  providerTab: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: radii.xs,
    alignItems: 'center',
  },
  providerTabActive: {
    backgroundColor: colors.ink,
  },
  providerTabText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  providerTabTextActive: {
    color: colors.inkInverse,
  },
  keyInputWrap: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    paddingHorizontal: 12,
  },
  keyInput: {
    paddingVertical: 10,
    fontSize: 13.5,
    color: colors.ink,
  },
  capRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  capLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  capChips: {
    flexDirection: 'row',
    gap: 5,
  },
  capChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.xs,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  capChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  capChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  capChipTextActive: {
    color: colors.inkInverse,
  },
  byokLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  byokLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  msgBox: {
    backgroundColor: colors.proteinSoft,
    borderRadius: radii.sm,
    padding: spacing.sm,
  },
  msgErr: {
    backgroundColor: colors.dangerSoft,
  },
  msgText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.protein,
  },
  byokSubmitBtn: {
    backgroundColor: colors.ink,
    borderRadius: radii.sm,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  byokSubmitText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkInverse,
  },

  /* Shared Footer CTA */
  footerPush: {
    marginTop: 'auto',
    paddingTop: spacing.lg,
    gap: spacing.sm,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 15,
    ...shadows.button,
  },
  btnPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.inkInverse,
  },
  microFooterNote: {
    fontSize: 12,
    color: colors.inkMuted,
    textAlign: 'center',
  },
});
