import React, { useMemo } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRightIcon, XIcon } from '../../../components/AppIcons';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import { getRouteCoordinates, getRoutePhotoSource, type RouteWithDistance } from '../data/routes';
import { formatMetres, routeKindText } from '../engine/guidance';
import type { LatLng, RunningRoute } from '../types';
import { RouteShape } from './RouteShape';
import { RunningMap } from './RunningMap';

/** Full-screen map of route starts. Tap a pin to draw that route, tap its card to open it. */
export function RouteMapModal({
  visible,
  items,
  selectedId,
  showUserLocation,
  onLocateMe,
  onSelect,
  onOpen,
  onClose,
}: {
  visible: boolean;
  items: readonly RouteWithDistance[];
  selectedId: string | null;
  showUserLocation: boolean;
  onLocateMe: () => Promise<LatLng | null>;
  onSelect: (id: string) => void;
  onOpen: (route: RunningRoute) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const selected = items.find((i) => i.route.id === selectedId) ?? items[0] ?? null;
  const route = selected?.route ?? null;
  const coords = useMemo(() => (route ? getRouteCoordinates(route) : undefined), [route]);
  // Only the chosen route is drawn. All of them at once hid the map underneath.
  const polylines = useMemo(() => (route && coords ? [{ id: route.id, coordinates: coords }] : []), [route, coords]);
  const markers = useMemo(
    () =>
      items.map((i) => ({
        id: i.route.id,
        title: i.route.name,
        coord: i.route.start,
        selected: i.route.id === route?.id,
      })),
    [items, route],
  );

  if (!visible || !selected || !route) return null;
  const photo = route.photos[0] ? getRoutePhotoSource(route.photos[0].assetKey) : null;

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.map}>
          <RunningMap
            polylines={polylines}
            overviewMarkers={markers}
            onPressMarker={onSelect}
            focusCoords={coords}
            showUserLocation={showUserLocation}
            onLocateMe={onLocateMe}
            controlsBottom={spacing.xl}
            topCover={insets.top + 48}
          />
          <View style={[styles.statusBar, { height: insets.top }]} pointerEvents="none" />
          <View style={[styles.top, { top: insets.top + spacing.xs }]} pointerEvents="box-none">
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close map"
              style={({ pressed }) => [styles.close, pressed && styles.pressed]}
            >
              <XIcon size={18} color={colors.ink} />
            </Pressable>
            <View style={styles.hint}>
              <Text style={styles.hintText}>
                {items.length > 1 ? `Tap a pin to see any of ${items.length} routes` : '1 route'}
              </Text>
            </View>
          </View>
        </View>

        <Pressable
          onPress={() => onOpen(route)}
          accessibilityRole="button"
          accessibilityLabel={`Open ${route.name}`}
          style={({ pressed }) => [styles.card, { paddingBottom: insets.bottom + spacing.sm }, pressed && styles.pressed]}
        >
          {photo ? (
            <Image source={photo} style={styles.photo} resizeMode="cover" />
          ) : (
            <View style={[styles.photo, styles.shape]}>
              <RouteShape coordinates={coords ?? []} size={72} />
            </View>
          )}
          <View style={styles.copy}>
            <Text style={styles.name} numberOfLines={1}>
              {route.name}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {route.distanceKm.toFixed(1)} km · {routeKindText(route.kind)}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              Starts at {route.startName}
            </Text>
            {selected.distanceFromUserKm !== null ? (
              <Text style={styles.meta}>{formatMetres(selected.distanceFromUserKm * 1000)} away</Text>
            ) : null}
          </View>
          <ChevronRightIcon size={18} color={colors.inkMuted} />
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  map: { flex: 1 },
  statusBar: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.scrimGlass },
  top: { position: 'absolute', left: spacing.md, right: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  close: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    flexShrink: 1,
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
  },
  hintText: { fontSize: 14, fontWeight: '600', color: colors.ink },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  photo: { width: 84, height: 84, borderRadius: radii.md },
  shape: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSubtle },
  copy: { flex: 1, gap: 2 },
  name: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: colors.ink },
  meta: { fontSize: 14, lineHeight: 19, color: colors.inkSecondary, ...tabularNums },
  pressed: { opacity: 0.78 },
});
