import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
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
import { openDirectionsInAppleMaps } from '../services/locationService';
import { getConditionsForPoint } from '../services/weatherService';
import { findEarlierRunsOnRoute } from '../storage/runRecordings';
import type {
  ConditionsVerdict,
  DataBasis,
  MapStyleMode,
  RecordedRun,
  RunningRoute,
} from '../types';
import { ElevationChart } from './ElevationChart';
import { RunningMap } from './RunningMap';

const SCREEN_W = Dimensions.get('window').width;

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
  onClose,
  onStartRun,
  onOpenRecording,
}: {
  route: RunningRoute | null;
  recentWorkouts: readonly WorkoutSession[];
  recordings: readonly RecordedRun[];
  hasLocationPermission: boolean;
  onClose: () => void;
  onStartRun: (route: RunningRoute) => void;
  onOpenRecording: (recording: RecordedRun, route: RunningRoute) => void;
}) {
  const insets = useSafeAreaInsets();
  const [mapStyle, setMapStyle] = useState<MapStyleMode>('standard');
  const [showPois, setShowPois] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [verdict, setVerdict] = useState<ConditionsVerdict | null>(null);
  const [loadingWeather, setLoadingWeather] = useState(false);

  const coords = useMemo(() => (route ? getRouteCoordinates(route) : []), [route]);
  const kmMarkers = useMemo(() => (route ? getRouteKmMarkers(route) : []), [route]);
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
    setPhotoIndex(0);
    setVerdict(null);
    void loadWeather(route, false);
  }, [route]);

  if (!route) return null;

  const s = route.suitability;
  const photos = route.photos;
  const activePhoto = photos[photoIndex] ?? photos[0];
  const tone = verdict ? verdictTone(verdict.level) : null;
  const isLoopOrTrack = route.kind === 'loop' || route.kind === 'track';

  const surfaceParts: string[] = [];
  if (s.surfaceMix.pavedPct > 0) surfaceParts.push(`${s.surfaceMix.pavedPct}% paved`);
  if (s.surfaceMix.boardwalkPct > 0) surfaceParts.push(`${s.surfaceMix.boardwalkPct}% boardwalk`);
  if (s.surfaceMix.trailPct > 0) surfaceParts.push(`${s.surfaceMix.trailPct}% trail`);
  if (s.surfaceMix.trackPct > 0) surfaceParts.push(`${s.surfaceMix.trackPct}% track`);

  const capitalise = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.topBar}>
          <View style={styles.topCopy}>
            <Text style={styles.title} numberOfLines={2}>
              {route.name}
            </Text>
            <Text style={styles.subtitle}>
              {route.distanceKm.toFixed(1)} km · {route.startName}
              {route.laps && route.laps > 1 ? ` · ${route.laps} laps` : ''}
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close route"
            style={styles.closeBtn}
          >
            <XIcon size={18} color={colors.ink} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 104 }]}>
          {/* Photos */}
          {photos.length > 0 ? (
            <View style={styles.photoBlock}>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => {
                  const idx = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, SCREEN_W - spacing.lg * 2));
                  setPhotoIndex(Math.max(0, Math.min(photos.length - 1, idx)));
                }}
              >
                {photos.map((photo) => {
                  const src = getRoutePhotoSource(photo.assetKey);
                  if (!src) return null;
                  return (
                    <Image
                      key={photo.id}
                      source={src}
                      style={[styles.photo, { width: SCREEN_W - spacing.lg * 2 }]}
                      resizeMode="cover"
                    />
                  );
                })}
              </ScrollView>
              {activePhoto ? (
                <View style={styles.creditRow}>
                  <Text style={styles.creditText} numberOfLines={2}>
                    {activePhoto.caption ? `${activePhoto.caption} · ` : ''}
                    Photo: {activePhoto.author} · {activePhoto.licence}
                  </Text>
                  <Pressable
                    onPress={() => void Linking.openURL(activePhoto.sourceUrl)}
                    accessibilityRole="link"
                    accessibilityLabel="Open photo source"
                    hitSlop={8}
                    style={styles.creditLink}
                  >
                    <Text style={styles.creditLinkLabel}>Source</Text>
                    <ExternalLinkIcon size={13} color={colors.primaryDark} />
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}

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

          {/* Map */}
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.cardTitle}>Route map</Text>
              <Pressable
                onPress={() => setShowPois((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ selected: showPois }}
                style={[styles.poiToggle, showPois && styles.poiToggleActive]}
              >
                <Text style={[styles.poiToggleText, showPois && styles.poiToggleTextActive]}>
                  {showPois ? 'Hide water & toilets' : 'Show water & toilets'}
                </Text>
              </Pressable>
            </View>
            <RunningMap
              height={260}
              mapStyle={mapStyle}
              onChangeMapStyle={setMapStyle}
              polylines={[{ id: route.id, coordinates: coords, color: colors.primary, width: 4.5 }]}
              start={route.start}
              finish={isLoopOrTrack ? null : route.finish}
              kmMarkers={kmMarkers}
              toilets={s.toilets}
              waterPoints={s.waterPoints}
              showPois={showPois}
              showUserLocation={hasLocationPermission}
              focusCoords={coords}
            />
            <Text style={styles.smallNote}>
              Nearest MRT: {route.nearestMrt.name} ({Math.round(route.nearestMrt.distanceM)} m from start)
              {route.publishedDistanceKm
                ? ` · Published length: ${route.publishedDistanceKm.toFixed(1)} km`
                : ''}
            </Text>
          </View>

          {/* Description */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>About this route</Text>
            <Text style={styles.body}>{route.description}</Text>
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

        {/* Sticky bottom actions */}
        <View style={[styles.footer, { paddingBottom: Math.max(spacing.md, insets.bottom + spacing.xs) }]}>
          <Pressable
            onPress={() => void openDirectionsInAppleMaps(route.start.lat, route.start.lng, route.startName)}
            style={({ pressed }) => [styles.dirBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.dirBtnText}>Directions</Text>
          </Pressable>
          <Pressable
            onPress={() => onStartRun(route)}
            style={({ pressed }) => [styles.startBtn, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Text style={styles.startBtnText}>Start run</Text>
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
  subtitle: { fontSize: 13.5, lineHeight: 18, color: colors.inkSecondary, ...tabularNums },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: spacing.lg, gap: spacing.md },
  photoBlock: { gap: spacing.xs },
  photo: {
    height: 210,
    borderRadius: radii.xl,
    backgroundColor: colors.surfaceSubtle,
  },
  creditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: 2,
  },
  creditText: { flex: 1, fontSize: 11.5, lineHeight: 15, color: colors.inkMuted },
  creditLink: {
    minWidth: 44,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  creditLinkLabel: { fontSize: 12, fontWeight: '700', color: colors.primaryDark },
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
  poiToggle: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceSubtle,
    justifyContent: 'center',
  },
  poiToggleActive: { backgroundColor: colors.fatSoft },
  poiToggleText: { fontSize: 12.5, fontWeight: '600', color: colors.inkSecondary },
  poiToggleTextActive: { color: colors.fatDark },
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
