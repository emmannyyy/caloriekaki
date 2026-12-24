import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExternalLinkIcon, RefreshIcon, XIcon } from '../../../components/AppIcons';
import { shortDate } from '../../../components/train/Charts';
import { formatRunTime } from '../../../services/ippt';
import { formatDuration } from '../../../services/workoutEngine';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import type { WorkoutSession } from '../../../types';
import { getRouteCoordinates, getRouteKmMarkers, getRoutePhotoSource } from '../data/routes';
import { getPhotoStop, getStreetViews } from '../data/routeStops';
import {
  clearOfPhotos,
  directionArrows,
  formatMetres,
  guideToStart,
  routeKindText,
  thinKmMarkers,
  turnaroundPoint,
} from '../engine/guidance';
import { openDirectionsInAppleMaps } from '../services/locationService';
import { getConditionsForPoint } from '../services/weatherService';
import { findEarlierRunsOnRoute } from '../storage/runRecordings';
import type {
  ConditionsVerdict,
  DataBasis,
  LatLng,
  RecordedRun,
  RunningRoute,
} from '../types';
import { ElevationChart } from './ElevationChart';
import { ChevronDownIcon, StreetViewIcon } from './RunIcons';
import { RunningMap, type MapLabel, type RunningMapHandle } from './RunningMap';

const PHOTO_WIDTH = 258;
/** Used for the time estimate until this person has logged a run. */
const DEFAULT_PACE_SEC = 7 * 60;

/** Middle pace of the last five runs, so one odd run doesn't skew the estimate. */
function usualPace(workouts: readonly WorkoutSession[]): number | null {
  const paces = workouts
    .filter((w) => (w.runMetrics?.distanceKm ?? 0) >= 1 && (w.runMetrics?.paceSecPerKm ?? 0) > 0)
    .sort((a, b) => b.loggedAt.localeCompare(a.loggedAt))
    .slice(0, 5)
    .map((w) => w.runMetrics!.paceSecPerKm)
    .sort((a, b) => a - b);
  return paces.length > 0 ? paces[Math.floor(paces.length / 2)] : null;
}

function BasisTag({ basis }: { basis: DataBasis }) {
  const isData = basis === 'data';
  return (
    <View style={[styles.basisTag, isData ? styles.basisData : styles.basisEst]}>
      <Text style={[styles.basisText, isData ? styles.basisDataText : styles.basisEstText]}>
        {isData ? 'Map data' : 'Estimate'}
      </Text>
    </View>
  );
}

function verdictTone(level: ConditionsVerdict['level']) {
  if (level === 'danger') {
    return { bg: colors.dangerSoft, border: colors.dangerBorder, fg: colors.danger };
  }
  if (level === 'caution') {
    return { bg: colors.warningSoft, border: colors.warningBorder, fg: colors.carbsDark };
  }
  return { bg: colors.proteinSoft, border: colors.proteinBorder, fg: colors.protein };
}

export function RouteDetailModal({
  route,
  recentWorkouts,
  recordings,
  hasLocationPermission,
  userCoord,
  onLocateMe,
  onClose,
  onStartRun,
  onOpenRecording,
}: {
  route: RunningRoute | null;
  recentWorkouts: readonly WorkoutSession[];
  recordings: readonly RecordedRun[];
  hasLocationPermission: boolean;
  userCoord: LatLng | null;
  onLocateMe: () => Promise<LatLng | null>;
  onClose: () => void;
  onStartRun: (route: RunningRoute) => void;
  onOpenRecording: (recording: RecordedRun, route: RunningRoute) => void;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const mapRef = useRef<RunningMapHandle>(null);
  const photoStripRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [mapLarge, setMapLarge] = useState(false);
  const [openingView, setOpeningView] = useState<string | null>(null);
  const [viewMissing, setViewMissing] = useState(false);
  const [verdict, setVerdict] = useState<ConditionsVerdict | null>(null);
  const [loadingWeather, setLoadingWeather] = useState(false);

  const coords = useMemo(() => (route ? getRouteCoordinates(route) : []), [route]);
  const kmMarkers = useMemo(() => (route ? getRouteKmMarkers(route) : []), [route]);
  const photoStops = useMemo(
    () => (route ? route.photos.map((p) => ({ photo: p, stop: getPhotoStop(p.id, p.caption, coords) })) : []),
    [route, coords],
  );
  const photoPins = useMemo(
    () => photoStops.flatMap(({ stop }) => (stop.at ? [{ photoId: stop.photoId, coord: stop.at }] : [])),
    [photoStops],
  );
  const labels = useMemo<MapLabel[]>(() => {
    if (!route) return [];
    const turn = route.kind === 'out_and_back' ? turnaroundPoint(coords) : null;
    return [
      // Out-and-back markers past halfway would sit on top of the outbound ones.
      ...clearOfPhotos(
        thinKmMarkers(kmMarkers.filter((m) => !turn || m.km < route.distanceKm / 2 - 0.2)),
        photoPins,
        route.distanceKm,
      ).map((m) => ({
        id: `km-${m.km}`,
        text: String(m.km),
        coord: m.coord,
        tone: 'km' as const,
      })),
      ...(turn ? [{ id: 'turn', text: 'TURN', coord: turn, tone: 'finish' as const }] : []),
      ...(route.kind === 'one_way' ? [{ id: 'finish', text: 'FINISH', coord: route.finish, tone: 'finish' as const }] : []),
      { id: 'start', text: 'START', coord: route.start, tone: 'start' as const },
    ];
  }, [route, coords, kmMarkers, photoPins]);
  const arrows = useMemo(() => (route ? directionArrows(route, coords) : []), [route, coords]);
  const streetViews = useMemo(() => (route ? getStreetViews(route) : []), [route]);
  const polylines = useMemo(() => (route ? [{ id: route.id, coordinates: coords }] : []), [route, coords]);
  const earlierRuns = useMemo(
    () =>
      route
        ? findEarlierRunsOnRoute(route.id, route.name, recentWorkouts, recordings)
        : [],
    [route, recentWorkouts, recordings],
  );

  const loadWeather = async (targetRoute: RunningRoute, forceRefresh = false) => {
    setLoadingWeather(true);
    try {
      const next = await getConditionsForPoint(targetRoute.start, { forceRefresh });
      setVerdict(next);
    } finally {
      setLoadingWeather(false);
    }
  };

  useEffect(() => {
    if (!route) return;
    setMapLarge(false);
    setViewMissing(false);
    setVerdict(null);
    void loadWeather(route, false);
  }, [route]);

  if (!route) return null;

  const s = route.suitability;
  const guidance = userCoord ? guideToStart(userCoord, route.start) : null;
  const pace = usualPace(recentWorkouts);
  const minutes = Math.round((route.distanceKm * (pace ?? DEFAULT_PACE_SEC)) / 60);
  const climb =
    route.elevationDisplay === 'hilly' && route.elevationGainM > 0 ? `+${route.elevationGainM} m` : route.elevationDisplay === 'flat' ? 'Flat' : '--';

  const openStreetView = async (key: string, at: LatLng) => {
    setOpeningView(key);
    setViewMissing(false);
    const opened = await mapRef.current?.openStreetView(at);
    setOpeningView(null);
    if (!opened) setViewMissing(true);
  };

  const showPhoto = (photoId: string) => {
    const index = photoStops.findIndex(({ photo }) => photo.id === photoId);
    if (index < 0) return;
    setMapLarge(false);
    photoStripRef.current?.scrollTo({ x: index * (PHOTO_WIDTH + spacing.sm), animated: true });
  };
  const tone = verdict ? verdictTone(verdict.level) : null;

  const surfaceParts: string[] = [];
  if (s.surfaceMix.pavedPct > 0) surfaceParts.push(`${s.surfaceMix.pavedPct}% paved`);
  if (s.surfaceMix.boardwalkPct > 0) surfaceParts.push(`${s.surfaceMix.boardwalkPct}% boardwalk`);
  if (s.surfaceMix.trailPct > 0) surfaceParts.push(`${s.surfaceMix.trailPct}% trail`);
  if (s.surfaceMix.trackPct > 0) surfaceParts.push(`${s.surfaceMix.trackPct}% track`);

  const capitalise = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={mapLarge ? styles.mapLarge : { height: Math.round(windowHeight * 0.44) }}>
          <RunningMap
            ref={mapRef}
            polylines={polylines}
            labels={labels}
            arrows={arrows}
            photoPins={photoPins}
            onPressPhoto={showPhoto}
            toilets={s.toilets}
            waterPoints={s.waterPoints}
            showUserLocation={hasLocationPermission}
            onLocateMe={onLocateMe}
            focusCoords={coords}
            controlsBottom={spacing.xl}
            topCover={insets.top + 48}
          />
          <View style={[styles.statusBar, { height: insets.top }]} pointerEvents="none" />
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close route"
            style={({ pressed }) => [styles.closeBtn, { top: insets.top + spacing.xs }, pressed && styles.pressed]}
          >
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>

        <View style={[styles.sheet, mapLarge && { paddingBottom: insets.bottom + 76 }]}>
          <Pressable
            onPress={() => setMapLarge((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={mapLarge ? 'Show route details' : 'Make the map bigger'}
            style={styles.sheetHead}
          >
            <View style={styles.topCopy}>
              <Text style={styles.title} numberOfLines={2}>
                {route.name}
              </Text>
              <Text style={styles.subtitle}>
                {routeKindText(route.kind)}
                {route.laps && route.laps > 1 ? ` · ${route.laps} laps` : ''}
              </Text>
            </View>
            <View style={mapLarge && styles.flipped}>
              <ChevronDownIcon size={22} color={colors.inkSecondary} />
            </View>
          </Pressable>
          <View style={styles.statRow}>
            <View style={styles.stat}>
              <Text style={styles.statVal}>{route.distanceKm.toFixed(1)} km</Text>
              <Text style={styles.statLabel}>Distance</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statVal}>{minutes} min</Text>
              <Text style={styles.statLabel}>{pace ? 'At your pace' : 'At 7:00 /km'}</Text>
            </View>
            <View style={styles.stat}>
              <Text style={styles.statVal}>{climb}</Text>
              <Text style={styles.statLabel}>Climb</Text>
            </View>
          </View>
        </View>

        {!mapLarge ? (
        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 104 }]}>
          {/* Start point */}
          <View style={styles.startRow}>
            <View style={styles.startDot} />
            <View style={styles.topCopy}>
              <Text style={styles.startName}>Start at {route.startName}</Text>
              <Text style={styles.subtitle}>
                {guidance
                  ? guidance.atStart
                    ? 'You’re here now'
                    : guidance.where
                  : `${formatMetres(route.nearestMrt.distanceM)} from ${route.nearestMrt.name} MRT`}
              </Text>
              {guidance ? (
                <Text style={styles.subtitle}>
                  {formatMetres(route.nearestMrt.distanceM)} from {route.nearestMrt.name} MRT
                </Text>
              ) : null}
            </View>
          </View>

          {/* Scenery */}
          <View style={styles.section}>
            <Text style={styles.cardTitle}>What you’ll see</Text>
            <Text style={styles.body}>{route.description}</Text>
            {photoStops.length > 0 ? (
              <ScrollView
                ref={photoStripRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.bleed}
                contentContainerStyle={styles.photoStrip}
              >
                {photoStops.map(({ photo, stop }) => {
                  const src = getRoutePhotoSource(photo.assetKey);
                  if (!src) return null;
                  return (
                    <View key={photo.id} style={styles.photoCard}>
                      <Image source={src} style={styles.photo} resizeMode="cover" accessibilityLabel={stop.name} />
                      <Text style={styles.photoName} numberOfLines={1}>
                        {stop.name}
                        {stop.atKm !== undefined ? ` · ${stop.atKm < 0.1 ? 'at the start' : `${stop.atKm.toFixed(1)} km in`}` : ''}
                      </Text>
                      <Pressable
                        onPress={() => void Linking.openURL(photo.sourceUrl)}
                        accessibilityRole="link"
                        accessibilityLabel={`Photo by ${photo.author}, ${photo.licence}. Open source`}
                        hitSlop={8}
                        style={styles.creditRow}
                      >
                        <Text style={styles.creditText} numberOfLines={1}>
                          {photo.author} · {photo.licence}
                        </Text>
                        <ExternalLinkIcon size={12} color={colors.inkMuted} />
                      </Pressable>
                    </View>
                  );
                })}
              </ScrollView>
            ) : null}
            {Platform.OS === 'ios' && streetViews.length > 0 ? (
              <>
                <Text style={styles.streetTitle}>Look around at street level</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.bleed}
                  contentContainerStyle={styles.photoStrip}
                >
                  {streetViews.map((view) => (
                    <Pressable
                      key={view.key}
                      disabled={openingView !== null}
                      onPress={() => void openStreetView(view.key, view.at)}
                      accessibilityRole="button"
                      accessibilityLabel={`Look around at ${view.label}`}
                      style={({ pressed }) => [styles.viewChip, pressed && styles.pressed]}
                    >
                      {openingView === view.key ? (
                        <ActivityIndicator size="small" color={colors.inkSecondary} />
                      ) : (
                        <StreetViewIcon size={18} />
                      )}
                      <Text style={styles.viewChipText}>{view.label}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                {viewMissing ? (
                  <Text style={styles.muted}>Couldn’t open the street view. Check your internet and try again.</Text>
                ) : null}
              </>
            ) : null}
          </View>

          {/* Live conditions */}
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.cardTitle}>Conditions now</Text>
              <Pressable
                onPress={() => void loadWeather(route, true)}
                accessibilityRole="button"
                accessibilityLabel="Refresh weather"
                style={styles.refreshBtn}
                disabled={loadingWeather}
              >
                {loadingWeather ? (
                  <ActivityIndicator size="small" color={colors.inkSecondary} />
                ) : (
                  <RefreshIcon size={16} color={colors.inkSecondary} />
                )}
              </Pressable>
            </View>

            {verdict && tone ? (
              <View style={[styles.verdictBox, { backgroundColor: tone.bg, borderColor: tone.border }]}>
                <Text style={[styles.verdictHeadline, { color: tone.fg }]}>{verdict.headline}</Text>
                <Text style={styles.verdictDetail}>{verdict.detail}</Text>
              </View>
            ) : (
              <Text style={styles.muted}>Checking live readings from data.gov.sg…</Text>
            )}

            {verdict ? (
              <View style={styles.condGrid}>
                <View style={styles.condCell}>
                  <Text style={styles.condLabel}>Rain (5 min)</Text>
                  <Text style={styles.condVal}>
                    {verdict.conditions.rainfallMm !== undefined
                      ? `${verdict.conditions.rainfallMm.toFixed(1)} mm`
                      : '—'}
                  </Text>
                </View>
                <View style={styles.condCell}>
                  <Text style={styles.condLabel}>Heat (WBGT)</Text>
                  <Text style={styles.condVal}>
                    {verdict.conditions.wbgtC !== undefined
                      ? `${verdict.conditions.wbgtC.toFixed(1)}°C`
                      : verdict.conditions.temperatureC !== undefined
                        ? `${verdict.conditions.temperatureC.toFixed(1)}°C`
                        : '—'}
                  </Text>
                </View>
                <View style={styles.condCell}>
                  <Text style={styles.condLabel}>Haze (PSI)</Text>
                  <Text style={styles.condVal}>
                    {verdict.conditions.psi !== undefined ? Math.round(verdict.conditions.psi) : '—'}
                  </Text>
                </View>
                <View style={styles.condCell}>
                  <Text style={styles.condLabel}>UV</Text>
                  <Text style={styles.condVal}>
                    {verdict.conditions.uvIndex !== undefined ? verdict.conditions.uvIndex : '—'}
                  </Text>
                </View>
              </View>
            ) : null}
            <Text style={styles.smallNote}>
              Uses island-wide NEA readings from data.gov.sg. Your location is not sent.
            </Text>
          </View>

          {/* Description */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Good to know</Text>
            <View style={styles.infoLine}>
              <Text style={styles.infoLabel}>Suits</Text>
              <Text style={styles.infoValue}>{route.whoItSuits}</Text>
            </View>
            <View style={styles.suitRow}>
              <View style={styles.suitCopy}>
                <Text style={styles.infoLabel}>Best times</Text>
                <Text style={styles.infoValue}>{route.bestTimes}</Text>
              </View>
              <BasisTag basis="estimate" />
            </View>
          </View>

          {/* Suitability */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>What to expect</Text>
            <View style={styles.suitRow}>
              <View style={styles.suitCopy}>
                <Text style={styles.suitLabel}>Paths</Text>
                <Text style={styles.suitVal}>
                  {[
                    `${s.carFreePct}% car-free park/PCN`,
                    s.roadsidePct && s.roadsidePct > 0 ? `${s.roadsidePct}% beside a road` : null,
                    s.roadPct && s.roadPct > 0 ? `${s.roadPct}% street/crossing` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              <BasisTag basis={s.carFreeBasis} />
            </View>
            <View style={styles.suitRow}>
              <View style={styles.suitCopy}>
                <Text style={styles.suitLabel}>Road crossings</Text>
                <Text style={styles.suitVal}>{s.roadCrossings}</Text>
              </View>
              <BasisTag basis={s.roadCrossingsBasis} />
            </View>
            <View style={styles.suitRow}>
              <View style={styles.suitCopy}>
                <Text style={styles.suitLabel}>Surface mix</Text>
                <Text style={styles.suitVal}>{surfaceParts.join(' · ')}</Text>
              </View>
              <BasisTag basis={s.surfaceMix.basis} />
            </View>
            <View style={styles.suitRow}>
              <View style={styles.suitCopy}>
                <Text style={styles.suitLabel}>Night lighting</Text>
                <Text style={styles.suitVal}>
                  {s.lighting.litAtNight ? 'Lit' : 'Mostly unlit'} — {s.lighting.note}
                </Text>
              </View>
              <BasisTag basis={s.lighting.basis} />
            </View>
            <View style={styles.suitRow}>
              <View style={styles.suitCopy}>
                <Text style={styles.suitLabel}>Shade</Text>
                <Text style={styles.suitVal}>
                  {capitalise(s.shade.level)} — {s.shade.note}
                </Text>
              </View>
              <BasisTag basis={s.shade.basis} />
            </View>
            <View style={styles.suitRow}>
              <View style={styles.suitCopy}>
                <Text style={styles.suitLabel}>Likely crowds</Text>
                <Text style={styles.suitVal}>
                  {capitalise(s.crowds.level)} — {s.crowds.note}
                </Text>
              </View>
              <BasisTag basis={s.crowds.basis} />
            </View>
            <View style={styles.suitRow}>
              <View style={styles.suitCopy}>
                <Text style={styles.suitLabel}>Toilets & water near path</Text>
                <Text style={styles.suitVal}>
                  {s.toiletsCount} toilet{s.toiletsCount === 1 ? '' : 's'} · {s.waterCount} water point
                  {s.waterCount === 1 ? '' : 's'}
                </Text>
              </View>
              <BasisTag basis={s.toiletsBasis === 'data' && s.waterBasis === 'data' ? 'data' : 'estimate'} />
            </View>
          </View>

          {/* Elevation */}
          {route.elevationDisplay !== 'unknown' ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Elevation</Text>
              <ElevationChart
                profileM={route.elevationProfileM}
                gainM={route.elevationGainM}
                distanceKm={route.distanceKm}
                basis={route.elevationBasis}
                isFlat={route.isFlat}
                elevationDisplay={route.elevationDisplay}
              />
            </View>
          ) : null}

          {/* Earlier runs on this route */}
          {earlierRuns.length > 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Your earlier runs here</Text>
              {earlierRuns.slice(0, 5).map((effort) => (
                <Pressable
                  key={effort.id}
                  disabled={!effort.recording}
                  onPress={() => {
                    if (effort.recording) onOpenRecording(effort.recording, route);
                  }}
                  style={({ pressed }) => [styles.effortRow, pressed && effort.recording && styles.pressed]}
                  accessibilityRole={effort.recording ? 'button' : 'text'}
                >
                  <View style={styles.effortCopy}>
                    <Text style={styles.effortDate}>{shortDate(effort.dateKey)}</Text>
                    <Text style={styles.effortMeta}>
                      {effort.distanceKm.toFixed(2)} km · {formatDuration(effort.movingSec)}
                    </Text>
                  </View>
                  <Text style={styles.effortPace}>{formatRunTime(effort.paceSecPerKm)}/km</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
        ) : null}

        {/* Sticky bottom actions */}
        <View style={[styles.footer, { paddingBottom: Math.max(spacing.md, insets.bottom + spacing.xs) }]}>
          <Pressable
            onPress={() => void openDirectionsInAppleMaps(route.start.lat, route.start.lng, route.startName)}
            style={({ pressed }) => [styles.dirBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.dirBtnText}>Get to start</Text>
          </Pressable>
          <Pressable
            onPress={() => onStartRun(route)}
            style={({ pressed }) => [styles.startBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.startBtnText}>Run this route</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  statusBar: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.scrimGlass },
  mapLarge: { flex: 1 },
  sheet: {
    // Sits below the map, never over it: Apple's Legal link must stay visible.
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.md,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flipped: { transform: [{ rotate: '180deg' }] },
  statRow: { flexDirection: 'row' },
  stat: { flex: 1, gap: 1 },
  statVal: { fontSize: 19, lineHeight: 24, fontWeight: '700', letterSpacing: -0.3, color: colors.ink, ...tabularNums },
  statLabel: { fontSize: 13, color: colors.inkSecondary, ...tabularNums },
  startRow: { flexDirection: 'row', gap: spacing.md },
  startDot: {
    width: 16,
    height: 16,
    marginTop: 3,
    borderRadius: 8,
    borderWidth: 4,
    borderColor: colors.success,
    backgroundColor: colors.surface,
  },
  startName: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: colors.ink },
  section: { gap: spacing.sm },
  bleed: { marginHorizontal: -spacing.lg },
  photoStrip: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  photoCard: { width: PHOTO_WIDTH, gap: 2 },
  photoName: { marginTop: 4, fontSize: 14.5, lineHeight: 19, fontWeight: '600', color: colors.ink, ...tabularNums },
  streetTitle: { marginTop: spacing.sm, fontSize: 15, fontWeight: '700', color: colors.ink },
  viewChip: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  viewChipText: { fontSize: 14.5, fontWeight: '600', color: colors.ink, ...tabularNums },
  topCopy: { flex: 1, gap: 2 },
  title: { fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  subtitle: { fontSize: 13.5, lineHeight: 18, color: colors.inkSecondary, ...tabularNums },
  closeBtn: {
    position: 'absolute',
    left: spacing.md,
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xl },
  photo: { width: PHOTO_WIDTH, height: 168, borderRadius: radii.lg, backgroundColor: colors.surfaceSubtle },
  creditRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  creditText: { flexShrink: 1, fontSize: 12, lineHeight: 16, color: colors.inkMuted },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  cardTitle: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.25, color: colors.ink },
  refreshBtn: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceSubtle,
  },
  verdictBox: {
    borderRadius: radii.md,
    borderWidth: 1,
    padding: spacing.md,
    gap: 2,
  },
  verdictHeadline: { fontSize: 15.5, lineHeight: 21, fontWeight: '700' },
  verdictDetail: { fontSize: 13.5, lineHeight: 19, color: colors.inkSecondary, ...tabularNums },
  condGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  condCell: {
    flex: 1,
    minWidth: 74,
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.md,
    padding: spacing.sm,
    gap: 2,
  },
  condLabel: { fontSize: 11.5, fontWeight: '600', color: colors.inkMuted },
  condVal: { fontSize: 15, fontWeight: '700', color: colors.ink, ...tabularNums },
  muted: { fontSize: 14, color: colors.inkSecondary },
  smallNote: { fontSize: 12, lineHeight: 17, color: colors.inkMuted },
  body: { fontSize: 15, lineHeight: 22, color: colors.ink },
  infoLine: { gap: 2 },
  infoLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase', color: colors.inkMuted },
  infoValue: { fontSize: 14.5, lineHeight: 20, color: colors.inkSecondary },
  suitRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
  suitCopy: { flex: 1, gap: 2 },
  suitLabel: { fontSize: 13, fontWeight: '600', color: colors.inkMuted },
  suitVal: { fontSize: 14.5, lineHeight: 20, color: colors.ink, ...tabularNums },
  basisTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
    alignSelf: 'flex-start',
    marginTop: 2,
  },
  basisData: { backgroundColor: colors.proteinSoft },
  basisEst: { backgroundColor: colors.surfaceSubtle },
  basisText: { fontSize: 11, fontWeight: '700' },
  basisDataText: { color: colors.protein },
  basisEstText: { color: colors.inkSecondary },
  effortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
    gap: spacing.sm,
  },
  effortCopy: { flex: 1, gap: 1 },
  effortDate: { fontSize: 15, fontWeight: '600', color: colors.ink },
  effortMeta: { fontSize: 13, color: colors.inkSecondary, ...tabularNums },
  effortPace: { fontSize: 15, fontWeight: '700', color: colors.primaryDark, ...tabularNums },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  dirBtn: {
    minHeight: 48,
    flex: 1,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dirBtnText: { fontSize: 15.5, fontWeight: '700', color: colors.ink },
  startBtn: {
    minHeight: 48,
    flex: 1.4,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startBtnText: { fontSize: 16, fontWeight: '700', color: colors.inkInverse },
  pressed: { opacity: 0.78 },
});
