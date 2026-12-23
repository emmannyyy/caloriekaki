import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { getRouteCoordinates, getRoutePhotoSource } from '../data/routes';
import { formatMetres } from '../engine/guidance';
import { colors, radii, shadows, spacing, tabularNums } from '../../../theme/tokens';
import type { RouteArea, RouteKind, RunningRoute } from '../types';
import { RouteShape } from './RouteShape';

const AREA_LABELS: Record<RouteArea, string> = {
  central: 'Central',
  east: 'East',
  west: 'West',
  north: 'North',
  south: 'South',
};

const KIND_LABELS: Record<RouteKind, string> = {
  loop: 'Loop',
  out_and_back: 'Out & back',
  one_way: 'One-way',
  track: 'Track',
};

export function RouteCard({
  route,
  distanceFromUserKm,
  onPress,
}: {
  route: RunningRoute;
  distanceFromUserKm: number | null;
  onPress: () => void;
}) {
  const firstPhoto = route.photos[0];
  const photoSource = firstPhoto ? getRoutePhotoSource(firstPhoto.assetKey) : null;
  const elevDisplay = route.elevationDisplay ?? (route.isFlat ? 'flat' : route.elevationGainM > 0 ? 'hilly' : 'unknown');
  const elevText =
    elevDisplay === 'flat'
      ? 'Mostly flat'
      : elevDisplay === 'hilly' && route.elevationGainM > 0
        ? `About +${route.elevationGainM} m`
        : null;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${route.name}, ${route.distanceKm.toFixed(1)} kilometres, ${AREA_LABELS[route.area]}, ${route.suitability.carFreePct}% park or park connector`}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      {photoSource ? (
        <Image source={photoSource} style={styles.photo} resizeMode="cover" />
      ) : (
        <View style={[styles.photo, styles.photoPlaceholder]}>
          <Text style={styles.placeholderText}>{AREA_LABELS[route.area]}</Text>
          <Text style={styles.placeholderKm}>{route.distanceKm.toFixed(1)} km</Text>
        </View>
      )}

      <View style={styles.shape}>
        <RouteShape coordinates={getRouteCoordinates(route)} size={64} />
      </View>

      <View style={styles.body}>
        <View style={styles.topRow}>
          <Text style={styles.title} numberOfLines={2}>
            {route.name}
          </Text>
          <View style={styles.distBadge}>
            <Text style={styles.distBadgeText}>{route.distanceKm.toFixed(1)} km</Text>
          </View>
        </View>

        <Text style={styles.meta}>
          {AREA_LABELS[route.area]} · {KIND_LABELS[route.kind]}
          {route.laps && route.laps > 1 ? ` (${route.laps} laps)` : ''}
          {elevText ? ` · ${elevText}` : ''}
        </Text>

        <Text style={styles.start} numberOfLines={1}>
          Starts at {route.startName}
          {distanceFromUserKm !== null ? ` · ${formatMetres(distanceFromUserKm * 1000)} away` : ''}
        </Text>

        <View style={styles.pills}>
          <View style={styles.pill}>
            <Text style={styles.pillText}>
              {route.suitability.carFreePct}% park/PCN
              {route.suitability.roadsidePct && route.suitability.roadsidePct >= 5
                ? ` · ${route.suitability.roadsidePct}% roadside`
                : ''}
            </Text>
          </View>
          {route.suitability.lighting.litAtNight ? (
            <View style={[styles.pill, styles.pillGood]}>
              <Text style={[styles.pillText, styles.pillGoodText]}>Lit at night</Text>
            </View>
          ) : null}
          <View style={styles.pill}>
            <Text style={styles.pillText}>
              {route.nearestMrt.name} MRT · {Math.round(route.nearestMrt.distanceM)} m
            </Text>
          </View>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.card,
  },
  pressed: { opacity: 0.85 },
  photo: {
    width: '100%',
    height: 148,
    backgroundColor: colors.surfaceSubtle,
  },
  photoPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    backgroundColor: colors.surfaceWarm,
  },
  placeholderText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.inkMuted,
  },
  placeholderKm: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  shape: {
    position: 'absolute',
    top: 72,
    right: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
  },
  start: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.ink, ...tabularNums },
  body: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  title: {
    flex: 1,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.ink,
  },
  distBadge: {
    backgroundColor: colors.primarySoft,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  distBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
    ...tabularNums,
  },
  meta: {
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.inkSecondary,
    ...tabularNums,
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 2,
  },
  pill: {
    backgroundColor: colors.surfaceSubtle,
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
    ...tabularNums,
  },
  pillGood: {
    backgroundColor: colors.proteinSoft,
  },
  pillGoodText: {
    color: colors.protein,
  },
});
