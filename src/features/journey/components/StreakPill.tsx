import { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text } from 'react-native';
import { FlameIcon } from '../../../components/AppIcons';
import { useApp } from '../../../context/AppContext';
import { colors, radii, shadows, tabularNums } from '../../../theme/tokens';
import { useJourney } from '../look';
import { useReduceMotion } from '../useReduceMotion';

/** The streak, top right. Lit once today counts, with a little jump when it does. */
export function StreakPill() {
  const { journey } = useApp();
  const { openJourney } = useJourney();
  const reduce = useReduceMotion();
  const jump = useRef(new Animated.Value(0)).current;
  const streak = journey?.streak ?? 0;
  const lit = journey?.todayDone ?? false;
  const wasLit = useRef<boolean | null>(null);

  useEffect(() => {
    if (!journey) return;
    const justLit = lit && wasLit.current === false;
    wasLit.current = lit;
    if (!justLit || reduce) return;
    jump.setValue(0);
    // Waits for the scan sheet to slide away.
    Animated.sequence([
      Animated.delay(550),
      Animated.timing(jump, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.spring(jump, { toValue: 0, friction: 3, tension: 110, useNativeDriver: true }),
    ]).start();
  }, [journey, jump, lit, reduce]);

  const scale = jump.interpolate({ inputRange: [0, 1], outputRange: [1, 1.28] });
  const turn = jump.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-14deg'] });
  return (
    <Pressable
      onPress={() => openJourney('journey')}
      hitSlop={{ top: 10, bottom: 10, left: 3, right: 10 }}
      style={({ pressed }) => pressed && styles.pressed}
      accessibilityRole="button"
      accessibilityLabel={`${streak} day streak${lit ? ', today is logged' : ''}`}
      accessibilityHint="Opens your journey"
    >
      <Animated.View style={[styles.pill, streak > 0 && styles.going, lit && styles.lit, { transform: [{ scale }] }]}>
        <Animated.View style={{ transform: [{ rotate: turn }] }}>
          <FlameIcon size={13} color={lit ? colors.inkInverse : streak > 0 ? colors.primary : colors.inkMuted} />
        </Animated.View>
        <Text maxFontSizeMultiplier={1.15} style={[styles.text, streak > 0 && styles.textGoing, lit && styles.textLit]}>
          {streak.toLocaleString('en-SG')}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minWidth: 46,
    minHeight: 28,
    paddingHorizontal: 10,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    ...shadows.soft,
  },
  going: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  lit: { backgroundColor: colors.primaryDark, borderColor: colors.primaryDark },
  text: { fontSize: 13, fontWeight: '700', color: colors.inkSecondary, ...tabularNums },
  textGoing: { color: colors.primaryDark },
  textLit: { color: colors.inkInverse },
  pressed: { opacity: 0.7 },
});
