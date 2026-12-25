import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SessionRunSummary, useSessionRecording } from '../../features/running/components/SessionRunSummary';
import { formatRunTime } from '../../services/ippt';
import { describeSet } from '../../services/trainProgress';
import { formatDuration } from '../../services/workoutEngine';
import { pageSheetTopInset } from '../../theme/platform';
import { colors, radii, spacing, tabularNums } from '../../theme/tokens';
import type { WorkoutSession } from '../../types';
import { XIcon } from '../AppIcons';
import { shortDate } from './Charts';

export function SessionSheet({
  session,
  openRunDirectly = false,
  onClose,
  onRepeat,
  onDelete,
}: {
  session: WorkoutSession | null;
  /** Opens the run summary straight away when a GPS recording exists. */
  openRunDirectly?: boolean;
  onClose: () => void;
  onRepeat: (session: WorkoutSession) => void;
  onDelete: (session: WorkoutSession) => void;
}) {
  const insets = useSafeAreaInsets();
  const recorded = useSessionRecording(session);
  const [runOpen, setRunOpen] = useState(false);
  useEffect(() => setRunOpen(false), [session?.id]);
  if (!session) return null;
  if (openRunDirectly && session.runMetrics) {
    if (recorded.run) {
      return (
        <SessionRunSummary
          run={recorded.run}
          all={recorded.all}
          onUpdated={recorded.reload}
          onDelete={() => onDelete(session)}
          onClose={onClose}
        />
      );
    }
    if (!recorded.checked) return null;
  }
  const run = session.runMetrics;
  const done = session.exercises.filter((entry) => entry.sets.some((set) => set.completed));
  const skipped = session.exercises.filter((entry) => !done.includes(entry));
  const avgHr = recorded.run ? recorded.run.body?.heart?.detail?.avg : run?.avgHr;
  const facts = [
    ['Time', run ? formatDuration(run.durationSec) : `${session.durationMin} min`],
    ['Burned', `${session.caloriesBurned} kcal`],
    ...(run ? [['Distance', `${run.distanceKm} km`], ['Pace', `${formatRunTime(run.paceSecPerKm)}/km`]] : []),
    ...(avgHr ? [['Average heart rate', `${avgHr} bpm`]] : []),
    ...(session.totalVolumeKg ? [['Lifted', `${Math.round(session.totalVolumeKg).toLocaleString('en-SG')} kg`]] : []),
    ...(session.f45Metrics ? [['Type', session.f45Metrics.classType]] : []),
    ...(session.ipptResult ? [['Score', `${session.ipptResult.totalPts}, ${session.ipptResult.award}`]] : []),
  ];

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.sheet, { paddingTop: pageSheetTopInset(insets.top) }]}>
        <View style={styles.head}>
          <View style={styles.headCopy}>
            <Text style={styles.title} numberOfLines={2}>{session.title}</Text>
            <Text style={styles.text}>
              {shortDate(session.dateKey)}
              {session.health ? ` · ${session.health.imported ? 'From' : 'Calories from'} ${session.health.source}` : ''}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xxl }]}>
          <View style={styles.facts}>
            {facts.map(([label, value]) => (
              <View key={label} style={styles.fact}>
                <Text style={styles.text}>{label}</Text>
                <Text style={styles.value}>{value}</Text>
              </View>
            ))}
          </View>

          {done.map((entry) => (
            <View key={entry.exerciseId} style={styles.exercise}>
              <Text style={styles.name}>{entry.name}</Text>
              <Text style={styles.sets}>
                {entry.sets.filter((set) => set.completed).map((set) => (set.durationSec || set.weightKg ? describeSet(set).replace('×', ' kg × ') : `${set.reps ?? 0} reps`)).join('   ')}
              </Text>
            </View>
          ))}
          {skipped.length > 0 ? <Text style={styles.text}>Skipped: {skipped.map((entry) => entry.name).join(', ')}</Text> : null}
          {(session.hyroxSplits ?? []).filter((split) => split.completed).map((split) => (
            <View key={split.station} style={styles.fact}>
              <Text style={styles.text}>{split.station}</Text>
              <Text style={styles.value}>{formatDuration(split.durationSec)}</Text>
            </View>
          ))}
          {session.notes ? <Text style={styles.text}>{session.notes}</Text> : null}

          {recorded.run ? (
            <Pressable onPress={() => setRunOpen(true)} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
              <Text style={styles.buttonText}>See map, splits and share</Text>
            </Pressable>
          ) : null}
          {session.exercises.length > 0 ? (
            <Pressable onPress={() => onRepeat(session)} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
              <Text style={styles.buttonText}>Do this workout again</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => onDelete(session)} style={styles.link} accessibilityRole="button">
            <Text style={styles.linkText}>Delete workout</Text>
          </Pressable>
        </ScrollView>
      </View>
      {runOpen && recorded.run ? (
        <SessionRunSummary run={recorded.run} all={recorded.all} onUpdated={recorded.reload} onClose={() => setRunOpen(false)} />
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.background },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.lg },
  headCopy: { flex: 1, gap: 2 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSubtle },
  body: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  text: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  facts: { gap: spacing.sm },
  fact: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
  value: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink, ...tabularNums },
  exercise: { gap: 3 },
  name: { fontSize: 16, lineHeight: 21, fontWeight: '600', color: colors.ink },
  sets: { fontSize: 15, lineHeight: 22, color: colors.inkSecondary, ...tabularNums },
  button: { minHeight: 50, borderRadius: radii.md, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '600', color: colors.danger },
  pressed: { opacity: 0.7 },
});
