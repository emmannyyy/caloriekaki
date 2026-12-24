import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { ChevronRightIcon } from '../../components/AppIcons';
import { HealthCard, HealthSheet, useConnectHealth } from '../../components/train/HealthCard';
import { useApp } from '../../context/AppContext';
import { addDaysToDateKey } from '../../db/repository';
import { playTap } from '../../services/feedback';
import { healthPlatformName, phoneLabel } from '../../services/platformCopy';
import { colors, radii, spacing, tabularNums } from '../../theme/tokens';
import type { WorkoutSession } from '../../types';
import { MyKaki } from '../journey';
import { RangeGauge, Spark } from './BodyChart';
import { withLoggedWeights, type BodyHistory } from './history';
import { MetricDetail } from './MetricDetail';
import { formatValue, metricById, type Metric } from './metrics';
import { body, useBodyStore } from './store';
import { groupRows, type GroupRows, type MetricRow } from './summary';
import { bodyToday, type BodyToday, type Signal } from './today';
import { weekLines, type WeekInput, type WeekLine } from './week';

const PLACE = { below: 'Lower', within: 'Usual', above: 'Higher' } as const;

function SignalRow({ signal, onOpen }: { signal: Signal; onOpen: (metric: Metric) => void }) {
  const metric = metricById(signal.id);
  const usual = `${formatValue(metric, signal.range.low)} to ${formatValue(metric, signal.range.high)}`;
  const value = `${formatValue(metric, signal.value)}${metric.unit ? ` ${metric.unit}` : ''}`;
  return (
    <Pressable
      onPress={() => {
        playTap();
        onOpen(metric);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${metric.name}, ${value}. ${signal.place === 'within' ? 'In your usual range' : `${PLACE[signal.place]} than usual`}, ${usual}.`}
      accessibilityHint="Opens the chart"
      style={({ pressed }) => [styles.signal, pressed && styles.pressed]}
    >
      <View style={styles.signalTop}>
        <Text style={styles.signalName}>{metric.name}</Text>
        <Text style={styles.signalValue}>{value}</Text>
      </View>
      <View style={styles.signalBottom}>
        <RangeGauge value={signal.value} range={signal.range} />
        <Text style={[styles.small, styles.signalPlace, signal.place !== 'within' && styles.strong]}>{PLACE[signal.place]}</Text>
      </View>
    </Pressable>
  );
}

function TodayCard({ today, onOpen }: { today: BodyToday; onOpen: (metric: Metric) => void }) {
  if (today.state === 'none') return null;
  return (
    <View style={styles.card}>
      <Text style={styles.label}>Today</Text>
      {today.state === 'ready' ? (
        <>
          <View style={styles.headlineBlock}>
            <Text maxFontSizeMultiplier={1.7} style={styles.headline}>{today.headline}</Text>
            {today.detail ? <Text style={styles.text}>{today.detail}</Text> : null}
          </View>
          <View>{today.signals.map((signal) => <SignalRow key={signal.id} signal={signal} onOpen={onOpen} />)}</View>
          <Text style={styles.small}>Compared with your own last 28 days ({today.days} with data). The shaded part is your usual.</Text>
        </>
      ) : (
        <Text style={styles.text}>{today.line}</Text>
      )}
    </View>
  );
}

function WeekCard({ lines }: { lines: WeekLine[] }) {
  return (
    <View style={styles.card}>
      <Text style={styles.label}>This week</Text>
      {lines.length > 0 ? (
        <View>
          {lines.map((line, i) => <Text key={line.id} style={[styles.weekText, i > 0 && styles.weekNext]}>{line.text}</Text>)}
        </View>
      ) : (
        <Text style={styles.text}>Log a few days of food, or a workout, and your week gets summed up here.</Text>
      )}
    </View>
  );
}

function Row({ row, today, big, narrow, last, onOpen }: { row: MetricRow; today: string; big: boolean; narrow: boolean; last: boolean; onOpen: (metric: Metric) => void }) {
  const { metric, latest, lines, range, when, old } = row;
  const value = formatValue(metric, latest.value);
  // Yesterday's reading mustn't pass for today's.
  const note = old ?? (metric.total ? 'so far today' : metric.unit);
  return (
    <Pressable
      onPress={() => {
        playTap();
        onOpen(metric);
      }}
      accessibilityRole="button"
      accessibilityLabel={`${metric.name}, ${value} ${metric.unit}, ${when}. ${lines.join('. ')}.`}
      accessibilityHint="Opens the chart"
      style={({ pressed }) => [styles.row, narrow && styles.rowNarrow, big && styles.rowBig, !last && styles.divided, pressed && styles.pressed]}
    >
      <View style={big ? null : styles.rowCopy}>
        <Text style={styles.rowName}>{metric.name}</Text>
        {lines.map((line) => <Text key={line} style={styles.small}>{line}</Text>)}
      </View>
      {big ? null : <Spark days={metric.total ? row.series.days.filter((day) => day.dateKey < today) : row.series.days} today={today} range={range} back={metric.compare === 'trend' ? 90 : 28} width={narrow ? 38 : 60} />}
      <View style={big ? styles.valueBig : styles.value}>
        <Text style={styles.rowValue} numberOfLines={1} adjustsFontSizeToFit={!big}>{value}</Text>
        {note ? <Text style={styles.unit}>{note}</Text> : null}
      </View>
    </Pressable>
  );
}

function GroupCard({ rows, today, big, narrow, onOpen }: { rows: GroupRows; today: string; big: boolean; narrow: boolean; onOpen: (metric: Metric) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? [...rows.main, ...rows.more] : rows.main;
  const hidden = !all && rows.more.length > 0;
  return (
    <View style={[styles.card, styles.group]}>
      <Text style={styles.groupTitle} accessibilityRole="header">{rows.group}</Text>
      {shown.map((row, i) => (
        <Row key={row.metric.id} row={row} today={today} big={big} narrow={narrow} last={i === shown.length - 1 && !hidden} onOpen={onOpen} />
      ))}
      {hidden ? (
        <Pressable
          onPress={() => {
            playTap();
            setAll(true);
          }}
          accessibilityRole="button"
          style={styles.more}
        >
          <Text style={styles.moreText}>
            Show {rows.more.length} more
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const EMPTY: BodyHistory = { series: {}, nights: [], nightsFrom: '9999-12-31', full: true };
const NO_FOOD: WeekInput['food'] = [];

export function BodyView({ sessions }: { sessions: readonly WorkoutSession[] }) {
  const { health, weightLogs, todayDateKey: today, repo, goals, dataVersion, todaySummary } = useApp();
  const { history, loading } = useBodyStore();
  const { fontScale } = useWindowDimensions();
  const { busy, connect } = useConnectHealth();
  const [open, setOpen] = useState<Metric | null>(null);
  const [settings, setSettings] = useState(false);
  const [food, setFood] = useState(NO_FOOD);

  useEffect(() => {
    if (health.connected) void body.openFull();
  }, [health.connected]);

  useEffect(() => {
    let current = true;
    void repo.getMealsRange(addDaysToDateKey(today, -29), addDaysToDateKey(today, -1)).then((meals) => {
      if (!current) return;
      const days = new Map<string, { dateKey: string; calories: number; proteinG: number }>();
      for (const meal of meals) {
        const day = days.get(meal.dateKey) ?? { dateKey: meal.dateKey, calories: 0, proteinG: 0 };
        day.calories += meal.totalCalories;
        day.proteinG += meal.totalProteinG;
        days.set(meal.dateKey, day);
      }
      setFood([...days.values()]);
    }).catch(() => undefined);
    return () => {
      current = false;
    };
    // `todaySummary` changes whenever a meal does.
  }, [repo, today, dataVersion, todaySummary]);

  const full = useMemo<BodyHistory>(() => {
    const base = history ?? EMPTY;
    const weight = withLoggedWeights(base.series.weight, weightLogs, today);
    return weight ? { ...base, series: { ...base.series, weight } } : base;
  }, [history, today, weightLogs]);
  const now = useMemo(() => bodyToday(full, today), [full, today]);
  const groups = useMemo(() => groupRows(full, today), [full, today]);
  const lines = useMemo(
    () => weekLines({ today, history: full, food, goals, weights: full.series.weight?.days ?? [], sessions }),
    [food, full, goals, sessions, today],
  );
  const big = fontScale > 1.35;
  /** iPhone SE. */
  const [narrow, setNarrow] = useState(false);
  const waiting = health.connected && (!history || !history.full) && (loading || health.syncing);
  const fromHealth = Object.keys(history?.series ?? {}).length > 0;

  return (
    <View style={styles.stack} onLayout={(event) => setNarrow(event.nativeEvent.layout.width < 330)}>
      {!health.connected && health.available ? (
        <>
          <Text style={styles.intro}>See how your heart, sleep and weight are doing against your own usual. Connect your watch, band or {phoneLabel()} to start.</Text>
          <HealthCard />
        </>
      ) : null}

      {waiting && !fromHealth ? (
        <View style={[styles.card, styles.reading]}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.text}>Reading {healthPlatformName()}…</Text>
        </View>
      ) : null}

      {health.connected && !waiting && !fromHealth ? (
        <View style={[styles.card, styles.empty]}>
          <MyKaki size={110} pose="wave" animated rest={8} />
          <Text maxFontSizeMultiplier={1.7} style={styles.headline}>Nothing to show yet</Text>
          <Text style={[styles.text, styles.centred]}>
            {healthPlatformName()} hasn’t given us any heart, sleep or movement data. Check that your watch or band saves to {healthPlatformName()}, and which readings are shared with Otterly Fit.
          </Text>
          <Pressable onPress={() => setSettings(true)} style={styles.more} accessibilityRole="button">
            <Text style={styles.moreText}>Set up a device</Text>
          </Pressable>
        </View>
      ) : null}

      <TodayCard today={now} onOpen={setOpen} />

      {health.connected && health.moreToShare ? (
        <Pressable onPress={() => void connect()} disabled={busy} accessibilityRole="button" style={({ pressed }) => [styles.offer, pressed && styles.pressed]}>
          <View style={styles.rowCopy}>
            <Text style={styles.rowName}>See more from {healthPlatformName()}</Text>
            <Text style={styles.small}>Heart rate variability, cardio fitness, sleep details, body fat and more. You pick what to share, and it stays on this phone.</Text>
          </View>
          {busy ? <ActivityIndicator color={colors.primary} /> : <ChevronRightIcon size={18} color={colors.inkMuted} />}
        </Pressable>
      ) : null}

      <WeekCard lines={lines} />

      {groups.map((rows) => <GroupCard key={rows.group} rows={rows} today={today} big={big} narrow={narrow} onOpen={setOpen} />)}

      {fromHealth && now.state === 'none' ? (
        <Text style={styles.foot}>Heart rate and sleep need a watch, band or ring that saves to {healthPlatformName()}.</Text>
      ) : null}

      {health.connected ? (
        <View>
          <Text style={styles.foot}>This compares you with yourself. It isn’t medical advice, so if something worries you, see a doctor.</Text>
          <Pressable
            onPress={() => {
              playTap();
              setSettings(true);
            }}
            style={[styles.more, styles.centre]}
            accessibilityRole="button"
          >
            <Text style={styles.moreText}>{healthPlatformName()} settings</Text>
          </Pressable>
        </View>
      ) : null}

      <MetricDetail metric={open} history={full} today={today} onClose={() => setOpen(null)} />
      <HealthSheet open={settings} onClose={() => setSettings(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  pressed: { opacity: 0.6 },
  intro: { fontSize: 15, lineHeight: 22, color: colors.inkSecondary },
  card: { backgroundColor: colors.surface, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.md },
  empty: { alignItems: 'center' },
  centred: { textAlign: 'center' },
  centre: { alignItems: 'center' },
  reading: { flexDirection: 'row', alignItems: 'center' },
  label: { fontSize: 14, lineHeight: 19, fontWeight: '600', color: colors.inkSecondary },
  headlineBlock: { gap: spacing.xs, marginTop: -spacing.sm },
  headline: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.4, color: colors.ink },
  text: { fontSize: 15, lineHeight: 22, color: colors.inkSecondary },
  small: { fontSize: 13, lineHeight: 18, color: colors.inkSecondary, ...tabularNums },
  strong: { fontWeight: '700', color: colors.ink },
  signal: { minHeight: 52, justifyContent: 'center', gap: 4, paddingVertical: spacing.sm },
  signalTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: spacing.md },
  signalName: { fontSize: 15, lineHeight: 20, color: colors.ink },
  signalValue: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: colors.ink, ...tabularNums },
  signalBottom: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  signalPlace: { minWidth: 46, textAlign: 'right' },
  weekNext: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  weekText: { fontSize: 15, lineHeight: 22, color: colors.ink, ...tabularNums },
  group: { gap: 0, paddingBottom: spacing.xs },
  groupTitle: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.3, color: colors.ink, marginBottom: spacing.xs },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md },
  rowNarrow: { gap: spacing.sm },
  rowBig: { flexDirection: 'column', alignItems: 'flex-start', gap: spacing.xs },
  divided: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  rowCopy: { flex: 1, gap: 1 },
  rowName: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.ink },
  value: { width: 72, alignItems: 'flex-end' },
  valueBig: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.sm },
  rowValue: { fontSize: 19, lineHeight: 24, fontWeight: '700', letterSpacing: -0.4, color: colors.ink, ...tabularNums },
  unit: { fontSize: 12, lineHeight: 16, color: colors.inkSecondary },
  more: { minHeight: 48, justifyContent: 'center' },
  moreText: { fontSize: 15, fontWeight: '600', color: colors.primaryDark },
  offer: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.primaryBorder, backgroundColor: colors.primarySoft },
  foot: { fontSize: 13, lineHeight: 19, color: colors.inkSecondary, textAlign: 'center', paddingHorizontal: spacing.md },
});
