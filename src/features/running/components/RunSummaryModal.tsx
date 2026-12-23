import React, { useMemo } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XIcon } from '../../../components/AppIcons';
import { shortDate } from '../../../components/train/Charts';
import { formatRunTime } from '../../../services/ippt';
import { formatDuration } from '../../../services/workoutEngine';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import type { WorkoutSession } from '../../../types';
import { getRouteById, getRouteCoordinates } from '../data/routes';
import { decodePolyline } from '../engine/polyline';
import { findEarlierRunsOnRoute } from '../storage/runRecordings';
import type { LatLng, RecordedRun } from '../types';
import { RunningMap, type MapLabel } from './RunningMap';
import { SplitsChart } from './SplitsChart';

export function RunSummaryModal({
  recording,
  session,
  recentWorkouts,
  recordings,
  onLocateMe,
  onClose,
}: {
  recording: RecordedRun | null;
  session?: WorkoutSession | null;
  recentWorkouts: readonly WorkoutSession[];
  recordings: readonly RecordedRun[];
  onLocateMe: () => Promise<LatLng | null>;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();

  const pathCoords = useMemo(
    () => (recording && recording.encodedPath ? decodePolyline(recording.encodedPath) : []),
    [recording],
  );
  const route = useMemo(() => (recording?.routeId ? getRouteById(recording.routeId) : undefined), [recording]);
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

  if (!recording) return null;

  const matchedSession =
    session ?? recentWorkouts.find((w) => w.id === recording.sessionId) ?? null;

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
  const startCoord = pathCoords[0] ?? route?.start;
  const endCoord = pathCoords.length > 1 ? pathCoords[pathCoords.length - 1] : null;
  const labels: MapLabel[] = [
    ...(endCoord ? [{ id: 'finish', text: 'FINISH', coord: endCoord, tone: 'finish' as const }] : []),
    ...(startCoord ? [{ id: 'start', text: 'START', coord: startCoord, tone: 'start' as const }] : []),
  ];

  const focusCoords = pathCoords.length >= 2 ? pathCoords : routeCoords;

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.topBar}>
          <View style={styles.topCopy}>
            <Text style={styles.title} numberOfLines={2}>
              {recording.routeName || `${recording.distanceKm.toFixed(1)} km Run`}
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
              {recording.elevationGainM > 0 ? (
                <View style={styles.heroCell}>
                  <Text style={styles.heroLabel}>CLIMB</Text>
                  <Text style={styles.heroVal}>+{recording.elevationGainM} m</Text>
                </View>
              ) : null}
              {matchedSession ? (
                <>
                  <View style={styles.heroCell}>
                    <Text style={styles.heroLabel}>BURNED</Text>
                    <Text style={styles.heroVal}>{matchedSession.caloriesBurned} kcal</Text>
                  </View>
                  <View style={styles.heroCell}>
                    <Text style={styles.heroLabel}>XP</Text>
                    <Text style={styles.heroVal}>+{matchedSession.xpEarned}</Text>
                  </View>
                </>
              ) : null}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Kilometre splits</Text>
            <SplitsChart splits={recording.splits} />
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
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(spacing.md, insets.bottom + spacing.xs) }]}>
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.doneBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.doneBtnText}>Done</Text>
          </Pressable>
        </View>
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
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  doneBtn: {
    minHeight: 48,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtnText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.78 },
});
