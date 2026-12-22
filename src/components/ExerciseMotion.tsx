import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { clipFor, type ClipBody } from '../data/exerciseClips';
import type { BiologicalSex } from '../types';
import { colors, radii } from '../theme/tokens';
import { DumbbellIcon } from './AppIcons';

/** Whose body to show first. Anyone can switch in the guide. */
export const bodyFor = (sex?: BiologicalSex): ClipBody => (sex === 'female' ? 'woman' : 'man');

/** Lists use the still picture; only the open guide plays the clip. */
export function ExerciseMotion({ exerciseId, body, size, playing = false }: { exerciseId: string; body: ClipBody; size: number; playing?: boolean }) {
  const files = clipFor(exerciseId, body);
  const height = Math.round(size * 0.8);
  if (!files) {
    return (
      <View style={[styles.stage, styles.empty, { width: size, height }]}>
        <DumbbellIcon size={Math.min(28, size * 0.45)} color={colors.inkMuted} />
      </View>
    );
  }
  return (
    <Image
      source={playing ? files.clip : files.still}
      placeholder={playing ? files.still : undefined}
      placeholderContentFit="contain"
      contentFit="contain"
      autoplay={playing}
      // Apple's decoder can play long WebP loops at the wrong speed.
      useAppleWebpCodec={false}
      recyclingKey={`${exerciseId}-${body}-${playing}`}
      accessibilityIgnoresInvertColors
      style={[styles.stage, { width: size, height }]}
    />
  );
}

const styles = StyleSheet.create({
  // The clips are drawn on this exact colour.
  stage: { backgroundColor: '#F6F3EE', borderRadius: radii.sm, overflow: 'hidden' },
  empty: { alignItems: 'center', justifyContent: 'center' },
});
