/** The body's history as the screens use it. Lives in memory only and is read again from Apple Health each time. */
import type { DayValue } from './baseline';
import { addDaysToDateKey } from '../../db/repository';
import type { MetricId } from './metrics';
import type { Night } from './sleep';

/** One device's value for one day. */
export interface SourceDay extends DayValue {
  sourceId: string;
  source: string;
  /** Heart rate variability only: taken overnight rather than in the day. */
  night?: boolean;
}

export interface Series {
  /** Oldest first, one per day. */
  days: DayValue[];
  /** Days from the device in use now. Only these make up the usual range, since devices disagree. */
  comparable: DayValue[];
  source: string;
  /** The device in use now. */
  sourceId?: string;
}

export interface BodyHistory {
  series: Partial<Record<MetricId, Series>>;
  /** One per day, from one device at a time. */
  nights: Night[];
  /** Nights have been read back to this day. */
  nightsFrom: string;
  /** False when only the few measures for Today were read. */
  full: boolean;
}

/** Overnight readings when they're the habit, so a morning is never compared with whole days. */
function settle(rows: readonly SourceDay[], since: string): DayValue[] {
  const nights = rows.filter((row) => row.night);
  const recentNights = nights.filter((row) => row.dateKey >= since).length;
  const recentDays = new Set(rows.filter((row) => row.dateKey >= since).map((row) => row.dateKey)).size;
  const chosen = nights.length > 0 && recentNights * 2 >= recentDays ? nights : rows;
  const byDay = new Map<string, number[]>();
  for (const row of chosen) byDay.set(row.dateKey, [...(byDay.get(row.dateKey) ?? []), row.value]);
  return [...byDay]
    .map(([dateKey, values]) => ({ dateKey, value: values.reduce((sum, value) => sum + value, 0) / values.length }))
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

/**
 * A watch and a ring measure the same heart differently, so the two are never
 * mixed. The device with the most days this month is used. An older device only
 * fills in the time before that one was first worn.
 */
export function pickSource(rows: readonly SourceDay[], today: string): Series | null {
  const good = rows.filter((row) => Number.isFinite(row.value) && row.value > 0 && row.dateKey <= today);
  if (good.length === 0) return null;
  const since = addDaysToDateKey(today, -28);
  const devices = new Map<string, SourceDay[]>();
  for (const row of good) devices.set(row.sourceId, [...(devices.get(row.sourceId) ?? []), row]);
  const ranked = [...devices.values()]
    .map((own) => ({
      source: own[own.length - 1].source,
      sourceId: own[0].sourceId,
      days: settle(own, since),
      recent: new Set(own.filter((row) => row.dateKey >= since).map((row) => row.dateKey)).size,
    }))
    .sort((a, b) =>
      b.recent - a.recent ||
      b.days[b.days.length - 1].dateKey.localeCompare(a.days[a.days.length - 1].dateKey) ||
      a.source.localeCompare(b.source));
  const main = ranked[0];
  let days = main.days;
  for (const other of ranked.slice(1)) {
    const first = days[0].dateKey;
    days = [...other.days.filter((day) => day.dateKey < first), ...days];
  }
  return { days, comparable: main.days, source: main.source, sourceId: main.sourceId };
}

/** Less than this share of what another device saw that night means ours came off or ran flat. */
const WHOLE_NIGHT = 0.7;

/**
 * Sleep by the same rule as the rest: one device now, an older one only for the
 * time before it. A watch that ran flat at 1am is left out for that night rather
 * than read as a short sleep, or swapped for a ring that measures differently.
 */
export function oneDeviceSleep(all: readonly Night[], today: string): { nights: Night[]; series: Series | null } {
  const longest = new Map<string, number>();
  for (const night of all) longest.set(night.dateKey, Math.max(longest.get(night.dateKey) ?? 0, night.asleepMin));
  const whole = all.filter((night) => night.asleepMin >= longest.get(night.dateKey)! * WHOLE_NIGHT);
  const series = pickSource(whole.map((night) => ({ dateKey: night.dateKey, value: night.asleepMin, sourceId: night.sourceId, source: night.source })), today);
  if (!series) return { nights: [], series: null };
  const ours = new Set(series.comparable.map((day) => day.dateKey));
  const nights = series.days.flatMap((day) => {
    const same = whole.filter((night) => night.dateKey === day.dateKey);
    return (ours.has(day.dateKey) ? same.find((night) => night.sourceId === series.sourceId) : same.find((night) => night.asleepMin === day.value)) ?? [];
  });
  return { nights, series };
}

/** Weigh-ins kept in the app fill in for days Health doesn't have, and a typed weight wins. */
export function withLoggedWeights(series: Series | undefined, logs: ReadonlyArray<{ dateKey: string; weightKg: number; source?: 'health' }>, today: string): Series | undefined {
  const byDay = new Map((series?.days ?? []).map((day) => [day.dateKey, day.value]));
  for (const log of logs) {
    if (log.dateKey <= today && (!log.source || !byDay.has(log.dateKey))) byDay.set(log.dateKey, log.weightKg);
  }
  if (byDay.size === 0) return undefined;
  const days = [...byDay].map(([dateKey, value]) => ({ dateKey, value })).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  return { days, comparable: days, source: series ? series.source : 'Otterly Fit' };
}
