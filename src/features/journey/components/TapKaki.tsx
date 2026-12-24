import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text } from 'react-native';
import type { KakiMood, KakiPose } from '../../../components/kaki';
import { playTap } from '../../../services/feedback';
import { colors, radii, shadows, spacing } from '../../../theme/tokens';
import { MyKaki } from '../look';
import { useReduceMotion } from '../useReduceMotion';

const REACTIONS: ReadonlyArray<{ pose: KakiPose; mood: KakiMood; say: string }> = [
  { pose: 'cheer', mood: 'wow', say: 'Hehe, that tickles!' },
  { pose: 'lift', mood: 'proud', say: 'So strong!' },
  { pose: 'float', mood: 'happy', say: 'Splash!' },
  { pose: 'run', mood: 'happy', say: 'Catch me!' },
  { pose: 'eat', mood: 'wow', say: 'Nom nom nom' },
  { pose: 'wave', mood: 'happy', say: 'High five!' },
];
const REACT_MS = 2200;

/** Kaki that hops and says something when tapped, or whenever `cue` changes. */
export function TapKaki({ size, pose, mood, cue, moving }: { size: number; pose: KakiPose; mood: KakiMood; cue: number; moving: boolean }) {
  const reduce = useReduceMotion();
  const hop = useRef(new Animated.Value(0)).current;
  const turn = useRef(0);
  const [reaction, setReaction] = useState<(typeof REACTIONS)[number] | null>(null);

  const react = useCallback(
    (next: (typeof REACTIONS)[number]) => {
      setReaction({ ...next });
      if (reduce) return;
      hop.setValue(0);
      Animated.sequence([
        Animated.timing(hop, { toValue: -0.35, duration: 90, useNativeDriver: true }),
        Animated.timing(hop, { toValue: 1, duration: 170, useNativeDriver: true }),
        Animated.spring(hop, { toValue: 0, friction: 4, tension: 90, useNativeDriver: true }),
      ]).start();
    },
    [hop, reduce],
  );

  useEffect(() => {
    if (cue > 0) react({ pose: 'cheer', mood: 'proud', say: 'Looking good!' });
  }, [cue, react]);
  useEffect(() => {
    if (!reaction) return undefined;
    const timer = setTimeout(() => setReaction(null), REACT_MS);
    return () => clearTimeout(timer);
  }, [reaction]);

  const range = [-0.35, 0, 1];
  return (
    <Pressable
      onPress={() => {
        playTap();
        react(REACTIONS[turn.current % REACTIONS.length]);
        turn.current += 1;
      }}
      accessibilityRole="button"
      accessibilityLabel="Kaki"
      accessibilityHint="Says hi"
      style={styles.press}
    >
      <Animated.View
        style={{
          transform: [
            { translateY: hop.interpolate({ inputRange: range, outputRange: [size * 0.05, 0, -size * 0.12] }) },
            { scaleX: hop.interpolate({ inputRange: range, outputRange: [1.08, 1, 0.97] }) },
            { scaleY: hop.interpolate({ inputRange: range, outputRange: [0.9, 1, 1.05] }) },
          ],
        }}
      >
        <MyKaki size={size} pose={reaction?.pose ?? pose} mood={reaction?.mood ?? mood} animated={moving} />
      </Animated.View>
      {reaction ? (
        <Animated.View style={styles.bubble} pointerEvents="none">
          <Text maxFontSizeMultiplier={1.3} style={styles.say}>{reaction.say}</Text>
        </Animated.View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  press: { alignItems: 'center' },
  bubble: { position: 'absolute', top: -10, alignSelf: 'center', paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radii.pill, backgroundColor: colors.surface, ...shadows.soft },
  say: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: colors.primaryDark },
});
