import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import {
  BanIcon,
  BarcodeIcon,
  BrandBowlMark,
  CameraIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DropletIcon,
  DumbbellIcon,
  FlameIcon,
  GridIcon,
  MinusIcon,
  PlusIcon,
  RefreshIcon,
  TargetIcon,
  TrashIcon,
  TypeIcon,
  UtensilsIcon,
  XIcon,
} from '../components/AppIcons';
import {
  KakiMascot,
  MascotBannerCard,
  MascotEvolutionModal,
  type MascotMood,
} from '../components/KakiMascot';
import { MacroRings, MealCard, UncertaintyBadge } from '../components';
import { useApp, round1 } from '../context/AppContext';
import { addDaysToDateKey } from '../db/repository';
import {
  playGoalComplete,
  playLogSuccess,
  playTap,
} from '../services/feedback';
import { getCurrentMealNudge } from '../services/notifications';
import type { FrequentMealSuggestion } from '../services/frequentMeals';
import {
  colors,
  mealTypeMeta,
  radii,
  shadows,
  spacing,
  tabularNums,
} from '../theme/tokens';
import type { Habit, MealItem, MealLog, MealType } from '../types';

export type ScanInitialMode = 'snap' | 'type' | 'barcode' | 'search';

export interface TodayScreenProps {
  onOpenScan: (mode: ScanInitialMode) => void;
  onOpenCollage?: () => void;
  onOpenTrain?: () => void;
  onOpenPhysique?: () => void;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MULTIPLIERS = [0.5, 1, 1.5, 2] as const;
const MEAL_TYPES: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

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
  const prev = item.portionMultiplier > 0 ? item.portionMultiplier : 1;
  const factor = nextMultiplier / prev;
  return {
    ...item,
    portionMultiplier: nextMultiplier,
    grams: Math.round(item.grams * factor),
    calories: Math.round(item.calories * factor),
    proteinG: round1(item.proteinG * factor),
    carbsG: round1(item.carbsG * factor),
    fatG: round1(item.fatG * factor),
  };
}

function recomputeMealTotals(meal: MealLog): MealLog {
  const totalCalories = Math.round(meal.items.reduce((s, i) => s + i.calories, 0));
  const totalProteinG = round1(meal.items.reduce((s, i) => s + i.proteinG, 0));
  const totalCarbsG = round1(meal.items.reduce((s, i) => s + i.carbsG, 0));
  const totalFatG = round1(meal.items.reduce((s, i) => s + i.fatG, 0));
  const weightSum = meal.items.reduce((s, i) => s + Math.max(1, i.calories), 0);
  const uncertaintyPct =
    weightSum > 0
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
      title: 'Zero-sugar drinks today',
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
      subtitle: done ? 'Done for today' : 'Tap to mark complete',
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
  onOpenCollage,
  onOpenTrain,
  onOpenPhysique,
}: TodayScreenProps) {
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
    expenseTrackingEnabled,
    todaySpendSgd,
    monthSpendSgd,
    strictDay,
    streakDays,
    mascotStyle,
    setMascotStyle,
    mascotUpgrade,
    setMascotUpgrade,
    biometrics,
    weightLogs,
    adaptiveTdee,
    logWeight,
    applyAdaptiveTarget,
    frequentMeals,
    quickRelogMeal,
    refreshData,
    toggleHabit,
    updateMeal,
    deleteMeal,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const [editingMeal, setEditingMeal] = useState<MealLog | null>(null);
  const [editingCostInput, setEditingCostInput] = useState('');
  const [weightDraft, setWeightDraft] = useState<number | null>(null);
  const [savingWeight, setSavingWeight] = useState(false);
  const [weightSaved, setWeightSaved] = useState(false);
  const [applyingTarget, setApplyingTarget] = useState(false);
  const [reloggingKey, setReloggingKey] = useState<string | null>(null);
  const [repeatingMeal, setRepeatingMeal] = useState(false);
  const [evolutionOpen, setEvolutionOpen] = useState(false);
  const [smartTargetInfoOpen, setSmartTargetInfoOpen] = useState(false);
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
  const dateLabel = formatFriendlyDate(selectedDateKey, todayDateKey);
  const nudge = useMemo(
    () => (isToday ? getCurrentMealNudge(new Date(), todaySummary.meals) : null),
    [isToday, todaySummary.meals],
  );

  const caloriesEaten = Math.round(todaySummary.totalCalories);
  const caloriesBurned = Math.round(todayCaloriesBurned);
  const netCalories = caloriesEaten - caloriesBurned;
  const effectiveGoal = biometrics?.eatBackWorkouts
    ? goals.caloriesKcal + caloriesBurned
    : goals.caloriesKcal;
  const isOverNet = netCalories > effectiveGoal;

  const totalTrainingMin = useMemo(
    () => Math.round(workoutsToday.reduce((sum, w) => sum + Math.max(0, w.durationMin || 0), 0)),
    [workoutsToday],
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

  const mascotState = useMemo((): { mood: MascotMood; speechLine: string } => {
    const mealsCount = todaySummary.meals.length;
    const proteinPct = goals.proteinG > 0 ? todaySummary.totalProteinG / goals.proteinG : 0;
    const kcalRatio = effectiveGoal > 0 ? caloriesEaten / effectiveGoal : 0;
    const hasWorkout = workoutsToday.length > 0;
    const nearTarget = mealsCount > 0 && (proteinPct >= 0.85 || (kcalRatio >= 0.82 && kcalRatio <= 1.08));

    if (hasWorkout || nearTarget) {
      if (hasWorkout && mealsCount > 0) {
        return {
          mood: 'proud',
          speechLine: 'Wah, solid day! Workout done and meals logged — Kaki is proud.',
        };
      }
      if (hasWorkout) {
        return {
          mood: 'proud',
          speechLine: 'Solid workout today! Refuel with some good protein, lah.',
        };
      }
      return {
        mood: 'proud',
        speechLine: 'Steady lah! Your protein and calories are right on track today.',
      };
    }

    if (mealsCount === 0) {
      return {
        mood: 'hungry',
        speechLine: 'Hungry already? Snap your meal or type what you ate — Kaki got you.',
      };
    }

    if (kcalRatio > 1.1) {
      return {
        mood: 'happy',
        speechLine: 'All good, enjoy your food! Keep logging and we balance out tomorrow.',
      };
    }

    if (mealsCount === 1) {
      return {
        mood: 'cheering',
        speechLine: 'Nice start! Keep logging as you go — every meal counts.',
      };
    }

    return {
      mood: 'cheering',
      speechLine: `Shiok, ${mealsCount} meals logged! Only a bit more to hit today's goals.`,
    };
  }, [todaySummary.meals.length, todaySummary.totalProteinG, goals.proteinG, effectiveGoal, caloriesEaten, workoutsToday.length]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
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

  const handleStepWeight = (delta: number) => {
    playTap();
    const next = round1(Math.min(400, Math.max(20, displayedWeightKg + delta)));
    setWeightDraft(next);
    if (weightSaved) setWeightSaved(false);
  };

  const handleSaveWeight = async () => {
    if (savingWeight) return;
    setSavingWeight(true);
    try {
      await logWeight(displayedWeightKg, selectedDateKey);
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
      await quickRelogMeal(suggestion);
      playLogSuccess();
    } finally {
      setReloggingKey(null);
    }
  };

  const handleRepeatEditingMeal = async () => {
    if (!editingMeal || repeatingMeal) return;
    setRepeatingMeal(true);
    try {
      playTap();
      await quickRelogMeal(editingMeal);
      playLogSuccess();
      setEditingMeal(null);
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
    const finalized = recomputeMealTotals(nextMeal);
    await updateMeal(finalized);
    playLogSuccess();
    setEditingMeal(null);
    setEditingCostInput('');
  };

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

  const quickActions: Array<{
    key: string;
    label: string;
    icon: React.ReactNode;
    accent?: boolean;
    onPress: () => void;
  }> = [
    {
      key: 'snap',
      label: 'Snap',
      accent: true,
      icon: <CameraIcon size={17} color={colors.primaryDark} strokeWidth={1.9} />,
      onPress: () => onOpenScan('snap'),
    },
    {
      key: 'type',
      label: 'Type',
      icon: <TypeIcon size={17} color={colors.ink} strokeWidth={1.8} />,
      onPress: () => onOpenScan('type'),
    },
    {
      key: 'barcode',
      label: 'Barcode',
      icon: <BarcodeIcon size={17} color={colors.ink} strokeWidth={1.8} />,
      onPress: () => onOpenScan('barcode'),
    },
    {
      key: 'collage',
      label: 'Collage',
      icon: <GridIcon size={17} color={colors.ink} strokeWidth={1.8} />,
      onPress: () => {
        if (onOpenCollage) {
          onOpenCollage();
        } else {
          onOpenScan('search');
        }
      },
    },
  ];

  const hasActiveStreak = streakDays > 0 || strictDay.isStrictComplete;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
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
            <BrandBowlMark size={28} />
            <Text style={styles.brandTitle}>CalorieKaki</Text>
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
                <Text style={styles.physiquePillText}>Physique</Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => {
                playTap();
                setEvolutionOpen(true);
              }}
              style={({ pressed }) => [
                styles.rankPill,
                hasActiveStreak && styles.rankPillActive,
                pressed && styles.pressedSubtle,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`${streakDays} day streak. Tap to view Kaki evolution.`}
            >
              <FlameIcon size={12} color={hasActiveStreak ? colors.primary : colors.inkMuted} />
              <Text style={[styles.rankPillText, hasActiveStreak && styles.rankPillTextActive]}>
                {streakDays}d
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Compact Date Switcher */}
        <View style={styles.dateRow}>
          <Pressable
            onPress={() => {
              playTap();
              shiftSelectedDate(-1);
            }}
            hitSlop={10}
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
            <Text style={styles.dateLabel}>{dateLabel}</Text>
            <Text style={styles.dateSub}>
              {formatCompactDate(selectedDateKey)}
              {!isToday ? ' · tap for today' : ''}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              playTap();
              shiftSelectedDate(1);
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Next day"
            style={({ pressed }) => [styles.dateChevron, pressed && styles.pressedSubtle]}
          >
            <ChevronRightIcon size={16} color={colors.inkSecondary} />
          </Pressable>
        </View>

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

        {/* Kaki Mascot Companion Card */}
        <MascotBannerCard
          streakDays={streakDays}
          style={mascotStyle}
          upgrade={mascotUpgrade}
          mood={mascotState.mood}
          speechLine={mascotState.speechLine}
          onPress={() => {
            playTap();
            setEvolutionOpen(true);
          }}
        />

        {/* Sleek Net Energy Strip (only shown when workouts burned calories to avoid duplicating Eaten) */}
        {caloriesBurned > 0 ? (
        <View style={styles.netStrip}>
          <View style={styles.netCell}>
            <Text style={styles.netLabel}>EATEN</Text>
            <Text style={styles.netValue}>{caloriesEaten.toLocaleString('en-SG')}</Text>
          </View>
          <View style={styles.netPipe} />
          <View style={styles.netCell}>
            <Text style={styles.netLabel}>BURNED</Text>
            <Text
              style={[
                styles.netValue,
                caloriesBurned > 0 && { color: colors.protein },
              ]}
            >
              {caloriesBurned > 0 ? `−${caloriesBurned.toLocaleString('en-SG')}` : '0'}
            </Text>
          </View>
          <View style={styles.netPipe} />
          <View style={styles.netCell}>
            <Text style={styles.netLabel}>NET</Text>
            <Text
              style={[
                styles.netValue,
                isOverNet && caloriesEaten > 0 && { color: colors.primaryDark },
              ]}
            >
              {netCalories.toLocaleString('en-SG')}
              <Text style={styles.netUnit}> kcal</Text>
            </Text>
          </View>
        </View>
        ) : null}

        {/* Compact 1-Row Quick Actions */}
        <View style={styles.quickRow}>
          {quickActions.map((action) => (
            <Pressable
              key={action.key}
              onPress={() => {
                playTap();
                action.onPress();
              }}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              style={({ pressed }) => [
                styles.quickPill,
                action.accent && styles.quickPillAccent,
                pressed && styles.quickPillPressed,
              ]}
            >
              {action.icon}
              <Text
                style={[
                  styles.quickLabel,
                  action.accent && styles.quickLabelAccent,
                ]}
                numberOfLines={1}
              >
                {action.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Whisper-quiet SGT Meal Nudge */}
        {nudge && (
          <Pressable
            onPress={() => {
              playTap();
              onOpenScan('snap');
            }}
            style={({ pressed }) => [styles.nudgeBar, pressed && styles.pressedSubtle]}
          >
            <View style={styles.nudgeDot} />
            <Text style={styles.nudgeText} numberOfLines={1}>
              <Text style={styles.nudgeTitle}>{nudge.title}</Text>
              {'  '}
              {nudge.message}
            </Text>
            <ChevronRightIcon size={14} color={colors.primaryDark} />
          </Pressable>
        )}

        {/* Today's Training Summary Card */}
        <Pressable
          onPress={() => {
            playTap();
            onOpenTrain?.();
          }}
          style={({ pressed }) => [styles.trainingCard, pressed && styles.pressedCard]}
          accessibilityRole="button"
          accessibilityLabel="Open training log"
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
            <Text style={styles.trainingTitle}>
              {workoutsToday.length > 0
                ? `${workoutsToday.length} ${workoutsToday.length === 1 ? 'Workout' : 'Workouts'} Logged`
                : "Today's Training"}
            </Text>
            <Text style={styles.trainingSub} numberOfLines={1}>
              {workoutsToday.length > 0
                ? `${totalTrainingMin} min · ${caloriesBurned} kcal burned`
                : 'Log gym, run, HYROX, BFT, or IPPT'}
            </Text>
          </View>
          <ChevronRightIcon size={17} color={colors.inkMuted} />
        </Pressable>

        {/* Weight & Smart Target Card (plain English, zero jargon) */}
        <View style={styles.weightCard}>
          <View style={styles.weightTopRow}>
            <View style={styles.weightTitleCol}>
              <View style={styles.weightTitleRow}>
                <Text style={styles.weightCardTitle}>Weight & Smart Target</Text>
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
              <Text style={styles.weightCardSub}>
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
              <Text style={styles.weightStatLabel}>Today&apos;s weight</Text>
              <Text style={styles.weightStatValue}>
                {adaptiveTdee.latestWeightKg !== null
                  ? `${adaptiveTdee.latestWeightKg.toFixed(1)}`
                  : '—'}
                {adaptiveTdee.latestWeightKg !== null ? (
                  <Text style={styles.weightStatUnit}> kg</Text>
                ) : null}
              </Text>
            </View>
            <View style={styles.weightStatDivider} />
            <View style={styles.weightStatCell}>
              <Text style={styles.weightStatLabel}>7-day average</Text>
              <Text
                style={[
                  styles.weightStatValue,
                  adaptiveTdee.trendWeightKg !== null && { color: colors.primaryDark },
                ]}
              >
                {adaptiveTdee.trendWeightKg !== null
                  ? `${adaptiveTdee.trendWeightKg.toFixed(1)}`
                  : '—'}
                {adaptiveTdee.trendWeightKg !== null ? (
                  <Text style={styles.weightStatUnit}> kg</Text>
                ) : null}
              </Text>
            </View>
          </View>

          <View style={styles.weightStepperRow}>
            <View style={styles.weightStepper}>
              <Pressable
                onPress={() => handleStepWeight(-0.1)}
                style={({ pressed }) => [styles.weightStepBtn, pressed && styles.pressedSubtle]}
                accessibilityRole="button"
                accessibilityLabel="Decrease weight by 0.1 kg"
              >
                <MinusIcon size={13} color={colors.ink} strokeWidth={2.2} />
                <Text style={styles.weightStepLabel}>0.1</Text>
              </Pressable>

              <View style={styles.weightValueWrap}>
                <Text style={styles.weightDraftValue}>{displayedWeightKg.toFixed(1)}</Text>
                <Text style={styles.weightDraftUnit}>kg</Text>
              </View>

              <Pressable
                onPress={() => handleStepWeight(0.1)}
                style={({ pressed }) => [styles.weightStepBtn, pressed && styles.pressedSubtle]}
                accessibilityRole="button"
                accessibilityLabel="Increase weight by 0.1 kg"
              >
                <PlusIcon size={13} color={colors.ink} strokeWidth={2.2} />
                <Text style={styles.weightStepLabel}>0.1</Text>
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
              <Text style={[styles.weightSaveBtnText, weightSaved && styles.weightSaveBtnTextDone]}>
                {savingWeight ? 'Saving…' : weightSaved ? 'Saved' : 'Save'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.tdeeFooter}>
            {adaptiveTdee.estimatedTdeeKcal === null ? (
              <View style={styles.tdeeCalibratingBlock}>
                <View style={styles.tdeeCalibratingTop}>
                  <Text style={styles.tdeeCalibratingText}>
                    Learning your body · {Math.min(5, adaptiveTdee.daysLogged)} of 5 weigh-ins
                  </Text>
                  <Text style={styles.tdeeCalibratingPct}>
                    {Math.round(weightProgressRatio * 100)}%
                  </Text>
                </View>
                <View style={styles.tdeeProgressTrack}>
                  <View
                    style={[
                      styles.tdeeProgressFill,
                      { width: `${Math.max(4, Math.round(weightProgressRatio * 100))}%` },
                    ]}
                  />
                </View>
                {adaptiveTdee.daysLogged >= 5 && adaptiveTdee.summaryText ? (
                  <Text style={styles.tdeeHintText} numberOfLines={2}>
                    {adaptiveTdee.summaryText}
                  </Text>
                ) : null}
              </View>
            ) : (
              <View style={styles.tdeeLiveRow}>
                <View style={styles.tdeeLiveInfo}>
                  <Text style={styles.tdeeLiveLabel}>
                    Your body&apos;s daily burn{' '}
                    <Text style={styles.tdeeLiveValue}>
                      {adaptiveTdee.estimatedTdeeKcal.toLocaleString('en-SG')} kcal
                    </Text>
                  </Text>
                  <Text style={styles.tdeeLiveMeta} numberOfLines={1}>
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
                          : 'Apply Goal'}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        </View>

        {/* Redesigned Daily Habits Vertical Card List */}
        {habitRows.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Daily Habits</Text>
              <View style={[styles.habitsCountBadge, allHabitsDone && styles.habitsCountBadgeDone]}>
                {allHabitsDone ? (
                  <CheckIcon size={11} color={colors.protein} strokeWidth={2.6} />
                ) : null}
                <Text style={[styles.habitsCountText, allHabitsDone && styles.habitsCountTextDone]}>
                  {completedHabitsCount} of {habitRows.length} done
                </Text>
              </View>
            </View>

            {allHabitsDone && (
              <View style={styles.habitsCelebrationRow}>
                <KakiMascot
                  streakDays={streakDays}
                  style={mascotStyle}
                  upgrade={mascotUpgrade}
                  mood="cheering"
                  size={28}
                />
                <Text style={styles.habitsCelebrationText}>
                  All daily habits done! Kaki is super proud of you today.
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
                        style={[styles.habitCardTitle, row.done && styles.habitCardTitleDone]}
                        numberOfLines={1}
                      >
                        {row.title}
                      </Text>
                      <Text style={styles.habitCardSub} numberOfLines={2}>
                        {row.subtitle}
                      </Text>
                    </View>

                    {isAuto ? (
                      <View style={[styles.autoPill, row.done && styles.autoPillDone]}>
                        <Text style={[styles.autoPillText, row.done && styles.autoPillTextDone]}>
                          {row.done ? 'Synced · Done' : 'Synced'}
                        </Text>
                      </View>
                    ) : isStepper ? (
                      <View style={styles.habitStepperGroup}>
                        <Pressable
                          onPress={() => void handleHabitStep(row, -1)}
                          disabled={row.current <= 0}
                          accessibilityRole="button"
                          accessibilityLabel={`Decrease ${row.title}`}
                          hitSlop={6}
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
                          hitSlop={6}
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
                            <Text style={styles.habitToggleTextDone}>Done</Text>
                          </>
                        ) : (
                          <Text style={styles.habitToggleText}>Mark Done</Text>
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

        {/* 1-Tap Quick Re-Log Rail */}
        {frequentMeals.length > 0 && (
          <View style={styles.relogSection}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Quick Re-Log</Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.relogRail}
            >
              {frequentMeals.map((suggestion) => {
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
                    accessibilityLabel={`Re-log ${suggestion.title}, ${Math.round(suggestion.totalCalories)} kcal`}
                  >
                    <View style={styles.relogPillTextWrap}>
                      <Text style={styles.relogPillTitle} numberOfLines={1}>
                        {suggestion.title}
                      </Text>
                      <Text style={styles.relogPillKcal}>
                        {Math.round(suggestion.totalCalories)} kcal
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

        {/* Today's Meals Section */}
        <View style={styles.sectionBlock}>
          {expenseTrackingEnabled && (
            <View style={styles.spendStrip} accessibilityLabel={`Food spend today S$${todaySpendSgd.toFixed(2)}, this month S$${monthSpendSgd.toFixed(2)}`}>
              <Text style={styles.spendLabel}>
                Today · <Text style={styles.spendAmount}>S${todaySpendSgd.toFixed(2)}</Text>
              </Text>
              <View style={styles.spendDivider} />
              <Text style={styles.spendLabel}>
                This Month · <Text style={styles.spendAmount}>S${monthSpendSgd.toFixed(2)}</Text>
              </Text>
            </View>
          )}

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {isToday ? "Today's Meals" : `Meals · ${dateLabel}`}
            </Text>
            <Text style={styles.sectionMeta}>
              {todaySummary.mealCount} {todaySummary.mealCount === 1 ? 'meal' : 'meals'}
            </Text>
          </View>

          {todaySummary.meals.length === 0 ? (
            <View style={styles.emptyCard}>
              <KakiMascot
                streakDays={streakDays}
                style={mascotStyle}
                upgrade={mascotUpgrade}
                mood="hungry"
                size={76}
              />
              <Text style={styles.emptyTitle}>Ready for your first meal?</Text>
              <Text style={styles.emptySubtitle}>
                Snap a photo or type what you ate — Kaki will handle the math.
              </Text>
              <View style={styles.emptyActions}>
                <Pressable
                  onPress={() => {
                    playTap();
                    onOpenScan('snap');
                  }}
                  style={({ pressed }) => [
                    styles.logFirstPrimaryBtn,
                    pressed && styles.logFirstPrimaryBtnPressed,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Log your first meal"
                >
                  <CameraIcon size={16} color={colors.inkInverse} strokeWidth={2.1} />
                  <Text style={styles.logFirstPrimaryBtnText}>Log First Meal</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.mealsList}>
              {todaySummary.meals.map((meal) => (
                <MealCard
                  key={meal.id}
                  meal={meal}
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
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Kaki Evolution Showcase Modal */}
      <MascotEvolutionModal
        visible={evolutionOpen}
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
        onClose={() => {
          playTap();
          setEvolutionOpen(false);
        }}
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
              <Text style={styles.infoTitle}>How Smart Target Works</Text>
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
            <Text style={styles.infoBody}>
              We look at your 7-day average weight (ignoring daily water fluctuations) and adjust
              your daily calorie goal automatically so you never plateau.
            </Text>
            <View style={styles.infoBullets}>
              <View style={styles.infoBulletRow}>
                <View style={styles.infoBulletDot} />
                <Text style={styles.infoBulletText}>
                  <Text style={styles.infoBulletStrong}>Today&apos;s weight:</Text> Your latest scale reading.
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
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Pressable
                onPress={() => {
                  playTap();
                  setEditingMeal(null);
                }}
                style={styles.modalIconBtn}
                accessibilityLabel="Close meal details"
              >
                <XIcon size={20} color={colors.ink} />
              </Pressable>
              <Text style={styles.modalTitle}>Edit Meal</Text>
              <Pressable
                onPress={() => handleConfirmDelete(editingMeal)}
                style={[styles.modalIconBtn, styles.deleteIconBtn]}
                accessibilityLabel="Delete meal"
              >
                <TrashIcon size={18} color={colors.danger} />
              </Pressable>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              showsVerticalScrollIndicator={false}
            >
              {editingMeal.photoUri && (
                <Image
                  source={{ uri: editingMeal.photoUri }}
                  style={styles.detailPhoto}
                  resizeMode="cover"
                />
              )}

              <Text style={styles.fieldLabel}>MEAL TITLE</Text>
              <TextInput
                value={editingMeal.title}
                onChangeText={(text) =>
                  setEditingMeal((prev) => (prev ? { ...prev, title: text } : null))
                }
                style={styles.titleInput}
                placeholder="Meal title"
                placeholderTextColor={colors.inkMuted}
              />

              <Text style={styles.fieldLabel}>MEAL TYPE</Text>
              <View style={styles.mealTypeRow}>
                {MEAL_TYPES.map((mt) => {
                  const active = editingMeal.mealType === mt;
                  const meta = mealTypeMeta[mt];
                  return (
                    <Pressable
                      key={mt}
                      onPress={() => {
                        playTap();
                        setEditingMeal((prev) => (prev ? { ...prev, mealType: mt } : null));
                      }}
                      style={[
                        styles.mealTypeChip,
                        active && {
                          backgroundColor: meta.bgColor,
                          borderColor: meta.accentColor,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.mealTypeChipText,
                          active && { color: meta.textColor, fontWeight: '700' },
                        ]}
                      >
                        {meta.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {expenseTrackingEnabled && (
                <>
                  <Text style={styles.fieldLabel}>COST (S$)</Text>
                  <View style={styles.costInputRow}>
                    <Text style={styles.costCurrencyPrefix}>S$</Text>
                    <TextInput
                      value={editingCostInput}
                      onChangeText={setEditingCostInput}
                      placeholder="0.00"
                      placeholderTextColor={colors.inkMuted}
                      keyboardType="decimal-pad"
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

              <View style={styles.detailTotals}>
                <View style={styles.detailTotalCell}>
                  <Text style={styles.detailTotalNum}>
                    {Math.round(editingMeal.totalCalories)}
                  </Text>
                  <Text style={styles.detailTotalUnit}>kcal</Text>
                </View>
                <View style={styles.detailDivider} />
                <View style={styles.detailTotalCell}>
                  <Text style={[styles.detailTotalNum, { color: colors.protein }]}>
                    {Math.round(editingMeal.totalProteinG)}g
                  </Text>
                  <Text style={styles.detailTotalUnit}>Protein</Text>
                </View>
                <View style={styles.detailDivider} />
                <View style={styles.detailTotalCell}>
                  <Text style={[styles.detailTotalNum, { color: colors.carbsDark }]}>
                    {Math.round(editingMeal.totalCarbsG)}g
                  </Text>
                  <Text style={styles.detailTotalUnit}>Carbs</Text>
                </View>
                <View style={styles.detailDivider} />
                <View style={styles.detailTotalCell}>
                  <Text style={[styles.detailTotalNum, { color: colors.fatDark }]}>
                    {Math.round(editingMeal.totalFatG)}g
                  </Text>
                  <Text style={styles.detailTotalUnit}>Fat</Text>
                </View>
              </View>

              <Text style={styles.fieldLabel}>ITEMS ({editingMeal.items.length})</Text>
              {editingMeal.items.map((item) => (
                <View key={item.id} style={styles.detailItemCard}>
                  <View style={styles.detailItemTop}>
                    <View style={styles.detailItemInfo}>
                      <Text style={styles.detailItemName}>{item.name}</Text>
                      <Text style={styles.detailItemMeta}>
                        {item.grams > 0 ? `${Math.round(item.grams)}g · ` : ''}
                        {item.portionLabel}
                      </Text>
                    </View>
                    <View style={styles.detailItemRight}>
                      <Text style={styles.detailItemKcal}>{Math.round(item.calories)} kcal</Text>
                      {editingMeal.items.length > 1 && (
                        <Pressable
                          onPress={() => {
                            playTap();
                            setEditingMeal((prev) => {
                              if (!prev) return null;
                              const nextItems = prev.items.filter((i) => i.id !== item.id);
                              return recomputeMealTotals({ ...prev, items: nextItems });
                            });
                          }}
                          hitSlop={8}
                        >
                          <TrashIcon size={15} color={colors.inkMuted} />
                        </Pressable>
                      )}
                    </View>
                  </View>

                  <View style={styles.detailItemBottom}>
                    <UncertaintyBadge
                      source={item.source}
                      sourceLabel={item.sourceLabel}
                      uncertaintyPct={item.uncertaintyPct}
                    />
                    <Text style={styles.detailItemMacros}>
                      Protein {Math.round(item.proteinG)}g · Carbs {Math.round(item.carbsG)}g · Fat {Math.round(item.fatG)}g
                    </Text>
                  </View>

                  <View style={styles.multiplierRow}>
                    {MULTIPLIERS.map((m) => {
                      const active = Math.abs(item.portionMultiplier - m) < 0.05;
                      return (
                        <Pressable
                          key={m}
                          onPress={() => {
                            playTap();
                            setEditingMeal((prev) => {
                              if (!prev) return null;
                              const nextItems = prev.items.map((i) =>
                                i.id === item.id ? rescaleItem(i, m) : i,
                              );
                              return recomputeMealTotals({ ...prev, items: nextItems });
                            });
                          }}
                          style={[styles.multPill, active && styles.multPillActive]}
                        >
                          <Text
                            style={[styles.multPillText, active && styles.multPillTextActive]}
                          >
                            {m}×
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            </ScrollView>

            <View style={styles.modalFooter}>
              <View style={styles.modalFooterRow}>
                <Pressable
                  onPress={() => void handleRepeatEditingMeal()}
                  disabled={repeatingMeal}
                  style={({ pressed }) => [
                    styles.repeatMealBtn,
                    pressed && styles.pressedSubtle,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Repeat this meal today"
                >
                  <RefreshIcon size={15} color={colors.primaryDark} strokeWidth={2.1} />
                  <Text style={styles.repeatMealBtnText}>
                    {repeatingMeal ? 'Adding…' : 'Repeat Today'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => void handleSaveEdit()}
                  style={({ pressed }) => [
                    styles.saveEditBtn,
                    styles.saveEditBtnFlex,
                    pressed && styles.logFirstPrimaryBtnPressed,
                  ]}
                >
                  <Text style={styles.saveEditBtnText}>Save Changes</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
      </Modal>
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
  rankPill: {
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
  rankPillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  rankPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  rankPillTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
    marginTop: -6,
  },
  dateChevron: {
    width: 30,
    height: 30,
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
    paddingVertical: 11,
    marginTop: -6,
    ...shadows.soft,
  },
  netCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  netPipe: {
    width: 1,
    height: 24,
    backgroundColor: colors.divider,
  },
  netLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: colors.inkMuted,
  },
  netValue: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
    ...tabularNums,
  },
  netUnit: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  quickRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: -4,
  },
  quickPill: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 11,
    paddingHorizontal: 4,
    ...shadows.soft,
  },
  quickPillAccent: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  quickPillPressed: {
    opacity: 0.75,
    transform: [{ scale: 0.97 }],
  },
  quickLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.ink,
    letterSpacing: -0.1,
  },
  quickLabelAccent: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  nudgeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    marginTop: -4,
  },
  nudgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  nudgeText: {
    flex: 1,
    fontSize: 12.5,
    color: colors.inkSecondary,
  },
  nudgeTitle: {
    fontWeight: '700',
    color: colors.primaryDark,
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
    alignItems: 'center',
    gap: spacing.sm,
  },
  weightStepper: {
    flex: 1,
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
    alignItems: 'baseline',
    gap: 3,
  },
  weightDraftValue: {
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
  sectionMeta: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
    ...tabularNums,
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

  /* Meals & Empty State */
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
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.25,
    marginTop: 2,
  },
  emptySubtitle: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: colors.inkSecondary,
    textAlign: 'center',
    marginBottom: spacing.xs,
    maxWidth: 270,
  },
  emptyActions: {
    width: '100%',
    marginTop: spacing.xs,
  },
  logFirstPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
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
  infoCard: {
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
  detailPhoto: {
    width: '100%',
    height: 200,
    borderRadius: radii.lg,
    backgroundColor: colors.surfaceSubtle,
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.inkMuted,
    marginTop: 2,
  },
  titleInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  mealTypeRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  mealTypeChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  mealTypeChipText: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.inkSecondary,
  },
  spendStrip: {
    flexDirection: 'row',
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
  detailTotals: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
  },
  detailTotalCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  detailTotalNum: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  detailTotalUnit: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  detailDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.divider,
  },
  detailItemCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  detailItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  detailItemInfo: {
    flex: 1,
    gap: 2,
  },
  detailItemName: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
  },
  detailItemMeta: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  detailItemRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  detailItemKcal: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  detailItemBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  detailItemMacros: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  multiplierRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  multPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 7,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
  },
  multPillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  multPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  multPillTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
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
  repeatMealBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  repeatMealBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryDark,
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
