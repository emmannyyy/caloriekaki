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
import * as Haptics from 'expo-haptics';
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
  SparklesIcon,
  TargetIcon,
  TrashIcon,
  TypeIcon,
  UtensilsIcon,
  XIcon,
} from '../components/AppIcons';
import { MacroRings, MealCard, UncertaintyBadge } from '../components';
import { useApp, round1 } from '../context/AppContext';
import { addDaysToDateKey } from '../db/repository';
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

function shortHabitLabel(habit: Habit): string {
  const key = `${habit.id} ${habit.name}`.toLowerCase();
  if (key.includes('water') || key.includes('hydrate')) return 'Water';
  if (key.includes('protein')) return 'Protein';
  if (key.includes('kosong') || key.includes('sugar')) return 'Kosong';
  if (key.includes('meal') || key.includes('log')) return 'Meals';
  if (key.includes('workout') || key.includes('gym') || key.includes('move')) return 'Move';
  return habit.name.split(/\s+/)[0] || habit.name;
}

function renderHabitGlyph(habit: Habit, color: string) {
  const key = `${habit.id} ${habit.name} ${habit.icon}`.toLowerCase();
  if (key.includes('water') || key.includes('hydrate')) return <DropletIcon size={15} color={color} strokeWidth={2} />;
  if (key.includes('sugar') || key.includes('kosong') || key.includes('nosugar')) return <BanIcon size={15} color={color} strokeWidth={2} />;
  if (key.includes('meal') || key.includes('eat')) return <UtensilsIcon size={15} color={color} strokeWidth={2} />;
  if (key.includes('workout') || key.includes('gym') || key.includes('move')) return <DumbbellIcon size={15} color={color} strokeWidth={2} />;
  return <TargetIcon size={15} color={color} strokeWidth={2} />;
}

export function TodayScreen({ onOpenScan, onOpenCollage, onOpenTrain }: TodayScreenProps) {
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
    strictDay,
    biometrics,
    weightLogs,
    adaptiveTdee,
    logWeight,
    applyAdaptiveTarget,
    frequentMeals,
    quickRelogMeal,
    refreshData,
    loadSampleSgDay,
    toggleHabit,
    updateMeal,
    deleteMeal,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [editingMeal, setEditingMeal] = useState<MealLog | null>(null);
  const [weightDraft, setWeightDraft] = useState<number | null>(null);
  const [savingWeight, setSavingWeight] = useState(false);
  const [weightSaved, setWeightSaved] = useState(false);
  const [applyingTarget, setApplyingTarget] = useState(false);
  const [reloggingKey, setReloggingKey] = useState<string | null>(null);
  const [repeatingMeal, setRepeatingMeal] = useState(false);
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
  const totalTrainingXp = useMemo(
    () => Math.round(workoutsToday.reduce((sum, w) => sum + Math.max(0, w.xpEarned || 0), 0)),
    [workoutsToday],
  );

  const habitLogMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of habitLogs) {
      map.set(log.habitId, log.count);
    }
    return map;
  }, [habitLogs]);

  const quickHabits = useMemo(() => {
    const scoreHabit = (h: Habit) => {
      const k = `${h.id} ${h.name}`.toLowerCase();
      if (k.includes('water')) return 0;
      if (k.includes('protein')) return 1;
      if (k.includes('kosong') || k.includes('sugar')) return 2;
      if (k.includes('meal')) return 3;
      return 4;
    };
    return [...habits].sort((a, b) => scoreHabit(a) - scoreHabit(b)).slice(0, 4);
  }, [habits]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshData(selectedDateKey);
    } finally {
      setRefreshing(false);
    }
  };

  const handleLoadSample = async () => {
    setLoadingSample(true);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      await loadSampleSgDay(selectedDateKey);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } finally {
      setLoadingSample(false);
    }
  };

  const handleQuickHabitTap = async (habit: Habit) => {
    void Haptics.selectionAsync().catch(() => {});
    const current = habitLogMap.get(habit.id) ?? 0;
    const delta = habit.targetCount === 1 && current >= 1 ? -1 : 1;
    await toggleHabit(habit.id, delta);
  };

  const handleStepWeight = (delta: number) => {
    void Haptics.selectionAsync().catch(() => {});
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
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } finally {
      setApplyingTarget(false);
    }
  };

  const handleQuickRelog = async (suggestion: FrequentMealSuggestion) => {
    if (reloggingKey) return;
    setReloggingKey(suggestion.key);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      await quickRelogMeal(suggestion);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } finally {
      setReloggingKey(null);
    }
  };

  const handleRepeatEditingMeal = async () => {
    if (!editingMeal || repeatingMeal) return;
    setRepeatingMeal(true);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      await quickRelogMeal(editingMeal);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setEditingMeal(null);
    } finally {
      setRepeatingMeal(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingMeal) return;
    const finalized = recomputeMealTotals(editingMeal);
    await updateMeal(finalized);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setEditingMeal(null);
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
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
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

  const hasStrictStreak = strictDay.strictStreakDays > 0 || strictDay.isStrictComplete;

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
        {/* Minimal Brand Header + Strict Streak & Athlete Rank Pill */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <BrandBowlMark size={28} />
            <Text style={styles.brandTitle}>CalorieKaki</Text>
          </View>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              onOpenTrain?.();
            }}
            style={[styles.rankPill, hasStrictStreak && styles.rankPillActive]}
            accessibilityRole="button"
            accessibilityLabel={`Strict streak ${strictDay.strictStreakDays} days, rank ${strictDay.rankTitle}`}
          >
            <FlameIcon size={12} color={hasStrictStreak ? colors.primary : colors.inkMuted} />
            <Text style={[styles.rankPillText, hasStrictStreak && styles.rankPillTextActive]}>
              {strictDay.strictStreakDays}d · {strictDay.rankTitle}
            </Text>
          </Pressable>
        </View>

        {/* Compact Date Switcher */}
        <View style={styles.dateRow}>
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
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
                void Haptics.selectionAsync().catch(() => {});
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
              void Haptics.selectionAsync().catch(() => {});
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

        {/* Sleek Net Energy Strip */}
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

        {/* Compact 1-Row Quick Actions */}
        <View style={styles.quickRow}>
          {quickActions.map((action) => (
            <Pressable
              key={action.key}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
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
            onPress={() => onOpenScan('snap')}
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
            void Haptics.selectionAsync().catch(() => {});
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
                ? `${totalTrainingMin} min · ${caloriesBurned} kcal · +${totalTrainingXp} XP`
                : 'Log gym, run, HYROX, BFT, or IPPT'}
            </Text>
          </View>
          <ChevronRightIcon size={17} color={colors.inkMuted} />
        </Pressable>

        {/* Weight & Adaptive TDEE Card */}
        <View style={styles.weightCard}>
          <View style={styles.weightTopRow}>
            <View style={styles.weightTitleCol}>
              <Text style={styles.weightCardTitle}>Weight & Adaptive TDEE</Text>
              <Text style={styles.weightCardSub}>
                {adaptiveTdee.confidence === 'confident'
                  ? 'Confident 12d+ estimate'
                  : adaptiveTdee.confidence === 'emerging'
                    ? 'Early estimate · improves daily'
                    : '7-day EMA trend smoothing'}
              </Text>
            </View>
            <View style={styles.weightStatsRow}>
              <View style={styles.weightStatCell}>
                <Text style={styles.weightStatLabel}>SCALE</Text>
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
                <Text style={styles.weightStatLabel}>7D TREND</Text>
                <Text style={[styles.weightStatValue, adaptiveTdee.trendWeightKg !== null && { color: colors.primaryDark }]}>
                  {adaptiveTdee.trendWeightKg !== null
                    ? `${adaptiveTdee.trendWeightKg.toFixed(1)}`
                    : '—'}
                  {adaptiveTdee.trendWeightKg !== null ? (
                    <Text style={styles.weightStatUnit}> kg</Text>
                  ) : null}
                </Text>
              </View>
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
                    Calibrating Adaptive TDEE · {Math.min(5, adaptiveTdee.daysLogged)}/5 days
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
                    Adaptive TDEE{' '}
                    <Text style={styles.tdeeLiveValue}>
                      {adaptiveTdee.estimatedTdeeKcal.toLocaleString('en-SG')} kcal
                    </Text>
                  </Text>
                  <Text style={styles.tdeeLiveMeta} numberOfLines={1}>
                    {adaptiveTdee.weeklyWeightDeltaKg !== null
                      ? `${adaptiveTdee.weeklyWeightDeltaKg > 0 ? '+' : ''}${adaptiveTdee.weeklyWeightDeltaKg.toFixed(1)} kg/wk`
                      : 'Steady trend'}
                    {adaptiveTdee.suggestedDailyKcal !== null
                      ? ` · Target ${adaptiveTdee.suggestedDailyKcal.toLocaleString('en-SG')} kcal`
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
                        ? 'Adaptive target already applied'
                        : `Apply adaptive target ${adaptiveTdee.suggestedDailyKcal} kcal`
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
                          : 'Apply Target'}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        </View>

        {/* Compact Daily Habits Quick-Tap Strip */}
        {quickHabits.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Daily Habits</Text>
              <Text style={styles.sectionMeta}>
                {Math.round(strictDay.habitsRatio * 100)}%
              </Text>
            </View>
            <View style={styles.habitsStrip}>
              {quickHabits.map((habit) => {
                const count = habitLogMap.get(habit.id) ?? 0;
                const done = count >= Math.max(1, habit.targetCount);
                const glyphColor = done ? colors.protein : colors.inkSecondary;
                return (
                  <Pressable
                    key={habit.id}
                    onPress={() => void handleQuickHabitTap(habit)}
                    style={({ pressed }) => [
                      styles.habitChip,
                      done && styles.habitChipDone,
                      pressed && styles.quickPillPressed,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`${habit.name}, ${count} of ${habit.targetCount}`}
                  >
                    <View style={styles.habitTop}>
                      {done ? (
                        <CheckIcon size={14} color={colors.protein} strokeWidth={2.5} />
                      ) : (
                        renderHabitGlyph(habit, glyphColor)
                      )}
                      <Text style={[styles.habitCount, done && styles.habitCountDone]}>
                        {count}/{habit.targetCount}
                      </Text>
                    </View>
                    <Text
                      style={[styles.habitName, done && styles.habitNameDone]}
                      numberOfLines={1}
                    >
                      {shortHabitLabel(habit)}
                    </Text>
                  </Pressable>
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
              <Text style={styles.sectionMeta}>Last 14d</Text>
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
              <Text style={styles.emptyTitle}>Nothing logged yet</Text>
              <Text style={styles.emptySubtitle}>
                Snap a hawker plate, type your meal, or preview a full Singapore day in one tap.
              </Text>
              <View style={styles.emptyActions}>
                <Pressable
                  onPress={() => void handleLoadSample()}
                  disabled={loadingSample}
                  style={({ pressed }) => [
                    styles.sampleBtn,
                    pressed && styles.sampleBtnPressed,
                  ]}
                >
                  <SparklesIcon size={15} color={colors.inkInverse} />
                  <Text style={styles.sampleBtnText}>
                    {loadingSample ? 'Loading…' : 'Load Sample SG Day'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => onOpenScan('type')}
                  style={({ pressed }) => [
                    styles.logFirstBtn,
                    pressed && styles.pressedSubtle,
                  ]}
                >
                  <Text style={styles.logFirstBtnText}>Log First Meal</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <View style={styles.mealsList}>
              {todaySummary.meals.map((meal) => (
                <MealCard
                  key={meal.id}
                  meal={meal}
                  onPress={(m) => {
                    void Haptics.selectionAsync().catch(() => {});
                    setEditingMeal(JSON.parse(JSON.stringify(m)) as MealLog);
                  }}
                />
              ))}
            </View>
          )}
        </View>
      </ScrollView>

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
                onPress={() => setEditingMeal(null)}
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
                      onPress={() =>
                        setEditingMeal((prev) => (prev ? { ...prev, mealType: mt } : null))
                      }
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
                          onPress={() =>
                            setEditingMeal((prev) => {
                              if (!prev) return null;
                              const nextItems = prev.items.filter((i) => i.id !== item.id);
                              return recomputeMealTotals({ ...prev, items: nextItems });
                            })
                          }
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
                      P {Math.round(item.proteinG)} · C {Math.round(item.carbsG)} · F {Math.round(item.fatG)}
                    </Text>
                  </View>

                  <View style={styles.multiplierRow}>
                    {MULTIPLIERS.map((m) => {
                      const active = Math.abs(item.portionMultiplier - m) < 0.05;
                      return (
                        <Pressable
                          key={m}
                          onPress={() => {
                            void Haptics.selectionAsync().catch(() => {});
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
                    pressed && styles.sampleBtnPressed,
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
  rankPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: 11,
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
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  weightTitleCol: {
    flex: 1,
    gap: 1,
  },
  weightCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  weightCardSub: {
    fontSize: 11.5,
    color: colors.inkMuted,
  },
  weightStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  weightStatCell: {
    alignItems: 'flex-end',
    gap: 1,
  },
  weightStatDivider: {
    width: 1,
    height: 22,
    backgroundColor: colors.divider,
  },
  weightStatLabel: {
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.inkMuted,
  },
  weightStatValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  weightStatUnit: {
    fontSize: 10.5,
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
  habitsStrip: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  habitChip: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 9,
    gap: 6,
    ...shadows.soft,
  },
  habitChipDone: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  habitTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  habitCount: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkMuted,
    ...tabularNums,
  },
  habitCountDone: {
    color: colors.protein,
  },
  habitName: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.ink,
    letterSpacing: -0.1,
  },
  habitNameDone: {
    color: colors.protein,
    fontWeight: '700',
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
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  emptySubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.inkSecondary,
    textAlign: 'center',
    marginBottom: spacing.xs,
    maxWidth: 280,
  },
  emptyActions: {
    width: '100%',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  sampleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 13,
    ...shadows.button,
  },
  sampleBtnPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.985 }],
  },
  sampleBtnText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  logFirstBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  logFirstBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  pressedSubtle: {
    opacity: 0.68,
  },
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
