import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { colors } from '../../../theme/tokens';

interface Props {
  size?: number;
  color?: string;
}

const stroke = (color: string) => ({
  stroke: color,
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  fill: 'none',
});

export function LayersIcon({ size = 20, color = colors.ink }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 3.5 3.5 8 12 12.5 20.5 8 12 3.5Z" {...stroke(color)} />
      <Path d="M3.5 12.2 12 16.7l8.5-4.5M3.5 16.2 12 20.7l8.5-4.5" {...stroke(color)} />
    </Svg>
  );
}

export function LocateIcon({ size = 20, color = colors.ink, filled = false }: Props & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M20 4 4.2 10.6l6.9 2.3 2.3 6.9L20 4Z" {...stroke(color)} fill={filled ? color : 'none'} />
    </Svg>
  );
}

/** Fit the whole route on screen. */
export function FitRouteIcon({ size = 20, color = colors.ink }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M4 8.5V4h4.5M15.5 4H20v4.5M20 15.5V20h-4.5M8.5 20H4v-4.5" {...stroke(color)} />
      <Path d="M8 15.5c1-4 3 .5 4-3s2.5-1 4-4" {...stroke(color)} />
    </Svg>
  );
}

export function RouteIcon({ size = 20, color = colors.ink }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={6} cy={18.5} r={2.3} {...stroke(color)} />
      <Circle cx={18} cy={5.5} r={2.3} {...stroke(color)} />
      <Path d="M8.5 18.5H15a3.3 3.3 0 0 0 0-6.6H9a3.2 3.2 0 0 1 0-6.4h6.5" {...stroke(color)} />
    </Svg>
  );
}

export function PauseIcon({ size = 26, color = colors.inkInverse }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={6} y={4.5} width={4.2} height={15} rx={1.4} fill={color} />
      <Rect x={13.8} y={4.5} width={4.2} height={15} rx={1.4} fill={color} />
    </Svg>
  );
}

export function StreetViewIcon({ size = 18, color = colors.ink }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={6.8} cy={16} r={3.7} {...stroke(color)} />
      <Circle cx={17.2} cy={16} r={3.7} {...stroke(color)} />
      <Path d="M3.4 14.4 6 6.2C6.4 5 9.6 5 10 6.5V14M20.6 14.4 18 6.2C17.6 5 14.4 5 14 6.5V14M10.3 11.5h3.4" {...stroke(color)} />
    </Svg>
  );
}

export function ChevronDownIcon({ size = 20, color = colors.ink }: Props) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="m6 9.5 6 6 6-6" {...stroke(color)} />
    </Svg>
  );
}
