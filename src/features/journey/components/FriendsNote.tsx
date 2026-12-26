import { StyleSheet, Text } from 'react-native';
import { colors } from '../../../theme/tokens';
import { canEarnMonths } from '../friends';
import { useJourney } from '../look';

/** One line under a share button, for people who have a code and can still earn a month. */
export function FriendsNote() {
  const { referralStatus } = useJourney();
  if (!referralStatus?.code || !canEarnMonths(referralStatus)) return null;
  return (
    <Text maxFontSizeMultiplier={1.4} style={styles.text}>
      Friends who join with your code count towards a free month
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary, textAlign: 'center' },
});
