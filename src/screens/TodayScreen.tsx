import React, { useMemo, useState } from 'react';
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
  BarcodeIcon,
  BrandBowlMark,
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DatabaseIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  TypeIcon,
  XIcon,
} from '../components/AppIcons';
import { MacroRings, MealCard, StreakNudgeCard, UncertaintyBadge } from '../components';
import { useApp, round1 } from '../context/AppContext';
import { addDaysToDateKey } from '../db/repository';
import { getCurrentMealNudge } from '../services/notifications';
import {
  colors,
  mealTypeMeta,
  radii,
  shadows,
  spacing,
  tabularNums,
} from '../theme/tokens';
import type { MealItem, MealLog, MealType } from '../types';

export type ScanInitialMode = 'snap' | 'type' | 'barcode' | 'search';

export interface TodayScreenProps {
  onOpenScan: (mode: ScanInitialMode) => void;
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

export function TodayScreen({ onOpenScan }: TodayScreenProps) {
  const {
    todayDateKey,
    selectedDateKey,
    shiftSelectedDate,
    setSelectedDateKey,
    todaySummary,
    goals,
    streakDays,
    foodStats,
    refreshData,
    loadSampleSgDay,
    updateMeal,
    deleteMeal,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [editingMeal, setEditingMeal] = useState<MealLog | null>(null);

  const isToday = selectedDateKey === todayDateKey;
  const dateLabel = formatFriendlyDate(selectedDateKey, todayDateKey);
  const nudge = useMemo(
    () => (isToday ? getCurrentMealNudge(new Date(), todaySummary.meals) : null),
    [isToday, todaySummary.meals],
  );

  const caloriesRemaining = goals.caloriesKcal - todaySummary.totalCalories;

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
    key: ScanInitialMode;
    label: string;
    bg: string;
    border: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'snap',
      label: 'Snap Photo',
      bg: colors.primarySoft,
      border: colors.primaryBorder,
      icon: <CameraIcon size={18} color={colors.primaryDark} />,
    },
    {
      key: 'type',
      label: 'Type Meal',
      bg: colors.carbsSoft,
      border: colors.carbsBorder,
      icon: <TypeIcon size={18} color={colors.carbsDark} />,
    },
    {
      key: 'barcode',
      label: 'Barcode',
      bg: colors.fatSoft,
      border: colors.fatBorder,
      icon: <BarcodeIcon size={18} color={colors.fatDark} />,
    },
    {
      key: 'search',
      label: 'SG Search',
      bg: colors.proteinSoft,
      border: colors.proteinBorder,
      icon: <SearchIcon size={18} color={colors.protein} />,
    },
  ];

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
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <BrandBowlMark size={30} />
            <Text style={styles.brandTitle}>CalorieKaki</Text>
          </View>

          <View style={styles.dbPill}>
            <DatabaseIcon size={12} color={colors.protein} />
            <Text style={styles.dbPillText}>
              {foodStats.totalItems.toLocaleString('en-SG')} SG foods
            </Text>
          </View>
        </View>

        {/* SGT Date Switcher */}
        <View style={styles.dateBar}>
          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              shiftSelectedDate(-1);
            }}
            accessibilityRole="button"
            accessibilityLabel="Previous day"
            style={({ pressed }) => [styles.dateArrow, pressed && styles.pressedSubtle]}
          >
            <ChevronLeftIcon size={18} color={colors.ink} />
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
              {selectedDateKey} · SGT{!isToday ? ' (tap for today)' : ''}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              shiftSelectedDate(1);
            }}
            accessibilityRole="button"
            accessibilityLabel="Next day"
            style={({ pressed }) => [styles.dateArrow, pressed && styles.pressedSubtle]}
          >
            <ChevronRightIcon size={18} color={colors.ink} />
          </Pressable>
        </View>

        {/* Hero Macro Rings */}
        <MacroRings
          caloriesEaten={todaySummary.totalCalories}
          caloriesGoal={goals.caloriesKcal}
          proteinG={todaySummary.totalProteinG}
          proteinGoalG={goals.proteinG}
          carbsG={todaySummary.totalCarbsG}
          carbsGoalG={goals.carbsG}
          fatG={todaySummary.totalFatG}
          fatGoalG={goals.fatG}
        />

        {/* Streak & Contextual SGT Nudge */}
        <StreakNudgeCard
          streakDays={streakDays}
          caloriesRemaining={caloriesRemaining}
          caloriesGoal={goals.caloriesKcal}
          mealsLoggedToday={todaySummary.mealCount}
          nudgeTitle={nudge?.title}
          nudgeMessage={nudge?.message}
          onSnap={() => onOpenScan('snap')}
          onQuickText={() => onOpenScan('type')}
        />

        {/* Quick-Add 4-up Bar */}
        <View style={styles.quickGrid}>
          {quickActions.map((action) => (
            <Pressable
              key={action.key}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onOpenScan(action.key);
              }}
              accessibilityRole="button"
              accessibilityLabel={action.label}
              style={({ pressed }) => [styles.quickBtn, pressed && styles.quickBtnPressed]}
            >
              <View
                style={[
                  styles.quickIconCircle,
                  { backgroundColor: action.bg, borderColor: action.border },
                ]}
              >
                {action.icon}
              </View>
              <Text style={styles.quickLabel} numberOfLines={1}>
                {action.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Logged Meals Section */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>
            {isToday ? "Today's Meals" : `Meals · ${dateLabel}`}
          </Text>
          <View style={styles.countBadge}>
            <Text style={styles.countBadgeText}>
              {todaySummary.mealCount} {todaySummary.mealCount === 1 ? 'meal' : 'meals'}
            </Text>
          </View>
        </View>

        {todaySummary.meals.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <BrandBowlMark size={44} bgColor={colors.primarySoft} />
            </View>
            <Text style={styles.emptyTitle}>No meals logged yet</Text>
            <Text style={styles.emptySubtitle}>
              Snap a hawker plate, type in Singlish, scan a barcode, or load a sample Singapore day to preview rings & collage.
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
                <SparklesIcon size={16} color={colors.inkInverse} />
                <Text style={styles.sampleBtnText}>
                  {loadingSample ? 'Loading…' : 'Try Sample SG Day'}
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

              {/* Totals strip */}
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
              <Pressable
                onPress={() => void handleSaveEdit()}
                style={({ pressed }) => [
                  styles.saveEditBtn,
                  pressed && styles.sampleBtnPressed,
                ]}
              >
                <Text style={styles.saveEditBtnText}>Save Changes</Text>
              </Pressable>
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
    gap: spacing.md,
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
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.5,
    color: colors.ink,
  },
  dbPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.proteinSoft,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  dbPillText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.protein,
    ...tabularNums,
  },
  dateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 6,
    paddingVertical: 6,
    ...shadows.soft,
  },
  dateArrow: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
  },
  dateCenter: {
    alignItems: 'center',
    flex: 1,
  },
  dateLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  dateSub: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  pressedSubtle: {
    opacity: 0.72,
  },
  quickGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  quickBtn: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 11,
    paddingHorizontal: 4,
    gap: 6,
    ...shadows.soft,
  },
  quickBtnPressed: {
    backgroundColor: colors.surfacePressed,
    transform: [{ scale: 0.97 }],
  },
  quickIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.ink,
    letterSpacing: -0.1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
  },
  countBadge: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  countBadgeText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  mealsList: {
    gap: spacing.sm,
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
    ...shadows.card,
  },
  emptyIconWrap: {
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 17,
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
    gap: 8,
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
    fontSize: 15,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  logFirstBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingVertical: 11,
  },
  logFirstBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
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
  saveEditBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: 'center',
    ...shadows.button,
  },
  saveEditBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
});
