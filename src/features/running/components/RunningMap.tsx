import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle as SvgCircle, Polyline as SvgPolyline } from 'react-native-svg';
import type { ImageRef } from 'expo-image';
import { colors, radii, spacing } from '../../../theme/tokens';
import { ARROW_PINS, ROUTE_PINS } from '../data/routePins';
import { labelSides, splitAtHairpins } from '../engine/guidance';
import { cameraForCoordinates } from '../engine/polyline';
import type { LatLng, MapStyleMode, RoutePoi } from '../types';
import { FitRouteIcon, LayersIcon, LocateIcon } from './RunIcons';

export interface MapPolylineItem {
  id: string;
  coordinates: LatLng[];
  color?: string;
  width?: number;
  /** Draw above the other lines, e.g. the runner's own path over the planned route. */
  onTop?: boolean;
}

/** Text label drawn on the map, such as START or a km number. */
export interface MapLabel {
  id: string;
  text: string;
  coord: LatLng;
  tone: 'start' | 'finish' | 'km';
}

export interface RunningMapHandle {
  /** Opens Apple Look Around. Resolves false when there is no imagery there. */
  openStreetView: (at: LatLng) => Promise<boolean>;
}

export interface RunningMapProps {
  polylines: MapPolylineItem[];
  labels?: MapLabel[];
  /** Direction-of-travel badges. */
  arrows?: Array<{ coord: LatLng; bearing: number }>;
  photoPins?: Array<{ photoId: string; coord: LatLng }>;
  onPressPhoto?: (photoId: string) => void;
  toilets?: RoutePoi[];
  waterPoints?: RoutePoi[];
  overviewMarkers?: Array<{ id: string; title: string; coord: LatLng; selected?: boolean }>;
  onPressMarker?: (id: string) => void;
  /** Points to keep in view. The camera refits when they change. */
  focusCoords?: LatLng[];
  showUserLocation?: boolean;
  /** Keeps the camera on this point until the person moves the map. */
  followCenter?: LatLng | null;
  /** Finds the person, asking for location if needed. The map then centres on them. */
  onLocateMe: () => Promise<LatLng | null>;
  /** Space above the floating buttons, e.g. below a floating header. */
  controlsBottom?: number;
  /** Height covered by a floating header, kept clear when fitting a route. */
  topCover?: number;
}

/** Stronger than the app's card shadow: these buttons sit on busy map tiles. */
const mapShadow = {
  shadowColor: colors.ink,
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.18,
  shadowRadius: 6,
  elevation: 4,
};

const FOLLOW_ZOOM = 16.4;
const SCENIC_POIS = [
  'PARK', 'NATIONAL_PARK', 'BEACH', 'MARINA', 'LANDMARK', 'NATIONAL_MONUMENT', 'MUSEUM', 'STADIUM', 'PUBLIC_TRANSPORT', 'RESTROOM',
];
const LABEL_TONES: Record<MapLabel['tone'], { bg: string; fg: string }> = {
  start: { bg: colors.protein, fg: colors.inkInverse },
  finish: { bg: colors.ink, fg: colors.inkInverse },
  km: { bg: colors.surface, fg: colors.ink },
};

// Remembered while the app is open so the choice carries between run screens.
let rememberedStyle: MapStyleMode = 'standard';

const arrowPin = (bearing: number) => `arrow:${Math.round(bearing / 22.5) % 16}`;

/** Loads photo and arrow pins as native images. Missing pins are skipped. */
function usePinImages(ids: string): Record<string, ImageRef> {
  const [images, setImages] = useState<Record<string, ImageRef>>({});
  useEffect(() => {
    if (Platform.OS !== 'ios' || !ids) {
      setImages({});
      return;
    }
    let active = true;
    void (async () => {
      const { Image } = await import('expo-image');
      const loaded: Record<string, ImageRef> = {};
      for (const id of ids.split('|')) {
        const source = id.startsWith('arrow:') ? ARROW_PINS[Number(id.slice(6))] : ROUTE_PINS[id];
        if (!source) continue;
        try {
          loaded[id] = await Image.loadAsync(source);
        } catch {
          // The photo strip still shows this photo.
        }
      }
      if (active) setImages(loaded);
    })();
    return () => {
      active = false;
    };
  }, [ids]);
  return images;
}

function SvgFallbackMap({
  height,
  polylines,
  start,
  finish,
}: {
  height: number;
  polylines: MapPolylineItem[];
  start?: LatLng | null;
  finish?: LatLng | null;
}) {
  const allPts = useMemo(
    () => [
      ...polylines.flatMap((p) => p.coordinates),
      ...(start ? [start] : []),
      ...(finish ? [finish] : []),
    ],
    [polylines, start, finish],
  );
  if (allPts.length === 0) {
    return (
      <View style={[styles.fallback, { height }]}>
        <Text style={styles.fallbackText}>Map preview</Text>
      </View>
    );
  }
  const minLat = Math.min(...allPts.map((p) => p.lat));
  const maxLat = Math.max(...allPts.map((p) => p.lat));
  const minLng = Math.min(...allPts.map((p) => p.lng));
  const maxLng = Math.max(...allPts.map((p) => p.lng));
  const w = 320;
  const h = Math.max(120, height);
  const pad = 20;
  const spanLat = Math.max(0.001, maxLat - minLat);
  const spanLng = Math.max(0.001, maxLng - minLng);
  const project = (c: LatLng) => ({
    x: pad + ((c.lng - minLng) / spanLng) * (w - pad * 2),
    y: h - pad - ((c.lat - minLat) / spanLat) * (h - pad * 2),
  });

  return (
    <View style={[styles.fallback, { height }]}>
      <Svg width="100%" height={height} viewBox={`0 0 ${w} ${h}`}>
        {polylines.map((line) => (
          <SvgPolyline
            key={line.id}
            points={line.coordinates
              .map((pt) => {
                const { x, y } = project(pt);
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ')}
            fill="none"
            stroke={line.color ?? colors.primary}
            strokeWidth={line.width ?? 3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {start ? (
          <SvgCircle cx={project(start).x} cy={project(start).y} r={6} fill={colors.protein} stroke={colors.surface} strokeWidth={2} />
        ) : null}
        {finish ? (
          <SvgCircle cx={project(finish).x} cy={project(finish).y} r={5} fill={colors.ink} stroke={colors.surface} strokeWidth={2} />
        ) : null}
      </Svg>
    </View>
  );
}

/**
 * Full-bleed route map. Apple Maps on iOS (via `expo-maps`, no API key), with
 * floating map-type, fit-route and centre-on-me buttons.
 */
export const RunningMap = forwardRef<RunningMapHandle, RunningMapProps>(function RunningMap(
  {
    polylines,
    labels = [],
    arrows = [],
    photoPins = [],
    onPressPhoto,
    toilets = [],
    waterPoints = [],
    overviewMarkers = [],
    onPressMarker,
    focusCoords,
    showUserLocation = false,
    followCenter = null,
    onLocateMe,
    controlsBottom = spacing.md,
    topCover = 0,
  },
  ref,
) {
  const appleRef = useRef<import('expo-maps').AppleMaps.MapView | null>(null);
  const androidRef = useRef<import('./RunningMapAndroid').RunningMapAndroidHandle | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [mapStyle, setMapStyleState] = useState<MapStyleMode>(rememberedStyle);
  const [layersOpen, setLayersOpen] = useState(false);
  const [showPois, setShowPois] = useState(false);
  const [movedByHand, setMovedByHand] = useState(false);
  const pins = usePinImages(
    [...new Set([...arrows.map((a) => arrowPin(a.bearing)), ...photoPins.map((p) => p.photoId)])].join('|'),
  );
  const hasPois = toilets.length + waterPoints.length > 0;

  const setMapStyle = (next: MapStyleMode) => {
    rememberedStyle = next;
    setMapStyleState(next);
  };

  const moveCamera = useCallback((cam: { latitude: number; longitude: number; zoom: number }) => {
    if (Platform.OS === 'android') {
      androidRef.current?.moveCamera(cam);
      return;
    }
    if (Platform.OS !== 'ios') return;
    void appleRef.current
      ?.setCameraPosition({ coordinates: { latitude: cam.latitude, longitude: cam.longitude }, zoom: cam.zoom })
      .catch(() => {});
  }, []);

  const fitPoints = useMemo(() => {
    if (focusCoords && focusCoords.length > 0) return focusCoords;
    if (polylines.length > 0) return polylines.flatMap((p) => p.coordinates);
    return overviewMarkers.map((m) => m.coord);
  }, [focusCoords, polylines, overviewMarkers]);

  const fitKey = useMemo(() => {
    const first = focusCoords?.[0];
    const last = focusCoords?.[focusCoords.length - 1];
    if (!focusCoords || !first || !last) return '';
    return [focusCoords.length, first.lat, first.lng, last.lat, last.lng].map((n) => n.toFixed(4)).join(':');
  }, [focusCoords]);

  // The right side holds the buttons; START and FINISH labels need room beside the line.
  const sides = labelSides(fitPoints, labels);
  const viewport = useMemo(
    () => size && { ...size, padding: { top: topCover + 34, right: sides.right, bottom: 34, left: sides.left } },
    [size, topCover, sides.left, sides.right],
  );
  const fitRoute = useCallback(() => {
    if (viewport) moveCamera(cameraForCoordinates(fitPoints, viewport));
  }, [fitPoints, moveCamera, viewport]);

  // Fixed at mount: later camera moves go through the ref so re-renders never jerk the map.
  const [initialCamera, setInitialCamera] = useState<ReturnType<typeof cameraForCoordinates> | null>(null);
  useEffect(() => {
    if (!viewport || initialCamera) return;
    setInitialCamera(
      followCenter
        ? { latitude: followCenter.lat, longitude: followCenter.lng, zoom: FOLLOW_ZOOM }
        : cameraForCoordinates(fitPoints, viewport),
    );
  }, [viewport, initialCamera, followCenter, fitPoints]);

  // The native map ignores camera moves until it has appeared, and stacks lines in
  // the order they arrive, so follow, refit and top lines wait for it.
  const [mapReady, setMapReady] = useState(false);
  const mounted = initialCamera !== null;
  useEffect(() => {
    if (!mounted) return;
    const timer = setTimeout(() => setMapReady(true), 700);
    return () => clearTimeout(timer);
  }, [mounted]);

  // Refit when the shown route or the map's size changes.
  const following = followCenter !== null;
  useEffect(() => {
    if (mapReady && !following && fitKey) {
      setMovedByHand(false);
      fitRoute();
    }
    // fitRoute changes with every new points array; fitKey says when the points really differ.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, fitKey, following, size?.height, topCover]);

  useEffect(() => {
    if (mapReady && followCenter && !movedByHand) {
      moveCamera({ latitude: followCenter.lat, longitude: followCenter.lng, zoom: FOLLOW_ZOOM });
    }
  }, [mapReady, followCenter, movedByHand, moveCamera]);

  useImperativeHandle(ref, () => ({
    openStreetView: async (at) => {
      if (Platform.OS !== 'ios' || !appleRef.current) return false;
      try {
        await appleRef.current.openLookAroundAsync({ latitude: at.lat, longitude: at.lng });
        return true;
      } catch {
        return false;
      }
    },
  }));

  const lines = useMemo(
    () =>
      polylines.filter((p) => mapReady || !p.onTop).flatMap((p) => {
        const parts = splitAtHairpins(p.coordinates).map((part) => part.map((c) => ({ latitude: c.lat, longitude: c.lng })));
        const width = p.width ?? 5;
        // White edge under the line so it stays readable on parks, water and satellite.
        return [
          ...parts.map((coordinates, i) => ({ id: `${p.id}-edge-${i}`, coordinates, color: colors.surface, width: width + 4 })),
          ...parts.map((coordinates, i) => ({ id: `${p.id}-${i}`, coordinates, color: p.color ?? colors.primary, width })),
        ];
      }),
    [polylines, mapReady],
  );

  const renderNativeMap = () => {
    if (!size || !initialCamera) return null;
    const start = labels.find((l) => l.tone === 'start')?.coord;
    const finish = labels.find((l) => l.tone === 'finish')?.coord;
    const fallback = <SvgFallbackMap height={size.height} polylines={polylines} start={start} finish={finish} />;
    const cameraPosition = {
      coordinates: { latitude: initialCamera.latitude, longitude: initialCamera.longitude },
      zoom: initialCamera.zoom,
    };

    try {
      if (Platform.OS === 'android') {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { RunningMapAndroid } = require('./RunningMapAndroid') as typeof import('./RunningMapAndroid');
        return (
          <RunningMapAndroid
            ref={androidRef}
            initialCamera={initialCamera}
            mapStyle={mapStyle}
            polylines={polylines.filter((p) => mapReady || !p.onTop)}
            labels={labels}
            arrows={arrows}
            photoPins={photoPins}
            onPressPhoto={onPressPhoto}
            toilets={toilets}
            waterPoints={waterPoints}
            showPois={showPois}
            overviewMarkers={overviewMarkers}
            onPressMarker={onPressMarker}
            showUserLocation={showUserLocation}
            onMapReady={() => setMapReady(true)}
            onUserMove={() => !movedByHand && setMovedByHand(true)}
          />
        );
      }
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { AppleMaps } = require('expo-maps') as typeof import('expo-maps');
      if (Platform.OS === 'ios' && AppleMaps?.View) {
        return (
          <AppleMaps.View
            ref={appleRef}
            style={StyleSheet.absoluteFill}
            cameraPosition={cameraPosition}
            properties={{
              mapType: mapStyle === 'standard' ? AppleMaps.MapType.STANDARD : AppleMaps.MapType.HYBRID,
              elevation: AppleMaps.MapStyleElevation.REALISTIC,
              isMyLocationEnabled: showUserLocation,
              selectionEnabled: false,
              // Runners need sights, trains, toilets and water, not shops.
              pointsOfInterest: { including: SCENIC_POIS as never },
            }}
            uiSettings={{
              compassEnabled: false,
              scaleBarEnabled: false,
              myLocationButtonEnabled: false,
              togglePitchEnabled: false,
            }}
            polylines={lines}
            annotations={[
              ...arrows
                .filter((a) => pins[arrowPin(a.bearing)])
                .map((a, i) => ({
                  id: `arrow-${i}`,
                  icon: pins[arrowPin(a.bearing)],
                  coordinates: { latitude: a.coord.lat, longitude: a.coord.lng },
                })),
              ...labels.map((l) => ({
                id: l.id,
                text: l.text,
                coordinates: { latitude: l.coord.lat, longitude: l.coord.lng },
                backgroundColor: LABEL_TONES[l.tone].bg,
                textColor: LABEL_TONES[l.tone].fg,
              })),
              ...photoPins
                .filter((p) => pins[p.photoId])
                .map((p) => ({
                  id: `photo:${p.photoId}`,
                  icon: pins[p.photoId],
                  coordinates: { latitude: p.coord.lat, longitude: p.coord.lng },
                })),
            ]}
            onAnnotationClick={(a) => {
              if (a.id?.startsWith('photo:')) onPressPhoto?.(a.id.slice(6));
            }}
            markers={[
              ...overviewMarkers.map((m) => ({
                id: m.id,
                title: m.title,
                coordinates: { latitude: m.coord.lat, longitude: m.coord.lng },
                tintColor: m.selected ? colors.primary : colors.ink,
                systemImage: 'figure.run',
              })),
              ...(showPois
                ? [
                    ...toilets.slice(0, 12).map((t, i) => ({
                      id: `toilet-${i}`,
                      title: 'Toilet',
                      coordinates: { latitude: t.lat, longitude: t.lng },
                      tintColor: colors.inkSecondary,
                      systemImage: 'toilet.fill',
                    })),
                    ...waterPoints.slice(0, 12).map((w, i) => ({
                      id: `water-${i}`,
                      title: 'Water',
                      coordinates: { latitude: w.lat, longitude: w.lng },
                      tintColor: colors.fat,
                      systemImage: 'drop.fill',
                    })),
                  ]
                : []),
            ]}
            onMarkerClick={(m) => {
              if (m.id && overviewMarkers.some((o) => o.id === m.id)) onPressMarker?.(m.id);
            }}
          />
        );
      }
      return fallback;
    } catch {
      return fallback;
    }
  };

  return (
    <View
      style={styles.container}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) setSize({ width, height });
      }}
    >
      <View style={StyleSheet.absoluteFill} onTouchMove={() => !movedByHand && setMovedByHand(true)}>
        {renderNativeMap()}
      </View>

      <View style={[styles.controls, { bottom: controlsBottom }]} pointerEvents="box-none">
        {layersOpen ? (
          <View style={styles.layerMenu}>
            {(
              [
                ['Map', mapStyle === 'standard', () => setMapStyle('standard')],
                [Platform.OS === 'android' ? 'Minimal' : 'Satellite', mapStyle !== 'standard', () => setMapStyle('hybrid')],
                ...(hasPois ? [['Toilets and water', showPois, () => setShowPois((v) => !v)] as const] : []),
              ] as ReadonlyArray<readonly [string, boolean, () => void]>
            ).map(([label, on, press]) => (
              <Pressable
                key={label}
                onPress={press}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[styles.layerItem, on && styles.layerItemOn]}
              >
                <Text style={[styles.layerText, on && styles.layerTextOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={styles.buttonStack}>
          <MapButton label="Map type" active={layersOpen} onPress={() => setLayersOpen((v) => !v)}>
            <LayersIcon color={layersOpen ? colors.primaryDark : colors.ink} />
          </MapButton>
          {fitPoints.length > 1 ? (
            <MapButton
              label="Show whole route"
              onPress={() => {
                setMovedByHand(true);
                fitRoute();
              }}
            >
              <FitRouteIcon />
            </MapButton>
          ) : null}
          <MapButton
            label="Show where I am"
            onPress={() => {
              setMovedByHand(false);
              void onLocateMe().then((at) => {
                if (at) moveCamera({ latitude: at.lat, longitude: at.lng, zoom: FOLLOW_ZOOM });
              });
            }}
          >
            <LocateIcon filled={following && !movedByHand} color={following && !movedByHand ? colors.fat : colors.ink} />
          </MapButton>
        </View>
      </View>
    </View>
  );
});

function MapButton({
  label,
  active = false,
  onPress,
  children,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: active }}
      style={({ pressed }) => [styles.mapButton, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceSubtle, overflow: 'hidden' },
  fallback: {
    width: '100%',
    backgroundColor: colors.surfaceWarm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: { fontSize: 13, color: colors.inkMuted },
  controls: {
    position: 'absolute',
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  buttonStack: { gap: spacing.sm },
  mapButton: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    ...mapShadow,
  },
  layerMenu: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: spacing.xs,
    ...mapShadow,
  },
  layerItem: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radii.sm,
    justifyContent: 'center',
  },
  layerItemOn: { backgroundColor: colors.primarySoft },
  layerText: { fontSize: 14.5, fontWeight: '600', color: colors.ink },
  layerTextOn: { color: colors.primaryDark, fontWeight: '700' },
  pressed: { opacity: 0.75 },
});
