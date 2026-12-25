/** Pure step lookup and label helpers for Today and the energy sheet. Memory only, never written to disk. */
import type { BodyHistory } from './history';

export interface TodayStepsFallback {
  dateKey: string;
  steps: number | null;
}

/**
 * Steps recorded for `dateKey` from the in-memory Body history (or today's quick read
 * before Body finishes refreshing). Returns null when there are no steps for that day.
 */
export function stepsForDate(
  history: BodyHistory | null,
  dateKey: string,
  fallbackToday?: TodayStepsFallback | null,
): number | null {
  const fromHistory = history?.series.steps?.days.find((day) => day.dateKey === dateKey)?.value;
  if (typeof fromHistory === 'number' && Number.isFinite(fromHistory) && fromHistory > 0) {
    return Math.round(fromHistory);
  }
  if (
    fallbackToday &&
    fallbackToday.dateKey === dateKey &&
    typeof fallbackToday.steps === 'number' &&
    Number.isFinite(fallbackToday.steps) &&
    fallbackToday.steps > 0
  ) {
    return Math.round(fallbackToday.steps);
  }
  return null;
}

/** Compact step line shown under the energy strip on Today. */
export function formatStepsLine(steps: number, isToday: boolean): string {
  const count = Math.round(steps).toLocaleString('en-SG');
  return isToday ? `${count} steps today` : `${count} steps`;
}
