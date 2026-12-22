import React from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { FoodSource, MealLog, MealType } from '../types';
import {
  colors,
  mealTypeMeta,
  radii,
  shadows,
  sourceBadgeMeta,
  spacing,
  tabularNums,
} from '../theme/tokens';
import { UncertaintyBadge } from './UncertaintyBadge';

export interface MealCardProps {
  meal: MealLog;
  showCost?: boolean;
  onPress?: (meal: MealLog) => void;
  onLongPress?: (meal: MealLog) => void;
  style?: StyleProp<ViewStyle>;
}

function formatSgtTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const sgtMs = date.getTime() + 8 * 60 * 60 * 1000;
  const sgt = new Date(sgtMs);
  const hours24 = sgt.getUTCHours();
  const minutes = sgt.getUTCMinutes();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const paddedMin = minutes < 10 ? `0${minutes}` : `${minutes}`;
  return `${hours12}:${paddedMin} ${period}`;
}

function resolveDominantSource(meal: MealLog): {
  source: FoodSource;
  sourceLabel?: string;
} {
  if (!meal.items || meal.items.length === 0) {
    return { source: 'ai_estimate', sourceLabel: sourceBadgeMeta.ai_estimate.label };
  }

  let dominant = meal.items[0];
  for (let i = 1; i < meal.items.length; i++) {
    if (meal.items[i].calories > dominant.calories) {
      dominant = meal.items[i];
    }
  }

  const fallbackLabel = sourceBadgeMeta[dominant.source]?.label;
  const cleanedLabel = dominant.sourceLabel?.trim();
  const useCustomLabel =
    cleanedLabel && cleanedLabel.length > 0 && cleanedLabel.length <= 16
      ? cleanedLabel
      : fallbackLabel;

  return {
    source: dominant.source,
    sourceLabel: useCustomLabel,
  };
}

function PlaceholderFoodIcon({ mealType }: { mealType: MealType }) {
  const meta = mealTypeMeta[mealType] ?? mealTypeMeta.lunch;

  return (
    <View style={[styles.placeholder, { backgroundColor: meta.placeholderBg }]}>
      <Svg width={36} height={36} viewBox="0 0 36 36" fill="none">
        {mealType === 'breakfast' ? (
          <>
            {/* Kopitiam cup + saucer */}
            <Path
              d="M9 17.5H23V22C23 25.5 20.1 28 16 28C11.9 28 9 25.5 9 22V17.5Z"
              fill={meta.accentColor}
              fillOpacity={0.9}
            />
            <Path
              d="M23 19H25.2C26.7 19 27.8 20.1 27.8 21.5C27.8 22.9 26.7 24 25.2 24H22.8"
              stroke={meta.accentColor}
              strokeWidth={2}
              strokeLinecap="round"
            />
            <Path
              d="M7 29.5H25"
              stroke={meta.textColor}
              strokeWidth={2}
              strokeLinecap="round"
              strokeOpacity={0.5}
            />
            <Path
              d="M13 13.5C13 12 14.3 11.2 14.3 9.7M18 13.5C18 12 19.3 11.2 19.3 9.7"
              stroke={meta.accentColor}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeOpacity={0.7}
            />
          </>
        ) : mealType === 'snack' ? (
          <>
            {/* Stylized leaf / snack plate */}
            <Circle cx={18} cy={20} r={10} fill={meta.accentColor} fillOpacity={0.18} />
            <Path
              d="M11.5 23.5C11.5 16.5 17 11 25 10.5C24.5 18.5 19.5 24 12.5 24.5"
              fill={meta.accentColor}
              fillOpacity={0.85}
            />
            <Path
              d="M11 25.5C14.5 21 18.5 17.5 23 14.5"
              stroke="#FFFFFF"
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeOpacity={0.75}
            />
          </>
        ) : (
          <>
            {/* Steaming hawker bowl */}
            <Path
              d="M7 18.5H29C28.6 24.4 24 28.5 18 28.5C12 28.5 7.4 24.4 7 18.5Z"
              fill={meta.accentColor}
              fillOpacity={0.88}
            />
            <Path
              d="M12.5 29H23.5"
              stroke={meta.textColor}
              strokeWidth={2}
              strokeLinecap="round"
              strokeOpacity={0.45}
            />
            <Path
              d="M12.5 14C12.5 12.4 13.8 11.6 13.8 10M18 14C18 12.4 19.3 11.6 19.3 10M23.5 14C23.5 12.4 24.8 11.6 24.8 10"
              stroke={meta.accentColor}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeOpacity={0.72}
            />
            <Path
              d="M10.5 16.5L26 11.5"
              stroke={meta.textColor}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeOpacity={0.5}
            />
          </>
        )}
      </Svg>
    </View>
  );
}

export const MealCard = React.memo(function MealCard({
  meal,
  showCost = false,
  onPress,
  onLongPress,
  style,
}: MealCardProps) {
  const meta = mealTypeMeta[meal.mealType] ?? mealTypeMeta.lunch;
  const timeText = formatSgtTime(meal.loggedAt);
  const { source, sourceLabel } = resolveDominantSource(meal);
  const kcal = Math.round(Math.max(0, meal.totalCalories));
  const protein = Math.round(Math.max(0, meal.totalProteinG));
  const carbs = Math.round(Math.max(0, meal.totalCarbsG));
  const fat = Math.round(Math.max(0, meal.totalFatG));
  const costSgd =
    showCost &&
    typeof meal.costSgd === 'number' &&
    Number.isFinite(meal.costSgd) &&
    meal.costSgd > 0
      ? meal.costSgd
      : null;

  return (
    <Pressable
      onPress={onPress ? () => onPress(meal) : undefined}
      onLongPress={onLongPress ? () => onLongPress(meal) : undefined}
      disabled={!onPress && !onLongPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${meal.title}, ${meta.label}, ${kcal} kilocalories, ${protein}g protein, ${carbs}g carbs, ${fat}g fat${costSgd !== null ? `, S$${costSgd.toFixed(2)}` : ''}`}
      style={({ pressed }) => [
        styles.card,
        pressed && onPress && styles.cardPressed,
        style,
      ]}
    >
      <View style={styles.thumbContainer}>
        {meal.photoUri ? (
          <Image
            source={{ uri: meal.photoUri }}
            style={styles.thumbImage}
            resizeMode="cover"
          />
        ) : (
          <PlaceholderFoodIcon mealType={meal.mealType} />
        )}
        <View style={styles.thumbBorderOverlay} pointerEvents="none" />
      </View>

      <View style={styles.content}>
        <View style={styles.metaRow}>
          <View style={styles.metaLeft}>
            <View
              style={[
                styles.mealTypePill,
                { backgroundColor: meta.bgColor, borderColor: meta.borderColor },
              ]}
            >
              <Text style={[styles.mealTypeText, { color: meta.textColor }]}>
                {meta.label}
              </Text>
            </View>
            {timeText.length > 0 && <Text style={styles.timeText}>{timeText}</Text>}
          </View>

          <View style={styles.kcalWrap}>
            <Text style={styles.kcalNumber}>{kcal.toLocaleString('en-SG')}</Text>
            <Text style={styles.kcalUnit}>kcal</Text>
          </View>
        </View>

        <Text style={styles.title} numberOfLines={2}>
          {meal.title}
        </Text>

        <View style={styles.bottomRow}>
          <View style={styles.macroPillsRow}>
            <View style={[styles.macroPill, styles.proteinPill]}>
              <Text style={[styles.macroPillText, styles.proteinText]}>P {protein}g</Text>
            </View>
            <View style={[styles.macroPill, styles.carbsPill]}>
              <Text style={[styles.macroPillText, styles.carbsText]}>C {carbs}g</Text>
            </View>
            <View style={[styles.macroPill, styles.fatPill]}>
              <Text style={[styles.macroPillText, styles.fatText]}>F {fat}g</Text>
            </View>
            {costSgd !== null && (
              <View style={[styles.macroPill, styles.costPill]}>
                <Text style={[styles.macroPillText, styles.costText]}>
                  S${costSgd.toFixed(2)}
                </Text>
              </View>
            )}
          </View>

          <UncertaintyBadge
            source={source}
            sourceLabel={sourceLabel}
            uncertaintyPct={meal.uncertaintyPct}
          />
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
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
  thumbContainer: {
    width: 72,
    height: 72,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.surfaceSubtle,
    flexShrink: 0,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbBorderOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'rgba(28, 25, 23, 0.06)',
  },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    gap: 5,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  metaLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  mealTypePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  mealTypeText: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  timeText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  kcalWrap: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 2.5,
    flexShrink: 0,
  },
  kcalNumber: {
    fontSize: 16,
    lineHeight: 19,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.3,
    ...tabularNums,
  },
  kcalUnit: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.ink,
    letterSpacing: -0.15,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  macroPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  macroPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.xs,
  },
  macroPillText: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '700',
    ...tabularNums,
  },
  proteinPill: {
    backgroundColor: colors.proteinSoft,
  },
  proteinText: {
    color: colors.protein,
  },
  carbsPill: {
    backgroundColor: colors.carbsSoft,
  },
  carbsText: {
    color: colors.carbsDark,
  },
  fatPill: {
    backgroundColor: colors.fatSoft,
  },
  fatText: {
    color: colors.fatDark,
  },
  costPill: {
    backgroundColor: colors.surfaceWarm,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  costText: {
    color: colors.inkSecondary,
  },
});
