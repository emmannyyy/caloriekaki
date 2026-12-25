import { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { confetti, STILL, type Confetto } from './confetti';
import { star } from './core';
import { useReduceMotion } from './Figure';
import { Kaki } from './Kaki';
import { valueAt } from './motion';
import type { KakiProps } from './types';

export interface KakiCelebrationProps extends Pick<KakiProps, 'pose' | 'mood' | 'stage' | 'outfit' | 'accessory' | 'pet' | 'background' | 'vibe'> {
  /** The whole square, confetti included. Kaki fills about three quarters of it. */
  size: number;
  /** Called once when the burst has finished (after the same wait with Reduce Motion on). */
  onDone?: () => void;
}

const LENGTH = 2200;
const PIECES = confetti();
const steps = (list: number[]) => list.map((_, i) => i / (list.length - 1));

function look(p: Confetto, size: number) {
  const w = p.w * size;
  const h = p.kind === 'strip' ? w * 0.5 : w;
  return { position: 'absolute' as const, left: size / 2 - w / 2, top: size / 2 - h / 2, width: w, height: h };
}

function Piece({ p, size }: { p: Confetto; size: number }) {
  if (p.kind === 'star') {
    return <Svg width="100%" height="100%" viewBox="-10 -10 20 20"><Path d={star(0, 1, 10, 4.6)} fill={p.colour} /></Svg>;
  }
  return <View style={{ flex: 1, backgroundColor: p.colour, borderRadius: p.kind === 'dot' ? p.w * size : p.w * size * 0.14 }} />;
}

/** A one-off burst of confetti behind and around Kaki. */
export const KakiCelebration = memo(function KakiCelebration({ size, pose = 'cheer', mood, stage, outfit, accessory, pet, background, vibe, onDone }: KakiCelebrationProps) {
  const reduce = useReduceMotion(true);
  const progress = useMemo(() => new Animated.Value(0), []);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (reduce === undefined) return undefined;
    if (reduce) {
      const timer = setTimeout(() => done.current?.(), LENGTH);
      return () => clearTimeout(timer);
    }
    const run = Animated.timing(progress, { toValue: 1, duration: LENGTH, easing: Easing.linear, useNativeDriver: true });
    run.start(({ finished }) => finished && done.current?.());
    return () => run.stop();
  }, [reduce, progress]);

  const kaki = size * 0.76;
  const map = (list: number[], by = 1) => progress.interpolate({ inputRange: steps(list), outputRange: list.map((v) => v * by) });

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none" accessible={false}>
      <View style={StyleSheet.absoluteFill}>
        {reduce === undefined
          ? null
          : PIECES.map((p, i) => (
              <Animated.View
                key={i}
                style={[
                  look(p, size),
                  reduce
                    ? {
                        opacity: valueAt(p.opacity, STILL, 1),
                        transform: [{ translateX: valueAt(p.x, STILL, 0) * size }, { translateY: valueAt(p.y, STILL, 0) * size }, { rotate: `${valueAt(p.rotate, STILL, 0)}deg` }],
                      }
                    : {
                        opacity: map(p.opacity),
                        transform: [
                          { translateX: map(p.x, size) },
                          { translateY: map(p.y, size) },
                          { rotate: progress.interpolate({ inputRange: steps(p.rotate), outputRange: p.rotate.map((v) => `${v}deg`) }) },
                          { scale: map(p.scale) },
                        ],
                      },
                ]}
              >
                <Piece p={p} size={size} />
              </Animated.View>
            ))}
      </View>
      <Kaki size={kaki} pose={pose} mood={mood} stage={stage} outfit={outfit} accessory={accessory} pet={pet} background={background} vibe={vibe} animated />
    </View>
  );
});
