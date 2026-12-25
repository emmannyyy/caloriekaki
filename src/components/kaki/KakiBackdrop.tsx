import { createElement, type ComponentType, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { backgroundShapes } from './backgrounds';
import type { Shape } from './core';
import { paints } from './paint';
import { defFor, usedDefs } from './svg';
import type { KakiBackground } from './types';

const BG_EDGE_COLORS: Record<KakiBackground, { top: string; bottom: string }> = {
  void_deck: { top: '#FAF5EE', bottom: '#DED4C4' },
  hawker: { top: '#6B4226', bottom: '#EFE2D0' },
  ecp: { top: '#FDE68A', bottom: '#EECA9B' },
  mrt: { top: '#E2E8F0', bottom: '#E2E8F0' },
  bukit_timah: { top: '#D7F3E3', bottom: '#B99B6E' },
  marina_bay: { top: '#0F172A', bottom: '#1E293B' },
};

function renderShape(s: Shape, key: number, id: string): ReactNode {
  const props: Record<string, unknown> = { key, ...s.a };
  for (const k of ['fill', 'stroke', 'clipPath']) {
    const v = props[k];
    if (typeof v === 'string' && v.startsWith('url(#')) {
      props[k] = `url(#${id}${v.slice(5)}`;
    }
  }
  const tagMap = { Path, Circle, Ellipse, Rect, G } as unknown as Record<Shape['t'], ComponentType<Record<string, unknown>>>;
  return createElement(
    tagMap[s.t],
    props,
    s.c?.map((child, idx) => renderShape(child, idx, id)),
  );
}

/** Standalone React Native SVG backdrop for share cards and hero panels. */
export function KakiBackdrop({
  background,
  width,
  height,
  idPrefix = 'kbg',
}: {
  background: KakiBackground;
  width: number;
  height: number;
  idPrefix?: string;
}) {
  const shapes = backgroundShapes(background);
  const defs = [...usedDefs(shapes)];
  const tall = height > width * 1.4;
  const edge = BG_EDGE_COLORS[background];
  const svg = (
    <Svg
      width={width}
      height={height}
      viewBox="0 0 400 400"
      preserveAspectRatio={tall ? 'xMidYMid meet' : 'xMidYMid slice'}
      pointerEvents="none"
    >
      <Defs>
        {defs.map((name) => {
          const d = defFor(paints, name);
          if (!d || d.t === 'clip') return null;
          const stops = d.stops.map(([offset, color, opacity = 1]) => (
            <Stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />
          ));
          return d.t === 'linear' ? (
            <LinearGradient key={name} id={`${idPrefix}${name}`} {...d.a}>
              {stops}
            </LinearGradient>
          ) : (
            <RadialGradient key={name} id={`${idPrefix}${name}`} {...d.a}>
              {stops}
            </RadialGradient>
          );
        })}
      </Defs>
      {shapes.map((shape, idx) => renderShape(shape, idx, idPrefix))}
    </Svg>
  );
  if (!tall) return svg;
  return (
    <View style={{ width, height }} pointerEvents="none">
      <View style={[StyleSheet.absoluteFill, { flexDirection: 'column' }]}>
        <View style={{ flex: 1, backgroundColor: edge.top }} />
        <View style={{ flex: 1, backgroundColor: edge.bottom }} />
      </View>
      {svg}
    </View>
  );
}
