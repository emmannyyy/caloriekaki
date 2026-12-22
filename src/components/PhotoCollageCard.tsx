import React from 'react';
import {
  Image,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { MealLog } from '../types';
import {
  colors,
  mealTypeMeta,
  radii,
  shadows,
  spacing,
  tabularNums,
} from '../theme/tokens';

export interface PhotoCollageCardProps {
  /** YYYY-MM-DD (SGT) */
  dateKey: string;
  meals: MealLog[];
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  caloriesGoal: number;
  proteinGoalG?: number;
  carbsGoalG?: number;
  fatGoalG?: number;
  streakDays: number;
  style?: StyleProp<ViewStyle>;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function formatDisplayDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return dateKey;
  }
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = SHORT_MONTHS[monthIdx] ?? '';
  if (!monthName) {
    return dateKey;
  }
  return `${day} ${monthName} ${year}`;
}

function selectCollageMeals(meals: MealLog[]): {
  shown: MealLog[];
  extraCount: number;
} {
  // Prioritize photo meals while preserving chronological order within each group
  const withPhoto = meals.filter((m) => Boolean(m.photoUri));
  const withoutPhoto = meals.filter((m) => !m.photoUri);
  const prioritized = [...withPhoto, ...withoutPhoto];
  const shown = prioritized.slice(0, 4);
  const extraCount = Math.max(0, meals.length - shown.length);
  return { shown, extraCount };
}

function BrandMark() {
  return (
    <View style={styles.brandMark}>
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d="M4.5 12.5H19.5C19.2 16.8 16 19.8 12 19.8C8 19.8 4.8 16.8 4.5 12.5Z"
          fill="#FFFFFF"
        />
        <Path
          d="M8.5 9C8.5 7.5 9.6 6.8 9.6 5.2M12.5 9C12.5 7.5 13.6 6.8 13.6 5.2M16.5 9C16.5 7.5 17.6 6.8 17.6 5.2"
          stroke="#FFFFFF"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

function MiniFlame() {
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12.5 2.5C12.5 2.5 17 6.8 17 12.2C17 15.8 14.8 18.8 12 20.5C9.2 18.8 7 15.8 7 12.2C7 10.2 7.8 8.4 8.9 7C9.1 8.8 10.3 9.7 10.3 9.7C10.3 9.7 10.6 5.8 12.5 2.5Z"
        fill={colors.primary}
      />
    </Svg>
  );
}

interface TileProps {
  meal: MealLog;
  style?: StyleProp<ViewStyle>;
  extraCount?: number;
  gradientId: string;
  isHero?: boolean;
}

function CollageTile({ meal, style, extraCount = 0, gradientId, isHero = false }: TileProps) {
  const meta = mealTypeMeta[meal.mealType] ?? mealTypeMeta.lunch;
  const kcal = Math.round(Math.max(0, meal.totalCalories));

  return (
    <View style={[styles.tile, style]}>
      {meal.photoUri ? (
        <Image
          source={{ uri: meal.photoUri }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      ) : (
        <View style={[styles.textTileBg, { backgroundColor: meta.placeholderBg }]}>
          <Svg width={isHero ? 60 : 44} height={isHero ? 60 : 44} viewBox="0 0 36 36" fill="none">
            <Path
              d="M6.5 18H29.5C29 24.4 24.2 28.8 18 28.8C11.8 28.8 7 24.4 6.5 18Z"
              fill={meta.accentColor}
              fillOpacity={0.28}
            />
            <Path
              d="M12.5 13.5C12.5 11.8 13.8 11 13.8 9.2M18 13.5C18 11.8 19.3 11 19.3 9.2M23.5 13.5C23.5 11.8 24.8 11 24.8 9.2"
              stroke={meta.accentColor}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeOpacity={0.45}
            />
          </Svg>
        </View>
      )}

      {/* Subtle bottom scrim for high-contrast calorie & title legibility */}
      <Svg
        style={StyleSheet.absoluteFill}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        pointerEvents="none"
      >
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor="#1C1917" stopOpacity="0.06" />
            <Stop offset="0.48" stopColor="#1C1917" stopOpacity="0.08" />
            <Stop offset="1" stopColor="#1C1917" stopOpacity={meal.photoUri ? '0.78' : '0.68'} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${gradientId})`} />
      </Svg>

      {/* Top row: MealType pill + optional +N more pill */}
      <View style={styles.tileTopRow}>
        <View style={styles.tileMealPill}>
          <Text style={styles.tileMealPillText}>{meta.label}</Text>
        </View>
        {extraCount > 0 && (
          <View style={styles.extraPill}>
            <Text style={styles.extraPillText}>+{extraCount} more</Text>
          </View>
        )}
      </View>

      {/* Bottom row: Title + Calorie tag */}
      <View style={styles.tileBottomRow}>
        <Text
          style={[styles.tileTitle, isHero && styles.tileTitleHero]}
          numberOfLines={1}
        >
          {meal.title}
        </Text>
        <View style={styles.tileKcalTag}>
          <Text style={styles.tileKcalText}>{kcal.toLocaleString('en-SG')}</Text>
          <Text style={styles.tileKcalUnit}>kcal</Text>
        </View>
      </View>
    </View>
  );
}

export function PhotoCollageCard({
  dateKey,
  meals,
  totalCalories,
  totalProteinG,
  totalCarbsG,
  totalFatG,
  caloriesGoal,
  proteinGoalG,
  carbsGoalG,
  fatGoalG,
  streakDays,
  style,
}: PhotoCollageCardProps) {
  const formattedDate = formatDisplayDate(dateKey);
  const { shown, extraCount } = selectCollageMeals(meals);

  const safeCalories = Math.max(0, Math.round(totalCalories));
  const safeGoal = Math.max(0, Math.round(caloriesGoal));
  const diff = safeGoal - safeCalories;
  const isOver = safeGoal > 0 && diff < 0;
  const progressPct = safeGoal > 0 ? Math.min(100, Math.round((safeCalories / safeGoal) * 100)) : 0;

  const statusText =
    safeGoal <= 0
      ? `${safeCalories.toLocaleString('en-SG')} logged`
      : isOver
        ? `${Math.abs(diff).toLocaleString('en-SG')} over`
        : diff === 0
          ? 'Exact hit'
          : `${diff.toLocaleString('en-SG')} left`;

  return (
    <View style={[styles.poster, style]} collapsable={false}>
      {/* Delicate top accent bar */}
      <View style={styles.topAccentStripe} />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <BrandMark />
          <View>
            <Text style={styles.headerTitle}>CalorieKaki · {formattedDate}</Text>
            <Text style={styles.headerSub}>
              {meals.length === 1 ? '1 meal logged' : `${meals.length} meals logged`}
            </Text>
          </View>
        </View>

        <View style={styles.streakPill}>
          <MiniFlame />
          <Text style={styles.streakText}>{Math.max(0, Math.floor(streakDays))}d</Text>
        </View>
      </View>

      {/* Adaptive 1-4 Meal Photo Grid */}
      <View style={styles.gridWrap}>
        {shown.length === 0 && (
          <View style={styles.emptyTile}>
            <Text style={styles.emptyTitle}>No meals snapped yet</Text>
            <Text style={styles.emptySub}>Snap your first meal to build today’s collage</Text>
          </View>
        )}

        {shown.length === 1 && (
          <CollageTile
            meal={shown[0]}
            style={styles.tileSingle}
            gradientId="ck-grad-single"
            isHero
          />
        )}

        {shown.length === 2 && (
          <View style={styles.gridRow}>
            <CollageTile
              meal={shown[0]}
              style={styles.tileHalfTall}
              gradientId="ck-grad-2-0"
            />
            <CollageTile
              meal={shown[1]}
              style={styles.tileHalfTall}
              gradientId="ck-grad-2-1"
            />
          </View>
        )}

        {shown.length === 3 && (
          <View style={styles.gridStack}>
            <CollageTile
              meal={shown[0]}
              style={styles.tileHeroWide}
              gradientId="ck-grad-3-0"
              isHero
            />
            <View style={styles.gridRow}>
              <CollageTile
                meal={shown[1]}
                style={styles.tileHalfShort}
                gradientId="ck-grad-3-1"
              />
              <CollageTile
                meal={shown[2]}
                style={styles.tileHalfShort}
                gradientId="ck-grad-3-2"
              />
            </View>
          </View>
        )}

        {shown.length >= 4 && (
          <View style={styles.gridStack}>
            <View style={styles.gridRow}>
              <CollageTile
                meal={shown[0]}
                style={styles.tileQuad}
                gradientId="ck-grad-4-0"
              />
              <CollageTile
                meal={shown[1]}
                style={styles.tileQuad}
                gradientId="ck-grad-4-1"
              />
            </View>
            <View style={styles.gridRow}>
              <CollageTile
                meal={shown[2]}
                style={styles.tileQuad}
                gradientId="ck-grad-4-2"
              />
              <CollageTile
                meal={shown[3]}
                style={styles.tileQuad}
                extraCount={extraCount}
                gradientId="ck-grad-4-3"
              />
            </View>
          </View>
        )}
      </View>

      {/* Daily Summary Card */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryTopRow}>
          <View style={styles.totalWrap}>
            <Text style={styles.totalNumber}>{safeCalories.toLocaleString('en-SG')}</Text>
            <Text style={styles.totalGoal}>
              / {safeGoal.toLocaleString('en-SG')} kcal
            </Text>
          </View>
          <View
            style={[
              styles.goalChip,
              isOver ? styles.goalChipOver : styles.goalChipOn,
            ]}
          >
            <Text
              style={[
                styles.goalChipText,
                isOver ? styles.goalChipTextOver : styles.goalChipTextOn,
              ]}
            >
              {statusText}
            </Text>
          </View>
        </View>

        <View style={styles.summaryTrack}>
          <View
            style={[
              styles.summaryFill,
              {
                width: `${progressPct}%`,
                backgroundColor: isOver ? colors.overGoal : colors.primary,
              },
            ]}
          />
        </View>

        <View style={styles.macroGrid}>
          <View style={styles.macroCell}>
            <View style={styles.macroCellLabelRow}>
              <View style={[styles.macroDot, { backgroundColor: colors.protein }]} />
              <Text style={styles.macroCellLabel}>PROTEIN</Text>
            </View>
            <Text style={styles.macroCellValue}>
              {Math.round(Math.max(0, totalProteinG))}g
              {proteinGoalG ? (
                <Text style={styles.macroCellGoal}> / {Math.round(proteinGoalG)}g</Text>
              ) : null}
            </Text>
          </View>

          <View style={styles.macroDivider} />

          <View style={styles.macroCell}>
            <View style={styles.macroCellLabelRow}>
              <View style={[styles.macroDot, { backgroundColor: colors.carbs }]} />
              <Text style={styles.macroCellLabel}>CARBS</Text>
            </View>
            <Text style={styles.macroCellValue}>
              {Math.round(Math.max(0, totalCarbsG))}g
              {carbsGoalG ? (
                <Text style={styles.macroCellGoal}> / {Math.round(carbsGoalG)}g</Text>
              ) : null}
            </Text>
          </View>

          <View style={styles.macroDivider} />

          <View style={styles.macroCell}>
            <View style={styles.macroCellLabelRow}>
              <View style={[styles.macroDot, { backgroundColor: colors.fat }]} />
              <Text style={styles.macroCellLabel}>FAT</Text>
            </View>
            <Text style={styles.macroCellValue}>
              {Math.round(Math.max(0, totalFatG))}g
              {fatGoalG ? (
                <Text style={styles.macroCellGoal}> / {Math.round(fatGoalG)}g</Text>
              ) : null}
            </Text>
          </View>
        </View>
      </View>

      {/* Subtle footer */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>SINGAPORE FOOD LOG</Text>
        <View style={styles.footerDot} />
        <Text style={styles.footerText}>CALORIEKAKI</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  poster: {
    width: '100%',
    backgroundColor: colors.background,
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: '#E8E0D5',
    overflow: 'hidden',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    ...shadows.elevated,
  },
  topAccentStripe: {
    height: 4,
    marginHorizontal: -spacing.lg,
    backgroundColor: colors.primary,
    marginBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  brandMark: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerTitle: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '700',
    letterSpacing: -0.25,
    color: colors.ink,
    ...tabularNums,
  },
  headerSub: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    flexShrink: 0,
  },
  streakText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  gridWrap: {
    marginBottom: spacing.md,
  },
  gridStack: {
    gap: spacing.sm,
  },
  gridRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  tile: {
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceSubtle,
    justifyContent: 'space-between',
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(28, 25, 23, 0.06)',
  },
  tileSingle: {
    width: '100%',
    height: 280,
  },
  tileHalfTall: {
    flex: 1,
    height: 224,
  },
  tileHeroWide: {
    width: '100%',
    height: 168,
  },
  tileHalfShort: {
    flex: 1,
    height: 132,
  },
  tileQuad: {
    flex: 1,
    height: 142,
  },
  textTileBg: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  tileMealPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.90)',
    borderRadius: radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  tileMealPillText: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: 0.1,
  },
  extraPill: {
    backgroundColor: 'rgba(28, 25, 23, 0.72)',
    borderRadius: radii.pill,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  extraPillText: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  tileBottomRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 6,
  },
  tileTitle: {
    flex: 1,
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '700',
    color: colors.inkInverse,
    letterSpacing: -0.1,
  },
  tileTitleHero: {
    fontSize: 15,
    lineHeight: 19,
  },
  tileKcalTag: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2,
    backgroundColor: 'rgba(28, 25, 23, 0.74)',
    borderRadius: radii.xs,
    paddingHorizontal: 6,
    paddingVertical: 2.5,
    flexShrink: 0,
  },
  tileKcalText: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '700',
    color: colors.inkInverse,
    ...tabularNums,
  },
  tileKcalUnit: {
    fontSize: 9,
    lineHeight: 11,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.78)',
  },
  emptyTile: {
    height: 190,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderStyle: 'dashed',
    backgroundColor: colors.surfaceWarm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: 4,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  emptySub: {
    fontSize: 12.5,
    color: colors.inkMuted,
    textAlign: 'center',
  },
  summaryCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 10,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  totalWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  totalNumber: {
    fontSize: 24,
    lineHeight: 27,
    fontWeight: '700',
    letterSpacing: -0.6,
    color: colors.ink,
    ...tabularNums,
  },
  totalGoal: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  goalChip: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  goalChipOn: {
    backgroundColor: colors.proteinSoft,
    borderColor: colors.proteinBorder,
  },
  goalChipOver: {
    backgroundColor: colors.overGoalSoft,
    borderColor: colors.overGoalBorder,
  },
  goalChipText: {
    fontSize: 11,
    fontWeight: '700',
    ...tabularNums,
  },
  goalChipTextOn: {
    color: colors.protein,
  },
  goalChipTextOver: {
    color: colors.overGoal,
  },
  summaryTrack: {
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  summaryFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  macroGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 2,
  },
  macroCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  macroDivider: {
    width: 1,
    height: 26,
    backgroundColor: colors.divider,
  },
  macroCellLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  macroDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  macroCellLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: colors.inkMuted,
  },
  macroCellValue: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  macroCellGoal: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  footer: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  footerText: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.1,
    color: colors.inkMuted,
  },
  footerDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
  },
});
