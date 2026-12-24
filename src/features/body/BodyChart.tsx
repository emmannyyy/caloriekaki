import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { shortDate } from '../../components/train/Charts';
import { playTap } from '../../services/feedback';
import { colors, spacing, tabularNums } from '../../theme/tokens';
import type { DayValue, UsualRange } from './baseline';
import { formatValue, withUnit, type Metric } from './metrics';

const DAY_MS = 86_400_000;
const dayNumber = (dateKey: string) => Date.parse(`${dateKey}T00:00:00Z`) / DAY_MS;
/** Whisper of the brand green: "usual" without saying "good". */
const BAND = '#E9EFE6';
const BAND_EDGE = '#C3D2BC';

/** Points close enough in time to join with a line. A long gap stays a gap. */
function linePath(points: ReadonlyArray<{ day: number; x: number; y: number }>, maxGap: number): string {
  return points
    .map((point, i) => `${i === 0 || point.day - points[i - 1].day > maxGap ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`)
    .join(' ');
}

/** The small line in a row: the last `back` days, with the usual range behind it. */
export function Spark({ days, today, range, back, width = 60, height = 32 }: { days: readonly DayValue[]; today: string; range: UsualRange | null; back: number; width?: number; height?: number }) {
  const end = dayNumber(today);
  const shown = days.filter((day) => end - dayNumber(day.dateKey) < back);
  if (shown.length < 5) return <View style={{ width, height }} />;
  const values = [...shown.map((day) => day.value), ...(range ? [range.low, range.high] : [])];
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const y = (value: number) => 4 + (1 - (value - low) / span) * (height - 8);
  const points = shown.map((day) => ({ day: dayNumber(day.dateKey), x: 3 + ((dayNumber(day.dateKey) - end + back - 1) / (back - 1)) * (width - 6), y: y(day.value) }));
  const last = points[points.length - 1];
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no">
      {range ? <Rect x={0} width={width} y={y(range.high)} height={Math.max(2, y(range.low) - y(range.high))} rx={3} fill={BAND} /> : null}
      <Path d={linePath(points, back)} fill="none" stroke={colors.inkMuted} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={last.x} cy={last.y} r={2.5} fill={colors.primary} />
    </Svg>
  );
}

/** Where today sits against the usual range. The words beside it say the same thing. */
export function RangeGauge({ value, range }: { value: number; range: UsualRange }) {
  const [width, setWidth] = useState(0);
  // The band always takes the middle, so every gauge reads the same way.
  const reach = Math.max(range.high - range.low, 0.0001);
  const at = Math.min(1, Math.max(0, (value - (range.low - reach)) / (reach * 3)));
  const x = 6 + at * Math.max(0, width - 12);
  return (
    <View style={styles.gauge} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {width > 0 ? (
        <Svg width={width} height={14}>
          <Line x1={2} x2={width - 2} y1={7} y2={7} stroke={colors.border} strokeWidth={2} strokeLinecap="round" />
          <Rect x={6 + (width - 12) / 3} width={(width - 12) / 3} y={3} height={8} rx={4} fill={BAND} stroke={BAND_EDGE} strokeWidth={1} />
          <Circle cx={x} cy={7} r={5} fill={colors.ink} stroke={colors.surface} strokeWidth={2} />
        </Svg>
      ) : null}
    </View>
  );
}

const HEIGHT = 180;
const TOP = 10;
const BOTTOM = 8;

/** One measure over a stretch of time. Touch or drag to read any point. */
export function BodyChart({
  metric,
  days,
  firstDay,
  today,
  range,
  weekly,
}: {
  metric: Metric;
  days: readonly DayValue[];
  firstDay: string;
  today: string;
  range: UsualRange | null;
  /** Points are weekly averages. */
  weekly: boolean;
}) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const start = dayNumber(firstDay);
  const end = dayNumber(today);

  const drawn = useMemo(() => {
    const values = [...days.map((day) => day.value), ...(range ? [range.low, range.high] : [])];
    const max = Math.max(...values);
    // Totals start at nothing, so a bar twice as tall means twice as much.
    const min = metric.total ? 0 : Math.min(...values);
    const room = Math.max((max - min) * 0.08, metric.floor * 0.25);
    const low = metric.total ? 0 : min - room;
    const high = max + room;
    const plot = Math.max(1, width - 8);
    const y = (value: number) => TOP + (1 - (value - low) / (high - low || 1)) * (HEIGHT - TOP - BOTTOM);
    const x = (day: number) => 4 + ((day - start) / Math.max(1, end - start)) * plot;
    const points = days.map((day) => ({ ...day, day: dayNumber(day.dateKey), x: x(dayNumber(day.dateKey)), y: y(day.value) }));
    return { points, y, plot };
  }, [days, end, metric, range, start, width]);

  if (days.length === 0) return null;
  const { points, y, plot } = drawn;
  const active = points.find((point) => point.dateKey === picked) ?? points[points.length - 1];
  const choose = (at: number) => {
    const nearest = points.reduce((best, point) => (Math.abs(point.x - at) < Math.abs(best.x - at) ? point : best));
    setPicked(nearest.dateKey);
  };
  const step = (by: number) => {
    const index = points.findIndex((point) => point.dateKey === active.dateKey);
    setPicked(points[Math.min(points.length - 1, Math.max(0, index + by))].dateKey);
  };
  const reading = `${weekly ? `Week of ${shortDate(active.dateKey)}` : shortDate(active.dateKey)}: ${withUnit(metric, active.value)}${weekly ? ' average' : ''}`;
  const barWidth = Math.min(14, Math.max(2, (plot / Math.max(1, (end - start + 1) / (weekly ? 7 : 1))) * 0.62));
  // Sparse measures, like a weekly weigh-in, still join up. Daily ones show a gap where the watch was off.
  const maxGap = metric.compare === 'trend' ? 400 : weekly ? 14 : 3;
  const few = points.length <= 40;

  return (
    <View style={styles.chart}>
      <Text style={styles.reading}>{reading}</Text>
      <View
        style={{ height: HEIGHT }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${metric.name} chart`}
        accessibilityValue={{ text: reading }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(event) => step(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(event) => {
          playTap();
          choose(event.nativeEvent.locationX);
        }}
        onResponderMove={(event) => choose(event.nativeEvent.locationX)}
      >
        {width > 0 ? (
          <Svg width={width} height={HEIGHT} pointerEvents="none">
            {range ? <Rect x={0} width={width} y={y(range.high)} height={Math.max(2, y(range.low) - y(range.high))} rx={4} fill={BAND} /> : null}
            <Line x1={0} x2={width} y1={HEIGHT - 1} y2={HEIGHT - 1} stroke={colors.border} strokeWidth={1} />
            {metric.total ? (
              points.map((point) => (
                <Rect
                  key={point.dateKey}
                  x={Math.min(width - barWidth, Math.max(0, point.x - barWidth / 2))}
                  width={barWidth}
                  y={point.y}
                  height={Math.max(1, HEIGHT - 1 - point.y)}
                  rx={Math.min(3, barWidth / 2)}
                  fill={point.dateKey === active.dateKey ? colors.primary : '#F0A58A'}
                />
              ))
            ) : (
              <>
                <Line x1={active.x} x2={active.x} y1={0} y2={HEIGHT} stroke={colors.borderStrong} strokeWidth={1} />
                <Path d={linePath(points, maxGap)} fill="none" stroke={colors.primary} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {few ? points.map((point) => <Circle key={point.dateKey} cx={point.x} cy={point.y} r={2} fill={colors.primary} />) : null}
                <Circle cx={active.x} cy={active.y} r={5} fill={colors.primary} stroke={colors.surface} strokeWidth={2} />
              </>
            )}
          </Svg>
        ) : null}
      </View>
      <View style={styles.ends}>
        <Text style={styles.end}>{shortDate(firstDay)}{firstDay.slice(0, 4) === today.slice(0, 4) ? '' : ` ${firstDay.slice(0, 4)}`}</Text>
        <Text style={styles.end}>Today</Text>
      </View>
      {range ? (
        <View style={styles.key}>
          <View style={styles.swatch} />
          <Text style={styles.keyText}>
            Your usual range now, {formatValue(metric, range.low)} to {withUnit(metric, range.high)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gauge: { flex: 1, height: 14 },
  chart: { gap: spacing.sm },
  reading: { fontSize: 15, lineHeight: 21, fontWeight: '600', color: colors.ink, ...tabularNums },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  end: { fontSize: 12, lineHeight: 16, color: colors.inkSecondary, ...tabularNums },
  key: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  swatch: { width: 18, height: 10, borderRadius: 3, backgroundColor: BAND, borderWidth: 1, borderColor: BAND_EDGE },
  keyText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.inkSecondary, ...tabularNums },
});
