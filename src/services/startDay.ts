/** Something begun before midnight belongs to the day it began, not the day it is saved. */
import { getSgtDateKey } from '../db/repository';

/** Longer ago than this, it was left open rather than still going on. */
const STILL_GOING_MS = 6 * 60 * 60 * 1000;

export interface Started {
  dateKey: string;
  at: number;
}

/** Keeps an earlier start of the same thing, unless it was left open and picked up much later. */
export function rememberStart(before: Started | null, dateKey: string, now = Date.now()): Started {
  return before && now - before.at < STILL_GOING_MS ? before : { dateKey, at: now };
}

/** When a scan's meal was eaten. Empty when it is saved the day it was started, so "now" is used. */
export function startedEarlier(started: Started, now = Date.now()): string | undefined {
  const at = new Date(started.at);
  return getSgtDateKey(at) === getSgtDateKey(new Date(now)) ? undefined : at.toISOString();
}

/** The day a workout counts for. A day picked by hand always wins. */
export function workoutDay(startedAt: number | null, dateKey: string, todayKey: string, now = Date.now()): string {
  if (startedAt === null || dateKey !== todayKey || now - startedAt >= STILL_GOING_MS) return dateKey;
  return getSgtDateKey(new Date(startedAt));
}
