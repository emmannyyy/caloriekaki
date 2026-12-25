import React from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { FrequentMealSuggestion } from '../services/frequentMeals';
import type { SgFoodItem } from '../types';
import { formatNumber, roundDisplay } from '../services/portionMath';
import { androidRipple } from '../theme/platform';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import { BarcodeIcon, PencilIcon, PlusIcon, SearchIcon, TrashIcon, XIcon } from './AppIcons';

export interface ByHandTabProps {
  query: string;
  debouncedQuery: string;
  chainFilter: string;
  chainFilters: readonly string[];
  myFoodsMatches: readonly SgFoodItem[];
  usuals: readonly FrequentMealSuggestion[];
  dbResults: readonly SgFoodItem[];
  onChangeQuery: (value: string) => void;
  onChangeChain: (chain: string) => void;
  onPressBarcode: () => void;
  onOpenOwnFood: () => void;
  onPickFood: (food: SgFoodItem) => void;
  onEditMyFood: (food: SgFoodItem) => void;
  onDeleteMyFood: (food: SgFoodItem) => void;
  onPickUsual: (meal: FrequentMealSuggestion) => void;
}

export function ByHandTab({
  query,
  debouncedQuery,
  chainFilter,
  chainFilters,
  myFoodsMatches,
  usuals,
  dbResults,
  onChangeQuery,
  onChangeChain,
  onPressBarcode,
  onOpenOwnFood,
  onPickFood,
  onEditMyFood,
  onDeleteMyFood,
  onPickUsual,
}: ByHandTabProps) {
  const searching = query.trim().length > 0;
  const showingDefault = !searching && chainFilter === 'All';

  const confirmDelete = (food: SgFoodItem) => {
    Alert.alert(
      'Delete from My foods?',
      `Remove "${food.name}" from My foods? Past meals won’t change.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => onDeleteMyFood(food) },
      ],
    );
  };

  return (
    <View style={styles.wrap}>
      {/* Search field + Barcode button */}
      <View style={styles.searchRow}>
        <View style={styles.searchBar}>
          <SearchIcon size={17} color={colors.inkMuted} />
          <TextInput
            value={query}
            onChangeText={onChangeQuery}
            placeholder="Search a food or brand"
            placeholderTextColor={colors.inkMuted}
            style={styles.searchInput}
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search a food or brand"
          />
          {query.length > 0 ? (
            <Pressable
              onPress={() => onChangeQuery('')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <XIcon size={16} color={colors.inkMuted} />
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={onPressBarcode}
          android_ripple={androidRipple()}
          style={({ pressed }) => [styles.barcodeBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Scan a barcode"
        >
          <BarcodeIcon size={22} color={colors.ink} />
        </Pressable>
      </View>

      {/* Prominent "Enter calories yourself" row */}
      <Pressable
        onPress={onOpenOwnFood}
        android_ripple={androidRipple()}
        style={({ pressed }) => [styles.ownRow, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Enter calories yourself"
      >
        <View style={styles.ownIcon}>
          <PencilIcon size={18} color={colors.primaryDark} />
        </View>
        <View style={styles.flex}>
          <Text maxFontSizeMultiplier={1.4} style={styles.ownTitle}>Enter calories yourself</Text>
          <Text maxFontSizeMultiplier={1.35} style={styles.ownSub}>From a label or your own numbers</Text>
        </View>
        <PlusIcon size={18} color={colors.primaryDark} strokeWidth={2.4} />
      </Pressable>

      {/* My foods (always first when searching, or right under the button by default) */}
      {myFoodsMatches.length > 0 ? (
        <View style={styles.section}>
          <Text maxFontSizeMultiplier={1.35} style={styles.sectionTitle}>My foods</Text>
          <View style={styles.listCard}>
            {myFoodsMatches.map((food, index) => (
              <View key={food.id} style={[styles.myFoodRow, index > 0 && styles.rowDivider]}>
                <Pressable
                  onPress={() => onPickFood(food)}
                  android_ripple={androidRipple()}
                  style={({ pressed }) => [styles.myFoodMain, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${food.name}, ${roundDisplay(food.calories)} kilocalories per ${food.servingDesc}`}
                >
                  <View style={styles.flex}>
                    <Text maxFontSizeMultiplier={1.45} style={styles.itemName} numberOfLines={2}>
                      {food.name}
                    </Text>
                    <Text maxFontSizeMultiplier={1.35} style={styles.itemMeta}>
                      {`${food.servingDesc} · ${formatNumber(food.proteinG, 1)}g protein`}
                    </Text>
                  </View>
                  <Text maxFontSizeMultiplier={1.35} style={styles.itemKcal}>
                    {roundDisplay(food.calories).toLocaleString('en-SG')} kcal
                  </Text>
                </Pressable>
                <View style={styles.myFoodActions}>
                  <Pressable
                    onPress={() => onEditMyFood(food)}
                    hitSlop={8}
                    style={styles.iconAction}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${food.name}`}
                  >
                    <PencilIcon size={15} color={colors.inkSecondary} />
                  </Pressable>
                  <Pressable
                    onPress={() => confirmDelete(food)}
                    hitSlop={8}
                    style={styles.iconAction}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${food.name}`}
                  >
                    <TrashIcon size={15} color={colors.inkMuted} />
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {/* Your usuals */}
      {showingDefault && usuals.length > 0 ? (
        <View style={styles.section}>
          <Text maxFontSizeMultiplier={1.35} style={styles.sectionTitle}>Your usuals</Text>
          <View style={styles.listCard}>
            {usuals.slice(0, 5).map((meal, index) => (
              <Pressable
                key={meal.key}
                onPress={() => onPickUsual(meal)}
                android_ripple={androidRipple()}
                style={({ pressed }) => [styles.usualRow, index > 0 && styles.rowDivider, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Add ${meal.title}, ${roundDisplay(meal.totalCalories)} kilocalories`}
              >
                <Text maxFontSizeMultiplier={1.45} style={styles.usualName} numberOfLines={2}>
                  {meal.title}
                </Text>
                <Text maxFontSizeMultiplier={1.35} style={styles.itemKcal}>
                  {roundDisplay(meal.totalCalories).toLocaleString('en-SG')} kcal
                </Text>
                <PlusIcon size={16} color={colors.primaryDark} strokeWidth={2.4} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {/* Chain chips + database results / suggestions */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chainScroll}
      >
        {chainFilters.map((chain) => {
          const active = chainFilter === chain;
          return (
            <Pressable
              key={chain}
              onPress={() => onChangeChain(chain)}
              style={[styles.chainPill, active && styles.chainPillActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text maxFontSizeMultiplier={1.25} style={[styles.chainPillText, active && styles.chainPillTextActive]}>
                {chain}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <Text maxFontSizeMultiplier={1.3} style={styles.metaLabel}>
        {showingDefault
          ? 'Suggestions'
          : query !== debouncedQuery
            ? `${dbResults.length} matches…`
            : `${dbResults.length} ${dbResults.length === 1 ? 'match' : 'matches'}`}
      </Text>

      {dbResults.length === 0 ? (
        <View style={styles.emptySearch}>
          <Text maxFontSizeMultiplier={1.35} style={styles.emptySearchText}>
            {myFoodsMatches.length > 0
              ? 'No other matches in the food list.'
              : 'No match. Try another word, or tap Enter calories yourself.'}
          </Text>
        </View>
      ) : (
        <View style={styles.resultsList}>
          {dbResults.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => onPickFood(item)}
              android_ripple={androidRipple()}
              style={({ pressed }) => [styles.resultCard, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Add ${item.name}, ${roundDisplay(item.calories)} kilocalories per ${item.servingDesc}`}
            >
              <View style={styles.resultTop}>
                <Text maxFontSizeMultiplier={1.45} style={styles.resultName} numberOfLines={2}>
                  {item.name}
                </Text>
                <View style={styles.resultKcalWrap}>
                  <Text maxFontSizeMultiplier={1.35} style={styles.resultKcal}>
                    {roundDisplay(item.calories).toLocaleString('en-SG')}
                  </Text>
                  <Text maxFontSizeMultiplier={1.2} style={styles.resultKcalUnit}>kcal</Text>
                </View>
              </View>
              <Text maxFontSizeMultiplier={1.35} style={styles.resultMacros}>
                {[item.chainName, item.source === 'recipe_estimate' ? 'Estimate' : '', item.servingDesc, `${formatNumber(item.proteinG, 1)}g protein`]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  flex: { flex: 1 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, fontSize: 16, color: colors.ink, paddingVertical: 8 },
  barcodeBtn: {
    width: 48,
    height: 48,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 62,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1.5,
    borderColor: colors.primaryBorder,
    backgroundColor: colors.primarySoft,
  },
  ownIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.ink },
  ownSub: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  section: { gap: spacing.xs },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: colors.inkSecondary, textTransform: 'uppercase', letterSpacing: 0.4, paddingHorizontal: 2 },
  listCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  myFoodRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  myFoodMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    minHeight: 56,
  },
  myFoodActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  iconAction: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  usualRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 52, paddingVertical: spacing.sm },
  usualName: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  itemName: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  itemMeta: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  itemKcal: { fontSize: 14, fontWeight: '700', color: colors.ink, ...tabularNums },
  chainScroll: { gap: spacing.xs, paddingVertical: 2 },
  chainPill: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  chainPillActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chainPillText: { fontSize: 13, fontWeight: '600', color: colors.inkSecondary },
  chainPillTextActive: { color: colors.primaryDark, fontWeight: '700' },
  metaLabel: { fontSize: 12, fontWeight: '700', color: colors.inkMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  emptySearch: {
    padding: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  emptySearchText: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary, textAlign: 'center' },
  resultsList: { gap: spacing.sm },
  resultCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 4,
  },
  resultTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  resultName: { flex: 1, fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  resultKcalWrap: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  resultKcal: { fontSize: 16, fontWeight: '700', color: colors.ink, ...tabularNums },
  resultKcalUnit: { fontSize: 12, fontWeight: '500', color: colors.inkSecondary },
  resultMacros: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  pressed: { opacity: 0.65 },
});
