import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { OtterMark } from '../../../components/AppIcons';
import { Kaki, type KakiOutfit, type KakiStage } from '../../../components/kaki';
import { shortDate } from '../../../components/train/Charts';
import { formatRunTime } from '../../../services/ippt';
import { formatDuration } from '../../../services/workoutEngine';
import { colors, radii, tabularNums } from '../../../theme/tokens';
import { projectSegments, shareSegments } from '../engine/shareRoute';
import type { LatLng, RecordedRun } from '../types';

/** 9 by 16, a phone story. Stories cover the top and bottom, so the words stay between y 84 and y 520. */
export const SHARE_CARD = { width: 360, height: 640 };
const MAP = { width: 324, height: 236 };
const CREAM = '#FFF3E2';

/**
 * The picture people post. The route is a bare shape with no map, streets or
 * place names under it, and nothing read from Apple Health is on it.
 */
export function RunShareCard({
  run,
  path,
  hideEnds,
  secret,
  best,
  look,
}: {
  run: RecordedRun;
  path: readonly LatLng[];
  hideEnds: boolean;
  /** Null until it's read. The route waits for it rather than showing too much. */
  secret: string | null;
  /** e.g. "Fastest 1 km yet: 4:48" */
  best?: string;
  look: { stage: KakiStage; outfit: KakiOutfit | undefined };
}) {
  const shape = useMemo(() => (hideEnds && !secret ? null : projectSegments(shareSegments(path, hideEnds, secret ?? ''), MAP.width, MAP.height, 14)), [path, hideEnds, secret]);
  const climb = run.climbBasis === 'phone' && run.elevationGainM >= 10 ? run.elevationGainM : null;
  return (
    <View style={styles.card}>
      <Svg width={SHARE_CARD.width} height={SHARE_CARD.height} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="run-share-sky" x1="0" y1="0" x2="0.35" y2="1">
            <Stop offset="0" stopColor="#E9632F" />
            <Stop offset="0.55" stopColor="#C8431A" />
            <Stop offset="1" stopColor="#8F2C0C" />
          </LinearGradient>
        </Defs>
        <Rect width={SHARE_CARD.width} height={SHARE_CARD.height} fill="url(#run-share-sky)" />
        {/* The ground Kaki runs on, where a story shows its reply box. */}
        <Path d="M0 560C90 528 214 566 360 532V640H0Z" fill="#7A2408" />
      </Svg>

      <View style={styles.brand}>
        <OtterMark size={24} />
        <Text allowFontScaling={false} style={styles.brandText}>Otterly Fit</Text>
        <Text allowFontScaling={false} style={styles.date}>{shortDate(run.dateKey)}</Text>
      </View>

      <View style={styles.map}>
        {shape ? (
          <Svg width={MAP.width} height={MAP.height}>
            {/* A solid colour: a see-through one shows a dark dot wherever two pieces meet. */}
            <Path d={shape.d} fill="none" stroke="#9E3813" strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" transform="translate(0 3)" />
            <Path d={shape.d} fill="none" stroke={CREAM} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
            {!hideEnds ? (
              <>
                <Circle cx={shape.start[0]} cy={shape.start[1]} r={8} fill={colors.protein} stroke={CREAM} strokeWidth={3} />
                {Math.hypot(shape.end[0] - shape.start[0], shape.end[1] - shape.start[1]) > 20 ? (
                  <Circle cx={shape.end[0]} cy={shape.end[1]} r={6} fill={colors.ink} stroke={CREAM} strokeWidth={3} />
                ) : null}
              </>
            ) : null}
          </Svg>
        ) : (
          <Kaki size={226} pose="cheer" mood="happy" stage={look.stage} outfit={look.outfit} />
        )}
      </View>

      <View style={styles.words}>
        <Text allowFontScaling={false} style={styles.distance}>
          {run.distanceKm.toFixed(2)}
          <Text style={styles.km}> km</Text>
        </Text>
        <View style={styles.stats}>
          <Stat label="Time" value={formatDuration(run.movingSec)} />
          <Stat label="Pace" value={run.avgPaceSecPerKm > 0 ? `${formatRunTime(run.avgPaceSecPerKm)}/km` : '--'} />
          {climb !== null ? <Stat label="Climb" value={`${climb} m`} /> : null}
        </View>
        {best ? (
          <View style={styles.best}>
            <Text allowFontScaling={false} style={styles.bestText} numberOfLines={1}>{best}</Text>
          </View>
        ) : null}
      </View>

      {shape ? (
        <View style={styles.kaki}>
          <Kaki size={134} pose="run" mood="happy" stage={look.stage} outfit={look.outfit} />
        </View>
      ) : null}
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View>
      <Text allowFontScaling={false} style={styles.statValue}>{value}</Text>
      <Text allowFontScaling={false} style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { ...SHARE_CARD, overflow: 'hidden', backgroundColor: '#C8431A' },
  brand: { position: 'absolute', top: 84, left: 26, right: 26, flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandText: { flex: 1, fontSize: 16, fontWeight: '800', letterSpacing: -0.3, color: colors.inkInverse },
  date: { fontSize: 15, fontWeight: '600', color: CREAM },
  map: { position: 'absolute', top: 118, left: 18, ...MAP, alignItems: 'center', justifyContent: 'center' },
  words: { position: 'absolute', top: 346, left: 26, right: 26 },
  distance: { fontSize: 72, lineHeight: 76, fontWeight: '800', letterSpacing: -3, color: colors.inkInverse, ...tabularNums },
  km: { fontSize: 26, letterSpacing: -0.5 },
  stats: { flexDirection: 'row', gap: 26, marginTop: 4 },
  statValue: { fontSize: 23, fontWeight: '800', letterSpacing: -0.5, color: colors.inkInverse, ...tabularNums },
  statLabel: { fontSize: 14, fontWeight: '600', color: CREAM },
  best: { alignSelf: 'flex-start', marginTop: 12, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radii.pill, backgroundColor: CREAM },
  bestText: { fontSize: 14, fontWeight: '800', color: '#8F2C0C' },
  kaki: { position: 'absolute', right: 14, bottom: 14 },
});
