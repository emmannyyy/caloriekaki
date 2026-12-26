/** What a watch or band says someone burns in a day. Memory only, never written to disk. */
import { addDaysToDateKey } from '../../db/repository';
import type { BodyHistory } from './history';

const DAYS = 14;
const ENOUGH_DAYS = 7;
/** Less than this is a day the watch was in a drawer. */
const WORN_KCAL = 50;
/** Trackers and formulas are both off by about this much, so closer than this is agreement. */
const CLOSE = 0.1;

export interface MeasuredBurn {
  activeKcal: number;
  /** Active plus their own resting burn. */
  totalKcal: number;
  days: number;
  comparedToPlan: 'close' | 'higher' | 'lower';
}

/**
 * The usual day over the last two weeks, today left out because it isn't over.
 * Null without a wearable: a phone alone only sees some of the movement.
 */
export function measuredBurn(history: BodyHistory | null, today: string, restingKcal: number, planKcal: number): MeasuredBurn | null {
  if (!history || !(restingKcal > 0) || !(planKcal > 0)) return null;
  const { activeEnergy, restingHr, sleepHr, hrv } = history.series;
  if (!activeEnergy || !(restingHr || sleepHr || hrv)) return null;
  const from = addDaysToDateKey(today, -DAYS);
  const worn = activeEnergy.comparable.filter((day) => day.dateKey >= from && day.dateKey < today && day.value >= WORN_KCAL);
  if (worn.length < ENOUGH_DAYS) return null;
  const activeKcal = Math.round(worn.reduce((sum, day) => sum + day.value, 0) / worn.length);
  const totalKcal = Math.round(restingKcal + activeKcal);
  const gap = (totalKcal - planKcal) / planKcal;
  return { activeKcal, totalKcal, days: worn.length, comparedToPlan: Math.abs(gap) <= CLOSE ? 'close' : gap > 0 ? 'higher' : 'lower' };
}
