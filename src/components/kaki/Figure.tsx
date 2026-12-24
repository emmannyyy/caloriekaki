import { createContext, createElement, Fragment, memo, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { Attrs, Shape } from './core';
import { isPart, type Motion, type Part } from './motion';
import type { Scene } from './scene';
import { defFor, usedDefs } from './svg';

const tags = { Path, Circle, Ellipse, Rect, G } as unknown as Record<Shape['t'], ComponentType<Attrs & { children?: ReactNode }>>;

const own = (a: Attrs, id: string): Attrs => {
  const out: Attrs = { ...a };
  for (const k of ['fill', 'stroke', 'clipPath']) {
    const v = out[k];
    if (typeof v === 'string' && v.startsWith('url(#')) out[k] = `url(#${id}${v.slice(5)}`;
  }
  return out;
};

function shapes(items: readonly (Part | Shape)[], id: string): ReactNode {
  return items.map((s, i) =>
    isPart(s) ? <Fragment key={i}>{shapes(s.c, id)}</Fragment> : createElement(tags[s.t], { key: i, ...own(s.a, id) }, s.c ? shapes(s.c, id) : undefined),
  );
}

/** One Svg holding these shapes and only the gradients they use. */
function Sheet({ items, scene, size, id }: { items: readonly (Part | Shape)[]; scene: Scene; size: number; id: string }) {
  const [x, y, side] = scene.view;
  return (
    <Svg width={size} height={size} viewBox={`${x} ${y} ${side} ${side}`} accessible={false} pointerEvents="none">
      <Defs>
        {[...usedDefs(items)].map((name) => {
          const d = defFor(scene.defs, name);
          if (!d) return null;
          if (d.t === 'clip') return <ClipPath key={name} id={id + name}><Path d={d.d} /></ClipPath>;
          const stops = d.stops.map(([offset, color, opacity = 1]) => <Stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />);
          return d.t === 'linear' ? <LinearGradient key={name} id={id + name} {...d.a}>{stops}</LinearGradient> : <RadialGradient key={name} id={id + name} {...d.a}>{stops}</RadialGradient>;
        })}
      </Defs>
      {shapes(items, id)}
    </Svg>
  );
}

type Clocks = Map<number, Animated.Value>;

const hasMotion = (items: readonly (Part | Shape)[]): boolean => items.some((p) => isPart(p) && (!!p.motion || hasMotion(p.c)));

function loops(items: readonly (Part | Shape)[], found = new Set<number>()): Set<number> {
  for (const p of items) {
    if (!isPart(p)) continue;
    if (p.motion) found.add(p.motion.ms);
    loops(p.c, found);
  }
  return found;
}

function moving(m: Motion, clock: Animated.Value, scene: Scene, size: number) {
  const k = size / scene.view[2];
  const dx = (m.origin[0] - scene.view[0]) * k - size / 2;
  const dy = (m.origin[1] - scene.view[1]) * k - size / 2;
  const map = (list: number[], by = 1) =>
    clock.interpolate({ inputRange: list.map((_, i) => i / (list.length - 1)), outputRange: list.map((v) => v * by) });
  const turn = (list: number[]) =>
    clock.interpolate({ inputRange: list.map((_, i) => i / (list.length - 1)), outputRange: list.map((v) => `${v}deg`) });
  return {
    opacity: m.opacity ? map(m.opacity) : 1,
    transform: [
      ...(m.x ? [{ translateX: map(m.x, k) }] : []),
      ...(m.y ? [{ translateY: map(m.y, k) }] : []),
      { translateX: dx },
      { translateY: dy },
      ...(m.rotate ? [{ rotate: turn(m.rotate) }] : []),
      ...(m.scaleX ? [{ scaleX: map(m.scaleX) }] : []),
      ...(m.scaleY ? [{ scaleY: map(m.scaleY) }] : []),
      { translateX: -dx },
      { translateY: -dy },
    ],
  };
}

/** Pieces that move get their own native layer; still neighbours share one. */
function Layers({ items, scene, size, id, clocks }: { items: readonly (Part | Shape)[]; scene: Scene; size: number; id: string; clocks: Clocks }) {
  const out: ReactNode[] = [];
  let still: (Part | Shape)[] = [];
  const flush = (key: string) => {
    if (!still.length) return;
    out.push(<View key={key} style={StyleSheet.absoluteFill}><Sheet items={still} scene={scene} size={size} id={`${id}${key}`} /></View>);
    still = [];
  };
  items.forEach((item, i) => {
    if (!isPart(item) || (!item.motion && !hasMotion(item.c))) {
      still.push(item);
      return;
    }
    flush(`s${i}`);
    const inner = <Layers items={item.c} scene={scene} size={size} id={`${id}p${i}`} clocks={clocks} />;
    const clock = item.motion && clocks.get(item.motion.ms);
    out.push(
      item.motion && clock ? (
        <Animated.View key={item.key} style={[StyleSheet.absoluteFill, moving(item.motion, clock, scene, size)]}>{inner}</Animated.View>
      ) : (
        <View key={item.key} style={StyleSheet.absoluteFill}>{inner}</View>
      ),
    );
  });
  flush('end');
  return <>{out}</>;
}

/** False for a screen that stays mounted while hidden: its Kakis hold still. */
export const KakiMotion = createContext(true);

export function useAppInFront(ask: boolean): boolean {
  const [inFront, setInFront] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    if (!ask) return undefined;
    const sub = AppState.addEventListener('change', (next) => setInFront(next === 'active'));
    return () => sub.remove();
  }, [ask]);
  return inFront;
}

function MovingFigure({ scene, size, id, running, rest }: { scene: Scene; size: number; id: string; running: boolean; rest: number }) {
  const clocks = useMemo<Clocks>(() => new Map([...loops(scene.parts)].map((ms) => [ms, new Animated.Value(0)])), [scene]);
  useEffect(() => {
    if (!running) return undefined;
    // Every loop starts and ends on the still drawing, so stopping after whole turns shows no jump.
    const turns = [...clocks].map(([ms, value]) => {
      value.setValue(0);
      return Animated.loop(
        Animated.timing(value, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: true, isInteraction: false }),
        { iterations: Math.max(1, Math.round((rest * 1000) / ms)) },
      );
    });
    turns.forEach((turn) => turn.start());
    return () => turns.forEach((turn) => turn.stop());
  }, [clocks, rest, running]);
  return (
    <View style={{ width: size, height: size }} pointerEvents="none" accessible={false}>
      <Layers items={scene.parts} scene={scene} size={size} id={id} clocks={clocks} />
    </View>
  );
}

/** Undefined until the phone has answered, so nothing moves for someone who asked for stillness. */
export function useReduceMotion(ask: boolean): boolean | undefined {
  const [reduce, setReduce] = useState<boolean | undefined>(undefined);
  useEffect(() => {
    if (!ask) return undefined;
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => live && setReduce(v))
      .catch(() => live && setReduce(true));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      live = false;
      sub.remove();
    };
  }, [ask]);
  return reduce;
}

export const Figure = memo(function Figure({
  scene,
  size,
  id,
  animated,
  running = true,
  rest = 20,
}: {
  scene: Scene;
  size: number;
  id: string;
  animated: boolean;
  running?: boolean;
  rest?: number;
}) {
  return animated ? <MovingFigure scene={scene} size={size} id={id} running={running} rest={rest} /> : <Sheet items={scene.parts} scene={scene} size={size} id={id} />;
});
