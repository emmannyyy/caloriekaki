import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSheetKeyboard } from './useSheetKeyboard';
import type { SgFoodItem } from '../types';
import {
  formatNumber,
  parseLocaleNumber,
  per100gToServing,
  roundDisplay,
  validateOwnFoodInput,
  type ServingMode,
  type ValidatedOwnFood,
} from '../services/portionMath';
import { androidRipple, modalKeyboardBehavior, pageSheetTopInset } from '../theme/platform';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import { XIcon } from './AppIcons';

export interface OwnFoodSheetProps {
  visible: boolean;
  /** When set, edits this saved food instead of creating a new one. */
  editingFood?: SgFoodItem | null;
  onClose: () => void;
  onSubmit: (validated: ValidatedOwnFood, options: { saveToMyFoods: boolean; editingId?: string }) => void | Promise<void>;
}

export function OwnFoodSheet({ visible, editingFood = null, onClose, onSubmit }: OwnFoodSheetProps) {
  const insets = useSafeAreaInsets();
  const sheet = useSheetKeyboard();
  const isEditing = Boolean(editingFood);

  const [name, setName] = useState('');
  const [servingMode, setServingMode] = useState<ServingMode>('serving');
  const [calories, setCalories] = useState('');
  const [proteinG, setProteinG] = useState('');
  const [carbsG, setCarbsG] = useState('');
  const [fatG, setFatG] = useState('');
  const [gramsEaten, setGramsEaten] = useState('');
  const [servingGrams, setServingGrams] = useState('');
  const [saveToMyFoods, setSaveToMyFoods] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setSaving(false);
    if (editingFood) {
      const is100 = /^100\s*g$/i.test((editingFood.servingDesc ?? '').trim()) && editingFood.servingGrams === 100;
      setName(editingFood.name);
      setServingMode(is100 ? 'per_100g' : 'serving');
      setCalories(formatNumber(editingFood.calories));
      setProteinG(editingFood.proteinG > 0 ? formatNumber(editingFood.proteinG) : '');
      setCarbsG(editingFood.carbsG > 0 ? formatNumber(editingFood.carbsG) : '');
      setFatG(editingFood.fatG > 0 ? formatNumber(editingFood.fatG) : '');
      setGramsEaten('');
      setServingGrams(!is100 && editingFood.servingGrams > 0 ? formatNumber(editingFood.servingGrams) : '');
      setSaveToMyFoods(true);
    } else {
      setName('');
      setServingMode('serving');
      setCalories('');
      setProteinG('');
      setCarbsG('');
      setFatG('');
      setGramsEaten('');
      setServingGrams('');
      setSaveToMyFoods(true);
    }
  }, [visible, editingFood]);

  const preview = useMemo(() => {
    if (servingMode !== 'per_100g') return null;
    const g = parseLocaleNumber(gramsEaten);
    const kcal = parseLocaleNumber(calories);
    if (g === null || g <= 0 || kcal === null) return null;
    return {
      grams: g,
      ...per100gToServing(
        {
          calories: kcal,
          proteinG: parseLocaleNumber(proteinG) ?? 0,
          carbsG: parseLocaleNumber(carbsG) ?? 0,
          fatG: parseLocaleNumber(fatG) ?? 0,
        },
        g,
      ),
    };
  }, [servingMode, gramsEaten, calories, proteinG, carbsG, fatG]);

  const handleSubmit = async () => {
    const result = validateOwnFoodInput(
      { name, calories, proteinG, carbsG, fatG, servingMode, gramsEaten, servingGrams },
      { requireGramsEaten: !isEditing && servingMode === 'per_100g' },
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit(result.value, {
        saveToMyFoods: isEditing ? true : saveToMyFoods,
        editingId: editingFood?.id,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this food. Try again.');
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
    >
      <View style={[styles.root, { paddingTop: pageSheetTopInset(insets.top) }]} onLayout={sheet.onLayout}>
        <KeyboardAvoidingView style={styles.flex} behavior={modalKeyboardBehavior} keyboardVerticalOffset={sheet.keyboardVerticalOffset}>
          <View style={styles.header}>
            <Pressable
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityRole="button"
              accessibilityLabel="Close form"
            >
              <XIcon size={20} color={colors.ink} />
            </Pressable>
            <Text maxFontSizeMultiplier={1.3} style={styles.headerTitle}>
              {isEditing ? 'Edit food' : 'Enter calories yourself'}
            </Text>
            <View style={styles.headerSpacer} />
          </View>

          <ScrollView
            contentContainerStyle={[styles.body, { paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.lg }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {error ? (
              <View style={styles.errorBox} accessibilityRole="alert">
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text maxFontSizeMultiplier={1.3} style={styles.label}>Name *</Text>
              <TextInput
                value={name}
                onChangeText={(t) => {
                  setName(t);
                  if (error) setError(null);
                }}
                placeholder="e.g. Greek yogurt or protein shake"
                placeholderTextColor={colors.inkMuted}
                style={styles.input}
                autoFocus={!isEditing}
                returnKeyType="next"
                accessibilityLabel="Food name"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text maxFontSizeMultiplier={1.3} style={styles.label}>Label shows</Text>
              <View style={styles.modeRow}>
                {([
                  { id: 'serving', label: 'Per serving' },
                  { id: 'per_100g', label: 'Per 100 g' },
                ] as const).map((opt) => {
                  const active = servingMode === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => {
                        setServingMode(opt.id);
                        if (error) setError(null);
                      }}
                      android_ripple={androidRipple()}
                      style={[styles.modeBtn, active && styles.modeBtnActive]}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                    >
                      <Text maxFontSizeMultiplier={1.25} style={[styles.modeText, active && styles.modeTextActive]}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.rowTwo}>
              <View style={[styles.fieldGroup, styles.flex]}>
                <Text maxFontSizeMultiplier={1.3} style={styles.label}>
                  {servingMode === 'per_100g' ? 'Calories per 100 g *' : 'Calories *'}
                </Text>
                <TextInput
                  value={calories}
                  onChangeText={(t) => {
                    setCalories(t);
                    if (error) setError(null);
                  }}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  placeholder="0"
                  placeholderTextColor={colors.inkMuted}
                  style={[styles.input, styles.numInput]}
                  accessibilityLabel={servingMode === 'per_100g' ? 'Calories per 100 grams' : 'Calories'}
                />
              </View>

              {servingMode === 'serving' ? (
                <View style={[styles.fieldGroup, styles.flex]}>
                  <Text maxFontSizeMultiplier={1.3} style={styles.label}>Weight in g (optional)</Text>
                  <TextInput
                    value={servingGrams}
                    onChangeText={(t) => {
                      setServingGrams(t);
                      if (error) setError(null);
                    }}
                    keyboardType="decimal-pad"
                    returnKeyType="done"
                    placeholder="e.g. 150"
                    placeholderTextColor={colors.inkMuted}
                    style={[styles.input, styles.numInput]}
                    accessibilityLabel="Serving weight in grams, optional"
                  />
                </View>
              ) : null}
            </View>

            <View style={styles.rowThree}>
              <View style={[styles.fieldGroup, styles.flex]}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.label, { color: colors.protein }]}>Protein (g)</Text>
                <TextInput
                  value={proteinG}
                  onChangeText={(t) => {
                    setProteinG(t);
                    if (error) setError(null);
                  }}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  placeholder="0"
                  placeholderTextColor={colors.inkMuted}
                  style={[styles.input, styles.numInput]}
                  accessibilityLabel="Protein in grams"
                />
              </View>
              <View style={[styles.fieldGroup, styles.flex]}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.label, { color: colors.carbsDark }]}>Carbs (g)</Text>
                <TextInput
                  value={carbsG}
                  onChangeText={(t) => {
                    setCarbsG(t);
                    if (error) setError(null);
                  }}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  placeholder="0"
                  placeholderTextColor={colors.inkMuted}
                  style={[styles.input, styles.numInput]}
                  accessibilityLabel="Carbs in grams"
                />
              </View>
              <View style={[styles.fieldGroup, styles.flex]}>
                <Text maxFontSizeMultiplier={1.3} style={[styles.label, { color: colors.fatDark }]}>Fat (g)</Text>
                <TextInput
                  value={fatG}
                  onChangeText={(t) => {
                    setFatG(t);
                    if (error) setError(null);
                  }}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  placeholder="0"
                  placeholderTextColor={colors.inkMuted}
                  style={[styles.input, styles.numInput]}
                  accessibilityLabel="Fat in grams"
                />
              </View>
            </View>

            {servingMode === 'per_100g' && !isEditing ? (
              <View style={styles.eatenCard}>
                <Text maxFontSizeMultiplier={1.3} style={styles.label}>How much did you eat? (g) *</Text>
                <TextInput
                  value={gramsEaten}
                  onChangeText={(t) => {
                    setGramsEaten(t);
                    if (error) setError(null);
                  }}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  placeholder="e.g. 137.5"
                  placeholderTextColor={colors.inkMuted}
                  style={[styles.input, styles.numInput]}
                  accessibilityLabel="How many grams you ate"
                />
                {preview ? (
                  <Text maxFontSizeMultiplier={1.35} style={styles.previewText}>
                    {formatNumber(preview.grams)} g = {roundDisplay(preview.calories).toLocaleString('en-SG')} kcal · P {formatNumber(preview.proteinG, 1)}g · C {formatNumber(preview.carbsG, 1)}g · F {formatNumber(preview.fatG, 1)}g
                  </Text>
                ) : null}
              </View>
            ) : null}

            {!isEditing ? (
              <View style={styles.switchRow}>
                <View style={styles.flex}>
                  <Text maxFontSizeMultiplier={1.35} style={styles.switchTitle}>Save to My foods</Text>
                  <Text maxFontSizeMultiplier={1.3} style={styles.switchSub}>
                    Keep this for quick logging next time
                  </Text>
                </View>
                <Switch
                  value={saveToMyFoods}
                  onValueChange={setSaveToMyFoods}
                  trackColor={{ false: colors.borderStrong, true: colors.primary }}
                  thumbColor="#FFFFFF"
                  accessibilityLabel="Save to My foods"
                />
              </View>
            ) : (
              <Text maxFontSizeMultiplier={1.3} style={styles.note}>
                Editing this saved food won’t change meals you already logged.
              </Text>
            )}

            <Pressable
              onPress={() => void handleSubmit()}
              disabled={saving}
              style={({ pressed }) => [styles.submitBtn, saving && styles.dim, pressed && styles.pressed]}
              android_ripple={androidRipple('rgba(255,255,255,0.2)')}
              accessibilityRole="button"
            >
              <Text maxFontSizeMultiplier={1.3} style={styles.submitText}>
                {saving ? 'Saving…' : isEditing ? 'Save changes' : 'Add'}
              </Text>
            </Pressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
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
  body: { padding: spacing.lg, gap: spacing.lg },
  errorBox: { padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.danger },
  errorText: { fontSize: 14, lineHeight: 20, color: colors.danger, fontWeight: '600' },
  fieldGroup: { gap: 6 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.inkSecondary },
  input: {
    minHeight: 48,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    fontSize: 16,
    color: colors.ink,
  },
  numInput: { ...tabularNums },
  modeRow: { flexDirection: 'row', backgroundColor: colors.surfaceSubtle, borderRadius: radii.md, padding: 4 },
  modeBtn: { flex: 1, minHeight: 42, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  modeBtnActive: { backgroundColor: colors.surface, shadowColor: '#141311', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  modeText: { fontSize: 14, fontWeight: '600', color: colors.inkSecondary },
  modeTextActive: { color: colors.ink, fontWeight: '700' },
  rowTwo: { flexDirection: 'row', gap: spacing.sm },
  rowThree: { flexDirection: 'row', gap: spacing.sm },
  eatenCard: {
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  previewText: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.primaryDark, ...tabularNums },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  switchTitle: { fontSize: 15, fontWeight: '600', color: colors.ink },
  switchSub: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  note: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  submitBtn: {
    minHeight: 54,
    borderRadius: radii.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { fontSize: 17, fontWeight: '700', color: colors.inkInverse },
  dim: { opacity: 0.6 },
  pressed: { opacity: 0.78 },
});
