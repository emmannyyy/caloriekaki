/** What a row says about one measure. Pure, so the words can be tested. */
import { shortDate } from '../../components/train/dates';
import { addDaysToDateKey } from '../../db/repository';
import { MIN_USUAL_DAYS, placeIn, trendChange, usualRange, weekAverage, type DayValue, type UsualRange } from './baseline';
import type { BodyHistory, Series } from './history';
import { formatValue, METRICS, withUnit, type Metric, type MetricGroup } from './metrics';

/** Older than this and it says nothing about someone's body now. */
const STALE_DAYS = 90;

export interface MetricRow {
  metric: Metric;
  series: Series;
  latest: DayValue;
  /** "Today so far", "Last night", "Yesterday" or a date. */
  when: string;
  /** Set when the newest reading isn't today's: "Yesterday" or a date. */
  old: string | null;
  range: UsualRange | null;
  week: number | null;
  /** The comparison in a few words, or null when there isn't enough. */
  compare: string | null;
  /** Second line of a row. */
  lines: string[];
}

export function dayLabel(dateKey: string, today: string): string {
  if (dateKey === today) return 'today';
  return dateKey === addDaysToDateKey(today, -1) ? 'yesterday' : shortDate(dateKey);
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function rowFor(metric: Metric, series: Series, today: string): MetricRow {
  const latest = series.days[series.days.length - 1];
  const nightly = metric.group === 'Sleep' || metric.id === 'sleepHr';
  const when = latest.dateKey === today
    ? metric.total ? 'Today so far' : nightly ? 'Last night' : 'Today'
    : nightly && latest.dateKey !== addDaysToDateKey(today, -1) ? `Night to ${shortDate(latest.dateKey)}` : capital(dayLabel(latest.dateKey, today));
  const base = { metric, series, latest, when, old: latest.dateKey < today ? capital(dayLabel(latest.dateKey, today)) : null };

  if (metric.compare === 'trend') {
    const trend = trendChange(series.comparable, today, metric);
    const compare = !trend ? null
      : trend.change === 0 ? `About the same as ${trend.ago}`
      : `${withUnit(metric, Math.abs(trend.change))} ${trend.change > 0 ? 'higher' : 'lower'} than ${trend.ago}`;
    return { ...base, range: null, week: null, compare, lines: [compare ?? when] };
  }

  const range = usualRange(series.comparable, today, metric);
  const week = weekAverage(series.comparable, today, metric.total);
  const unfinished = metric.total && latest.dateKey === today;
  const { place } = range ? placeIn(latest.value, range, metric.rangeDecimals ?? metric.decimals) : { place: 'within' as const };
  // Halfway through a day, "lower than usual" would only mean it isn't evening yet.
  const compare = !range || (unfinished && place !== 'above') ? null
    : place === 'within' ? 'In your usual range'
    : place === 'above' ? 'Higher than usual' : 'Lower than usual';
  const have = series.comparable.filter((day) => day.dateKey < today && day.dateKey >= addDaysToDateKey(today, -28)).length;
  const lines = [
    ...(week !== null ? [`7-day average ${formatValue(metric, week)}`] : []),
    range ? `Usual ${formatValue(metric, range.low)} to ${formatValue(metric, range.high)}` : `Learning: ${have} of ${MIN_USUAL_DAYS} days`,
  ];
  return { ...base, range, week, compare, lines };
}

export interface GroupRows {
  group: MetricGroup;
  main: MetricRow[];
  more: MetricRow[];
}

/** Only groups and measures with something recent in them. */
export function groupRows(history: BodyHistory, today: string): GroupRows[] {
  const since = addDaysToDateKey(today, -STALE_DAYS);
  return (['Heart', 'Sleep', 'Body', 'Movement'] as const).flatMap((group) => {
    const rows = METRICS.filter((metric) => metric.group === group).flatMap((metric) => {
      const series = history.series[metric.id];
      return series && series.days[series.days.length - 1].dateKey >= since ? [rowFor(metric, series, today)] : [];
    });
    const main = rows.filter((row) => !row.metric.extra);
    // Nothing to hide them behind: show them.
    return rows.length === 0 ? [] : main.length === 0 || rows.length === main.length + 1
      ? [{ group, main: rows, more: [] }]
      : [{ group, main, more: rows.filter((row) => row.metric.extra) }];
  });
}

/** How a slow-moving measure is compared, for its detail page. */
export function compareLine(metric: Metric): string {
  const rule = metric.trend!;
  return `The change compares your average over the last ${rule.recentDays} days with ${rule.ago}. It needs at least ${rule.min} readings in each.`;
}
