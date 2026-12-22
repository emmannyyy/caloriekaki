import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { playTap } from '../../services/feedback';
import { colors, spacing, tabularNums } from '../../theme/tokens';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDate = (dateKey: string) => `${Number(dateKey.slice(8, 10))} ${MONTHS[Number(dateKey.slice(5, 7)) - 1]}`;

export interface BarDatum {
  key: string;
  value: number;
  /** Read out when the bar is tapped, e.g. "8 Dec: 3 workouts". */
  detail: string;
}

/** Weekly bars. The line above says what the tapped bar (or the latest) shows. */
export function WeekBars({ data, goal }: { data: BarDatum[]; goal?: number }) {
  const [picked, setPicked] = useState<string | null>(null);
  const active = data.find((item) => item.key === picked) ?? data[data.length - 1];
  const top = Math.max(goal ?? 0, ...data.map((item) => item.value), 1);
  return (
    <View style={styles.chart}>
      <Text style={styles.reading}>{active?.detail}</Text>
      <View style={styles.bars}>
        {goal ? <View style={[styles.goal, { bottom: (goal / top) * 84 }]} /> : null}
        {data.map((item) => (
          <Pressable
            key={item.key}
            onPress={() => {
              playTap();
              setPicked(item.key);
            }}
            accessibilityRole="button"
            accessibilityLabel={item.detail}
            style={styles.barSlot}
          >
            <View
              style={[
                styles.bar,
                { height: item.value > 0 ? Math.max(4, (item.value / top) * 84) : 2 },
                item.value === 0 ? styles.barEmpty : item.key === active?.key ? styles.barActive : null,
              ]}
            />
          </Pressable>
        ))}
      </View>
      <View style={styles.ends}>
        <Text style={styles.end}>{data.length > 0 ? shortDate(data[0].key) : ''}</Text>
        <Text style={styles.end}>This week</Text>
      </View>
    </View>
  );
}

export interface LineDatum {
  dateKey: string;
  value: number;
  detail: string;
}

const HEIGHT = 120;
const PAD = 8;

/** One measure over time. `lowerIsBetter` puts faster paces at the top. */
export function TrendLine({ data, lowerIsBetter = false }: { data: LineDatum[]; lowerIsBetter?: boolean }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  if (data.length === 0) return null;
  const index = picked !== null && picked < data.length ? picked : data.length - 1;
  const values = data.map((item) => item.value);
  const low = Math.min(...values);
  const span = Math.max(...values) - low || 1;
  const x = (i: number) => (data.length === 1 ? width / 2 : PAD + (i / (data.length - 1)) * (width - PAD * 2));
  const y = (value: number) => {
    const share = (value - low) / span;
    return PAD + (lowerIsBetter ? share : 1 - share) * (HEIGHT - PAD * 2);
  };
  const choose = (at: number) =>
    setPicked(Math.max(0, Math.min(data.length - 1, Math.round(((at - PAD) / Math.max(1, width - PAD * 2)) * (data.length - 1)))));

  return (
    <View style={styles.chart}>
      <Text style={styles.reading}>
        {shortDate(data[index].dateKey)}: {data[index].detail}
      </Text>
      <View
        style={{ height: HEIGHT }}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityLabel={`Chart from ${shortDate(data[0].dateKey)}, ${data[0].detail}, to ${shortDate(data[data.length - 1].dateKey)}, ${data[data.length - 1].detail}`}
        onStartShouldSetResponder={() => true}
        onResponderGrant={(event) => {
          playTap();
          choose(event.nativeEvent.locationX);
        }}
        onResponderMove={(event) => choose(event.nativeEvent.locationX)}
      >
        {width > 0 ? (
          <Svg width={width} height={HEIGHT} pointerEvents="none">
            <Line x1={0} x2={width} y1={HEIGHT - 1} y2={HEIGHT - 1} stroke={colors.border} strokeWidth={1} />
            <Line x1={x(index)} x2={x(index)} y1={0} y2={HEIGHT} stroke={colors.borderStrong} strokeWidth={1} />
            <Polyline
              points={data.map((item, i) => `${x(i)},${y(item.value)}`).join(' ')}
              fill="none"
              stroke={colors.primary}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <Circle cx={x(index)} cy={y(data[index].value)} r={5} fill={colors.primary} stroke={colors.surface} strokeWidth={2} />
          </Svg>
        ) : null}
      </View>
      <View style={styles.ends}>
        <Text style={styles.end}>{shortDate(data[0].dateKey)}</Text>
        {data.length > 1 ? <Text style={styles.end}>{shortDate(data[data.length - 1].dateKey)}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { gap: spacing.sm },
  reading: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.ink, ...tabularNums },
  bars: { height: 88, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  goal: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: colors.borderStrong },
  barSlot: { flex: 1, height: 88, justifyContent: 'flex-end' },
  bar: { borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: '#F0A58A' },
  barActive: { backgroundColor: colors.primary },
  barEmpty: { backgroundColor: colors.border },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
  end: { fontSize: 12, color: colors.inkSecondary, ...tabularNums },
});
