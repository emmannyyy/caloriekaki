import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { formatRunTime } from '../../../services/ippt';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import type { RunKmSplit } from '../types';

export function SplitsChart({ splits }: { splits: readonly RunKmSplit[] }) {
  if (splits.length === 0) {
    return (
      <Text style={styles.empty}>Run at least 100 m to see kilometre splits.</Text>
    );
  }

  const paces = splits.map((s) => s.paceSecPerKm).filter((p) => p > 0);
  const fastest = Math.min(...paces);
  const slowest = Math.max(...paces);
  const fullPaces = splits.filter((s) => !s.partial && s.paceSecPerKm > 0).map((s) => s.paceSecPerKm);
  const bestFull = fullPaces.length > 0 ? Math.min(...fullPaces) : fastest;
  const span = Math.max(20, slowest - fastest);

  return (
    <View style={styles.list}>
      <View style={styles.headRow}>
        <Text style={styles.headCol}>KM</Text>
        <Text style={styles.headPace}>PACE</Text>
      </View>
      {splits.map((split) => {
        const isFastest = !split.partial && split.paceSecPerKm === bestFull;
        // Faster splits render wider bars (strava-style intuitive speed visual).
        const widthPct =
          paces.length <= 1
            ? 82
            : 45 + ((slowest - split.paceSecPerKm) / span) * 52;
        const label = split.partial
          ? `${(split.distanceM / 1000).toFixed(2)} km`
          : `${split.km}`;
        return (
          <View
            key={`${split.km}-${split.distanceM}`}
            style={styles.row}
            accessible
            accessibilityLabel={`Split ${label}, pace ${formatRunTime(split.paceSecPerKm)} per kilometre`}
          >
            <Text style={styles.kmLabel} numberOfLines={1}>
              {label}
            </Text>
            <View style={styles.track}>
              <View
                style={[
                  styles.bar,
                  { width: `${Math.max(20, Math.min(100, widthPct))}%` },
                  isFastest && styles.barFast,
                  split.partial && styles.barPartial,
                ]}
              />
            </View>
            <Text style={[styles.paceLabel, isFastest && styles.paceFast]}>
              {formatRunTime(split.paceSecPerKm)}/km
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  empty: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  headRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 2,
  },
  headCol: { fontSize: 11, fontWeight: '700', letterSpacing: 0.7, color: colors.inkMuted },
  headPace: { fontSize: 11, fontWeight: '700', letterSpacing: 0.7, color: colors.inkMuted },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 28,
  },
  kmLabel: {
    minWidth: 50,
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.ink,
    ...tabularNums,
  },
  track: {
    flex: 1,
    height: 12,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    overflow: 'hidden',
  },
  bar: {
    height: 12,
    borderRadius: radii.pill,
    backgroundColor: '#E8A58D',
  },
  barFast: {
    backgroundColor: colors.primary,
  },
  barPartial: {
    backgroundColor: colors.borderStrong,
  },
  paceLabel: {
    minWidth: 66,
    textAlign: 'right',
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  paceFast: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
});
