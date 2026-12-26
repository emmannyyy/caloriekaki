/**
 * Holds what was read about the body while the app is open. It stays out of the
 * app's shared context and is never written to disk, so nothing that talks to a
 * server or to AI can pick it up by accident.
 */
import { useSyncExternalStore } from 'react';
import { addDaysToDateKey, getSgtDateKey } from '../../db/repository';
import { USUAL_DAYS } from './baseline';
import { oneDeviceSleep, pickSource, type BodyHistory, type Series } from './history';
import { METRICS, type MetricId } from './metrics';
import { bodyReader, sgtTime, type ReadMetric } from './reader';
import { lowestAsleep, nightsPerDevice, type Night } from './sleep';

/** The week, the four weeks before it, and a day to spare. */
const SHORT_DAYS = USUAL_DAYS + 9;
const YEAR = 365;
const SLEEP_STEP = 60;
/** Opening the app again soon after doesn't read the whole year again. */
const FRESH_MS = 15 * 60_000;
/** Sooner while last night is still missing: people go and open their watch's app, then come straight back. */
const WAITING_MS = 2 * 60_000;
const QUICK: readonly MetricId[] = ['restingHr', 'hrv', 'steps', 'activeEnergy'];

interface BodyState {
  history: BodyHistory | null;
  loading: boolean;
  /** Goes up when the Today tab asks for the Body view. */
  openRequests: number;
}

let state: BodyState = { history: null, loading: false, openRequests: 0 };
let wantFull = false;
/** Goes up on disconnect, so a slow read can't bring old numbers back. */
let era = 0;
/** The last read that worked: when it finished, and which day it was. */
let done: { at: number; day: string } | null = null;
/** Every device's nights. The screen gets one device's, and which one can change as older nights arrive. */
let everyNight: Night[] = [];
let running: Promise<void> | null = null;
let again = false;
let yearOfSleep: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<BodyState>): void {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const useBodyStore = (): BodyState => useSyncExternalStore(subscribe, () => state, () => state);

async function readNights(fromDay: string, toDay: string, now: Date): Promise<Night[]> {
  // A night that ends on the first day can start the evening before.
  const samples = await bodyReader().sleep(sgtTime(fromDay, -12), new Date(Math.min(+now, +sgtTime(toDay, 24))));
  return nightsPerDevice(samples).filter((night) => night.dateKey >= fromDay && night.dateKey <= toDay);
}

/** Some devices share heart rate all day but never a resting value. */
const isCurrent = (series: Series | null, today: string) =>
  Boolean(series && series.days[series.days.length - 1].dateKey >= addDaysToDateKey(today, -USUAL_DAYS));

async function read(full: boolean): Promise<void> {
  const mine = era;
  const now = new Date();
  const today = getSgtDateKey(now);
  const wanted = METRICS.filter((metric) => metric.id !== 'sleep' && metric.id !== 'sleepHr' && (full || QUICK.includes(metric.id)));
  const firstDay = addDaysToDateKey(today, -(full ? YEAR : SHORT_DAYS));
  const sleepFrom = addDaysToDateKey(today, -SHORT_DAYS);
  const [nights, ...rows] = await Promise.all([
    readNights(sleepFrom, today, now).catch(() => null),
    ...wanted.map((metric) => bodyReader().daily(metric.id as ReadMetric, firstDay, now).catch(() => null)),
  ]);
  if (mine !== era) return;
  // Health can't be read while the phone is locked. Keep what we have.
  if (nights === null && rows.every((row) => row === null)) return;

  // Worked out before looking at what's on screen, which may change while this waits.
  const resting = rows[wanted.findIndex((metric) => metric.id === 'restingHr')];
  let lowest: Series | null = null;
  if (nights?.length && resting && !isCurrent(pickSource(resting, today), today)) {
    const beats = await bodyReader().heartRate(sgtTime(sleepFrom, -12), now).catch(() => []);
    if (mine !== era) return;
    lowest = pickSource(lowestAsleep(oneDeviceSleep(nights, today).nights, beats), today);
  }

  const before = state.history;
  const series: Partial<Record<MetricId, Series>> = {};
  wanted.forEach((metric, i) => {
    const row = rows[i];
    // One measure that failed keeps its last good answer and never hides the others.
    const next = row ? pickSource(row, today) : before?.series[metric.id];
    if (next) series[metric.id] = next;
  });
  if (nights) everyNight = [...everyNight.filter((night) => night.dateKey < sleepFrom), ...nights];
  const sleep = oneDeviceSleep(everyNight, today);
  if (sleep.series) series.sleep = sleep.series;
  if (lowest) series.sleepHr = lowest;
  set({
    history: {
      series,
      nights: sleep.nights,
      nightsFrom: before && before.nightsFrom < sleepFrom ? before.nightsFrom : sleepFrom,
      full,
    },
  });
  done = { at: Date.now(), day: today };
}

/** Read a moment ago, today, and nothing asked for since is missing. */
function isFresh(): boolean {
  if (!done || !state.history || (wantFull && !state.history.full)) return false;
  const today = getSgtDateKey();
  const age = Date.now() - done.at;
  const waiting = state.history.nights.length > 0 && !state.history.nights.some((night) => night.dateKey === today);
  return done.day === today && age >= 0 && age < (waiting ? WAITING_MS : FRESH_MS);
}

async function refresh(options: { force?: boolean } = {}): Promise<void> {
  if (running) {
    // The read under way will do, unless someone asked for a new one.
    if (options.force) again = true;
    return running;
  }
  if (!options.force && isFresh()) return;
  running = (async () => {
    set({ loading: true });
    try {
      do {
        again = false;
        await read(wantFull);
      } while (again);
    } finally {
      running = null;
      set({ loading: false });
    }
  })();
  return running;
}

export const body = {
  /**
   * Reads again: a few measures for Today, or everything once the Body view has been opened.
   * Skipped when that was done in the last 15 minutes, unless forced.
   */
  refresh,
  /** The Body view needs every measure for a year. */
  async openFull(): Promise<void> {
    if (wantFull && state.history?.full) return;
    wantFull = true;
    await refresh({ force: true });
  },
  /** Older nights are many small records, so they're read only when someone asks to see them. */
  async readYearOfSleep(): Promise<void> {
    yearOfSleep ??= (async () => {
      const mine = era;
      const now = new Date();
      const first = addDaysToDateKey(getSgtDateKey(now), -YEAR);
      try {
        while (state.history && state.history.nightsFrom > first) {
          const to = addDaysToDateKey(state.history.nightsFrom, -1);
          const from = [addDaysToDateKey(to, -(SLEEP_STEP - 1)), first].sort()[1];
          const nights = await readNights(from, to, now);
          if (mine !== era || !state.history) return;
          everyNight = [...nights, ...everyNight];
          const sleep = oneDeviceSleep(everyNight, getSgtDateKey(now));
          set({ history: { ...state.history, nights: sleep.nights, nightsFrom: from, series: { ...state.history.series, ...(sleep.series ? { sleep: sleep.series } : {}) } } });
        }
      } catch {
        // Shows what was read so far. Opening it again carries on from there.
      } finally {
        yearOfSleep = null;
      }
    })();
    await yearOfSleep;
  },
  /** Forgets everything, on disconnect or when the person deletes their data. */
  clear(): void {
    era += 1;
    wantFull = false;
    done = null;
    everyNight = [];
    set({ history: null });
  },
  requestOpen(): void {
    set({ openRequests: state.openRequests + 1 });
  },
  /** For tests. */
  peek: (): BodyState => state,
};
