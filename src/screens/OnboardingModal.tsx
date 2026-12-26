import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BellIcon,
  CheckIcon,
  ChevronLeftIcon,
  DumbbellIcon,
  FlameIcon,
  MinusIcon,
  PlusIcon,
  ShieldIcon,
  TargetIcon,
  UtensilsIcon,
  XIcon,
} from '../components/AppIcons';
import { UpgradeSheet } from '../components/UpgradeSheet';
import { MyKaki } from '../features/journey';
import { useConnectHealth } from '../components/train/HealthCard';
import { useJourney } from '../features/journey';
import { normalizeInviteCode } from '../services/referrals';
import { HealthIntro } from '../components/train/HealthPrompt';
import { healthPlatformName } from '../services/platformCopy';
import { useApp } from '../context/AppContext';
import {
  buildFallbackOnboardingPlan,
  generateAiOnboardingPlan,
  type PersonalizedAiPlan,
} from '../services/cloudSession';
import {
  playGoalComplete,
  playStreakEvolve,
  playTap,
} from '../services/feedback';
import { defaultTargetWeight, targetProblem } from '../services/goalTarget';
import { scheduleMealReminders } from '../services/notifications';
import { vaultOnboardingCopy } from '../services/platformCopy';
import { colors, mealTypeMeta, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import { sportsToOffer } from '../data/activities';
import type {
  ActivityLevel,
  AiProviderMode,
  BiologicalSex,
  DailyGoals,
  FitnessGoalType,
  MealReminderConfig,
  TrainingStyle,
  UserBiometrics,
} from '../types';

export interface OnboardingModalProps {
  visible: boolean;
}

type OnboardingStep = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const TOTAL_PROGRESS_STEPS = 6;

const ANALYSIS_STEPS = [
  'Estimating your daily energy burn...',
  'Balancing protein & carbs for your training...',
  'Crafting your Singapore meal & workout strategy...',
] as const;

const MIN_ANALYSIS_MS = 2000;
/** The targets are computed on-device, so never hold them back for the written advice. */
const MAX_PLAN_WAIT_MS = 10000;

const SEX_OPTIONS: Array<{ id: BiologicalSex; label: string; hint: string }> = [
  { id: 'male', label: 'Male', hint: 'Tailors your daily energy baseline' },
  { id: 'female', label: 'Female', hint: 'Tailors your daily energy baseline' },
  { id: 'unspecified', label: 'Prefer not to say', hint: 'Uses a balanced midpoint estimate' },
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
    desc: 'A steady, sustainable pace that keeps you full',
    mode: 'cut',
  },
  {
    id: 'recomp',
    title: 'Tone Up',
    desc: 'Build strength while gradually leaning out',
    mode: 'maintain',
  },
  {
    id: 'maintain',
    title: 'Maintain',
    desc: 'Steady daily energy with balanced everyday meals',
    mode: 'maintain',
  },
  {
    id: 'lean_bulk',
    title: 'Build Muscle',
    desc: 'A gentle surplus for clean muscle gain',
    mode: 'bulk',
  },
  {
    id: 'race_performance',
    title: 'Race & Hybrid Performance',
    desc: 'Fuel HYROX, marathons, and big training weeks',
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
  { id: 'f45', label: 'F45' },
  { id: 'ippt', label: 'SG IPPT' },
];

type ReminderMealKey = 'breakfast' | 'lunch' | 'dinner';

const REMINDER_MEAL_ORDER: readonly ReminderMealKey[] = [
  'breakfast',
  'lunch',
  'dinner',
];

const DEFAULT_MEAL_REMINDERS: MealReminderConfig = {
  breakfast: { enabled: true, hour: 8, minute: 30 },
  lunch: { enabled: true, hour: 12, minute: 30 },
  dinner: { enabled: true, hour: 19, minute: 0 },
};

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

function cloneReminders(source?: MealReminderConfig): MealReminderConfig {
  return {
    breakfast: { ...(source?.breakfast ?? DEFAULT_MEAL_REMINDERS.breakfast) },
    lunch: { ...(source?.lunch ?? DEFAULT_MEAL_REMINDERS.lunch) },
    dinner: { ...(source?.dinner ?? DEFAULT_MEAL_REMINDERS.dinner) },
  };
}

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

function InfoCircleIcon({
  size = 14,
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
      <Line x1={12} y1={11} x2={12} y2={16} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <Circle cx={12} cy={7.6} r={1.1} fill={color} />
    </Svg>
  );
}

function ArrowRightMiniIcon({
  size = 13,
  color = colors.protein,
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 12H19M13 6L19 12L13 18"
        stroke={color}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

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

function stripAcronymJargon(text: string): string {
  return text
    .replace(/\s*\(TDEE\)/gi, '')
    .replace(/\s*\(BMR\)/gi, '')
    .replace(/\bTDEE\b/g, 'daily burn')
    .replace(/\bBMR\b/g, 'resting burn')
    .replace(/\bMifflin-St Jeor\b/gi, 'our nutrition formula')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function pickTopStrategies(
  strategies: string[],
  trainingStyles: readonly string[],
): string[] {
  if (strategies.length <= 3) return strategies;
  const keywords = trainingStyles.map((s) => s.toLowerCase());
  const trainingIdx = strategies.findIndex((line, i) => {
    if (i === 0) return false;
    const lower = line.toLowerCase();
    return (
      keywords.some((kw) => lower.includes(kw)) ||
      lower.includes('training') ||
      lower.includes('strength') ||
      lower.includes('session') ||
      lower.includes('workout')
    );
  });
  if (trainingIdx > 2) {
    return [strategies[0], strategies[1], strategies[trainingIdx]];
  }
  return strategies.slice(0, 3);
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
      label: 'Below typical range',
      dotColor: colors.fat,
      bgColor: colors.fatSoft,
      textColor: colors.fatDark,
      borderColor: colors.fatBorder,
    };
  }
  if (bmi < 23) {
    return {
      label: 'Healthy range',
      dotColor: colors.protein,
      bgColor: colors.proteinSoft,
      textColor: colors.protein,
      borderColor: colors.proteinBorder,
    };
  }
  if (bmi < 27.5) {
    return {
      label: 'Moderate range',
      dotColor: colors.carbs,
      bgColor: colors.carbsSoft,
      textColor: colors.carbsDark,
      borderColor: colors.carbsBorder,
    };
  }
  return {
    label: 'Elevated range',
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
export function computeTailoredPlan(params: {
  sex: BiologicalSex;
  age: number;
  heightCm: number;
  currentWeightKg: number;
  targetWeightKg: number;
  goalType: FitnessGoalType;
  paceKgPerWeek: number;
  activityLevel: ActivityLevel;
}): ComputedPlan {
  const {
    sex,
    age,
    heightCm,
    currentWeightKg,
    targetWeightKg,
    goalType,
    paceKgPerWeek,
    activityLevel,
  } = params;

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
  const insets = useSafeAreaInsets();
  const {
    goals,
    biometrics,
    saveGoals,
    saveBiometrics,
    saveSubscriptionPlan,
    saveProviderSettings,
    ensureAndSyncCloudSession,
    completeOnboarding,
    closeOnboardingModal,
    hasOnboarded,
    subscriptionPlan,
    providerState,
    aiPlans,
    pro,
    health,
  } = useApp();
  /** Updating a plan later: keep the AI, trial or Pro already in use instead of offering it again. */
  const keepsAi =
    hasOnboarded &&
    (subscriptionPlan !== 'none' || providerState.preferredMode !== 'local_heuristic' || Boolean(aiPlans.active));
  /** Connecting health is its own page after the routine, left out when there's nothing to connect. */
  const [offersHealth, setOffersHealth] = useState(false);
  const [onHealthPage, setOnHealthPage] = useState(false);
  const { busy: connectingHealth, connect: connectHealth } = useConnectHealth();
  const totalSteps = (keepsAi ? TOTAL_PROGRESS_STEPS - 1 : TOTAL_PROGRESS_STEPS) + (offersHealth ? 1 : 0);

  const [step, setStep] = useState<OnboardingStep>(0);
  const planIsNext = step === 4 && (onHealthPage || !offersHealth);
  const shownStep = step + (onHealthPage || (offersHealth && step > 4) ? 1 : 0);

  // Step 1 — Sex & Age
  const [sex, setSex] = useState<BiologicalSex>('male');
  const [age, setAge] = useState<number>(27);
  const [ageText, setAgeText] = useState<string>('27');

  // Step 2 — Height & Weight
  const [heightCm, setHeightCm] = useState<number>(173);
  const [heightText, setHeightText] = useState<string>('173');
  const [currentWeightKg, setCurrentWeightKg] = useState<number>(70);
  const [currentWeightText, setCurrentWeightText] = useState<string>('70.0');

  // Step 3 — Goal & Pace
  const [goalType, setGoalType] = useState<FitnessGoalType>('lose_fat');
  const [targetWeightKg, setTargetWeightKg] = useState<number>(65);
  const [targetWeightText, setTargetWeightText] = useState<string>('65.0');
  const [hasEditedTargetWeight, setHasEditedTargetWeight] = useState<boolean>(false);
  const [paceKgPerWeek, setPaceKgPerWeek] = useState<number>(0.5);

  // Step 4 — Activity, Training & Meal Reminder Timings
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>('moderate');
  const [trainingStyles, setTrainingStyles] = useState<TrainingStyle[]>(['gym', 'running']);
  const [sports, setSports] = useState<string[]>([]);
  const [showAllSports, setShowAllSports] = useState(false);
  const [customReminders, setCustomReminders] = useState<MealReminderConfig>(() =>
    cloneReminders(goals.reminders),
  );
  const [expandedReminder, setExpandedReminder] = useState<ReminderMealKey | null>(null);

  // Step 5 — Animated AI Analysis & Personalized Plan Reveal
  const [analysisPhase, setAnalysisPhase] = useState<'analyzing' | 'ready'>('analyzing');
  const [completedAnalysisSteps, setCompletedAnalysisSteps] = useState<number>(0);
  const [aiPlan, setAiPlan] = useState<PersonalizedAiPlan | null>(null);
  const [showScienceModal, setShowScienceModal] = useState<boolean>(false);

  // Step 0 — Optional invite code (cosmetic rewards only)
  const { applyInviteCode } = useJourney();
  const [inviteExpanded, setInviteExpanded] = useState<boolean>(false);
  const [inviteCodeInput, setInviteCodeInput] = useState<string>('');
  const [inviteFeedback, setInviteFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [inviteBusy, setInviteBusy] = useState<boolean>(false);

  // Step 6 — 3-Day Free Trial
  const [saving, setSaving] = useState<boolean>(false);

  const progressAnim = useRef(new Animated.Value(0)).current;
  const analysisBarAnim = useRef(new Animated.Value(0)).current;
  const revealFadeAnim = useRef(new Animated.Value(0)).current;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const wasVisibleRef = useRef(false);

  // Hydrate previous biometrics when re-opened to update plan
  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      setStep(0);
      setOnHealthPage(false);
      setAnalysisPhase('analyzing');
      setCompletedAnalysisSteps(0);
      setAiPlan(null);
      setShowScienceModal(false);
      setCustomReminders(cloneReminders(goals.reminders));
      setExpandedReminder(null);
      if (biometrics) {
        const nextAge = clamp(Math.round(biometrics.age), 16, 75);
        const nextHeight = clamp(Math.round(biometrics.heightCm), 130, 230);
        const nextWeight = clamp(biometrics.currentWeightKg, 35, 220);
        const nextTarget = clamp(biometrics.targetWeightKg, 35, 220);
        setSex(biometrics.sex);
        setAge(nextAge);
        setAgeText(String(nextAge));
        setHeightCm(nextHeight);
        setHeightText(String(nextHeight));
        setCurrentWeightKg(nextWeight);
        setCurrentWeightText(nextWeight.toFixed(1));
        setTargetWeightKg(nextTarget);
        setTargetWeightText(nextTarget.toFixed(1));
        setHasEditedTargetWeight(true);
        setGoalType(biometrics.goalType);
        setActivityLevel(biometrics.activityLevel);
        if (Math.abs(biometrics.weeklyRateKg) > 0.01) {
          const absRate = Math.abs(biometrics.weeklyRateKg);
          setPaceKgPerWeek(absRate >= 0.62 ? 0.75 : absRate >= 0.37 ? 0.5 : 0.25);
        }
        const savedSports = Array.isArray(biometrics.sports) ? biometrics.sports : [];
        if (Array.isArray(biometrics.trainingStyles) && biometrics.trainingStyles.length + savedSports.length > 0) {
          setTrainingStyles(biometrics.trainingStyles);
        }
        setSports(savedSports);
      }
    }
    wasVisibleRef.current = visible;
  }, [biometrics, goals.reminders, visible]);

  // Settled before the routine page, so the step count doesn't change under anyone afterwards.
  useEffect(() => {
    if (visible && step < 4) setOffersHealth(health.available && !health.connected);
  }, [health.available, health.connected, step, visible]);

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: shownStep / totalSteps,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [progressAnim, shownStep, totalSteps]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const analysisBarWidth = analysisBarAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['8%', '100%'],
  });

  useEffect(() => {
    if (hasEditedTargetWeight) return;
    const next = defaultTargetWeight(goalType, currentWeightKg);
    setTargetWeightKg(next);
    setTargetWeightText(next.toFixed(1));
  }, [currentWeightKg, goalType, hasEditedTargetWeight]);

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
      reminders: customReminders,
    }),
    [customReminders, goals, plan],
  );


  const builtBiometrics: UserBiometrics = useMemo(
    () => ({
      sex,
      age,
      heightCm,
      currentWeightKg,
      targetWeightKg: goalType === 'maintain' ? currentWeightKg : targetWeightKg,
      activityLevel,
      goalType,
      weeklyRateKg: plan.weeklyRateKg,
      trainingStyles,
      sports,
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
      sports,
      targetWeightKg,
      trainingStyles,
    ],
  );

  // Trigger Step 5 animated 3-step AI analysis in parallel with generateAiOnboardingPlan
  const biometricsRef = useRef<UserBiometrics>(builtBiometrics);
  biometricsRef.current = builtBiometrics;
  const planTarget = useMemo(
    () => ({ caloriesKcal: plan.caloriesKcal, proteinG: plan.proteinG }),
    [plan.caloriesKcal, plan.proteinG],
  );
  const planTargetRef = useRef(planTarget);
  planTargetRef.current = planTarget;

  const startStep5Analysis = useCallback(() => {
    setAnalysisPhase('analyzing');
    setCompletedAnalysisSteps(0);
    setAiPlan(null);
    analysisBarAnim.setValue(0.05);
    revealFadeAnim.setValue(0);

    Animated.timing(analysisBarAnim, {
      toValue: 0.94,
      duration: MIN_ANALYSIS_MS - 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [analysisBarAnim, revealFadeAnim]);

  useEffect(() => {
    if (!visible || step !== 5) return;

    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const currentBiometrics = biometricsRef.current;
    const currentTarget = planTargetRef.current;

    startStep5Analysis();

    // Parallel AI plan generation with graceful local fallback
    const planPromise: Promise<PersonalizedAiPlan> = Promise.race([
      generateAiOnboardingPlan(currentBiometrics, undefined, undefined, currentTarget),
      new Promise<PersonalizedAiPlan>((_, reject) => {
        timers.push(setTimeout(() => reject(new Error('plan timeout')), MAX_PLAN_WAIT_MS));
      }),
    ]).catch(() => buildFallbackOnboardingPlan(currentBiometrics, currentTarget));

    const minTimerPromise = new Promise<void>((resolve) => {
      timers.push(
        setTimeout(() => {
          if (!cancelled) setCompletedAnalysisSteps(1);
        }, 650),
      );
      timers.push(
        setTimeout(() => {
          if (!cancelled) setCompletedAnalysisSteps(2);
        }, 1300),
      );
      timers.push(
        setTimeout(() => {
          if (!cancelled) setCompletedAnalysisSteps(3);
          resolve();
        }, MIN_ANALYSIS_MS),
      );
    });

    void Promise.all([planPromise, minTimerPromise]).then(([resolvedPlan]) => {
      if (cancelled) return;
      Animated.timing(analysisBarAnim, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
      setAiPlan(resolvedPlan);
      setCompletedAnalysisSteps(3);
      timers.push(
        setTimeout(() => {
          if (cancelled) return;
          setAnalysisPhase('ready');
          playGoalComplete();
          scrollRef.current?.scrollTo({ y: 0, animated: false });
          Animated.timing(revealFadeAnim, {
            toValue: 1,
            duration: 360,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        }, 260),
      );
    });

    return () => {
      cancelled = true;
      for (const timer of timers) {
        clearTimeout(timer);
      }
    };
  }, [analysisBarAnim, revealFadeAnim, startStep5Analysis, step, visible]);

  const activePlanDetails = useMemo(
    () => aiPlan ?? buildFallbackOnboardingPlan(builtBiometrics, planTarget),
    [aiPlan, builtBiometrics, planTarget],
  );

  const displayStrategies = useMemo(
    () => pickTopStrategies(activePlanDetails.dailyStrategy, [...trainingStyles, ...sports]),
    [activePlanDetails.dailyStrategy, sports, trainingStyles],
  );

  const commitAgeText = () => {
    const parsed = Number.parseInt(ageText.replace(/[^0-9]/g, ''), 10);
    const next = Number.isFinite(parsed) ? clamp(parsed, 16, 75) : age;
    setAge(next);
    setAgeText(String(next));
  };

  const commitHeightText = () => {
    const parsed = Number.parseInt(heightText.replace(/[^0-9]/g, ''), 10);
    const next = Number.isFinite(parsed) ? clamp(parsed, 130, 230) : heightCm;
    setHeightCm(next);
    setHeightText(String(next));
  };

  const commitCurrentWeightText = () => {
    const parsed = Number.parseFloat(currentWeightText.replace(',', '.'));
    const next = Number.isFinite(parsed)
      ? clamp(Math.round(parsed * 10) / 10, 35, 220)
      : currentWeightKg;
    setCurrentWeightKg(next);
    setCurrentWeightText(next.toFixed(1));
  };

  const commitTargetWeightText = () => {
    const parsed = Number.parseFloat(targetWeightText.replace(',', '.'));
    const next = Number.isFinite(parsed)
      ? clamp(Math.round(parsed * 10) / 10, 35, 220)
      : targetWeightKg;
    // Only a changed number counts as their own; tapping in and out doesn't.
    if (next !== targetWeightKg) setHasEditedTargetWeight(true);
    setTargetWeightKg(next);
    setTargetWeightText(next.toFixed(1));
    return next;
  };

  const goNext = () => {
    if (step === 1) commitAgeText();
    if (step === 2) {
      commitHeightText();
      commitCurrentWeightText();
    }
    if (step === 3 && goalType !== 'maintain') {
      const problem = targetProblem(goalType, currentWeightKg, commitTargetWeightText());
      if (problem) {
        Alert.alert('Check your target weight', problem);
        return;
      }
    }
    if (step === 5 && keepsAi) {
      playTap();
      void persistAndComplete({ mode: providerState.preferredMode });
      return;
    }
    playTap();
    if (step === 4 && offersHealth && !onHealthPage) {
      setOnHealthPage(true);
      return;
    }
    setOnHealthPage(false);
    setStep((prev) => Math.min(6, prev + 1) as OnboardingStep);
  };

  const handleConnectHealth = async () => {
    playTap();
    // On a failure it says why, and this page stays so they can try again or move on.
    if (await connectHealth()) goNext();
  };

  const goBack = () => {
    playTap();
    if (onHealthPage) {
      setOnHealthPage(false);
      return;
    }
    if (step === 5 && offersHealth) setOnHealthPage(!health.connected);
    setStep((prev) => Math.max(0, prev - 1) as OnboardingStep);
  };

  const handleSelectGoalType = (next: FitnessGoalType) => {
    playTap();
    setGoalType(next);
    // A target on the wrong side of the new goal can't be kept, so suggest one that fits.
    if (targetProblem(next, currentWeightKg, targetWeightKg)) setHasEditedTargetWeight(false);
  };

  const handleToggleTrainingStyle = (styleId: TrainingStyle) => {
    playTap();
    setTrainingStyles((prev) =>
      prev.includes(styleId) ? prev.filter((item) => item !== styleId) : [...prev, styleId],
    );
  };

  const handleToggleSport = (name: string) => {
    playTap();
    setSports((prev) => (prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name]));
  };

  const handleToggleOnboardingReminder = (meal: ReminderMealKey, enabled: boolean) => {
    playTap();
    setCustomReminders((prev) => ({
      ...prev,
      [meal]: { ...prev[meal], enabled },
    }));
  };

  const handleSetOnboardingReminderTime = (
    meal: ReminderMealKey,
    hour: number,
    minute: number,
  ) => {
    playTap();
    setCustomReminders((prev) => ({
      ...prev,
      [meal]: { ...prev[meal], hour, minute },
    }));
  };

  const handleShiftOnboardingReminder = (
    meal: ReminderMealKey,
    deltaMinutes: number,
  ) => {
    playTap();
    setCustomReminders((prev) => {
      const shifted = shiftReminderTime(
        prev[meal].hour,
        prev[meal].minute,
        deltaMinutes,
      );
      return {
        ...prev,
        [meal]: { ...prev[meal], hour: shifted.hour, minute: shifted.minute },
      };
    });
  };

  const persistAndComplete = async (options: {
    mode: AiProviderMode;
    geminiKey?: string;
    userTier?: 'byok_free' | 'paid_pro';
    subscriptionPlan?: 'none' | 'trial' | 'pro_monthly' | 'pro_annual' | 'byok_dev';
  }) => {
    setSaving(true);
    try {
      const finalGoals: DailyGoals = { ...builtGoals, reminders: customReminders };
      await saveBiometrics(builtBiometrics);
      await saveGoals(finalGoals, { syncReminders: false });
      void scheduleMealReminders(customReminders);
      if (options.subscriptionPlan) {
        await saveSubscriptionPlan(options.subscriptionPlan);
      } else if (options.userTier) {
        await saveProviderSettings({ userTier: options.userTier });
      }
      await completeOnboarding({
        mode: options.mode,
        geminiKey: options.geminiKey,
        goals: finalGoals,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSkipOnboarding = async () => {
    playTap();
    if (hasOnboarded) {
      closeOnboardingModal();
      return;
    }
    setSaving(true);
    try {
      await completeOnboarding({ mode: 'local_heuristic' });
    } finally {
      setSaving(false);
    }
  };

  const handleStartTrial = async () => {
    playStreakEvolve();
    setSaving(true);
    try {
      await ensureAndSyncCloudSession();
      await persistAndComplete({
        mode: 'local_heuristic',
        userTier: 'paid_pro',
        subscriptionPlan: 'trial',
      });
    } finally {
      setSaving(false);
    }
  };

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const handleBoughtPro = async () => {
    setSaving(true);
    try {
      await persistAndComplete({ mode: 'local_heuristic', userTier: 'paid_pro', subscriptionPlan: 'pro_monthly' });
    } finally {
      setSaving(false);
    }
  };

  const handleContinueOffline = async () => {
    playTap();
    await persistAndComplete({
      mode: 'local_heuristic',
      userTier: 'byok_free',
      subscriptionPlan: 'none',
    });
  };

  const goalDeltaLabel =
    Math.abs(plan.dailyDeltaKcal) < 10 // the target is rounded to the nearest 10
      ? 'Maintenance'
      : `${plan.dailyDeltaKcal > 0 ? '+' : '−'}${Math.abs(plan.dailyDeltaKcal)} kcal/day`;

  const sexLabel = sex === 'male' ? 'Male' : sex === 'female' ? 'Female' : 'Unspecified';
  const activityMeta =
    ACTIVITY_OPTIONS.find((a) => a.id === activityLevel) ?? ACTIVITY_OPTIONS[1];

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        if (showScienceModal) {
          setShowScienceModal(false);
        } else if (step > 0) {
          goBack();
        } else if (hasOnboarded) {
          void handleSkipOnboarding();
        }
      }}
    >
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior="padding"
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
                onPress={() => void handleSkipOnboarding()}
                hitSlop={10}
                style={({ pressed }) => [styles.skipBtn, pressed && { opacity: 0.6 }]}
              >
                <Text style={styles.skipText}>{hasOnboarded ? 'Cancel' : 'Skip'}</Text>
              </Pressable>
            ) : (
              <Text style={styles.stepCounter}>
                {shownStep}/{totalSteps}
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
            {/*  STEP 0 — WELCOME WITH KAKI MASCOT                             */}
            {/* -------------------------------------------------------------- */}
            {step === 0 && (
              <View style={styles.welcomeWrap}>
                <View style={styles.welcomeHero}>
                  <View style={styles.mascotWelcomeStage}>
                    <View style={styles.mascotWelcomeHalo}>
                      <MyKaki size={132} pose="wave" animated />
                    </View>
                    <View style={styles.welcomeSpeechPill}>
                      <Text style={styles.welcomeSpeechText}>
                        Hi, I&apos;m Kaki! Let&apos;s grow strong together.
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.welcomeEyebrow}>OTTERLY FIT · SINGAPORE</Text>
                  <Text maxFontSizeMultiplier={1.3} style={styles.welcomeTitle}>
                    Singapore&apos;s smartest food &amp; fitness companion.
                  </Text>
                  <Text style={styles.welcomeSubtitle}>
                    Made for hawker lunches, kopitiam drinks, and real training days — calm, effortless, and private.
                  </Text>
                </View>

                <View style={styles.valueList}>
                  <View style={styles.valueRow}>
                    <View style={[styles.valueIconBox, { backgroundColor: colors.primarySoft }]}>
                      <UtensilsIcon size={16} color={colors.primaryDark} />
                    </View>
                    <View style={styles.valueTextCol}>
                      <Text style={styles.valueTitle}>
                        Hawker and restaurant food, counted
                      </Text>
                      <Text style={styles.valueSub}>
                        2,900+ local and regional dishes
                      </Text>
                    </View>
                  </View>

                  <View style={styles.hairlineDivider} />

                  <View style={styles.valueRow}>
                    <View style={[styles.valueIconBox, { backgroundColor: colors.surfaceSubtle }]}>
                      <DumbbellIcon size={16} color={colors.ink} />
                    </View>
                    <View style={styles.valueTextCol}>
                      <Text style={styles.valueTitle}>Strength, running &amp; hybrid training</Text>
                      <Text style={styles.valueSub}>
                        Gym, HYROX, BFT, Revel, F45 &amp; SG IPPT in one place
                      </Text>
                    </View>
                  </View>

                  <View style={styles.hairlineDivider} />

                  <View style={styles.valueRow}>
                    <View style={[styles.valueIconBox, { backgroundColor: colors.proteinSoft }]}>
                      <ShieldIcon size={16} color={colors.protein} />
                    </View>
                    <View style={styles.valueTextCol}>
                      <Text style={styles.valueTitle}>
                        Private progress vault that stays on your phone
                      </Text>
                      <Text style={styles.valueSub}>
                        {vaultOnboardingCopy()}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={{ marginTop: spacing.md }}>
                  <Pressable
                    onPress={() => {
                      playTap();
                      setInviteExpanded((prev) => {
                        const next = !prev;
                        if (next) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
                        return next;
                      });
                    }}
                    hitSlop={8}
                    accessibilityRole="button"
                    style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 10 }}
                  >
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.primaryDark }}>
                      {inviteExpanded ? 'Hide invite code' : 'Have a friend\u2019s invite code?'}
                    </Text>
                  </Pressable>
                  {inviteExpanded ? (
                    <View
                      style={{
                        marginTop: spacing.xs,
                        gap: spacing.xs,
                        padding: spacing.md,
                        borderRadius: radii.lg,
                        borderWidth: 1,
                        borderColor: colors.border,
                        backgroundColor: colors.surface,
                      }}
                    >
                      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                        <TextInput
                          value={inviteCodeInput}
                          onChangeText={(text) => setInviteCodeInput(text.toUpperCase())}
                          placeholder="e.g. KAKI28"
                          placeholderTextColor={colors.inkMuted}
                          autoCapitalize="characters"
                          autoCorrect={false}
                          maxLength={10}
                          onFocus={
                            Platform.OS === 'android'
                              ? () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 260)
                              : undefined
                          }
                          style={{
                            flex: 1,
                            minHeight: 42,
                            borderRadius: radii.md,
                            borderWidth: 1,
                            borderColor: colors.borderStrong,
                            backgroundColor: colors.surfaceSubtle,
                            paddingHorizontal: spacing.md,
                            fontSize: 15,
                            fontWeight: '700',
                            letterSpacing: 1.5,
                            color: colors.ink,
                          }}
                          accessibilityLabel="Friend's invite code"
                        />
                        <Pressable
                          disabled={inviteBusy}
                          onPress={() => {
                            const cleaned = normalizeInviteCode(inviteCodeInput);
                            if (cleaned.length < 4) {
                              setInviteFeedback({ ok: false, text: 'Enter a valid 6-letter code.' });
                              return;
                            }
                            playTap();
                            setInviteBusy(true);
                            setInviteFeedback(null);
                            void applyInviteCode(cleaned)
                              .then((res) => {
                                if (res.ok) {
                                  setInviteFeedback({ ok: true, text: 'Code added! Log on 3 days to unlock both rewards.' });
                                } else {
                                  setInviteFeedback({ ok: false, text: res.message });
                                }
                              })
                              .finally(() => setInviteBusy(false));
                          }}
                          style={{
                            minWidth: 74,
                            minHeight: 42,
                            borderRadius: radii.md,
                            backgroundColor: colors.ink,
                            alignItems: 'center',
                            justifyContent: 'center',
                            paddingHorizontal: spacing.md,
                            opacity: inviteBusy ? 0.6 : 1,
                          }}
                          accessibilityRole="button"
                        >
                          <Text style={{ fontSize: 14, fontWeight: '700', color: colors.inkInverse }}>
                            {inviteBusy ? '…' : 'Apply'}
                          </Text>
                        </Pressable>
                      </View>
                      {inviteFeedback ? (
                        <Text
                          style={{
                            fontSize: 12.5,
                            fontWeight: '600',
                            color: inviteFeedback.ok ? colors.protein : colors.danger,
                          }}
                        >
                          {inviteFeedback.text}
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 1 — SEX & AGE                                            */}
            {/* -------------------------------------------------------------- */}
            {step === 1 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 1 · ABOUT YOU</Text>
                  <Text style={styles.title}>Sex &amp; age</Text>
                  <Text style={styles.subtitle}>
                    Helps us estimate your daily energy needs accurately.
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
                            playTap();
                            setSex(opt.id);
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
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
                  <Text style={styles.fieldLabel}>AGE</Text>
                  <View style={styles.stepperCard}>
                    <Pressable
                      onPress={() => {
                        playTap();
                        setAge((v) => {
                          const next = clamp(v - 1, 16, 75);
                          setAgeText(String(next));
                          return next;
                        });
                      }}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        pressed && styles.stepperBtnPressed,
                      ]}
                      accessibilityLabel="Decrease age"
                    >
                      <MinusIcon size={18} color={colors.ink} />
                    </Pressable>

                    <View style={styles.stepperValueWrap}>
                      <TextInput
                        value={ageText}
                        onChangeText={(raw) => {
                          setAgeText(raw.replace(/[^0-9]/g, ''));
                        }}
                        onBlur={commitAgeText}
                        keyboardType="number-pad"
                        maxLength={2}
                        style={styles.stepperInput}
                      />
                      <Text style={styles.stepperUnit}>years old</Text>
                    </View>

                    <Pressable
                      onPress={() => {
                        playTap();
                        setAge((v) => {
                          const next = clamp(v + 1, 16, 75);
                          setAgeText(String(next));
                          return next;
                        });
                      }}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        pressed && styles.stepperBtnPressed,
                      ]}
                      accessibilityLabel="Increase age"
                    >
                      <PlusIcon size={18} color={colors.ink} />
                    </Pressable>
                  </View>
                </View>
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 2 — HEIGHT & WEIGHT                                      */}
            {/* -------------------------------------------------------------- */}
            {step === 2 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 2 · YOUR MEASUREMENTS</Text>
                  <Text style={styles.title}>Height &amp; weight</Text>
                  <Text style={styles.subtitle}>
                    Helps us estimate your daily energy needs accurately and tailor your protein &amp; hydration targets.
                  </Text>
                </View>

                <View style={styles.section}>
                  <Text style={styles.fieldLabel}>HEIGHT (CM)</Text>
                  <View style={styles.stepperCard}>
                    <Pressable
                      onPress={() => {
                        playTap();
                        setHeightCm((v) => {
                          const next = clamp(v - 1, 130, 230);
                          setHeightText(String(next));
                          return next;
                        });
                      }}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        pressed && styles.stepperBtnPressed,
                      ]}
                      accessibilityLabel="Decrease height"
                    >
                      <MinusIcon size={18} color={colors.ink} />
                    </Pressable>

                    <View style={styles.stepperValueWrap}>
                      <TextInput
                        value={heightText}
                        onChangeText={(raw) => {
                          setHeightText(raw.replace(/[^0-9]/g, ''));
                        }}
                        onBlur={commitHeightText}
                        keyboardType="number-pad"
                        maxLength={3}
                        style={styles.stepperInput}
                      />
                      <Text style={styles.stepperUnit}>cm</Text>
                    </View>

                    <Pressable
                      onPress={() => {
                        playTap();
                        setHeightCm((v) => {
                          const next = clamp(v + 1, 130, 230);
                          setHeightText(String(next));
                          return next;
                        });
                      }}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        pressed && styles.stepperBtnPressed,
                      ]}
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
                        playTap();
                        setCurrentWeightKg((v) => {
                          const next = clamp(Math.round((v - 0.5) * 10) / 10, 35, 220);
                          setCurrentWeightText(next.toFixed(1));
                          return next;
                        });
                      }}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        pressed && styles.stepperBtnPressed,
                      ]}
                      accessibilityLabel="Decrease weight"
                    >
                      <MinusIcon size={18} color={colors.ink} />
                    </Pressable>

                    <View style={styles.stepperValueWrap}>
                      <TextInput
                        value={currentWeightText}
                        onChangeText={(raw) => {
                          const cleaned = raw.replace(/[^0-9.,]/g, '');
                          setCurrentWeightText(cleaned);
                          const parsed = Number.parseFloat(cleaned.replace(',', '.'));
                          if (Number.isFinite(parsed) && parsed >= 35 && parsed <= 220) {
                            const rounded = Math.round(parsed * 10) / 10;
                            setCurrentWeightKg(rounded);
                          }
                        }}
                        onBlur={commitCurrentWeightText}
                        keyboardType="decimal-pad"
                        maxLength={5}
                        accessibilityLabel="Current weight in kilograms"
                        style={styles.stepperInput}
                      />
                      <Text style={styles.stepperUnit}>kg</Text>
                    </View>

                    <Pressable
                      onPress={() => {
                        playTap();
                        setCurrentWeightKg((v) => {
                          const next = clamp(Math.round((v + 0.5) * 10) / 10, 35, 220);
                          setCurrentWeightText(next.toFixed(1));
                          return next;
                        });
                      }}
                      style={({ pressed }) => [
                        styles.stepperBtn,
                        pressed && styles.stepperBtnPressed,
                      ]}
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
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 3 — GOAL & TARGET PACE                                   */}
            {/* -------------------------------------------------------------- */}
            {step === 3 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 3 · YOUR GOAL</Text>
                  <Text style={styles.title}>Goal &amp; target pace</Text>
                  <Text style={styles.subtitle}>
                    Pick your main focus right now. You can change phases anytime without losing progress.
                  </Text>
                </View>

                <View style={styles.optionStack}>
                  {GOAL_OPTIONS.map((opt) => {
                    const active = goalType === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => handleSelectGoalType(opt.id)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: active }}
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

                {goalType !== 'maintain' && (
                  <View style={styles.section}>
                    <Text style={styles.fieldLabel}>TARGET WEIGHT (KG)</Text>
                    <View style={styles.inlineStepper}>
                      <Pressable
                        onPress={() => {
                          playTap();
                          setHasEditedTargetWeight(true);
                          setTargetWeightKg((v) => {
                            const next = clamp(Math.round((v - 0.5) * 10) / 10, 35, 220);
                            setTargetWeightText(next.toFixed(1));
                            return next;
                          });
                        }}
                        style={({ pressed }) => [
                          styles.inlineStepBtn,
                          pressed && styles.stepperBtnPressed,
                        ]}
                      >
                        <MinusIcon size={16} color={colors.ink} />
                      </Pressable>
                      <View style={styles.inlineStepCenter}>
                        <View style={styles.inlineWeightInputRow}>
                          <TextInput
                            value={targetWeightText}
                            onChangeText={(raw) => {
                              const cleaned = raw.replace(/[^0-9.,]/g, '');
                              setHasEditedTargetWeight(true);
                              setTargetWeightText(cleaned);
                              const parsed = Number.parseFloat(cleaned.replace(',', '.'));
                              if (Number.isFinite(parsed) && parsed >= 35 && parsed <= 220) {
                                setTargetWeightKg(Math.round(parsed * 10) / 10);
                              }
                            }}
                            onBlur={commitTargetWeightText}
                            keyboardType="decimal-pad"
                            maxLength={5}
                            accessibilityLabel="Target weight in kilograms"
                            style={styles.inlineStepInput}
                          />
                          <Text style={styles.inlineStepUnit}>kg</Text>
                        </View>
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
                          playTap();
                          setHasEditedTargetWeight(true);
                          setTargetWeightKg((v) => {
                            const next = clamp(Math.round((v + 0.5) * 10) / 10, 35, 220);
                            setTargetWeightText(next.toFixed(1));
                            return next;
                          });
                        }}
                        style={({ pressed }) => [
                          styles.inlineStepBtn,
                          pressed && styles.stepperBtnPressed,
                        ]}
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
                                playTap();
                                setPaceKgPerWeek(pace.rate);
                              }}
                              accessibilityRole="button"
                              accessibilityState={{ selected: active }}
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
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 4 — ACTIVITY & TRAINING STYLE                            */}
            {/* -------------------------------------------------------------- */}
            {step === 4 && onHealthPage && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP {shownStep} · {healthPlatformName().toUpperCase()}</Text>
                  <Text style={styles.title}>Bring in your steps and workouts</Text>
                  <Text style={styles.subtitle}>
                    Connect {healthPlatformName()} once and your day fills in by itself.
                  </Text>
                </View>
                <HealthIntro />
              </View>
            )}

            {step === 4 && !onHealthPage && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP 4 · YOUR ROUTINE</Text>
                  <Text style={styles.title}>Activity &amp; training style</Text>
                  <Text style={styles.subtitle}>
                    Helps us estimate your daily energy needs accurately and tailor your meal strategy around your workouts.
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
                            playTap();
                            setActivityLevel(opt.id);
                          }}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: active }}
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
                  <Text style={styles.fieldLabel}>GYM, RUNS AND CLASSES (SELECT ANY)</Text>
                  <View style={styles.chipGrid}>
                    {TRAINING_STYLE_OPTIONS.map((styleOpt) => {
                      const active = trainingStyles.includes(styleOpt.id);
                      return (
                        <Pressable
                          key={styleOpt.id}
                          onPress={() => handleToggleTrainingStyle(styleOpt.id)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={[styles.styleChip, active && styles.styleChipActive]}
                        >
                          {active && (
                            <CheckIcon size={13} color={colors.inkInverse} strokeWidth={2.8} />
                          )}
                          <Text
                            style={[styles.styleChipText, active && styles.styleChipTextActive]}
                          >
                            {styleOpt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.section}>
                  <Text style={styles.fieldLabel}>SPORTS (SELECT ANY)</Text>
                  <View style={styles.chipGrid}>
                    {sportsToOffer(sports, showAllSports).map((name) => {
                      const active = sports.includes(name);
                      return (
                        <Pressable
                          key={name}
                          onPress={() => handleToggleSport(name)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={[styles.styleChip, active && styles.styleChipActive]}
                          testID={`plan-sport-${name.toLowerCase().replace(/ /g, '-')}`}
                        >
                          {active && <CheckIcon size={13} color={colors.inkInverse} strokeWidth={2.8} />}
                          <Text style={[styles.styleChipText, active && styles.styleChipTextActive]}>{name}</Text>
                        </Pressable>
                      );
                    })}
                    {!showAllSports && (
                      <Pressable
                        onPress={() => {
                          playTap();
                          setShowAllSports(true);
                        }}
                        accessibilityRole="button"
                        style={[styles.styleChip, styles.moreChip]}
                        testID="plan-more-sports"
                      >
                        <Text style={[styles.styleChipText, styles.moreChipText]}>More sports</Text>
                      </Pressable>
                    )}
                  </View>
                </View>

                <View style={styles.section}>
                  <View style={styles.reminderCard}>
                    <View style={styles.reminderCardHead}>
                      <View style={styles.reminderBellBox}>
                        <BellIcon size={16} color={colors.protein} />
                      </View>
                      <View style={styles.reminderCardHeadText}>
                        <Text style={styles.reminderCardTitle}>Meal reminders</Text>
                        <Text style={styles.reminderCardSub}>
                          When do you usually eat?
                        </Text>
                      </View>
                    </View>

                    <View style={styles.reminderCardHintRow}>
                      <Text style={styles.reminderMicroLabel}>
                        TAP − OR + FOR 15 MINUTES, OR TAP THE TIME
                      </Text>
                    </View>

                    <View style={styles.reminderRows}>
                      {REMINDER_MEAL_ORDER.map((mealKey, idx) => {
                        const cfg = customReminders[mealKey];
                        const meta = mealTypeMeta[mealKey];
                        const time24 = formatReminderTime24(cfg.hour, cfg.minute);
                        const time12 = formatReminderTime12(cfg.hour, cfg.minute);
                        const isExpanded = expandedReminder === mealKey;
                        const presets = REMINDER_PRESETS[mealKey];

                        return (
                          <View key={mealKey}>
                            {idx > 0 && <View style={styles.hairlineDivider} />}
                            <View style={styles.reminderRow}>
                              <View style={styles.reminderMealLeft}>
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
                                <View style={styles.reminderLabelStack}>
                                  <Text
                                    maxFontSizeMultiplier={1.2}
                                    style={[
                                      styles.reminderMealTitle,
                                      !cfg.enabled && styles.reminderMealTitleMuted,
                                    ]}
                                    numberOfLines={1}
                                  >
                                    {meta.label}
                                  </Text>
                                  <Text maxFontSizeMultiplier={1.4} style={styles.reminderMealSub}>
                                    {cfg.enabled ? time12 : 'Off'}
                                  </Text>
                                </View>
                              </View>

                              <View style={styles.reminderRowRight}>
                                <View
                                  style={[
                                    styles.inlineTimePill,
                                    isExpanded && styles.inlineTimePillActive,
                                    !cfg.enabled && styles.inlineTimePillMuted,
                                  ]}
                                >
                                  <Pressable
                                    onPress={() =>
                                      handleShiftOnboardingReminder(mealKey, -15)
                                    }
                                    hitSlop={4}
                                    style={({ pressed }) => [
                                      styles.inlineTimeStepBtn,
                                      pressed && styles.cardPressed,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Move ${meta.label} reminder 15 minutes earlier`}
                                  >
                                    <MinusIcon size={12} color={colors.ink} />
                                  </Pressable>

                                  <Pressable
                                    onPress={() => {
                                      playTap();
                                      setExpandedReminder((prev) =>
                                        prev === mealKey ? null : mealKey,
                                      );
                                    }}
                                    style={({ pressed }) => [
                                      styles.inlineTimeValueBtn,
                                      pressed && styles.cardPressed,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityState={{ expanded: isExpanded }}
                                    accessibilityLabel={`Toggle quick presets for ${meta.label}, currently ${time12}`}
                                  >
                                    <Text
                                      maxFontSizeMultiplier={1.2}
                                      style={[
                                        styles.inlineTimeValue,
                                        isExpanded && styles.inlineTimeValueActive,
                                      ]}
                                    >
                                      {time24}
                                    </Text>
                                  </Pressable>

                                  <Pressable
                                    onPress={() =>
                                      handleShiftOnboardingReminder(mealKey, 15)
                                    }
                                    hitSlop={4}
                                    style={({ pressed }) => [
                                      styles.inlineTimeStepBtn,
                                      pressed && styles.cardPressed,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Move ${meta.label} reminder 15 minutes later`}
                                  >
                                    <PlusIcon size={12} color={colors.ink} />
                                  </Pressable>
                                </View>

                                <Switch
                                  accessibilityLabel={`${meta.label} reminder`}
                                  value={cfg.enabled}
                                  onValueChange={(v) =>
                                    handleToggleOnboardingReminder(mealKey, v)
                                  }
                                  trackColor={{
                                    false: colors.borderStrong,
                                    true: colors.primary,
                                  }}
                                  thumbColor="#FFFFFF"
                                />
                              </View>
                            </View>

                            {isExpanded && (
                              <View style={styles.reminderPresetsTray}>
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
                                        handleSetOnboardingReminderTime(
                                          mealKey,
                                          preset.hour,
                                          preset.minute,
                                        )
                                      }
                                      style={({ pressed }) => [
                                        styles.reminderPresetChip,
                                        active && styles.reminderPresetChipActive,
                                        pressed && styles.cardPressed,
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
                            )}
                          </View>
                        );
                      })}
                    </View>
                  </View>
                </View>
              </View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 5 — ANIMATED ANALYSIS & PERSONALIZED PLAN REVEAL         */}
            {/* -------------------------------------------------------------- */}
            {step === 5 && analysisPhase === 'analyzing' && (
              <View style={styles.analysisWrap}>
                <View style={styles.analysisMascotBox}>
                  <MyKaki size={112} pose="think" animated />
                </View>

                <View style={styles.analysisHeader}>
                  <Text style={styles.overline}>PERSONALISING YOUR PLAN</Text>
                  <Text style={styles.analysisTitle}>
                    Putting your numbers together...
                  </Text>
                  <Text style={styles.analysisSubtitle}>
                    Tailoring your daily targets around your body, training routine, and Singapore meals.
                  </Text>
                </View>

                <View style={styles.analysisProgressCard}>
                  <View style={styles.analysisBarTrack}>
                    <Animated.View
                      style={[styles.analysisBarFill, { width: analysisBarWidth }]}
                    />
                  </View>

                  <View style={styles.analysisStepsList}>
                    {ANALYSIS_STEPS.map((label, idx) => {
                      const done = completedAnalysisSteps > idx;
                      const active = completedAnalysisSteps === idx;
                      return (
                        <View
                          key={label}
                          style={[
                            styles.analysisStepRow,
                            active && styles.analysisStepRowActive,
                            done && styles.analysisStepRowDone,
                          ]}
                        >
                          <View
                            style={[
                              styles.analysisStepIndicator,
                              done && styles.analysisStepIndicatorDone,
                              active && styles.analysisStepIndicatorActive,
                            ]}
                          >
                            {done ? (
                              <CheckIcon size={12} color={colors.inkInverse} strokeWidth={3} />
                            ) : active ? (
                              <ActivityIndicator size="small" color={colors.primary} />
                            ) : (
                              <View style={styles.analysisPendingDot} />
                            )}
                          </View>
                          <Text
                            style={[
                              styles.analysisStepText,
                              active && styles.analysisStepTextActive,
                              done && styles.analysisStepTextDone,
                            ]}
                          >
                            {label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>

                <Text style={styles.analysisFootnote}>
                  {sexLabel} · {age} yrs · {heightCm} cm · {currentWeightKg.toFixed(1)} kg
                </Text>
              </View>
            )}

            {step === 5 && analysisPhase === 'ready' && (
              <Animated.View style={[styles.stepWrap, { opacity: revealFadeAnim }]}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP {shownStep} · YOUR TARGETS</Text>
                  <Text style={styles.title}>Your personal plan</Text>
                  <Text style={styles.subtitle}>
                    Built around your body, training week, and everyday Singapore food.
                  </Text>
                </View>

                {/* Obsidian Hero Card */}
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

                  {/* Plain-English Resting Burn / Daily Burn / Water */}
                  <View style={styles.metaGrid}>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>RESTING BURN</Text>
                      <Text style={styles.metaVal}>
                        {plan.bmrKcal.toLocaleString()}
                      </Text>
                    </View>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>DAILY BURN</Text>
                      <Text style={styles.metaVal}>
                        {plan.tdeeKcal.toLocaleString()}
                      </Text>
                    </View>
                    <View style={styles.metaCell}>
                      <Text style={styles.metaLabel}>WATER</Text>
                      <Text style={styles.metaVal}>
                        {(plan.waterMl / 1000).toFixed(2)} L
                      </Text>
                    </View>
                  </View>

                  {/* Projected Target Date */}
                  <View style={styles.projectionRow}>
                    <TargetIcon size={14} color={colors.primary} />
                    <Text style={styles.projectionText}>
                      {plan.projectedDate && plan.projectedWeeks
                        ? `Target ${targetWeightKg.toFixed(1)} kg in ~${plan.projectedWeeks} wks · est. ${plan.projectedDate}`
                        : `Steady maintenance baseline · ${currentWeightKg.toFixed(1)} kg`}
                    </Text>
                  </View>

                  {/* Discreet Science Explainer Trigger */}
                  <Pressable
                    onPress={() => {
                      playTap();
                      setShowScienceModal(true);
                    }}
                    style={({ pressed }) => [
                      styles.howCalcPill,
                      pressed && { opacity: 0.72 },
                    ]}
                    accessibilityRole="button"
                  >
                    <InfoCircleIcon size={13} color="rgba(255,255,255,0.8)" />
                    <Text style={styles.howCalcText}>How this was calculated</Text>
                  </Pressable>
                </View>

                {/* Kaki's Note (whyThisTarget) */}
                <View style={styles.insightCard}>
                  <View style={styles.kakiNoteHeader}>
                    <View style={styles.kakiNoteAvatar}>
                      <MyKaki size={44} face mood="proud" />
                    </View>
                    <View style={styles.flex}>
                      <Text style={styles.insightEyebrow}>KAKI&apos;S NOTE</Text>
                      <Text style={styles.insightTitle}>Why this plan fits you</Text>
                    </View>
                  </View>
                  <Text style={styles.insightBody}>
                    {stripAcronymJargon(activePlanDetails.whyThisTarget)}
                  </Text>
                </View>

                {/* Your Daily Strategy (3 crisp bullet cards) */}
                <View style={styles.insightSection}>
                  <Text style={styles.fieldLabel}>YOUR DAILY STRATEGY</Text>
                  <View style={styles.strategyList}>
                    {displayStrategies.map((item, idx) => (
                      <View key={`${idx}-${item.slice(0, 16)}`} style={styles.strategyCard}>
                        <View style={styles.strategyNumber}>
                          <Text style={styles.strategyNumberText}>{idx + 1}</Text>
                        </View>
                        <Text style={styles.strategyText}>
                          {stripAcronymJargon(item)}
                        </Text>
                      </View>
                    ))}
                  </View>
                </View>

                {/* Smart Singapore Swaps */}
                {activePlanDetails.sgMealSwaps.length > 0 && (
                  <View style={styles.insightSection}>
                    <Text style={styles.fieldLabel}>SMART SINGAPORE SWAPS</Text>
                    <View style={styles.swapsList}>
                      {activePlanDetails.sgMealSwaps.slice(0, 3).map((swap, idx) => (
                        <View key={`${idx}-${swap.tryThis.slice(0, 14)}`} style={styles.swapCard}>
                          <View style={styles.swapTopRow}>
                            <Text style={styles.swapInsteadLabel}>INSTEAD OF</Text>
                            {swap.savedKcal > 0 && (
                              <View style={styles.saveKcalPill}>
                                <Text style={styles.saveKcalText}>
                                  Save ~{swap.savedKcal} kcal
                                </Text>
                              </View>
                            )}
                          </View>
                          <Text style={styles.swapInsteadText}>{swap.insteadOf}</Text>
                          <View style={styles.swapArrowRow}>
                            <ArrowRightMiniIcon size={13} color={colors.protein} />
                            <Text style={styles.swapTryText}>{swap.tryThis}</Text>
                          </View>
                        </View>
                      ))}
                    </View>
                  </View>
                )}

                {/* Weekly Roadmap */}
                {activePlanDetails.weeklyMilestones.length > 0 && (
                  <View style={styles.insightCard}>
                    <Text style={styles.insightEyebrow}>WEEKLY ROADMAP</Text>
                    <View style={styles.roadmapList}>
                      {activePlanDetails.weeklyMilestones.map((milestone, idx, arr) => (
                        <View key={`${idx}-${milestone.slice(0, 14)}`} style={styles.roadmapRow}>
                          <View style={styles.roadmapRail}>
                            <View
                              style={[
                                styles.roadmapDot,
                                idx === 0 && styles.roadmapDotActive,
                              ]}
                            />
                            {idx < arr.length - 1 && <View style={styles.roadmapLine} />}
                          </View>
                          <Text style={styles.roadmapText}>
                            {stripAcronymJargon(milestone)}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                )}

                {/* Crisp Profile Summary */}
                <View style={styles.summaryMetaCard}>
                  <Text style={styles.summaryMetaLine}>
                    {sexLabel} · {age} yrs · {heightCm} cm · {currentWeightKg.toFixed(1)} kg
                  </Text>
                  {trainingStyles.length + sports.length > 0 && (
                    <Text style={styles.summaryMetaSub}>
                      Focus:{' '}
                      {[...trainingStyles.map((id) => TRAINING_STYLE_OPTIONS.find((s) => s.id === id)?.label ?? id), ...sports]
                        .join(' · ')}
                    </Text>
                  )}
                </View>
              </Animated.View>
            )}

            {/* -------------------------------------------------------------- */}
            {/*  STEP 6 — HONEST 3-DAY FREE TRIAL                              */}
            {/* -------------------------------------------------------------- */}
            {step === 6 && (
              <View style={styles.stepWrap}>
                <View style={styles.stepHeader}>
                  <Text style={styles.overline}>STEP {shownStep} · GET STARTED</Text>
                  <Text style={styles.title}>Try Kaki AI free for 3 days</Text>
                  <Text style={styles.subtitle}>
                    No payment now. Get 3 photo scans a day for 3 days, for instant calories &amp; macros on any hawker plate or local meal, plus daily coaching made for Singapore.
                  </Text>
                </View>

                <View style={styles.perksCard}>
                  {[
                    'Snap any hawker plate or cai fan for instant macro breakdowns',
                    'Verified Singapore hawker, kopitiam & restaurant nutrition',
                    'A coach who logs, fixes and plans with you',
                  ].map((perk) => (
                    <View key={perk} style={styles.perkRow}>
                      <View style={styles.perkCheck}>
                        <CheckIcon size={12} color={colors.protein} strokeWidth={2.8} />
                      </View>
                      <Text style={styles.perkText}>{perk}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.ctaGroup}>
                  <Pressable
                    onPress={() => void handleStartTrial()}
                    disabled={saving}
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                  >
                    {saving ? (
                      <ActivityIndicator size="small" color={colors.inkInverse} />
                    ) : (
                      <Text style={styles.primaryBtnText}>Start my 3-day free trial</Text>
                    )}
                  </Pressable>

                  <Text style={styles.trialFinePrint}>
                    No card needed, and nothing is charged when it ends. Photos, voice notes and messages you send
                    Kaki are processed by our AI providers.
                  </Text>
                </View>

                {pro.offers.length > 0 ? (
                  <Pressable
                    onPress={() => {
                      playTap();
                      setUpgradeOpen(true);
                    }}
                    disabled={saving}
                    style={({ pressed }) => [styles.offlineLinkBtn, pressed && { opacity: 0.65 }]}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.offlineLinkText, { color: colors.primaryDark }]}>Already sure? See Pro plans</Text>
                  </Pressable>
                ) : null}
                <UpgradeSheet visible={upgradeOpen} onClose={() => setUpgradeOpen(false)} onBought={() => void handleBoughtPro()} />

                <Pressable
                  onPress={() => void handleContinueOffline()}
                  disabled={saving}
                  style={({ pressed }) => [styles.offlineLinkBtn, pressed && { opacity: 0.65 }]}
                >
                  <Text style={styles.offlineLinkText}>Continue with the free version</Text>
                </Pressable>
              </View>
            )}
          </ScrollView>

          {step < 5 || (step === 5 && analysisPhase === 'ready') ? (
            <View style={styles.stickyFooter}>
              {onHealthPage && !health.connected ? (
                <>
                  <Pressable
                    onPress={() => void handleConnectHealth()}
                    disabled={connectingHealth}
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                    accessibilityRole="button"
                  >
                    {connectingHealth ? (
                      <ActivityIndicator size="small" color={colors.inkInverse} />
                    ) : (
                      <Text style={styles.primaryBtnText}>Connect {healthPlatformName()}</Text>
                    )}
                  </Pressable>
                  <Pressable
                    onPress={goNext}
                    disabled={connectingHealth}
                    style={({ pressed }) => [styles.notNowBtn, pressed && { opacity: 0.65 }]}
                    accessibilityRole="button"
                  >
                    <Text style={styles.notNowText}>Not now</Text>
                  </Pressable>
                </>
              ) : (
                <Pressable
                  onPress={goNext}
                  disabled={saving}
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.btnPressed]}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryBtnText}>
                    {step === 0 ? 'Build my plan' : planIsNext ? 'See my plan' : step === 5 && keepsAi ? 'Save my plan' : 'Continue'}
                  </Text>
                </Pressable>
              )}
              {step === 0 ? (
                <Text style={styles.microFooterNote}>Under a minute. No account needed.</Text>
              ) : planIsNext ? (
                <Text style={styles.microFooterNote}>
                  Next, we send your age, sex, height, weight, goal and routine to our AI to write your plan.
                </Text>
              ) : null}
            </View>
          ) : null}
        </KeyboardAvoidingView>

        {/* Science Explainer Modal ("How this was calculated") */}
        <Modal
          visible={showScienceModal}
          transparent
          animationType="slide"
          onRequestClose={() => setShowScienceModal(false)}
        >
          <View style={styles.sheetBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setShowScienceModal(false)}
            />
            <View style={[styles.sheetContainer, { paddingBottom: Math.max(spacing.xl, insets.bottom + spacing.md) }]}>
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHeader}>
                <View style={styles.flex}>
                  <Text style={styles.overline}>THE SCIENCE</Text>
                  <Text style={styles.sheetTitle}>How this was calculated</Text>
                </View>
                <Pressable
                  onPress={() => {
                    playTap();
                    setShowScienceModal(false);
                  }}
                  hitSlop={10}
                  style={styles.sheetCloseBtn}
                  accessibilityLabel="Close explanation"
                >
                  <XIcon size={18} color={colors.ink} />
                </Pressable>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.sheetBody}
              >
                <View style={styles.scienceCard}>
                  <Text style={styles.scienceHeading}>
                    1. Resting Burn (Mifflin-St Jeor BMR)
                  </Text>
                  <Text style={styles.scienceText}>
                    We estimate the energy your body uses at complete rest using the Mifflin-St Jeor equation from your sex ({sexLabel}), age ({age}), height ({heightCm} cm), and weight ({currentWeightKg.toFixed(1)} kg).
                  </Text>
                  <Text style={styles.scienceStat}>
                    Result: ~{plan.bmrKcal.toLocaleString()} kcal / day
                  </Text>
                </View>

                <View style={styles.scienceCard}>
                  <Text style={styles.scienceHeading}>
                    2. Daily Burn (Activity Multiplier / TDEE)
                  </Text>
                  <Text style={styles.scienceText}>
                    We multiply your resting burn by your activity factor ({activityMeta.title} → ×{activityMeta.multiplier}) to estimate total daily energy expenditure (TDEE).
                  </Text>
                  <Text style={styles.scienceStat}>
                    Result: ~{plan.tdeeKcal.toLocaleString()} kcal / day
                  </Text>
                </View>

                <View style={styles.scienceCard}>
                  <Text style={styles.scienceHeading}>
                    3. Goal Pace &amp; Safe Calorie Floor
                  </Text>
                  <Text style={styles.scienceText}>
                    Adjusting your intake from daily burn ({goalDeltaLabel}) keeps progress realistic and sustainable. We also enforce a minimum safety floor (1,200 kcal for women, 1,400 kcal for men).
                  </Text>
                  <Text style={styles.scienceStat}>
                    Target: {plan.caloriesKcal.toLocaleString()} kcal / day
                  </Text>
                </View>

                <View style={styles.scienceCard}>
                  <Text style={styles.scienceHeading}>
                    4. Lean-Mass Protein &amp; Balanced Macros
                  </Text>
                  <Text style={styles.scienceText}>
                    Protein is anchored to your body weight (1.7–2.0 g/kg depending on your goal) to protect lean muscle and keep you satisfied. Healthy fats cover ~24–28% of calories, and carbs fuel your remaining energy and workouts.
                  </Text>
                  <Text style={styles.scienceStat}>
                    {plan.proteinG}g protein · {plan.carbsG}g carbs · {plan.fatG}g fat
                  </Text>
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>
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
    gap: spacing.xl,
  },
  welcomeHero: {
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingTop: spacing.md,
  },
  mascotWelcomeStage: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.xs,
  },
  mascotWelcomeHalo: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  welcomeSpeechPill: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderTopLeftRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    ...shadows.soft,
  },
  welcomeSpeechText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
    color: colors.ink,
  },
  welcomeEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: colors.primaryDark,
    marginTop: spacing.xs,
  },
  welcomeTitle: {
    fontSize: 31,
    lineHeight: 36,
    fontWeight: '700',
    letterSpacing: -0.85,
    color: colors.ink,
  },
  welcomeSubtitle: {
    fontSize: 15.5,
    lineHeight: 23,
    color: colors.inkSecondary,
    maxWidth: 340,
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
    gap: 2,
  },
  valueTitle: {
    fontSize: 14,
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
    gap: spacing.lg,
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
  inlineWeightInputRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 4,
  },
  inlineStepInput: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
    minWidth: 62,
    paddingVertical: 0,
    paddingHorizontal: 4,
    borderBottomWidth: 1.5,
    borderBottomColor: colors.borderStrong,
    ...tabularNums,
  },
  inlineStepUnit: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSecondary,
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
  moreChip: { borderStyle: 'dashed' },
  moreChipText: { color: colors.primaryDark },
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

  /* Step 4 Daily Meal Nudges Card */
  reminderCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm + 2,
    ...shadows.soft,
  },
  reminderCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  reminderBellBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.proteinSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reminderCardHeadText: {
    flex: 1,
    gap: 1,
  },
  reminderCardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  reminderCardSub: {
    fontSize: 12.5,
    color: colors.inkSecondary,
  },
  reminderCardHintRow: {
    paddingTop: 2,
  },
  reminderMicroLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.inkMuted,
  },
  reminderRows: {
    gap: 2,
  },
  reminderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs + 2,
    paddingVertical: 10,
  },
  reminderMealLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reminderDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    flexShrink: 0,
  },
  reminderLabelStack: {
    flexShrink: 1,
    gap: 1,
  },
  reminderMealTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  reminderMealTitleMuted: {
    color: colors.inkMuted,
  },
  reminderMealSub: {
    fontSize: 11.5,
    color: colors.inkMuted,
    ...tabularNums,
  },
  reminderRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 0,
  },
  inlineTimePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.pill,
    paddingHorizontal: 3,
    paddingVertical: 3,
    gap: 2,
  },
  inlineTimePillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  inlineTimePillMuted: {
    opacity: 0.55,
  },
  inlineTimeStepBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineTimeValueBtn: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineTimeValue: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  inlineTimeValueActive: {
    color: colors.primaryDark,
  },
  reminderPresetsTray: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingBottom: 10,
    paddingTop: 2,
  },
  reminderPresetChip: {
    flexGrow: 1,
    minWidth: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reminderPresetChipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  reminderPresetText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  reminderPresetTextActive: {
    color: colors.inkInverse,
    fontWeight: '700',
  },

  /* Step 5 Animated Analysis Sequence */
  analysisWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.xl,
    paddingVertical: spacing.xxl,
  },
  analysisMascotBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  analysisHeader: {
    alignItems: 'center',
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.md,
  },
  analysisTitle: {
    fontSize: 24,
    lineHeight: 29,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: colors.ink,
    textAlign: 'center',
  },
  analysisSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.inkSecondary,
    textAlign: 'center',
  },
  analysisProgressCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.lg,
    ...shadows.card,
  },
  analysisBarTrack: {
    width: '100%',
    height: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  analysisBarFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  analysisStepsList: {
    gap: 10,
  },
  analysisStepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  analysisStepRowActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  analysisStepRowDone: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  analysisStepIndicator: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  analysisStepIndicatorActive: {
    backgroundColor: colors.surface,
  },
  analysisStepIndicatorDone: {
    backgroundColor: colors.protein,
  },
  analysisPendingDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.borderStrong,
  },
  analysisStepText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  analysisStepTextActive: {
    color: colors.primaryDark,
    fontWeight: '600',
  },
  analysisStepTextDone: {
    color: colors.protein,
    fontWeight: '600',
  },
  analysisFootnote: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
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
  howCalcPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  howCalcText: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.9)',
  },

  /* Step 5 Personalized AI Insights */
  insightCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm + 2,
    ...shadows.card,
  },
  kakiNoteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  kakiNoteAvatar: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  insightEyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: colors.primaryDark,
  },
  insightTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  insightBody: {
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.inkSecondary,
  },
  insightSection: {
    gap: spacing.sm,
  },
  strategyList: {
    gap: 8,
  },
  strategyCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    ...shadows.soft,
  },
  strategyNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  strategyNumberText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  strategyText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19.5,
    color: colors.ink,
  },
  swapsList: {
    gap: 8,
  },
  swapCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 6,
    ...shadows.soft,
  },
  swapTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  swapInsteadLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.inkMuted,
  },
  saveKcalPill: {
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  saveKcalText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.protein,
    ...tabularNums,
  },
  swapInsteadText: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkMuted,
  },
  swapArrowRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    paddingTop: 2,
  },
  swapTryText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 18.5,
    fontWeight: '600',
    color: colors.ink,
  },
  roadmapList: {
    gap: 2,
    marginTop: 2,
  },
  roadmapRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.md,
  },
  roadmapRail: {
    width: 14,
    alignItems: 'center',
  },
  roadmapDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.borderStrong,
    marginTop: 5,
  },
  roadmapDotActive: {
    backgroundColor: colors.primary,
  },
  roadmapLine: {
    flex: 1,
    width: 2,
    backgroundColor: colors.border,
    marginVertical: 3,
    minHeight: 14,
  },
  roadmapText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
    paddingBottom: 12,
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
  ctaGroup: {
    gap: 8,
  },
  trialFinePrint: {
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.inkMuted,
    textAlign: 'center',
  },
  notNowBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  notNowText: { fontSize: 15, fontWeight: '600', color: colors.inkSecondary },
  offlineLinkBtn: {
    alignItems: 'center',
    paddingVertical: 8,
    marginTop: -spacing.xs,
  },
  offlineLinkText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },

  /* Tucked-away Developer Key Drawer */

  /* Science Modal Sheet */
  sheetBackdrop: {
    flex: 1,
    backgroundColor: colors.scrimMedium,
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    maxHeight: '82%',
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
  scienceCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 6,
  },
  scienceHeading: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  scienceText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  scienceStat: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },

  /* Shared Footer CTA */
  stickyFooter: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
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
