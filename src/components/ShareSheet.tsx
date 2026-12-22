import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, KeyboardAvoidingView, Platform } from 'react-native';
import { numberPadDone, NumberPadDone } from './NumberPadDone';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatShare, shareOf, wholeOf } from '../services/sharing';
import { colors, radii, spacing, tabularNums } from '../theme/tokens';
import type { MealItem } from '../types';
import { MinusIcon, PlusIcon, XIcon } from './AppIcons';

export interface ShareSheetProps {
  visible: boolean;
  items: MealItem[];
  onClose: () => void;
  onApply: (shares: Record<string, number>) => void;
}

const STEP = 0.05;
const clamp = (value: number) => Math.min(1, Math.max(0, Math.round(value * 1000) / 1000));

function Stepper({ label, value, onLess, onMore, children }: { label: string; value?: string; onLess: () => void; onMore: () => void; children?: React.ReactNode }) {
  return (
    <View style={styles.stepper}>
      <Pressable onPress={onLess} style={styles.stepBtn} hitSlop={4} accessibilityRole="button" accessibilityLabel={`Less: ${label}`}>
        <MinusIcon size={16} color={colors.ink} />
      </Pressable>
      {children ?? <Text maxFontSizeMultiplier={1.3} style={styles.stepValue}>{value}</Text>}
      <Pressable onPress={onMore} style={styles.stepBtn} hitSlop={4} accessibilityRole="button" accessibilityLabel={`More: ${label}`}>
        <PlusIcon size={16} color={colors.ink} />
      </Pressable>
    </View>
  );
}

/** Splits a group meal: equally by people, by any percentage, or dish by dish. */
export function ShareSheet({ visible, items, onClose, onApply }: ShareSheetProps) {
  const insets = useSafeAreaInsets();
  const [people, setPeople] = useState(2);
  const [overall, setOverall] = useState(0.5);
  const [shares, setShares] = useState<Record<string, number>>({});
  const [percentText, setPercentText] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const current = items.map(shareOf);
    const untouched = current.every((share) => share === 1);
    const start = untouched ? 0.5 : current[0] ?? 0.5;
    setOverall(start);
    setPeople(start > 0 ? Math.min(20, Math.max(2, Math.round(1 / start))) : 2);
    setShares(Object.fromEntries(items.map((item, index) => [item.id, untouched ? 0.5 : current[index]])));
    setPercentText(null);
    // Only when opened; edits in the sheet must not be reset by re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const setAll = (share: number) => {
    setOverall(clamp(share));
    setShares(Object.fromEntries(items.map((item) => [item.id, clamp(share)])));
  };
  const setPeopleCount = (count: number) => {
    const next = Math.min(20, Math.max(2, count));
    setPeople(next);
    setAll(1 / next);
  };
  const total = items.reduce((sum, item) => sum + wholeOf(item).calories, 0);
  const mine = items.reduce((sum, item) => sum + wholeOf(item).calories * (shares[item.id] ?? 1), 0);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
          <View style={styles.head}>
            <Text style={styles.title}>Split this meal</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            <View style={styles.card}>
              <View style={styles.row}>
                <Text style={styles.label}>People sharing</Text>
                <Stepper label="people" value={String(people)} onLess={() => setPeopleCount(people - 1)} onMore={() => setPeopleCount(people + 1)} />
              </View>
              <View style={[styles.row, styles.divider]}>
                <Text style={styles.label}>My share</Text>
                <Stepper label="my share" onLess={() => setAll(overall - STEP)} onMore={() => setAll(overall + STEP)}>
                  <TextInput
                    value={percentText ?? formatShare(overall)}
                    onFocus={() => setPercentText(String(Math.round(overall * 100)))}
                    onChangeText={(text) => {
                      const digits = text.replace(/\D/g, '');
                      setPercentText(digits);
                      if (digits) setAll(Number(digits) / 100);
                    }}
                    onBlur={() => setPercentText(null)}
                    keyboardType="number-pad"
                    inputAccessoryViewID={numberPadDone('share')}
                    returnKeyType="done"
                    selectTextOnFocus
                    maxLength={4}
                    maxFontSizeMultiplier={1.3}
                    style={styles.stepValue}
                    accessibilityLabel="My share in percent"
                  />
                </Stepper>
              </View>
            </View>

            {items.length > 1 ? (
              <>
                <Text style={styles.heading}>Had more of something?</Text>
                <View style={styles.card}>
                  {items.map((item, index) => {
                    const share = shares[item.id] ?? 1;
                    return (
                      <View key={item.id} style={[styles.row, index > 0 && styles.divider]}>
                        <View style={styles.copy}>
                          <Text style={[styles.dish, share === 0 && styles.none]}>{item.name}</Text>
                          <Text style={styles.sub}>
                            {share === 0 ? 'Didn’t have any' : `${Math.round(wholeOf(item).calories * share)} of ${Math.round(wholeOf(item).calories)} kcal`}
                          </Text>
                        </View>
                        <Stepper
                          label={item.name}
                          value={formatShare(share)}
                          onLess={() => setShares({ ...shares, [item.id]: clamp(share - STEP) })}
                          onMore={() => setShares({ ...shares, [item.id]: clamp(share + STEP) })}
                        />
                      </View>
                    );
                  })}
                </View>
              </>
            ) : null}
          </ScrollView>

          <Pressable
            onPress={() => onApply(shares)}
            style={({ pressed }) => [styles.done, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.doneText}>
              Count {Math.round(mine).toLocaleString('en-SG')} of {Math.round(total).toLocaleString('en-SG')} kcal
            </Text>
          </Pressable>
        </View>
        <NumberPadDone screen="share" />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrimMedium },
  sheet: { maxHeight: '88%', backgroundColor: colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: spacing.xl, paddingHorizontal: spacing.xl, gap: spacing.lg },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  title: { flex: 1, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceSubtle, alignItems: 'center', justifyContent: 'center' },
  body: { gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.md },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  label: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.ink },
  heading: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.ink, marginTop: spacing.sm },
  copy: { flex: 1, gap: 2 },
  dish: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  none: { color: colors.inkMuted },
  sub: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary, ...tabularNums },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceSubtle, borderRadius: 22 },
  stepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepValue: { minWidth: 50, textAlign: 'center', fontSize: 16, fontWeight: '700', color: colors.ink, padding: 0, ...tabularNums },
  done: { minHeight: 52, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  doneText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse, ...tabularNums },
  pressed: { opacity: 0.85 },
});
