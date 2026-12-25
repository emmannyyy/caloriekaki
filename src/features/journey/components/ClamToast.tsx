import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ClamIcon } from '../../../components/kaki';
import { colors, radii, shadows, spacing, tabularNums } from '../../../theme/tokens';
import { useReduceMotion } from '../useReduceMotion';

export interface ClamToastProps {
  amount: number;
  reason?: string;
  onDone: () => void;
}

/** Floating "+X clams" reward pill. Respects Reduce Motion. */
export function ClamToast({ amount, reason, onDone }: ClamToastProps) {
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const progress = useRef(new Animated.Value(reduce ? 1 : 0)).current;

  useEffect(() => {
    const label = `+${amount} ${amount === 1 ? 'clam' : 'clams'}${reason ? `. ${reason}` : ''}`;
    AccessibilityInfo.announceForAccessibility(label);
    if (reduce) {
      progress.setValue(1);
      const timer = setTimeout(onDone, 2200);
      return () => clearTimeout(timer);
    }
    progress.setValue(0);
    const anim = Animated.sequence([
      Animated.timing(progress, { toValue: 1, duration: 240, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }),
      Animated.delay(1900),
      Animated.timing(progress, { toValue: 0, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    anim.start(({ finished }) => {
      if (finished) onDone();
    });
    return () => anim.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, reason, reduce]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.wrap,
        {
          top: insets.top + 54,
          opacity: progress,
          transform: reduce
            ? []
            : [
                { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-14, 0] }) },
                { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) },
              ],
        },
      ]}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.pill}>
        <ClamIcon size={20} />
        <Text maxFontSizeMultiplier={1.3} style={styles.amount}>
          +{amount} {amount === 1 ? 'clam' : 'clams'}
        </Text>
        {reason ? (
          <Text maxFontSizeMultiplier={1.2} style={styles.reason} numberOfLines={1}>
            · {reason}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 90,
    alignItems: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: colors.ink,
    ...shadows.elevated,
  },
  amount: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFE4B5',
    ...tabularNums,
  },
  reason: {
    maxWidth: 160,
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.82)',
  },
});
