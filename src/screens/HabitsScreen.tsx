import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  BanIcon,
  CheckIcon,
  DropletIcon,
  DumbbellIcon,
  FlameIcon,
  MinusIcon,
  PlusIcon,
  SparklesIcon,
  TargetIcon,
  UtensilsIcon,
  XIcon,
} from '../components/AppIcons';
import { useApp } from '../context/AppContext';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type { Habit } from '../types';
import { formatFriendlyDate } from './TodayScreen';

const COLOR_SWATCHES = ['#3B82F6', '#E85D2A', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899'];
const ICON_CHOICES = [
  { key: 'water', label: 'Water' },
  { key: 'target', label: 'Goal' },
  { key: 'nosugar', label: 'Limit' },
  { key: 'meals', label: 'Meals' },
  { key: 'workout', label: 'Move' },
];

function renderHabitIcon(habit: Habit, color: string) {
  const key = `${habit.id} ${habit.name} ${habit.icon}`.toLowerCase();
  if (key.includes('water') || key.includes('hydrate') || key.includes('drink')) {
    return <DropletIcon size={19} color={color} />;
  }
  if (key.includes('sugar') || key.includes('kosong') || key.includes('nosugar') || key.includes('limit')) {
    return <BanIcon size={19} color={color} />;
  }
  if (key.includes('meal') || key.includes('eat') || key.includes('food')) {
    return <UtensilsIcon size={19} color={color} />;
  }
  if (key.includes('workout') || key.includes('gym') || key.includes('run') || key.includes('move') || key.includes('walk')) {
    return <DumbbellIcon size={19} color={color} />;
  }
  return <TargetIcon size={19} color={color} />;
}

export function HabitsScreen() {
  const {
    todayDateKey,
    selectedDateKey,
    habits,
    habitLogs,
    habitStreaks,
    toggleHabit,
    addHabit,
  } = useApp();

  const [showNewModal, setShowNewModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTarget, setNewTarget] = useState('1');
  const [newUnit, setNewUnit] = useState('day');
  const [newColor, setNewColor] = useState(COLOR_SWATCHES[0]);
  const [newIcon, setNewIcon] = useState(ICON_CHOICES[1].key);
  const [error, setError] = useState('');

  const logMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of habitLogs) {
      map.set(log.habitId, log.count);
    }
    return map;
  }, [habitLogs]);

  const completedCount = useMemo(
    () => habits.filter((h) => (logMap.get(h.id) ?? 0) >= h.targetCount).length,
    [habits, logMap],
  );
  const completionPct =
    habits.length > 0 ? Math.round((completedCount / habits.length) * 100) : 0;

  const handleStep = (habit: Habit, delta: number) => {
    void Haptics.impactAsync(
      delta > 0 ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Soft,
    ).catch(() => {});
    void toggleHabit(habit.id, delta);
  };

  const handleCreateHabit = async () => {
    if (!newName.trim()) {
      setError('Give your habit a short name.');
      return;
    }
    const parsedTarget = Math.max(1, Number.parseInt(newTarget, 10) || 1);
    await addHabit({
      name: newName.trim(),
      icon: newIcon,
      targetCount: parsedTarget,
      unit: newUnit.trim() || 'times',
      color: newColor,
    });
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setNewName('');
    setNewTarget('1');
    setNewUnit('day');
    setError('');
    setShowNewModal(false);
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Daily Habits</Text>
            <Text style={styles.subtitle}>
              {formatFriendlyDate(selectedDateKey, todayDateKey)} · {selectedDateKey}
            </Text>
          </View>
          <Pressable
            onPress={() => setShowNewModal(true)}
            style={({ pressed }) => [styles.addBtn, pressed && { opacity: 0.85 }]}
          >
            <PlusIcon size={16} color={colors.inkInverse} />
            <Text style={styles.addBtnText}>New</Text>
          </Pressable>
        </View>

        {/* Overall progress card */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryTop}>
            <View>
              <Text style={styles.summaryOverline}>TODAY&apos;S PROGRESS</Text>
              <Text style={styles.summaryHeadline}>
                {completedCount} of {habits.length} habits complete
              </Text>
            </View>
            <Text style={styles.summaryPct}>{completionPct}%</Text>
          </View>
          <View style={styles.summaryTrack}>
            <View
              style={[
                styles.summaryFill,
                {
                  width: `${completionPct}%`,
                  backgroundColor: completionPct === 100 ? colors.protein : colors.primary,
                },
              ]}
            />
          </View>
        </View>

        {/* Habit Cards */}
        <View style={styles.habitList}>
          {habits.map((habit) => {
            const count = logMap.get(habit.id) ?? 0;
            const done = count >= habit.targetCount;
            const pct = Math.min(100, Math.round((count / Math.max(1, habit.targetCount)) * 100));
            const streak = habitStreaks[habit.id] ?? 0;
            const accent = habit.color || colors.primary;

            return (
              <View
                key={habit.id}
                style={[styles.habitCard, done && { borderColor: colors.proteinBorder }]}
              >
                <View style={styles.habitTop}>
                  <Pressable
                    onPress={() =>
                      handleStep(habit, done && habit.targetCount === 1 ? -1 : 1)
                    }
                    style={[
                      styles.habitIconWrap,
                      { backgroundColor: `${accent}18` },
                    ]}
                  >
                    {done && habit.targetCount === 1 ? (
                      <CheckIcon size={19} color={colors.protein} />
                    ) : (
                      renderHabitIcon(habit, accent)
                    )}
                  </Pressable>

                  <View style={styles.habitMeta}>
                    <Text style={styles.habitName}>{habit.name}</Text>
                    <View style={styles.habitSubRow}>
                      <Text style={styles.habitProgressText}>
                        {count} / {habit.targetCount} {habit.unit}
                      </Text>
                      {streak > 0 && (
                        <View style={styles.streakPill}>
                          <FlameIcon size={11} color={colors.primary} />
                          <Text style={styles.streakText}>{streak}d</Text>
                        </View>
                      )}
                    </View>
                  </View>

                  <View style={styles.stepper}>
                    {habit.targetCount > 1 && count > 0 && (
                      <Pressable
                        onPress={() => handleStep(habit, -1)}
                        style={styles.stepBtn}
                        accessibilityLabel={`Decrease ${habit.name}`}
                      >
                        <MinusIcon size={15} color={colors.inkSecondary} />
                      </Pressable>
                    )}
                    <Pressable
                      onPress={() =>
                        handleStep(habit, done && habit.targetCount === 1 ? -1 : 1)
                      }
                      style={[
                        styles.stepBtn,
                        styles.stepBtnPlus,
                        { backgroundColor: done ? colors.protein : accent },
                      ]}
                      accessibilityLabel={`Increment ${habit.name}`}
                    >
                      {done && habit.targetCount === 1 ? (
                        <CheckIcon size={15} color="#FFFFFF" />
                      ) : (
                        <PlusIcon size={15} color="#FFFFFF" />
                      )}
                    </Pressable>
                  </View>
                </View>

                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${pct}%`,
                        backgroundColor: done ? colors.protein : accent,
                      },
                    ]}
                  />
                </View>
              </View>
            );
          })}
        </View>

        {/* Workouts v1.1 Preview Card */}
        <View style={styles.workoutCard}>
          <View style={styles.workoutHeader}>
            <View style={styles.workoutIconBox}>
              <DumbbellIcon size={20} color={colors.ink} />
            </View>
            <View style={styles.workoutTitleWrap}>
              <Text style={styles.workoutTitle}>Workouts</Text>
              <View style={styles.comingBadge}>
                <SparklesIcon size={11} color={colors.primaryDark} />
                <Text style={styles.comingBadgeText}>Coming in v1.1</Text>
              </View>
            </View>
          </View>
          <Text style={styles.workoutDesc}>
            Snap gym machines, barbells, or run summaries to auto-log sets, duration, and active calories. Your local SQLite `workouts` table is already provisioned and included in JSON backups.
          </Text>
        </View>
      </ScrollView>

      {/* New Habit Modal */}
      <Modal
        visible={showNewModal}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setShowNewModal(false)}
      >
        <View style={styles.modal}>
          <View style={styles.modalHeader}>
            <Pressable
              onPress={() => setShowNewModal(false)}
              style={styles.modalClose}
            >
              <XIcon size={20} color={colors.ink} />
            </Pressable>
            <Text style={styles.modalTitle}>New Habit</Text>
            <View style={{ width: 36 }} />
          </View>

          <ScrollView contentContainerStyle={styles.modalBody}>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <Text style={styles.fieldLabel}>HABIT NAME</Text>
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="e.g. 10,000 Steps, Creatine, Stretch"
              placeholderTextColor={colors.inkMuted}
              style={styles.input}
            />

            <View style={styles.twoCol}>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.fieldLabel}>DAILY TARGET</Text>
                <TextInput
                  value={newTarget}
                  onChangeText={setNewTarget}
                  keyboardType="number-pad"
                  placeholder="1"
                  placeholderTextColor={colors.inkMuted}
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={styles.fieldLabel}>UNIT</Text>
                <TextInput
                  value={newUnit}
                  onChangeText={setNewUnit}
                  placeholder="cups / min / day"
                  placeholderTextColor={colors.inkMuted}
                  style={styles.input}
                />
              </View>
            </View>

            <Text style={styles.fieldLabel}>ICON</Text>
            <View style={styles.chipRow}>
              {ICON_CHOICES.map((ic) => {
                const active = newIcon === ic.key;
                return (
                  <Pressable
                    key={ic.key}
                    onPress={() => setNewIcon(ic.key)}
                    style={[styles.iconChoice, active && { borderColor: newColor, backgroundColor: `${newColor}16` }]}
                  >
                    {renderHabitIcon(
                      {
                        id: ic.key,
                        name: ic.label,
                        icon: ic.key,
                        targetCount: 1,
                        unit: '',
                        color: newColor,
                        sortOrder: 0,
                        archived: false,
                      },
                      active ? newColor : colors.inkSecondary,
                    )}
                    <Text style={[styles.iconChoiceText, active && { color: colors.ink, fontWeight: '700' }]}>
                      {ic.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>COLOR</Text>
            <View style={styles.swatchRow}>
              {COLOR_SWATCHES.map((swatch) => {
                const active = newColor === swatch;
                return (
                  <Pressable
                    key={swatch}
                    onPress={() => setNewColor(swatch)}
                    style={[
                      styles.swatch,
                      { backgroundColor: swatch },
                      active && styles.swatchActive,
                    ]}
                  >
                    {active && <CheckIcon size={16} color="#FFFFFF" />}
                  </Pressable>
                );
              })}
            </View>

            <Pressable
              onPress={() => void handleCreateHabit()}
              style={({ pressed }) => [styles.createBtn, pressed && { opacity: 0.88 }]}
            >
              <Text style={styles.createBtnText}>Create Habit</Text>
            </Pressable>
          </ScrollView>
        </View>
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
  title: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.6,
    color: colors.ink,
  },
  subtitle: {
    fontSize: 13.5,
    color: colors.inkSecondary,
    ...tabularNums,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    paddingHorizontal: 14,
    paddingVertical: 9,
    ...shadows.button,
  },
  addBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.card,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryOverline: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.inkMuted,
  },
  summaryHeadline: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
    marginTop: 2,
  },
  summaryPct: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.primary,
    ...tabularNums,
  },
  summaryTrack: {
    height: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  summaryFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  habitList: {
    gap: spacing.sm,
  },
  habitCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.md,
    ...shadows.soft,
  },
  habitTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  habitIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  habitMeta: {
    flex: 1,
    gap: 3,
  },
  habitName: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.2,
  },
  habitSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  habitProgressText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  streakText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnPlus: {
    ...shadows.soft,
  },
  track: {
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  workoutCard: {
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: '#EDE0CF',
    padding: spacing.lg,
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  workoutHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  workoutIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workoutTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  workoutTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  comingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  comingBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  workoutDesc: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  modal: {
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
  modalClose: {
    width: 36,
    height: 36,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
  },
  modalBody: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.danger,
  },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.75,
    color: colors.inkMuted,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.ink,
  },
  twoCol: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconChoice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  iconChoiceText: {
    fontSize: 12.5,
    color: colors.inkSecondary,
    fontWeight: '500',
  },
  swatchRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  swatch: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchActive: {
    borderWidth: 3,
    borderColor: colors.ink,
  },
  createBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: 'center',
    ...shadows.button,
  },
  createBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
});
