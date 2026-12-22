import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { colors, radii, shadows, spacing, tabularNums } from '../theme/tokens';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export interface MacroRingsProps {
  caloriesEaten: number;
  caloriesGoal: number;
  proteinG: number;
  proteinGoalG: number;
  carbsG: number;
  carbsGoalG: number;
  fatG: number;
  fatGoalG: number;
  /** Diameter of the hero calorie ring in points. Defaults to 152. */
  size?: number;
  /** Initial center metric display mode. Tapping the ring toggles. */
  initialCenterMode?: 'remaining' | 'eaten';
  style?: StyleProp<ViewStyle>;
}

interface MacroBarProps {
  label: string;
  currentG: number;
  goalG: number;
  color: string;
  trackColor: string;
}

function clampRatio(value: number, goal: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(goal) || goal <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(value / goal, 1));
}

function formatNumber(value: number): string {
  return Math.round(Math.max(0, value)).toLocaleString('en-SG');
}

function MacroProgressBar({ label, currentG, goalG, color, trackColor }: MacroBarProps) {
  const safeGoal = Math.max(0, Math.round(goalG));
  const safeCurrent = Math.max(0, Math.round(currentG));
  const pct = safeGoal > 0 ? Math.round((safeCurrent / safeGoal) * 100) : 0;
  const clamped = clampRatio(safeCurrent, safeGoal);

  const progressAnim = useRef(new Animated.Value(clamped)).current;

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: clamped,
      duration: 480,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [clamped, progressAnim]);

  const fillWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  const isOver = safeGoal > 0 && safeCurrent > safeGoal;

  return (
    <View style={styles.macroRow}>
      <View style={styles.macroHeader}>
        <View style={styles.macroLabelWrap}>
          <View style={[styles.macroDot, { backgroundColor: color }]} />
          <Text style={styles.macroLabel}>{label}</Text>
        </View>
        <Text style={[styles.macroPct, { color: isOver ? colors.overGoal : colors.inkMuted }]}>
          {pct}%
        </Text>
      </View>

      <View style={[styles.barTrack, { backgroundColor: trackColor }]}>
        <Animated.View
          style={[
            styles.barFill,
            {
              width: fillWidth,
              backgroundColor: color,
            },
          ]}
        />
      </View>

      <View style={styles.macroValues}>
        <Text style={styles.macroCurrent}>
          {safeCurrent}g
          <Text style={styles.macroGoal}> / {safeGoal}g</Text>
        </Text>
      </View>
    </View>
  );
}

export const MacroRings = React.memo(function MacroRings({
  caloriesEaten,
  caloriesGoal,
  proteinG,
  proteinGoalG,
  carbsG,
  carbsGoalG,
  fatG,
  fatGoalG,
  size = 152,
  initialCenterMode = 'remaining',
  style,
}: MacroRingsProps) {
  const [centerMode, setCenterMode] = useState<'remaining' | 'eaten'>(initialCenterMode);

  const safeGoal = Math.max(0, Math.round(caloriesGoal));
  const safeEaten = Math.max(0, Math.round(caloriesEaten));
  const rawRemaining = safeGoal - safeEaten;
  const isOver = safeGoal > 0 && rawRemaining < 0;
  const displayRemaining = Math.abs(rawRemaining);
  const caloriePct = safeGoal > 0 ? Math.round((safeEaten / safeGoal) * 100) : 0;
  const ratio = clampRatio(safeEaten, safeGoal);

  const strokeWidth = 12;
  const innerGuideWidth = 1.5;
  const radius = (size - strokeWidth) / 2;
  const innerRadius = radius - strokeWidth * 0.95;
  const circumference = 2 * Math.PI * radius;

  // Inner concentric protein/carbs/fat micro arcs (Apple Fitness inspired hint)
  const proteinRatio = clampRatio(proteinG, proteinGoalG);
  const carbsRatio = clampRatio(carbsG, carbsGoalG);
  const fatRatio = clampRatio(fatG, fatGoalG);
  const microRingRadius = radius - strokeWidth - 5;
  const microCircumference = 2 * Math.PI * microRingRadius;

  const progressAnim = useRef(new Animated.Value(ratio)).current;

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: ratio,
      duration: 560,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [ratio, progressAnim]);

  const strokeDashoffset = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [circumference, 0],
  });

  const ringColor = isOver ? colors.overGoal : colors.primary;
  const ringTrackColor = isOver ? colors.overGoalSoft : colors.primarySoft;

  // Split inner micro ring cleanly into 3 equal arcs (with tiny gaps) representing P / C / F
  const segmentCount = 3;
  const gapLen = 7;
  const segmentArc = Math.max(10, microCircumference / segmentCount - gapLen);

  const macroSegments = [
    { ratio: proteinRatio, color: colors.protein, track: colors.proteinSoft, startAngle: -90 },
    { ratio: carbsRatio, color: colors.carbs, track: colors.carbsSoft, startAngle: 30 },
    { ratio: fatRatio, color: colors.fat, track: colors.fatSoft, startAngle: 150 },
  ];

  const handleToggleMode = () => {
    setCenterMode((prev) => (prev === 'remaining' ? 'eaten' : 'remaining'));
  };

  const centerNumber =
    centerMode === 'remaining' ? formatNumber(displayRemaining) : formatNumber(safeEaten);
  const centerCaption =
    centerMode === 'remaining'
      ? isOver
        ? 'kcal over'
        : 'kcal left'
      : 'kcal eaten';
  const centerSub =
    centerMode === 'remaining'
      ? `${formatNumber(safeEaten)} eaten`
      : `of ${formatNumber(safeGoal)} goal`;

  return (
    <View style={[styles.card, style]}>
      <View style={styles.topSection}>
        <Pressable
          onPress={handleToggleMode}
          accessibilityRole="button"
          accessibilityLabel={`Calories ring. ${centerNumber} ${centerCaption}. Tap to switch view.`}
          style={({ pressed }) => [
            styles.ringWrap,
            { width: size, height: size, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
              {/* Main calorie track */}
              <Circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                stroke={ringTrackColor}
                strokeWidth={strokeWidth}
                fill="none"
              />
              {/* Main animated calorie arc */}
              <AnimatedCircle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                stroke={ringColor}
                strokeWidth={strokeWidth}
                fill="none"
                strokeLinecap="round"
                strokeDasharray={`${circumference} ${circumference}`}
                strokeDashoffset={strokeDashoffset}
              />
            </G>

            {/* Subtle concentric 3-segment macro indicator ring */}
            {microRingRadius > 36 &&
              macroSegments.map((seg, idx) => (
                <G key={idx} rotation={seg.startAngle} origin={`${size / 2}, ${size / 2}`}>
                  <Circle
                    cx={size / 2}
                    cy={size / 2}
                    r={microRingRadius}
                    stroke={seg.track}
                    strokeWidth={3.5}
                    fill="none"
                    strokeLinecap="round"
                    strokeDasharray={`${segmentArc} ${microCircumference}`}
                  />
                  {seg.ratio > 0 && (
                    <Circle
                      cx={size / 2}
                      cy={size / 2}
                      r={microRingRadius}
                      stroke={seg.color}
                      strokeWidth={3.5}
                      fill="none"
                      strokeLinecap="round"
                      strokeDasharray={`${Math.max(4, segmentArc * seg.ratio)} ${microCircumference}`}
                    />
                  )}
                </G>
              ))}

            {/* Delicate hairline inner guide */}
            {innerRadius > 30 && microRingRadius <= 36 && (
              <Circle
                cx={size / 2}
                cy={size / 2}
                r={innerRadius}
                stroke={colors.border}
                strokeWidth={innerGuideWidth}
                strokeDasharray="3 5"
                fill="none"
              />
            )}
          </Svg>

          <View style={styles.ringCenter} pointerEvents="none">
            <Text style={[styles.centerOverline, isOver && centerMode === 'remaining' && styles.overText]}>
              {centerCaption}
            </Text>
            <Text
              style={[styles.centerNumber, isOver && centerMode === 'remaining' && styles.overText]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {centerNumber}
            </Text>
            <Text style={styles.centerSub} numberOfLines={1}>
              {centerSub}
            </Text>
          </View>
        </Pressable>

        <View style={styles.macrosColumn}>
          <MacroProgressBar
            label="Protein"
            currentG={proteinG}
            goalG={proteinGoalG}
            color={colors.protein}
            trackColor={colors.proteinSoft}
          />
          <MacroProgressBar
            label="Carbs"
            currentG={carbsG}
            goalG={carbsGoalG}
            color={colors.carbs}
            trackColor={colors.carbsSoft}
          />
          <MacroProgressBar
            label="Fat"
            currentG={fatG}
            goalG={fatGoalG}
            color={colors.fat}
            trackColor={colors.fatSoft}
          />
        </View>
      </View>

      <View style={styles.divider} />

      <View style={styles.footerRow}>
        <View style={styles.footerStat}>
          <Text style={styles.footerLabel}>EATEN</Text>
          <Text style={styles.footerValue}>{formatNumber(safeEaten)} kcal</Text>
        </View>
        <View style={styles.footerPipe} />
        <View style={styles.footerStat}>
          <Text style={styles.footerLabel}>GOAL</Text>
          <Text style={styles.footerValue}>{formatNumber(safeGoal)} kcal</Text>
        </View>
        <View style={styles.footerPipe} />
        <View style={styles.footerStat}>
          <Text style={styles.footerLabel}>PROGRESS</Text>
          <Text style={[styles.footerValue, isOver && styles.overText]}>
            {caloriePct}%
          </Text>
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    ...shadows.card,
  },
  topSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  ringWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  centerOverline: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.25,
    color: colors.inkMuted,
    marginBottom: 1,
  },
  centerNumber: {
    fontSize: 27,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.7,
    color: colors.ink,
    ...tabularNums,
  },
  centerSub: {
    fontSize: 10.5,
    fontWeight: '500',
    color: colors.inkSecondary,
    marginTop: 2,
    ...tabularNums,
  },
  overText: {
    color: colors.overGoal,
  },
  macrosColumn: {
    flex: 1,
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  macroRow: {
    gap: 4,
  },
  macroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  macroLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  macroDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  macroLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.ink,
    letterSpacing: -0.1,
  },
  macroPct: {
    fontSize: 11.5,
    fontWeight: '600',
    ...tabularNums,
  },
  barTrack: {
    height: 7,
    borderRadius: radii.pill,
    overflow: 'hidden',
    width: '100%',
  },
  barFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  macroValues: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
  },
  macroCurrent: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  macroGoal: {
    fontWeight: '500',
    color: colors.inkMuted,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
    marginTop: spacing.lg,
    marginBottom: spacing.md,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  footerStat: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  footerPipe: {
    width: 1,
    height: 22,
    backgroundColor: colors.divider,
  },
  footerLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.inkMuted,
  },
  footerValue: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
});
