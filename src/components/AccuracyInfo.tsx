import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHoldCelebrations } from '../features/journey/hold';
import { colors, radii, spacing } from '../theme/tokens';
import { BarcodeIcon, CameraIcon, SearchIcon, XIcon } from './AppIcons';

export interface AccuracyInfoProps {
  visible: boolean;
  onClose: () => void;
  onBarcode: () => void;
  onSearch: () => void;
}

const TIPS = [
  'Fit the whole plate in, with a spoon or chopsticks beside it for size.',
  'Shoot from slightly above, in good light, before you start eating.',
  'Say what a photo can’t show: “fried in oil”, “kosong”, “half the rice”.',
  'Check the grams. Portion size is the most common mistake.',
];

/** Opened from an info button; explains how far to trust each way of logging. */
export function AccuracyInfo({ visible, onClose, onBarcode, onSearch }: AccuracyInfoProps) {
  const insets = useSafeAreaInsets();
  useHoldCelebrations(visible);
  const ways = [
    {
      title: 'Scan the barcode',
      tag: 'Most accurate',
      text: 'Uses the nutrition label. Best for anything in a packet, can or bottle.',
      icon: <BarcodeIcon size={22} color={colors.protein} />,
      onPress: onBarcode,
    },
    {
      title: 'Search for the dish',
      tag: 'Very good',
      text: 'Uses published HPB and restaurant numbers. Dishes marked “Estimate” are worked out from typical ingredients.',
      icon: <SearchIcon size={22} color={colors.protein} />,
      onPress: onSearch,
    },
    {
      title: 'Snap a photo',
      tag: 'Good estimate',
      text: 'Fastest. In our tests on weighed meals, photos were about 26% off on average, so a 600 kcal meal might show as 440 or 760.',
      icon: <CameraIcon size={22} color={colors.carbs} />,
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
          <View style={styles.head}>
            <Text style={styles.title}>How accurate is this?</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            <View style={styles.ways}>
              {ways.map((way, index) => (
                <Pressable
                  key={way.title}
                  onPress={way.onPress}
                  disabled={!way.onPress}
                  style={({ pressed }) => [styles.way, index > 0 && styles.divider, pressed && styles.pressed]}
                  accessibilityRole={way.onPress ? 'button' : undefined}
                >
                  {way.icon}
                  <View style={styles.copy}>
                    <Text style={styles.wayTitle}>
                      {way.title} <Text style={styles.tag}>· {way.tag}</Text>
                    </Text>
                    <Text style={styles.text}>{way.text}</Text>
                    {way.onPress ? <Text style={styles.link}>Use this instead</Text> : null}
                  </View>
                </Pressable>
              ))}
            </View>

            <Text style={styles.heading}>Get a better photo estimate</Text>
            {TIPS.map((tip) => (
              <View key={tip} style={styles.tip}>
                <View style={styles.dot} />
                <Text style={styles.text}>{tip}</Text>
              </View>
            ))}

            <Text style={styles.heading}>What a photo can’t see</Text>
            <Text style={styles.text}>
              Oil, sugar, sauces mixed in, and food hidden underneath. That’s why you get a likely range. For tracking
              progress, logging every day matters more than any single number.
            </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrimMedium },
  sheet: { maxHeight: '88%', backgroundColor: colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: spacing.xl, paddingHorizontal: spacing.xl },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginBottom: spacing.lg },
  title: { flex: 1, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceSubtle, alignItems: 'center', justifyContent: 'center' },
  body: { gap: spacing.sm, paddingBottom: spacing.lg },
  ways: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.lg },
  way: { flexDirection: 'row', gap: spacing.md, paddingVertical: spacing.lg },
  divider: { borderTopWidth: 1, borderTopColor: colors.divider },
  copy: { flex: 1, gap: 3 },
  wayTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.ink },
  tag: { fontWeight: '500', color: colors.inkSecondary },
  text: { flexShrink: 1, fontSize: 15, lineHeight: 21, color: colors.inkSecondary },
  link: { fontSize: 15, lineHeight: 22, fontWeight: '600', color: colors.primaryDark },
  heading: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.ink, marginTop: spacing.md },
  tip: { flexDirection: 'row', gap: spacing.md },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 8, backgroundColor: colors.primary },
  pressed: { opacity: 0.65 },
});
