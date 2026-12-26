import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ActivityDefinition } from '../data/activities';
import { useHoldCelebrations } from '../features/journey';
import { loadActiveRunDraft } from '../features/running/storage/activeRunStore';
import {
  buildQuickActivitySession,
  clampQuickMinutes,
  getLastQuickWorkout,
  getQuickLogDefaults,
  orderActivitiesByRecent,
} from '../services/dayLog';
import { playTap } from '../services/feedback';
import { loadTrainStore } from '../services/trainStore';
import { pageSheetTopInset } from '../theme/platform';
import {
  estimateWorkoutCalories,
  formatDuration,
  resolveWorkoutCalories,
  type WorkoutIntensity,
} from '../services/workoutEngine';
import {
  colors,
  radii,
  shadows,
  spacing,
  tabularNums,
} from '../theme/tokens';
import type { WorkoutSession } from '../types';
import {
  ChevronRightIcon,
  DumbbellIcon,
  RunnerIcon,
  MinusIcon,
  PlusIcon,
  RefreshIcon,
  XIcon,
} from './AppIcons';

const EFFORTS: ReadonlyArray<{ key: WorkoutIntensity; label: string }> = [
  { key: 'low', label: 'Easy' },
  { key: 'moderate', label: 'Moderate' },
  { key: 'high', label: 'Hard' },
];

export interface AddExerciseSheetProps {
  visible: boolean;
  dateKey: string;
  todayDateKey: string;
  dateLabel: string;
  weightKg: number;
  /** Their resting burn a day. */
  restingKcal?: number;
  /** Sports picked in their plan, offered first. */
  sports?: readonly string[];
  recentWorkouts: readonly WorkoutSession[];
  onClose: () => void;
  onStartRun: (options: { resume: boolean }) => void;
  onOpenGym: () => void;
  onOpenPastRun: () => void;
  onSaveWorkout: (session: WorkoutSession) => Promise<void>;
  onWorkoutLogged?: (session: WorkoutSession) => void;
}

export function AddExerciseSheet({
  visible,
  dateKey,
  todayDateKey,
  dateLabel,
  weightKg,
  restingKcal,
  sports,
  recentWorkouts,
  onClose,
  onStartRun,
  onOpenGym,
  onOpenPastRun,
  onSaveWorkout,
  onWorkoutLogged,
}: AddExerciseSheetProps) {
  const insets = useSafeAreaInsets();
  useHoldCelebrations(visible);

  const burner = useMemo(() => ({ weightKg: weightKg > 0 ? weightKg : 70, restingKcal }), [weightKg, restingKcal]);
  const isToday = dateKey === todayDateKey;

  const orderedActivities = useMemo(
    () => orderActivitiesByRecent(recentWorkouts, undefined, sports),
    [recentWorkouts, sports],
  );
  const lastQuick = useMemo(
    () => getLastQuickWorkout(recentWorkouts, burner),
    [recentWorkouts, burner],
  );

  const [activity, setActivity] = useState<ActivityDefinition>(orderedActivities[0]);
  const [minutes, setMinutes] = useState<number>(30);
  const [effort, setEffort] = useState<WorkoutIntensity>('moderate');
  const [customKcalText, setCustomKcalText] = useState('');
  const [editingKcal, setEditingKcal] = useState(false);
  const [saving, setSaving] = useState(false);

  const [gymDraft, setGymDraft] = useState<{ title: string; count: number } | null>(null);
  const [runDraft, setRunDraft] = useState<{ label: string; meta: string } | null>(null);

  // Defer navigation until the modal finishes dismissing so iOS can present the next sheet/recorder.
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const afterDismissRef = useRef<(() => void) | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushAfterDismiss = useCallback(() => {
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    const action = afterDismissRef.current;
    afterDismissRef.current = null;
    action?.();
  }, []);

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
    };
  }, []);

  const closeThen = useCallback(
    (action: () => void) => {
      afterDismissRef.current = action;
      onClose();
      if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
      // Android <Modal> never fires onDismiss, so flush promptly after closing.
      fallbackTimerRef.current = setTimeout(flushAfterDismiss, Platform.OS === 'android' ? 80 : 480);
    },
    [flushAfterDismiss, onClose],
  );

  useEffect(() => {
    if (!visible) return;
    const defaults = getQuickLogDefaults(recentWorkouts, burner, undefined, sports);
    setActivity(defaults.activity);
    setMinutes(defaults.durationMin);
    setEffort(defaults.effort);
    setCustomKcalText('');
    setEditingKcal(false);
    setSaving(false);

    let cancelled = false;
    void loadTrainStore()
      .then(({ draft }) => {
        if (cancelled) return;
        if (draft && draft.exercises.length > 0) {
          setGymDraft({
            title: draft.title.trim() || 'Gym workout',
            count: draft.exercises.length,
          });
        } else {
          setGymDraft(null);
        }
      })
      .catch(() => {
        if (!cancelled) setGymDraft(null);
      });

    void loadActiveRunDraft()
      .then((draft) => {
        if (cancelled) return;
        if (draft?.state) {
          setRunDraft({
            label: draft.state.routeName || 'Free run',
            meta: `${(draft.state.distanceM / 1000).toFixed(2)} km · ${formatDuration(draft.state.movingMs / 1000)}`,
          });
        } else {
          setRunDraft(null);
        }
      })
      .catch(() => {
        if (!cancelled) setRunDraft(null);
      });

    return () => {
      cancelled = true;
    };
  }, [recentWorkouts, burner, sports, visible]);

  const estimatedKcal = estimateWorkoutCalories('other', minutes, burner, effort, activity.met);
  const { caloriesBurned: quickKcal, isCustom: isCustomKcal } = resolveWorkoutCalories(
    estimatedKcal,
    customKcalText,
  );

  const saveQuick = async (input: {
    selectedActivity: ActivityDefinition;
    durationMin: number;
    selectedEffort: WorkoutIntensity;
    caloriesOverride?: number;
  }) => {
    if (saving) return;
    setSaving(true);
    try {
      const session = buildQuickActivitySession({
        activity: input.selectedActivity,
        durationMin: input.durationMin,
        effort: input.selectedEffort,
        dateKey,
        todayDateKey,
        burner,
        caloriesOverride: input.caloriesOverride,
      });
      await onSaveWorkout(session);
      onClose();
      onWorkoutLogged?.(session);
    } catch {
      Alert.alert('Could not save workout', 'Please try again in a moment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      onDismiss={flushAfterDismiss}
    >
      <View style={[styles.root, { paddingTop: pageSheetTopInset(insets.top) }]}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <View style={styles.headerCopy}>
            <Text maxFontSizeMultiplier={1.4} style={styles.title} accessibilityRole="header">
              Add exercise
            </Text>
            {!isToday ? (
              <Text maxFontSizeMultiplier={1.4} style={styles.dayBadge}>
                Logging to {dateLabel}
              </Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => {
              playTap();
              onClose();
            }}
            hitSlop={6}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Close add exercise"
          >
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>

        {/* iOS scrolls the calorie box into view by itself; Android needs the space made for it. */}
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'android' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={[styles.body, { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Main exercise options */}
          <View style={styles.optionsCard}>
            <Pressable
              onPress={() => {
                playTap();
                closeThen(() => onStartRun({ resume: Boolean(runDraft) }));
              }}
              style={({ pressed }) => [styles.optionRow, pressed && styles.optionPressed]}
              accessibilityRole="button"
              accessibilityLabel={
                runDraft
                  ? `Resume unfinished run, ${runDraft.label}, ${runDraft.meta}`
                  : 'Start a run'
              }
            >
              <View style={[styles.optionIcon, styles.runIcon]}>
                <RunnerIcon size={21} color={colors.primaryDark} />
              </View>
              <View style={styles.optionCopy}>
                <Text maxFontSizeMultiplier={1.5} style={styles.optionTitle}>
                  {runDraft ? 'Resume unfinished run' : 'Start a run'}
                </Text>
                <Text maxFontSizeMultiplier={1.4} style={styles.optionSub}>
                  {runDraft
                    ? `${runDraft.label} · ${runDraft.meta}`
                    : isToday
                      ? 'GPS map, pace and splits'
                      : 'Starts a live run for today'}
                </Text>
              </View>
              <ChevronRightIcon size={18} color={colors.inkMuted} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable
              onPress={() => {
                playTap();
                closeThen(onOpenGym);
              }}
              style={({ pressed }) => [styles.optionRow, pressed && styles.optionPressed]}
              accessibilityRole="button"
              accessibilityLabel={
                gymDraft
                  ? `Resume gym workout, ${gymDraft.title}`
                  : 'Gym workout'
              }
            >
              <View style={[styles.optionIcon, styles.gymIcon]}>
                <DumbbellIcon size={18} color={colors.ink} strokeWidth={2} />
              </View>
              <View style={styles.optionCopy}>
                <Text maxFontSizeMultiplier={1.5} style={styles.optionTitle}>
                  {gymDraft ? 'Resume gym workout' : 'Gym workout'}
                </Text>
                <Text maxFontSizeMultiplier={1.4} style={styles.optionSub}>
                  {gymDraft
                    ? `${gymDraft.title} · ${gymDraft.count} ${gymDraft.count === 1 ? 'exercise' : 'exercises'}`
                    : 'Sets, weights and rest timer'}
                </Text>
              </View>
              <ChevronRightIcon size={18} color={colors.inkMuted} />
            </Pressable>

            <View style={styles.divider} />

            <Pressable
              onPress={() => {
                playTap();
                closeThen(onOpenPastRun);
              }}
              style={({ pressed }) => [styles.optionRow, pressed && styles.optionPressed]}
              accessibilityRole="button"
              accessibilityLabel="Add a past run"
            >
              <View style={[styles.optionIcon, styles.pastRunIcon]}>
                <PlusIcon size={18} color={colors.fatDark} strokeWidth={2.4} />
              </View>
              <View style={styles.optionCopy}>
                <Text maxFontSizeMultiplier={1.5} style={styles.optionTitle}>
                  Add a past run
                </Text>
                <Text maxFontSizeMultiplier={1.4} style={styles.optionSub}>
                  Enter distance and time{!isToday ? ` for ${dateLabel}` : ''}
                </Text>
              </View>
              <ChevronRightIcon size={18} color={colors.inkMuted} />
            </Pressable>
          </View>

          {/* Inline quick log */}
          <View style={styles.quickSection}>
            <Text maxFontSizeMultiplier={1.4} style={styles.sectionTitle} accessibilityRole="header">
              Quick log
            </Text>

            {lastQuick ? (
              <Pressable
                disabled={saving}
                onPress={() => {
                  playTap();
                  void saveQuick({
                    selectedActivity: lastQuick.activity,
                    durationMin: lastQuick.durationMin,
                    selectedEffort: lastQuick.effort,
                  });
                }}
                style={({ pressed }) => [styles.repeatBtn, pressed && styles.optionPressed]}
                accessibilityRole="button"
                accessibilityLabel={`Same as last time: ${lastQuick.activity.name}, ${lastQuick.durationMin} minutes`}
              >
                <RefreshIcon size={15} color={colors.primaryDark} />
                <Text maxFontSizeMultiplier={1.4} style={styles.repeatText} numberOfLines={2}>
                  Same as last time: {lastQuick.activity.name} · {lastQuick.durationMin} min
                </Text>
              </Pressable>
            ) : null}

            <View style={styles.quickCard}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {orderedActivities.map((item) => {
                  const active = item.name === activity.name;
                  return (
                    <Pressable
                      key={item.name}
                      onPress={() => {
                        playTap();
                        if (item.name !== activity.name) {
                          setCustomKcalText('');
                          setEditingKcal(false);
                        }
                        setActivity(item);
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      style={[styles.chip, active && styles.chipActive]}
                    >
                      <Text maxFontSizeMultiplier={1.35} style={[styles.chipText, active && styles.chipTextActive]}>
                        {item.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <View style={styles.minutesRow}>
                <Text maxFontSizeMultiplier={1.4} style={styles.fieldLabel}>Minutes</Text>
                <View style={styles.stepper}>
                  <Pressable
                    onPress={() => {
                      playTap();
                      setMinutes((m) => clampQuickMinutes(m - 15));
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="15 minutes less"
                    style={({ pressed }) => [styles.stepPill, pressed && styles.pressedSubtle]}
                  >
                    <Text maxFontSizeMultiplier={1.2} style={styles.stepPillText}>−15</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      playTap();
                      setMinutes((m) => clampQuickMinutes(m - 5));
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="5 minutes less"
                    style={({ pressed }) => [styles.stepBtn, pressed && styles.pressedSubtle]}
                  >
                    <MinusIcon size={15} color={colors.ink} strokeWidth={2.2} />
                  </Pressable>
                  <Text maxFontSizeMultiplier={1.3} style={styles.minutesValue}>
                    {minutes}
                  </Text>
                  <Pressable
                    onPress={() => {
                      playTap();
                      setMinutes((m) => clampQuickMinutes(m + 5));
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="5 minutes more"
                    style={({ pressed }) => [styles.stepBtn, pressed && styles.pressedSubtle]}
                  >
                    <PlusIcon size={15} color={colors.ink} strokeWidth={2.2} />
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      playTap();
                      setMinutes((m) => clampQuickMinutes(m + 15));
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="15 minutes more"
                    style={({ pressed }) => [styles.stepPill, pressed && styles.pressedSubtle]}
                  >
                    <Text maxFontSizeMultiplier={1.2} style={styles.stepPillText}>+15</Text>
                  </Pressable>
                </View>
              </View>

              <View style={styles.effortBar} accessibilityRole="radiogroup">
                {EFFORTS.map((item) => {
                  const active = effort === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => {
                        playTap();
                        setEffort(item.key);
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: active }}
                      style={[styles.effortSeg, active && styles.effortSegActive]}
                    >
                      <Text maxFontSizeMultiplier={1.3} style={[styles.effortText, active && styles.effortTextActive]}>
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.kcalRow}>
                <View style={styles.kcalLabelCol}>
                  <Text maxFontSizeMultiplier={1.4} style={styles.fieldLabel}>
                    Calories
                  </Text>
                  <Text maxFontSizeMultiplier={1.3} style={styles.kcalHint}>
                    {isCustomKcal ? `Estimate: ${estimatedKcal} kcal` : 'Tap to enter your own'}
                  </Text>
                </View>
                <View style={styles.kcalControls}>
                  {editingKcal ? (
                    <View style={styles.kcalInputWrap}>
                      <TextInput
                        value={customKcalText}
                        onChangeText={(text) => setCustomKcalText(text.replace(/[^\d]/g, ''))}
                        onBlur={() => setEditingKcal(false)}
                        onSubmitEditing={() => setEditingKcal(false)}
                        autoFocus
                        onFocus={
                          Platform.OS === 'android'
                            ? () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 260)
                            : undefined
                        }
                        keyboardType="number-pad"
                        returnKeyType="done"
                        maxLength={4}
                        placeholder={String(estimatedKcal)}
                        placeholderTextColor={colors.inkMuted}
                        accessibilityLabel="Your exercise calories"
                        style={styles.kcalInput}
                      />
                      <Text maxFontSizeMultiplier={1.2} style={styles.kcalInputUnit}>kcal</Text>
                    </View>
                  ) : (
                    <Pressable
                      onPress={() => {
                        playTap();
                        setEditingKcal(true);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Calories, ${quickKcal} kilocalories. Tap to enter your own number.`}
                      style={({ pressed }) => [
                        styles.kcalValueBtn,
                        isCustomKcal && styles.kcalValueBtnCustom,
                        pressed && styles.pressedSubtle,
                      ]}
                    >
                      <Text
                        maxFontSizeMultiplier={1.3}
                        style={[styles.kcalValueText, isCustomKcal && styles.kcalValueTextCustom]}
                      >
                        {quickKcal} kcal
                      </Text>
                    </Pressable>
                  )}
                  {isCustomKcal ? (
                    <Pressable
                      onPress={() => {
                        playTap();
                        setCustomKcalText('');
                        setEditingKcal(false);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Use estimate"
                      hitSlop={6}
                      style={styles.resetEstimateBtn}
                    >
                      <Text maxFontSizeMultiplier={1.3} style={styles.resetEstimateText}>
                        Use estimate
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <Pressable
                disabled={saving}
                onPress={() => {
                  playTap();
                  void saveQuick({
                    selectedActivity: activity,
                    durationMin: minutes,
                    selectedEffort: effort,
                    caloriesOverride: isCustomKcal ? quickKcal : undefined,
                  });
                }}
                accessibilityRole="button"
                accessibilityLabel={`Log ${activity.name}, ${minutes} minutes, about ${quickKcal} kilocalories${!isToday ? ` to ${dateLabel}` : ''}`}
                style={({ pressed }) => [
                  styles.saveBtn,
                  saving && styles.saveBtnDisabled,
                  pressed && styles.saveBtnPressed,
                ]}
              >
                <Text maxFontSizeMultiplier={1.4} style={styles.saveBtnText}>
                  {saving ? 'Saving...' : isToday ? `Log ${activity.name}` : `Log to ${dateLabel}`}
                </Text>
                <View style={styles.kcalPill}>
                  <Text maxFontSizeMultiplier={1.2} style={styles.kcalPillText}>{quickKcal} kcal</Text>
                </View>
              </Pressable>
            </View>
          </View>
        </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
    marginTop: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  headerCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.ink,
  },
  dayBadge: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  optionsCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.soft,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 68,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  optionPressed: {
    backgroundColor: colors.surfaceWarm,
  },
  optionIcon: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  runIcon: {
    backgroundColor: colors.primarySoft,
  },
  gymIcon: {
    backgroundColor: colors.surfaceSubtle,
  },
  pastRunIcon: {
    backgroundColor: colors.fatSoft,
  },
  optionCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  optionTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: colors.ink,
  },
  optionSub: {
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.inkSecondary,
    ...tabularNums,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.divider,
    marginLeft: spacing.md + 42 + spacing.md,
  },
  quickSection: {
    gap: spacing.sm,
  },
  sectionTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    letterSpacing: -0.25,
    color: colors.ink,
    paddingHorizontal: 2,
  },
  repeatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 46,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.lg,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  repeatText: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  quickCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.md,
    ...shadows.soft,
  },
  chipRow: {
    gap: spacing.xs,
    paddingRight: spacing.xs,
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.ink,
    borderColor: colors.ink,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  chipTextActive: {
    color: colors.inkInverse,
  },
  minutesRow: {
    gap: spacing.xs,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  stepPill: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepPillText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  minutesValue: {
    minWidth: 44,
    textAlign: 'center',
    fontSize: 22,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  effortBar: {
    flexDirection: 'row',
    gap: spacing.xs,
    padding: 4,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
  },
  effortSeg: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  effortSegActive: {
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  effortText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  effortTextActive: {
    color: colors.ink,
    fontWeight: '700',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 52,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    ...shadows.button,
  },
  saveBtnDisabled: {
    opacity: 0.7,
  },
  saveBtnPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.99 }],
  },
  saveBtnText: {
    flexShrink: 1,
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  kcalPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  kcalPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  kcalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  kcalLabelCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  kcalHint: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkMuted,
    ...tabularNums,
  },
  kcalControls: {
    alignItems: 'flex-end',
    gap: 4,
  },
  kcalValueBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kcalValueBtnCustom: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primaryBorder,
  },
  kcalValueText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  kcalValueTextCustom: {
    color: colors.primaryDark,
  },
  kcalInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  kcalInput: {
    minWidth: 52,
    paddingVertical: 6,
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'right',
    ...tabularNums,
  },
  kcalInputUnit: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  resetEstimateBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  resetEstimateText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  pressedSubtle: {
    opacity: 0.7,
  },
});
