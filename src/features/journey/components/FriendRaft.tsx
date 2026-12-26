import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Kaki, type KakiOutfit, type KakiStage } from '../../../components/kaki';
import { colors, radii, spacing } from '../../../theme/tokens';
import type { Raft } from '../friends';

/** So the crew doesn't look like one otter five times. */
const CREW: ReadonlyArray<{ stage: KakiStage; outfit?: KakiOutfit }> = [
  { stage: 'athlete' },
  { stage: 'pup' },
  { stage: 'athlete', outfit: 'cap' },
  { stage: 'paddler' },
  { stage: 'athlete', outfit: 'bucket_hat' },
];

const WAVE = `M0 9${'q7 -9 14 0t14 0'.repeat(14)}V60H0Z`;

/** Otters floating together, one spot for each friend. The words are read out with it. */
export function FriendRaft({ raft }: { raft: Raft }) {
  const { width } = useWindowDimensions();
  // The page and this card each have a margin on both sides.
  const size = Math.max(36, Math.min(58, Math.floor((Math.min(width, 420) - spacing.lg * 4) / raft.spots) - 5));
  return (
    <View style={styles.wrap} accessible accessibilityRole="image" accessibilityLabel={raft.line} testID="friend-raft">
      <View style={styles.sea}>
        <View style={styles.row}>
          {Array.from({ length: raft.spots }, (_, index) => {
            const here = index < raft.filled;
            const look = CREW[index % CREW.length];
            return (
              <View
                key={index}
                style={[styles.spot, { width: size, height: size, borderRadius: size / 2, marginTop: index % 2 ? 10 : 0 }, !here && styles.empty]}
              >
                <View style={here ? null : styles.faint}>
                  <Kaki face size={here ? size : size - 12} stage={here ? look.stage : 'athlete'} outfit={here ? look.outfit : undefined} silhouette={!here} />
                </View>
              </View>
            );
          })}
        </View>
        <Svg width="100%" height={30} viewBox="0 0 392 30" preserveAspectRatio="xMidYMin slice" style={styles.water}>
          <Path d={WAVE} fill="#58B4F0" />
          <Path d={WAVE} fill="#2368C4" opacity={0.35} transform="translate(-10 9)" />
        </Svg>
      </View>
      <Text maxFontSizeMultiplier={1.6} style={styles.line}>{raft.line}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', gap: spacing.md },
  sea: { borderRadius: radii.lg, overflow: 'hidden', backgroundColor: '#E6F5FD', paddingTop: spacing.lg },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 4, marginBottom: -12 },
  spot: { alignItems: 'center', justifyContent: 'center' },
  empty: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#7FB4D6' },
  faint: { opacity: 0.22 },
  water: { opacity: 0.94 },
  line: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: colors.ink, textAlign: 'center' },
});
