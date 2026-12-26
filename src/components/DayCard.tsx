import { memo, useEffect, useRef } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  CHECK,
  DAY_CARD_LOOKS,
  DOODLES,
  PRINT_BORDER,
  lineHeight,
  type Box,
  type CardText,
  type CardTile,
  type DayCardLayout,
  type DayCardTheme,
} from '../services/dayCardLayout';
import { OtterMark } from './AppIcons';
import { Kaki, type KakiOutfit, type KakiStage } from './kaki';

export interface DayCardProps {
  layout: DayCardLayout;
  theme: DayCardTheme;
  /** Photo of each meal, by meal id. */
  photos: Readonly<Record<string, string | undefined>>;
  /** Points per picture pixel. `1 / PixelRatio.get()` draws it at its real size. */
  k: number;
  look: { stage: KakiStage; outfit: KakiOutfit | undefined };
  /** Every photo on the card is drawn. */
  onReady?: () => void;
  /** Its file is gone or broken. */
  onPhotoFailed: (id: string) => void;
}

/** The shared picture of a day. It only draws what `layoutDayCard` decided. */
export const DayCard = memo(function DayCard({ layout, theme, photos, k, look, onReady, onPhotoFailed }: DayCardProps) {
  const paint = DAY_CARD_LOOKS[theme];
  const loaded = useRef(new Set<string>()).current;
  const check = () => {
    if (layout.tiles.every((tile) => !tile.hasPhoto || loaded.has(tile.id))) onReady?.();
  };
  useEffect(check);

  const at = (box: Box, from?: Box) => ({
    position: 'absolute' as const,
    left: (box.x - (from?.x ?? 0)) * k,
    top: (box.y - (from?.y ?? 0)) * k,
    width: box.w * k,
    height: box.h * k,
  });

  const words = (line: CardText, i: number, colour: string, from?: Box) => {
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
            left: (line.x - (from?.x ?? 0) - (line.right ? line.w + spare : 0)) * k,
            top: (line.y - (from?.y ?? 0)) * k,
            width: (line.w + spare) * k,
            fontSize: line.size * k,
            lineHeight: lineHeight(line.size) * k,
            color: colour,
            textAlign: line.right ? 'right' : 'left',
          },
        ]}
      >
        {line.text}
      </Text>
    );
  };

  const paper = (box: Box, radius: number) => (
    <>
      <View style={[at({ ...box, y: box.y + 6 }), { borderRadius: radius * k, backgroundColor: paint.shade }]} />
      <View style={[at(box), { borderRadius: radius * k, backgroundColor: paint.paper }]} />
    </>
  );

  const print = (tile: CardTile) => {
    const whole = { x: 0, y: 0, w: tile.w, h: tile.h };
    const inside = [
      at({ x: PRINT_BORDER, y: PRINT_BORDER, w: tile.w - PRINT_BORDER * 2, h: tile.h - PRINT_BORDER * 2 }),
      { borderRadius: 12 * k, backgroundColor: paint.tints[tile.tint % paint.tints.length] },
    ];
    return (
      <View key={tile.id} style={[at(tile), { transform: [{ rotate: `${tile.tilt}deg` }] }]}>
        <View style={[at({ ...whole, y: 6 }), { borderRadius: 20 * k, backgroundColor: paint.shade }]} />
        <View style={[at(whole), { borderRadius: 20 * k, backgroundColor: paint.print }]} />
        {tile.hasPhoto ? (
          <>
            <Image
              source={{ uri: photos[tile.id] }}
              style={inside}
              resizeMode="cover"
              resizeMethod="resize"
              fadeDuration={0}
              onLoad={() => {
                loaded.add(tile.id);
                check();
              }}
              onError={() => onPhotoFailed(tile.id)}
            />
            <View style={[at(tile.label, tile), { borderRadius: 14 * k, backgroundColor: paint.sticker }]} />
          </>
        ) : (
          <View style={inside} />
        )}
        {tile.doodle ? (
          <View style={[at(tile.doodle, tile), styles.doodle]}>
            <Svg width={tile.doodle.w * k} height={tile.doodle.h * k} viewBox="0 0 36 36">
              {[DOODLES.steam, ...(tile.drink ? [DOODLES.cup, DOODLES.handle] : [DOODLES.bowl])].map((d) => (
                <Path key={d} d={d} fill="none" stroke={paint.tintInk} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
              ))}
            </Svg>
          </View>
        ) : null}
        {tile.lines.map((line, i) => words(line, i, tile.hasPhoto ? paint.tones[line.tone] : paint.tintInk, tile))}
      </View>
    );
  };

  return (
    <View style={[styles.card, { width: layout.width * k, height: layout.height * k, backgroundColor: paint.cloth }]} collapsable={false}>
      <Svg width={layout.width * k} height={layout.height * k} viewBox={`0 0 ${layout.width} ${layout.height}`} style={StyleSheet.absoluteFill}>
        <Path d={stripes(layout.width, (x) => `M${x} 0h${CHECK}v${layout.height}h-${CHECK}Z`)} fill={paint.check} />
        <Path d={stripes(layout.height, (y) => `M0 ${y}h${layout.width}v${CHECK}H0Z`)} fill={paint.check} />
      </Svg>
      {paper(layout.note, 24)}
      <View style={at(layout.kaki)}>
        <Kaki size={layout.kaki.w * k} pose="eat" mood="happy" stage={look.stage} outfit={look.outfit} />
      </View>
      <View style={at(layout.mark)}>
        <OtterMark size={layout.mark.w * k} />
      </View>
      {layout.header.map((line, i) => words(line, i, paint.tones[line.tone]))}
      {layout.dots.map((dot) => (
        <View
          key={dot.tone}
          style={[at({ x: dot.x - dot.r, y: dot.y - dot.r, w: dot.r * 2, h: dot.r * 2 }), { borderRadius: dot.r * k, backgroundColor: paint.tones[dot.tone] }]}
        />
      ))}
      {layout.tiles.map(print)}
      {layout.list ? (
        <>
          {paper(layout.list, 20)}
          {layout.list.texts.map((line, i) => words(line, i, paint.tones[line.tone]))}
        </>
      ) : null}
    </View>
  );
});

function stripes(length: number, draw: (at: number) => string): string {
  let d = '';
  for (let at = 0; at < length; at += CHECK * 2) d += draw(at);
  return d;
}

const styles = StyleSheet.create({
  card: { overflow: 'hidden' },
  words: { position: 'absolute', fontWeight: '800', includeFontPadding: false },
  doodle: { opacity: 0.5 },
});
