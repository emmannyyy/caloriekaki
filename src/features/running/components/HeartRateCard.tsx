import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { healthPlatformName } from '../../../services/platformCopy';
import { formatDuration } from '../../../services/workoutEngine';
import { colors, radii, spacing, tabularNums } from '../../../theme/tokens';
import { ZONES, zoneSeconds } from '../engine/heart';
import type { HeartDetail, RunHeart, RunPause } from '../types';

const HEIGHT = 128;
const PAD = 10;
/** One hue, deeper as it gets harder. The names and minutes carry the meaning. */
const ZONE_COLORS = ['#F6CFC0', '#EFAE96', '#E8865F', colors.primary, '#97300F'];

/** Heart rate for a run, from a watch or band through Apple Health. */
export function HeartRateCard({ heart, startMs, pauses }: { heart: RunHeart; startMs: number; pauses: readonly RunPause[] }) {
  const { detail } = heart;
  return (
    <View style={styles.card}>
      <Text style={styles.title} accessibilityRole="header">Heart rate</Text>
      <View style={styles.facts}>
        {detail ? <Fact label="Average" value={detail.avg} /> : null}
        <Fact label={detail ? 'Highest' : 'Highest reading'} value={heart.highest} />
      </View>
      {detail ? (
        <>
          <HeartLine detail={detail} />
          <Zones detail={detail} startMs={startMs} pauses={pauses} />
        </>
      ) : (
        <Text style={styles.note}>
          No average or zones: some watches, like Garmin, share only a run’s high and low with {healthPlatformName()}.
        </Text>
      )}
    </View>
  );
}

function Fact({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${label} heart rate ${value} beats a minute`}>
      <Text style={styles.factValue}>
        {value}
        <Text style={styles.unit}> bpm</Text>
      </Text>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

function HeartLine({ detail }: { detail: HeartDetail }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const { bpm, bucketSec } = detail;
  const known = bpm.filter((b): b is number => b !== null);
  // A steady run should look steady, so the scale never zooms in past 40 beats.
  const middle = (Math.min(...known) + Math.max(...known)) / 2;
  const half = Math.max(20, (Math.max(...known) - Math.min(...known)) / 2 + 4);
  const x = (i: number) => PAD + (i / Math.max(1, bpm.length - 1)) * (width - PAD * 2);
  const y = (value: number) => PAD + (1 - (value - (middle - half)) / (half * 2)) * (HEIGHT - PAD * 2);
  const line = bpm
    .map((b, i) => (b === null ? '' : `${i > 0 && bpm[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)},${y(b).toFixed(1)}`))
    .join('');
  const choose = (at: number) =>
    setPicked(Math.max(0, Math.min(bpm.length - 1, Math.round(((at - PAD) / Math.max(1, width - PAD * 2)) * (bpm.length - 1)))));
  const value = picked === null ? null : bpm[picked];
  const reading =
    picked === null
      ? 'Touch the line to read it'
      : `${formatDuration(picked * bucketSec)} in: ${value === null ? 'not measured' : `${value} bpm`}`;

  return (
    <View style={styles.chart}>
      <Text style={styles.reading}>{reading}</Text>
      <View
        style={{ height: HEIGHT }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityLabel={`Heart rate over the run, between ${Math.min(...known)} and ${Math.max(...known)} beats a minute`}
        onStartShouldSetResponder={() => true}
        onResponderTerminationRequest={() => true}
        onResponderGrant={(e) => choose(e.nativeEvent.locationX)}
        onResponderMove={(e) => choose(e.nativeEvent.locationX)}
      >
        {width > 0 ? (
          <Svg width={width} height={HEIGHT} pointerEvents="none">
            <Line x1={0} x2={width} y1={y(detail.avg)} y2={y(detail.avg)} stroke={colors.borderStrong} strokeWidth={1} strokeDasharray="3 4" />
            <Path d={line} fill="none" stroke={colors.primary} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {picked !== null ? (
              <>
                <Line x1={x(picked)} x2={x(picked)} y1={0} y2={HEIGHT} stroke={colors.borderStrong} strokeWidth={1} />
                {value !== null ? (
                  <Circle cx={x(picked)} cy={y(value)} r={5} fill={colors.primary} stroke={colors.surface} strokeWidth={2} />
                ) : null}
              </>
            ) : null}
          </Svg>
        ) : null}
      </View>
      <View style={styles.ends}>
        <Text style={styles.end}>Start</Text>
        <Text style={styles.end}>Dashed line: average</Text>
        <Text style={styles.end}>Finish</Text>
      </View>
    </View>
  );
}

function Zones({ detail, startMs, pauses }: { detail: HeartDetail; startMs: number; pauses: readonly RunPause[] }) {
  const { max } = detail;
  if (!max) return null;
  const seconds = zoneSeconds(detail, startMs, pauses);
  const most = Math.max(...seconds, 1);
  const bpmAt = (share: number) => Math.ceil(share * max.bpm);
  return (
    <View style={styles.zones}>
      <Text style={styles.subtitle}>Time in each zone</Text>
      {ZONES.map((zone, i) => ({ zone, i }))
        .reverse()
        .map(({ zone, i }) => {
          const next = ZONES[i + 1];
          const range = !next ? `${bpmAt(zone.from)}+` : i === 0 ? `under ${bpmAt(next.from)}` : `${bpmAt(zone.from)}–${bpmAt(next.from) - 1}`;
          const time = formatDuration(seconds[i]);
          return (
            <View key={zone.name} style={styles.zone} accessible accessibilityLabel={`Zone ${i + 1}, ${zone.name}, ${range} beats a minute, ${time}`}>
              <View style={styles.zoneTop}>
                <Text style={styles.zoneName}>
                  {i + 1} {zone.name}
                  <Text style={styles.zoneRange}>  {range}</Text>
                </Text>
                <Text style={[styles.zoneTime, seconds[i] === 0 && styles.zoneNone]}>{time}</Text>
              </View>
              <View style={styles.track}>
                {seconds[i] > 0 ? (
                  <View style={[styles.bar, { width: `${Math.max(3, (seconds[i] / most) * 100)}%`, backgroundColor: ZONE_COLORS[i] }]} />
                ) : null}
              </View>
            </View>
          );
        })}
      <Text style={styles.note}>
        {max.basis === 'workouts'
          ? `Based on ${max.bpm} bpm, the highest your heart rate has held in a workout this past year.`
          : `Based on a highest heart rate of ${max.bpm} bpm, estimated from your age. Yours may be 10 or so either way.`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  title: { fontSize: 17, fontWeight: '700', color: colors.ink },
  subtitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xxl },
  fact: { gap: 1 },
  factValue: { fontSize: 24, fontWeight: '700', color: colors.ink, ...tabularNums },
  unit: { fontSize: 14, fontWeight: '600', color: colors.inkSecondary },
  label: { fontSize: 13, color: colors.inkSecondary },
  note: { fontSize: 13, lineHeight: 19, color: colors.inkSecondary },
  chart: { gap: spacing.xs },
  reading: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.inkSecondary, ...tabularNums },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  end: { fontSize: 12, color: colors.inkSecondary },
  zones: { gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.md },
  zone: { gap: 5 },
  zoneTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
  zoneName: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.ink },
  zoneRange: { fontSize: 13, fontWeight: '400', color: colors.inkSecondary, ...tabularNums },
  zoneTime: { fontSize: 14, fontWeight: '700', color: colors.ink, ...tabularNums },
  zoneNone: { fontWeight: '400', color: colors.inkMuted },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceSubtle, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 4 },
});
