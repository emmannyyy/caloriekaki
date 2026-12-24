import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MyKaki } from '../../features/journey';
import { formatRunTime } from '../../services/ippt';
import { playTap } from '../../services/feedback';
import {
  exerciseProgress,
  personalBests,
  runHistory,
  weeklyMuscleSets,
  weeklyTotals,
  weeksInARow,
  WEEKLY_SET_TARGET,
  type ExerciseProgress,
} from '../../services/trainProgress';
import { colors, radii, spacing, tabularNums } from '../../theme/tokens';
import type { WorkoutSession } from '../../types';
import { shortDate, TrendLine, WeekBars } from './Charts';

const amount = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

function valueText(item: ExerciseProgress, value: number): string {
  return item.unit === 'kg' ? `${amount(value)} kg` : item.unit === 's' ? `${value}s` : `${value} reps`;
}

export function ProgressView({ sessions, todayKey, weeklyGoal }: { sessions: WorkoutSession[]; todayKey: string; weeklyGoal: number }) {
  const weeks = useMemo(() => weeklyTotals(sessions, todayKey), [sessions, todayKey]);
  const lifts = useMemo(() => exerciseProgress(sessions), [sessions]);
  const bests = useMemo(() => personalBests(lifts), [lifts]);
  const muscles = useMemo(() => weeklyMuscleSets(sessions, todayKey), [sessions, todayKey]);
  const runs = useMemo(() => runHistory(sessions), [sessions]);
  const ippt = useMemo(
    () => sessions.filter((s) => s.ipptResult).sort((a, b) => a.loggedAt.localeCompare(b.loggedAt)),
    [sessions],
  );
  const [pickedLift, setPickedLift] = useState<string | null>(null);
  const [showAllLifts, setShowAllLifts] = useState(false);
  const lift = lifts.find((item) => item.exerciseId === pickedLift) ?? lifts[0];
  const streak = weeksInARow(weeks, weeklyGoal);
  const liftedSets = muscles.reduce((sum, item) => sum + item.sets, 0);
  const longest = runs.reduce((max, run) => Math.max(max, run.distanceKm), 0);

  if (sessions.length === 0) {
    return (
      <View style={[styles.card, styles.empty]}>
        <MyKaki size={120} pose="run" animated rest={8} />
        <Text style={styles.title}>Your progress starts with one workout</Text>
        <Text style={[styles.text, styles.centred]}>Log a session or connect your watch. Your weekly activity, strength and running charts will build up here.</Text>
      </View>
    );
  }

  return (
    <View style={styles.stack}>
      <View style={styles.card}>
        <Text style={styles.title}>Workouts per week</Text>
        <Text style={styles.text}>
          {streak >= 2
            ? `${streak} weeks in a row at your goal of ${weeklyGoal}.`
            : `The line marks your goal of ${weeklyGoal} a week.`}
        </Text>
        <WeekBars
          goal={weeklyGoal}
          data={weeks.map((week) => ({
            key: week.weekStart,
            value: week.workouts,
            detail: `Week of ${shortDate(week.weekStart)}: ${week.workouts} ${week.workouts === 1 ? 'workout' : 'workouts'}, ${week.minutes} min`,
          }))}
        />
      </View>

      {lift ? (
        <View style={styles.card}>
          <Text style={styles.title}>Strength</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {(showAllLifts ? lifts : lifts.slice(0, 6)).map((item) => {
              const active = item.exerciseId === lift.exerciseId;
              return (
                <Pressable
                  key={item.exerciseId}
                  onPress={() => {
                    playTap();
                    setPickedLift(item.exerciseId);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{item.name}</Text>
                </Pressable>
              );
            })}
            {!showAllLifts && lifts.length > 6 ? (
              <Pressable onPress={() => setShowAllLifts(true)} style={styles.chip} accessibilityRole="button">
                <Text style={styles.chipText}>+{lifts.length - 6} more</Text>
              </Pressable>
            ) : null}
          </ScrollView>
          <Text style={styles.big}>
            {valueText(lift, lift.best.value)}
            <Text style={styles.bigNote}>
              {'  '}best, {shortDate(lift.best.dateKey)}
            </Text>
          </Text>
          {lift.points.length > 1 ? (
            <TrendLine
              key={lift.exerciseId}
              data={lift.points.map((point) => ({
                dateKey: point.dateKey,
                value: point.value,
                detail: lift.unit === 'kg' ? `${amount(point.value)} kg, from ${point.label}` : valueText(lift, point.value),
              }))}
            />
          ) : (
            <Text style={styles.text}>Do this one again to see your trend.</Text>
          )}
          {lift.unit === 'kg' ? (
            <Text style={styles.small}>Estimated from your best set: the most you could lift once. It lets you compare heavy and light days.</Text>
          ) : null}
        </View>
      ) : null}

      {bests.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.title}>Latest personal bests</Text>
          {bests.map((best) => (
            <View key={`${best.name}-${best.dateKey}-${best.label}`} style={styles.line}>
              <View style={styles.lineCopy}>
                <Text style={styles.lineTitle} numberOfLines={1}>{best.name}</Text>
                <Text style={styles.small}>{shortDate(best.dateKey)} · {best.label}</Text>
              </View>
              <Text style={styles.gain}>{best.gain}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {lifts.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.title}>Sets per muscle this week</Text>
          {liftedSets === 0 ? (
            <Text style={styles.text}>No lifting yet this week.</Text>
          ) : (
            <>
              {muscles.map(({ muscle, sets }) => (
                <View key={muscle} style={styles.muscle} accessible accessibilityLabel={`${muscle}, ${amount(sets)} sets`}>
                  <Text style={styles.muscleName}>{muscle}</Text>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.min(100, (sets / WEEKLY_SET_TARGET) * 100)}%` }]} />
                  </View>
                  <Text style={styles.muscleSets}>{amount(sets)}</Text>
                </View>
              ))}
              <Text style={styles.small}>
                A full bar is {WEEKLY_SET_TARGET} sets, a common weekly target for building muscle. Muscles that only help count as half a set.
              </Text>
            </>
          )}
        </View>
      ) : null}

      {runs.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.title}>Running</Text>
          <WeekBars
            data={weeks.map((week) => ({
              key: week.weekStart,
              value: week.distanceKm,
              detail: `Week of ${shortDate(week.weekStart)}: ${amount(week.distanceKm)} km`,
            }))}
          />
          {runs.length > 1 ? (
            <>
              <Text style={styles.subtitle}>Pace, faster at the top</Text>
              <TrendLine
                lowerIsBetter
                data={runs.slice(-30).map((run) => ({
                  dateKey: run.dateKey,
                  value: run.paceSecPerKm,
                  detail: `${formatRunTime(run.paceSecPerKm)}/km over ${amount(run.distanceKm)} km`,
                }))}
              />
            </>
          ) : null}
          <Text style={styles.small}>Longest run: {amount(longest)} km</Text>
        </View>
      ) : null}

      {ippt.length > 1 ? (
        <View style={styles.card}>
          <Text style={styles.title}>IPPT score</Text>
          <TrendLine
            data={ippt.map((s) => ({ dateKey: s.dateKey, value: s.ipptResult!.totalPts, detail: `${s.ipptResult!.totalPts} points, ${s.ipptResult!.award}` }))}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center' },
  centred: { textAlign: 'center' },
  stack: { gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.md },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.3, color: colors.ink },
  subtitle: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.inkSecondary },
  text: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  small: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary, ...tabularNums },
  big: { fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.6, color: colors.ink, ...tabularNums },
  bigNote: { fontSize: 14, fontWeight: '500', letterSpacing: 0, color: colors.inkSecondary },
  chips: { gap: spacing.sm },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: radii.pill, backgroundColor: colors.surfaceSubtle, justifyContent: 'center' },
  chipActive: { backgroundColor: colors.ink },
  chipText: { fontSize: 14, fontWeight: '600', color: colors.inkSecondary },
  chipTextActive: { color: colors.inkInverse },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  lineCopy: { flex: 1, gap: 1 },
  lineTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  gain: { fontSize: 14, fontWeight: '700', color: colors.protein, ...tabularNums },
  muscle: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  muscleName: { width: 78, fontSize: 14, color: colors.ink },
  track: { flex: 1, height: 10, borderRadius: 5, backgroundColor: colors.surfaceSubtle, overflow: 'hidden' },
  fill: { height: 10, borderRadius: 4, backgroundColor: colors.primary },
  muscleSets: { width: 34, textAlign: 'right', fontSize: 14, fontWeight: '600', color: colors.ink, ...tabularNums },
});
