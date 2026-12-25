import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSheetKeyboard } from './useSheetKeyboard';
import type { MealItem } from '../types';
import {
  formatNumber,
  parseExactNutritionInput,
  type NutritionValues,
} from '../services/portionMath';
import { androidRipple, modalKeyboardBehavior, pageSheetTopInset } from '../theme/platform';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import { XIcon } from './AppIcons';

export interface EditItemNutritionSheetProps {
  item: MealItem | null;
  onClose: () => void;
  onSave: (itemId: string, values: NutritionValues) => void;
}

export function EditItemNutritionSheet({ item, onClose, onSave }: EditItemNutritionSheetProps) {
  const insets = useSafeAreaInsets();
  const sheet = useSheetKeyboard();
  const [calories, setCalories] = useState('');
  const [proteinG, setProteinG] = useState('');
  const [carbsG, setCarbsG] = useState('');
  const [fatG, setFatG] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    setCalories(formatNumber(item.calories));
    setProteinG(formatNumber(item.proteinG));
    setCarbsG(formatNumber(item.carbsG));
    setFatG(formatNumber(item.fatG));
    setError(null);
  }, [item]);

  const handleSave = () => {
    if (!item) return;
    const result = parseExactNutritionInput({ calories, proteinG, carbsG, fatG });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSave(item.id, result.value);
  };

  return (
    <Modal
      visible={Boolean(item)}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      {item ? (
        <View style={[styles.root, { paddingTop: pageSheetTopInset(insets.top) }]} onLayout={sheet.onLayout}>
          <KeyboardAvoidingView style={styles.flex} behavior={modalKeyboardBehavior} keyboardVerticalOffset={sheet.keyboardVerticalOffset}>
            <View style={styles.header}>
              <Pressable
                onPress={onClose}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel="Close nutrition editor"
              >
                <XIcon size={20} color={colors.ink} />
              </Pressable>
              <Text maxFontSizeMultiplier={1.3} style={styles.headerTitle}>Exact numbers</Text>
              <View style={styles.headerSpacer} />
            </View>

            <ScrollView
              contentContainerStyle={[styles.body, { paddingBottom: Math.max(insets.bottom, spacing.xl) + spacing.lg }]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text maxFontSizeMultiplier={1.45} style={styles.dishName}>{item.name}</Text>

              {error ? (
                <View style={styles.errorBox} accessibilityRole="alert">
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              <View style={styles.fieldGroup}>
                <Text maxFontSizeMultiplier={1.3} style={styles.label}>Calories (kcal)</Text>
                <TextInput
                  value={calories}
                  onChangeText={(t) => {
                    setCalories(t);
                    if (error) setError(null);
                  }}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  selectTextOnFocus
                  autoFocus
                  style={[styles.input, styles.kcalInput]}
                  accessibilityLabel="Exact calories"
                />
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
                    selectTextOnFocus
                    style={styles.input}
                    accessibilityLabel="Exact protein in grams"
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
                    selectTextOnFocus
                    style={styles.input}
                    accessibilityLabel="Exact carbs in grams"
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
                    selectTextOnFocus
                    style={styles.input}
                    accessibilityLabel="Exact fat in grams"
                  />
                </View>
              </View>

              <Text maxFontSizeMultiplier={1.3} style={styles.note}>
                Saved as entered by hand. Changing grams or split later will scale these numbers.
              </Text>

              <Pressable
                onPress={handleSave}
                style={({ pressed }) => [styles.saveBtn, pressed && styles.pressed]}
                android_ripple={androidRipple('rgba(255,255,255,0.2)')}
                accessibilityRole="button"
              >
                <Text maxFontSizeMultiplier={1.3} style={styles.saveText}>Save</Text>
              </Pressable>
            </ScrollView>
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
  body: { padding: spacing.lg, gap: spacing.lg },
  dishName: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: colors.ink },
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
    fontSize: 17,
    fontWeight: '600',
    color: colors.ink,
    ...tabularNums,
  },
  kcalInput: { fontSize: 24, fontWeight: '800', minHeight: 56 },
  rowThree: { flexDirection: 'row', gap: spacing.sm },
  note: { fontSize: 13, lineHeight: 19, color: colors.inkSecondary },
  saveBtn: {
    minHeight: 54,
    borderRadius: radii.lg,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { fontSize: 17, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.78 },
});
