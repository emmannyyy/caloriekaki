import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { KakiCelebration } from '../../../components/kaki';
import { formatDuration } from '../../../services/workoutEngine';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import { useKakiLook } from '../../journey';
import { BEST_NAMES, bestsOf, type BestKind, type RunVerdict } from '../engine/personalBests';
import type { RecordedRun } from '../types';

export const bestValue = (kind: BestKind, value: number) =>
  kind === 'longest' ? `${value.toFixed(2)} km` : formatDuration(value);

/** What this run did for the runner's own bests. Nothing at all when it wasn't one. */
export function RunBestsCard({ run, verdict, fresh }: { run: RecordedRun; verdict: RunVerdict; fresh: boolean }) {
  const look = useKakiLook();
  const bests = bestsOf(run);
  const { records, firsts, firstRun } = verdict;

  if (firstRun) {
    return (
      <View style={styles.card}>
        <Text style={styles.title} accessibilityRole="header">Your first recorded run</Text>
        <Text style={styles.text}>
          {bests.k1 ? `Your quickest kilometre was ${formatDuration(bests.k1)}. That’s the one to beat.` : 'From here on, your best times show up here.'}
        </Text>
      </View>
    );
  }
  if (records.length === 0 && firsts.length === 0) return null;

  const celebrate = fresh && records.length > 0;
  return (
    <View style={[styles.card, records.length > 0 && styles.record]}>
      {celebrate ? (
        <View style={styles.kaki}>
          <KakiCelebration size={168} pose="cheer" mood="proud" stage={look.stage} outfit={look.outfit} />
        </View>
      ) : null}
      {records.length > 0 ? (
        <Text style={[styles.title, celebrate && styles.centred]} accessibilityRole="header">
          {records.length > 1 ? 'New personal bests' : 'New personal best'}
        </Text>
      ) : null}
      {records.map(({ kind, value, previous }) => (
        <View key={kind} style={styles.row} accessible>
          <View style={styles.copy}>
            <Text style={styles.name}>{BEST_NAMES[kind]}</Text>
            <Text style={styles.text}>Before: {bestValue(kind, previous)}</Text>
          </View>
          <Text style={styles.value}>{bestValue(kind, value)}</Text>
        </View>
      ))}
      {firsts.map((kind) => (
        <Text key={kind} style={styles.text}>
          First {BEST_NAMES[kind].replace('Fastest ', '')} recorded here: {bestValue(kind, bests[kind as 'k1' | 'k3' | 'k5']!)}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  record: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  kaki: { alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '700', color: colors.ink },
  centred: { fontSize: 20, textAlign: 'center' },
  text: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary, ...tabularNums },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  copy: { flex: 1 },
  name: { fontSize: 15.5, fontWeight: '600', color: colors.ink },
  value: { fontSize: 20, fontWeight: '700', color: colors.primaryDark, ...tabularNums },
});
