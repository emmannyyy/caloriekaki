import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { shortDate } from '../../components/train/Charts';
import { formatRunTime } from '../../services/ippt';
import { formatDuration } from '../../services/workoutEngine';
import { colors, radii, spacing, tabularNums } from '../../theme/tokens';
import type { WorkoutSession } from '../../types';
import { LiveRunModal } from './components/LiveRunModal';
import { LocationRationaleModal } from './components/LocationRationaleModal';
import { RouteCard } from './components/RouteCard';
import { RouteDetailModal } from './components/RouteDetailModal';
import { RunningMap } from './components/RunningMap';
import { RunSummaryModal } from './components/RunSummaryModal';
import {
  filterAndSortRoutes,
  getRouteById,
  getRouteCoordinates,
  ROUTES,
} from './data/routes';
import { createRunState, reconcilePendingSamples, type RunTrackerState } from './engine/runTracker';
import {
  getLocationPermissionState,
  getOneShotLocation,
  openAppSettings,
  requestWhileInUseLocation,
  type LocationAccuracyLevel,
} from './services/locationService';
import {
  clearActiveRunDraft,
  loadActiveRunDraft,
  type ActiveRunDraft,
} from './storage/activeRunStore';
import { listRunRecordings } from './storage/runRecordings';
import type {
  FinishedRunResult,
  LatLng,
  MapStyleMode,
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

function getDefaultSgtDateKey(): string {
  const sgt = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return sgt.toISOString().slice(0, 10);
}

/**
 * Self-contained entry component for CalorieKaki's Singapore running experience.
 * Drop into the Run tab of `TrainScreen` with no restructuring required.
 */
export function RunningHub({
  recentWorkouts = [],
  userWeightKg = 70,
  dateKey,
  onSaveWorkout,
  onRunFinished,
  onRequestManualLog,
}: RunningHubProps) {
  const effectiveDateKey = dateKey ?? getDefaultSgtDateKey();
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [mapStyle, setMapStyle] = useState<MapStyleMode>('standard');
  const [filters, setFilters] = useState<RouteFilters>(DEFAULT_FILTERS);
  const [moreFilters, setMoreFilters] = useState(false);
  const [selectedRoute, setSelectedRoute] = useState<RunningRoute | null>(null);
  const [mapSelectedId, setMapSelectedId] = useState<string | null>(null);

  const [userCoord, setUserCoord] = useState<LatLng | null>(null);
  const [hasPermission, setHasPermission] = useState(false);
  const [accuracyLevel, setAccuracyLevel] = useState<LocationAccuracyLevel>('unknown');
  const [rationale, setRationale] = useState<{
    visible: boolean;
    mode: 'ask' | 'denied';
    purpose: string;
    afterGrant: 'sort' | 'free_run' | 'route_run';
    route?: RunningRoute;
  } | null>(null);

  const [activeDraft, setActiveDraft] = useState<ActiveRunDraft | null>(null);
  const [liveState, setLiveState] = useState<RunTrackerState | null>(null);
  const [liveRoute, setLiveRoute] = useState<RunningRoute | null>(null);

  const [recordings, setRecordings] = useState<RecordedRun[]>([]);
  const [summaryRecording, setSummaryRecording] = useState<RecordedRun | null>(null);
  const [summarySession, setSummarySession] = useState<WorkoutSession | null>(null);

  useEffect(() => {
    void (async () => {
      const [draft, savedRecs, perm] = await Promise.all([
        loadActiveRunDraft(),
        listRunRecordings(),
        getLocationPermissionState(),
      ]);
      setActiveDraft(draft);
      setRecordings(savedRecs);
      setHasPermission(perm.status === 'granted');
      setAccuracyLevel(perm.accuracy);
    })();
  }, []);

  const filteredRoutes = useMemo(
    () => filterAndSortRoutes(ROUTES, filters, userCoord),
    [filters, userCoord],
  );

  const activeFilterCount =
    (filters.distance !== 'all' ? 1 : 0) +
    (filters.area !== 'all' ? 1 : 0) +
    (filters.surface !== 'all' ? 1 : 0) +
    (filters.carFreeOnly ? 1 : 0) +
    (filters.litOnly ? 1 : 0);

  const hiddenFilterCount = activeFilterCount - (filters.distance !== 'all' ? 1 : 0);

  const selectedMapItem = useMemo(
    () =>
      filteredRoutes.find((item) => item.route.id === mapSelectedId) ??
      filteredRoutes[0] ??
      null,
    [filteredRoutes, mapSelectedId],
  );

  const launchRun = useCallback((route: RunningRoute | null, existing?: RunTrackerState) => {
    setSelectedRoute(null);
    setLiveRoute(route);
    setLiveState(
      existing ??
        createRunState({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          startedAtMs: Date.now(),
          route,
        }),
    );
  }, []);

  const ensureLocationThen = useCallback(
    async (action: 'sort' | 'free_run' | 'route_run', route?: RunningRoute) => {
      const current = await getLocationPermissionState();
      setAccuracyLevel(current.accuracy);
      if (current.status === 'granted') {
        setHasPermission(true);
        if (action === 'sort') {
          const coord = await getOneShotLocation();
          if (coord) setUserCoord(coord);
        } else if (action === 'free_run') {
          launchRun(null);
        } else if (route) {
          launchRun(route);
        }
        return;
      }

      if (current.status === 'denied' && !current.canAskAgain) {
        setRationale({
          visible: true,
          mode: 'denied',
          purpose: '',
          afterGrant: action,
          route,
        });
        return;
      }

      setRationale({
        visible: true,
        mode: 'ask',
        purpose:
          action === 'sort'
            ? 'CalorieKaki uses your location once to sort routes by distance from you.'
            : 'CalorieKaki uses your location to measure your distance, pace and path during this run.',
        afterGrant: action,
        route,
      });
    },
    [launchRun],
  );

  const handleRationaleAllow = async () => {
    const req = rationale;
    setRationale(null);
    if (!req) return;
    const perm = await requestWhileInUseLocation();
    setAccuracyLevel(perm.accuracy);
    if (perm.status !== 'granted') {
      setHasPermission(false);
      setRationale({
        visible: true,
        mode: 'denied',
        purpose: '',
        afterGrant: req.afterGrant,
        route: req.route,
      });
      return;
    }
    setHasPermission(true);
    if (req.afterGrant === 'sort') {
      const coord = await getOneShotLocation();
      if (coord) setUserCoord(coord);
    } else if (req.afterGrant === 'free_run') {
      launchRun(null);
    } else if (req.route) {
      launchRun(req.route);
    }
  };

  const handleResumeDraft = () => {
    if (!activeDraft) return;
    const merged =
      activeDraft.pendingSamples.length > 0
        ? reconcilePendingSamples(activeDraft.state, activeDraft.pendingSamples)
        : activeDraft.state;
    const route = merged.routeId ? getRouteById(merged.routeId) ?? null : null;
    setActiveDraft(null);
    launchRun(route, merged);
  };

  const handleDiscardDraft = async () => {
    await clearActiveRunDraft();
    setActiveDraft(null);
  };

  const handleRunFinished = async (result: FinishedRunResult) => {
    const nextRecs = await listRunRecordings();
    setRecordings(nextRecs);
    setLiveState(null);
    setLiveRoute(null);
    setActiveDraft(null);
    setSummarySession(result.session);
    setSummaryRecording(result.recording);
    onRunFinished?.(result);
  };

  const overviewPolylines = useMemo(() => {
    if (viewMode !== 'map') return [];
    return filteredRoutes.slice(0, 40).map((item) => {
      const active = selectedMapItem?.route.id === item.route.id;
      return {
        id: item.route.id,
        coordinates: getRouteCoordinates(item.route),
        color: active ? colors.primary : '#8A847C',
        width: active ? 4.5 : 2.5,
      };
    });
  }, [viewMode, filteredRoutes, selectedMapItem]);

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
              onPress={() => void handleDiscardDraft()}
              style={styles.recoverySecondary}
              accessibilityRole="button"
            >
              <Text style={styles.recoverySecondaryText}>Discard</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Top action bar */}
      <View style={styles.topRow}>
        <View style={styles.segWrap}>
          <Pressable
            onPress={() => setViewMode('list')}
            accessibilityRole="button"
            accessibilityState={{ selected: viewMode === 'list' }}
            style={[styles.segBtn, viewMode === 'list' && styles.segBtnActive]}
          >
            <Text style={[styles.segText, viewMode === 'list' && styles.segTextActive]}>List</Text>
          </Pressable>
          <Pressable
            onPress={() => setViewMode('map')}
            accessibilityRole="button"
            accessibilityState={{ selected: viewMode === 'map' }}
            style={[styles.segBtn, viewMode === 'map' && styles.segBtnActive]}
          >
            <Text style={[styles.segText, viewMode === 'map' && styles.segTextActive]}>Map</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => void ensureLocationThen('sort')}
          accessibilityRole="button"
          style={[styles.nearBtn, userCoord && styles.nearBtnActive]}
        >
          <Text style={[styles.nearText, userCoord && styles.nearTextActive]}>
            {userCoord ? 'Near you' : 'Near me'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => void ensureLocationThen('free_run')}
          accessibilityRole="button"
          style={({ pressed }) => [styles.freeRunBtn, pressed && styles.pressed]}
        >
          <Text style={styles.freeRunText}>Start run</Text>
        </Pressable>
      </View>

      {/* Filter strips */}
      <View style={styles.filtersBlock}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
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
      ) : viewMode === 'list' ? (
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
      ) : (
        <View style={styles.mapStack}>
          <RunningMap
            height={360}
            mapStyle={mapStyle}
            onChangeMapStyle={setMapStyle}
            polylines={overviewPolylines}
            overviewMarkers={filteredRoutes.map(({ route }) => ({
              id: route.id,
              title: route.name,
              coord: route.start,
              selected: selectedMapItem?.route.id === route.id,
            }))}
            focusCoords={selectedMapItem ? getRouteCoordinates(selectedMapItem.route) : undefined}
            showUserLocation={hasPermission}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.mapCards}>
            {filteredRoutes.map(({ route, distanceFromUserKm }) => {
              const active = selectedMapItem?.route.id === route.id;
              return (
                <Pressable
                  key={route.id}
                  onPress={() => {
                    if (active) setSelectedRoute(route);
                    else setMapSelectedId(route.id);
                  }}
                  style={[styles.mapCard, active && styles.mapCardActive]}
                  accessibilityRole="button"
                >
                  <Text style={styles.mapCardTitle} numberOfLines={1}>
                    {route.name}
                  </Text>
                  <Text style={styles.mapCardMeta}>
                    {route.distanceKm.toFixed(1)} km · {route.suitability.carFreePct}% park/PCN
                    {distanceFromUserKm !== null ? ` · ${distanceFromUserKm.toFixed(1)} km away` : ''}
                  </Text>
                  <Text style={styles.mapCardAction}>
                    {active ? 'Tap again to open' : 'Show on map'}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Recent GPS runs saved on this phone */}
      {recordings.length > 0 ? (
        <View style={styles.recentCard}>
          <Text style={styles.recentTitle}>Recent recorded runs</Text>
          {recordings.slice(0, 4).map((rec) => (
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
                  {rec.routeName || `${rec.distanceKm.toFixed(1)} km Run`}
                </Text>
                <Text style={styles.recentMeta}>
                  {shortDate(rec.dateKey)} · {rec.distanceKm.toFixed(2)} km · {formatDuration(rec.movingSec)}
                </Text>
              </View>
              <Text style={styles.recentPace}>
                {rec.avgPaceSecPerKm > 0 ? `${formatRunTime(rec.avgPaceSecPerKm)}/km` : '—'}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* Modals */}
      <RouteDetailModal
        route={selectedRoute}
        recentWorkouts={recentWorkouts}
        recordings={recordings}
        hasLocationPermission={hasPermission}
        onClose={() => setSelectedRoute(null)}
        onStartRun={(route) => void ensureLocationThen('route_run', route)}
        onOpenRecording={(rec) => {
          setSelectedRoute(null);
          setSummarySession(null);
          setSummaryRecording(rec);
        }}
      />

      <LiveRunModal
        visible={liveState !== null}
        initialState={liveState}
        route={liveRoute}
        accuracyLevel={accuracyLevel}
        userWeightKg={userWeightKg}
        dateKey={effectiveDateKey}
        onSaveWorkout={onSaveWorkout}
        onFinished={handleRunFinished}
        onDiscarded={() => {
          setLiveState(null);
          setLiveRoute(null);
          setActiveDraft(null);
        }}
      />

      <RunSummaryModal
        recording={summaryRecording}
        session={summarySession}
        recentWorkouts={recentWorkouts}
        recordings={recordings}
        onClose={() => {
          setSummaryRecording(null);
          setSummarySession(null);
        }}
      />

      <LocationRationaleModal
        visible={Boolean(rationale?.visible)}
        mode={rationale?.mode ?? 'ask'}
        purpose={rationale?.purpose ?? ''}
        onAllow={() => void handleRationaleAllow()}
        onOpenSettings={() => {
          setRationale(null);
          void openAppSettings();
        }}
        onCancel={() => setRationale(null)}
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
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  segWrap: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  segBtn: {
    minHeight: 38,
    minWidth: 56,
    paddingHorizontal: 12,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBtnActive: { backgroundColor: colors.surface },
  segText: { fontSize: 13.5, fontWeight: '600', color: colors.inkSecondary },
  segTextActive: { color: colors.ink, fontWeight: '700' },
  nearBtn: {
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  nearBtnActive: { backgroundColor: colors.fatSoft, borderColor: colors.fatBorder },
  nearText: { fontSize: 13.5, fontWeight: '600', color: colors.inkSecondary },
  nearTextActive: { color: colors.fatDark, fontWeight: '700' },
  freeRunBtn: {
    minHeight: 44,
    marginLeft: 'auto',
    paddingHorizontal: 15,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    justifyContent: 'center',
  },
  freeRunText: { fontSize: 14, fontWeight: '700', color: colors.inkInverse },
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
  mapStack: { gap: spacing.sm },
  mapCards: { gap: spacing.sm, paddingRight: spacing.sm },
  mapCard: {
    width: 248,
    minHeight: 84,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 3,
  },
  mapCardActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  mapCardTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  mapCardMeta: { fontSize: 12.5, color: colors.inkSecondary, ...tabularNums },
  mapCardAction: { fontSize: 12, fontWeight: '700', color: colors.primaryDark, marginTop: 2 },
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
  recentPace: { fontSize: 14, fontWeight: '700', color: colors.primaryDark, ...tabularNums },
  pressed: { opacity: 0.78 },
});
