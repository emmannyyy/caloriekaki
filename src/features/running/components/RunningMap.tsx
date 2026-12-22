import React, { useEffect, useMemo, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle as SvgCircle, Polyline as SvgPolyline } from 'react-native-svg';
import { colors, radii, spacing } from '../../../theme/tokens';
import { cameraForCoordinates } from '../engine/polyline';
import type { LatLng, MapStyleMode, RoutePoi } from '../types';

export interface MapPolylineItem {
  id: string;
  coordinates: LatLng[];
  color?: string;
  width?: number;
}

export interface RunningMapProps {
  height: number;
  mapStyle: MapStyleMode;
  onChangeMapStyle?: (next: MapStyleMode) => void;
  polylines: MapPolylineItem[];
  start?: LatLng | null;
  finish?: LatLng | null;
  kmMarkers?: Array<{ km: number; coord: LatLng }>;
  toilets?: RoutePoi[];
  waterPoints?: RoutePoi[];
  showPois?: boolean;
  overviewMarkers?: Array<{ id: string; title: string; coord: LatLng; selected?: boolean }>;
  focusCoords?: LatLng[];
  showUserLocation?: boolean;
  followCenter?: LatLng | null;
  followZoom?: number;
}

const STYLE_OPTIONS: ReadonlyArray<{ key: MapStyleMode; label: string }> = [
  { key: 'standard', label: 'Standard' },
  { key: 'satellite', label: 'Satellite' },
  { key: 'hybrid', label: 'Hybrid' },
];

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
        <Text style={styles.fallbackText}>Map preview on iPhone</Text>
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
 * Native Apple Maps view on iOS (via `expo-maps`, zero API key) with standard,
 * satellite and hybrid styles, polylines, start/finish, km and POI markers.
 */
export function RunningMap({
  height,
  mapStyle,
  onChangeMapStyle,
  polylines,
  start,
  finish,
  kmMarkers = [],
  toilets = [],
  waterPoints = [],
  showPois = false,
  overviewMarkers,
  focusCoords,
  showUserLocation = false,
  followCenter = null,
  followZoom,
}: RunningMapProps) {
  const appleRef = useRef<{ setCameraPosition: (config?: { coordinates?: { latitude?: number; longitude?: number }; zoom?: number }) => Promise<void> } | null>(null);

  const initialCoords = useMemo(() => {
    if (focusCoords && focusCoords.length > 0) return focusCoords;
    if (polylines.length > 0) return polylines.flatMap((p) => p.coordinates);
    if (overviewMarkers && overviewMarkers.length > 0) return overviewMarkers.map((m) => m.coord);
    return [];
  }, [focusCoords, polylines, overviewMarkers]);

  const initialCamera = useMemo(() => cameraForCoordinates(initialCoords), [initialCoords]);

  useEffect(() => {
    if (Platform.OS !== 'ios' || !appleRef.current) return;
    if (followCenter) {
      void appleRef.current.setCameraPosition({
        coordinates: { latitude: followCenter.lat, longitude: followCenter.lng },
        zoom: followZoom ?? 15.8,
      });
    }
  }, [followCenter, followZoom]);

  const focusKey = useMemo(() => {
    if (!focusCoords || focusCoords.length === 0) return '';
    const first = focusCoords[0];
    const last = focusCoords[focusCoords.length - 1];
    return `${focusCoords.length}:${first.lat.toFixed(4)}:${first.lng.toFixed(4)}:${last.lat.toFixed(4)}:${last.lng.toFixed(4)}`;
  }, [focusCoords]);

  useEffect(() => {
    if (Platform.OS !== 'ios' || !appleRef.current || !focusKey || !focusCoords) return;
    const cam = cameraForCoordinates(focusCoords);
    void appleRef.current.setCameraPosition({
      coordinates: { latitude: cam.latitude, longitude: cam.longitude },
      zoom: cam.zoom,
    });
  }, [focusKey, focusCoords]);

  const renderNativeMap = () => {
    if (Platform.OS === 'ios') {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const expoMaps = require('expo-maps') as typeof import('expo-maps');
        const { AppleMaps } = expoMaps;
        if (!AppleMaps?.View) {
          return <SvgFallbackMap height={height} polylines={polylines} start={start} finish={finish} />;
        }

        const mapType =
          mapStyle === 'satellite'
            ? AppleMaps.MapType.IMAGERY
            : mapStyle === 'hybrid'
              ? AppleMaps.MapType.HYBRID
              : AppleMaps.MapType.STANDARD;

        const elevation =
          mapStyle === 'standard'
            ? AppleMaps.MapStyleElevation.FLAT
            : AppleMaps.MapStyleElevation.REALISTIC;

        const markers = [
          ...(overviewMarkers
            ? overviewMarkers.map((m) => ({
                id: m.id,
                title: m.title,
                coordinates: { latitude: m.coord.lat, longitude: m.coord.lng },
                tintColor: m.selected ? colors.primary : colors.ink,
                systemImage: 'figure.run',
              }))
            : []),
          ...(start
            ? [
                {
                  id: 'start',
                  title: 'Start',
                  coordinates: { latitude: start.lat, longitude: start.lng },
                  tintColor: colors.protein,
                  monogram: 'S',
                },
              ]
            : []),
          ...(finish
            ? [
                {
                  id: 'finish',
                  title: 'Finish',
                  coordinates: { latitude: finish.lat, longitude: finish.lng },
                  tintColor: colors.ink,
                  monogram: 'F',
                },
              ]
            : []),
          ...kmMarkers.slice(0, 22).map((m) => ({
            id: `km-${m.km}`,
            title: `${m.km} km`,
            coordinates: { latitude: m.coord.lat, longitude: m.coord.lng },
            tintColor: colors.primaryDark,
            monogram: String(m.km),
          })),
          ...(showPois
            ? [
                ...toilets.slice(0, 12).map((t, idx) => ({
                  id: `toilet-${idx}`,
                  title: t.name || 'Toilet',
                  coordinates: { latitude: t.lat, longitude: t.lng },
                  tintColor: colors.inkSecondary,
                  systemImage: 'figure.dress.line.vertical.figure',
                })),
                ...waterPoints.slice(0, 12).map((w, idx) => ({
                  id: `water-${idx}`,
                  title: w.name || 'Water',
                  coordinates: { latitude: w.lat, longitude: w.lng },
                  tintColor: colors.fat,
                  systemImage: 'drop.fill',
                })),
              ]
            : []),
        ];

        const applePolylines = polylines.map((p) => ({
          id: p.id,
          coordinates: p.coordinates.map((c) => ({ latitude: c.lat, longitude: c.lng })),
          color: p.color ?? colors.primary,
          width: p.width ?? 4,
        }));

        return (
          <AppleMaps.View
            ref={appleRef as never}
            style={{ width: '100%', height }}
            cameraPosition={{
              coordinates: {
                latitude: initialCamera.latitude,
                longitude: initialCamera.longitude,
              },
              zoom: initialCamera.zoom,
            }}
            properties={{
              mapType,
              elevation,
              isMyLocationEnabled: showUserLocation,
              selectionEnabled: false,
            }}
            uiSettings={{
              compassEnabled: true,
              scaleBarEnabled: true,
              myLocationButtonEnabled: showUserLocation,
            }}
            polylines={applePolylines}
            markers={markers}
          />
        );
      } catch {
        return <SvgFallbackMap height={height} polylines={polylines} start={start} finish={finish} />;
      }
    }

    if (Platform.OS === 'android') {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const expoMaps = require('expo-maps') as typeof import('expo-maps');
        const { GoogleMaps } = expoMaps;
        if (!GoogleMaps?.View) {
          return <SvgFallbackMap height={height} polylines={polylines} start={start} finish={finish} />;
        }
        const mapType =
          mapStyle === 'satellite'
            ? GoogleMaps.MapType.SATELLITE
            : mapStyle === 'hybrid'
              ? GoogleMaps.MapType.HYBRID
              : GoogleMaps.MapType.NORMAL;
        return (
          <GoogleMaps.View
            style={{ width: '100%', height }}
            cameraPosition={{
              coordinates: {
                latitude: initialCamera.latitude,
                longitude: initialCamera.longitude,
              },
              zoom: initialCamera.zoom,
            }}
            properties={{ mapType, isMyLocationEnabled: showUserLocation }}
            polylines={polylines.map((p) => ({
              id: p.id,
              coordinates: p.coordinates.map((c) => ({ latitude: c.lat, longitude: c.lng })),
              color: p.color ?? colors.primary,
              width: p.width ?? 4,
            }))}
          />
        );
      } catch {
        return <SvgFallbackMap height={height} polylines={polylines} start={start} finish={finish} />;
      }
    }

    return <SvgFallbackMap height={height} polylines={polylines} start={start} finish={finish} />;
  };

  return (
    <View style={styles.container}>
      {renderNativeMap()}
      {onChangeMapStyle ? (
        <View style={styles.styleBar}>
          {STYLE_OPTIONS.map((opt) => {
            const active = mapStyle === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => onChangeMapStyle(opt.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={[styles.styleBtn, active && styles.styleBtnActive]}
              >
                <Text style={[styles.styleText, active && styles.styleTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: radii.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSubtle,
  },
  fallback: {
    width: '100%',
    backgroundColor: colors.surfaceWarm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    fontSize: 13,
    color: colors.inkMuted,
  },
  styleBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  styleBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  styleBtnActive: {
    backgroundColor: colors.surfaceSubtle,
  },
  styleText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  styleTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
});
