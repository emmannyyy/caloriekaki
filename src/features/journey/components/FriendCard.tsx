import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { XIcon } from '../../../components/AppIcons';
import { Kaki } from '../../../components/kaki';
import { playTap } from '../../../services/feedback';
import { colors, radii, spacing } from '../../../theme/tokens';
import { useJourney } from '../look';

/** On Today for one day, at most every two weeks. Closing it is for good. */
export function FriendCard() {
  const { friendCard, openJourney } = useJourney();
  const { due, markShown, hide } = friendCard;
  useEffect(() => {
    if (due) markShown();
  }, [due, markShown]);
  if (!due) return null;
  return (
    <View style={styles.card} testID="friend-card">
      <Pressable
        onPress={() => openJourney('invite')}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Bring your friends. Friends who join with your code count towards a free month of Pro."
      >
        <Kaki face size={44} stage="pup" />
        <View style={styles.copy}>
          <Text maxFontSizeMultiplier={1.5} style={styles.title}>Bring your friends</Text>
          <Text maxFontSizeMultiplier={1.5} style={styles.text}>Friends who join with your code count towards a free month of Pro.</Text>
        </View>
      </Pressable>
      <Pressable
        onPress={() => {
          playTap();
          hide();
        }}
        hitSlop={12}
        style={styles.close}
        accessibilityRole="button"
        accessibilityLabel="Hide this card for good"
      >
        <XIcon size={15} color={colors.inkMuted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.lg, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.ink },
  text: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
});
