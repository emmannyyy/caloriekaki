import { memo, useId } from 'react';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';

/** Cute vector pearl-clam currency icon. */
export const ClamIcon = memo(function ClamIcon({ size = 18 }: { size?: number }) {
  const uid = useId().replace(/\W/g, '');
  const shell = `cs${uid}`;
  const pearl = `cp${uid}`;
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28" accessible={false} pointerEvents="none">
      <Defs>
        <LinearGradient id={shell} x1={0} y1={0} x2={0} y2={1}>
          <Stop offset={0} stopColor="#F5A38C" />
          <Stop offset={0.55} stopColor="#E06D53" />
          <Stop offset={1} stopColor="#B84A35" />
        </LinearGradient>
        <RadialGradient id={pearl} cx={0.35} cy={0.3} r={0.7}>
          <Stop offset={0} stopColor="#FFFFFF" />
          <Stop offset={0.65} stopColor="#F8F1E7" />
          <Stop offset={1} stopColor="#DBCBB8" />
        </RadialGradient>
      </Defs>
      <Path
        d="M14 4C8.4 4 3 9 3 16C3 19.6 6 22 10 22H18C22 22 25 19.6 25 16C25 9 19.6 4 14 4Z"
        fill={`url(#${shell})`}
        stroke="#7A220A"
        strokeWidth={1.3}
        strokeLinejoin="round"
      />
      <Path d="M14 5V16M9 7L11 16M19 7L17 16" stroke="#FFE4D6" strokeWidth={1.1} strokeLinecap="round" opacity={0.65} />
      <Path d="M4 17.5C6.5 14.5 21.5 14.5 24 17.5C24 21 20 23.5 14 23.5C8 23.5 4 21 4 17.5Z" fill="#7A220A" opacity={0.28} />
      <Circle cx={14} cy={17.5} r={4.6} fill={`url(#${pearl})`} stroke="#CBB7A0" strokeWidth={0.8} />
      <Circle cx={12.4} cy={15.8} r={1.3} fill="#FFFFFF" opacity={0.9} />
    </Svg>
  );
});
