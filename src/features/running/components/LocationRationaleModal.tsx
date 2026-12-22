import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ShieldIcon, XIcon } from '../../../components/AppIcons';
import { colors, radii, spacing } from '../../../theme/tokens';

export interface LocationRationaleModalProps {
  visible: boolean;
  mode: 'ask' | 'denied';
  purpose: string;
  onAllow: () => void;
  onOpenSettings: () => void;
  onCancel: () => void;
}

/**
 * Plain-English explanation shown before asking iOS for while-in-use location,
 * and when permission has been denied.
 */
export function LocationRationaleModal({
  visible,
  mode,
  purpose,
  onAllow,
  onOpenSettings,
  onCancel,
}: LocationRationaleModalProps) {
  const denied = mode === 'denied';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.head}>
            <View style={styles.iconWrap}>
              <ShieldIcon size={20} color={colors.protein} />
            </View>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={styles.closeBtn}
            >
              <XIcon size={18} color={colors.ink} />
            </Pressable>
          </View>

          <Text style={styles.title}>
            {denied ? 'Location is turned off' : 'Allow location while using the app'}
          </Text>
          <Text style={styles.body}>
            {denied
              ? 'You can keep browsing every route and reading the weather without location. Turn on While Using the App in Settings to sort by distance or record a run.'
              : `${purpose} CalorieKaki only asks for while-in-use access. Your location and run paths stay on your phone.`}
          </Text>

          <View style={styles.actions}>
            {denied ? (
              <Pressable
                onPress={onOpenSettings}
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <Text style={styles.primaryText}>Open Settings</Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={onAllow}
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <Text style={styles.primaryText}>Continue</Text>
              </Pressable>
            )}
            <Pressable
              onPress={onCancel}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryText}>
                {denied ? 'Keep browsing without it' : 'Not now'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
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
  backdrop: {
    flex: 1,
    backgroundColor: colors.scrimMedium,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: spacing.xl,
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    backgroundColor: colors.proteinSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.inkSecondary,
  },
  actions: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  primaryText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.inkInverse,
  },
  secondaryBtn: {
    minHeight: 44,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  secondaryText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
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
