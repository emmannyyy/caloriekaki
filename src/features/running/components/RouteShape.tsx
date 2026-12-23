import React, { useMemo } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import { colors } from '../../../theme/tokens';
import type { LatLng } from '../types';

/** Small outline of a route with a green dot at its start. */
export function RouteShape({
  coordinates,
  size = 56,
  color = colors.primary,
}: {
  coordinates: readonly LatLng[];
  size?: number;
  color?: string;
}) {
  const shape = useMemo(() => {
    if (coordinates.length < 2) return null;
    const lats = coordinates.map((c) => c.lat);
    const lngs = coordinates.map((c) => c.lng);
    const minLat = Math.min(...lats);
    const minLng = Math.min(...lngs);
    const spanLat = Math.max(...lats) - minLat;
    const spanLng = Math.max(...lngs) - minLng;
    const pad = 8;
    const scale = (size - pad * 2) / Math.max(spanLat, spanLng, 1e-6);
    const offX = (size - spanLng * scale) / 2;
    const offY = (size - spanLat * scale) / 2;
    const xy = (c: LatLng) => [offX + (c.lng - minLng) * scale, size - offY - (c.lat - minLat) * scale] as const;
    const step = Math.max(1, Math.floor(coordinates.length / 120));
    const pts = coordinates.filter((_, i) => i % step === 0 || i === coordinates.length - 1).map(xy);
    return {
      d: pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''),
      start: xy(coordinates[0]),
    };
  }, [coordinates, size]);
  if (!shape) return null;
  return (
    <Svg width={size} height={size}>
      <Path d={shape.d} stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <Circle cx={shape.start[0]} cy={shape.start[1]} r={4} fill={colors.protein} stroke={colors.surface} strokeWidth={1.8} />
    </Svg>
  );
}
