import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';

export interface StreakNudgeCardProps {
  streakDays: number;
  caloriesRemaining: number;
  caloriesGoal: number;
  mealsLoggedToday: number;
  /** Optional 0–23 SGT hour override (useful for previews & tests). */
  currentHour?: number;
  nudgeTitle?: string;
  nudgeMessage?: string;
  onSnap?: () => void;
  onQuickText?: () => void;
  style?: StyleProp<ViewStyle>;
}

function getCurrentSgHour(): number {
  const now = new Date();
  return (now.getUTCHours() + 8) % 24;
}

function getContextualNudge(
  hour: number,
  caloriesRemaining: number,
  mealsLoggedToday: number,
): { title: string; message: string } {
  if (caloriesRemaining <= 0 && mealsLoggedToday > 0) {
    return {
      title: 'Goal reached today',
      message: 'Nice steady tracking. Snap any late bites to keep your log honest.',
    };
  }

  if (mealsLoggedToday >= 3 && caloriesRemaining > 0 && caloriesRemaining <= 320) {
    return {
      title: 'Almost wrapped up',
      message: `About ${Math.round(caloriesRemaining)} kcal left — room for a light snack or supper.`,
    };
  }

  if (hour >= 5 && hour <= 10) {
    return {
      title: 'Morning kopitiam check',
      message: 'Snap your kopi, kaya toast or nasi lemak in 5s.',
    };
  }
  if (hour >= 11 && hour <= 14) {
    return {
      title: 'Lunchtime',
      message: 'Snap your cai fan or chicken rice in 5s.',
    };
  }
  if (hour >= 15 && hour <= 17) {
    return {
      title: 'Afternoon tea break',
      message: 'Having a kopi-o, teh peng or snack? Log it before you forget.',
    };
  }
  if (hour >= 18 && hour <= 21) {
    return {
      title: 'Dinner time',
      message: 'Snap your zi char, hawker bowl or home plate in 5s.',
    };
  }
  return {
    title: 'Supper check-in',
    message: 'Grabbing late prata or wrapping up today’s streak?',
  };
}

function FlameIcon({ color = colors.primary, size = 14 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12.5 2.5C12.5 2.5 17 6.8 17 12.2C17 15.8 14.8 18.8 12 20.5C9.2 18.8 7 15.8 7 12.2C7 10.2 7.8 8.4 8.9 7C9.1 8.8 10.3 9.7 10.3 9.7C10.3 9.7 10.6 5.8 12.5 2.5Z"
        fill={color}
      />
      <Path
        d="M12 19.2C10.6 18.2 9.7 16.7 9.7 15C9.7 13.5 10.6 12.2 12 11.2C13.4 12.2 14.3 13.5 14.3 15C14.3 16.7 13.4 18.2 12 19.2Z"
        fill="#FFF3EB"
      />
    </Svg>
  );
}

function CameraIcon({ color = colors.inkInverse, size = 15 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 8.5C4 7.4 4.9 6.5 6 6.5H7.8L9 4.5H15L16.2 6.5H18C19.1 6.5 20 7.4 20 8.5V17.5C20 18.6 19.1 19.5 18 19.5H6C4.9 19.5 4 18.6 4 17.5V8.5Z"
        stroke={color}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <Circle cx={12} cy={13} r={3.2} stroke={color} strokeWidth={2} />
    </Svg>
  );
}

function QuickTextIcon({ color = colors.ink, size = 15 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4} y={4.5} width={16} height={15} rx={3} stroke={color} strokeWidth={2} />
      <Path
        d="M8.5 9.5H15.5M8.5 13H13.5M8.5 16.2H11.5"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function StreakNudgeCard({
  streakDays,
  caloriesRemaining,
  caloriesGoal,
  mealsLoggedToday,
  currentHour,
  nudgeTitle,
  nudgeMessage,
  onSnap,
  onQuickText,
  style,
}: StreakNudgeCardProps) {
  const hour = currentHour ?? getCurrentSgHour();
  const autoNudge = getContextualNudge(hour, caloriesRemaining, mealsLoggedToday);
  const title = nudgeTitle ?? autoNudge.title;
  const message = nudgeMessage ?? autoNudge.message;

  const safeStreak = Math.max(0, Math.floor(streakDays));
  const roundedRemaining = Math.round(caloriesRemaining);
  const goalHit = caloriesGoal > 0 && roundedRemaining <= 0;
  const onTrack = mealsLoggedToday > 0 && !goalHit;

  const statusLabel = goalHit
    ? 'Goal reached'
    : onTrack
      ? `${Math.abs(roundedRemaining).toLocaleString('en-SG')} left`
      : 'First meal today';

  const statusColor = goalHit
    ? colors.protein
    : onTrack
      ? colors.primaryDark
      : colors.inkSecondary;

  const statusDot = goalHit
    ? colors.protein
    : onTrack
      ? colors.primary
      : colors.carbs;

  return (
    <View style={[styles.card, style]}>
      <View style={styles.topRow}>
        <View style={styles.streakPill}>
          <View style={styles.flameCircle}>
            <FlameIcon size={13} color={colors.primary} />
          </View>
          <Text style={styles.streakText}>
            {safeStreak > 0 ? `${safeStreak} day streak` : 'Start your streak'}
          </Text>
        </View>

        <View style={styles.statusChip}>
          <View style={[styles.statusDot, { backgroundColor: statusDot }]} />
          <Text style={[styles.statusText, { color: statusColor }]} numberOfLines={1}>
            {statusLabel}
          </Text>
        </View>
      </View>

      <View style={styles.copyWrap}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.message}>{message}</Text>
      </View>

      {(onSnap || onQuickText) && (
        <View style={styles.actionsRow}>
          {onSnap && (
            <Pressable
              onPress={onSnap}
              accessibilityRole="button"
              accessibilityLabel="Snap meal photo"
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.primaryButtonPressed,
              ]}
            >
              <CameraIcon size={15} color={colors.inkInverse} />
              <Text style={styles.primaryButtonText}>Snap meal</Text>
            </Pressable>
          )}
          {onQuickText && (
            <Pressable
              onPress={onQuickText}
              accessibilityRole="button"
              accessibilityLabel="Quick log meal by text"
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && styles.secondaryButtonPressed,
              ]}
            >
              <QuickTextIcon size={14} color={colors.ink} />
              <Text style={styles.secondaryButtonText}>Quick text</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: '#F0DEC8',
    padding: spacing.lg,
    gap: spacing.md,
    ...shadows.soft,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.pill,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 3,
    gap: 6,
  },
  flameCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
    letterSpacing: -0.1,
    ...tabularNums,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderWidth: 1,
    borderColor: '#EDE2D4',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 11.5,
    fontWeight: '600',
    ...tabularNums,
  },
  copyWrap: {
    gap: 2,
  },
  title: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: colors.ink,
  },
  message: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '400',
    color: colors.inkSecondary,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: 2,
  },
  primaryButton: {
    flex: 1.15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 11,
    paddingHorizontal: spacing.md,
    ...shadows.button,
  },
  primaryButtonPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.985 }],
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.inkInverse,
    letterSpacing: -0.1,
  },
  secondaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingVertical: 11,
    paddingHorizontal: spacing.md,
  },
  secondaryButtonPressed: {
    backgroundColor: colors.surfacePressed,
    transform: [{ scale: 0.985 }],
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
    letterSpacing: -0.1,
  },
});
