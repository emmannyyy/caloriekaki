import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  formatSgtTime,
  getWorkoutRowDetail,
  workoutBadgeLabel,
} from '../services/dayLog';
import {
  colors,
  radii,
  shadows,
  spacing,
  tabularNums,
} from '../theme/tokens';
import type { TrainingStyle, WorkoutSession } from '../types';
import { DumbbellIcon, FlameIcon, RunnerIcon } from './AppIcons';

export interface WorkoutRowCardProps {
  workout: WorkoutSession;
  onPress?: (workout: WorkoutSession) => void;
  onLongPress?: (workout: WorkoutSession) => void;
  style?: StyleProp<ViewStyle>;
}

const BADGE_TONE: Record<
  TrainingStyle,
  { bg: string; fg: string; border: string }
> = {
  gym: { bg: colors.surfaceSubtle, fg: colors.ink, border: colors.borderStrong },
  running: { bg: colors.fatSoft, fg: colors.fatDark, border: colors.fatBorder },
  hyrox: { bg: colors.primarySoft, fg: colors.primaryDark, border: colors.primaryBorder },
  bft: { bg: colors.carbsSoft, fg: colors.carbsDark, border: colors.carbsBorder },
  revel: { bg: '#F3F0FA', fg: '#5B21B6', border: '#DDD6FE' },
  f45: { bg: '#E6F4F1', fg: '#0F766E', border: '#99F6E4' },
  ippt: { bg: colors.proteinSoft, fg: colors.protein, border: colors.proteinBorder },
  other: { bg: colors.proteinSoft, fg: colors.protein, border: colors.proteinBorder },
};

export const WorkoutRowCard = React.memo(function WorkoutRowCard({
  workout,
  onPress,
  onLongPress,
  style,
}: WorkoutRowCardProps) {
  const tone = BADGE_TONE[workout.category] ?? BADGE_TONE.other;
  const label = workoutBadgeLabel(workout.category);
  const timeText = formatSgtTime(workout.loggedAt);
  const detail = getWorkoutRowDetail(workout);
  const kcal = Math.round(Math.max(0, workout.caloriesBurned));
  const duration = Math.round(Math.max(0, workout.durationMin));
  const metaParts = [
    timeText,
    duration > 0 ? `${duration} min` : '',
    detail,
    workout.health?.source ? workout.health.source : '',
  ].filter(Boolean);
  const hasPr = workout.exercises.some((ex) =>
    ex.sets.some((st) => st.completed && st.isPr),
  );

  return (
    <Pressable
      onPress={onPress ? () => onPress(workout) : undefined}
      onLongPress={onLongPress ? () => onLongPress(workout) : undefined}
      disabled={!onPress && !onLongPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[
        workout.title,
        label,
        duration > 0 ? `${duration} ${duration === 1 ? 'minute' : 'minutes'}` : '',
        `${kcal} kilocalories burned`,
        detail,
        workout.health?.source ? `from ${workout.health.source}` : '',
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={
        workout.runMetrics ? 'Opens run details' : 'Opens workout details'
      }
      style={({ pressed }) => [
        styles.card,
        pressed && onPress && styles.cardPressed,
        style,
      ]}
    >
      <View style={[styles.badgeBox, { backgroundColor: tone.bg, borderColor: tone.border }]}>
        {workout.category === 'gym' ? (
          <DumbbellIcon size={18} color={tone.fg} strokeWidth={2} />
        ) : workout.category === 'running' ? (
          <RunnerIcon size={20} color={tone.fg} />
        ) : (
          <FlameIcon size={17} color={tone.fg} />
        )}
        <Text maxFontSizeMultiplier={1.15} style={[styles.badgeLabel, { color: tone.fg }]} numberOfLines={1}>
          {label}
        </Text>
      </View>

      <View style={styles.content}>
        <View style={styles.titleRow}>
          <Text maxFontSizeMultiplier={1.5} style={styles.title} numberOfLines={2}>
            {workout.title}
          </Text>
          {hasPr ? (
            <View style={styles.prPill}>
              <Text maxFontSizeMultiplier={1.2} style={styles.prText}>PB</Text>
            </View>
          ) : null}
        </View>
        {metaParts.length > 0 ? (
          <Text maxFontSizeMultiplier={1.5} style={styles.meta} numberOfLines={2}>
            {metaParts.join(' · ')}
          </Text>
        ) : null}
      </View>

      <View style={styles.kcalWrap}>
        <Text maxFontSizeMultiplier={1.4} style={styles.kcalNumber}>
          {kcal > 0 ? `−${kcal.toLocaleString('en-SG')}` : '0'}
        </Text>
        <Text maxFontSizeMultiplier={1.3} style={styles.kcalUnit}>kcal</Text>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 76,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.md,
    ...shadows.card,
  },
  cardPressed: {
    backgroundColor: colors.surfaceWarm,
    transform: [{ scale: 0.99 }],
  },
  badgeBox: {
    width: 60,
    height: 60,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    flexShrink: 0,
  },
  badgeLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  content: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  title: {
    flexShrink: 1,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: colors.ink,
  },
  prPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
  },
  prText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  meta: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.inkSecondary,
    ...tabularNums,
  },
  kcalWrap: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  kcalNumber: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: colors.protein,
    ...tabularNums,
  },
  kcalUnit: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSecondary,
  },
});
