import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ShareIcon, XIcon } from '../../../components/AppIcons';
import { shortDate } from '../../../components/train/Charts';
import { formatRunTime } from '../../../services/ippt';
import { formatDuration } from '../../../services/workoutEngine';
import { pageSheetTopInset } from '../../../theme/platform';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import type { WorkoutSession } from '../../../types';
import { getRouteById, getRouteCoordinates } from '../data/routes';
import { runEndLabels } from '../engine/guidance';
import { heartPerSplit } from '../engine/heart';
import { BEST_NAMES, judgeRun } from '../engine/personalBests';
import { decodePolyline } from '../engine/polyline';
import { useRunBody } from '../services/useRunBody';
import { findEarlierRunsOnRoute } from '../storage/runRecordings';
import type { LatLng, RecordedRun } from '../types';
import { HeartRateCard } from './HeartRateCard';
import { bestValue, RunBestsCard } from './RunBestsCard';
import { RunningMap, type MapLabel } from './RunningMap';
import { RunShareView } from './RunShareView';
import { SplitsChart } from './SplitsChart';

/** "3.15 km run", or the route's name. */
export const runTitle = (run: RecordedRun): string => run.routeName || `${run.distanceKm.toFixed(2)} km run`;

function climbText(run: RecordedRun): string | null {
  if (run.elevationGainM > 0) return `+${run.elevationGainM} m`;
  // Measured and found level is worth saying. Not measured is not.
  return run.climbBasis === 'phone' || run.climbBasis === 'watch' ? '0 m' : null;
}

export function RunSummaryModal({
  recording: saved,
  session,
  recentWorkouts,
  recordings,
  onLocateMe,
  onUpdated,
  onDelete,
  onClose,
}: {
  recording: RecordedRun | null;
  /** Set only when the run has just finished. */
  session?: WorkoutSession | null;
  recentWorkouts: readonly WorkoutSession[];
  recordings: readonly RecordedRun[];
  onLocateMe: () => Promise<LatLng | null>;
  /** Heart rate or climb from a watch was added to the saved run. */
  onUpdated?: () => void;
  /** Lets callers offer delete from the summary page. */
  onDelete?: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const recording = useRunBody(saved, onUpdated);
  const [sharing, setSharing] = useState(false);
  useEffect(() => setSharing(false), [saved?.sessionId]);

  const pathCoords = useMemo(
    () => (recording && recording.encodedPath ? decodePolyline(recording.encodedPath) : []),
    [recording?.encodedPath],
  );
  const route = useMemo(() => (recording?.routeId ? getRouteById(recording.routeId) : undefined), [recording?.routeId]);
  const routeCoords = useMemo(() => (route ? getRouteCoordinates(route) : []), [route]);

  const earlierRuns = useMemo(
    () =>
      recording
        ? findEarlierRunsOnRoute(
            recording.routeId,
            recording.routeName,
            recentWorkouts,
            recordings,
            recording.sessionId,
          )
        : [],
    [recording, recentWorkouts, recordings],
  );

  const verdict = useMemo(
    () => (recording ? judgeRun(recording, recordings, recentWorkouts) : null),
    [recording, recordings, recentWorkouts],
  );

  if (!recording || !verdict) return null;

  // The logged one first: a watch's calories may have replaced ours since the run finished.
  const matchedSession =
    recentWorkouts.find((w) => w.id === recording.sessionId) ?? session ?? null;
  const top = verdict.records[0];
  const startMs = Date.parse(recording.startedAt);
  const climb = climbText(recording);
  const body = recording.body;

  const bestEarlierPace =
    earlierRuns.length > 0
      ? Math.min(...earlierRuns.map((e) => e.paceSecPerKm).filter((p) => p > 0))
      : null;
  const paceDeltaSec =
    bestEarlierPace && recording.avgPaceSecPerKm > 0
      ? recording.avgPaceSecPerKm - bestEarlierPace
      : null;

  // Same colours as the recorder: orange is the route, blue is where you ran.
  const polylines = [
    ...(routeCoords.length >= 2 ? [{ id: 'route-bg', coordinates: routeCoords, color: colors.primary, width: 4 }] : []),
    ...(pathCoords.length >= 2 ? [{ id: 'recorded', coordinates: pathCoords, color: colors.fat, width: 5, onTop: true }] : []),
  ];
  const labels: MapLabel[] = runEndLabels(pathCoords.length > 0 ? pathCoords : route ? [route.start] : []);

  const focusCoords = pathCoords.length >= 2 ? pathCoords : routeCoords;

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => (sharing ? setSharing(false) : onClose())}>
      <View style={[styles.root, { paddingTop: pageSheetTopInset(insets.top) }]}>
        <View style={styles.topBar}>
          <View style={styles.topCopy}>
            <Text style={styles.title} numberOfLines={2}>
              {runTitle(recording)}
            </Text>
            <Text style={styles.subtitle}>{shortDate(recording.dateKey)} · Saved on this phone</Text>
          </View>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close summary"
            style={styles.closeBtn}
          >
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 88 }]}>
          {polylines.length > 0 ? (
            <View style={styles.map}>
              <RunningMap polylines={polylines} labels={labels} focusCoords={focusCoords} onLocateMe={onLocateMe} />
            </View>
          ) : null}

          <View style={styles.heroCard}>
            <View style={styles.heroGrid}>
              <View style={styles.heroCell}>
                <Text style={styles.heroLabel}>DISTANCE</Text>
                <Text style={styles.heroVal}>{recording.distanceKm.toFixed(2)} km</Text>
              </View>
              <View style={styles.heroCell}>
                <Text style={styles.heroLabel}>TIME</Text>
                <Text style={styles.heroVal}>{formatDuration(recording.movingSec)}</Text>
              </View>
              <View style={styles.heroCell}>
                <Text style={styles.heroLabel}>AVG PACE</Text>
                <Text style={styles.heroVal}>
                  {recording.avgPaceSecPerKm > 0
                    ? `${formatRunTime(recording.avgPaceSecPerKm)}/km`
                    : '—'}
                </Text>
              </View>
              {climb ? (
                <View style={styles.heroCell}>
                  <Text style={styles.heroLabel}>CLIMB</Text>
                  <Text style={styles.heroVal}>{climb}</Text>
                </View>
              ) : null}
              {matchedSession ? (
                <View style={styles.heroCell}>
                  <Text style={styles.heroLabel}>BURNED</Text>
                  <Text style={styles.heroVal}>{matchedSession.caloriesBurned} kcal</Text>
                </View>
              ) : null}
              {body?.cadenceSpm ? (
                <View style={styles.heroCell}>
                  <Text style={styles.heroLabel}>STEPS A MINUTE</Text>
                  <Text style={styles.heroVal}>{body.cadenceSpm}</Text>
                </View>
              ) : null}
            </View>
            {matchedSession?.health ? (
              <Text style={styles.heroNote}>Calories from {matchedSession.health.source}</Text>
            ) : null}
          </View>

          <RunBestsCard run={recording} verdict={verdict} fresh={Boolean(session)} />

          {body?.heart ? <HeartRateCard heart={body.heart} startMs={startMs} pauses={recording.pauses ?? []} /> : null}

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Kilometre splits</Text>
            <SplitsChart splits={recording.splits} heart={heartPerSplit(recording)} />
          </View>

          {recording.routeName ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Earlier runs on this route</Text>
              {earlierRuns.length === 0 ? (
                <Text style={styles.muted}>
                  This is your first run logged on {recording.routeName}. Run it again to compare pace and time.
                </Text>
              ) : (
                <>
                  {paceDeltaSec !== null ? (
                    <View
                      style={[
                        styles.compareBanner,
                        paceDeltaSec <= 0 ? styles.compareFaster : styles.compareSlower,
                      ]}
                    >
                      <Text
                        style={[
                          styles.compareText,
                          { color: paceDeltaSec <= 0 ? colors.protein : colors.carbsDark },
                        ]}
                      >
                        {paceDeltaSec === 0
                          ? 'Matched your best pace on this route.'
                          : paceDeltaSec < 0
                            ? `${Math.abs(paceDeltaSec)} s/km faster than your previous best.`
                            : `${paceDeltaSec} s/km slower than your best pace (${formatRunTime(bestEarlierPace!)}/km).`}
                      </Text>
                    </View>
                  ) : null}

                  {earlierRuns.slice(0, 6).map((effort) => (
                    <View key={effort.id} style={styles.effortRow}>
                      <View style={styles.effortCopy}>
                        <Text style={styles.effortDate}>{shortDate(effort.dateKey)}</Text>
                        <Text style={styles.effortMeta}>
                          {effort.distanceKm.toFixed(2)} km · {formatDuration(effort.movingSec)}
                        </Text>
                      </View>
                      <Text style={styles.effortPace}>
                        {formatRunTime(effort.paceSecPerKm)}/km
                      </Text>
                    </View>
                  ))}
                </>
              )}
            </View>
          ) : null}

          {onDelete ? (
            <Pressable
              onPress={onDelete}
              style={styles.deleteLink}
              accessibilityRole="button"
            >
              <Text style={styles.deleteLinkText}>Delete run</Text>
            </Pressable>
          ) : null}
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(spacing.md, insets.bottom + spacing.xs) }]}>
          <Pressable
            onPress={() => setSharing(true)}
            style={({ pressed }) => [styles.shareBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <ShareIcon size={18} color={colors.ink} />
            <Text style={styles.shareBtnText}>Share</Text>
          </Pressable>
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.doneBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.doneBtnText}>Done</Text>
          </Pressable>
        </View>

        {sharing ? (
          <RunShareView
            run={recording}
            path={pathCoords}
            best={top ? `${BEST_NAMES[top.kind]} yet: ${bestValue(top.kind, top.value)}` : undefined}
            onBack={() => setSharing(false)}
          />
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  topCopy: { flex: 1, gap: 2 },
  title: { fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  subtitle: { fontSize: 13.5, color: colors.inkSecondary },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: spacing.lg, gap: spacing.md },
  map: { height: 300, borderRadius: radii.xl, overflow: 'hidden' },
  heroCard: {
    backgroundColor: colors.ink,
    borderRadius: radii.xl,
    padding: spacing.lg,
  },
  heroGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  heroCell: { width: '46%', gap: 2 },
  heroLabel: { fontSize: 10.5, fontWeight: '700', letterSpacing: 0.85, color: '#A8A29E' },
  heroVal: { fontSize: 20, fontWeight: '700', color: colors.inkInverse, ...tabularNums },
  heroNote: { marginTop: spacing.md, fontSize: 13, color: '#A8A29E' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardTitle: { fontSize: 17, fontWeight: '700', color: colors.ink },
  muted: { fontSize: 14, lineHeight: 20, color: colors.inkSecondary },
  compareBanner: {
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
  },
  compareFaster: { backgroundColor: colors.proteinSoft, borderColor: colors.proteinBorder },
  compareSlower: { backgroundColor: colors.warningSoft, borderColor: colors.warningBorder },
  compareText: { fontSize: 14, lineHeight: 20, fontWeight: '600', ...tabularNums },
  effortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
  effortCopy: { flex: 1, gap: 1 },
  effortDate: { fontSize: 15, fontWeight: '600', color: colors.ink },
  effortMeta: { fontSize: 13, color: colors.inkSecondary, ...tabularNums },
  effortPace: { fontSize: 15, fontWeight: '700', color: colors.ink, ...tabularNums },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  shareBtn: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    gap: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareBtnText: { fontSize: 16, fontWeight: '700', color: colors.ink },
  doneBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtnText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse },
  deleteLink: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  deleteLinkText: { fontSize: 15, fontWeight: '600', color: colors.danger },
  pressed: { opacity: 0.78 },
});
