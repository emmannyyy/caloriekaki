import { Pressable, StyleSheet, Text } from 'react-native';
import { ClamIcon } from '../../../components/kaki';
import { colors, radii, shadows, tabularNums } from '../../../theme/tokens';
import { useJourney } from '../look';

/** Compact clam currency pill next to StreakPill on Today. Opens Kaki's Shop. */
export function ClamPill() {
  const { clams, openJourney } = useJourney();
  const balance = clams.balance;
  return (
    <Pressable
      onPress={() => openJourney('shop')}
      hitSlop={{ top: 10, bottom: 10, left: 4, right: 3 }}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${balance.toLocaleString('en-SG')} clams. Open Kaki's shop`}
    >
      <ClamIcon size={14} />
      <Text maxFontSizeMultiplier={1.15} style={styles.text} numberOfLines={1}>
        {balance.toLocaleString('en-SG')}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minWidth: 46,
    minHeight: 28,
    paddingHorizontal: 9,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.carbsBorder,
    backgroundColor: colors.carbsSoft,
    ...shadows.soft,
  },
  text: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.carbsDark,
    ...tabularNums,
  },
  pressed: { opacity: 0.7 },
});
