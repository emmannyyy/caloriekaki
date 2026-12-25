import { StyleSheet, Text, View } from 'react-native';
import { OtterMark } from '../../../components/AppIcons';
export { AchievementBadge, ClamIcon, Kaki, MilestoneBadge, type MilestoneDays } from '../../../components/kaki';

export function OtterMarkBadge({
  inviteCode,
  inverse = false,
}: {
  inviteCode?: string | null;
  inverse?: boolean;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.brand}>
        <OtterMark size={22} />
        <Text allowFontScaling={false} style={[styles.name, inverse && styles.nameInv]}>
          Otterly Fit
        </Text>
      </View>
      {inviteCode ? (
        <View style={[styles.codePill, inverse && styles.codePillInv]}>
          <Text allowFontScaling={false} style={[styles.codeText, inverse && styles.codeTextInv]}>
            Code: {inviteCode}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 15, fontWeight: '800', color: '#141311', letterSpacing: -0.2 },
  nameInv: { color: '#FFFFFF' },
  codePill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: '#F6F3EE',
    borderWidth: 1,
    borderColor: '#EAE5DC',
  },
  codePillInv: { backgroundColor: 'rgba(255,255,255,0.2)', borderColor: 'rgba(255,255,255,0.4)' },
  codeText: { fontSize: 12, fontWeight: '800', color: '#B83B14', letterSpacing: 0.5 },
  codeTextInv: { color: '#FFFFFF' },
});
