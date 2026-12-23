import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View } from 'react-native';
import { colors } from '../../../theme/tokens';
import { useReduceMotion } from '../useReduceMotion';

const TONES = [colors.primary, colors.protein, colors.carbs, colors.fat, colors.primaryBorder];
const PIECES = Array.from({ length: 26 }, (_, index) => ({
  left: ((index * 37) % 100) / 100,
  delay: ((index * 53) % 100) / 400,
  drift: ((index * 29) % 60) - 30,
  spin: `${((index * 71) % 540) + 180}deg`,
  wide: index % 3 === 0,
  color: TONES[index % TONES.length],
}));

/** One fall of paper, then it's over. Nothing at all with Reduce Motion on. */
export function Confetti() {
  const { width, height } = useWindowDimensions();
  const reduce = useReduceMotion();
  const fall = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) return;
    fall.setValue(0);
    const animation = Animated.timing(fall, { toValue: 1, duration: 3200, easing: Easing.out(Easing.quad), useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [fall, reduce]);
  if (reduce) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {PIECES.map((piece, index) => {
        const range = [piece.delay, 1];
        return (
          <Animated.View
            key={index}
            style={{
              position: 'absolute',
              top: -20,
              left: piece.left * width,
              width: piece.wide ? 12 : 8,
              height: piece.wide ? 6 : 12,
              borderRadius: 2,
              backgroundColor: piece.color,
              opacity: fall.interpolate({ inputRange: [0, 0.75, 1], outputRange: [1, 1, 0] }),
              transform: [
                { translateY: fall.interpolate({ inputRange: range, outputRange: [0, height + 40], extrapolate: 'clamp' }) },
                { translateX: fall.interpolate({ inputRange: range, outputRange: [0, piece.drift], extrapolate: 'clamp' }) },
                { rotate: fall.interpolate({ inputRange: range, outputRange: ['0deg', piece.spin], extrapolate: 'clamp' }) },
              ],
            }}
          />
        );
      })}
    </View>
  );
}
