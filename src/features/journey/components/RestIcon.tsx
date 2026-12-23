import Svg, { Path } from 'react-native-svg';
import { colors } from '../../../theme/tokens';

/** A moon, for rest day passes. */
export function RestIcon({ size = 16, color = colors.fat }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M20 14.6A8.6 8.6 0 0 1 9.4 4a8.6 8.6 0 1 0 10.6 10.6Z" fill={color} />
    </Svg>
  );
}
