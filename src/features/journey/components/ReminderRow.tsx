import { StyleSheet, Switch, Text, View } from 'react-native';
import { useApp } from '../../../context/AppContext';
import { playTap } from '../../../services/feedback';
import { colors, spacing } from '../../../theme/tokens';
import { useJourney } from '../look';
import { eveningMinutes } from '../reminders';

/** The evening check-in switch, for the reminder list in Profile. */
export function ReminderRow() {
  const { goals } = useApp();
  const { remindersOn, setReminders } = useJourney();
  const minutes = eveningMinutes(goals.reminders);
  const time = `${Math.floor(minutes / 60) - 12}:${String(minutes % 60).padStart(2, '0')} PM`;
  return (
    <View style={styles.row}>
      <View style={styles.copy}>
        <Text style={styles.title}>Evening check-in</Text>
        <Text style={styles.sub}>{time}, only if nothing’s logged that day. A quick hello if you’ve been away.</Text>
      </View>
      <Switch
        value={remindersOn}
        onValueChange={(on) => {
          playTap();
          void setReminders(on);
        }}
        accessibilityLabel="Evening check-in"
        trackColor={{ false: colors.borderStrong, true: colors.primary }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, paddingTop: spacing.md, marginTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider },
  copy: { flex: 1, gap: 2 },
  title: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  sub: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary },
});
