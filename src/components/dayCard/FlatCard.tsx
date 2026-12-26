import { memo, useEffect, useId, useRef } from 'react';
import { Image, Platform, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { SHADE_STOPS, lineHeight, type Box, type Face, type Scene, type Word } from '../../services/dayCard';
import type { CardPhotos } from './DayCard';

/** What each phone already has. The iPhone's condensed black is one font by name, so it takes no weight. */
const FONTS: Partial<Record<Face, string>> = Platform.select({
  ios: { mono: 'Menlo', poster: 'HelveticaNeue-CondensedBlack' },
  default: { mono: 'monospace', poster: 'sans-serif-condensed' },
});
const NAMED_FONT = Platform.OS === 'ios';

export interface FlatCardProps extends CardPhotos {
  scene: Scene;
  /** Points per picture pixel. */
  k: number;
}

/** Clean, Big number, Receipt and Film. It only draws what their layout decided. */
export const FlatCard = memo(function FlatCard({ scene, photos, k, onReady, onPhotoFailed }: FlatCardProps) {
  const id = useId();
  const loaded = useRef(new Set<string>()).current;
  const check = () => {
    if (scene.photos.every((photo) => loaded.has(photo.id))) onReady?.();
  };
  useEffect(check);

  const at = (box: Box) => ({ position: 'absolute' as const, left: box.x * k, top: box.y * k, width: box.w * k, height: box.h * k });

  const words = (line: Word, i: number) => {
    // Wider than the words need, so a slightly bolder font never cuts them off.
    const spare = line.w * 0.15;
    return (
      <Text
        key={`${i}-${line.text}`}
        allowFontScaling={false}
        numberOfLines={1}
        style={[
          styles.words,
          {
            left: (line.right ? line.x - line.w - spare : line.x) * k,
            top: line.y * k,
            width: (line.w + spare) * k,
            fontFamily: FONTS[line.face],
            fontWeight: line.face === 'poster' && NAMED_FONT ? undefined : line.weight,
            fontSize: line.size * k,
            lineHeight: lineHeight(line.size) * k,
            letterSpacing: (line.spacing ?? 0) * k,
            color: line.colour,
            textAlign: line.right ? 'right' : 'left',
          },
        ]}
      >
        {line.text}
        {line.tail ? (
          <Text
            style={{
              fontSize: line.tail.size * k,
              fontWeight: line.face === 'poster' && NAMED_FONT ? undefined : line.tail.weight,
              letterSpacing: 0,
              color: line.tail.colour,
            }}
          >
            {line.tail.text}
          </Text>
        ) : null}
      </Text>
    );
  };

  return (
    <View style={[styles.card, { width: scene.width * k, height: scene.height * k, backgroundColor: scene.ground }]} collapsable={false}>
      {scene.fills.map((fill, i) => (
        <View key={fill.id ?? `fill-${i}`} style={[at(fill), { backgroundColor: fill.colour }]} />
      ))}
      {scene.photos.map((photo) => (
        <View key={photo.id} style={[at(photo), styles.waiting]}>
          <Photo
            uri={photos[photo.id]}
            onLoad={() => {
              loaded.add(photo.id);
              check();
            }}
            onGone={() => loaded.delete(photo.id)}
            onError={() => onPhotoFailed?.(photo.id)}
          />
        </View>
      ))}
      <Svg width={scene.width * k} height={scene.height * k} viewBox={`0 0 ${scene.width} ${scene.height}`} style={StyleSheet.absoluteFill}>
        <Defs>
          {scene.shades.map((shade, i) => (
            <LinearGradient key={i} id={`${id}${i}`} x1={0} x2={0} y1={shade.edge === 'bottom' ? 0 : 1} y2={shade.edge === 'bottom' ? 1 : 0}>
              {SHADE_STOPS.map(([where, dark]) => (
                <Stop key={where} offset={where} stopColor="#000000" stopOpacity={dark * shade.dark} />
              ))}
            </LinearGradient>
          ))}
        </Defs>
        {scene.shades.map((shade, i) => (
          <Rect key={i} x={shade.x} y={shade.y} width={shade.w} height={shade.h} fill={`url(#${id}${i})`} />
        ))}
        {scene.shapes.map((shape, i) => (
          <Path key={i} d={shape.d} fill={shape.colour} />
        ))}
      </Svg>
      {scene.words.map(words)}
    </View>
  );
});

/** Says when it's drawn, and when it's taken away: another template may not use every photo. */
function Photo({ uri, onLoad, onGone, onError }: { uri: string | undefined; onLoad: () => void; onGone: () => void; onError: () => void }) {
  const gone = useRef(onGone);
  useEffect(() => () => gone.current(), []);
  if (!uri) return null;
  return <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" resizeMethod="resize" fadeDuration={0} onLoad={onLoad} onError={onError} />;
}

const styles = StyleSheet.create({
  card: { overflow: 'hidden' },
  waiting: { overflow: 'hidden', backgroundColor: '#8A857D' },
  words: { position: 'absolute', includeFontPadding: false },
});
