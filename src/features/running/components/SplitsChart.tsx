import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatRunTime } from '../../../services/ippt';
import { formatDuration } from '../../../services/workoutEngine';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import type { RunKmSplit } from '../types';

/** GPS is only good to a few metres, so a pace over less than this would be mostly error. */
const MIN_PACE_M = 100;

const metres = (split: RunKmSplit) => Math.round(split.distanceM / 10) * 10;

/** Pace per kilometre, with average heart rate beside it when a watch measured one. */
export function SplitsChart({ splits, heart }: { splits: readonly RunKmSplit[]; heart?: ReadonlyArray<number | null> }) {
  if (splits.length === 0) {
    return <Text style={styles.empty}>Run at least 100 m to see kilometre splits.</Text>;
  }

  const whole = splits.filter((s) => !s.partial);
  const rows = splits.filter((s) => !s.partial || s.distanceM >= MIN_PACE_M);
  const rest = splits.find((s) => s.partial);
  const paces = rows.map((s) => s.paceSecPerKm);
  const fastest = Math.min(...paces);
  const slowest = Math.max(...paces);
  const best = whole.length > 1 ? Math.min(...whole.map((s) => s.paceSecPerKm)) : null;
  const span = Math.max(20, slowest - fastest);
  const showHeart = Boolean(heart?.some((bpm) => bpm !== null));

  return (
    <View style={styles.list}>
      <View style={styles.row} accessible={false}>
        <Text style={[styles.head, styles.km]}>KM</Text>
        <View style={styles.flex} />
        {showHeart ? <Text style={[styles.head, styles.heart]}>BPM</Text> : null}
        <Text style={[styles.head, styles.pace]}>PACE</Text>
      </View>
      {rows.map((split) => {
        const isBest = !split.partial && split.paceSecPerKm === best;
        const label = split.partial ? `${metres(split)} m` : `${split.km}`;
        const bpm = heart?.[splits.indexOf(split)] ?? null;
        // Faster is longer.
        const width = paces.length === 1 ? 82 : 45 + ((slowest - split.paceSecPerKm) / span) * 52;
        return (
          <View
            key={split.km}
            style={styles.row}
            accessible
            accessibilityLabel={`${split.partial ? `Last ${label}` : `Kilometre ${label}`}, pace ${formatRunTime(split.paceSecPerKm)} per kilometre${isBest ? ', your fastest' : ''}${bpm ? `, ${bpm} beats a minute` : ''}`}
          >
            <Text style={[styles.text, styles.km]} numberOfLines={1}>{label}</Text>
            <View style={styles.track}>
              <View style={[styles.bar, { width: `${width}%` }, isBest && styles.barBest, split.partial && styles.barPart]} />
            </View>
            {showHeart ? <Text style={[styles.text, styles.heart]}>{bpm ?? '–'}</Text> : null}
            <Text style={[styles.text, styles.pace, isBest && styles.best]}>{formatRunTime(split.paceSecPerKm)}/km</Text>
          </View>
        );
      })}
      {rest && whole.length > 0 ? (
        <Text style={styles.note}>
          The last {metres(rest)} m took {formatDuration(rest.durationSec)}.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  flex: { flex: 1 },
  empty: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 28 },
  head: { fontSize: 11, fontWeight: '700', letterSpacing: 0.7, color: colors.inkMuted },
  text: { fontSize: 13.5, fontWeight: '600', color: colors.inkSecondary, ...tabularNums },
  km: { minWidth: 46, color: colors.ink },
  heart: { minWidth: 34, textAlign: 'right' },
  pace: { minWidth: 66, textAlign: 'right' },
  best: { color: colors.primaryDark, fontWeight: '700' },
  track: { flex: 1, height: 12, borderRadius: radii.pill, backgroundColor: colors.surfaceSubtle, overflow: 'hidden' },
  bar: { height: 12, borderRadius: radii.pill, backgroundColor: '#E8A58D' },
  barBest: { backgroundColor: colors.primary },
  barPart: { backgroundColor: colors.borderStrong },
  note: { fontSize: 13, lineHeight: 19, color: colors.inkSecondary, ...tabularNums },
});
