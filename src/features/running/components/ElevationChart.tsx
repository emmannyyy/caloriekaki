import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { colors, spacing, tabularNums } from '../../../theme/tokens';
import type { ElevationDisplay } from '../types';

const CHART_HEIGHT = 96;
const PAD_V = 10;

export function ElevationChart({
  profileM,
  gainM,
  distanceKm,
  basis,
  isFlat,
  elevationDisplay,
}: {
  profileM: readonly number[];
  gainM: number;
  distanceKm: number;
  basis: 'data' | 'estimate';
  isFlat?: boolean;
  elevationDisplay?: ElevationDisplay;
}) {
  const [width, setWidth] = useState(0);
  const displayMode: ElevationDisplay =
    elevationDisplay ?? (isFlat ? 'flat' : gainM > 0 && profileM.length >= 2 ? 'hilly' : 'unknown');

  if (displayMode === 'unknown') {
    return null;
  }

  const flatRoute = displayMode === 'flat' || gainM <= 0 || profileM.length < 2;

  if (flatRoute) {
    return (
      <View style={styles.wrap}>
        <View style={styles.headerRow}>
          <Text style={styles.stat}>Mostly flat</Text>
          <Text style={styles.meta}>Estimate</Text>
        </View>
        <Text style={styles.flatNote}>
          Flat waterfront, park or track route. Satellite surface data counts buildings and trees, so climb is hidden here.
        </Text>
      </View>
    );
  }

  const roundedGain = Math.max(10, Math.round(gainM / 10) * 10);
  const minVal = Math.min(...profileM);
  const maxVal = Math.max(...profileM);
  const floorVal = Math.max(0, minVal - 2);

  const linePath =
    width > 0
      ? profileM
          .map((val, idx) => {
            const x = (idx / (profileM.length - 1)) * width;
            const ratio = (val - floorVal) / Math.max(10, maxVal - floorVal + 2);
            const y = CHART_HEIGHT - PAD_V - ratio * (CHART_HEIGHT - PAD_V * 2);
            return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(' ')
      : '';

  const areaPath =
    width > 0 && linePath
      ? `${linePath} L${width.toFixed(1)},${CHART_HEIGHT} L0,${CHART_HEIGHT} Z`
      : '';

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Text style={styles.stat}>About +{roundedGain} m climb</Text>
        <Text style={styles.meta}>
          {basis === 'data' ? 'Map data' : 'Estimate'}
        </Text>
      </View>

      <View
        style={styles.canvas}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityLabel={`Estimated elevation profile, about ${roundedGain} metres climb over ${distanceKm.toFixed(1)} kilometres`}
      >
        {width > 0 ? (
          <Svg width={width} height={CHART_HEIGHT}>
            <Defs>
              <LinearGradient id="elevFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.primary} stopOpacity="0.24" />
                <Stop offset="1" stopColor={colors.primary} stopOpacity="0.02" />
              </LinearGradient>
            </Defs>
            <Path d={areaPath} fill="url(#elevFill)" />
            <Path
              d={linePath}
              fill="none"
              stroke={colors.primary}
              strokeWidth={2.2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </Svg>
        ) : null}
      </View>

      <View style={styles.axisRow}>
        <Text style={styles.axis}>0 km</Text>
        <Text style={styles.axis}>{distanceKm.toFixed(1)} km</Text>
      </View>
      <Text style={styles.flatNote}>
        Estimated from 30 m satellite surface data (buildings and trees can add noise).
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: spacing.xs,
  },
  stat: { fontSize: 15, fontWeight: '700', color: colors.ink, ...tabularNums },
  meta: { fontSize: 12.5, color: colors.inkSecondary, ...tabularNums },
  canvas: { height: CHART_HEIGHT, width: '100%' },
  axisRow: { flexDirection: 'row', justifyContent: 'space-between' },
  axis: { fontSize: 12, color: colors.inkMuted, ...tabularNums },
  flatNote: { fontSize: 12.5, color: colors.inkSecondary },
});
