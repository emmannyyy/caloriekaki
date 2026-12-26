import React, { useCallback, useEffect, useRef } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRightIcon, XIcon } from './AppIcons';
import { formatWeightKg, type EnergySummary } from '../services/energy';
import { playTap } from '../services/feedback';
import { connectHealthForStepsCopy } from '../services/platformCopy';
import { androidRipple, pageSheetTopInset } from '../theme/platform';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';
import type { MeasuredBurn } from '../features/body/burn';
import type { UserBiometrics } from '../types';

export interface EnergySheetProps {
  visible: boolean;
  isToday: boolean;
  dateLabel: string;
  summary: EnergySummary;
  biometrics: UserBiometrics | null;
  steps?: number | null;
  /** What their watch or band says. */
  measured?: MeasuredBurn | null;
  healthConnected?: boolean;
  healthAvailable?: boolean;
  onConnectHealth?: () => void;
  onClose: () => void;
  onOpenPlanEditor: () => void;
}

function fmt(kcal: number): string {
  return Math.round(kcal).toLocaleString('en-SG');
}

function pct(value: number, max: number): number {
  if (!(max > 0) || !(value > 0)) return 0;
  return Math.min(100, Math.max(0, (value / max) * 100));
}

export function EnergySheet({
  visible,
  isToday,
  dateLabel,
  summary,
  biometrics,
  steps = null,
  measured = null,
  healthConnected = false,
  healthAvailable = false,
  onConnectHealth,
  onClose,
  onOpenPlanEditor,
}: EnergySheetProps) {
  const insets = useSafeAreaInsets();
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
      // Android Modal never fires onDismiss, so flush promptly after closing.
      fallbackTimerRef.current = setTimeout(flushAfterDismiss, Platform.OS === 'android' ? 80 : 480);
    },
    [flushAfterDismiss, onClose],
  );

  const title = isToday ? 'Your energy today' : `Your energy · ${dateLabel}`;
  const current = summary.current;
  const eatenLabel = isToday ? 'Eaten so far' : 'Eaten';
  const max = summary.barMaxKcal;
  const showTargetTick = summary.effectiveTargetKcal > 0 && max > 0;
  const targetLeftPct = showTargetTick
    ? Math.min(99, Math.max(1, (summary.effectiveTargetKcal / max) * 100))
    : 0;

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
          <Text maxFontSizeMultiplier={1.4} style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          <Pressable
            onPress={() => {
              playTap();
              onClose();
            }}
            hitSlop={6}
            android_ripple={androidRipple()}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Close energy details"
          >
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.body,
            { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.lg },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {summary.hasPlan && current && summary.formulaBurnKcal !== null ? (
            <>
              {summary.lowTargetNote ? (
                <View style={styles.warningCard} accessible accessibilityRole="text">
                  <Text maxFontSizeMultiplier={1.5} style={styles.warningText}>
                    {summary.lowTargetNote}
                  </Text>
                </View>
              ) : null}

              <View style={styles.card}>
                <Text maxFontSizeMultiplier={1.4} style={styles.cardTitle} accessibilityRole="header">
                  Where your energy goes
                </Text>

                <View
                  style={styles.barsGroup}
                  accessible
                  accessibilityLabel={
                    `About what you burn: ${fmt(summary.formulaBurnKcal)} kilocalories. ` +
                    `Resting burn ${fmt(current.bmrKcal)}, daily movement ${fmt(current.dailyMovementKcal)}, ` +
                    `exercise logged ${fmt(summary.exerciseKcal)}${summary.exerciseCountedInTotal ? ' added on top' : ' not added on top'}. ` +
                    `${eatenLabel}: ${fmt(summary.eatenKcal)} kilocalories.`
                  }
                >
                  <View style={styles.barHeader}>
                    <Text maxFontSizeMultiplier={1.4} style={styles.barLabel}>
                      About what you burn
                    </Text>
                    <Text maxFontSizeMultiplier={1.4} style={styles.barValue}>
                      ~{fmt(summary.formulaBurnKcal)} kcal
                    </Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barSeg,
                        styles.segRest,
                        { width: `${pct(current.bmrKcal, max)}%` },
                      ]}
                    />
                    <View
                      style={[
                        styles.barSeg,
                        styles.segMove,
                        { width: `${pct(current.dailyMovementKcal, max)}%` },
                      ]}
                    />
                    {summary.exerciseCountedInTotal && summary.exerciseKcal > 0 ? (
                      <View
                        style={[
                          styles.barSeg,
                          styles.segExercise,
                          { width: `${pct(summary.exerciseKcal, max)}%` },
                        ]}
                      />
                    ) : null}
                  </View>

                  <View style={[styles.barHeader, styles.eatenBarHeader]}>
                    <Text maxFontSizeMultiplier={1.4} style={styles.barLabel}>
                      {eatenLabel}
                    </Text>
                    <Text maxFontSizeMultiplier={1.4} style={styles.barValue}>
                      {fmt(summary.eatenKcal)} kcal
                    </Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barSeg,
                        styles.segEaten,
                        { width: `${pct(summary.eatenKcal, max)}%` },
                      ]}
                    />
                    {showTargetTick ? (
                      <View style={[styles.targetTick, { left: `${targetLeftPct}%` }]} />
                    ) : null}
                  </View>
                  {showTargetTick ? (
                    <Text maxFontSizeMultiplier={1.4} style={styles.tickCaption}>
                      Line marks your daily target ({fmt(summary.effectiveTargetKcal)} kcal
                      {summary.exerciseCountedInTotal && summary.exerciseKcal > 0
                        ? ' with exercise'
                        : ''}
                      )
                    </Text>
                  ) : null}
                </View>

                <View style={styles.sumList}>
                  <View style={styles.sumRow}>
                    <View style={styles.sumLeft}>
                      <View style={[styles.dot, styles.segRest]} />
                      <Text maxFontSizeMultiplier={1.5} style={styles.sumLabel}>
                        Resting burn (full day)
                      </Text>
                    </View>
                    <Text maxFontSizeMultiplier={1.5} style={styles.sumValue}>
                      ~{fmt(current.bmrKcal)} kcal
                    </Text>
                  </View>

                  <View style={styles.sumRow}>
                    <View style={styles.sumLeft}>
                      <View style={[styles.dot, styles.segMove]} />
                      <Text maxFontSizeMultiplier={1.5} style={styles.sumLabel}>
                        Daily movement ({current.activityLabel})
                      </Text>
                    </View>
                    <Text maxFontSizeMultiplier={1.5} style={styles.sumValue}>
                      ~{fmt(current.dailyMovementKcal)} kcal
                    </Text>
                  </View>

                  <View style={styles.sumRow}>
                    <View style={styles.sumLeft}>
                      <View
                        style={[
                          styles.dot,
                          summary.exerciseCountedInTotal ? styles.segExercise : styles.dotMuted,
                        ]}
                      />
                      <View style={styles.sumLabelCol}>
                        <Text maxFontSizeMultiplier={1.5} style={styles.sumLabel}>
                          Exercise logged
                        </Text>
                        {!summary.exerciseCountedInTotal ? (
                          <Text maxFontSizeMultiplier={1.4} style={styles.sumSub}>
                            Not added on top
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    <Text maxFontSizeMultiplier={1.5} style={styles.sumValue}>
                      {fmt(summary.exerciseKcal)} kcal
                    </Text>
                  </View>

                  <View style={styles.sumDivider} />

                  <View style={styles.sumRow}>
                    <Text maxFontSizeMultiplier={1.5} style={styles.sumTotalLabel}>
                      About what you burn
                    </Text>
                    <Text maxFontSizeMultiplier={1.5} style={styles.sumTotalValue}>
                      ~{fmt(summary.formulaBurnKcal)} kcal
                    </Text>
                  </View>
                </View>

                {summary.exerciseNote ? (
                  <Text maxFontSizeMultiplier={1.5} style={styles.noteText}>
                    {summary.exerciseNote}
                  </Text>
                ) : null}

                {summary.goalLine && !summary.adaptive ? (
                  <View style={styles.goalBox}>
                    <Text maxFontSizeMultiplier={1.5} style={styles.goalText}>
                      {summary.goalLine}
                    </Text>
                  </View>
                ) : null}
              </View>

              {summary.adaptive ? (
                <View style={styles.adaptiveCard}>
                  <View style={styles.adaptiveTop}>
                    <Text maxFontSizeMultiplier={1.3} style={styles.adaptiveEyebrow}>
                      Better estimate
                    </Text>
                    <Text maxFontSizeMultiplier={1.3} style={styles.adaptiveMeta}>
                      {summary.adaptive.confidence === 'emerging'
                        ? 'Early estimate'
                        : 'From your check-ins'}
                    </Text>
                  </View>
                  <Text maxFontSizeMultiplier={1.5} style={styles.adaptiveValue}>
                    ~{fmt(summary.adaptive.estimatedTdeeKcal)} kcal a day
                  </Text>
                  <Text maxFontSizeMultiplier={1.5} style={styles.adaptiveBody}>
                    Based on {summary.adaptive.daysLogged} weigh-in{' '}
                    {summary.adaptive.daysLogged === 1 ? 'day' : 'days'} and your food log. This
                    already counts your movement and workouts.
                  </Text>
                  {summary.goalLine ? (
                    <Text maxFontSizeMultiplier={1.5} style={styles.goalText}>
                      {summary.goalLine}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </>
          ) : (
            <View style={styles.card}>
              <Text maxFontSizeMultiplier={1.4} style={styles.cardTitle} accessibilityRole="header">
                Add your details first
              </Text>
              <Text maxFontSizeMultiplier={1.5} style={styles.bodyText}>
                Add your age, height, weight and activity level to see your resting burn and daily
                energy breakdown.
              </Text>
              <View style={styles.sumDivider} />
              <View style={styles.sumRow}>
                <Text maxFontSizeMultiplier={1.5} style={styles.sumLabel}>
                  {eatenLabel}
                </Text>
                <Text maxFontSizeMultiplier={1.5} style={styles.sumValue}>
                  {fmt(summary.eatenKcal)} kcal
                </Text>
              </View>
              <View style={styles.sumRow}>
                <Text maxFontSizeMultiplier={1.5} style={styles.sumLabel}>
                  Exercise logged
                </Text>
                <Text maxFontSizeMultiplier={1.5} style={styles.sumValue}>
                  {fmt(summary.exerciseKcal)} kcal
                </Text>
              </View>
            </View>
          )}

          {healthConnected && measured && current ? (
            <View style={styles.card} testID="energy-measured">
              <View style={styles.sumRow}>
                <Text maxFontSizeMultiplier={1.5} style={styles.sumTotalLabel}>Your watch says</Text>
                <Text maxFontSizeMultiplier={1.5} style={styles.sumTotalValue}>{fmt(measured.totalKcal)} kcal a day</Text>
              </View>
              <Text maxFontSizeMultiplier={1.5} style={styles.noteText}>
                {fmt(measured.activeKcal)} active plus your resting burn, on average over {measured.days} days.{' '}
                {measured.comparedToPlan === 'close'
                  ? `Your plan assumes ${fmt(current.tdeeKcal)}, so they agree.`
                  : `Your plan assumes ${fmt(current.tdeeKcal)}. If your weight isn’t moving the way you want, try a ${measured.comparedToPlan} activity level. Watches can be well off too, so go by your weight over a few weeks.`}
              </Text>
            </View>
          ) : null}

          {healthConnected && steps !== null && steps > 0 ? (
            <View style={styles.card}>
              <View style={styles.sumRow}>
                <Text maxFontSizeMultiplier={1.5} style={styles.sumTotalLabel}>
                  {isToday ? 'Steps today' : 'Steps'}
                </Text>
                <Text maxFontSizeMultiplier={1.5} style={styles.sumTotalValue}>
                  {fmt(steps)}
                </Text>
              </View>
              <Text maxFontSizeMultiplier={1.5} style={styles.noteText}>
                Steps do not add calories on top because your daily movement estimate already covers
                walking.
              </Text>
            </View>
          ) : !healthConnected && healthAvailable && onConnectHealth ? (
            <Pressable
              onPress={() => {
                playTap();
                closeThen(onConnectHealth);
              }}
              android_ripple={androidRipple()}
              style={({ pressed }) => [styles.quietHealthRow, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={connectHealthForStepsCopy()}
            >
              <Text maxFontSizeMultiplier={1.5} style={styles.quietHealthText}>
                {connectHealthForStepsCopy()}
              </Text>
              <ChevronRightIcon size={16} color={colors.inkMuted} />
            </Pressable>
          ) : null}

          <View style={styles.card}>
            <Text maxFontSizeMultiplier={1.4} style={styles.cardTitle} accessibilityRole="header">
              What is resting burn?
            </Text>
            <Text maxFontSizeMultiplier={1.5} style={styles.bodyText}>
              Resting burn (BMR) is what your body uses just to stay alive each day, before any
              moving or exercise.
            </Text>
            <Text maxFontSizeMultiplier={1.5} style={styles.bodyText}>
              Weight, age, height and muscle all change it. It is an estimate, usually within about
              10%.
            </Text>
            {current && biometrics ? (
              <Text maxFontSizeMultiplier={1.4} style={styles.inputsNote}>
                Worked out from {current.weightSource === 'latest_log' ? 'your latest weight ' : ''}
                {formatWeightKg(current.weightKg)} kg, {Math.round(biometrics.heightCm)} cm, age{' '}
                {Math.round(biometrics.age)}.
              </Text>
            ) : null}
          </View>

          <Pressable
            onPress={() => {
              playTap();
              closeThen(onOpenPlanEditor);
            }}
            android_ripple={androidRipple(summary.hasPlan ? colors.surfacePressed : colors.primaryDark)}
            style={({ pressed }) => [
              summary.hasPlan ? styles.secondaryBtn : styles.primaryBtn,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={summary.hasPlan ? 'Update my details' : 'Add my details'}
          >
            <Text
              maxFontSizeMultiplier={1.4}
              style={summary.hasPlan ? styles.secondaryBtnText : styles.primaryBtnText}
            >
              {summary.hasPlan ? 'Update my details' : 'Add my details'}
            </Text>
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
  title: {
    flex: 1,
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.ink,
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
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.soft,
  },
  cardTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    letterSpacing: -0.25,
    color: colors.ink,
  },
  warningCard: {
    backgroundColor: colors.warningSoft,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    padding: spacing.md,
  },
  warningText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: colors.carbsDark,
  },
  barsGroup: {
    gap: spacing.xs,
  },
  barHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  eatenBarHeader: {
    marginTop: spacing.sm,
  },
  barLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  barValue: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  barTrack: {
    position: 'relative',
    flexDirection: 'row',
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  barSeg: {
    height: '100%',
  },
  segRest: {
    backgroundColor: colors.ink,
  },
  segMove: {
    backgroundColor: colors.fat,
  },
  segExercise: {
    backgroundColor: colors.protein,
  },
  segEaten: {
    backgroundColor: colors.primary,
  },
  targetTick: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: colors.ink,
    opacity: 0.75,
  },
  tickCaption: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkMuted,
    ...tabularNums,
  },
  sumList: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  sumRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  sumLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  sumLabelCol: {
    flex: 1,
    minWidth: 0,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    marginTop: 5,
    flexShrink: 0,
  },
  dotMuted: {
    backgroundColor: colors.borderStrong,
  },
  sumLabel: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 20,
    color: colors.inkSecondary,
  },
  sumSub: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkMuted,
  },
  sumValue: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.ink,
    ...tabularNums,
  },
  sumDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.divider,
  },
  sumTotalLabel: {
    flex: 1,
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '700',
    color: colors.ink,
  },
  sumTotalValue: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  noteText: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  goalBox: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  goalText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: colors.ink,
    ...tabularNums,
  },
  adaptiveCard: {
    backgroundColor: colors.proteinSoft,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.proteinBorder,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  adaptiveTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  adaptiveEyebrow: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.protein,
  },
  adaptiveMeta: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: colors.protein,
  },
  adaptiveValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.ink,
    ...tabularNums,
  },
  adaptiveBody: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.inkSecondary,
  },
  bodyText: {
    fontSize: 14.5,
    lineHeight: 21,
    color: colors.inkSecondary,
  },
  inputsNote: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkMuted,
    ...tabularNums,
  },
  primaryBtn: {
    minHeight: 50,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    ...shadows.button,
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  secondaryBtn: {
    minHeight: 50,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  secondaryBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.ink,
  },
  pressed: {
    opacity: 0.75,
  },
  quietHealthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  quietHealthText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: colors.inkSecondary,
  },
});
