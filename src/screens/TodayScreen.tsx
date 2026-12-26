import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BanIcon,
  OtterMark,
  CameraIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DropletIcon,
  DumbbellIcon,
  MinusIcon,
  PencilIcon,
  PlusIcon,
  TargetIcon,
  TrashIcon,
  UtensilsIcon,
  XIcon,
} from '../components/AppIcons';
import { ClamPill, JourneyStrip, KakiSays, MyKaki, StreakPill, TodaysThree, useHoldCelebrations } from '../features/journey';
import { BodyNote } from '../features/body';
import { stepsForDate, formatStepsLine } from '../features/body/steps';
import { useBodyStore } from '../features/body/store';
import { useConnectHealth } from '../components/train/HealthCard';
import { HealthPrompt } from '../components/train/HealthPrompt';
import { EnergySheet, MacroRings, MealCard, WorkoutRowCard } from '../components';
import { SessionSheet } from '../components/train/SessionSheet';
import { useApp, round1 } from '../context/AppContext';
import { addDaysToDateKey } from '../db/repository';
import { buildDayEntries } from '../services/dayLog';
import { buildEnergySummary } from '../services/energy';
import { defaultFoodEntryMode } from '../services/manualMode';
import {
  applyExactNutrition,
  isExactMeal,
  rescaleMealItem,
  sumItemField,
} from '../services/portionMath';
import { trainNav } from '../services/trainNavigation';
import {
  playGoalComplete,
  playLogSuccess,
  playTap,
} from '../services/feedback';
import { rescaleWhole, shareOf, withShare } from '../services/sharing';
import { MealReview } from '../components/MealReview';
import { PendingScans } from '../components/PendingScans';
import { UpgradeSheet } from '../components/UpgradeSheet';
import { useScanQueue } from '../context/ScanQueueContext';
import { draftToMeal } from '../services/mealDraft';
import type { ScanJob } from '../services/scanQueue';
import { suggestWhatFits } from '../services/dayCoach';
import { getSgtClock } from '../db/repository';
import type { FrequentMealSuggestion } from '../services/frequentMeals';
import { androidRipple, pageSheetTopInset } from '../theme/platform';
import {
  colors,
  radii,
  shadows,
  spacing,
  tabularNums,
} from '../theme/tokens';
import { inferSgtMealType } from '../ai/prompts';
import type { Habit, SgFoodItem, MealItem, MealLog, WorkoutSession } from '../types';

export type ScanInitialMode = 'snap' | 'type' | 'barcode' | 'search';

export interface TodayScreenProps {
  onOpenScan: (mode: ScanInitialMode) => void;
  onReviewScan: (job: ScanJob) => void;
  onOpenExercise?: () => void;
  onOpenCollage?: () => void;
  onOpenTrain?: () => void;
  onOpenPhysique?: () => void;
  onOpenCoach?: () => void;
  /** Shows a confirmation with Undo. */
  onLogged?: (meal: MealLog) => void;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function formatFriendlyDate(dateKey: string, todayDateKey: string): string {
  if (dateKey === todayDateKey) return 'Today';
  if (dateKey === addDaysToDateKey(todayDateKey, -1)) return 'Yesterday';
  if (dateKey === addDaysToDateKey(todayDateKey, 1)) return 'Tomorrow';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return `${SHORT_DAYS[dt.getUTCDay()]}, ${d} ${SHORT_MONTHS[(m || 1) - 1] ?? ''}`;
}

function formatCompactDate(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number);
  if (!m || !d) return dateKey;
  return `${d} ${SHORT_MONTHS[m - 1] ?? ''}`;
}

function rescaleItem(item: MealItem, nextMultiplier: number): MealItem {
  return rescaleMealItem(item, nextMultiplier);
}

function recomputeMealTotals(meal: MealLog): MealLog {
  const totalCalories = sumItemField(meal.items, 'calories');
  const totalProteinG = sumItemField(meal.items, 'proteinG');
  const totalCarbsG = sumItemField(meal.items, 'carbsG');
  const totalFatG = sumItemField(meal.items, 'fatG');
  const weightSum = meal.items.reduce((s, i) => s + Math.max(1, i.calories), 0);
  const uncertaintyPct = isExactMeal(meal.items)
    ? 0
    : weightSum > 0
      ? Math.round(
          meal.items.reduce((s, i) => s + i.uncertaintyPct * Math.max(1, i.calories), 0) /
            weightSum,
        )
      : meal.uncertaintyPct;
  return {
    ...meal,
    totalCalories,
    totalProteinG,
    totalCarbsG,
    totalFatG,
    uncertaintyPct,
  };
}

/* -------------------------------------------------------------------------- */
/*  Local Minimal SVG Icons                                                   */
/* -------------------------------------------------------------------------- */

function LockIcon({ size = 12, color = colors.inkSecondary }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={5} y={10.5} width={14} height={10} rx={2.5} stroke={color} strokeWidth={2.1} />
      <Path
        d="M8 10.5V7.5A4 4 0 0 1 16 7.5V10.5"
        stroke={color}
        strokeWidth={2.1}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function InfoIcon({ size = 14, color = colors.inkMuted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={2} />
      <Line x1={12} y1={11} x2={12} y2={16} stroke={color} strokeWidth={2.1} strokeLinecap="round" />
      <Circle cx={12} cy={7.8} r={1.1} fill={color} />
    </Svg>
  );
}

/* -------------------------------------------------------------------------- */
/*  Habit Presentation Helpers                                                */
/* -------------------------------------------------------------------------- */

type HabitKind = 'auto_protein' | 'auto_meals' | 'water' | 'toggle' | 'counter';

interface HabitDisplayRow {
  habit: Habit;
  kind: HabitKind;
  title: string;
  subtitle: string;
  current: number;
  target: number;
  progressPct: number;
  done: boolean;
  barColor: string;
}

function renderHabitGlyph(kind: HabitKind, habit: Habit, color: string) {
  if (kind === 'water') return <DropletIcon size={17} color={color} strokeWidth={2} />;
  if (kind === 'auto_meals') return <UtensilsIcon size={17} color={color} strokeWidth={2} />;
  if (kind === 'auto_protein') return <TargetIcon size={17} color={color} strokeWidth={2} />;
  const key = `${habit.id} ${habit.name} ${habit.icon}`.toLowerCase();
  if (key.includes('sugar') || key.includes('kosong') || key.includes('nosugar')) {
    return <BanIcon size={17} color={color} strokeWidth={2} />;
  }
  if (key.includes('workout') || key.includes('gym') || key.includes('move')) {
    return <DumbbellIcon size={17} color={color} strokeWidth={2} />;
  }
  return <TargetIcon size={17} color={color} strokeWidth={2} />;
}

function buildHabitDisplayRow(
  habit: Habit,
  habitLogMap: Map<string, number>,
  totalProteinG: number,
  proteinGoalG: number,
  mealsLoggedCount: number,
): HabitDisplayRow {
  const hay = `${habit.name} ${habit.id}`.toLowerCase();

  if (hay.includes('protein')) {
    const target = Math.max(1, Math.round(proteinGoalG));
    const current = Math.max(0, Math.round(totalProteinG));
    const done = current >= target;
    return {
      habit,
      kind: 'auto_protein',
      title: 'Hit protein target',
      subtitle: `${current}g / ${target}g protein`,
      current,
      target,
      progressPct: Math.min(100, Math.round((current / target) * 100)),
      done,
      barColor: colors.protein,
    };
  }

  if (hay.includes('meal')) {
    const target = Math.max(1, habit.targetCount);
    const current = Math.max(0, mealsLoggedCount);
    const done = current >= target;
    return {
      habit,
      kind: 'auto_meals',
      title: `Log ${target} ${target === 1 ? 'meal' : 'meals'}`,
      subtitle: `${current} / ${target} ${target === 1 ? 'meal' : 'meals'} logged`,
      current,
      target,
      progressPct: Math.min(100, Math.round((current / target) * 100)),
      done,
      barColor: colors.protein,
    };
  }

  if (hay.includes('water') || hay.includes('hydrate')) {
    const target = Math.max(1, habit.targetCount);
    const current = Math.max(0, habitLogMap.get(habit.id) ?? 0);
    const done = current >= target;
    return {
      habit,
      kind: 'water',
      title: `Drink ${target} ${target === 1 ? 'glass' : 'glasses'} of water`,
      subtitle: `${current} of ${target} ${target === 1 ? 'glass' : 'glasses'}`,
      current,
      target,
      progressPct: Math.min(100, Math.round((current / target) * 100)),
      done,
      barColor: done ? colors.protein : colors.fat,
    };
  }

  if (hay.includes('kosong') || hay.includes('sugar')) {
    const current = Math.max(0, habitLogMap.get(habit.id) ?? 0);
    const done = current >= 1;
    return {
      habit,
      kind: 'toggle',
      title: 'Zero-sugar drinks only',
      subtitle: 'Kopi O Kosong, plain water, or unsweetened tea',
      current: done ? 1 : 0,
      target: 1,
      progressPct: done ? 100 : 0,
      done,
      barColor: colors.protein,
    };
  }

  if (habit.targetCount <= 1) {
    const current = Math.max(0, habitLogMap.get(habit.id) ?? 0);
    const done = current >= 1;
    return {
      habit,
      kind: 'toggle',
      title: habit.name,
      subtitle: done ? 'Done' : 'Tap to mark complete',
      current: done ? 1 : 0,
      target: 1,
      progressPct: done ? 100 : 0,
      done,
      barColor: colors.protein,
    };
  }

  const target = Math.max(1, habit.targetCount);
  const current = Math.max(0, habitLogMap.get(habit.id) ?? 0);
  const done = current >= target;
  return {
    habit,
    kind: 'counter',
    title: habit.name,
    subtitle: `${current} of ${target}`,
    current,
    target,
    progressPct: Math.min(100, Math.round((current / target) * 100)),
    done,
    barColor: colors.protein,
  };
}

export function TodayScreen({
  onOpenScan,
  onReviewScan,
  onOpenExercise,
  onOpenCollage,
  onOpenTrain,
  onOpenPhysique,
  onOpenCoach,
  onLogged,
}: TodayScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    todayDateKey,
    selectedDateKey,
    shiftSelectedDate,
    setSelectedDateKey,
    todaySummary,
    goals,
    habits,
    habitLogs,
    workoutsToday,
    todayCaloriesBurned,
    health,
    expenseTrackingEnabled,
    trackByHandEnabled,
    todaySpendSgd,
    monthSpendSgd,
    biometrics,
    weightLogs,
    adaptiveTdee,
    logWeight,
    applyAdaptiveTarget,
    openOnboardingModal,
    frequentMeals,
    quickRelogMeal,
    refreshData,
    syncConnectorMeals,
    toggleHabit,
    saveMeal,
    updateMeal,
    deleteMeal,
    deleteWorkout,
    pro,
    providerConfig,
  } = useApp();
  const { jobs: scanJobs, retryScan, removeScan, discardScan, startTrialAndScan } = useScanQueue();
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  /** Logs finished scans as they are, at the time they were snapped. */
  const addingScans = useRef(new Set<string>()).current;
  /** When the list of scans last got shorter by a tap. */
  const scanAddedAt = useRef(0);
  const addScans = async (jobs: ScanJob[]) => {
    let last: MealLog | null = null;
    for (const job of jobs) {
      // A double tap must not log the same scan twice.
      if (!job.draft || job.draft.items.length === 0 || addingScans.has(job.id)) continue;
      addingScans.add(job.id);
      last = draftToMeal(job.draft, { photoUris: job.photoUris, dateKey: job.dateKey, loggedAt: job.createdAt });
      try {
        await saveMeal(last);
      } catch (error) {
        addingScans.delete(job.id);
        throw error;
      }
      scanAddedAt.current = Date.now();
      removeScan(job.id, { keepPhotos: true });
    }
    if (last && jobs.length === 1) onLogged?.(last);
    else if (last) playLogSuccess();
  };

  /** An uncounted photo can't be got back, so ask first. */
  const confirmRemoveScans = (jobs: ScanJob[]) => {
    const many = jobs.length > 1;
    const photo = jobs.some((job) => job.photoUris.length > 0);
    const what = photo ? (many ? `these ${jobs.length} photos` : 'this photo') : many ? 'these meals' : 'this meal';
    Alert.alert(`Remove ${what}?`, `${many ? 'They haven’t' : 'It hasn’t'} been counted yet.`, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => jobs.forEach((job) => removeScan(job.id)) },
    ]);
  };

  const [refreshing, setRefreshing] = useState(false);
  const [editingMeal, setEditingMeal] = useState<MealLog | null>(null);
  const [editingCostInput, setEditingCostInput] = useState('');
  const [weightDraft, setWeightDraft] = useState<number | null>(null);
  /** What's in the weight box while it's being typed. */
  const [weightText, setWeightText] = useState<string | null>(null);
  const [savingWeight, setSavingWeight] = useState(false);
  const [weightSaved, setWeightSaved] = useState(false);
  const [applyingTarget, setApplyingTarget] = useState(false);
  const [reloggingKey, setReloggingKey] = useState<string | null>(null);
  const [repeatingMeal, setRepeatingMeal] = useState(false);
  const [smartTargetInfoOpen, setSmartTargetInfoOpen] = useState(false);
  const [energySheetOpen, setEnergySheetOpen] = useState(false);
  const [openSession, setOpenSession] = useState<WorkoutSession | null>(null);
  useHoldCelebrations(upgradeOpen || smartTargetInfoOpen || energySheetOpen || editingMeal !== null || openSession !== null);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setWeightDraft(null);
    setWeightText(null);
  }, [selectedDateKey]);

  const selectedDateWeight = useMemo(
    () => weightLogs.find((entry) => entry.dateKey === selectedDateKey)?.weightKg ?? null,
    [weightLogs, selectedDateKey],
  );
  const defaultWeightKg = round1(
    selectedDateWeight ?? adaptiveTdee.latestWeightKg ?? biometrics?.currentWeightKg ?? 70.0,
  );
  const displayedWeightKg = weightDraft ?? defaultWeightKg;
  const weightProgressRatio = Math.min(1, adaptiveTdee.daysLogged / 5);
  const isTargetApplied =
    adaptiveTdee.suggestedDailyKcal !== null &&
    Math.round(goals.caloriesKcal) === Math.round(adaptiveTdee.suggestedDailyKcal);

  const isToday = selectedDateKey === todayDateKey;
  const isFuture = selectedDateKey > todayDateKey;
  const dateLabel = formatFriendlyDate(selectedDateKey, todayDateKey);
  const caloriesEaten = Math.round(todaySummary.totalCalories);
  const bodyState = useBodyStore();
  const { connect: connectHealth } = useConnectHealth();
  const daySteps = health.connected
    ? stepsForDate(bodyState.history, selectedDateKey, health.day)
    : null;
  const stepsText = isToday && health.day?.steps ? ` · ${health.day.steps.toLocaleString('en-SG')} steps` : '';
  const caloriesBurned = Math.round(todayCaloriesBurned);
  const effectiveGoal = biometrics?.eatBackWorkouts
    ? goals.caloriesKcal + caloriesBurned
    : goals.caloriesKcal;
  const energySummary = useMemo(
    () =>
      buildEnergySummary({
        biometrics,
        latestWeightKg: adaptiveTdee.latestWeightKg,
        eatenKcal: caloriesEaten,
        exerciseKcal: caloriesBurned,
        targetKcal: goals.caloriesKcal,
        adaptiveTdee,
      }),
    [adaptiveTdee, biometrics, caloriesBurned, caloriesEaten, goals.caloriesKcal],
  );
  const energyStripLabel = energySummary.current
    ? `Energy. Eaten ${caloriesEaten.toLocaleString('en-SG')} kilocalories. ` +
      `Resting burn about ${energySummary.current.bmrKcal.toLocaleString('en-SG')} kilocalories for a full day. ` +
      `Exercise ${caloriesBurned.toLocaleString('en-SG')} kilocalories.`
    : `Energy. Eaten ${caloriesEaten.toLocaleString('en-SG')} kilocalories. ` +
      `Resting burn not set up yet. Exercise ${caloriesBurned.toLocaleString('en-SG')} kilocalories. ` +
      `Tap to add your details.`;

  const totalTrainingMin = useMemo(
    () => Math.round(workoutsToday.reduce((sum, w) => sum + Math.max(0, w.durationMin || 0), 0)),
    [workoutsToday],
  );

  const dayEntries = useMemo(
    () => buildDayEntries(todaySummary.meals, workoutsToday),
    [todaySummary.meals, workoutsToday],
  );

  const habitLogMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of habitLogs) {
      map.set(log.habitId, log.count);
    }
    return map;
  }, [habitLogs]);

  const habitRows = useMemo(() => {
    const rankOrder = (h: Habit) => {
      const k = `${h.name} ${h.id}`.toLowerCase();
      if (k.includes('water') || k.includes('hydrate')) return 0;
      if (k.includes('protein')) return 1;
      if (k.includes('meal')) return 2;
      if (k.includes('kosong') || k.includes('sugar')) return 3;
      return 4;
    };
    return [...habits]
      .sort((a, b) => rankOrder(a) - rankOrder(b))
      .map((habit) =>
        buildHabitDisplayRow(
          habit,
          habitLogMap,
          todaySummary.totalProteinG,
          goals.proteinG,
          todaySummary.meals.length,
        ),
      );
  }, [habits, habitLogMap, todaySummary.totalProteinG, goals.proteinG, todaySummary.meals.length]);

  const completedHabitsCount = useMemo(
    () => habitRows.filter((row) => row.done).length,
    [habitRows],
  );
  const allHabitsDone = habitRows.length > 0 && completedHabitsCount === habitRows.length;

  const dayState = useMemo(
    () => ({
      mealsCount: todaySummary.meals.length,
      caloriesEaten,
      caloriesGoal: effectiveGoal,
      proteinG: todaySummary.totalProteinG,
      proteinGoalG: goals.proteinG,
      fatG: todaySummary.totalFatG,
      fatGoalG: goals.fatG,
      hasWorkout: workoutsToday.length > 0,
      ...(isToday ? { hour: getSgtClock().hour } : { future: isFuture }),
    }),
    [caloriesEaten, effectiveGoal, goals.fatG, goals.proteinG, isFuture, isToday, todaySummary, workoutsToday.length],
  );
  const ideas = useMemo(
    () => (isToday ? suggestWhatFits(dayState, selectedDateKey) : []),
    [dayState, isToday, selectedDateKey],
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await syncConnectorMeals();
      await refreshData(selectedDateKey);
    } finally {
      setRefreshing(false);
    }
  };

  const handleHabitStep = async (row: HabitDisplayRow, delta: number) => {
    if (delta < 0 && row.current <= 0) return;
    const next = Math.max(0, row.current + delta);
    if (delta > 0 && row.current < row.target && next === row.target) {
      playGoalComplete();
    } else {
      playTap();
    }
    await toggleHabit(row.habit.id, delta);
  };

  const handleHabitToggle = async (row: HabitDisplayRow) => {
    if (row.done) {
      playTap();
      await toggleHabit(row.habit.id, -Math.max(1, row.current));
    } else {
      playGoalComplete();
      await toggleHabit(row.habit.id, 1);
    }
  };

  /** The typed weight, or null when nothing usable was typed. */
  const typedWeight = () => {
    const typed = Number((weightText ?? '').trim().replace(',', '.'));
    return typed >= 20 && typed <= 400 ? round1(typed) : null;
  };

  const handleWeightTyped = () => {
    const typed = typedWeight();
    if (typed !== null) setWeightDraft(typed);
    setWeightText(null);
  };

  const handleStepWeight = (delta: number) => {
    playTap();
    const next = round1(Math.min(400, Math.max(20, (typedWeight() ?? displayedWeightKg) + delta)));
    setWeightText(null);
    setWeightDraft(next);
    if (weightSaved) setWeightSaved(false);
  };

  const handleSaveWeight = async () => {
    if (savingWeight) return;
    const typed = typedWeight();
    if (weightText !== null && weightText.trim() && typed === null) {
      Alert.alert('Check the weight', 'Type a weight between 20 and 400 kg.');
      return;
    }
    Keyboard.dismiss();
    setSavingWeight(true);
    try {
      await logWeight(typed ?? displayedWeightKg, selectedDateKey);
      setWeightText(null);
      setWeightDraft(null);
      setWeightSaved(true);
      playLogSuccess();
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setWeightSaved(false), 1600);
    } catch (err) {
      Alert.alert(
        'Could not save weight',
        err instanceof Error ? err.message : 'Please enter a valid weight between 20 and 400 kg.',
      );
    } finally {
      setSavingWeight(false);
    }
  };

  const handleApplyAdaptiveTarget = async () => {
    if (applyingTarget || adaptiveTdee.suggestedDailyKcal === null || isTargetApplied) return;
    setApplyingTarget(true);
    try {
      await applyAdaptiveTarget();
      playGoalComplete();
    } finally {
      setApplyingTarget(false);
    }
  };

  const handleQuickRelog = async (suggestion: FrequentMealSuggestion) => {
    if (reloggingKey) return;
    setReloggingKey(suggestion.key);
    try {
      playTap();
      onLogged?.(await quickRelogMeal(suggestion));
    } finally {
      setReloggingKey(null);
    }
  };

  const usuals = useMemo(() => {
    const now = inferSgtMealType(new Date());
    return [...frequentMeals].sort((a, b) => Number(b.mealType === now) - Number(a.mealType === now));
  }, [frequentMeals]);

  const handleRepeatEditingMeal = async () => {
    if (!editingMeal || repeatingMeal) return;
    setRepeatingMeal(true);
    try {
      playTap();
      // The button promises today, even when an older day is on screen.
      const meal = await quickRelogMeal(editingMeal, todayDateKey);
      setSelectedDateKey(todayDateKey);
      setEditingMeal(null);
      if (onLogged) onLogged(meal);
      else playLogSuccess();
    } finally {
      setRepeatingMeal(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingMeal) return;
    let nextMeal: MealLog = editingMeal;
    if (expenseTrackingEnabled) {
      const cleaned = editingCostInput.trim().replace(/[^\d.,]/g, '').replace(',', '.');
      const parsed = cleaned ? Number(cleaned) : Number.NaN;
      const validCost =
        Number.isFinite(parsed) && parsed > 0
          ? Math.round(parsed * 100) / 100
          : undefined;
      nextMeal = { ...editingMeal, costSgd: validCost };
    }
    const finalized = recomputeMealTotals({
      ...nextMeal,
      title: nextMeal.title.trim() || nextMeal.items[0]?.name || 'Meal',
    });
    await updateMeal(finalized);
    playLogSuccess();
    setEditingMeal(null);
    setEditingCostInput('');
  };

  const handleLogIdea = (food: SgFoodItem) => {
    playTap();
    Alert.alert(`Log ${food.name}?`, `${Math.round(food.calories)} kcal, ${Math.round(food.proteinG)}g protein`, [
      { text: 'Not yet', style: 'cancel' },
      {
        text: 'Log it',
        onPress: () => {
          const item: MealItem = {
            id: `item_1_${food.id}`,
            name: food.name,
            matchedFoodId: food.id,
            portionLabel: food.servingDesc || '1 serving',
            portionMultiplier: 1,
            grams: Math.round(food.servingGrams),
            calories: Math.round(food.calories),
            proteinG: round1(food.proteinG),
            carbsG: round1(food.carbsG),
            fatG: round1(food.fatG),
            source: food.source,
            sourceLabel: food.chainName ?? 'HPB',
            confidence: 0.9,
            uncertaintyPct: 15,
          };
          const now = new Date();
          const meal = recomputeMealTotals({
            id: `meal-${now.getTime()}`,
            loggedAt: now.toISOString(),
            dateKey: selectedDateKey,
            mealType: inferSgtMealType(now),
            title: food.name,
            items: [item],
            totalCalories: 0,
            totalProteinG: 0,
            totalCarbsG: 0,
            totalFatG: 0,
            uncertaintyPct: 15,
            aiProvider: 'local_heuristic',
            aiModel: 'sg-food-db',
          });
          void saveMeal(meal).then(() => (onLogged ? onLogged(meal) : playLogSuccess()));
        },
      },
    ]);
  };

  const editItem = (itemId: string, change: (item: MealItem) => MealItem | null) =>
    setEditingMeal((prev) =>
      prev
        ? recomputeMealTotals({
            ...prev,
            items: prev.items.flatMap((item) => (item.id === itemId ? change(item) ?? [] : [item])),
          })
        : null,
    );

  const handleConfirmDelete = (meal: MealLog) => {
    Alert.alert('Delete meal?', `Remove "${meal.title}" from your log?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            await deleteMeal(meal.id);
            playTap();
            setEditingMeal(null);
          })();
        },
      },
    ]);
  };

  const handleOpenWorkout = (workout: WorkoutSession) => {
    playTap();
    setOpenSession(workout);
  };

  const handleConfirmDeleteWorkout = (workout: WorkoutSession) => {
    Alert.alert('Delete workout?', `Remove "${workout.title}" from your log?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          playTap();
          setOpenSession(null);
          void deleteWorkout(workout.id);
        },
      },
    ]);
  };

  const handleRepeatWorkout = (workout: WorkoutSession) => {
    setOpenSession(null);
    // Let the sheet finish closing before opening Train (which may show a confirm alert).
    setTimeout(() => {
      trainNav.request({
        kind: 'repeat_gym',
        title: workout.title,
        exerciseIds: workout.exercises.map((e) => e.exerciseId),
      });
      onOpenTrain?.();
    }, 400);
  };

  const logActionRow = (
    <View style={styles.logActionsRow}>
      <Pressable
        onPress={() => {
          playTap();
          onOpenScan(defaultFoodEntryMode(trackByHandEnabled));
        }}
        style={({ pressed }) => [styles.addFoodBtn, pressed && styles.logFirstPrimaryBtnPressed]}
        accessibilityRole="button"
        accessibilityLabel="Add food"
      >
        {trackByHandEnabled ? (
          <PencilIcon size={18} color={colors.inkInverse} strokeWidth={2.1} />
        ) : (
          <CameraIcon size={18} color={colors.inkInverse} strokeWidth={2.1} />
        )}
        <Text maxFontSizeMultiplier={1.4} style={styles.logActionBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
          Add food
        </Text>
      </Pressable>

      <Pressable
        onPress={() => {
          playTap();
          (onOpenExercise ?? onOpenTrain)?.();
        }}
        style={({ pressed }) => [styles.addExerciseBtn, pressed && styles.addExerciseBtnPressed]}
        accessibilityRole="button"
        accessibilityLabel="Add exercise"
      >
        <DumbbellIcon size={18} color={colors.inkInverse} strokeWidth={2.1} />
        <Text maxFontSizeMultiplier={1.4} style={styles.logActionBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.82}>
          Add exercise
        </Text>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={colors.primary}
          />
        }
      >
        {/* Minimal Brand Header + Optional Physique Vault Pill + Streak Pill */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <OtterMark size={28} />
            <Text maxFontSizeMultiplier={1.2} style={styles.brandTitle}>Otterly Fit</Text>
          </View>

          <View style={styles.headerActions}>
            {onOpenPhysique ? (
              <Pressable
                onPress={() => {
                  playTap();
                  onOpenPhysique();
                }}
                style={({ pressed }) => [styles.physiquePill, pressed && styles.pressedSubtle]}
                accessibilityRole="button"
                accessibilityLabel="Open private physique vault"
              >
                <LockIcon size={11} color={colors.inkSecondary} />
                <Text maxFontSizeMultiplier={1.15} style={styles.physiquePillText}>Vault</Text>
              </Pressable>
            ) : null}

            <ClamPill />
            <StreakPill />
          </View>
        </View>

        {/* Compact Date Switcher */}
        <View style={styles.dateRow}>
          <Pressable
            onPress={() => {
              playTap();
              shiftSelectedDate(-1);
            }}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Previous day"
            style={({ pressed }) => [styles.dateChevron, pressed && styles.pressedSubtle]}
          >
            <ChevronLeftIcon size={16} color={colors.inkSecondary} />
          </Pressable>

          <Pressable
            onPress={() => {
              if (!isToday) {
                playTap();
                setSelectedDateKey(todayDateKey);
              }
            }}
            style={styles.dateCenter}
          >
            <Text maxFontSizeMultiplier={1.4} style={styles.dateLabel}>{dateLabel}</Text>
            <Text maxFontSizeMultiplier={1.4} style={styles.dateSub}>
              {isToday || dateLabel === 'Yesterday' || dateLabel === 'Tomorrow' ? formatCompactDate(selectedDateKey) : ''}
              {!isToday ? ' · tap for today' : ''}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              playTap();
              shiftSelectedDate(1);
            }}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Next day"
            style={({ pressed }) => [styles.dateChevron, pressed && styles.pressedSubtle]}
          >
            <ChevronRightIcon size={16} color={colors.inkSecondary} />
          </Pressable>
        </View>

        <JourneyStrip />

        {/* Hero Macro Rings */}
        <MacroRings
          caloriesEaten={caloriesEaten}
          caloriesGoal={goals.caloriesKcal}
          proteinG={todaySummary.totalProteinG}
          proteinGoalG={goals.proteinG}
          carbsG={todaySummary.totalCarbsG}
          carbsGoalG={goals.carbsG}
          fatG={todaySummary.totalFatG}
          fatGoalG={goals.fatG}
        />

        {/* Compact Energy Strip (always visible except future days; tap for full breakdown) */}
        {isFuture ? null : (
          <Pressable
            onPress={() => {
              playTap();
              setEnergySheetOpen(true);
            }}
            android_ripple={androidRipple()}
            style={({ pressed }) => [styles.netStrip, pressed && styles.pressedCard]}
            accessibilityRole="button"
            accessibilityLabel={energyStripLabel}
            accessibilityHint="Opens your daily energy breakdown"
          >
            <View style={styles.netCell}>
              <Text maxFontSizeMultiplier={1.3} style={styles.netLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                EATEN
              </Text>
              <Text
                maxFontSizeMultiplier={1.4}
                style={styles.netValue}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {caloriesEaten.toLocaleString('en-SG')}
                <Text style={styles.netUnit}> kcal</Text>
              </Text>
            </View>
            <View style={styles.netPipe} />
            <View style={styles.netCell}>
              <Text maxFontSizeMultiplier={1.3} style={styles.netLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                RESTING BURN
              </Text>
              {energySummary.current ? (
                <>
                  <Text
                    maxFontSizeMultiplier={1.4}
                    style={styles.netValue}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                  >
                    ~{energySummary.current.bmrKcal.toLocaleString('en-SG')}
                  </Text>
                  <Text maxFontSizeMultiplier={1.3} style={styles.netSub} numberOfLines={1}>
                    full day
                  </Text>
                </>
              ) : (
                <Text
                  maxFontSizeMultiplier={1.35}
                  style={[styles.netValue, styles.netSetupValue]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  Add details
                </Text>
              )}
            </View>
            <View style={styles.netPipe} />
            <View style={styles.netCell}>
              <Text maxFontSizeMultiplier={1.3} style={styles.netLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78}>
                EXERCISE
              </Text>
              <Text
                maxFontSizeMultiplier={1.4}
                style={[
                  styles.netValue,
                  caloriesBurned > 0 && { color: colors.protein },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.78}
              >
                {caloriesBurned.toLocaleString('en-SG')}
                <Text style={styles.netUnit}> kcal</Text>
              </Text>
            </View>
            <View style={styles.netChevron}>
              <ChevronRightIcon size={13} color={colors.inkMuted} />
            </View>
          </Pressable>
        )}
        {!isFuture && daySteps !== null ? (
          <Text maxFontSizeMultiplier={1.4} style={styles.stepsLine} numberOfLines={1}>
            {formatStepsLine(daySteps, isToday)}
          </Text>
        ) : null}

        {/* On screen the moment the app opens, food and exercise side by side. */}
        {logActionRow}

        <PendingScans
          jobs={scanJobs}
          onReview={onReviewScan}
          onAdd={(job) => void addScans([job])}
          onAddAll={(jobs) => void addScans(jobs)}
          onRetry={(jobs) => jobs.forEach((job) => retryScan(job.id))}
          onRemove={confirmRemoveScans}
          onDiscard={(job) => {
            // The next meal slides up under a finger double-tapping delete; that one wasn't meant.
            if (Date.now() - scanAddedAt.current < 500) return;
            scanAddedAt.current = Date.now();
            void Haptics.selectionAsync().catch(() => {});
            discardScan(job.id);
          }}
          onStartTrial={() => void startTrialAndScan()}
          onUpgrade={pro.offers.length > 0 && providerConfig.mode !== 'own_plan' ? () => setUpgradeOpen(true) : undefined}
        />
        <UpgradeSheet
          visible={upgradeOpen}
          onClose={() => setUpgradeOpen(false)}
          onBought={() => {
            for (const job of scanJobs) if (job.status === 'failed') retryScan(job.id);
          }}
        />

        {isToday ? <HealthPrompt /> : null}

        <KakiSays
          day={dayState}
          onPress={() => {
            // The bubble slides up under a finger double-tapping Add; that tap wasn't for Kaki.
            if (Date.now() - scanAddedAt.current > 800) onOpenCoach?.();
          }}
        />

        {isToday ? <BodyNote onOpen={() => onOpenTrain?.()} /> : null}

        <TodaysThree
          onLogMeal={() => onOpenScan(defaultFoodEntryMode(trackByHandEnabled))}
          onMove={() => (onOpenExercise ?? onOpenTrain)?.()}
        />

        {/* Today's Meals Section */}
        <View style={styles.sectionBlock}>
          {expenseTrackingEnabled && (
            <View style={styles.spendStrip} accessibilityLabel={`Food spend ${isToday ? 'today' : dateLabel} S$${todaySpendSgd.toFixed(2)}, this month S$${monthSpendSgd.toFixed(2)}`}>
              <Text maxFontSizeMultiplier={1.5} style={styles.spendLabel}>
                {isToday ? 'Today' : dateLabel} · <Text maxFontSizeMultiplier={1.5} style={styles.spendAmount}>S${todaySpendSgd.toFixed(2)}</Text>
              </Text>
              <View style={styles.spendDivider} />
              <Text maxFontSizeMultiplier={1.5} style={styles.spendLabel}>
                This month · <Text maxFontSizeMultiplier={1.5} style={styles.spendAmount}>S${monthSpendSgd.toFixed(2)}</Text>
              </Text>
            </View>
          )}

          <View style={styles.sectionHeader}>
            <Text maxFontSizeMultiplier={1.5} style={styles.sectionTitle}>
              {isToday ? "Today’s log" : `Log · ${dateLabel}`}
            </Text>
            {onOpenCollage && todaySummary.meals.length > 0 ? (
              <Pressable onPress={onOpenCollage} hitSlop={10} accessibilityRole="button" testID="share-day-link">
                <Text maxFontSizeMultiplier={1.4} style={styles.sectionLink}>Share your day</Text>
              </Pressable>
            ) : null}
          </View>

          {dayEntries.length === 0 ? (
            <View style={styles.emptyCard}>
              {isToday ? <MyKaki size={104} pose="eat" animated rest={8} /> : null}
              <Text maxFontSizeMultiplier={1.5} style={styles.emptyLogTitle}>
                {isToday ? 'Nothing logged yet' : `Nothing logged for ${dateLabel}`}
              </Text>
              <Pressable
                onPress={() => {
                  playTap();
                  onOpenScan(trackByHandEnabled ? 'search' : 'type');
                }}
                hitSlop={8}
                style={styles.typeInstead}
                accessibilityRole="button"
              >
                <Text maxFontSizeMultiplier={1.6} style={styles.typeInsteadText}>
                  {trackByHandEnabled ? 'Log food by hand' : 'Type a meal instead'}
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.mealsList}>
              {dayEntries.map((entry) =>
                entry.kind === 'meal' ? (
                  <MealCard
                    key={entry.key}
                    meal={entry.meal}
                    showCost={expenseTrackingEnabled}
                    onPress={(m) => {
                      playTap();
                      setEditingMeal(JSON.parse(JSON.stringify(m)) as MealLog);
                      setEditingCostInput(
                        typeof m.costSgd === 'number' && Number.isFinite(m.costSgd) && m.costSgd > 0
                          ? m.costSgd.toFixed(2)
                          : '',
                      );
                    }}
                  />
                ) : (
                  <WorkoutRowCard
                    key={entry.key}
                    workout={entry.workout}
                    onPress={handleOpenWorkout}
                  />
                ),
              )}
            </View>
          )}
        </View>

        {/* What still fits today */}
        {ideas.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeader}>
              <Text maxFontSizeMultiplier={1.5} style={styles.sectionTitle}>What fits next</Text>
            </View>
            <View style={styles.ideas}>
              {ideas.map(({ food, leftAfter }, index) => (
                <Pressable
                  key={food.id}
                  onPress={() => handleLogIdea(food)}
                  style={({ pressed }) => [styles.idea, index > 0 && styles.ideaDivider, pressed && styles.pressedSubtle]}
                  accessibilityRole="button"
                  accessibilityLabel={`${food.name}, ${Math.round(food.calories)} kcal. Log it`}
                >
                  <View style={styles.ideaCopy}>
                    <Text maxFontSizeMultiplier={1.8} style={styles.ideaName}>{food.name}</Text>
                    <Text maxFontSizeMultiplier={1.8} style={styles.ideaSub}>
                      {Math.round(food.proteinG)}g protein · leaves {leftAfter.toLocaleString('en-SG')} kcal
                    </Text>
                  </View>
                  <Text maxFontSizeMultiplier={1.6} style={styles.ideaKcal}>{Math.round(food.calories)} kcal</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* Meals this person logs often */}
        {frequentMeals.length > 0 && (
          <View style={styles.relogSection}>
            <View style={styles.sectionHeader}>
              <Text maxFontSizeMultiplier={1.5} style={styles.sectionTitle}>Your usuals</Text>
              <Text maxFontSizeMultiplier={1.5} style={styles.sectionHint}>Tap to add</Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.relogRail}
            >
              {usuals.map((suggestion) => {
                const busy = reloggingKey === suggestion.key;
                return (
                  <Pressable
                    key={suggestion.key}
                    onPress={() => void handleQuickRelog(suggestion)}
                    disabled={Boolean(reloggingKey)}
                    style={({ pressed }) => [
                      styles.relogPill,
                      busy && styles.relogPillBusy,
                      pressed && styles.quickPillPressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Add ${suggestion.title}, ${Math.round(suggestion.totalCalories)} kcal`}
                  >
                    <View style={styles.relogPillTextWrap}>
                      <Text maxFontSizeMultiplier={1.5} style={styles.relogPillTitle} numberOfLines={1}>
                        {suggestion.title}
                      </Text>
                      <Text maxFontSizeMultiplier={1.5} style={styles.relogPillKcal}>
                        {Math.round(suggestion.totalCalories).toLocaleString('en-SG')} kcal
                      </Text>
                    </View>
                    <View style={styles.relogPlusCircle}>
                      <PlusIcon size={12} color={colors.primaryDark} strokeWidth={2.5} />
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Redesigned Daily habits Vertical Card List */}
        {habitRows.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeader}>
              <Text maxFontSizeMultiplier={1.5} style={styles.sectionTitle}>Daily habits</Text>
              <View style={[styles.habitsCountBadge, allHabitsDone && styles.habitsCountBadgeDone]}>
                {allHabitsDone ? (
                  <CheckIcon size={11} color={colors.protein} strokeWidth={2.6} />
                ) : null}
                <Text maxFontSizeMultiplier={1.4} style={[styles.habitsCountText, allHabitsDone && styles.habitsCountTextDone]}>
                  {completedHabitsCount} of {habitRows.length} done
                </Text>
              </View>
            </View>

            {allHabitsDone && (
              <View style={styles.habitsCelebrationRow}>
                <MyKaki size={32} face mood="proud" />
                <Text maxFontSizeMultiplier={1.7} style={styles.habitsCelebrationText}>
                  All habits done today. Nice work!
                </Text>
              </View>
            )}

            <View style={styles.habitsList}>
              {habitRows.map((row) => {
                const isAuto = row.kind === 'auto_protein' || row.kind === 'auto_meals';
                const isStepper = row.kind === 'water' || row.kind === 'counter';
                const isToggle = row.kind === 'toggle';
                const iconColor = row.done
                  ? colors.protein
                  : row.kind === 'water'
                    ? colors.fat
                    : colors.inkSecondary;

                const rowInner = (
                  <View style={styles.habitCardMain}>
                    <View
                      style={[
                        styles.habitIconCircle,
                        row.done
                          ? styles.habitIconCircleDone
                          : row.kind === 'water'
                            ? styles.habitIconCircleWater
                            : null,
                      ]}
                    >
                      {row.done ? (
                        <CheckIcon size={16} color={colors.protein} strokeWidth={2.6} />
                      ) : (
                        renderHabitGlyph(row.kind, row.habit, iconColor)
                      )}
                    </View>

                    <View style={styles.habitCopy}>
                      <Text
                        maxFontSizeMultiplier={1.7}
                        style={[styles.habitCardTitle, row.done && styles.habitCardTitleDone]}
                        numberOfLines={2}
                      >
                        {row.title}
                      </Text>
                      <Text maxFontSizeMultiplier={1.7} style={styles.habitCardSub} numberOfLines={3}>
                        {row.subtitle}
                      </Text>
                    </View>

                    {isAuto ? (
                      <View style={[styles.autoPill, row.done && styles.autoPillDone]}>
                        <Text maxFontSizeMultiplier={1.3} style={[styles.autoPillText, row.done && styles.autoPillTextDone]}>
                          {row.done ? 'Done' : 'Auto'}
                        </Text>
                      </View>
                    ) : isStepper ? (
                      <View style={styles.habitStepperGroup}>
                        <Pressable
                          onPress={() => void handleHabitStep(row, -1)}
                          disabled={row.current <= 0}
                          accessibilityRole="button"
                          accessibilityLabel={`Decrease ${row.title}`}
                          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                          style={({ pressed }) => [
                            styles.habitStepBtn,
                            row.current <= 0 && styles.habitStepBtnDisabled,
                            pressed && row.current > 0 && styles.quickPillPressed,
                          ]}
                        >
                          <MinusIcon
                            size={14}
                            color={row.current <= 0 ? colors.inkMuted : colors.ink}
                            strokeWidth={2.4}
                          />
                        </Pressable>

                        <Pressable
                          onPress={() => void handleHabitStep(row, 1)}
                          accessibilityRole="button"
                          accessibilityLabel={`Increase ${row.title}`}
                          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                          style={({ pressed }) => [
                            styles.habitStepBtn,
                            row.done ? styles.habitStepBtnDone : styles.habitStepBtnPlus,
                            pressed && styles.quickPillPressed,
                          ]}
                        >
                          <PlusIcon
                            size={14}
                            color={row.done ? colors.protein : colors.inkInverse}
                            strokeWidth={2.5}
                          />
                        </Pressable>
                      </View>
                    ) : isToggle ? (
                      <View
                        style={[
                          styles.habitTogglePill,
                          row.done && styles.habitTogglePillDone,
                        ]}
                      >
                        {row.done ? (
                          <>
                            <CheckIcon size={12} color={colors.inkInverse} strokeWidth={2.7} />
                            <Text maxFontSizeMultiplier={1.3} style={styles.habitToggleTextDone}>Done</Text>
                          </>
                        ) : (
                          <Text maxFontSizeMultiplier={1.3} style={styles.habitToggleText}>Mark done</Text>
                        )}
                      </View>
                    ) : null}
                  </View>
                );

                if (isToggle) {
                  return (
                    <Pressable
                      key={row.habit.id}
                      onPress={() => void handleHabitToggle(row)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: row.done }}
                      accessibilityLabel={row.title}
                      style={({ pressed }) => [
                        styles.habitCard,
                        row.done && styles.habitCardDone,
                        pressed && styles.pressedSubtle,
                      ]}
                    >
                      {rowInner}
                    </Pressable>
                  );
                }

                return (
                  <View
                    key={row.habit.id}
                    style={[styles.habitCard, row.done && styles.habitCardDone]}
                  >
                    {rowInner}

                    <View style={styles.habitBarTrack}>
                      <View
                        style={[
                          styles.habitBarFill,
                          {
                            width: `${Math.max(row.current > 0 ? 4 : 0, row.progressPct)}%`,
                            backgroundColor: row.barColor,
                          },
                        ]}
                      />
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        )}

        {/* Compact link to Train's Progress, Routes and Body views */}
        <Pressable
          onPress={() => {
            playTap();
            onOpenTrain?.();
          }}
          style={({ pressed }) => [styles.trainingCard, pressed && styles.pressedCard]}
          accessibilityRole="button"
          accessibilityLabel="Open training progress and routes"
        >
          <View
            style={[
              styles.trainingIconBox,
              workoutsToday.length > 0 && styles.trainingIconBoxActive,
            ]}
          >
            <DumbbellIcon
              size={18}
              color={workoutsToday.length > 0 ? colors.primaryDark : colors.inkSecondary}
              strokeWidth={1.9}
            />
          </View>
          <View style={styles.trainingBody}>
            <Text maxFontSizeMultiplier={1.6} style={styles.trainingTitle}>
              Training progress
            </Text>
            <Text maxFontSizeMultiplier={1.6} style={styles.trainingSub} numberOfLines={2}>
              {workoutsToday.length > 0
                ? `${totalTrainingMin} min · ${caloriesBurned} kcal burned${stepsText}`
                : stepsText
                  ? stepsText.slice(3)
                  : 'Plans, routes, weekly stats and body'}
            </Text>
          </View>
          <ChevronRightIcon size={17} color={colors.inkMuted} />
        </Pressable>

        {/* Weight & Smart Target Card (plain English, zero jargon). Nobody can weigh in ahead of time. */}
        {isFuture ? null : (
        <View style={styles.weightCard}>
          <View style={styles.weightTopRow}>
            <View style={styles.weightTitleCol}>
              <View style={styles.weightTitleRow}>
                <Text maxFontSizeMultiplier={1.7} style={styles.weightCardTitle}>Weight and smart target</Text>
                <Pressable
                  onPress={() => {
                    playTap();
                    setSmartTargetInfoOpen(true);
                  }}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Learn how Weight and Smart Target works"
                  style={({ pressed }) => [styles.infoBtn, pressed && styles.pressedSubtle]}
                >
                  <InfoIcon size={15} color={colors.inkMuted} />
                </Pressable>
              </View>
              <Text maxFontSizeMultiplier={1.7} style={styles.weightCardSub}>
                {adaptiveTdee.confidence === 'confident'
                  ? 'Strong estimate from your check-ins'
                  : adaptiveTdee.confidence === 'emerging'
                    ? 'Early estimate · improves every day'
                    : 'Smooths out daily water weight'}
              </Text>
            </View>
          </View>

          <View style={styles.weightStatsBand}>
            <View style={styles.weightStatCell}>
              <Text maxFontSizeMultiplier={1.5} style={styles.weightStatLabel}>Latest weight</Text>
              <Text maxFontSizeMultiplier={1.6} style={styles.weightStatValue}>
                {adaptiveTdee.latestWeightKg !== null
                  ? `${adaptiveTdee.latestWeightKg.toFixed(1)}`
                  : '—'}
                {adaptiveTdee.latestWeightKg !== null ? (
                  <Text maxFontSizeMultiplier={1.6} style={styles.weightStatUnit}> kg</Text>
                ) : null}
              </Text>
            </View>
            <View style={styles.weightStatDivider} />
            <View style={styles.weightStatCell}>
              <Text maxFontSizeMultiplier={1.5} style={styles.weightStatLabel}>7-day average</Text>
              <Text
                maxFontSizeMultiplier={1.6}
                style={[
                  styles.weightStatValue,
                  adaptiveTdee.trendWeightKg !== null && { color: colors.primaryDark },
                ]}
              >
                {adaptiveTdee.trendWeightKg !== null
                  ? `${adaptiveTdee.trendWeightKg.toFixed(1)}`
                  : '—'}
                {adaptiveTdee.trendWeightKg !== null ? (
                  <Text maxFontSizeMultiplier={1.6} style={styles.weightStatUnit}> kg</Text>
                ) : null}
              </Text>
            </View>
          </View>

          <View style={styles.weightStepperRow}>
            <View style={styles.weightStepper}>
              <Pressable
                onPress={() => handleStepWeight(-0.1)}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                style={({ pressed }) => [styles.weightStepBtn, pressed && styles.pressedSubtle]}
                accessibilityRole="button"
                accessibilityLabel="Decrease weight by 0.1 kg"
              >
                <MinusIcon size={13} color={colors.ink} strokeWidth={2.2} />
                <Text maxFontSizeMultiplier={1.5} style={styles.weightStepLabel}>0.1</Text>
              </Pressable>

              <View style={styles.weightValueWrap}>
                <TextInput
                  maxFontSizeMultiplier={1.5}
                  style={styles.weightDraftValue}
                  value={weightText ?? displayedWeightKg.toFixed(1)}
                  onFocus={() => setWeightText(displayedWeightKg.toFixed(1))}
                  onChangeText={(text) => {
                    setWeightText(text);
                    if (weightSaved) setWeightSaved(false);
                  }}
                  onBlur={handleWeightTyped}
                  keyboardType="decimal-pad"
                  maxLength={5}
                  selectTextOnFocus
                  accessibilityLabel="Weight in kilograms"
                />
                <Text maxFontSizeMultiplier={1.5} style={styles.weightDraftUnit}>kg</Text>
              </View>

              <Pressable
                onPress={() => handleStepWeight(0.1)}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                style={({ pressed }) => [styles.weightStepBtn, pressed && styles.pressedSubtle]}
                accessibilityRole="button"
                accessibilityLabel="Increase weight by 0.1 kg"
              >
                <PlusIcon size={13} color={colors.ink} strokeWidth={2.2} />
                <Text maxFontSizeMultiplier={1.5} style={styles.weightStepLabel}>0.1</Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => void handleSaveWeight()}
              disabled={savingWeight}
              style={({ pressed }) => [
                styles.weightSaveBtn,
                weightSaved && styles.weightSaveBtnDone,
                pressed && styles.quickPillPressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Log weight ${displayedWeightKg.toFixed(1)} kg`}
            >
              {weightSaved ? (
                <CheckIcon size={13} color={colors.protein} strokeWidth={2.5} />
              ) : null}
              <Text maxFontSizeMultiplier={1.5} style={[styles.weightSaveBtnText, weightSaved && styles.weightSaveBtnTextDone]}>
                {savingWeight ? 'Saving…' : weightSaved ? 'Saved' : 'Save'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.tdeeFooter}>
            {adaptiveTdee.estimatedTdeeKcal === null ? (
              <View style={styles.tdeeCalibratingBlock}>
                <View style={styles.tdeeCalibratingTop}>
                  <Text maxFontSizeMultiplier={1.7} style={styles.tdeeCalibratingText}>
                    Learning your body · {Math.min(5, adaptiveTdee.daysLogged)} of 5 weigh-ins
                  </Text>
                  <Text maxFontSizeMultiplier={1.6} style={styles.tdeeCalibratingPct}>
                    {Math.round(weightProgressRatio * 100)}%
                  </Text>
                </View>
                <View style={styles.tdeeProgressTrack}>
                  <View
                    style={[
                      styles.tdeeProgressFill,
                      { width: `${Math.round(weightProgressRatio * 100)}%` },
                    ]}
                  />
                </View>
                {adaptiveTdee.daysLogged >= 5 && adaptiveTdee.summaryText ? (
                  <Text maxFontSizeMultiplier={1.7} style={styles.tdeeHintText} numberOfLines={2}>
                    {adaptiveTdee.summaryText}
                  </Text>
                ) : null}
              </View>
            ) : (
              <View style={styles.tdeeLiveRow}>
                <View style={styles.tdeeLiveInfo}>
                  <Text maxFontSizeMultiplier={1.7} style={styles.tdeeLiveLabel}>
                    Your body&apos;s daily burn{' '}
                    <Text maxFontSizeMultiplier={1.7} style={styles.tdeeLiveValue}>
                      {adaptiveTdee.estimatedTdeeKcal.toLocaleString('en-SG')} kcal
                    </Text>
                  </Text>
                  <Text maxFontSizeMultiplier={1.6} style={styles.tdeeLiveMeta} numberOfLines={1}>
                    {adaptiveTdee.weeklyWeightDeltaKg !== null
                      ? `${adaptiveTdee.weeklyWeightDeltaKg > 0 ? '+' : ''}${adaptiveTdee.weeklyWeightDeltaKg.toFixed(1)} kg/wk`
                      : 'Steady trend'}
                    {adaptiveTdee.suggestedDailyKcal !== null
                      ? ` · Suggested daily goal ${adaptiveTdee.suggestedDailyKcal.toLocaleString('en-SG')} kcal`
                      : ''}
                  </Text>
                </View>
                {adaptiveTdee.suggestedDailyKcal !== null && (
                  <Pressable
                    onPress={() => void handleApplyAdaptiveTarget()}
                    disabled={applyingTarget || isTargetApplied}
                    style={({ pressed }) => [
                      styles.applyTargetPill,
                      isTargetApplied && styles.applyTargetPillDone,
                      pressed && !isTargetApplied && styles.quickPillPressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={
                      isTargetApplied
                        ? 'Suggested daily goal already applied'
                        : `Apply suggested daily goal ${adaptiveTdee.suggestedDailyKcal} kcal`
                    }
                  >
                    {isTargetApplied ? (
                      <CheckIcon size={12} color={colors.protein} strokeWidth={2.5} />
                    ) : null}
                    <Text
                      style={[
                        styles.applyTargetText,
                        isTargetApplied && styles.applyTargetTextDone,
                      ]}
                    >
                      {isTargetApplied
                        ? 'Applied'
                        : applyingTarget
                          ? 'Applying…'
                          : 'Apply goal'}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        </View>
        )}
      </ScrollView>


      {/* Your Energy Today Breakdown Sheet */}
      <EnergySheet
        visible={energySheetOpen}
        isToday={isToday}
        dateLabel={dateLabel}
        summary={energySummary}
        biometrics={biometrics}
        steps={daySteps}
        healthConnected={health.connected}
        healthAvailable={health.available}
        onConnectHealth={() => void connectHealth()}
        onClose={() => setEnergySheetOpen(false)}
        onOpenPlanEditor={openOnboardingModal}
      />

      {/* Weight & Smart Target Info Modal */}
      <Modal
        visible={smartTargetInfoOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSmartTargetInfoOpen(false)}
      >
        <View style={styles.infoBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              playTap();
              setSmartTargetInfoOpen(false);
            }}
          />
          <View style={styles.infoCard}>
            <View style={styles.infoHeader}>
              <Text style={styles.infoTitle}>How your smart target works</Text>
              <Pressable
                onPress={() => {
                  playTap();
                  setSmartTargetInfoOpen(false);
                }}
                hitSlop={10}
                style={styles.infoCloseBtn}
                accessibilityRole="button"
                accessibilityLabel="Close info"
              >
                <XIcon size={16} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView style={styles.infoScroll} contentContainerStyle={styles.infoScrollBody} showsVerticalScrollIndicator={false}>
            <Text style={styles.infoBody}>
              We compare your 7-day average weight with what you eat, then suggest a daily calorie
              goal. Your goal only changes when you tap Apply goal.
            </Text>
            <View style={styles.infoBullets}>
              <View style={styles.infoBulletRow}>
                <View style={styles.infoBulletDot} />
                <Text style={styles.infoBulletText}>
                  <Text style={styles.infoBulletStrong}>Latest weight:</Text> Your last scale reading.
                </Text>
              </View>
              <View style={styles.infoBulletRow}>
                <View style={styles.infoBulletDot} />
                <Text style={styles.infoBulletText}>
                  <Text style={styles.infoBulletStrong}>7-day average:</Text> Your real trend without salty-meal spikes.
                </Text>
              </View>
              <View style={styles.infoBulletRow}>
                <View style={styles.infoBulletDot} />
                <Text style={styles.infoBulletText}>
                  <Text style={styles.infoBulletStrong}>Your body&apos;s daily burn:</Text> How much energy you truly burn each day.
                </Text>
              </View>
            </View>
            </ScrollView>
            <Pressable
              onPress={() => {
                playTap();
                setSmartTargetInfoOpen(false);
              }}
              style={({ pressed }) => [
                styles.infoGotItBtn,
                pressed && styles.logFirstPrimaryBtnPressed,
              ]}
            >
              <Text style={styles.infoGotItText}>Got it</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Meal Detail / Edit Modal */}
      <Modal
        visible={Boolean(editingMeal)}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setEditingMeal(null)}
      >
        {editingMeal && (
          <View style={[styles.modalContainer, { paddingTop: pageSheetTopInset(insets.top) }]}>
            <View style={styles.modalHeader}>
              <Pressable
                onPress={() => {
                  playTap();
                  setEditingMeal(null);
                }}
                style={styles.modalIconBtn}
                accessibilityRole="button"
                accessibilityLabel="Close meal details"
              >
                <XIcon size={20} color={colors.ink} />
              </Pressable>
              <Text style={styles.modalTitle}>Edit meal</Text>
              <Pressable
                onPress={() => handleConfirmDelete(editingMeal)}
                style={[styles.modalIconBtn, styles.deleteIconBtn]}
                accessibilityRole="button"
                accessibilityLabel="Delete meal"
              >
                <TrashIcon size={18} color={colors.danger} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              automaticallyAdjustKeyboardInsets
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <MealReview
                draft={{
                  ...editingMeal,
                  reasoning: editingMeal.aiModel === 'mcp_agent' ? 'Added by your AI agent' : undefined,
                }}
                photoUris={editingMeal.photoUris ?? (editingMeal.photoUri ? [editingMeal.photoUri] : [])}
                isTweak={() => false}
                onTitle={(title) => setEditingMeal((prev) => (prev ? { ...prev, title } : null))}
                onMealType={(mealType) => {
                  playTap();
                  setEditingMeal((prev) => (prev ? { ...prev, mealType } : null));
                }}
                onGrams={(itemId, typed, from) => {
                  if (!from) playTap();
                  const grams = Math.min(5000, typed);
                  editItem(itemId, (item) => {
                    const base = from ?? item;
                    return base.grams > 0
                      ? rescaleMealItem(base, (base.portionMultiplier || 1) * (grams / base.grams), grams)
                      : { ...item, grams };
                  });
                }}
                onScale={(itemId, factor) => {
                  playTap();
                  editItem(itemId, (item) => rescaleItem(item, (item.portionMultiplier || 1) * factor));
                }}
                onExactItem={(itemId, values) => {
                  playTap();
                  editItem(itemId, (item) => applyExactNutrition(item, values));
                }}
                onShares={(shares) => {
                  playTap();
                  setEditingMeal((prev) =>
                    prev
                      ? recomputeMealTotals({
                          ...prev,
                          items: prev.items.map((item) => withShare(item, shares[item.id] ?? shareOf(item))),
                        })
                      : null,
                  );
                }}
                onRemove={(itemId) => {
                  playTap();
                  editItem(itemId, () => null);
                }}
              />

              {expenseTrackingEnabled && (
                <>
                  <Text style={styles.fieldLabel}>Cost (optional)</Text>
                  <View style={styles.costInputRow}>
                    <Text style={styles.costCurrencyPrefix}>S$</Text>
                    <TextInput
                      value={editingCostInput}
                      onChangeText={setEditingCostInput}
                      placeholder="0.00"
                      placeholderTextColor={colors.inkMuted}
                      keyboardType="decimal-pad"
                      returnKeyType="done"
                      style={styles.costInput}
                      accessibilityLabel="Meal cost in Singapore dollars"
                    />
                    {editingCostInput.trim().length > 0 && (
                      <Pressable
                        onPress={() => {
                          playTap();
                          setEditingCostInput('');
                        }}
                        hitSlop={8}
                        accessibilityRole="button"
                        accessibilityLabel="Clear meal cost"
                      >
                        <XIcon size={15} color={colors.inkMuted} />
                      </Pressable>
                    )}
                  </View>
                </>
              )}

              <Pressable
                onPress={() => void handleRepeatEditingMeal()}
                disabled={repeatingMeal}
                style={({ pressed }) => [styles.addAgain, pressed && styles.pressedSubtle]}
                accessibilityRole="button"
              >
                <PlusIcon size={16} color={colors.primaryDark} strokeWidth={2.4} />
                <Text style={styles.addAgainText}>
                  {editingMeal.dateKey === todayDateKey ? 'Had this again? Add another' : 'Add this to today'}
                </Text>
              </Pressable>
            </ScrollView>

            <View style={styles.modalFooter}>
              <View style={styles.modalFooterRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleSaveEdit()}
                  style={({ pressed }) => [
                    styles.saveEditBtn,
                    styles.saveEditBtnFlex,
                    pressed && styles.logFirstPrimaryBtnPressed,
                  ]}
                >
                  <Text style={styles.saveEditBtnText}>Save changes</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>

      <SessionSheet
        session={openSession}
        openRunDirectly
        onClose={() => setOpenSession(null)}
        onRepeat={handleRepeatWorkout}
        onDelete={handleConfirmDeleteWorkout}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHint: { fontSize: 13, color: colors.inkSecondary },
  addAgain: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  addAgainText: { fontSize: 15, fontWeight: '600', color: colors.primaryDark },
  typeInstead: { minHeight: 44, justifyContent: 'center' },
  typeInsteadText: { fontSize: 15, fontWeight: '600', color: colors.inkSecondary },
  sectionLink: { fontSize: 14, fontWeight: '600', color: colors.primaryDark },
  ideas: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.lg },
  idea: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  ideaDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  ideaCopy: { flex: 1, gap: 2 },
  ideaName: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  ideaSub: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  ideaKcal: { fontSize: 15, fontWeight: '700', color: colors.ink, ...tabularNums },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: 118,
    gap: spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  brandTitle: {
    fontSize: 21,
    lineHeight: 25,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: colors.ink,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  physiquePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    ...shadows.soft,
  },
  physiquePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
    marginTop: -6,
  },
  dateChevron: {
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
  },
  dateCenter: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 7,
  },
  dateLabel: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  dateSub: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  netStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 52,
    paddingVertical: 9,
    paddingLeft: spacing.xs,
    paddingRight: spacing.xs,
    marginTop: -6,
    overflow: 'hidden',
    ...shadows.soft,
  },
  netCell: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingHorizontal: 4,
    gap: 1,
  },
  netPipe: {
    width: 1,
    height: 28,
    backgroundColor: colors.divider,
  },
  netLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.inkMuted,
  },
  netValue: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
    ...tabularNums,
  },
  netSetupValue: {
    fontSize: 13,
    color: colors.primaryDark,
  },
  netSub: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  netUnit: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  netChevron: {
    paddingLeft: 2,
    paddingRight: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepsLine: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: colors.inkMuted,
    textAlign: 'center',
    marginTop: -6,
    ...tabularNums,
  },
  quickPillPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.97 }],
  },
  trainingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    ...shadows.soft,
  },
  pressedCard: {
    backgroundColor: colors.surfaceSubtle,
  },
  trainingIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trainingIconBoxActive: {
    backgroundColor: colors.primarySoft,
  },
  trainingBody: {
    flex: 1,
    gap: 1,
  },
  trainingTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  trainingSub: {
    fontSize: 12.5,
    color: colors.inkMuted,
    ...tabularNums,
  },
  weightCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm + 2,
    marginTop: -6,
    ...shadows.soft,
  },
  weightTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  weightTitleCol: {
    flex: 1,
    gap: 2,
  },
  weightTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  weightCardTitle: {
    flexShrink: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  infoBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weightCardSub: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  weightStatsBand: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    paddingVertical: 9,
    paddingHorizontal: spacing.md,
  },
  weightStatCell: {
    flex: 1,
    alignItems: 'center',
    gap: 1,
  },
  weightStatDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.borderStrong,
  },
  weightStatLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  weightStatValue: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  weightStatUnit: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  weightStepperRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
  },
  weightStepper: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 6,
    paddingVertical: 5,
  },
  weightStepBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 36,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  weightStepLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  weightValueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  weightDraftValue: {
    minWidth: 52,
    minHeight: 36,
    paddingVertical: 0,
    textAlign: 'right',
    textDecorationLine: 'underline',
    textDecorationColor: colors.borderStrong,
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
    ...tabularNums,
  },
  weightDraftUnit: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  weightSaveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minWidth: 74,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    ...shadows.button,
  },
  weightSaveBtnDone: {
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    shadowOpacity: 0,
    elevation: 0,
  },
  weightSaveBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  weightSaveBtnTextDone: {
    color: colors.protein,
  },
  tdeeFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: spacing.sm,
  },
  tdeeCalibratingBlock: {
    gap: 6,
  },
  tdeeCalibratingTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  tdeeCalibratingText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  tdeeCalibratingPct: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  tdeeProgressTrack: {
    height: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  tdeeProgressFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
  },
  tdeeHintText: {
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.inkMuted,
  },
  tdeeLiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  tdeeLiveInfo: {
    flex: 1,
    gap: 2,
  },
  tdeeLiveLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  tdeeLiveValue: {
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  tdeeLiveMeta: {
    fontSize: 11.5,
    color: colors.inkMuted,
    ...tabularNums,
  },
  applyTargetPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  applyTargetPillDone: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  applyTargetText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  applyTargetTextDone: {
    color: colors.protein,
  },

  /* Quick Re-Log */
  relogSection: {
    gap: spacing.sm,
    marginBottom: -4,
  },
  relogRail: {
    gap: spacing.sm,
    paddingRight: spacing.xs,
  },
  relogPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    paddingLeft: 13,
    paddingRight: 7,
    paddingVertical: 7,
    maxWidth: 220,
    ...shadows.soft,
  },
  relogPillBusy: {
    opacity: 0.6,
  },
  relogPillTextWrap: {
    flexShrink: 1,
    gap: 1,
  },
  relogPillTitle: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.ink,
    maxWidth: 155,
  },
  relogPillKcal: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
    ...tabularNums,
  },
  relogPlusCircle: {
    width: 24,
    height: 24,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Shared Sections */
  sectionBlock: {
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.25,
    color: colors.ink,
  },

  /* Redesigned Daily Habits Vertical Cards */
  habitsCountBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  habitsCountBadgeDone: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  habitsCountText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  habitsCountTextDone: {
    color: colors.protein,
  },
  habitsCelebrationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.proteinSoft,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  habitsCelebrationText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.protein,
    lineHeight: 17,
  },
  habitsList: {
    gap: spacing.sm,
  },
  habitCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    gap: 9,
    ...shadows.soft,
  },
  habitCardDone: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  habitCardMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  habitIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  habitIconCircleWater: {
    backgroundColor: colors.fatSoft,
  },
  habitIconCircleDone: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.proteinBorder,
  },
  habitCopy: {
    flex: 1,
    gap: 2,
  },
  habitCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.15,
  },
  habitCardTitleDone: {
    color: colors.protein,
  },
  habitCardSub: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSecondary,
    ...tabularNums,
  },
  autoPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  autoPillDone: {
    backgroundColor: '#FFFFFF',
    borderColor: colors.proteinBorder,
  },
  autoPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  autoPillTextDone: {
    color: colors.protein,
  },
  habitStepperGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  habitStepBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  habitStepBtnDisabled: {
    opacity: 0.4,
    borderColor: colors.border,
  },
  habitStepBtnPlus: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  habitStepBtnDone: {
    backgroundColor: '#FFFFFF',
    borderColor: colors.proteinBorder,
  },
  habitTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
  },
  habitTogglePillDone: {
    backgroundColor: colors.protein,
    borderColor: colors.protein,
  },
  habitToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  habitToggleTextDone: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  habitBarTrack: {
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  habitBarFill: {
    height: '100%',
    borderRadius: radii.pill,
  },

  /* Meals, Workouts & Empty State */
  logActionsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    alignSelf: 'stretch',
    gap: spacing.sm,
  },
  addFoodBtn: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 12,
    paddingHorizontal: spacing.sm + 2,
    ...shadows.button,
  },
  addExerciseBtn: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.ink,
    borderRadius: radii.md,
    paddingVertical: 12,
    paddingHorizontal: spacing.sm + 2,
    ...shadows.soft,
  },
  addExerciseBtnPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.985 }],
  },
  logActionBtnText: {
    flexShrink: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.inkInverse,
    textAlign: 'center',
  },
  emptyLogTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  mealsList: {
    gap: spacing.sm,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxl,
    alignItems: 'center',
    gap: spacing.sm,
    ...shadows.soft,
  },
  logFirstPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.xl,
    alignSelf: 'stretch',
    ...shadows.button,
  },
  logFirstPrimaryBtnPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.985 }],
  },
  logFirstPrimaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  pressedSubtle: {
    opacity: 0.68,
  },

  /* Smart Target Info Modal */
  infoBackdrop: {
    flex: 1,
    backgroundColor: colors.scrimMedium,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  infoScroll: { flexGrow: 0, flexShrink: 1 },
  infoScrollBody: { gap: spacing.md },
  infoCard: {
    maxHeight: '86%',
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    gap: spacing.md,
    ...shadows.elevated,
  },
  infoHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  infoTitle: {
    flexShrink: 1,
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
  },
  infoCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBody: {
    fontSize: 14,
    lineHeight: 20.5,
    color: colors.inkSecondary,
  },
  infoBullets: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: 8,
  },
  infoBulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  infoBulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
    marginTop: 6,
    flexShrink: 0,
  },
  infoBulletText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18.5,
    color: colors.inkSecondary,
  },
  infoBulletStrong: {
    fontWeight: '700',
    color: colors.ink,
  },
  infoGotItBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 13,
    alignItems: 'center',
    ...shadows.button,
  },
  infoGotItText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },

  /* Meal Edit Modal */
  modalContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
  },
  modalIconBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteIconBtn: {
    backgroundColor: colors.dangerSoft,
  },
  modalBody: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: 40,
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.inkMuted,
    marginTop: 2,
  },
  spendStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    ...shadows.soft,
  },
  spendLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  spendAmount: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  spendDivider: {
    width: 1,
    height: 14,
    backgroundColor: colors.borderStrong,
  },
  costInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
  },
  costCurrencyPrefix: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  costInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
    paddingVertical: 0,
    ...tabularNums,
  },
  modalFooter: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  modalFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  saveEditBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: 'center',
    ...shadows.button,
  },
  saveEditBtnFlex: {
    flex: 1,
  },
  saveEditBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
});
