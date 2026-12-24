import React from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { FoodSource } from '../types';
import {
  colors,
  getConfidenceTone,
  radii,
  sourceBadgeMeta,
  tabularNums,
} from '../theme/tokens';

export interface UncertaintyBadgeProps {
  source: FoodSource;
  uncertaintyPct: number;
  /** Optional specific label such as "McDonald's SG" or "Ya Kun". */
  sourceLabel?: string;
  showUncertainty?: boolean;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
}

export function UncertaintyBadge({
  source,
  uncertaintyPct,
  sourceLabel,
  showUncertainty = true,
  size = 'sm',
  style,
}: UncertaintyBadgeProps) {
  const meta = sourceBadgeMeta[source] ?? sourceBadgeMeta.ai_estimate;
  const roundedPct = Math.max(0, Math.round(uncertaintyPct));
  const tone = getConfidenceTone(roundedPct);
  const label = sourceLabel && sourceLabel.trim().length > 0 ? sourceLabel.trim() : meta.label;
  const isMd = size === 'md';

  return (
    <View
      style={[
        styles.pill,
        isMd ? styles.pillMd : styles.pillSm,
        {
          backgroundColor: tone.bgColor,
          borderColor: tone.borderColor,
        },
        style,
      ]}
      accessibilityLabel={`${label}, plus or minus ${roundedPct} percent confidence`}
    >
      <View style={[styles.dot, { backgroundColor: meta.dotColor }]} />
      <Text
        style={[styles.sourceText, isMd && styles.textMd, { color: colors.ink }]}
        numberOfLines={1}
      >
        {label}
      </Text>

      {showUncertainty && roundedPct > 0 && (
        <>
          <View style={[styles.separator, { backgroundColor: tone.borderColor }]} />
          <Text
            style={[styles.pctText, isMd && styles.textMd, { color: tone.textColor }]}
            numberOfLines={1}
          >
            ±{roundedPct}%
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    borderWidth: 1,
    flexShrink: 1,
  },
  pillSm: {
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    gap: 4.5,
  },
  pillMd: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 6,
  },
  dot: {
    width: 5.5,
    height: 5.5,
    borderRadius: 3,
    flexShrink: 0,
  },
  sourceText: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '600',
    letterSpacing: -0.05,
    maxWidth: 104,
  },
  separator: {
    width: 1,
    height: 9,
  },
  pctText: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '700',
    ...tabularNums,
  },
  textMd: {
    fontSize: 12,
    lineHeight: 15,
  },
});
