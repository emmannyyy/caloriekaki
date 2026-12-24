import React, { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
  TransformRequestManager,
  UserLocation,
  type CameraRef,
} from '@maplibre/maplibre-react-native';
import { colors, radii, spacing } from '../../../theme/tokens';
import { ARROW_PINS, ROUTE_PINS } from '../data/routePins';
import { splitAtHairpins } from '../engine/guidance';
import type { LatLng, MapStyleMode, RoutePoi } from '../types';
import type { MapLabel, MapPolylineItem } from './RunningMap';

const OPENFREEMAP_STYLES: Record<MapStyleMode, string> = {
  standard: 'https://tiles.openfreemap.org/styles/liberty',
  hybrid: 'https://tiles.openfreemap.org/styles/positron',
  satellite: 'https://tiles.openfreemap.org/styles/positron',
};

const LABEL_TONES: Record<MapLabel['tone'], { bg: string; fg: string }> = {
  start: { bg: colors.protein, fg: colors.inkInverse },
  finish: { bg: colors.ink, fg: colors.inkInverse },
  km: { bg: colors.surface, fg: colors.ink },
};

let userAgentRegistered = false;
function ensureUserAgent() {
  if (userAgentRegistered) return;
  userAgentRegistered = true;
  try {
    TransformRequestManager.addHeader({
      id: 'otterly-openfreemap-ua',
      match: 'tiles\\.openfreemap\\.org',
      name: 'User-Agent',
      value: 'OtterlyFit/1.0 (+https://otterlyfit.emmanbuilds.com)',
    });
  } catch {
    // Non-fatal; tile requests still work if header API is unavailable in tests.
  }
}

export interface RunningMapAndroidHandle {
  moveCamera: (cam: { latitude: number; longitude: number; zoom: number }) => void;
}

export interface RunningMapAndroidProps {
  initialCamera: { latitude: number; longitude: number; zoom: number };
  mapStyle: MapStyleMode;
  polylines: MapPolylineItem[];
  labels: MapLabel[];
  arrows: Array<{ coord: LatLng; bearing: number }>;
  photoPins: Array<{ photoId: string; coord: LatLng }>;
  onPressPhoto?: (photoId: string) => void;
  toilets: RoutePoi[];
  waterPoints: RoutePoi[];
  showPois: boolean;
  overviewMarkers: Array<{ id: string; title: string; coord: LatLng; selected?: boolean }>;
  onPressMarker?: (id: string) => void;
  showUserLocation: boolean;
  onMapReady: () => void;
  onUserMove: () => void;
}

const arrowPin = (bearing: number) => ARROW_PINS[Math.round(bearing / 22.5) % 16];

function toLineFeatureCollection(items: readonly MapPolylineItem[]): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features: Array<GeoJSON.Feature<GeoJSON.LineString>> = [];
  for (const line of items) {
    const parts = splitAtHairpins(line.coordinates);
    const width = line.width ?? 5;
    const color = line.color ?? colors.primary;
    parts.forEach((part, idx) => {
      if (part.length < 2) return;
      features.push({
        type: 'Feature',
        id: `${line.id}-${idx}`,
        properties: { color, width, casingWidth: width + 4 },
        geometry: {
          type: 'LineString',
          coordinates: part.map((c) => [c.lng, c.lat]),
        },
      });
    });
  }
  return { type: 'FeatureCollection', features };
}

export const RunningMapAndroid = forwardRef<RunningMapAndroidHandle, RunningMapAndroidProps>(
  function RunningMapAndroid(
    {
      initialCamera,
      mapStyle,
      polylines,
      labels,
      arrows,
      photoPins,
      onPressPhoto,
      toilets,
      waterPoints,
      showPois,
      overviewMarkers,
      onPressMarker,
      showUserLocation,
      onMapReady,
      onUserMove,
    },
    ref,
  ) {
    ensureUserAgent();
    const cameraRef = useRef<CameraRef | null>(null);

    useImperativeHandle(ref, () => ({
      moveCamera: (cam) => {
        cameraRef.current?.easeTo({
          center: [cam.longitude, cam.latitude],
          zoom: cam.zoom,
          duration: 350,
        });
      },
    }));

    const baseGeoJson = useMemo(
      () => toLineFeatureCollection(polylines.filter((p) => !p.onTop)),
      [polylines],
    );
    const topGeoJson = useMemo(
      () => toLineFeatureCollection(polylines.filter((p) => p.onTop)),
      [polylines],
    );

    return (
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={OPENFREEMAP_STYLES[mapStyle]}
        androidView="texture"
        compass={false}
        scaleBar={false}
        logo={false}
        attribution={true}
        attributionPosition={{ bottom: 8, left: 8 }}
        touchPitch={false}
        onDidFinishLoadingStyle={onMapReady}
        onRegionWillChange={(e) => {
          if (e.nativeEvent.userInteraction) onUserMove();
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: [initialCamera.longitude, initialCamera.latitude],
            zoom: initialCamera.zoom,
          }}
        />

        {baseGeoJson.features.length > 0 ? (
          <GeoJSONSource id="route-lines-base" data={baseGeoJson}>
            <Layer
              id="route-casing-base"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': colors.surface,
                'line-width': ['get', 'casingWidth'],
              }}
            />
            <Layer
              id="route-core-base"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': ['get', 'color'],
                'line-width': ['get', 'width'],
              }}
            />
          </GeoJSONSource>
        ) : null}

        {topGeoJson.features.length > 0 ? (
          <GeoJSONSource id="route-lines-top" data={topGeoJson}>
            <Layer
              id="route-casing-top"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': colors.surface,
                'line-width': ['get', 'casingWidth'],
              }}
            />
            <Layer
              id="route-core-top"
              type="line"
              layout={{ 'line-cap': 'round', 'line-join': 'round' }}
              paint={{
                'line-color': ['get', 'color'],
                'line-width': ['get', 'width'],
              }}
            />
          </GeoJSONSource>
        ) : null}

        {arrows.map((arrow, idx) => {
          const src = arrowPin(arrow.bearing);
          if (!src) return null;
          return (
            <Marker key={`arrow-${idx}`} id={`arrow-${idx}`} lngLat={[arrow.coord.lng, arrow.coord.lat]} anchor="center">
              <View pointerEvents="none" style={styles.arrowWrap}>
                <Image source={src} style={styles.arrowImg} resizeMode="contain" />
              </View>
            </Marker>
          );
        })}

        {labels.map((label) => {
          const tone = LABEL_TONES[label.tone];
          const isKm = label.tone === 'km';
          return (
            <Marker key={label.id} id={label.id} lngLat={[label.coord.lng, label.coord.lat]} anchor="center">
              <View
                pointerEvents="none"
                style={[
                  isKm ? styles.kmBadge : styles.endpointBadge,
                  { backgroundColor: tone.bg },
                ]}
              >
                <Text style={[isKm ? styles.kmText : styles.endpointText, { color: tone.fg }]}>
                  {label.text}
                </Text>
              </View>
            </Marker>
          );
        })}

        {photoPins.map((pin) => {
          const src = ROUTE_PINS[pin.photoId];
          if (!src) return null;
          return (
            <Marker
              key={`photo-${pin.photoId}`}
              id={`photo-${pin.photoId}`}
              lngLat={[pin.coord.lng, pin.coord.lat]}
              anchor="center"
              onPress={() => onPressPhoto?.(pin.photoId)}
            >
              <Pressable onPress={() => onPressPhoto?.(pin.photoId)} style={styles.photoPin}>
                <Image source={src} style={styles.photoImg} resizeMode="cover" />
              </Pressable>
            </Marker>
          );
        })}

        {overviewMarkers.map((marker) => (
          <Marker
            key={marker.id}
            id={marker.id}
            lngLat={[marker.coord.lng, marker.coord.lat]}
            anchor="center"
            onPress={() => onPressMarker?.(marker.id)}
          >
            <Pressable
              onPress={() => onPressMarker?.(marker.id)}
              style={[styles.overviewPin, marker.selected && styles.overviewPinSelected]}
              accessibilityRole="button"
              accessibilityLabel={marker.title}
            >
              <View style={[styles.overviewDot, marker.selected && styles.overviewDotSelected]} />
            </Pressable>
          </Marker>
        ))}

        {showPois
          ? [
              ...toilets.slice(0, 12).map((t, i) => (
                <Marker key={`toilet-${i}`} id={`toilet-${i}`} lngLat={[t.lng, t.lat]} anchor="center">
                  <View style={[styles.poiBadge, { backgroundColor: colors.inkSecondary }]}>
                    <Text style={styles.poiText}>WC</Text>
                  </View>
                </Marker>
              )),
              ...waterPoints.slice(0, 12).map((w, i) => (
                <Marker key={`water-${i}`} id={`water-${i}`} lngLat={[w.lng, w.lat]} anchor="center">
                  <View style={[styles.poiBadge, { backgroundColor: colors.fat }]}>
                    <Text style={styles.poiText}>W</Text>
                  </View>
                </Marker>
              )),
            ]
          : null}

        {showUserLocation ? <UserLocation animated accuracy /> : null}
      </Map>
    );
  },
);

const styles = StyleSheet.create({
  arrowWrap: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowImg: {
    width: 20,
    height: 20,
  },
  endpointBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.surface,
    elevation: 3,
  },
  endpointText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  kmBadge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  kmText: {
    fontSize: 11,
    fontWeight: '700',
  },
  photoPin: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: colors.surface,
    overflow: 'hidden',
    backgroundColor: colors.surfaceSubtle,
    elevation: 4,
  },
  photoImg: {
    width: '100%',
    height: '100%',
  },
  overviewPin: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 2.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
  overviewPinSelected: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderColor: colors.primary,
  },
  overviewDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.ink,
  },
  overviewDotSelected: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  poiBadge: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 4,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 2,
  },
  poiText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.inkInverse,
  },
});
