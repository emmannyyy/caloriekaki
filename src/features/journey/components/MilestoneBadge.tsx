import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { colors, tabularNums } from '../../../theme/tokens';

/** A streak medal. Locked ones are grey. Swappable for the drawn set: same props. */
export function MilestoneBadge({ days, size, locked = false }: { days: number; size: number; locked?: boolean }) {
  const ribbon = locked ? colors.borderStrong : colors.primaryDark;
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Path d="M20 38L14 61L25 56L32 62L39 56L50 61L44 38Z" fill={ribbon} />
        <Circle cx={32} cy={27} r={25} fill={locked ? colors.surfaceSubtle : colors.primary} />
        <Circle cx={32} cy={27} r={19.5} fill={locked ? colors.surface : colors.primarySoft} />
      </Svg>
      <View style={[styles.number, { height: size * 0.84 }]}>
        <Text
          allowFontScaling={false}
          style={[styles.text, { fontSize: size * (days > 99 ? 0.23 : 0.3), color: locked ? colors.inkMuted : colors.primaryDark }]}
        >
          {days}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  number: { position: 'absolute', left: 0, right: 0, top: 0, alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '800', letterSpacing: -0.5, ...tabularNums },
});
