import React, { useRef, useState } from 'react';
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Sharing from 'expo-sharing';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import ViewShot, { type ViewShotRef } from 'react-native-view-shot';
import {
  BrandBowlMark,
  ChevronLeftIcon,
  ChevronRightIcon,
  FlameIcon,
  ShareIcon,
  SparklesIcon,
} from '../components/AppIcons';
import { PhotoCollageCard, UncertaintyBadge } from '../components';
import { useApp } from '../context/AppContext';
import {
  colors,
  mealTypeMeta,
  radii,
  shadows,
  spacing,
  tabularNums,
} from '../theme/tokens';
import type { MealLog } from '../types';
import { formatFriendlyDate } from './TodayScreen';

type PosterTheme = 'cream' | 'obsidian';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatPosterDate(dateKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  return `${Number(m[3])} ${SHORT_MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`;
}

function ObsidianCollagePoster({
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
}: {
  dateKey: string;
  meals: MealLog[];
  totalCalories: number;
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  caloriesGoal: number;
  proteinGoalG: number;
  carbsGoalG: number;
  fatGoalG: number;
  streakDays: number;
}) {
  const withPhoto = meals.filter((m) => Boolean(m.photoUri));
  const withoutPhoto = meals.filter((m) => !m.photoUri);
  const shown = [...withPhoto, ...withoutPhoto].slice(0, 4);
  const extraCount = Math.max(0, meals.length - shown.length);

  const safeCalories = Math.max(0, Math.round(totalCalories));
  const safeGoal = Math.max(0, Math.round(caloriesGoal));
  const diff = safeGoal - safeCalories;
  const isOver = safeGoal > 0 && diff < 0;
  const pct = safeGoal > 0 ? Math.min(100, Math.round((safeCalories / safeGoal) * 100)) : 0;

  const renderDarkTile = (meal: MealLog, id: string, height: number, extra = 0) => {
    const meta = mealTypeMeta[meal.mealType] ?? mealTypeMeta.lunch;
    return (
      <View key={meal.id} style={[styles.darkTile, { height }]}>
        {meal.photoUri ? (
          <Image source={{ uri: meal.photoUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <View style={styles.darkTilePlaceholder}>
            <Svg width={44} height={44} viewBox="0 0 36 36" fill="none">
              <Path
                d="M6.5 18H29.5C29 24.4 24.2 28.8 18 28.8C11.8 28.8 7 24.4 6.5 18Z"
                fill={meta.accentColor}
                fillOpacity={0.35}
              />
              <Path
                d="M12.5 13.5C12.5 11.8 13.8 11 13.8 9.2M18 13.5C18 11.8 19.3 11 19.3 9.2M23.5 13.5C23.5 11.8 24.8 11 24.8 9.2"
                stroke={meta.accentColor}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeOpacity={0.65}
              />
            </Svg>
          </View>
        )}
        <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none" pointerEvents="none">
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#0E0D0C" stopOpacity="0.12" />
              <Stop offset="1" stopColor="#0E0D0C" stopOpacity="0.88" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${id})`} />
        </Svg>
        <View style={styles.darkTileTop}>
          <View style={styles.darkMealPill}>
            <Text style={styles.darkMealPillText}>{meta.label}</Text>
          </View>
          {extra > 0 && (
            <View style={styles.darkMealPill}>
              <Text style={styles.darkMealPillText}>+{extra} more</Text>
            </View>
          )}
        </View>
        <View style={styles.darkTileBottom}>
          <Text style={styles.darkTileTitle} numberOfLines={1}>
            {meal.title}
          </Text>
          <Text style={styles.darkTileKcal}>
            {Math.round(meal.totalCalories)} kcal
          </Text>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.darkPoster} collapsable={false}>
      <View style={styles.darkAccentBar} />
      <View style={styles.darkHeader}>
        <View style={styles.darkBrandRow}>
          <BrandBowlMark size={32} />
          <View>
            <Text style={styles.darkTitle}>CalorieKaki · {formatPosterDate(dateKey)}</Text>
            <Text style={styles.darkSub}>
              {meals.length === 1 ? '1 meal logged' : `${meals.length} meals logged`}
            </Text>
          </View>
        </View>
        <View style={styles.darkStreakPill}>
          <FlameIcon size={12} color={colors.primary} />
          <Text style={styles.darkStreakText}>{Math.max(0, Math.floor(streakDays))}d</Text>
        </View>
      </View>

      <View style={styles.darkGrid}>
        {shown.length === 0 && (
          <View style={styles.darkEmptyTile}>
            <Text style={styles.darkEmptyTitle}>No meals snapped yet</Text>
            <Text style={styles.darkEmptySub}>Log today’s meals to build your poster</Text>
          </View>
        )}
        {shown.length === 1 && renderDarkTile(shown[0], 'dk-1', 250)}
        {shown.length === 2 && (
          <View style={styles.darkRow}>
            {renderDarkTile(shown[0], 'dk-2a', 210)}
            {renderDarkTile(shown[1], 'dk-2b', 210)}
          </View>
        )}
        {shown.length === 3 && (
          <View style={styles.darkStack}>
            {renderDarkTile(shown[0], 'dk-3a', 164)}
            <View style={styles.darkRow}>
              {renderDarkTile(shown[1], 'dk-3b', 128)}
              {renderDarkTile(shown[2], 'dk-3c', 128)}
            </View>
          </View>
        )}
        {shown.length >= 4 && (
          <View style={styles.darkStack}>
            <View style={styles.darkRow}>
              {renderDarkTile(shown[0], 'dk-4a', 138)}
              {renderDarkTile(shown[1], 'dk-4b', 138)}
            </View>
            <View style={styles.darkRow}>
              {renderDarkTile(shown[2], 'dk-4c', 138)}
              {renderDarkTile(shown[3], 'dk-4d', 138, extraCount)}
            </View>
          </View>
        )}
      </View>

      <View style={styles.darkSummaryCard}>
        <View style={styles.darkSummaryTop}>
          <Text style={styles.darkTotalNum}>
            {safeCalories.toLocaleString('en-SG')}{' '}
            <Text style={styles.darkTotalGoal}>/ {safeGoal.toLocaleString('en-SG')} kcal</Text>
          </Text>
          <View style={[styles.darkStatusChip, isOver && styles.darkStatusChipOver]}>
            <Text style={[styles.darkStatusText, isOver && styles.darkStatusTextOver]}>
              {isOver ? `${Math.abs(diff)} over` : `${diff} left`}
            </Text>
          </View>
        </View>
        <View style={styles.darkTrack}>
          <View
            style={[
              styles.darkFill,
              { width: `${pct}%`, backgroundColor: isOver ? colors.overGoal : colors.primary },
            ]}
          />
        </View>
        <View style={styles.darkMacros}>
          <View style={styles.darkMacroCell}>
            <Text style={styles.darkMacroLabel}>PROTEIN</Text>
            <Text style={[styles.darkMacroVal, { color: '#4ADE80' }]}>
              {Math.round(totalProteinG)}g
              <Text style={styles.darkMacroGoal}> / {Math.round(proteinGoalG)}g</Text>
            </Text>
          </View>
          <View style={styles.darkMacroCell}>
            <Text style={styles.darkMacroLabel}>CARBS</Text>
            <Text style={[styles.darkMacroVal, { color: '#FBBF24' }]}>
              {Math.round(totalCarbsG)}g
              <Text style={styles.darkMacroGoal}> / {Math.round(carbsGoalG)}g</Text>
            </Text>
          </View>
          <View style={styles.darkMacroCell}>
            <Text style={styles.darkMacroLabel}>FAT</Text>
            <Text style={[styles.darkMacroVal, { color: '#60A5FA' }]}>
              {Math.round(totalFatG)}g
              <Text style={styles.darkMacroGoal}> / {Math.round(fatGoalG)}g</Text>
            </Text>
          </View>
        </View>
      </View>

      <Text style={styles.darkFooter}>SINGAPORE FOOD LOG  ·  CALORIEKAKI</Text>
    </View>
  );
}

export function CollageScreen() {
  const {
    todayDateKey,
    selectedDateKey,
    shiftSelectedDate,
    setSelectedDateKey,
    todaySummary,
    goals,
    streakDays,
    loadSampleSgDay,
  } = useApp();

  const [posterTheme, setPosterTheme] = useState<PosterTheme>('cream');
  const [sharing, setSharing] = useState(false);
  const viewShotRef = useRef<ViewShotRef | null>(null);

  const isToday = selectedDateKey === todayDateKey;
  const dateLabel = formatFriendlyDate(selectedDateKey, todayDateKey);

  const handleShareCollage = async () => {
    setSharing(true);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      const ref = viewShotRef.current;
      if (!ref || typeof ref.capture !== 'function') {
        throw new Error('Poster capture is not ready yet.');
      }
      const uri = await ref.capture();
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: `Share CalorieKaki · ${selectedDateKey}`,
        });
      } else {
        Alert.alert('Collage Captured', `Saved temporarily to:\n${uri}`);
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      Alert.alert(
        'Could not share collage',
        err instanceof Error ? err.message : 'Please try again on a physical device or iOS Simulator.',
      );
    } finally {
      setSharing(false);
    }
  };

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Daily Collage</Text>
            <Text style={styles.subtitle}>Shareable poster of your Singapore food day</Text>
          </View>
        </View>

        {/* Date switcher + Theme Toggle */}
        <View style={styles.controlsRow}>
          <View style={styles.dateBar}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                shiftSelectedDate(-1);
              }}
              style={styles.arrowBtn}
            >
              <ChevronLeftIcon size={17} color={colors.ink} />
            </Pressable>
            <Pressable
              onPress={() => {
                if (!isToday) setSelectedDateKey(todayDateKey);
              }}
              style={styles.dateLabelWrap}
            >
              <Text style={styles.dateLabelText}>{dateLabel}</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                shiftSelectedDate(1);
              }}
              style={styles.arrowBtn}
            >
              <ChevronRightIcon size={17} color={colors.ink} />
            </Pressable>
          </View>

          <View style={styles.themeToggle}>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setPosterTheme('cream');
              }}
              style={[styles.themeChip, posterTheme === 'cream' && styles.themeChipActive]}
            >
              <Text
                style={[styles.themeChipText, posterTheme === 'cream' && styles.themeChipTextActive]}
              >
                Cream
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                setPosterTheme('obsidian');
              }}
              style={[styles.themeChip, posterTheme === 'obsidian' && styles.themeChipDarkActive]}
            >
              <Text
                style={[
                  styles.themeChipText,
                  posterTheme === 'obsidian' && styles.themeChipTextDarkActive,
                ]}
              >
                Obsidian
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Captured Poster */}
        <ViewShot
          ref={viewShotRef}
          options={{ format: 'png', quality: 0.96, result: 'tmpfile' }}
        >
          {posterTheme === 'cream' ? (
            <PhotoCollageCard
              dateKey={selectedDateKey}
              meals={todaySummary.meals}
              totalCalories={todaySummary.totalCalories}
              totalProteinG={todaySummary.totalProteinG}
              totalCarbsG={todaySummary.totalCarbsG}
              totalFatG={todaySummary.totalFatG}
              caloriesGoal={goals.caloriesKcal}
              proteinGoalG={goals.proteinG}
              carbsGoalG={goals.carbsG}
              fatGoalG={goals.fatG}
              streakDays={streakDays}
            />
          ) : (
            <ObsidianCollagePoster
              dateKey={selectedDateKey}
              meals={todaySummary.meals}
              totalCalories={todaySummary.totalCalories}
              totalProteinG={todaySummary.totalProteinG}
              totalCarbsG={todaySummary.totalCarbsG}
              totalFatG={todaySummary.totalFatG}
              caloriesGoal={goals.caloriesKcal}
              proteinGoalG={goals.proteinG}
              carbsGoalG={goals.carbsG}
              fatGoalG={goals.fatG}
              streakDays={streakDays}
            />
          )}
        </ViewShot>

        {/* Share CTA */}
        <Pressable
          onPress={() => void handleShareCollage()}
          disabled={sharing}
          style={({ pressed }) => [styles.shareBtn, pressed && styles.shareBtnPressed]}
        >
          <ShareIcon size={18} color={colors.inkInverse} />
          <Text style={styles.shareBtnText}>
            {sharing ? 'Rendering Poster…' : 'Save / Share Collage'}
          </Text>
        </Pressable>

        {todaySummary.meals.length === 0 && (
          <Pressable
            onPress={() => void loadSampleSgDay(selectedDateKey)}
            style={({ pressed }) => [styles.sampleGhostBtn, pressed && { opacity: 0.75 }]}
          >
            <SparklesIcon size={16} color={colors.primaryDark} />
            <Text style={styles.sampleGhostText}>Load Sample SG Day to Preview</Text>
          </Pressable>
        )}

        {/* Daily Breakdown */}
        {todaySummary.meals.length > 0 && (
          <View style={styles.breakdownCard}>
            <Text style={styles.sectionLabel}>DAILY MEAL BREAKDOWN</Text>
            {todaySummary.meals.map((meal, idx) => {
              const meta = mealTypeMeta[meal.mealType];
              return (
                <View
                  key={meal.id}
                  style={[
                    styles.breakdownRow,
                    idx < todaySummary.meals.length - 1 && styles.breakdownBorder,
                  ]}
                >
                  <View style={styles.breakdownLeft}>
                    <View style={[styles.typeDot, { backgroundColor: meta.accentColor }]} />
                    <View style={styles.breakdownInfo}>
                      <Text style={styles.breakdownTitle} numberOfLines={1}>
                        {meal.title}
                      </Text>
                      <View style={styles.breakdownMeta}>
                        <Text style={styles.breakdownMacros}>
                          {meta.label} · P{Math.round(meal.totalProteinG)} C{Math.round(meal.totalCarbsG)} F{Math.round(meal.totalFatG)}
                        </Text>
                        <UncertaintyBadge
                          source={meal.items[0]?.source ?? 'ai_estimate'}
                          uncertaintyPct={meal.uncertaintyPct}
                        />
                      </View>
                    </View>
                  </View>
                  <Text style={styles.breakdownKcal}>
                    {Math.round(meal.totalCalories)}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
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
    gap: 2,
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
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  dateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 4,
    flex: 1,
  },
  arrowBtn: {
    width: 30,
    height: 30,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
  },
  dateLabelWrap: {
    flex: 1,
    alignItems: 'center',
  },
  dateLabelText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.ink,
  },
  themeToggle: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 3,
    gap: 3,
  },
  themeChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radii.md,
  },
  themeChipActive: {
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  themeChipDarkActive: {
    backgroundColor: '#1C1917',
    ...shadows.soft,
  },
  themeChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  themeChipTextActive: {
    color: colors.ink,
    fontWeight: '700',
  },
  themeChipTextDarkActive: {
    color: '#FAF8F5',
    fontWeight: '700',
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radii.lg,
    paddingVertical: 14,
    ...shadows.button,
  },
  shareBtnPressed: {
    backgroundColor: colors.primaryDark,
    transform: [{ scale: 0.985 }],
  },
  shareBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  sampleGhostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.surfaceWarm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    paddingVertical: 12,
  },
  sampleGhostText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  breakdownCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
    ...shadows.card,
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: colors.inkMuted,
    marginBottom: 2,
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  breakdownBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  breakdownLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    flex: 1,
  },
  typeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 6,
  },
  breakdownInfo: {
    flex: 1,
    gap: 4,
  },
  breakdownTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: colors.ink,
  },
  breakdownMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  breakdownMacros: {
    fontSize: 11.5,
    fontWeight: '500',
    color: colors.inkMuted,
    ...tabularNums,
  },
  breakdownKcal: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    ...tabularNums,
  },
  // Obsidian Dark Poster
  darkPoster: {
    backgroundColor: '#141210',
    borderRadius: radii.xxl,
    borderWidth: 1,
    borderColor: '#2B2622',
    overflow: 'hidden',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    ...shadows.elevated,
  },
  darkAccentBar: {
    height: 4,
    marginHorizontal: -spacing.lg,
    backgroundColor: colors.primary,
    marginBottom: spacing.md,
  },
  darkHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  darkBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  darkTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FAF8F5',
    ...tabularNums,
  },
  darkSub: {
    fontSize: 11.5,
    color: '#A8A29E',
  },
  darkStreakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(232,93,42,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(232,93,42,0.45)',
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  darkStreakText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FDBA9A',
    ...tabularNums,
  },
  darkGrid: {
    marginBottom: spacing.md,
  },
  darkStack: {
    gap: spacing.sm,
  },
  darkRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  darkTile: {
    flex: 1,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: '#211D1A',
    borderWidth: 1,
    borderColor: '#322C27',
    justifyContent: 'space-between',
    padding: 10,
  },
  darkTilePlaceholder: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  darkTileTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  darkMealPill: {
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  darkMealPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FAF8F5',
  },
  darkTileBottom: {
    gap: 2,
  },
  darkTileTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FAF8F5',
  },
  darkTileKcal: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FDBA9A',
    ...tabularNums,
  },
  darkEmptyTile: {
    height: 180,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#3B3530',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1B1815',
    gap: 4,
  },
  darkEmptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FAF8F5',
  },
  darkEmptySub: {
    fontSize: 12.5,
    color: '#A8A29E',
  },
  darkSummaryCard: {
    backgroundColor: '#1E1A17',
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: '#2E2925',
    padding: spacing.md,
    gap: 10,
  },
  darkSummaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  darkTotalNum: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FAF8F5',
    ...tabularNums,
  },
  darkTotalGoal: {
    fontSize: 13,
    fontWeight: '500',
    color: '#A8A29E',
  },
  darkStatusChip: {
    backgroundColor: 'rgba(74,222,128,0.14)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  darkStatusChipOver: {
    backgroundColor: 'rgba(232,93,42,0.2)',
  },
  darkStatusText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4ADE80',
    ...tabularNums,
  },
  darkStatusTextOver: {
    color: '#FDBA9A',
  },
  darkTrack: {
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: '#2E2925',
    overflow: 'hidden',
  },
  darkFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  darkMacros: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  darkMacroCell: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  darkMacroLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: '#78716C',
  },
  darkMacroVal: {
    fontSize: 13.5,
    fontWeight: '700',
    ...tabularNums,
  },
  darkMacroGoal: {
    fontSize: 11,
    color: '#78716C',
    fontWeight: '500',
  },
  darkFooter: {
    marginTop: spacing.md,
    textAlign: 'center',
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: '#78716C',
  },
});
