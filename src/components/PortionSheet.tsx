import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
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
import { useSheetKeyboard } from './useSheetKeyboard';
import type { SgFoodItem } from '../types';
import {
  computePortionNutrition,
  defaultPortionChoice,
  foodHasKnownWeight,
  foodUnit,
  formatNumber,
  parseLocaleNumber,
  roundDisplay,
  type PortionChoice,
  type PortionMode,
} from '../services/portionMath';
import { androidRipple, modalKeyboardBehavior, pageSheetTopInset } from '../theme/platform';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import { MinusIcon, PlusIcon, XIcon } from './AppIcons';

export interface PortionSheetProps {
  food: SgFoodItem | null;
  lastAmount?: PortionChoice | null;
  onClose: () => void;
  onAdd: (food: SgFoodItem, choice: PortionChoice) => void;
}

export function PortionSheet({ food, lastAmount, onClose, onAdd }: PortionSheetProps) {
  const insets = useSafeAreaInsets();
  const sheet = useSheetKeyboard();
  const [mode, setMode] = useState<PortionMode>('servings');
  const [amountText, setAmountText] = useState('1');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!food) return;
    const initial = defaultPortionChoice(food, lastAmount);
    setMode(initial.mode);
    setAmountText(formatNumber(initial.amount));
    setError(null);
  }, [food, lastAmount]);

  const hasWeight = food ? foodHasKnownWeight(food) : false;
  const unit = food ? foodUnit(food) : 'g';
  const unitWord = unit === 'ml' ? 'millilitres' : 'grams';
  const effectiveMode: PortionMode = hasWeight ? mode : 'servings';
  const parsedAmount = parseLocaleNumber(amountText);
  const validAmount = parsedAmount !== null && parsedAmount > 0 && parsedAmount <= 5000;

  const preview = useMemo(() => {
    if (!food || !validAmount) return null;
    return computePortionNutrition(food, { mode: effectiveMode, amount: parsedAmount });
  }, [food, effectiveMode, parsedAmount, validAmount]);

  const stepAmount = (direction: 1 | -1) => {
    const current = parsedAmount !== null && parsedAmount > 0 ? parsedAmount : effectiveMode === 'grams' ? 100 : 1;
    const step = effectiveMode === 'grams' ? (current < 60 ? 5 : current < 200 ? 10 : 25) : 0.5;
    const min = effectiveMode === 'grams' ? 1 : 0.25;
    const next = Math.max(min, Math.min(5000, Math.round((current + direction * step) * 100) / 100));
    setAmountText(formatNumber(next));
    setError(null);
  };

  const switchMode = (next: PortionMode) => {
    if (!food || next === effectiveMode) return;
    if (next === 'grams' && hasWeight) {
      const servings = parsedAmount !== null && parsedAmount > 0 ? parsedAmount : 1;
      setAmountText(formatNumber(servings * food.servingGrams));
    } else if (next === 'servings' && hasWeight) {
      const grams = parsedAmount !== null && parsedAmount > 0 ? parsedAmount : food.servingGrams;
      setAmountText(formatNumber(grams / food.servingGrams));
    }
    setMode(next);
    setError(null);
  };

  const handleAdd = () => {
    if (!food) return;
    if (parsedAmount === null || parsedAmount <= 0) {
      setError(effectiveMode === 'grams' ? `Enter ${unit === 'ml' ? 'ml' : 'grams'} (more than 0).` : 'Enter servings (more than 0).');
      return;
    }
    if (parsedAmount > 5000) {
      setError('That amount looks too high. Check the number.');
      return;
    }
    onAdd(food, { mode: effectiveMode, amount: parsedAmount });
  };

  return (
    <Modal
      visible={Boolean(food)}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {food ? (
        <View
          style={[styles.root, { paddingTop: pageSheetTopInset(insets.top) }]}
          onLayout={sheet.onLayout}
        >
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={modalKeyboardBehavior}
            keyboardVerticalOffset={sheet.keyboardVerticalOffset}
          >
            <View style={styles.header}>
              <Pressable
                onPress={onClose}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel="Close portion picker"
              >
                <XIcon size={20} color={colors.ink} />
              </Pressable>
              <Text maxFontSizeMultiplier={1.3} style={styles.headerTitle}>How much?</Text>
              <View style={styles.headerSpacer} />
            </View>

            <ScrollView
              style={styles.flex}
              contentContainerStyle={styles.body}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.foodHead}>
                <Text maxFontSizeMultiplier={1.5} style={styles.foodName}>{food.name}</Text>
                <Text maxFontSizeMultiplier={1.4} style={styles.foodMeta}>
                  {[
                    food.chainName || (food.source === 'user_custom' ? 'My foods' : food.source === 'recipe_estimate' ? 'Estimate' : ''),
                    `${roundDisplay(food.calories).toLocaleString('en-SG')} kcal per ${food.servingDesc || '1 serving'}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>

              {hasWeight ? (
                <View style={styles.modeRow}>
                  {(['grams', 'servings'] as const).map((option) => {
                    const active = effectiveMode === option;
                    return (
                      <Pressable
                        key={option}
                        onPress={() => switchMode(option)}
                        android_ripple={androidRipple()}
                        style={[styles.modeBtn, active && styles.modeBtnActive]}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                      >
                        <Text maxFontSizeMultiplier={1.25} style={[styles.modeText, active && styles.modeTextActive]}>
                          {option === 'grams' ? (unit === 'ml' ? 'ml' : 'Grams') : 'Servings'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <Text maxFontSizeMultiplier={1.35} style={styles.hint}>
                  No weight is saved for this food, so pick servings.
                </Text>
              )}

              <View style={styles.amountCard}>
                <Pressable
                  onPress={() => stepAmount(-1)}
                  style={styles.stepBtn}
                  android_ripple={androidRipple()}
                  accessibilityRole="button"
                  accessibilityLabel={effectiveMode === 'grams' ? `Less ${unitWord}` : 'Fewer servings'}
                >
                  <MinusIcon size={18} color={colors.ink} />
                </Pressable>
                <View style={styles.inputWrap}>
                  <TextInput
                    value={amountText}
                    onChangeText={(value) => {
                      setAmountText(value);
                      if (error) setError(null);
                    }}
                    keyboardType="decimal-pad"
                    selectTextOnFocus
                    autoFocus
                    style={styles.amountInput}
                    accessibilityLabel={effectiveMode === 'grams' ? `Amount in ${unitWord}` : 'Number of servings'}
                  />
                  <Text maxFontSizeMultiplier={1.3} style={styles.unitLabel}>
                    {effectiveMode === 'grams' ? unit : parsedAmount === 1 ? 'serving' : 'servings'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => stepAmount(1)}
                  style={styles.stepBtn}
                  android_ripple={androidRipple()}
                  accessibilityRole="button"
                  accessibilityLabel={effectiveMode === 'grams' ? `More ${unitWord}` : 'More servings'}
                >
                  <PlusIcon size={18} color={colors.ink} />
                </Pressable>
              </View>

              {error ? <Text style={styles.error}>{error}</Text> : null}

              <View style={styles.previewCard}>
                <Text maxFontSizeMultiplier={1.3} style={styles.previewKcal}>
                  {preview ? roundDisplay(preview.calories).toLocaleString('en-SG') : '0'}
                  <Text style={styles.previewUnit}> kcal</Text>
                </Text>
                <View style={styles.macrosRow}>
                  <Text maxFontSizeMultiplier={1.35} style={styles.macroText}>
                    <Text style={{ color: colors.protein, fontWeight: '700' }}>P </Text>
                    {preview ? formatNumber(preview.proteinG, 1) : '0'}g
                  </Text>
                  <Text maxFontSizeMultiplier={1.35} style={styles.macroText}>
                    <Text style={{ color: colors.carbsDark, fontWeight: '700' }}>C </Text>
                    {preview ? formatNumber(preview.carbsG, 1) : '0'}g
                  </Text>
                  <Text maxFontSizeMultiplier={1.35} style={styles.macroText}>
                    <Text style={{ color: colors.fatDark, fontWeight: '700' }}>F </Text>
                    {preview ? formatNumber(preview.fatG, 1) : '0'}g
                  </Text>
                </View>
                {preview && hasWeight && effectiveMode === 'servings' ? (
                  <Text maxFontSizeMultiplier={1.3} style={styles.previewSub}>
                    About {formatNumber(preview.grams, 1)} {unit}
                  </Text>
                ) : null}
              </View>
            </ScrollView>

            {/* Pinned, so the number pad never covers it. */}
            <View style={[styles.footer, { paddingBottom: Platform.OS === 'android' ? Math.max(insets.bottom, spacing.md) : Math.max(insets.bottom - 14, spacing.md) }]}>
              <Pressable
                onPress={handleAdd}
                style={({ pressed }) => [styles.addBtn, !validAmount && styles.addBtnDim, pressed && styles.pressed]}
                android_ripple={androidRipple('rgba(255,255,255,0.2)')}
                accessibilityRole="button"
                accessibilityLabel={
                  preview
                    ? `Add ${food.name}, ${roundDisplay(preview.calories)} kilocalories`
                    : `Add ${food.name}`
                }
              >
                <Text maxFontSizeMultiplier={1.3} style={styles.addBtnText}>Add</Text>
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  closeBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSubtle },
  headerTitle: { fontSize: 17, fontWeight: '700', color: colors.ink },
  headerSpacer: { width: 40 },
  body: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.md },
  foodHead: { gap: spacing.xs },
  foodName: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.ink, letterSpacing: -0.3 },
  foodMeta: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  modeRow: { flexDirection: 'row', backgroundColor: colors.surfaceSubtle, borderRadius: radii.md, padding: 4 },
  modeBtn: { flex: 1, minHeight: 42, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  modeBtnActive: { backgroundColor: colors.surface, shadowColor: '#141311', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  modeText: { fontSize: 15, fontWeight: '600', color: colors.inkSecondary },
  modeTextActive: { color: colors.ink, fontWeight: '700' },
  hint: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  amountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.sm,
  },
  stepBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surfaceSubtle, alignItems: 'center', justifyContent: 'center' },
  inputWrap: { flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 6 },
  amountInput: {
    width: 124,
    textAlign: 'right',
    fontSize: 30,
    fontWeight: '800',
    color: colors.ink,
    paddingVertical: 4,
    ...tabularNums,
  },
  unitLabel: { fontSize: 16, fontWeight: '600', color: colors.inkSecondary },
  error: { fontSize: 14, lineHeight: 20, color: colors.danger, fontWeight: '600' },
  previewCard: {
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  previewKcal: { fontSize: 42, lineHeight: 48, fontWeight: '800', color: colors.ink, letterSpacing: -1.5, ...tabularNums },
  previewUnit: { fontSize: 18, fontWeight: '600', color: colors.inkSecondary, letterSpacing: -0.2 },
  macrosRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.lg, marginTop: spacing.xs },
  macroText: { fontSize: 15, fontWeight: '600', color: colors.ink, ...tabularNums },
  previewSub: { fontSize: 13, color: colors.inkMuted, marginTop: 2 },
  footer: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, backgroundColor: colors.background },
  addBtn: {
    minHeight: 54,
    borderRadius: radii.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnDim: { opacity: 0.65 },
  addBtnText: { fontSize: 17, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.78 },
});
