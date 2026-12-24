import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { shortDate } from '../../components/train/Charts';
import { formatRunTime } from '../../services/ippt';
import { formatDuration } from '../../services/workoutEngine';
import { colors, radii, spacing, tabularNums } from '../../theme/tokens';
import type { WorkoutSession } from '../../types';
import { useHoldCelebrations } from '../journey';
import { RouteCard } from './components/RouteCard';
import { RouteDetailModal } from './components/RouteDetailModal';
import { RouteMapModal } from './components/RouteMapModal';
import { RunRecorderModal, type RecorderSession } from './components/RunRecorderModal';
import { bestValue } from './components/RunBestsCard';
import { RunSummaryModal, runTitle } from './components/RunSummaryModal';
import {
  filterAndSortRoutes,
  getRouteById,
  ROUTES,
} from './data/routes';
import { BEST_NAMES, bestTimes, type BestKind } from './engine/personalBests';
import { continueAfterClosing, reconcilePendingSamples, type RunTrackerState } from './engine/runTracker';
import {
  getOneShotLocation,
} from './services/locationService';
import { useLocationAccess } from './services/useLocationAccess';
import {
  clearActiveRunDraft,
  loadActiveRunDraft,
  type ActiveRunDraft,
} from './storage/activeRunStore';
import { listRunRecordings } from './storage/runRecordings';
import type {
  FinishedRunResult,
  LatLng,
  RecordedRun,
  RouteArea,
  RouteFilters,
  RunningHubProps,
  RunningRoute,
} from './types';

const DEFAULT_FILTERS: RouteFilters = {
  distance: 'all',
  area: 'all',
  surface: 'all',
  carFreeOnly: false,
  litOnly: false,
};

const DISTANCE_CHIPS: ReadonlyArray<{ key: RouteFilters['distance']; label: string }> = [
  { key: 'all', label: 'Any length' },
  { key: 'under_4', label: 'Under 4 km' },
  { key: '4_to_7', label: '4–7 km' },
  { key: '7_to_12', label: '7–12 km' },
  { key: '12_plus', label: '12+ km' },
];

const AREA_CHIPS: ReadonlyArray<{ key: 'all' | RouteArea; label: string }> = [
  { key: 'all', label: 'All areas' },
  { key: 'central', label: 'Central' },
  { key: 'east', label: 'East' },
  { key: 'west', label: 'West' },
  { key: 'north', label: 'North' },
  { key: 'south', label: 'South' },
];

const SURFACE_CHIPS: ReadonlyArray<{ key: RouteFilters['surface']; label: string }> = [
  { key: 'all', label: 'Any surface' },
  { key: 'paved', label: 'Paved' },
  { key: 'trail', label: 'Trail' },
  { key: 'track', label: 'Track' },
];

/**
 * Self-contained entry component for Otterly Fit's Singapore running experience.
 * Drop into the Run tab of `TrainScreen` with no restructuring required.
 */
export function RunningHub({
  recentWorkouts = [],
  userWeightKg = 70,
  onSaveWorkout,
  onRunFinished,
  onRequestManualLog,
  autoStartRequest,
}: RunningHubProps) {
  const [mapOpen, setMapOpen] = useState(false);
  const [filters, setFilters] = useState<RouteFilters>(DEFAULT_FILTERS);
  const [moreFilters, setMoreFilters] = useState(false);
  const [selectedRoute, setSelectedRoute] = useState<RunningRoute | null>(null);
  const [mapSelectedId, setMapSelectedId] = useState<string | null>(null);

  const [userCoord, setUserCoord] = useState<LatLng | null>(null);
  /** Position used only on a route's page, so opening one doesn't re-sort the list. */
  const [detailCoord, setDetailCoord] = useState<LatLng | null>(null);
  const location = useLocationAccess();
  const hasPermission = location.access === 'granted';

  const [activeDraft, setActiveDraft] = useState<ActiveRunDraft | null>(null);
  const [recorder, setRecorder] = useState<RecorderSession | null>(null);

  const [recordings, setRecordings] = useState<RecordedRun[]>([]);
  const [summaryRecording, setSummaryRecording] = useState<RecordedRun | null>(null);
  const [summarySession, setSummarySession] = useState<WorkoutSession | null>(null);
  useHoldCelebrations(mapOpen || selectedRoute !== null || recorder !== null || summaryRecording !== null);

  useEffect(() => {
    void (async () => {
      setActiveDraft(await loadActiveRunDraft());
    })();
  }, []);
  // Again whenever the log changes, so a deleted run goes from here too.
  useEffect(() => {
    void listRunRecordings().then(setRecordings);
  }, [recentWorkouts]);

  // Already allowed: show how far the start is. Never prompts.
  useEffect(() => {
    if (!selectedRoute || !hasPermission || userCoord) return;
    let active = true;
    void getOneShotLocation().then((coord) => {
      if (active && coord) setDetailCoord(coord);
    });
    return () => {
      active = false;
    };
  }, [selectedRoute, hasPermission, userCoord]);

  const filteredRoutes = useMemo(
    () => filterAndSortRoutes(ROUTES, filters, userCoord),
    [filters, userCoord],
  );

  const bests = useMemo(() => {
    const longest = Math.max(0, ...recordings.map((r) => r.distanceKm));
    const times = bestTimes(recordings);
    // One run is its own best at everything. Two or more is something to beat.
    if (recordings.length < 2) return [];
    return (['k1', 'k3', 'k5'] as const)
      .flatMap((kind): Array<[BestKind, number]> => (times[kind] ? [[kind, times[kind]]] : []))
      .concat([['longest', longest]]);
  }, [recordings]);

  const activeFilterCount =
    (filters.distance !== 'all' ? 1 : 0) +
    (filters.area !== 'all' ? 1 : 0) +
    (filters.surface !== 'all' ? 1 : 0) +
    (filters.carFreeOnly ? 1 : 0) +
    (filters.litOnly ? 1 : 0);

  const hiddenFilterCount = activeFilterCount - (filters.distance !== 'all' ? 1 : 0);

  const openRecorder = useCallback((route: RunningRoute | null, existing?: RunTrackerState) => {
    setSelectedRoute(null);
    setMapOpen(false);
    setRecorder({ route, resume: existing });
  }, []);

  const seenAutoStartRef = useRef(0);
  useEffect(() => {
    if (!autoStartRequest || autoStartRequest.seq === seenAutoStartRef.current) return;
    seenAutoStartRef.current = autoStartRequest.seq;
    if (!autoStartRequest.resume) {
      openRecorder(null);
      return;
    }
    // Load straight from storage so resuming works even when RunningHub just mounted.
    void loadActiveRunDraft().then((draft) => {
      if (!draft) {
        openRecorder(null);
        return;
      }
      const merged =
        draft.pendingSamples.length > 0
          ? reconcilePendingSamples(draft.state, draft.pendingSamples)
          : draft.state;
      const resumed = continueAfterClosing(merged, Date.now());
      const route = merged.routeId ? getRouteById(merged.routeId) ?? null : null;
      setActiveDraft(null);
      openRecorder(route, resumed);
    });
  }, [autoStartRequest, openRecorder]);

  /** For the maps' "show where I am" button. */
  const locateMe = useCallback(async () => {
    if (!(await location.turnOn())) return null;
    const coord = await getOneShotLocation();
    if (coord) setDetailCoord(coord);
    return coord;
  }, [location]);

  const [locating, setLocating] = useState(false);
  const handleNearMe = async () => {
    if (userCoord) {
      setUserCoord(null);
      return;
    }
    setLocating(true);
    try {
      const coord = await locateMe();
      if (coord) setUserCoord(coord);
    } finally {
      setLocating(false);
    }
  };

  const handleResumeDraft = () => {
    if (!activeDraft) return;
    const merged =
      activeDraft.pendingSamples.length > 0
        ? reconcilePendingSamples(activeDraft.state, activeDraft.pendingSamples)
        : activeDraft.state;
    const resumed = continueAfterClosing(merged, Date.now());
    const route = merged.routeId ? getRouteById(merged.routeId) ?? null : null;
    setActiveDraft(null);
    openRecorder(route, resumed);
  };

  const handleDiscardDraft = () =>
    Alert.alert('Discard this run?', 'Its distance and route can’t be brought back.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          setActiveDraft(null);
          void clearActiveRunDraft();
        },
      },
    ]);

  const handleRunFinished = async (result: FinishedRunResult) => {
    const nextRecs = await listRunRecordings();
    setRecordings(nextRecs);
    setRecorder(null);
    setActiveDraft(null);
    setSummarySession(result.session);
    setSummaryRecording(result.recording);
    onRunFinished?.(result);
  };

  return (
    <View style={styles.root}>
      {/* Unfinished run recovery banner */}
      {activeDraft ? (
        <View style={styles.recoveryCard}>
          <View style={styles.recoveryCopy}>
            <Text style={styles.recoveryTitle}>Unfinished run found</Text>
            <Text style={styles.recoveryMeta}>
              {activeDraft.state.routeName || 'Free run'} ·{' '}
              {(activeDraft.state.distanceM / 1000).toFixed(2)} km ·{' '}
              {formatDuration(activeDraft.state.movingMs / 1000)}
            </Text>
          </View>
          <View style={styles.recoveryActions}>
            <Pressable
              onPress={handleResumeDraft}
              style={styles.recoveryPrimary}
              accessibilityRole="button"
            >
              <Text style={styles.recoveryPrimaryText}>Resume</Text>
            </Pressable>
            <Pressable
              onPress={handleDiscardDraft}
              style={styles.recoverySecondary}
              accessibilityRole="button"
            >
              <Text style={styles.recoverySecondaryText}>Discard</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <Pressable
        onPress={() => openRecorder(null)}
        accessibilityRole="button"
        style={({ pressed }) => [styles.startBtn, pressed && styles.pressed]}
      >
        <Text style={styles.startText}>Start a run</Text>
        <Text style={styles.startSub}>Go anywhere, or pick a route below</Text>
      </Pressable>

      {/* Recent GPS runs saved on this phone. Above the routes: nobody scrolls past 29 of them. */}
      {recordings.length > 0 ? (
        <View style={styles.recentCard}>
          <Text style={styles.recentTitle}>Recent recorded runs</Text>
          {recordings.slice(0, 2).map((rec) => (
            <Pressable
              key={rec.id}
              onPress={() => {
                setSummarySession(null);
                setSummaryRecording(rec);
              }}
              style={({ pressed }) => [styles.recentRow, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <View style={styles.recentCopy}>
                <Text style={styles.recentName} numberOfLines={1}>
                  {runTitle(rec)}
                </Text>
                <Text style={styles.recentMeta}>
                  {shortDate(rec.dateKey)}{rec.routeName ? ` · ${rec.distanceKm.toFixed(2)} km` : ''} · {formatDuration(rec.movingSec)}
                </Text>
              </View>
              <Text style={styles.recentPace}>
                {rec.avgPaceSecPerKm > 0 ? `${formatRunTime(rec.avgPaceSecPerKm)}/km` : '—'}
              </Text>
            </Pressable>
          ))}
          {bests.length > 0 ? (
            <View style={styles.bests}>
              {bests.map(([kind, value]) => (
                <View key={kind} style={styles.best} accessible>
                  <Text style={styles.recentMeta}>{BEST_NAMES[kind]}</Text>
                  <Text style={styles.bestValue}>{bestValue(kind, value)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Filter strips */}
      <View style={styles.filtersBlock}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Pressable
            onPress={() => setMapOpen(true)}
            disabled={filteredRoutes.length === 0}
            accessibilityRole="button"
            style={styles.chip}
          >
            <Text style={styles.chipText}>Map</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleNearMe()}
            accessibilityRole="button"
            accessibilityState={{ selected: userCoord !== null, busy: locating }}
            style={[styles.chip, userCoord && styles.chipActive]}
          >
            <Text style={[styles.chipText, userCoord && styles.chipTextActive]}>{locating ? 'Finding you…' : 'Near me'}</Text>
          </Pressable>
          <Pressable
            onPress={() => setMoreFilters((open) => !open)}
            accessibilityRole="button"
            accessibilityState={{ expanded: moreFilters }}
            style={[styles.chip, hiddenFilterCount > 0 && styles.chipActive]}
          >
            <Text style={[styles.chipText, hiddenFilterCount > 0 && styles.chipTextActive]}>
              {hiddenFilterCount > 0 ? `Filters (${hiddenFilterCount})` : moreFilters ? 'Fewer filters' : 'Filters'}
            </Text>
          </Pressable>
          {DISTANCE_CHIPS.map((c) => {
            const active = filters.distance === c.key;
            return (
              <Pressable
                key={c.key}
                onPress={() => setFilters((f) => ({ ...f, distance: c.key }))}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {moreFilters ? (
        <>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {AREA_CHIPS.map((c) => {
            const active = filters.area === c.key;
            return (
              <Pressable
                key={c.key}
                onPress={() => setFilters((f) => ({ ...f, area: c.key }))}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {SURFACE_CHIPS.map((c) => {
            const active = filters.surface === c.key;
            return (
              <Pressable
                key={c.key}
                onPress={() => setFilters((f) => ({ ...f, surface: c.key }))}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label}</Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => setFilters((f) => ({ ...f, carFreeOnly: !f.carFreeOnly }))}
            accessibilityRole="button"
            accessibilityState={{ selected: filters.carFreeOnly }}
            style={[styles.chip, filters.carFreeOnly && styles.chipActive]}
          >
            <Text style={[styles.chipText, filters.carFreeOnly && styles.chipTextActive]}>
              80%+ park/PCN
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setFilters((f) => ({ ...f, litOnly: !f.litOnly }))}
            accessibilityRole="button"
            accessibilityState={{ selected: filters.litOnly }}
            style={[styles.chip, filters.litOnly && styles.chipActive]}
          >
            <Text style={[styles.chipText, filters.litOnly && styles.chipTextActive]}>
              Lit at night
            </Text>
          </Pressable>
        </ScrollView>
        </>
        ) : null}
      </View>

      <View style={styles.countRow}>
        <Text style={styles.countText}>
          {filteredRoutes.length} route{filteredRoutes.length === 1 ? '' : 's'}
          {userCoord ? ' · sorted nearest first' : ''}
        </Text>
        <View style={styles.countLinks}>
          {activeFilterCount > 0 ? (
            <Pressable onPress={() => setFilters(DEFAULT_FILTERS)} style={styles.linkBtn} accessibilityRole="button">
              <Text style={styles.linkText}>Clear filters</Text>
            </Pressable>
          ) : null}
          {onRequestManualLog ? (
            <Pressable onPress={onRequestManualLog} style={styles.linkBtn} accessibilityRole="button">
              <Text style={styles.linkMuted}>Log manually</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Main content */}
      {filteredRoutes.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No routes match those filters</Text>
          <Text style={styles.emptyText}>Try clearing one filter or choosing another area.</Text>
          <Pressable onPress={() => setFilters(DEFAULT_FILTERS)} style={styles.emptyBtn} accessibilityRole="button">
            <Text style={styles.emptyBtnText}>Show all routes</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.listStack}>
          {filteredRoutes.map(({ route, distanceFromUserKm }) => (
            <RouteCard
              key={route.id}
              route={route}
              distanceFromUserKm={distanceFromUserKm}
              onPress={() => setSelectedRoute(route)}
            />
          ))}
        </View>
      )}

      {/* Modals */}
      <RouteMapModal
        // iOS shows one full-screen page at a time; this one comes back when the route page closes.
        visible={mapOpen && !selectedRoute && !recorder}
        items={filteredRoutes}
        selectedId={mapSelectedId}
        showUserLocation={hasPermission}
        onLocateMe={locateMe}
        onSelect={setMapSelectedId}
        onOpen={setSelectedRoute}
        onClose={() => setMapOpen(false)}
      />

      <RouteDetailModal
        route={selectedRoute}
        recentWorkouts={recentWorkouts}
        recordings={recordings}
        hasLocationPermission={hasPermission}
        userCoord={userCoord ?? detailCoord}
        onLocateMe={locateMe}
        onClose={() => setSelectedRoute(null)}
        onStartRun={openRecorder}
        onOpenRecording={(rec) => {
          setSelectedRoute(null);
          setSummarySession(null);
          setSummaryRecording(rec);
        }}
      />

      <RunRecorderModal
        session={recorder}
        location={location}
        userWeightKg={userWeightKg}
        onSaveWorkout={onSaveWorkout}
        onFinished={handleRunFinished}
        onClose={() => {
          setRecorder(null);
          // Backing out before starting must not lose an older unfinished run.
          void loadActiveRunDraft().then(setActiveDraft);
        }}
      />

      <RunSummaryModal
        recording={summaryRecording}
        session={summarySession}
        recentWorkouts={recentWorkouts}
        recordings={recordings}
        onLocateMe={locateMe}
        onUpdated={() => void listRunRecordings().then(setRecordings)}
        onClose={() => {
          setSummaryRecording(null);
          setSummarySession(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.md },
  recoveryCard: {
    backgroundColor: colors.warningSoft,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  recoveryCopy: { gap: 2 },
  recoveryTitle: { fontSize: 16, fontWeight: '700', color: colors.carbsDark },
  recoveryMeta: { fontSize: 13.5, color: colors.inkSecondary, ...tabularNums },
  recoveryActions: { flexDirection: 'row', gap: spacing.sm },
  recoveryPrimary: {
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recoveryPrimaryText: { fontSize: 14.5, fontWeight: '700', color: colors.inkInverse },
  recoverySecondary: {
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recoverySecondaryText: { fontSize: 14.5, fontWeight: '600', color: colors.inkSecondary },
  startBtn: {
    minHeight: 64,
    borderRadius: radii.xl,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
  },
  startText: { fontSize: 19, lineHeight: 24, fontWeight: '700', color: colors.inkInverse },
  startSub: { fontSize: 14, lineHeight: 19, color: colors.inkInverse },
  filtersBlock: { gap: spacing.xs },
  chipRow: { gap: spacing.xs, paddingRight: spacing.sm },
  chip: {
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.inkSecondary },
  chipTextActive: { color: colors.inkInverse },
  countRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  countText: { fontSize: 13, color: colors.inkSecondary, ...tabularNums },
  countLinks: { flexDirection: 'row', gap: spacing.md },
  linkBtn: { minHeight: 36, justifyContent: 'center' },
  linkText: { fontSize: 13, fontWeight: '700', color: colors.primaryDark },
  linkMuted: { fontSize: 13, fontWeight: '600', color: colors.inkMuted },
  listStack: { gap: spacing.md },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: colors.ink },
  emptyText: { fontSize: 14, color: colors.inkSecondary, textAlign: 'center' },
  emptyBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    justifyContent: 'center',
  },
  emptyBtnText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  recentCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.xs,
  },
  recentTitle: { fontSize: 16, fontWeight: '700', color: colors.ink, marginBottom: 4 },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
    gap: spacing.sm,
  },
  recentCopy: { flex: 1, gap: 1 },
  recentName: { fontSize: 14.5, fontWeight: '600', color: colors.ink },
  recentMeta: { fontSize: 12.5, color: colors.inkSecondary, ...tabularNums },
  bests: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.xl,
    rowGap: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
  best: { gap: 1 },
  bestValue: { fontSize: 16, fontWeight: '700', color: colors.ink, ...tabularNums },
  recentPace: { fontSize: 14, fontWeight: '700', color: colors.primaryDark, ...tabularNums },
  pressed: { opacity: 0.78 },
});
