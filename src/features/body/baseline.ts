/**
 * What is usual for this one person. A range is the median of their last 28
 * days, today left out, plus or minus the typical day-to-day spread. Medians
 * keep one odd night from moving the line.
 */
import { addDaysToDateKey } from '../../db/repository';
import type { Metric } from './metrics';

export const USUAL_DAYS = 28;
/** Fewer days than this and we say what's missing instead of comparing. */
export const MIN_USUAL_DAYS = 14;

export interface DayValue {
  dateKey: string;
  value: number;
}

export interface UsualRange {
  low: number;
  high: number;
  mid: number;
  /** Outside these is far from usual. */
  farLow: number;
  farHigh: number;
  /** Days it is based on. */
  days: number;
}

export type Place = 'below' | 'within' | 'above';

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

export const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Days from `daysAgoFrom` to `daysAgoTo` before `today`, both included. */
export function between(days: readonly DayValue[], today: string, daysAgoTo: number, daysAgoFrom: number): DayValue[] {
  const first = addDaysToDateKey(today, -daysAgoFrom);
  const last = addDaysToDateKey(today, -daysAgoTo);
  return days.filter((day) => day.dateKey >= first && day.dateKey <= last);
}

/** Negative decimals round to tens and hundreds. */
const rounded = (value: number, decimals: number) =>
  decimals < 0 ? Math.round(value / 10 ** -decimals) * 10 ** -decimals : Math.round(value * 10 ** decimals) / 10 ** decimals;

/** Null until there are enough days. `endsDaysAgo` moves the window back, to compare a week with the month before it. */
export function usualRange(
  days: readonly DayValue[],
  today: string,
  metric: Pick<Metric, 'floor' | 'log' | 'decimals' | 'rangeDecimals'> & { unit?: string },
  endsDaysAgo = 1,
): UsualRange | null {
  const values = between(days, today, endsDaysAgo, endsDaysAgo + USUAL_DAYS - 1).map((day) => day.value);
  if (values.length < MIN_USUAL_DAYS) return null;
  const mid = median(values);
  const useLog = metric.log && values.every((value) => value > 0);
  const to = (value: number) => (useLog ? Math.log(value) : value);
  const back = (value: number) => (useLog ? Math.exp(value) : value);
  // 1.4826 turns the median distance into a standard deviation for ordinary spreads.
  const spread = 1.4826 * median(values.map((value) => Math.abs(to(value) - to(mid))));
  const decimals = metric.rangeDecimals ?? metric.decimals;
  const edge = (times: number, floor: number, side: 1 | -1) => {
    const bySpread = back(to(mid) + side * times * spread);
    const byFloor = mid + side * floor;
    const top = metric.unit === '%' ? 100 : Infinity;
    return rounded(side === 1 ? Math.min(top, Math.max(bySpread, byFloor)) : Math.max(0, Math.min(bySpread, byFloor)), decimals);
  };
  return {
    low: edge(1.5, metric.floor, -1),
    high: edge(1.5, metric.floor, 1),
    farLow: edge(3, metric.floor * 3, -1),
    farHigh: edge(3, metric.floor * 3, 1),
    mid: rounded(mid, decimals),
    days: values.length,
  };
}

/** Compared after rounding, so the words always agree with the numbers on screen. */
export function placeIn(value: number, range: UsualRange, decimals: number): { place: Place; far: boolean } {
  const shown = rounded(value, decimals);
  if (shown < range.low) return { place: 'below', far: shown < range.farLow };
  if (shown > range.high) return { place: 'above', far: shown > range.farHigh };
  return { place: 'within', far: false };
}

/** Average of the last 7 days. A day's total isn't finished until midnight, so `total` measures stop at yesterday. */
export function weekAverage(days: readonly DayValue[], today: string, total = false): number | null {
  const values = between(days, today, total ? 1 : 0, total ? 7 : 6).map((day) => day.value);
  return values.length >= 3 ? mean(values) : null;
}

/** Recent average against an earlier one, for things that move over weeks. Null when either side is thin. */
export function trendChange(days: readonly DayValue[], today: string, metric: Metric): { change: number; ago: string } | null {
  const rule = metric.trend;
  if (!rule) return null;
  const recent = between(days, today, 0, rule.recentDays - 1);
  const earlier = between(days, today, rule.from, rule.to);
  if (recent.length < rule.min || earlier.length < rule.min) return null;
  const change = rounded(mean(recent.map((day) => day.value)) - mean(earlier.map((day) => day.value)), metric.decimals);
  return { change: Math.abs(change) >= rule.least ? change : 0, ago: rule.ago };
}

/** Weekly averages, oldest first, so a year is readable at phone width. */
export function byWeek(days: readonly DayValue[], firstDay: string): DayValue[] {
  const weeks = new Map<number, DayValue[]>();
  const start = Date.parse(`${firstDay}T00:00:00Z`);
  for (const day of days) {
    if (day.dateKey < firstDay) continue;
    const week = Math.floor((Date.parse(`${day.dateKey}T00:00:00Z`) - start) / (7 * 86_400_000));
    weeks.set(week, [...(weeks.get(week) ?? []), day]);
  }
  return [...weeks].sort(([a], [b]) => a - b).map(([week, group]) => ({ dateKey: addDaysToDateKey(firstDay, week * 7), value: mean(group.map((day) => day.value)) }));
}
