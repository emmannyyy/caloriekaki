import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing } from 'react-native';
import Svg, { Path } from 'react-native-svg';

const COUNT = 14;
/** Drawn small and scaled up: soft edges, and a fraction of the memory. */
const SCALE = 2.5;

/** Sunbeams behind a big moment, centred on whatever they are placed with. */
export function Rays({ size, color, turning = false }: { size: number; color: string; turning?: boolean }) {
  const drawn = size / SCALE;
  const spin = useRef(new Animated.Value(0)).current;
  const beams = useMemo(() => {
    const point = (slice: number) => {
      const angle = (slice / (COUNT * 2)) * 2 * Math.PI;
      return `${(50 + 50 * Math.cos(angle)).toFixed(2)} ${(50 + 50 * Math.sin(angle)).toFixed(2)}`;
    };
    return Array.from({ length: COUNT }, (_, index) => `M50 50L${point(index * 2)}L${point(index * 2 + 1)}Z`).join('');
  }, []);
  useEffect(() => {
    if (!turning) return undefined;
    // Slows to a stop, so a celebration left open costs nothing.
    const turn = Animated.timing(spin, { toValue: 1, duration: 16000, easing: Easing.out(Easing.quad), useNativeDriver: true });
    turn.start();
    return () => turn.stop();
  }, [spin, turning]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{ position: 'absolute', width: drawn, height: drawn, transform: [{ scale: SCALE }, { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '100deg'] }) }] }}
    >
      <Svg width={drawn} height={drawn} viewBox="0 0 100 100">
        <Path d={beams} fill={color} />
      </Svg>
    </Animated.View>
  );
}
