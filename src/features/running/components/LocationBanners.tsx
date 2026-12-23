import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing } from '../../../theme/tokens';
import type { LocationAccess } from '../services/useLocationAccess';
import { LocateIcon } from './RunIcons';

/** Says what location is for and turns it on in one tap. Shown on the map, never as a pop-up. */
export function TurnOnLocationCard({ access, onTurnOn }: { access: LocationAccess; onTurnOn: () => void }) {
  if (access === 'granted' || access === 'checking') return null;
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <LocateIcon size={20} color={colors.fat} />
        <Text style={styles.cardTitle}>Turn on location to run</Text>
      </View>
      <Text style={styles.cardText}>
        See where you are, how to get to the start, and your distance and pace. It stays on your phone.
      </Text>
      <Pressable
        onPress={onTurnOn}
        style={({ pressed }) => [styles.cardBtn, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        <Text style={styles.cardBtnText}>{access === 'ask' ? 'Turn on location' : 'Open Settings'}</Text>
      </Pressable>
    </View>
  );
}

/** Calm inline banner shown when iOS Precise Location is turned off. */
export function ApproximateAccuracyBanner({ onOpenSettings }: { onOpenSettings: () => void }) {
  return (
    <View style={styles.banner}>
      <View style={styles.bannerCopy}>
        <Text style={styles.bannerTitle}>Approximate location is on</Text>
        <Text style={styles.bannerText}>
          Distance and pace may be off. Turn on Precise Location in Settings for GPS accuracy.
        </Text>
      </View>
      <Pressable
        onPress={onOpenSettings}
        style={({ pressed }) => [styles.bannerBtn, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        <Text style={styles.bannerBtnText}>Settings</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radii.md, backgroundColor: colors.fatSoft, padding: spacing.md, gap: spacing.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.ink },
  cardText: { fontSize: 14, lineHeight: 19, color: colors.inkSecondary },
  cardBtn: {
    minHeight: 46,
    borderRadius: radii.pill,
    backgroundColor: colors.fat,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBtnText: { fontSize: 15.5, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.72 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.warningSoft,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    padding: spacing.md,
  },
  bannerCopy: { flex: 1, gap: 2 },
  bannerTitle: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.carbsDark },
  bannerText: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
  bannerBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    justifyContent: 'center',
  },
  bannerBtnText: { fontSize: 13, fontWeight: '700', color: colors.carbsDark },
});
