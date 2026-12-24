import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { XIcon } from '../../components/AppIcons';
import { shortDate } from '../../components/train/Charts';
import { addDaysToDateKey } from '../../db/repository';
import { playTap } from '../../services/feedback';
import { healthPlatformName } from '../../services/platformCopy';
import { pageSheetTopInset } from '../../theme/platform';
import { colors, radii, spacing, tabularNums } from '../../theme/tokens';
import { useHoldCelebrations } from '../journey';
import { byWeek, MIN_USUAL_DAYS, usualRange, type UsualRange } from './baseline';
import { BodyChart } from './BodyChart';
import type { BodyHistory, Series } from './history';
import { asHours, withUnit, type Metric } from './metrics';
import type { Night } from './sleep';
import { body } from './store';
import { compareLine, dayLabel, rowFor } from './summary';

const RANGES = [
  { key: '1M', name: '1 month', days: 30 },
  { key: '3M', name: '3 months', days: 91 },
  { key: '1Y', name: '1 year', days: 364 },
] as const;
type RangeKey = (typeof RANGES)[number]['key'];
/** Fewer than this isn't a chart. */
const MIN_POINTS = 5;

const STAGES = [
  { key: 'deep', name: 'Deep', color: '#1E3A8A' },
  { key: 'core', name: 'Core', color: '#7C9BE8' },
  { key: 'rem', name: 'REM', color: '#0F766E' },
] as const;

function StageBar({ night, today }: { night: Night; today: string }) {
  const { stages } = night;
  if (!stages) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.heading}>{night.dateKey === today ? 'Last night’s stages' : `Stages, ${dayLabel(night.dateKey, today)}`}</Text>
      <View style={styles.stages} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {STAGES.map(({ key, color }) => (stages[key] > 0 ? <View key={key} style={{ flex: stages[key], backgroundColor: color }} /> : null))}
      </View>
      <View style={styles.stageKeys}>
        {STAGES.map(({ key, name, color }) => (
          <View key={key} style={styles.stageKey} accessible accessibilityLabel={`${name} ${asHours(stages[key])}`}>
            <View style={[styles.stageDot, { backgroundColor: color }]} />
            <Text style={styles.text}>
              {name} <Text style={styles.strong}>{asHours(stages[key])}</Text>
            </Text>
          </View>
        ))}
      </View>
      <Text style={styles.text}>
        {night.awakeMin > 0 ? `Awake for ${asHours(night.awakeMin)} in between. ` : ''}Watches guess stages from movement and heart rate, so read them loosely.
      </Text>
    </View>
  );
}

function usualLine(metric: Metric, series: Series, range: UsualRange | null, today: string): string | null {
  if (metric.compare === 'trend') return null;
  if (range) return `Your usual range comes from your own last 28 days, today left out (${range.days} days with data). Falling outside it now and then is expected.`;
  const have = series.comparable.filter((day) => day.dateKey < today && day.dateKey >= addDaysToDateKey(today, -28)).length;
  return `Your usual range shows up after ${MIN_USUAL_DAYS} days in the last 28. You have ${have} so far.`;
}

export function MetricDetail({ metric, history, today, onClose }: { metric: Metric | null; history: BodyHistory; today: string; onClose: () => void }) {
  // Keeps the page filled in while it slides away.
  const [shown, setShown] = useState(metric);
  if (metric && metric !== shown) setShown(metric);
  useHoldCelebrations(metric !== null);
  return (
    <Modal visible={metric !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {shown ? <Page key={shown.id} metric={shown} history={history} today={today} onClose={onClose} /> : null}
    </Modal>
  );
}

function Page({ metric, history, today, onClose }: { metric: Metric; history: BodyHistory; today: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [picked, setPicked] = useState<RangeKey>('1M');
  const [loading, setLoading] = useState(false);
  const series = history.series[metric.id];
  const readBack = metric.id === 'sleep' ? history.nightsFrom : null;

  useEffect(() => {
    if (metric.id !== 'sleep' || picked === '1M') return undefined;
    let open = true;
    setLoading(true);
    void body.readYearOfSleep().finally(() => open && setLoading(false));
    return () => {
      open = false;
    };
  }, [metric.id, picked]);

  const range = useMemo(() => (series && metric.compare === 'usual' ? usualRange(series.comparable, today, metric) : null), [metric, series, today]);
  const span = RANGES.find((item) => item.key === picked)!;
  const firstDay = addDaysToDateKey(today, -(span.days - 1));
  const weekly = picked === '1Y' || (picked === '3M' && Boolean(metric.total));
  const points = useMemo(() => {
    const inside = (series?.days ?? []).filter((day) => day.dateKey >= firstDay && (metric.total ? day.dateKey < today : day.dateKey <= today));
    return weekly ? byWeek(inside, firstDay) : inside;
  }, [firstDay, metric.total, series, today, weekly]);

  if (!series) return null;
  const row = rowFor(metric, series, today);
  const lastNight = metric.id === 'sleep' ? history.nights[history.nights.length - 1] : undefined;
  const usual = usualLine(metric, series, range, today);

  return (
    <View style={[styles.sheet, { paddingTop: pageSheetTopInset(insets.top) }]}>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">{metric.name}</Text>
        <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
          <XIcon size={18} color={colors.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}>
        <View style={styles.now}>
          <Text style={styles.big}>{withUnit(metric, row.latest.value)}</Text>
          <Text style={styles.text}>{row.when}{row.compare ? ` · ${row.compare}` : ''}</Text>
        </View>

        <View style={styles.block}>
          <View style={styles.switch} accessibilityRole="tablist">
            {RANGES.map((item) => (
              <Pressable
                key={item.key}
                onPress={() => {
                  playTap();
                  setPicked(item.key);
                }}
                accessibilityRole="tab"
                accessibilityLabel={item.name}
                accessibilityState={{ selected: item.key === picked }}
                style={[styles.tab, item.key === picked && styles.tabActive]}
              >
                <Text maxFontSizeMultiplier={1.6} style={[styles.tabText, item.key === picked && styles.tabTextActive]}>{item.key}</Text>
              </Pressable>
            ))}
          </View>
          {points.length >= MIN_POINTS ? (
            <BodyChart key={picked} metric={metric} days={points} firstDay={firstDay} today={today} range={range} weekly={weekly} />
          ) : (
            <Text style={styles.text}>
              {points.length === 0
                ? `No readings in the last ${span.name.replace('1 ', '')}.`
                : `${points.length === 1 ? 'One' : points.length} ${weekly ? (points.length === 1 ? 'week' : 'weeks') : (points.length === 1 ? 'reading' : 'readings')} so far. The chart starts at ${MIN_POINTS}.`}
            </Text>
          )}
          {loading && readBack && readBack > firstDay ? (
            <View style={styles.loading}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.text}>Reading older nights…</Text>
            </View>
          ) : null}
        </View>

        {lastNight ? <StageBar night={lastNight} today={today} /> : null}

        <View style={styles.block}>
          <Text style={styles.heading}>What it means</Text>
          <Text style={styles.text}>{metric.what}</Text>
        </View>
        <View style={styles.block}>
          <Text style={styles.heading}>What tends to move it</Text>
          <Text style={styles.text}>{metric.moves}</Text>
        </View>
        <View style={styles.block}>
          <Text style={styles.heading}>Where it comes from</Text>
          <Text style={styles.text}>
            {series.source === 'Otterly Fit' ? 'What you typed in here.' : `${series.source}, through ${healthPlatformName()}.`} Last reading {shortDate(series.days[series.days.length - 1].dateKey)}.
          </Text>
          {usual ? <Text style={styles.text}>{usual}</Text> : null}
          {metric.compare === 'trend' ? <Text style={styles.text}>{compareLine(metric)}</Text> : null}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.background },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  title: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSubtle },
  content: { paddingHorizontal: spacing.lg, gap: spacing.xxl },
  now: { gap: 2 },
  big: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: -0.9, color: colors.ink, ...tabularNums },
  block: { gap: spacing.sm },
  heading: { fontSize: 16, lineHeight: 21, fontWeight: '700', color: colors.ink },
  text: { fontSize: 15, lineHeight: 22, color: colors.inkSecondary, ...tabularNums },
  strong: { fontWeight: '700', color: colors.ink },
  switch: { flexDirection: 'row', padding: 4, marginBottom: spacing.xs, borderRadius: radii.md, backgroundColor: colors.surfaceSubtle },
  tab: { flex: 1, minHeight: 40, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  tabActive: { backgroundColor: colors.surface },
  tabText: { fontSize: 15, fontWeight: '600', color: colors.inkSecondary },
  tabTextActive: { color: colors.ink },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stages: { height: 16, flexDirection: 'row', gap: 2, borderRadius: 6, overflow: 'hidden' },
  stageKeys: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs },
  stageKey: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stageDot: { width: 10, height: 10, borderRadius: 3 },
});
